import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useUser } from "@clerk/react";
import type { UserData } from "@workspace/api-client-react";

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
type QuizResult = { id?: string; date: string; score: number; total?: number; quizId?: string };
type LocalData = {
  books: Book[];
  sessions: Session[];
  diary: DiaryEntry[];
  goal: number;
  completedLessons: string[];
  quizResults: QuizResult[];
  artActivityDates: string[];
  shelves: string[];
};
type Setter<T> = (value: T | ((current: T) => T)) => void;
type Store = LocalData & {
  toast: string;
  setToast: (value: string) => void;
  setBooks: Setter<Book[]>;
  setSessions: Setter<Session[]>;
  setDiary: Setter<DiaryEntry[]>;
  setGoal: (value: number) => void;
  setLessons: Setter<string[]>;
  setQuizResults: Setter<QuizResult[]>;
  setArtActivityDates: Setter<string[]>;
  setShelves: Setter<string[]>;
  reset: () => void;
};

const today = new Date().toISOString().slice(0, 10);
const storageKey = "list-leaf-v1";
const backupKey = "list-leaf-v1-local-backup";
const seedBooks: Book[] = [
  {
    id: "b1",
    title: "Маленький принц",
    author: "Антуан де Сент-Экзюпери",
    pages: 96,
    currentPage: 64,
    genre: "Проза",
    startDate: today,
    finishDate: "",
    status: "currentlyReading",
    rating: 0,
    description: "История о встрече, которая помогает увидеть главное.",
    notes: "",
    quotes: ["Зорко одно лишь сердце. Самого главного глазами не увидишь."],
    coverDataUrl: "",
    customShelves: ["Вечернее чтение"],
    history: [{ date: today, page: 64 }],
  },
  {
    id: "b2",
    title: "Норвежский лес",
    author: "Харуки Мураками",
    pages: 384,
    currentPage: 0,
    genre: "Роман",
    startDate: "",
    finishDate: "",
    status: "wantToRead",
    rating: 0,
    description: "",
    notes: "",
    quotes: [],
    coverDataUrl: "",
    customShelves: [],
    history: [],
  },
  {
    id: "b3",
    title: "Письма к молодому поэту",
    author: "Райнер Мария Рильке",
    pages: 128,
    currentPage: 128,
    genre: "Эссе",
    startDate: "2025-02-10",
    finishDate: "2025-03-02",
    status: "read",
    rating: 5,
    description: "",
    notes: "Тихая книга, к которой хочется возвращаться.",
    quotes: ["Будьте терпеливы ко всему нерешённому в вашем сердце."],
    coverDataUrl: "",
    customShelves: ["Любимое"],
    history: [],
  },
  {
    id: "b4",
    title: "Сад на краю света",
    author: "Клэр Кигэн",
    pages: 176,
    currentPage: 0,
    genre: "Современная проза",
    startDate: "",
    finishDate: "",
    status: "onHold",
    rating: 0,
    description: "",
    notes: "",
    quotes: [],
    coverDataUrl: "",
    customShelves: [],
    history: [],
  },
];

function initialData(): LocalData {
  return {
    books: seedBooks,
    sessions: [
      { id: "s1", date: today, durationSeconds: 1560, bookId: "b1", pagesRead: 12 },
    ],
    diary: [
      {
        id: "d1",
        date: today,
        bookId: "b1",
        pages: 12,
        timeMinutes: 26,
        mood: "Спокойно",
        note: "Несколько страниц перед сном — и день стал тише.",
        rating: 0,
      },
    ],
    goal: 24,
    completedLessons: ["intro"],
    quizResults: [],
    artActivityDates: [today],
    shelves: ["Вечернее чтение", "Любимое"],
  };
}

function emptyData(): LocalData {
  return {
    books: [],
    sessions: [],
    diary: [],
    goal: 24,
    completedLessons: [],
    quizResults: [],
    artActivityDates: [],
    shelves: [],
  };
}

function normalizeData(value: Partial<LocalData> | null | undefined): LocalData {
  const source = value ?? {};
  return {
    books: (Array.isArray(source.books) ? source.books : []).map((book) => ({
      ...book,
      coverDataUrl: book.coverDataUrl ?? "",
      coverPath: book.coverPath ?? "",
      customShelves: Array.isArray(book.customShelves) ? book.customShelves : [],
      history: Array.isArray(book.history) ? book.history : [],
      quotes: Array.isArray(book.quotes) ? book.quotes : [],
    })),
    sessions: Array.isArray(source.sessions) ? source.sessions : [],
    diary: Array.isArray(source.diary) ? source.diary : [],
    goal: Number.isFinite(source.goal) ? Number(source.goal) : 24,
    completedLessons: Array.isArray(source.completedLessons) ? source.completedLessons : [],
    quizResults: Array.isArray(source.quizResults) ? source.quizResults : [],
    artActivityDates: Array.isArray(source.artActivityDates) ? source.artActivityDates : [],
    shelves: Array.isArray(source.shelves) ? source.shelves : [],
  };
}

function readLocalSnapshot(): LocalData | null {
  try {
    const value = localStorage.getItem(storageKey);
    return value ? normalizeData(JSON.parse(value) as Partial<LocalData>) : null;
  } catch {
    return null;
  }
}

function hasUserData(data: LocalData): boolean {
  return data.books.length > 0 ||
    data.sessions.length > 0 ||
    data.diary.length > 0 ||
    data.completedLessons.length > 0 ||
    data.quizResults.length > 0 ||
    data.artActivityDates.length > 0 ||
    data.shelves.length > 0;
}

async function readResponse(response: Response): Promise<any> {
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(payload.error || `Request failed (${response.status})`);
  }
  return response.json();
}

function MigrationReview({
  data,
  onImport,
  onStartFresh,
  busy,
  error,
}: {
  data: LocalData;
  onImport: () => void;
  onStartFresh: () => void;
  busy: boolean;
  error: string;
}) {
  const minutes = Math.floor(
    data.sessions.reduce((sum, session) => sum + (session.durationSeconds || 0), 0) / 60,
  );
  return (
    <div className="migration-scrim">
      <section className="migration-card" role="dialog" aria-modal="true" aria-labelledby="migration-title">
        <p className="eyebrow">Перенос данных</p>
        <h2 id="migration-title">Нашли записи в этом браузере</h2>
        <p className="subtitle">
          Просмотрите состав и подтвердите импорт. Исходную копию мы сохраним в браузере.
        </p>
        <div className="migration-counts">
          <div><strong>{data.books.length}</strong><span>книг</span></div>
          <div><strong>{data.diary.length}</strong><span>записей дневника</span></div>
          <div><strong>{data.sessions.length}</strong><span>сеансов чтения</span></div>
          <div><strong>{minutes}</strong><span>минут чтения</span></div>
          <div><strong>{data.completedLessons.length}</strong><span>уроков</span></div>
        </div>
        {error && <p className="migration-error" role="alert">{error}</p>}
        <div className="migration-actions">
          <button className="btn btn-primary" type="button" onClick={onImport} disabled={busy}>
            {busy ? "Переносим…" : "Подтвердить импорт"}
          </button>
          <button className="btn" type="button" onClick={onStartFresh} disabled={busy}>
            Начать без переноса
          </button>
        </div>
        <p className="migration-footnote">
          При выборе «Начать без переноса» локальная копия останется в браузере, а аккаунт начнётся пустым.
        </p>
      </section>
    </div>
  );
}

const Context = createContext<Store | null>(null);

export function StoreProvider({
  children,
  localOnly = false,
}: {
  children: ReactNode;
  localOnly?: boolean;
}) {
  const { user } = useUser();
  const localAtStart = useRef<LocalData | null>(readLocalSnapshot());
  const shouldReviewLocal = useRef(Boolean(localAtStart.current));
  const [data, setData] = useState<LocalData>(
    () => localAtStart.current ?? initialData(),
  );
  const [toast, setToast] = useState("");
  const [syncState, setSyncState] = useState<"loading" | "ready" | "review" | "error">(
    localOnly ? "ready" : "loading",
  );
  const [migrationBusy, setMigrationBusy] = useState(false);
  const [migrationError, setMigrationError] = useState("");
  const syncEnabled = useRef(false);
  const currentUserId = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (localOnly) {
      currentUserId.current = undefined;
      syncEnabled.current = false;
      setSyncState("ready");
      return;
    }
    if (!user?.id || currentUserId.current === user.id) return;
    currentUserId.current = user.id;
    syncEnabled.current = false;
    setSyncState("loading");
    fetch("/api/me/data", { credentials: "include" })
      .then(readResponse)
      .then((payload) => {
        const remote = normalizeData(payload.data as Partial<LocalData>);
        const remoteExists = hasUserData(remote);
        if (remoteExists || payload.importedAt) {
          if (localAtStart.current) {
            try {
              if (!localStorage.getItem(backupKey)) {
                localStorage.setItem(backupKey, JSON.stringify(localAtStart.current));
              }
            } catch {
              setToast("Не удалось сохранить резервную копию локальных записей.");
            }
          }
          setData(remote);
          syncEnabled.current = true;
          setSyncState("ready");
          return;
        }

        if (shouldReviewLocal.current && localAtStart.current && hasUserData(localAtStart.current)) {
          setData(localAtStart.current);
          setSyncState("review");
          return;
        }

        setData(emptyData());
        syncEnabled.current = true;
        setSyncState("ready");
      })
      .catch((error: unknown) => {
        setMigrationError(error instanceof Error ? error.message : "Не удалось загрузить данные.");
        setSyncState("error");
      });
  }, [user?.id, localOnly]);

  useEffect(() => {
    if (syncState === "loading" || syncState === "error") return;
    if (syncState !== "review") {
      try {
        localStorage.setItem(storageKey, JSON.stringify(data));
      } catch {
        setToast("Хранилище браузера заполнено. Проверьте резервную копию.");
      }
    }
    if (localOnly || !syncEnabled.current || syncState !== "ready") return;
    const timer = window.setTimeout(() => {
      fetch("/api/me/data", {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      })
        .then(readResponse)
        .catch(() => setToast("Изменение сохранено локально, но не удалось синхронизировать его с аккаунтом."));
    }, 700);
    return () => window.clearTimeout(timer);
  }, [data, syncState, localOnly]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 3600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const completeImport = async (importData: LocalData) => {
    setMigrationBusy(true);
    setMigrationError("");
    const importId = crypto.randomUUID();
    try {
      if (localAtStart.current) {
        localStorage.setItem(backupKey, JSON.stringify(localAtStart.current));
      }
      const payload = await readResponse(
        await fetch("/api/me/import", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ importId, data: importData }),
        }),
      );
      const importedData = normalizeData(payload.data as Partial<LocalData>);
      setData(importedData);
      shouldReviewLocal.current = false;
      syncEnabled.current = true;
      setSyncState("ready");
      setToast("Данные аккаунта готовы к работе.");
    } catch (error) {
      setMigrationError(error instanceof Error ? error.message : "Импорт не завершился.");
    } finally {
      setMigrationBusy(false);
    }
  };

  const value = useMemo<Store>(
    () => ({
      ...data,
      toast,
      setToast,
      setBooks: (value) =>
        setData((current) => ({
          ...current,
          books: typeof value === "function" ? value(current.books) : value,
        })),
      setSessions: (value) =>
        setData((current) => ({
          ...current,
          sessions: typeof value === "function" ? value(current.sessions) : value,
        })),
      setDiary: (value) =>
        setData((current) => ({
          ...current,
          diary: typeof value === "function" ? value(current.diary) : value,
        })),
      setGoal: (goal) => setData((current) => ({ ...current, goal })),
      setLessons: (value) =>
        setData((current) => {
          const completedLessons =
            typeof value === "function" ? value(current.completedLessons) : value;
          return {
            ...current,
            completedLessons,
            artActivityDates: [...new Set([...current.artActivityDates, today])],
          };
        }),
      setQuizResults: (quizResults) =>
        setData((current) => {
          const nextQuizResults =
            typeof quizResults === "function"
              ? quizResults(current.quizResults)
              : quizResults;
          return {
            ...current,
            quizResults: nextQuizResults,
            artActivityDates: [...new Set([...current.artActivityDates, today])],
          };
        }),
      setArtActivityDates: (value) =>
        setData((current) => ({
          ...current,
          artActivityDates:
            typeof value === "function" ? value(current.artActivityDates) : value,
        })),
      setShelves: (value) =>
        setData((current) => ({
          ...current,
          shelves: typeof value === "function" ? value(current.shelves) : value,
        })),
      reset: () => {
        setData(initialData());
        setToast("Демо-данные восстановлены.");
      },
    }),
    [data, toast],
  );

  if (syncState === "loading") {
    return <div className="auth-loading" role="status">Загружаем ваши записи…</div>;
  }
  if (syncState === "error") {
    return (
      <div className="auth-loading auth-load-error" role="alert">
        <p>Не удалось загрузить данные аккаунта.</p>
        <button className="btn" onClick={() => window.location.reload()}>Повторить</button>
      </div>
    );
  }

  return (
    <Context.Provider value={value}>
      {children}
      {syncState === "review" && localAtStart.current && (
        <MigrationReview
          data={localAtStart.current}
          onImport={() => void completeImport(localAtStart.current!)}
          onStartFresh={() => void completeImport(emptyData())}
          busy={migrationBusy}
          error={migrationError}
        />
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
    </Context.Provider>
  );
}

export function useStore() {
  const value = useContext(Context);
  if (!value) throw new Error("StoreProvider missing");
  return value;
}

export const makeId = () =>
  `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export const formatDate = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
