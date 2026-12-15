import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { EXECUTION_MODES, isKnownMode, putMode } from '../../lib/api/aiops'
import type { ExecutionMode } from '../../lib/api/endpoints'
import { Button, Select } from '../../ui/controls'
import { ConfirmActionModal } from './ConfirmActionModal'
import { statusQuery } from './queries'
import { useForbidden } from './useForbidden'

const MODE_HINT: Record<ExecutionMode, string> = {
  OFF: 'Agent 가 판단하지 않아요.',
  DRY_RUN: '판단과 기록만 하고 실행하지 않아요.',
  SUPERVISED: '모든 실행에 운영자 승인이 필요해요.',
  AUTO: '가드레일을 통과하면 자동으로 실행해요.',
}
const modeLabel = (mode: string) => (isKnownMode(mode) ? mode : `알 수 없음 (${mode})`)

// 헤더의 실행 모드. 상태 API 가 원본이고, 바꾸는 길은 PUT /api/v1/aiops/mode 하나다 (명세 1-9).
// 선택 상자는 고른 값만 바꾼다 (키보드 화살표마다 모달이 뜨지 않게) — [모드 변경] 을 눌러야 확인 모달을 연다.
export function ModeControl() {
  const status = useQuery(statusQuery)
  useForbidden(status.error)
  const [picked, setPicked] = useState<ExecutionMode | null>(null)
  // 모달의 전환 전 값은 연 순간에 고정한다 — 열려 있는 동안 갱신이 와도 문구가 바뀌지 않는다.
  const [confirming, setConfirming] = useState<{ from: string; to: ExecutionMode } | null>(null)
  const current = status.data?.mode ?? null
  const failed = current === null && status.isError
  const canApply = current !== null && picked !== null && picked !== current
  const reset = () => {
    setPicked(null)
    setConfirming(null)
  }

  return (
    <div className="aiops-mode">
      {/* 서버 값을 모르면 (불러오는 중 · 실패) 추측한 값을 보이지 않는다. */}
      <Select label="실행 모드" value={picked ?? current ?? ''} aria-busy={current === null && !failed} onChange={(event) => setPicked(event.target.value as ExecutionMode)}>
        {current === null && (
          <option value="" disabled>
            {failed ? '확인 실패' : '확인 중'}
          </option>
        )}
        {current !== null && !isKnownMode(current) && (
          <option value={current} disabled>
            {modeLabel(current)}
          </option>
        )}
        {EXECUTION_MODES.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </Select>
      {failed ? (
        <Button variant="secondary" onClick={() => void status.refetch()}>
          다시 시도
        </Button>
      ) : (
        <Button variant="secondary" aria-disabled={!canApply} onClick={() => canApply && setConfirming({ from: current, to: picked })}>
          모드 변경
        </Button>
      )}
      {confirming && (
        <ConfirmActionModal
          title="실행 모드를 바꿀까요?"
          description={`${modeLabel(confirming.from)} → ${confirming.to}. ${MODE_HINT[confirming.to]}`}
          confirmLabel="모드 전환"
          variant="primary"
          withComment={false}
          successMessage={`실행 모드를 ${confirming.to} 로 바꿨어요.`}
          run={() => putMode(confirming.to)}
          // 취소 · Esc · 성공 모두 고른 값을 버리고 서버 값을 다시 보인다.
          onClose={reset}
        />
      )}
    </div>
  )
}
