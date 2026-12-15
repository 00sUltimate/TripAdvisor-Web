import { useCallback, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { ApiError } from '../../lib/api/client'

export const isForbidden = (e: unknown) => e instanceof ApiError && e.status === 403

// 403 은 S02 (/) 로 보낸다 (명세 S06 · S08). 안내 토스트는 RequireAdmin 과 같은 state 로 TravelShell 이 띄운다.
// 화면이 여러 조회를 하면 그중 하나라도 403 이면 보낸다.
export function useForbidden(...errors: unknown[]) {
  const navigate = useNavigate()
  const forbid = useCallback(() => void navigate('/', { replace: true, state: { notice: 'forbidden' } }), [navigate])
  const forbidden = errors.some(isForbidden)
  useEffect(() => {
    if (forbidden) forbid()
  }, [forbidden, forbid])
  return forbid
}
