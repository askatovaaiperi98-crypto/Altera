import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import {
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
} from "@workspace/db";
import {
  currentUserFromResponse,
  requireCurrentUser,
} from "../middlewares/auth";

const router: IRouter = Router();
const emptyData = {
  books: [],
  sessions: [],
  diary: [],
  goal: 24,
  completedLessons: [],
  quizResults: [],
  artActivityDates: [],
  shelves: [],
};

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
    db.select().from(booksTable).where(eq(booksTable.userId, userId)),
    db
      .select()
      .from(readingSessionsTable)
      .where(eq(readingSessionsTable.userId, userId)),
    db.select().from(diaryEntriesTable).where(eq(diaryEntriesTable.userId, userId)),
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

async function replaceUserData(tx: any, userId: string, data: any): Promise<void> {
  await tx.delete(booksTable).where(eq(booksTable.userId, userId));
  await tx
    .delete(readingSessionsTable)
    .where(eq(readingSessionsTable.userId, userId));
  await tx
    .delete(diaryEntriesTable)
    .where(eq(diaryEntriesTable.userId, userId));
  await tx
    .delete(lessonCompletionsTable)
    .where(eq(lessonCompletionsTable.userId, userId));
  await tx.delete(quizResultsTable).where(eq(quizResultsTable.userId, userId));
  if (data.books.length) {
    await tx.insert(booksTable).values(
      data.books.map((book: any) => ({
        ...book,
        userId,
        coverPath: book.coverPath ?? "",
      })),
    );
  }
  if (data.sessions.length) {
    await tx
      .insert(readingSessionsTable)
      .values(data.sessions.map((session: any) => ({ ...session, userId })));
  }
  if (data.diary.length) {
    await tx
      .insert(diaryEntriesTable)
      .values(data.diary.map((entry: any) => ({ ...entry, userId })));
  }
  if (data.completedLessons.length) {
    await tx.insert(lessonCompletionsTable).values(
      data.completedLessons.map((lessonId: string) => ({
        userId,
        lessonId,
      })),
    );
  }
  if (data.quizResults.length) {
    await tx.insert(quizResultsTable).values(
      data.quizResults.map((result: any) => ({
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

router.get("/me/data", requireCurrentUser, async (_req, res): Promise<void> => {
  const result = await readUserData(getUserId(res));
  res.json(
    GetUserDataResponse.parse({
      data: result.data,
      importedAt: result.importedAt,
    }),
  );
});

router.put("/me/data", requireCurrentUser, async (req, res): Promise<void> => {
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
    req.log.error({ err: error, userId }, "Failed to save account data");
    res.status(500).json({ error: "Unable to save account data" });
  }
});

router.post("/me/import", requireCurrentUser, async (req, res): Promise<void> => {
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
      await replaceUserData(tx, userId, parsed.data.data);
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
    req.log.error({ err: error, userId }, "Failed to import local account data");
    res.status(500).json({ error: "Unable to import local data" });
  }
});

export default router;
