import {
  date,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { usersTable } from "./access";

export type BookHistoryPoint = { date: string; page: number };

export const booksTable = pgTable("books", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  author: text("author").notNull(),
  pages: integer("pages").notNull(),
  currentPage: integer("current_page").notNull().default(0),
  genre: text("genre").notNull().default(""),
  startDate: text("start_date").notNull().default(""),
  finishDate: text("finish_date").notNull().default(""),
  status: text("status").notNull(),
  rating: integer("rating").notNull().default(0),
  description: text("description").notNull().default(""),
  notes: text("notes").notNull().default(""),
  quotes: jsonb("quotes").$type<string[]>().notNull().default([]),
  coverDataUrl: text("cover_data_url").notNull().default(""),
  coverPath: text("cover_path").notNull().default(""),
  customShelves: jsonb("custom_shelves").$type<string[]>().notNull().default([]),
  history: jsonb("history")
    .$type<BookHistoryPoint[]>()
    .notNull()
    .default([]),
});

export const readingSessionsTable = pgTable("reading_sessions", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  date: text("date").notNull(),
  durationSeconds: integer("duration_seconds").notNull(),
  bookId: text("book_id").notNull().default(""),
  pagesRead: integer("pages_read").notNull().default(0),
});

export const diaryEntriesTable = pgTable("diary_entries", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  date: text("date").notNull(),
  bookId: text("book_id").notNull().default(""),
  pages: integer("pages").notNull().default(0),
  timeMinutes: integer("time_minutes").notNull().default(0),
  mood: text("mood").notNull().default(""),
  note: text("note").notNull().default(""),
  rating: integer("rating").notNull().default(0),
});

export const userStatsTable = pgTable("user_stats", {
  userId: text("user_id")
    .primaryKey()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  yearlyGoal: integer("yearly_goal").notNull().default(24),
  shelves: jsonb("shelves").$type<string[]>().notNull().default([]),
  artActivityDates: jsonb("art_activity_dates")
    .$type<string[]>()
    .notNull()
    .default([]),
});

export const lessonCompletionsTable = pgTable(
  "lesson_completions",
  {
    userId: text("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    lessonId: text("lesson_id").notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.lessonId] })],
);

export const quizResultsTable = pgTable("quiz_results", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  date: text("date").notNull(),
  score: integer("score").notNull(),
  total: integer("total").notNull().default(0),
  quizId: text("quiz_id").notNull().default(""),
});

export const userAchievementsTable = pgTable(
  "user_achievements",
  {
    userId: text("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    achievementId: text("achievement_id").notNull(),
    progress: integer("progress").notNull().default(0),
    unlockedAt: timestamp("unlocked_at", { withTimezone: true }),
  },
  (table) => [primaryKey({ columns: [table.userId, table.achievementId] })],
);

export const userMigrationsTable = pgTable("user_migrations", {
  userId: text("user_id")
    .primaryKey()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  importedAt: timestamp("imported_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  importId: text("import_id").notNull(),
});
