import { useCallback } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

// 401 을 받은 화면이 현재 위치를 redirect 로 달고 /login 으로 보낼 때 쓴다.
export function useLoginRedirect() {
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  return useCallback(
    () => navigate(`/login?redirect=${encodeURIComponent(pathname + search)}`, { replace: true }),
    [navigate, pathname, search],
  )
}
