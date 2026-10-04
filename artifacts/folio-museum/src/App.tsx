import { type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ErrorBoundary } from "@/components/error-boundary";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Route, Switch, useLocation, Router as WouterRouter } from "wouter";
import BookMetadataPanel from "@/components/BookMetadataPanel";
import Shell from "@/components/Shell";
import ArtStreakCard from "@/components/ArtStreakCard";
import PictureOfDay from "@/components/PictureOfDay";
import ShelfManager from "@/components/ShelfManager";
import Pages from "@/pages/Pages";
import AddBookForm from "@/pages/AddBookForm";
import { StoreProvider } from "@/lib/store";

const queryClient = new QueryClient();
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
    <Route path="/courses" component={Courses}/>
    <Route path="/courses/renaissance" component={Renaissance}/>
    <Route path="/quiz" component={Quiz}/>
    <Route path="/search" component={SearchPage}/>
    <Route path="/recommendations" component={Recommendations}/>
    <Route path="/profile" component={Profile}/>
    <Route><Pages page="not-found"/></Route>
  </Switch></Shell></RoutedErrorBoundary>;
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function App() {
  return <QueryClientProvider client={queryClient}><TooltipProvider><StoreProvider>
    <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}><Router/></WouterRouter>
    <Toaster/>
  </StoreProvider></TooltipProvider></QueryClientProvider>;
}
export default App;
