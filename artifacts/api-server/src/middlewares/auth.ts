import { clerkClient, getAuth } from "@clerk/express";
import { and, eq } from "drizzle-orm";
import type { RequestHandler } from "express";
import {
  db,
  permissionsTable,
  rolePermissionsTable,
  rolesTable,
  siteSettingsTable,
  usersTable,
} from "@workspace/db";

const roles = [
  { id: "user", label: "User" },
  { id: "editor", label: "Editor" },
  { id: "moderator", label: "Moderator" },
  { id: "administrator", label: "Administrator" },
] as const;

const permissions = [
  { id: "profile:read", label: "Read own profile" },
  { id: "data:read", label: "Read own personal data" },
  { id: "data:write", label: "Write own personal data" },
  { id: "users:read", label: "Read users" },
  { id: "users:manage", label: "Manage users" },
  { id: "content:read", label: "Read managed content" },
  { id: "content:write", label: "Manage content" },
  { id: "settings:read", label: "Read site settings" },
  { id: "settings:write", label: "Manage site settings" },
  { id: "analytics:read", label: "Read analytics" },
  { id: "audit:read", label: "Read audit log" },
] as const;

const rolePermissionMap: Record<string, readonly string[]> = {
  user: ["profile:read", "data:read", "data:write"],
  editor: ["profile:read", "data:read", "data:write", "content:read", "content:write"],
  moderator: ["profile:read", "data:read", "data:write", "users:read", "users:manage", "audit:read"],
  administrator: permissions.map(({ id }) => id),
};

let catalogSeed: Promise<void> | undefined;

async function seedAccessCatalog(): Promise<void> {
  catalogSeed ??= (async () => {
    await db.insert(rolesTable).values([...roles]).onConflictDoNothing();
    await db.insert(permissionsTable).values([...permissions]).onConflictDoNothing();
    const links = roles.flatMap(({ id: roleId }) =>
      rolePermissionMap[roleId].map((permissionId) => ({ roleId, permissionId })),
    );
    await db.insert(rolePermissionsTable).values(links).onConflictDoNothing();
  })().catch((error: unknown) => {
    // Do not cache a failed attempt, otherwise every later request fails too.
    catalogSeed = undefined;
    throw error;
  });
  await catalogSeed;
}

function primaryVerifiedEmail(
  clerkUser: Awaited<ReturnType<typeof clerkClient.users.getUser>>,
): string | null {
  const primary = clerkUser.emailAddresses.find(
    (address) => address.id === clerkUser.primaryEmailAddressId,
  );
  if (!primary || primary.verification?.status !== "verified") return null;
  return primary.emailAddress.trim().toLowerCase();
}

async function isRegistrationEnabled(): Promise<boolean> {
  const [settings] = await db
    .select({ value: siteSettingsTable.value })
    .from(siteSettingsTable)
    .where(eq(siteSettingsTable.key, "site"));
  if (!settings) return true;
  try {
    const parsed = JSON.parse(settings.value) as { registrationEnabled?: unknown };
    return parsed.registrationEnabled !== false;
  } catch {
    return true;
  }
}

async function getOrCreateUser(userId: string) {
  const [existing] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, userId))
    .limit(1);
  if (existing) {
    const initialAdminEmail = process.env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase();
    if (
      initialAdminEmail &&
      existing.email.trim().toLowerCase() === initialAdminEmail &&
      existing.roleId !== "administrator"
    ) {
      const [promoted] = await db
        .update(usersTable)
        .set({ roleId: "administrator", updatedAt: new Date() })
        .where(eq(usersTable.id, userId))
        .returning();
      return promoted ?? existing;
    }
    return existing;
  }

  if (!(await isRegistrationEnabled())) {
    throw Object.assign(new Error("Registration is currently disabled"), {
      statusCode: 403,
    });
  }

  const clerkUser = await clerkClient.users.getUser(userId);
  const email = primaryVerifiedEmail(clerkUser);
  if (!email) {
    throw Object.assign(new Error("A verified email address is required"), {
      statusCode: 403,
    });
  }

  const initialAdminEmail = process.env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase();
  const roleId =
    initialAdminEmail && email === initialAdminEmail
      ? "administrator"
      : "user";
  const name = [clerkUser.firstName, clerkUser.lastName]
    .filter(Boolean)
    .join(" ")
    .trim();

  const [created] = await db
    .insert(usersTable)
    .values({
      id: userId,
      email,
      name,
      imageUrl: clerkUser.imageUrl,
      roleId,
      status: "active",
      lastLoginAt: new Date(),
    })
    .onConflictDoNothing()
    .returning();
  if (created) return created;

  const [raced] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, userId))
    .limit(1);
  if (!raced) throw new Error("Could not create account profile");
  return raced;
}

export const requireCurrentUser: RequestHandler = async (req, res, next) => {
  try {
    await seedAccessCatalog();
    const userId = getAuth(req).userId;
    if (!userId) {
      res.status(401).json({ error: "Sign-in required" });
      return;
    }

    const user = await getOrCreateUser(userId);
    if (user.status !== "active") {
      res.status(403).json({ error: "This account is not active" });
      return;
    }

    res.locals.currentUser = user;
    next();
  } catch (error) {
    const statusCode =
      typeof error === "object" &&
      error !== null &&
      "statusCode" in error &&
      typeof error.statusCode === "number"
        ? error.statusCode
        : 500;
    if (statusCode >= 500) {
      req.log.error({ err: error }, "Unable to resolve current account");
    }
    res.status(statusCode).json({
      error:
        statusCode === 500
          ? "Unable to load account"
          : error instanceof Error
            ? error.message
            : "Access denied",
    });
  }
};

export function requirePermission(permissionId: string): RequestHandler {
  return async (req, res, next) => {
    await requireCurrentUser(req, res, () => {
      void (async () => {
        try {
          const user = res.locals.currentUser as typeof usersTable.$inferSelect;
          const [grant] = await db
            .select({ permissionId: rolePermissionsTable.permissionId })
            .from(rolePermissionsTable)
            .where(
              and(
                eq(rolePermissionsTable.roleId, user.roleId),
                eq(rolePermissionsTable.permissionId, permissionId),
              ),
            )
            .limit(1);
          if (!grant) {
            res.status(403).json({ error: "Insufficient permission" });
            return;
          }
          next();
        } catch (error) {
          req.log.error({ err: error, permissionId }, "Permission check failed");
          res.status(500).json({ error: "Unable to verify permission" });
        }
      })();
    });
  };
}

export function currentUserFromResponse(
  res: Parameters<RequestHandler>[1],
): typeof usersTable.$inferSelect {
  return res.locals.currentUser as typeof usersTable.$inferSelect;
}
