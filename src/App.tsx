import { Routes, Route } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext'
import Layout from './components/Layout'
import Home from './pages/Home'
import Login from './pages/auth/Login'
import Register from './pages/auth/Register'
import NewspaperPage from './pages/reader/NewspaperPage'
import ReadingPortal from './pages/reader/ReadingPortal'
import MyWords from './pages/words/MyWords'
import DailyWords from './pages/words/DailyWords'
import QuizPage from './pages/quiz/QuizPage'
import AdminPanel from './pages/admin/AdminPanel'
import Placeholder from './pages/Placeholder'

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/"              element={<Home />} />
          <Route path="/article/:id"   element={<NewspaperPage />} />
          <Route path="/articles"      element={<ReadingPortal />} />
          <Route path="/portal"        element={<ReadingPortal />} />
          <Route path="/login"         element={<Login />} />
          <Route path="/register"      element={<Register />} />
          <Route path="/words"         element={<MyWords />} />
          <Route path="/daily-words"   element={<DailyWords />} />
          <Route path="/admin"         element={<AdminPanel />} />
          <Route path="/quiz"          element={<QuizPage />} />
          <Route path="/progress"      element={<Placeholder title="My Progress (শিক্ষার অগ্রগতি)" />} />
          <Route path="/more"          element={<Placeholder title="Menu & Settings (মেনু ও সেটিংস)" />} />
        </Route>
      </Routes>
    </AuthProvider>
  )
}
