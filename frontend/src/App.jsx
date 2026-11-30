import { lazy } from 'react'
import { Navigate, Route, Routes } from 'react-router'
import Layout from './components/Layout'
import LazyPage from './components/LazyPage'
import DetectPage from './pages/DetectPage'
import ChatPage from './pages/ChatPage'

// The Analytics page brings the chart library, so it is only downloaded when someone opens it.
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage'))

// One route per page. To add a page: create it in pages/,
// add a <Route> here and an entry in the PAGES list in components/Header.jsx.
export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<DetectPage />} />
        <Route path="chat/:conversationId?" element={<ChatPage />} />
        <Route
          path="analytics"
          element={
            <LazyPage what="charts">
              <AnalyticsPage />
            </LazyPage>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
