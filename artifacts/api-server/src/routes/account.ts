import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, ne, notInArray } from "drizzle-orm";
import {
  Router,
  type IRouter,
  type Request,
  type RequestHandler,
  type Response,
} from "express";
import {
  CheckUserDataImportBody,
  CheckUserDataImportResponse,
  GetCurrentUserResponse,
  GetUserDataResponse,
  ImportUserDataBody,
  SaveUserDataBody,
} from "@workspace/api-zod";
import {
  activityLogsTable,
  booksTable,
  db,
  diaryEntriesTable,
  lessonCompletionsTable,
  quizResultsTable,
  readingSessionsTable,
  userMigrationsTable,
  userStatsTable,
  usersTable,
} from "@workspace/db";
import {
  currentUserFromResponse,
  requireCurrentUser,
} from "../middlewares/auth";

const router: IRouter = Router();

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type UserData = ReturnType<typeof SaveUserDataBody.parse>;

/** Ids of the demo records every guest browser starts with; nobody owns them. */
const demoRecordIds = new Set(["b1", "b2", "b3", "b4", "s1", "d1"]);

class ForeignRecordError extends Error {}

function recordIdsOf(data: UserData): string[] {
  return [...data.books, ...data.sessions, ...data.diary, ...data.quizResults]
    .map((record) => record.id)
    .filter((id): id is string => Boolean(id));
}

/** True when at least one of the ids is already stored under another account. */
async function hasForeignRecords(
  executor: Tx | typeof db,
  userId: string,
  ids: string[],
): Promise<boolean> {
  if (!ids.length) return false;
  for (const table of [
    booksTable,
    readingSessionsTable,
    diaryEntriesTable,
    quizResultsTable,
  ]) {
    const [foreign] = await executor
      .select({ id: table.id })
      .from(table)
      .where(and(inArray(table.id, ids), ne(table.userId, userId)))
      .limit(1);
    if (foreign) return true;
  }
  return false;
}

/** Demo ids are the same in every browser, so imported copies need fresh ones. */
function withFreshDemoIds(data: UserData): UserData {
  const fresh = new Map([...demoRecordIds].map((id) => [id, randomUUID()]));
  const swap = (id: string) => fresh.get(id) ?? id;
  return {
    ...data,
    books: data.books.map((book) => ({ ...book, id: swap(book.id) })),
    sessions: data.sessions.map((session) => ({
      ...session,
      id: swap(session.id),
      bookId: swap(session.bookId),
    })),
    diary: data.diary.map((entry) => ({
      ...entry,
      id: swap(entry.id),
      bookId: swap(entry.bookId),
    })),
  };
}

async function readUserData(userId: string) {
  const [
    books,
    sessions,
    diary,
    stats,
    lessons,
    quizResults,
    migration,
  ] = await Promise.all([
    db
      .select()
      .from(booksTable)
      .where(eq(booksTable.userId, userId))
      .orderBy(desc(booksTable.id)),
    db
      .select()
      .from(readingSessionsTable)
      .where(eq(readingSessionsTable.userId, userId))
      .orderBy(desc(readingSessionsTable.date), desc(readingSessionsTable.id)),
    db
      .select()
      .from(diaryEntriesTable)
      .where(eq(diaryEntriesTable.userId, userId))
      .orderBy(desc(diaryEntriesTable.date), desc(diaryEntriesTable.id)),
    db.select().from(userStatsTable).where(eq(userStatsTable.userId, userId)),
    db
      .select({ lessonId: lessonCompletionsTable.lessonId })
      .from(lessonCompletionsTable)
      .where(eq(lessonCompletionsTable.userId, userId)),
    db.select().from(quizResultsTable).where(eq(quizResultsTable.userId, userId)),
    db
      .select({ importedAt: userMigrationsTable.importedAt })
      .from(userMigrationsTable)
      .where(eq(userMigrationsTable.userId, userId)),
  ]);

  const [userStats] = stats;
  const [userMigration] = migration;
  return {
    data: {
      books: books.map((book) => ({
        ...book,
        coverPath: book.coverPath ?? "",
      })),
      sessions: sessions.map(({ id, date, durationSeconds, bookId, pagesRead }) => ({
        id,
        date,
        durationSeconds,
        bookId,
        pagesRead,
      })),
      diary: diary.map(
        ({ id, date, bookId, pages, timeMinutes, mood, note, rating }) => ({
          id,
          date,
          bookId,
          pages,
          timeMinutes,
          mood,
          note,
          rating,
        }),
      ),
      goal: userStats?.yearlyGoal ?? 24,
      completedLessons: lessons.map(({ lessonId }) => lessonId),
      quizResults: quizResults.map(({ id, date, score, total, quizId }) => ({
        id,
        date,
        score,
        total,
        quizId,
      })),
      artActivityDates: userStats?.artActivityDates ?? [],
      shelves: userStats?.shelves ?? [],
    },
    importedAt: userMigration?.importedAt.toISOString() ?? null,
  };
}

async function replaceUserData(
  tx: Tx,
  userId: string,
  data: UserData,
): Promise<void> {
  // Serialises concurrent saves of one account (two tabs, a retry, and so on).
  await tx
    .select({ id: usersTable.id })
    .from(usersTable)
    .where(eq(usersTable.id, userId))
    .for("update");
  if (await hasForeignRecords(tx, userId, recordIdsOf(data))) {
    throw new ForeignRecordError();
  }
  // A book's coverPath grants read access to that storage object, so a client
  // may only send back paths the server has already stored for this account.
  const knownCovers = new Set(
    (
      await tx
        .select({ coverPath: booksTable.coverPath })
        .from(booksTable)
        .where(eq(booksTable.userId, userId))
    ).map(({ coverPath }) => coverPath),
  );

  await tx.delete(booksTable).where(eq(booksTable.userId, userId));
  await tx
    .delete(readingSessionsTable)
    .where(eq(readingSessionsTable.userId, userId));
  await tx
    .delete(diaryEntriesTable)
    .where(eq(diaryEntriesTable.userId, userId));
  // Kept lessons are left in place so that completed_at stays truthful.
  await tx
    .delete(lessonCompletionsTable)
    .where(
      and(
        eq(lessonCompletionsTable.userId, userId),
        data.completedLessons.length
          ? notInArray(lessonCompletionsTable.lessonId, data.completedLessons)
          : undefined,
      ),
    );
  await tx.delete(quizResultsTable).where(eq(quizResultsTable.userId, userId));
  if (data.books.length) {
    await tx.insert(booksTable).values(
      data.books.map((book) => ({
        ...book,
        userId,
        coverPath:
          book.coverPath && knownCovers.has(book.coverPath)
            ? book.coverPath
            : "",
      })),
    );
  }
  if (data.sessions.length) {
    await tx
      .insert(readingSessionsTable)
      .values(data.sessions.map((session) => ({ ...session, userId })));
  }
  if (data.diary.length) {
    await tx
      .insert(diaryEntriesTable)
      .values(data.diary.map((entry) => ({ ...entry, userId })));
  }
  if (data.completedLessons.length) {
    await tx
      .insert(lessonCompletionsTable)
      .values(data.completedLessons.map((lessonId) => ({ userId, lessonId })))
      .onConflictDoNothing();
  }
  if (data.quizResults.length) {
    await tx.insert(quizResultsTable).values(
      data.quizResults.map((result) => ({
        id: result.id ?? randomUUID(),
        userId,
        date: result.date,
        score: result.score,
        total: result.total ?? 0,
        quizId: result.quizId ?? "",
      })),
    );
  }

  await tx
    .insert(userStatsTable)
    .values({
      userId,
      yearlyGoal: data.goal,
      shelves: data.shelves,
      artActivityDates: data.artActivityDates,
    })
    .onConflictDoUpdate({
      target: userStatsTable.userId,
      set: {
        yearlyGoal: data.goal,
        shelves: data.shelves,
        artActivityDates: data.artActivityDates,
      },
    });
}

function getUserId(res: Response): string {
  return currentUserFromResponse(res).id;
}

/**
 * The browser says which account it believes it is saving for. The owner always
 * comes from the verified session; this only refuses requests from a page that
 * still shows account A after the session has switched to account B.
 */
function requireSameAccount(required: boolean): RequestHandler {
  return (req, res, next) => {
    const claimed = req.get("x-account-id");
    if (claimed ? claimed !== getUserId(res) : required) {
      res.status(409).json({
        error: "This page was opened for another account. Reload it.",
        code: "account_mismatch",
      });
      return;
    }
    next();
  };
}

router.use("/me", (_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});

router.get("/me", requireCurrentUser, (_req: Request, res: Response) => {
  const user = currentUserFromResponse(res);
  res.json(
    GetCurrentUserResponse.parse({
      id: user.id,
      email: user.email,
      name: user.name,
      imageUrl: user.imageUrl,
      role: user.roleId,
      status: user.status,
    }),
  );
});

router.get("/me/data", requireCurrentUser, requireSameAccount(false), async (_req, res): Promise<void> => {
  const result = await readUserData(getUserId(res));
  res.json(
    GetUserDataResponse.parse({
      data: result.data,
      importedAt: result.importedAt,
    }),
  );
});

router.put("/me/data", requireCurrentUser, requireSameAccount(true), async (req, res): Promise<void> => {
  const parsed = SaveUserDataBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const userId = getUserId(res);
  try {
    await db.transaction(async (tx) => {
      await replaceUserData(tx, userId, parsed.data);
      await tx.insert(activityLogsTable).values({
        id: randomUUID(),
        userId,
        event: "reading_data_saved",
        metadata: JSON.stringify({
          books: parsed.data.books.length,
          diaryEntries: parsed.data.diary.length,
        }),
      });
    });
    const result = await readUserData(userId);
    res.json(
      GetUserDataResponse.parse({
        data: result.data,
        importedAt: result.importedAt,
      }),
    );
  } catch (error) {
    if (error instanceof ForeignRecordError) {
      res.status(409).json({
        error: "Some records belong to another account",
        code: "foreign_records",
      });
      return;
    }
    req.log.error({ err: error, userId }, "Failed to save account data");
    res.status(500).json({ error: "Unable to save account data" });
  }
});

router.post("/me/import/check", requireCurrentUser, async (req, res): Promise<void> => {
  const parsed = CheckUserDataImportBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const ids = parsed.data.recordIds.filter((id) => !demoRecordIds.has(id));
  // Without a single real record there is no evidence of who the data belongs to.
  const claimable =
    ids.length > 0 && !(await hasForeignRecords(db, getUserId(res), ids));
  res.json(CheckUserDataImportResponse.parse({ claimable }));
});

router.post("/me/import", requireCurrentUser, requireSameAccount(true), async (req, res): Promise<void> => {
  const parsed = ImportUserDataBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const userId = getUserId(res);
  try {
    const imported = await db.transaction(async (tx) => {
      const [migration] = await tx
        .insert(userMigrationsTable)
        .values({ userId, importId: parsed.data.importId })
        .onConflictDoNothing()
        .returning();
      if (!migration) return false;
      await replaceUserData(tx, userId, withFreshDemoIds(parsed.data.data));
      await tx.insert(activityLogsTable).values({
        id: randomUUID(),
        userId,
        event: "local_data_imported",
        metadata: JSON.stringify({
          importId: parsed.data.importId,
          books: parsed.data.data.books.length,
        }),
      });
      return true;
    });
    if (!imported) {
      res.status(409).json({ error: "A local data import has already completed" });
      return;
    }

    const result = await readUserData(userId);
    res.status(201).json(
      GetUserDataResponse.parse({
        data: result.data,
        importedAt: result.importedAt,
      }),
    );
  } catch (error) {
    if (error instanceof ForeignRecordError) {
      res.status(409).json({
        error: "Some records belong to another account",
        code: "foreign_records",
      });
      return;
    }
    req.log.error({ err: error, userId }, "Failed to import local account data");
    res.status(500).json({ error: "Unable to import local data" });
  }
});

export default router;
