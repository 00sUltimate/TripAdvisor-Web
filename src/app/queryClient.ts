import { QueryClient } from '@tanstack/react-query'
import { ApiError } from '../lib/api/client'

// 4xx 는 다시 보내도 결과가 같다. 5xx · 네트워크 오류는 일시적일 수 있어 2회까지 재시도한다.
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false
  return failureCount < 2
}

// mutation 은 재시도하면 같은 쓰기가 두 번 나갈 수 있어 재시도하지 않는다.
export const createQueryClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: shouldRetryQuery }, mutations: { retry: false } } })
