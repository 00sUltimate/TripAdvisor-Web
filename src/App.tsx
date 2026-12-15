import { lazy, Suspense } from 'react'
import { useLocation, useRoutes } from 'react-router-dom'
import { ErrorBoundary } from './app/ErrorBoundary'
import { appRoutes } from './app/routes'

// 미리보기 모듈(JS · CSS)이 운영 번들에 들어가지 않도록 DEV 분기 안에서만 동적 import 한다.
const DesignPreviewPage = import.meta.env.DEV ? lazy(() => import('./pages/DesignPreviewPage')) : null
const routes = appRoutes(
  DesignPreviewPage && (
    <Suspense fallback={null}>
      <DesignPreviewPage />
    </Suspense>
  ),
)

export default function App() {
  const { pathname } = useLocation()
  return <ErrorBoundary resetKey={pathname}>{useRoutes(routes)}</ErrorBoundary>
}
