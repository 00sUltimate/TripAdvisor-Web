import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { ApiError } from '../../lib/api/client'
import { useToast } from '../../ui/useToast'
import { PLAN_FORBIDDEN, PLAN_NOT_FOUND } from './planModel'

// 403 · 404 면 안내할 문구, 아니면 null.
export function goneMessage(e: unknown): string | null {
  if (!(e instanceof ApiError)) return null
  if (e.code === 'ERR_PLAN_NOT_FOUND') return PLAN_NOT_FOUND
  if (e.code === 'ERR_PLAN_FORBIDDEN') return PLAN_FORBIDDEN
  return null
}

// 없는 · 남의 일정이면 안내 토스트 후 목록 (S05) 으로. 같은 문구 토스트는 ToastProvider 가 한 번만 띄운다.
export function usePlanGone(message: string | null) {
  const navigate = useNavigate()
  const toast = useToast()
  useEffect(() => {
    if (!message) return
    toast({ tone: 'error', message })
    void navigate('/plans', { replace: true })
  }, [message, navigate, toast])
}
