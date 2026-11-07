import { Link, useLocation } from "wouter";
import {
  BookOpen,
  Search,
  Plus,
  Timer,
  NotebookPen,
  Palette,
  Sparkles,
  UserRound,
  Leaf,
  House,
  GalleryVerticalEnd,
  ShieldCheck,
  Map,
} from "lucide-react";
import type { ReactNode } from "react";
import { useAuth, useClerk } from "@clerk/react";
import {
  getGetCurrentUserQueryKey,
  useGetCurrentUser,
} from "@workspace/api-client-react";

const mainNav = [
  ["/", "Главная", House],
  ["/search", "Поиск", Search],
  ["/library", "Моя библиотека", BookOpen],
  ["/books/add", "Добавить книгу", Plus],
  ["/stopwatch", "Таймер чтения", Timer],
  ["/diary", "Дневник", NotebookPen],
  ["/courses", "Курсы искусства", Palette],
  ["/recommendations", "Подборки для меня", Sparkles],
] as const;

function AccountAccess() {
  const { isLoaded, isSignedIn } = useAuth();
  const { signOut } = useClerk();
  const profile = useGetCurrentUser({
    query: {
      enabled: isLoaded && Boolean(isSignedIn),
      queryKey: getGetCurrentUserQueryKey(),
    },
  });
  const hasAdminArea =
    profile.data?.role === "administrator" ||
    profile.data?.role === "moderator" ||
    profile.data?.role === "editor";

  if (!isLoaded) return null;
  return (
    <div className="account-access-bar">
      {!isSignedIn ? (
        <>
          <span>Гостевой режим: записи хранятся в этом браузере.</span>
          <Link href="/sign-in" className="account-access-link">Войти</Link>
          <Link href="/sign-up" className="account-access-primary">Создать аккаунт</Link>
        </>
      ) : (
        <>
          <span>
            {profile.data?.name || profile.data?.email || "Аккаунт"}
            {profile.isLoading ? " · загружаем профиль" : ""}
          </span>
          {hasAdminArea && (
            <Link href="/admin" className="account-access-link">
              <ShieldCheck size={14} /> Панель управления
            </Link>
          )}
          <button
            type="button"
            className="account-access-link"
            onClick={() => void signOut({ redirectUrl: "/" })}
          >
            Выйти
          </button>
        </>
      )}
    </div>
  );
}

export default function Shell({ children }: { children: ReactNode }) {
  const [path] = useLocation();
  const { isSignedIn } = useAuth();

  return (
    <div className="app-shell">
      <aside className="side-nav">
        <Link href="/" className="brand-mark">
          <span className="brand-leaf"><Leaf size={20} /></span>
          <span className="brand">Лист</span>
        </Link>
        <div className="nav-label">Моё пространство</div>
        {mainNav.map(([href, label, Icon]) => (
          <Link
            key={href}
            href={href}
            className={`nav-link ${path === href || (href === "/courses" && path.startsWith("/courses")) ? "active" : ""}`}
            data-testid={`link-nav-${href.replaceAll("/", "") || "home"}`}
          >
            <Icon />
            <span>{label}</span>
          </Link>
        ))}
        <div className="nav-bottom">
          <Link
            href="/museum"
            className={`nav-link ${path === "/museum" ? "active" : ""}`}
          >
            <GalleryVerticalEnd />
            <span>Виртуальный музей</span>
          </Link>
          <Link
            href="/atlas"
            className={`nav-link ${path === "/atlas" ? "active" : ""}`}
          >
            <Map />
            <span>Культурный атлас</span>
          </Link>
          <Link
            href="/profile"
            className={`nav-link ${path === "/profile" ? "active" : ""}`}
          >
            <UserRound />
            <span>Мой профиль</span>
          </Link>
          <div className="storage-note">
            {isSignedIn
              ? "Изменения сохраняются в аккаунте."
              : "В гостевом режиме записи доступны в этом браузере."}
          </div>
        </div>
      </aside>
      <main className="main-area">
        <AccountAccess />
        {children}
      </main>
      <nav className="mobile-bar">
        {[
          ["/", "Главная", House],
          ["/search", "Поиск", Search],
          ["/library", "Книги", BookOpen],
          ["/museum", "Музей", GalleryVerticalEnd],
          ["/atlas", "Атлас", Map],
          ["/profile", "Профиль", UserRound],
        ].map(([href, label, Icon]: any) => (
          <Link
            key={href}
            href={href}
            className={`mobile-link ${path === href ? "active" : ""}`}
          >
            <Icon size={18} />
            <span>{label}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
