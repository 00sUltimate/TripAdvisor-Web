import { Route, Routes } from 'react-router-dom'
import HomePage from './pages/HomePage'

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="*" element={<p className="p-6">페이지를 찾을 수 없습니다.</p>} />
    </Routes>
  )
}
