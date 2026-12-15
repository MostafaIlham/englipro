import { lazy, Suspense, useEffect } from 'react'
import { Routes, Route, useLocation, useSearchParams } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext'
import { DailySummaryProvider } from './context/DailySummaryContext'
import Layout from './components/Layout'
import Home from './pages/Home'

// Lazy-load secondary routes for faster mobile load & clean chunking
const Login = lazy(() => import('./pages/auth/Login'))
const Register = lazy(() => import('./pages/auth/Register'))
const NewspaperPage = lazy(() => import('./pages/reader/NewspaperPage'))
const ReadingPortal = lazy(() => import('./pages/reader/ReadingPortal'))
const BookTocPage = lazy(() => import('./pages/books/BookTocPage'))
const BookReaderPage = lazy(() => import('./pages/books/BookReaderPage'))
const MyWords = lazy(() => import('./pages/words/MyWords'))
const DailyWords = lazy(() => import('./pages/words/DailyWords'))
const RevisionPage = lazy(() => import('./pages/RevisionPage'))
const IeltsVocabPage = lazy(() => import('./pages/words/IeltsVocabPage'))
const QuizPage = lazy(() => import('./pages/quiz/QuizPage'))
const ProgressPage = lazy(() => import('./pages/progress/ProgressPage'))
const MenuSettings = lazy(() => import('./pages/more/MenuSettings'))
const AdminPanel = lazy(() => import('./pages/admin/AdminPanel'))

function RouteLoader() {
  return (
    <div className="min-h-[50vh] flex items-center justify-center">
      <div className="w-7 h-7 rounded-full border-3 border-[#0A5C46] border-t-transparent animate-spin" />
    </div>
  )
}

function ScrollToTop() {
  const { pathname, search } = useLocation()
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
  }, [pathname, search])
  return null
}

function BookEntryRoute() {
  const [searchParams] = useSearchParams()
  const hasChapter = Boolean(searchParams.get('chapter')?.trim())
  return hasChapter ? <BookReaderPage /> : <BookTocPage mode="studio" />
}

export default function App() {
  return (
    <AuthProvider>
      <DailySummaryProvider>
        <ScrollToTop />
        <Suspense fallback={<RouteLoader />}>
          <Routes>
            <Route element={<Layout />}>
              <Route path="/"                       element={<Home />} />
              <Route path="/article/:id"            element={<NewspaperPage />} />
              <Route path="/book/story/:sourceKey"  element={<BookTocPage mode="story" />} />
              <Route path="/book/:bookId"           element={<BookEntryRoute />} />
              <Route path="/articles"      element={<ReadingPortal />} />
              <Route path="/portal"        element={<ReadingPortal />} />
              <Route path="/login"         element={<Login />} />
              <Route path="/register"      element={<Register />} />
              <Route path="/words"         element={<MyWords />} />
              <Route path="/daily-words"   element={<DailyWords />} />
              <Route path="/revision"      element={<RevisionPage />} />
              <Route path="/ielts"         element={<IeltsVocabPage />} />
              <Route path="/barrons-800"   element={<IeltsVocabPage topic="barrons800" />} />
              <Route path="/admin"         element={<AdminPanel />} />
              <Route path="/quiz"          element={<QuizPage />} />
              <Route path="/progress"      element={<ProgressPage />} />
              <Route path="/more"          element={<MenuSettings />} />
            </Route>
          </Routes>
        </Suspense>
      </DailySummaryProvider>
    </AuthProvider>
  )
}
