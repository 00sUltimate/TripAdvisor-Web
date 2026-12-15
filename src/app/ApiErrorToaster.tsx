import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { ApiError, describeApiError } from '../lib/api/client'
import { useToast } from '../ui/useToast'

// 읽기 전용 모드 (503 ERR_SERVICE_READ_ONLY) 로 실패한 mutation 을 한 곳에서 안내한다.
// 규칙: 호출부는 onError 에서 이 문구를 다시 띄우지 않는다 — 공통 안내와 중복된다. 화면 고유 처리만 한다.
export default function ApiErrorToaster() {
  const queryClient = useQueryClient()
  const toast = useToast()
  useEffect(
    () =>
      queryClient.getMutationCache().subscribe((event) => {
        if (event.type !== 'updated' || event.action.type !== 'error') return
        const e = event.action.error
        if (e instanceof ApiError && e.status === 503 && e.code === 'ERR_SERVICE_READ_ONLY') {
          toast({ tone: 'error', message: describeApiError(e) })
        }
      }),
    [queryClient, toast],
  )
  return null
}
