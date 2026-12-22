import { useQuery } from '@tanstack/react-query'
import { statusQuery } from './queries'

// 실행 모드 버튼과 같은 상태 조회에 묶는다 — 조회가 실패하면 연결됐다고 말하지 않는다.
export function ConnectionStatus() {
  const status = useQuery(statusQuery)
  const failed = !status.data && status.isError
  const text = status.data ? '시스템 연결' : failed ? '연결 실패' : '연결 확인 중'
  return <span className={status.data ? 'ops-connection' : failed ? 'ops-connection is-error' : 'ops-connection is-pending'}>●&nbsp; {text}</span>
}
