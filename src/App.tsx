import { Routes, Route } from 'react-router-dom'
import Layout from './components/Layout'
import Home from './pages/Home'
import Placeholder from './pages/Placeholder'

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/"         element={<Home />} />
        <Route path="/words"    element={<Placeholder title="My Words" />} />
        <Route path="/quiz"     element={<Placeholder title="Quiz" />} />
        <Route path="/progress" element={<Placeholder title="My Progress" />} />
        <Route path="/more"     element={<Placeholder title="More" />} />
      </Route>
    </Routes>
  )
}
