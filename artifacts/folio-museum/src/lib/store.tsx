import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useUser } from "@clerk/react";
import {
  assignGuestTo,
  clearPending,
  demoData,
  emptyData,
  hasUserData,
  mergeData,
  normalizeData,
  readGuest,
  readLegacy,
  readPending,
  recordIds,
  withEarnedDays,
  withoutDemo,
  writeGuest,
  writePending,
  type Book,
  type DiaryEntry,
  type QuizResult,
  type Session,
  type UserSnapshot,
} from "@/lib/user-data";
import { localDate } from "@/lib/activity";

export type { Book, BookStatus, DiaryEntry, Session } from "@/lib/user-data";

type Setter<T> = (value: T | ((current: T) => T)) => void;
type Store = UserSnapshot & {
  /** False for guests, whose records live only in this browser. */
  isAccount: boolean;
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
  /** Counts today towards the streak; repeated calls change nothing. */
  markActivity: () => void;
  reset: () => void;
};

const saveDelayMs = 700;
const retryDelayMs = 15_000;

class RequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** Every call names the account it is for; the server compares it to the session. */
async function accountRequest(userId: string, path: string, method = "GET", body?: unknown): Promise<any> {
  const response = await fetch(`/api/me/${path}`, {
    method,
    credentials: "include",
    cache: "no-store",
    headers: {
      "X-Account-Id": userId,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new RequestError(payload.error || `Request failed (${response.status})`, response.status);
  }
  return response.json();
}

type ImportCandidate = { source: "guest" | "legacy"; data: UserSnapshot };

/** Finds browser records that this new account may take over, if there are any. */
async function findImportCandidate(userId: string): Promise<ImportCandidate | null> {
  const guest = readGuest();
  if (guest) {
    const data = withoutDemo(guest);
    if (hasUserData(data)) return { source: "guest", data };
  }
  const legacy = readLegacy();
  if (!legacy) return null;
  const data = withoutDemo(legacy);
  if (!hasUserData(data)) return null;
  const { claimable } = await accountRequest(userId, "import/check", "POST", {
    recordIds: recordIds(data),
  });
  return claimable ? { source: "legacy", data } : null;
}

function MigrationReview({
  data,
  onImport,
  onStartFresh,
  busy,
  error,
}: {
  data: UserSnapshot;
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
          Перенесите их в свой аккаунт, только если это ваши записи. Копия останется в этом браузере.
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
  if (!localOnly && !user) {
    return <div className="auth-loading" role="status">Загружаем ваши записи…</div>;
  }
  const userId = localOnly ? null : user!.id;
  // The key gives every account (and the guest) its own state: nothing held in
  // memory for one of them can survive into another.
  return <AccountStore key={userId ?? "guest"} userId={userId}>{children}</AccountStore>;
}

function AccountStore({ children, userId }: { children: ReactNode; userId: string | null }) {
  const [data, setData] = useState<UserSnapshot>(
    () => (userId ? emptyData() : readGuest() ?? demoData()),
  );
  const [toast, setToast] = useState("");
  const [syncState, setSyncState] = useState<"loading" | "ready" | "review" | "error">(
    userId ? "loading" : "ready",
  );
  const [candidate, setCandidate] = useState<ImportCandidate | null>(null);
  const [migrationBusy, setMigrationBusy] = useState(false);
  const [migrationError, setMigrationError] = useState("");
  const latest = useRef(data);
  latest.current = data;
  /** The snapshot that is already stored; anything else still has to be saved. */
  const saved = useRef(data);
  const saving = useRef(false);
  const mounted = useRef(true);
  const timer = useRef<number | undefined>(undefined);

  const adopt = useCallback((snapshot: UserSnapshot) => {
    saved.current = snapshot;
    setData(snapshot);
    setSyncState("ready");
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      window.clearTimeout(timer.current);
    };
  }, []);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    (async () => {
      const payload = await accountRequest(userId, "data");
      const remote = normalizeData(payload.data);
      const pending = readPending(userId);
      const found =
        pending || payload.importedAt || hasUserData(remote)
          ? null
          : await findImportCandidate(userId);
      if (cancelled) return;
      if (found) {
        setCandidate(found);
        setSyncState("review");
        return;
      }
      adopt(remote);
      // Changes that did not reach the server last time are saved again.
      if (pending) setData(mergeData(remote, pending));
    })().catch(() => {
      if (!cancelled) setSyncState("error");
    });
    return () => {
      cancelled = true;
    };
  }, [userId, adopt]);

  // One request at a time, always with the newest snapshot, so an older save
  // can never land on top of a newer one.
  const save = useCallback(async () => {
    if (!userId || saving.current || latest.current === saved.current) return;
    const snapshot = latest.current;
    saving.current = true;
    let nextDelay: number | null = null;
    try {
      await accountRequest(userId, "data", "PUT", snapshot);
      saved.current = snapshot;
      if (latest.current === snapshot) clearPending(userId);
      else nextDelay = 0;
    } catch (error) {
      const status = error instanceof RequestError ? error.status : 0;
      if (status === 409) {
        setToast("В браузере открыт другой аккаунт. Обновите страницу.");
      } else {
        setToast("Не удалось сохранить изменения в аккаунте. Попробуем ещё раз.");
        if (status !== 400 && status !== 413) nextDelay = retryDelayMs;
      }
    } finally {
      saving.current = false;
    }
    if (nextDelay !== null && mounted.current) {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void save(), nextDelay);
    }
  }, [userId]);

  useEffect(() => {
    if (syncState !== "ready" || data === saved.current) return;
    if (!userId) {
      if (writeGuest(data)) saved.current = data;
      else setToast("Хранилище браузера заполнено. Скачайте копию данных в профиле.");
      return;
    }
    writePending(userId, data);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void save(), saveDelayMs);
  }, [data, syncState, userId, save]);

  // Picks up changes made on another device or tab when this one is reopened.
  useEffect(() => {
    if (!userId || syncState !== "ready") return;
    const refresh = async () => {
      if (document.visibilityState !== "visible") return;
      const before = latest.current;
      if (saving.current || before !== saved.current) return;
      try {
        const remote = normalizeData((await accountRequest(userId, "data")).data);
        const untouched = latest.current === before && saved.current === before && !saving.current;
        if (mounted.current && untouched && JSON.stringify(remote) !== JSON.stringify(before)) {
          adopt(remote);
        }
      } catch {
        // The current copy stays on screen; the next change reports problems.
      }
    };
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, [userId, syncState, adopt]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(""), 3600);
    return () => window.clearTimeout(id);
  }, [toast]);

  const completeImport = async (source: ImportCandidate["source"] | null, importData: UserSnapshot) => {
    if (!userId) return;
    setMigrationBusy(true);
    setMigrationError("");
    try {
      const payload = await accountRequest(userId, "import", "POST", {
        importId: crypto.randomUUID(),
        data: importData,
      });
      if (source === "guest") assignGuestTo(userId);
      if (!mounted.current) return;
      setCandidate(null);
      adopt(normalizeData(payload.data));
      setToast("Данные аккаунта готовы к работе.");
    } catch {
      setMigrationError("Не удалось завершить перенос. Попробуйте ещё раз.");
    } finally {
      setMigrationBusy(false);
    }
  };

  const value = useMemo<Store>(() => {
    const update = (change: (current: UserSnapshot) => Partial<UserSnapshot>) =>
      setData((current) => withEarnedDays(current, { ...current, ...change(current) }));
    const setter =
      <K extends keyof UserSnapshot>(key: K) =>
      (value: UserSnapshot[K] | ((current: UserSnapshot[K]) => UserSnapshot[K])) =>
        update((current) => ({
          [key]: typeof value === "function" ? value(current[key]) : value,
        }) as Partial<UserSnapshot>);
    const withToday = (dates: string[]) => [...new Set([...dates, localDate()])];
    return {
      ...data,
      isAccount: Boolean(userId),
      toast,
      setToast,
      setBooks: setter("books"),
      setSessions: setter("sessions"),
      setDiary: setter("diary"),
      setGoal: setter("goal"),
      setArtActivityDates: setter("artActivityDates"),
      setShelves: setter("shelves"),
      setLessons: (value) =>
        update((current) => {
          const completedLessons = [
            ...new Set(typeof value === "function" ? value(current.completedLessons) : value),
          ];
          const learned = completedLessons.some((id) => !current.completedLessons.includes(id));
          return {
            completedLessons,
            artActivityDates: learned
              ? withToday(current.artActivityDates)
              : current.artActivityDates,
          };
        }),
      setQuizResults: (value) =>
        update((current) => ({
          quizResults: (typeof value === "function" ? value(current.quizResults) : value).map(
            (result) => (result.id ? result : { ...result, id: makeId() }),
          ),
        })),
      markActivity: () =>
        update((current) => ({ artActivityDates: withToday(current.artActivityDates) })),
      reset: () => {
        setData(userId ? emptyData() : demoData());
        setToast(userId ? "Данные аккаунта очищены." : "Демо-данные восстановлены.");
      },
    };
  }, [data, toast, userId]);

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
      {syncState === "review" && candidate && (
        <MigrationReview
          data={candidate.data}
          onImport={() => void completeImport(candidate.source, candidate.data)}
          onStartFresh={() => void completeImport(null, emptyData())}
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
