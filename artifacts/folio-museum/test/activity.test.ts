import assert from "node:assert/strict";
import { test } from "node:test";
import {
  activeDays,
  daysLabel,
  localDate,
  monthGrid,
  recordDates,
  shiftDate,
  summarizeStreak,
} from "../src/lib/activity.ts";
import {
  demoData,
  emptyData,
  mergeData,
  withEarnedDays,
  withoutDemo,
  hasUserData,
  type Book,
} from "../src/lib/user-data.ts";

const today = "2026-03-02";
const streak = (...days: string[]) => summarizeStreak(new Set(days), today);
const session = (id: string, date: string) => ({
  id, date, durationSeconds: 600, bookId: "", pagesRead: 5,
});
const book = (id: string, history: Book["history"]): Book => ({
  ...demoData().books[1], id, history,
});

test("streak continues across a month boundary and includes today", () => {
  assert.deepEqual(streak("2026-02-28", "2026-03-01", today), {
    current: 3, best: 3, total: 3, activeToday: true,
  });
});

test("streak is kept until the end of today, and lost after a missed day", () => {
  assert.equal(streak("2026-02-28", "2026-03-01").current, 2);
  assert.equal(streak("2026-02-27", "2026-02-28").current, 0);
  assert.equal(streak("2026-02-27", "2026-02-28").best, 2);
  assert.equal(streak("2026-02-26", "2026-02-27", today).current, 1);
});

test("no activity gives zeroes and future days are ignored", () => {
  assert.deepEqual(streak(), { current: 0, best: 0, total: 0, activeToday: false });
  assert.equal(streak("2026-03-05").total, 0);
});

test("several actions on one day count once", () => {
  const data = { ...emptyData(), sessions: [session("x", today), session("y", today)], artActivityDates: [today, today] };
  assert.equal(activeDays(data).size, 1);
});

test("adding a book is not activity, moving forward in it is", () => {
  assert.deepEqual(recordDates({ ...emptyData(), books: [book("x", [{ date: today, page: 40 }])] }), []);
  const history = [
    { date: "2026-02-27", page: 40 }, { date: "2026-02-28", page: 60 },
    { date: "2026-03-01", page: 60 }, { date: today, page: 10 },
  ];
  assert.deepEqual(recordDates({ ...emptyData(), books: [book("x", history)] }), ["2026-02-28"]);
});

test("demo records never create a streak", () => {
  assert.equal(activeDays(demoData()).size, 0);
  assert.equal(hasUserData(withoutDemo(demoData())), false);
});

test("deleting a record keeps the day that was already earned", () => {
  const before = { ...emptyData(), sessions: [session("x", today)] };
  const after = withEarnedDays(before, { ...before, sessions: [] });
  assert.deepEqual(after.artActivityDates, [today]);
});

test("merging unsynced changes keeps both copies without duplicates", () => {
  const remote = { ...emptyData(), sessions: [session("a", today), session("b", today)] };
  const local = { ...emptyData(), sessions: [session("c", today), session("a", today)] };
  assert.deepEqual(mergeData(remote, local).sessions.map(({ id }) => id), ["c", "a", "b"]);
});

test("dates follow the local calendar, not UTC", () => {
  assert.equal(localDate(new Date(2026, 2, 2, 0, 5)), today);
  assert.equal(localDate(new Date(2026, 2, 2, 23, 55)), today);
  assert.equal(shiftDate("2026-03-01", -1), "2026-02-28");
});

test("month grid starts on Monday", () => {
  const grid = monthGrid(2026, 2);
  assert.equal(grid.length % 7, 0);
  assert.equal(grid.findIndex((cell) => cell?.day === 1), 6);
  assert.equal(grid.filter(Boolean).length, 31);
});

test("Russian plural forms", () => {
  assert.deepEqual([0, 1, 2, 5, 11, 21, 112].map(daysLabel), ["дней", "день", "дня", "дней", "дней", "день", "дней"]);
});
