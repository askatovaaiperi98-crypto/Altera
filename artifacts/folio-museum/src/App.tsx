import { useEffect, useRef, type ReactNode } from "react";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { ClerkProvider, SignIn, SignUp, useAuth, useClerk } from "@clerk/react";
import { publishableKeyFromHost } from "@clerk/react/internal";
import { ruRU } from "@clerk/localizations";
import { shadcn } from "@clerk/themes";
import { ErrorBoundary } from "@/components/error-boundary";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import "@/components/auth.css";
import { Link, Route, Switch, useLocation, Router as WouterRouter } from "wouter";
import BookMetadataPanel from "@/components/BookMetadataPanel";
import Shell from "@/components/Shell";
import ArtStreakCard from "@/components/ArtStreakCard";
import PictureOfDay from "@/components/PictureOfDay";
import ShelfManager from "@/components/ShelfManager";
import AdminPanel from "@/components/AdminPanel";
import Pages from "@/pages/Pages";
import AddBookForm from "@/pages/AddBookForm";
import Atlas from "@/pages/Atlas";
import { StoreProvider } from "@/lib/store";
import {
  getGetCurrentUserQueryKey,
  useGetCurrentUser,
} from "@workspace/api-client-react";

const queryClient = new QueryClient();
const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");
const clerkPubKey = publishableKeyFromHost(
  window.location.hostname,
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY,
);
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;

if (!clerkPubKey) {
  throw new Error("Missing VITE_CLERK_PUBLISHABLE_KEY");
}

const Home=()=> <><Pages page="home"/><PictureOfDay/><ArtStreakCard/></>;
const Library=()=> <><Pages page="library"/><ShelfManager/></>;
const AddBook=()=> <AddBookForm/>;
const BookDetail=()=> <><Pages page="detail"/><BookMetadataPanel/></>;
const Stopwatch=()=> <Pages page="stopwatch"/>;
const Diary=()=> <Pages page="diary"/>;
const Museum=()=> <Pages page="museum"/>;
const Courses=()=> <Pages page="courses"/>;
const Renaissance=()=> <Pages page="renaissance"/>;
const Quiz=()=> <Pages page="quiz"/>;
const SearchPage=()=> <Pages page="search"/>;
const Recommendations=()=> <Pages page="recommendations"/>;
const Profile=()=> <><Pages page="profile"/><ArtStreakCard/></>;

function Router() {
  return <RoutedErrorBoundary><Shell><Switch>
    <Route path="/" component={Home}/>
    <Route path="/library" component={Library}/>
    <Route path="/books/add" component={AddBook}/>
    <Route path="/books/:id" component={BookDetail}/>
    <Route path="/stopwatch" component={Stopwatch}/>
    <Route path="/diary" component={Diary}/>
    <Route path="/museum" component={Museum}/>
    <Route path="/atlas" component={Atlas}/>
    <Route path="/courses" component={Courses}/>
    <Route path="/courses/renaissance" component={Renaissance}/>
    <Route path="/quiz" component={Quiz}/>
    <Route path="/search" component={SearchPage}/>
    <Route path="/recommendations" component={Recommendations}/>
    <Route path="/profile" component={Profile}/>
    <Route><Pages page="not-found"/></Route>
  </Switch></Shell></RoutedErrorBoundary>;
}

function stripBase(path: string): string {
  return basePath && path.startsWith(basePath)
    ? path.slice(basePath.length) || "/"
    : path;
}

function ClerkQueryClientCacheInvalidator() {
  const { addListener } = useClerk();
  const client = useQueryClient();
  const previousUserId = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    const unsubscribe = addListener(({ user }) => {
      const userId = user?.id ?? null;
      if (
        previousUserId.current !== undefined &&
        previousUserId.current !== userId
      ) {
        client.clear();
      }
      previousUserId.current = userId;
    });
    return unsubscribe;
  }, [addListener, client]);

  return null;
}

function SignInPage() {
  return (
    <div className="auth-page">
      <div className="auth-card">
        <p className="auth-brand">Лист</p>
        <SignIn
          routing="path"
          path={`${basePath}/sign-in`}
          signUpUrl={`${basePath}/sign-up`}
          fallbackRedirectUrl={basePath || "/"}
        />
      </div>
    </div>
  );
}

function SignUpPage() {
  return (
    <div className="auth-page">
      <div className="auth-card">
        <p className="auth-brand">Лист</p>
        <SignUp
          routing="path"
          path={`${basePath}/sign-up`}
          signInUrl={`${basePath}/sign-in`}
          fallbackRedirectUrl={basePath || "/"}
        />
      </div>
    </div>
  );
}

function AuthenticationRequired() {
  const { isLoaded, isSignedIn } = useAuth();
  const profile = useGetCurrentUser({
    query: {
      enabled: isLoaded && !!isSignedIn,
      queryKey: getGetCurrentUserQueryKey(),
    },
  });
  const { signOut } = useClerk();

  if (!isLoaded || (isSignedIn && profile.isLoading)) {
    return <div className="auth-loading" role="status">Открываем Лист…</div>;
  }
  if (!isSignedIn) {
    return (
      <StoreProvider localOnly>
        <GuestRoutes />
        <Toaster />
      </StoreProvider>
    );
  }
  if (profile.isError || !profile.data || profile.data.status !== "active") {
    return (
      <main className="auth-landing">
        <div className="auth-landing-mark">Л</div>
        <p className="eyebrow">Доступ к аккаунту</p>
        <h1>Не удалось открыть пространство</h1>
        <p className="subtitle">
          Аккаунт может быть приостановлен, либо профиль ещё не готов. Повторите попытку или выйдите из аккаунта.
        </p>
        <div className="auth-landing-actions">
          <button className="btn btn-primary" onClick={() => void profile.refetch()}>Повторить</button>
          <button className="btn" onClick={() => void signOut({ redirectUrl: basePath || "/" })}>Выйти</button>
        </div>
      </main>
    );
  }

  return (
    <StoreProvider>
      <div className="signed-in-shell">
        <SignedInRoutes />
        <Toaster />
      </div>
    </StoreProvider>
  );
}

function GuestRoutes() {
  const [location] = useLocation();
  if (location === "/admin" || location.startsWith("/admin/")) {
    return (
      <main className="auth-landing">
        <div className="auth-landing-mark">Л</div>
        <p className="eyebrow">Панель управления</p>
        <h1>Войдите, чтобы продолжить</h1>
        <p className="subtitle">Административный раздел доступен только авторизованным пользователям с нужной ролью.</p>
        <div className="auth-landing-actions">
          <Link href="/sign-in" className="btn btn-primary">Войти</Link>
          <Link href="/" className="btn">На главную</Link>
        </div>
      </main>
    );
  }
  return <Router />;
}

function SignedInRoutes() {
  const [location] = useLocation();
  if (location === "/admin" || location.startsWith("/admin/")) {
    return <AdminPanel />;
  }
  return <Router />;
}

function ClerkRoutes() {
  const [, setLocation] = useLocation();
  return (
    <ClerkProvider
      publishableKey={clerkPubKey}
      proxyUrl={clerkProxyUrl}
      appearance={{
        theme: shadcn,
        variables: {
          colorPrimary: "#54704a",
          colorForeground: "#353a34",
          colorMutedForeground: "#898b82",
          colorBackground: "#fffefa",
          colorInput: "#fffefa",
          colorInputForeground: "#353a34",
          colorNeutral: "#e9e9df",
          fontFamily: "Inter, sans-serif",
          borderRadius: "14px",
        },
      }}
      localization={ruRU}
      signInUrl={`${basePath}/sign-in`}
      signUpUrl={`${basePath}/sign-up`}
      routerPush={(to) => setLocation(stripBase(to))}
      routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
    >
      <QueryClientProvider client={queryClient}>
        <ClerkQueryClientCacheInvalidator />
        <TooltipProvider>
          <Switch>
            <Route path="/sign-in/*?" component={SignInPage} />
            <Route path="/sign-up/*?" component={SignUpPage} />
            <Route>
              <AuthenticationRequired />
            </Route>
          </Switch>
        </TooltipProvider>
      </QueryClientProvider>
    </ClerkProvider>
  );
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function App() {
  return (
    <ErrorBoundary>
      <WouterRouter base={basePath}>
        <ClerkRoutes />
      </WouterRouter>
    </ErrorBoundary>
  );
}
export default App;
