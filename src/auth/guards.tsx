import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from './authContext'

function Guard({ admin }: { admin: boolean }) {
  const { status, member } = useAuth()
  const { pathname, search } = useLocation()
  if (status === 'loading') return null
  if (status === 'anonymous') return <Navigate to={`/login?redirect=${encodeURIComponent(pathname + search)}`} replace />
  // 권한 부족은 S02(/) 로 (명세 S06: 403 → S02).
  if (admin && member?.role !== 'ADMIN') return <Navigate to="/" replace state={{ notice: 'forbidden' }} />
  return <Outlet />
}

export const RequireAuth = () => <Guard admin={false} />
export const RequireAdmin = () => <Guard admin />
