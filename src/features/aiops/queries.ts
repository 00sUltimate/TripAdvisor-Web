import { fetchAiopsStatus } from '../../lib/api/aiops'
import { REFRESH_MS } from './aiopsModel'

// 헤더 (실행 모드) 와 대시보드 요약 바가 같은 key 를 써서 한 번만 받는다. 30초마다 갱신한다 (명세 S06).
export const statusQuery = {
  queryKey: ['aiops', 'status'],
  queryFn: ({ signal }: { signal: AbortSignal }) => fetchAiopsStatus(signal),
  refetchInterval: REFRESH_MS,
} as const
