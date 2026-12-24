import type { UserSnapshot } from "./user-data";

/** Demo records shipped with the guest library: never count as activity. */
const demoRecordIds = new Set(["s1", "d1"]);

/** Calendar date in the user's own time zone, as YYYY-MM-DD. */
export function localDate(date: Date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Moves a YYYY-MM-DD date by whole days; UTC maths keeps DST out of it. */
export function shiftDate(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

type ActivityRecords = Pick<
  UserSnapshot,
  "books" | "sessions" | "diary" | "quizResults"
>;

/** Days backed by a stored action: reading, a diary entry or a finished quiz. */
export function recordDates(data: ActivityRecords): string[] {
  const dates: string[] = [];
  for (const session of data.sessions) {
    if (demoRecordIds.has(session.id)) continue;
    if (session.durationSeconds > 0 || session.pagesRead > 0) dates.push(session.date);
  }
  for (const entry of data.diary) {
    if (demoRecordIds.has(entry.id)) continue;
    if (entry.pages > 0 || entry.timeMinutes > 0 || entry.note.trim()) dates.push(entry.date);
  }
  for (const book of data.books) {
    // The first point is where the reader started; only moving forward counts.
    book.history.forEach((point, index) => {
      if (index > 0 && point.page > book.history[index - 1].page) dates.push(point.date);
    });
  }
  for (const result of data.quizResults) dates.push(result.date);
  return dates.filter(isCalendarDate);
}

/** All active days. A day is in the set once, however many actions it had. */
export function activeDays(
  data: ActivityRecords & Pick<UserSnapshot, "artActivityDates">,
): Set<string> {
  return new Set([...data.artActivityDates.filter(isCalendarDate), ...recordDates(data)]);
}

export type StreakSummary = {
  current: number;
  best: number;
  total: number;
  activeToday: boolean;
};

export function summarizeStreak(days: Set<string>, today: string): StreakSummary {
  const past = [...days].filter((day) => day <= today).sort();
  let best = 0;
  let run = 0;
  past.forEach((day, index) => {
    run = index > 0 && shiftDate(past[index - 1], 1) === day ? run + 1 : 1;
    best = Math.max(best, run);
  });
  const last = past.at(-1);
  // Until today is over, a run that reached yesterday is still alive.
  const alive = last === today || last === shiftDate(today, -1);
  return {
    current: alive ? run : 0,
    best,
    total: past.length,
    activeToday: last === today,
  };
}

export type CalendarDay = { date: string; day: number } | null;

/** Weeks of a month, Monday first; null marks cells outside the month. */
export function monthGrid(year: number, month: number): CalendarDay[] {
  const offset = (new Date(year, month, 1).getDay() + 6) % 7;
  const length = new Date(year, month + 1, 0).getDate();
  const cells: CalendarDay[] = Array.from({ length: offset }, () => null);
  for (let day = 1; day <= length; day += 1) {
    cells.push({ date: localDate(new Date(year, month, day)), day });
  }
  while (cells.length % 7) cells.push(null);
  return cells;
}

export function daysLabel(count: number): string {
  const tens = count % 100;
  const ones = count % 10;
  if (tens >= 11 && tens <= 14) return "дней";
  if (ones === 1) return "день";
  return ones >= 2 && ones <= 4 ? "дня" : "дней";
}
