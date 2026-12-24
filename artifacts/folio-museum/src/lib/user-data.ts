import { localDate, recordDates } from "./activity.ts";

export type BookStatus = "currentlyReading" | "wantToRead" | "read" | "onHold";
export type Book = {
  id: string;
  title: string;
  author: string;
  pages: number;
  currentPage: number;
  genre: string;
  startDate: string;
  finishDate: string;
  status: BookStatus;
  rating: number;
  description: string;
  notes: string;
  quotes: string[];
  coverDataUrl: string;
  coverPath?: string;
  customShelves: string[];
  history: { date: string; page: number }[];
};
export type Session = {
  id: string;
  date: string;
  durationSeconds: number;
  bookId: string;
  pagesRead: number;
};
export type DiaryEntry = {
  id: string;
  date: string;
  bookId: string;
  pages: number;
  timeMinutes: number;
  mood: string;
  note: string;
  rating: number;
};
export type QuizResult = {
  id?: string;
  date: string;
  score: number;
  total?: number;
  quizId?: string;
};
export type UserSnapshot = {
  books: Book[];
  sessions: Session[];
  diary: DiaryEntry[];
  goal: number;
  completedLessons: string[];
  quizResults: QuizResult[];
  /** Days already earned for the streak; they survive deleting the records. */
  artActivityDates: string[];
  shelves: string[];
};

/**
 * Written by earlier versions for guests and for every account alike, so its
 * owner is unknown. It is never shown, changed or removed; it is only offered
 * for import after the server confirms that nobody else owns the records.
 */
const legacyKey = "list-leaf-v1";
const guestKey = "list-leaf-v2:guest";
const pendingKey = (userId: string) => `list-leaf-v2:pending:${userId}`;
const importedKey = (userId: string) => `list-leaf-v2:imported:${userId}`;

export function demoData(): UserSnapshot {
  const today = localDate();
  const book = {
    startDate: "", finishDate: "", rating: 0, description: "", notes: "",
    quotes: [], coverDataUrl: "", customShelves: [], history: [],
  };
  return {
    ...emptyData(),
    books: [
      {
        ...book, id: "b1", title: "Маленький принц", author: "Антуан де Сент-Экзюпери",
        pages: 96, currentPage: 64, genre: "Проза", startDate: today, status: "currentlyReading",
        description: "История о встрече, которая помогает увидеть главное.",
        quotes: ["Зорко одно лишь сердце. Самого главного глазами не увидишь."],
        customShelves: ["Вечернее чтение"], history: [{ date: today, page: 64 }],
      },
      {
        ...book, id: "b2", title: "Норвежский лес", author: "Харуки Мураками",
        pages: 384, currentPage: 0, genre: "Роман", status: "wantToRead",
      },
      {
        ...book, id: "b3", title: "Письма к молодому поэту", author: "Райнер Мария Рильке",
        pages: 128, currentPage: 128, genre: "Эссе", startDate: "2025-02-10",
        finishDate: "2025-03-02", status: "read", rating: 5,
        notes: "Тихая книга, к которой хочется возвращаться.",
        quotes: ["Будьте терпеливы ко всему нерешённому в вашем сердце."],
        customShelves: ["Любимое"],
      },
      {
        ...book, id: "b4", title: "Сад на краю света", author: "Клэр Кигэн",
        pages: 176, currentPage: 0, genre: "Современная проза", status: "onHold",
      },
    ],
    diary: [
      {
        id: "d1", date: today, bookId: "b1", pages: 12, timeMinutes: 26, mood: "Спокойно",
        note: "Несколько страниц перед сном — и день стал тише.", rating: 0,
      },
    ],
    shelves: ["Вечернее чтение", "Любимое"],
  };
}

export function emptyData(): UserSnapshot {
  return {
    books: [], sessions: [], diary: [], goal: 24, completedLessons: [],
    quizResults: [], artActivityDates: [], shelves: [],
  };
}

const list = <T>(value: T[] | undefined): T[] => (Array.isArray(value) ? value : []);

export function normalizeData(value: Partial<UserSnapshot> | null | undefined): UserSnapshot {
  const source = value ?? {};
  return {
    books: list(source.books).map((book) => ({
      ...book,
      coverDataUrl: book.coverDataUrl ?? "",
      coverPath: book.coverPath ?? "",
      customShelves: list(book.customShelves),
      history: list(book.history),
      quotes: list(book.quotes),
    })),
    sessions: list(source.sessions),
    diary: list(source.diary),
    goal: Number.isFinite(source.goal) ? Number(source.goal) : 24,
    completedLessons: list(source.completedLessons),
    quizResults: list(source.quizResults),
    artActivityDates: list(source.artActivityDates),
    shelves: list(source.shelves),
  };
}

export function hasUserData(data: UserSnapshot): boolean {
  return [
    data.books, data.sessions, data.diary, data.completedLessons,
    data.quizResults, data.artActivityDates, data.shelves,
  ].some((items) => items.length > 0);
}

export function recordIds(data: UserSnapshot): string[] {
  return [...data.books, ...data.sessions, ...data.diary, ...data.quizResults]
    .map(({ id }) => id)
    .filter((id): id is string => Boolean(id));
}

/** Drops the untouched demo set, so an import carries only real records. */
export function withoutDemo(data: UserSnapshot): UserSnapshot {
  const demo = new Map(demoData().books.map((book) => [book.id, book]));
  const books = data.books.filter((book) => {
    const original = demo.get(book.id);
    if (!original) return true;
    const essence = ({ id, startDate, history, coverPath, ...rest }: Book) =>
      JSON.stringify([Object.entries(rest).sort(), history.length]);
    return essence(book) !== essence(original);
  });
  const real = {
    ...data,
    books,
    sessions: data.sessions.filter(({ id }) => id !== "s1"),
    diary: data.diary.filter(({ id }) => id !== "d1"),
  };
  const demoDate = data.sessions.find(({ id }) => id === "s1")?.date;
  const demoShelves = new Set(demoData().shelves);
  return {
    ...real,
    artActivityDates: data.artActivityDates.filter(
      (date) => date !== demoDate || recordDates(real).includes(date),
    ),
    shelves: data.shelves.filter(
      (shelf) => !demoShelves.has(shelf) || books.some((book) => book.customShelves.includes(shelf)),
    ),
  };
}

/** Lays unsynced local changes over the server copy without losing either. */
export function mergeData(remote: UserSnapshot, local: UserSnapshot): UserSnapshot {
  const merge = <T extends { id?: string }>(ours: T[], theirs: T[]) => {
    const seen = new Set(ours.map(({ id }) => id));
    return [...ours, ...theirs.filter(({ id }) => !seen.has(id))];
  };
  const union = (a: string[], b: string[]) => [...new Set([...a, ...b])];
  return {
    books: merge(local.books, remote.books),
    sessions: merge(local.sessions, remote.sessions),
    diary: merge(local.diary, remote.diary),
    quizResults: merge(local.quizResults, remote.quizResults),
    goal: local.goal,
    completedLessons: union(remote.completedLessons, local.completedLessons),
    artActivityDates: union(remote.artActivityDates, local.artActivityDates),
    shelves: union(remote.shelves, local.shelves),
  };
}

/** Records every day earned by a change, including days whose record is deleted. */
export function withEarnedDays(previous: UserSnapshot, next: UserSnapshot): UserSnapshot {
  const days = new Set([
    ...next.artActivityDates,
    ...recordDates(previous),
    ...recordDates(next),
  ]);
  return days.size === next.artActivityDates.length
    ? next
    : { ...next, artActivityDates: [...days] };
}

function read(key: string): UserSnapshot | null {
  try {
    const value = localStorage.getItem(key);
    return value ? normalizeData(JSON.parse(value) as Partial<UserSnapshot>) : null;
  } catch {
    return null;
  }
}

function write(key: string, data: UserSnapshot): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export const readLegacy = () => read(legacyKey);
export const readGuest = () => read(guestKey);
export const writeGuest = (data: UserSnapshot) => write(guestKey, data);
export const readPending = (userId: string) => read(pendingKey(userId));
export const writePending = (userId: string, data: UserSnapshot) => write(pendingKey(userId), data);
export function clearPending(userId: string): void {
  try {
    localStorage.removeItem(pendingKey(userId));
  } catch {
    // Storage is unavailable, so there was nothing to keep.
  }
}

/** Moves imported guest records under their new owner, out of other accounts' reach. */
export function assignGuestTo(userId: string): void {
  const guest = readGuest();
  if (!guest) return;
  write(importedKey(userId), guest);
  try {
    localStorage.removeItem(guestKey);
  } catch {
    // Storage is unavailable; nothing was persisted.
  }
}
