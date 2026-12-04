import { randomUUID } from "node:crypto";
import {
  and,
  count,
  desc,
  eq,
  ilike,
  or,
  sum,
  type SQL,
} from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  CreateAdminContentBody,
  CreateAdminContentResponse,
  DeleteAdminContentParams,
  GetAdminOverviewResponse,
  GetAdminSettingsResponse,
  ListAdminAuditQueryParams,
  ListAdminAuditResponse,
  ListAdminContentQueryParams,
  ListAdminContentResponse,
  ListAdminUsersQueryParams,
  ListAdminUsersResponse,
  UpdateAdminContentBody,
  UpdateAdminContentParams,
  UpdateAdminContentResponse,
  UpdateAdminSettingsBody,
  UpdateAdminSettingsResponse,
  UpdateAdminUserBody,
  UpdateAdminUserParams,
  UpdateAdminUserResponse,
} from "@workspace/api-zod";
import {
  activityLogsTable,
  adminAuditLogsTable,
  booksTable,
  db,
  diaryEntriesTable,
  managedContentTable,
  quizResultsTable,
  readingSessionsTable,
  siteSettingsTable,
  usersTable,
} from "@workspace/db";
import {
  currentUserFromResponse,
  requirePermission,
} from "../middlewares/auth";
import { validateAtlasBoundaryFile, validateAtlasContent } from "../lib/atlasContent";

const router: IRouter = Router();
const defaultSettings = {
  siteTitle: "Лист",
  registrationEnabled: true,
  maintenanceMode: false,
  defaultYearlyGoal: 24,
};

function dateValue(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

function contentResult(item: typeof managedContentTable.$inferSelect) {
  return {
    ...item,
    updatedAt: item.updatedAt.toISOString(),
  };
}

async function writeAudit(
  actorId: string,
  action: string,
  targetType: string,
  targetId: string | null,
  details: Record<string, unknown>,
): Promise<void> {
  await db.insert(adminAuditLogsTable).values({
    id: randomUUID(),
    actorId,
    action,
    targetType,
    targetId,
    details: JSON.stringify(details),
  });
}

async function readSettings() {
  const [record] = await db
    .select({ value: siteSettingsTable.value })
    .from(siteSettingsTable)
    .where(eq(siteSettingsTable.key, "site"));
  if (!record) return defaultSettings;
  try {
    return UpdateAdminSettingsBody.parse(JSON.parse(record.value));
  } catch {
    return defaultSettings;
  }
}

router.get(
  "/admin/overview",
  requirePermission("analytics:read"),
  async (req, res): Promise<void> => {
    try {
      const [
        [totalUsers],
        [activeUsers],
        [totalBooks],
        [readingTime],
        [quizAttempts],
        [publishedContent],
        recentActivity,
      ] = await Promise.all([
        db.select({ value: count() }).from(usersTable),
        db
          .select({ value: count() })
          .from(usersTable)
          .where(eq(usersTable.status, "active")),
        db.select({ value: count() }).from(booksTable),
        db
          .select({ value: sum(readingSessionsTable.durationSeconds) })
          .from(readingSessionsTable),
        db.select({ value: count() }).from(quizResultsTable),
        db
          .select({ value: count() })
          .from(managedContentTable)
          .where(eq(managedContentTable.published, true)),
        db
          .select({
            id: activityLogsTable.id,
            userId: activityLogsTable.userId,
            event: activityLogsTable.event,
            createdAt: activityLogsTable.createdAt,
          })
          .from(activityLogsTable)
          .orderBy(desc(activityLogsTable.createdAt))
          .limit(10),
      ]);

      res.json(
        GetAdminOverviewResponse.parse({
          totalUsers: totalUsers.value,
          activeUsers: activeUsers.value,
          totalBooks: totalBooks.value,
          totalReadingMinutes: Math.floor(Number(readingTime.value ?? 0) / 60),
          quizAttempts: quizAttempts.value,
          publishedContent: publishedContent.value,
          recentActivity: recentActivity.map((event) => ({
            ...event,
            createdAt: event.createdAt.toISOString(),
          })),
        }),
      );
    } catch (error) {
      req.log.error({ err: error }, "Failed to load admin overview");
      res.status(500).json({ error: "Unable to load admin overview" });
    }
  },
);

router.get(
  "/admin/users",
  requirePermission("users:read"),
  async (req, res): Promise<void> => {
    const parsed = ListAdminUsersQueryParams.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const page = parsed.data.page ?? 1;
    const pageSize = parsed.data.pageSize ?? 25;
    const conditions: SQL[] = [];
    if (parsed.data.q?.trim()) {
      const query = `%${parsed.data.q.trim()}%`;
      conditions.push(
        or(ilike(usersTable.email, query), ilike(usersTable.name, query))!,
      );
    }
    if (parsed.data.role) {
      conditions.push(eq(usersTable.roleId, parsed.data.role));
    }
    if (parsed.data.status) {
      conditions.push(eq(usersTable.status, parsed.data.status));
    }
    const where = conditions.length ? and(...conditions) : undefined;
    try {
      const [[total], users] = await Promise.all([
        db.select({ value: count() }).from(usersTable).where(where),
        db
          .select()
          .from(usersTable)
          .where(where)
          .orderBy(desc(usersTable.createdAt))
          .limit(pageSize)
          .offset((page - 1) * pageSize),
      ]);
      res.json(
        ListAdminUsersResponse.parse({
          users: users.map((user) => ({
            id: user.id,
            email: user.email,
            name: user.name,
            role: user.roleId,
            status: user.status,
            createdAt: user.createdAt.toISOString(),
            lastLoginAt: dateValue(user.lastLoginAt),
          })),
          total: total.value,
          page,
          pageSize,
        }),
      );
    } catch (error) {
      req.log.error({ err: error }, "Failed to list users");
      res.status(500).json({ error: "Unable to load users" });
    }
  },
);

router.patch(
  "/admin/users/:userId",
  requirePermission("users:manage"),
  async (req, res): Promise<void> => {
    const params = UpdateAdminUserParams.safeParse(req.params);
    const body = UpdateAdminUserBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    if (!body.data.role && !body.data.status) {
      res.status(400).json({ error: "Choose a role or account status to update" });
      return;
    }
    const actor = currentUserFromResponse(res);
    if (params.data.userId === actor.id) {
      res.status(400).json({ error: "You cannot change your own role or status" });
      return;
    }
    if (body.data.role === "administrator" && actor.roleId !== "administrator") {
      res.status(403).json({ error: "Only an administrator can appoint an administrator" });
      return;
    }

    try {
      const [existing] = await db
        .select()
        .from(usersTable)
        .where(eq(usersTable.id, params.data.userId))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: "User not found" });
        return;
      }
      if (
        existing.roleId === "administrator" &&
        actor.roleId !== "administrator"
      ) {
        res.status(403).json({ error: "Only an administrator can update an administrator" });
        return;
      }

      const changes = {
        ...(body.data.role ? { roleId: body.data.role } : {}),
        ...(body.data.status ? { status: body.data.status } : {}),
        updatedAt: new Date(),
      };
      const [updated] = await db
        .update(usersTable)
        .set(changes)
        .where(eq(usersTable.id, params.data.userId))
        .returning();
      await writeAudit(actor.id, "user_updated", "user", updated.id, {
        email: updated.email,
        changes: body.data,
      });
      res.json(
        UpdateAdminUserResponse.parse({
          id: updated.id,
          email: updated.email,
          name: updated.name,
          role: updated.roleId,
          status: updated.status,
          createdAt: updated.createdAt.toISOString(),
          lastLoginAt: dateValue(updated.lastLoginAt),
        }),
      );
    } catch (error) {
      req.log.error({ err: error, targetUserId: params.data.userId }, "Failed to update user");
      res.status(500).json({ error: "Unable to update user" });
    }
  },
);

router.get(
  "/admin/audit",
  requirePermission("audit:read"),
  async (req, res): Promise<void> => {
    const parsed = ListAdminAuditQueryParams.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const page = parsed.data.page ?? 1;
    const pageSize = 50;
    try {
      const [[total], items] = await Promise.all([
        db.select({ value: count() }).from(adminAuditLogsTable),
        db
          .select()
          .from(adminAuditLogsTable)
          .orderBy(desc(adminAuditLogsTable.createdAt))
          .limit(pageSize)
          .offset((page - 1) * pageSize),
      ]);
      res.json(
        ListAdminAuditResponse.parse({
          items: items.map((item) => ({
            ...item,
            createdAt: item.createdAt.toISOString(),
          })),
          total: total.value,
          page,
          pageSize,
        }),
      );
    } catch (error) {
      req.log.error({ err: error }, "Failed to list audit events");
      res.status(500).json({ error: "Unable to load audit log" });
    }
  },
);

router.get(
  "/admin/settings",
  requirePermission("settings:read"),
  async (_req, res): Promise<void> => {
    res.json(GetAdminSettingsResponse.parse(await readSettings()));
  },
);

router.put(
  "/admin/settings",
  requirePermission("settings:write"),
  async (req, res): Promise<void> => {
    const parsed = UpdateAdminSettingsBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const actor = currentUserFromResponse(res);
    const value = JSON.stringify(parsed.data);
    await db
      .insert(siteSettingsTable)
      .values({
        key: "site",
        value,
        updatedBy: actor.id,
      })
      .onConflictDoUpdate({
        target: siteSettingsTable.key,
        set: {
          value,
          updatedBy: actor.id,
          updatedAt: new Date(),
        },
      });
    await writeAudit(actor.id, "site_settings_updated", "site_settings", "site", {
      settings: parsed.data,
    });
    res.json(UpdateAdminSettingsResponse.parse(parsed.data));
  },
);

router.get(
  "/admin/content",
  requirePermission("content:read"),
  async (req, res): Promise<void> => {
    const parsed = ListAdminContentQueryParams.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const items = await db
      .select()
      .from(managedContentTable)
      .where(
        and(
          parsed.data.kind
            ? eq(managedContentTable.kind, parsed.data.kind)
            : undefined,
          parsed.data.q?.trim()
            ? ilike(managedContentTable.title, `%${parsed.data.q.trim()}%`)
            : undefined,
        ),
      )
      .orderBy(desc(managedContentTable.updatedAt));
    res.json(ListAdminContentResponse.parse(items.map(contentResult)));
  },
);

router.post(
  "/admin/content",
  requirePermission("content:write"),
  async (req, res): Promise<void> => {
    const parsed = CreateAdminContentBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const data = parsed.data.data ?? {};
    const published = parsed.data.published ?? false;
    let validationError = validateAtlasContent(parsed.data.kind, data, published);
    if (!validationError && published && parsed.data.kind === "atlas_boundary") {
      validationError = await validateAtlasBoundaryFile(String(data.geojsonPath));
    }
    if (validationError) {
      res.status(400).json({ error: validationError });
      return;
    }
    const actor = currentUserFromResponse(res);
    try {
      const [created] = await db
        .insert(managedContentTable)
        .values({
          id: randomUUID(),
          kind: parsed.data.kind,
          title: parsed.data.title,
          description: parsed.data.description ?? "",
          body: parsed.data.body ?? "",
          imagePath: parsed.data.imagePath ?? "",
          published: parsed.data.published ?? false,
          scheduledDate: parsed.data.scheduledDate?.toISOString().slice(0, 10) ?? null,
          sortOrder: parsed.data.sortOrder ?? 0,
          data: parsed.data.data ?? {},
          createdBy: actor.id,
          updatedBy: actor.id,
        })
        .returning();
      await writeAudit(actor.id, "content_created", created.kind, created.id, {
        title: created.title,
      });
      res.status(201).json(CreateAdminContentResponse.parse(contentResult(created)));
    } catch (error) {
      req.log.error({ err: error }, "Failed to create content");
      res.status(500).json({ error: "Unable to create content" });
    }
  },
);

router.patch(
  "/admin/content/:id",
  requirePermission("content:write"),
  async (req, res): Promise<void> => {
    const params = UpdateAdminContentParams.safeParse(req.params);
    const parsed = UpdateAdminContentBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const [existing] = await db
      .select()
      .from(managedContentTable)
      .where(eq(managedContentTable.id, params.data.id))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: "Content item not found" });
      return;
    }
    const nextKind = parsed.data.kind ?? existing.kind;
    const nextData = parsed.data.data ?? existing.data;
    const nextPublished = parsed.data.published ?? existing.published;
    let validationError = validateAtlasContent(nextKind, nextData, nextPublished);
    if (!validationError && nextPublished && nextKind === "atlas_boundary") {
      validationError = await validateAtlasBoundaryFile(
        String((nextData as Record<string, unknown>).geojsonPath),
      );
    }
    if (validationError) {
      res.status(400).json({ error: validationError });
      return;
    }
    const changes = Object.fromEntries(
      Object.entries(parsed.data).filter(([, value]) => value !== undefined),
    );
    if (Object.keys(changes).length === 0) {
      res.status(400).json({ error: "No content changes were provided" });
      return;
    }
    const actor = currentUserFromResponse(res);
    try {
      const [updated] = await db
        .update(managedContentTable)
        .set({
          ...changes,
          updatedBy: actor.id,
          updatedAt: new Date(),
        })
        .where(eq(managedContentTable.id, params.data.id))
        .returning();
      if (!updated) {
        res.status(404).json({ error: "Content item not found" });
        return;
      }
      await writeAudit(actor.id, "content_updated", updated.kind, updated.id, {
        changedFields: Object.keys(changes),
      });
      res.json(UpdateAdminContentResponse.parse(contentResult(updated)));
    } catch (error) {
      req.log.error({ err: error, contentId: params.data.id }, "Failed to update content");
      res.status(500).json({ error: "Unable to update content" });
    }
  },
);

router.delete(
  "/admin/content/:id",
  requirePermission("content:write"),
  async (req, res): Promise<void> => {
    const params = DeleteAdminContentParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const actor = currentUserFromResponse(res);
    try {
      const [removed] = await db
        .delete(managedContentTable)
        .where(eq(managedContentTable.id, params.data.id))
        .returning();
      if (!removed) {
        res.status(404).json({ error: "Content item not found" });
        return;
      }
      await writeAudit(actor.id, "content_deleted", removed.kind, removed.id, {
        title: removed.title,
      });
      res.sendStatus(204);
    } catch (error) {
      req.log.error({ err: error, contentId: params.data.id }, "Failed to delete content");
      res.status(500).json({ error: "Unable to delete content" });
    }
  },
);

export default router;
