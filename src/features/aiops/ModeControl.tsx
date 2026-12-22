import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { EXECUTION_MODES, isKnownMode, putMode } from '../../lib/api/aiops'
import type { ExecutionMode } from '../../lib/api/endpoints'
import { Button } from '../../ui/controls'
import { Modal } from '../../ui/Modal'
import { ConfirmActionModal } from './ConfirmActionModal'
import { statusQuery } from './queries'
import { useForbidden } from './useForbidden'

// 선택 모달의 한 줄 요약 (시안 4-1258) 과 확인 모달의 설명 문장.
const MODE_SUMMARY: Record<ExecutionMode, string> = {
  OFF: '판단 및 실행 중지',
  DRY_RUN: '판단만 기록, 실행하지 않음',
  SUPERVISED: '운영자 승인 후 실행',
  AUTO: '가드레일 통과 시 자동 실행',
}
const MODE_HINT: Record<ExecutionMode, string> = {
  OFF: 'Agent 가 판단하지 않아요.',
  DRY_RUN: '판단과 기록만 하고 실행하지 않아요.',
  SUPERVISED: '모든 실행에 운영자 승인이 필요해요.',
  AUTO: '가드레일을 통과하면 자동으로 실행해요.',
}
const modeLabel = (mode: string) => (isKnownMode(mode) ? mode : `알 수 없음 (${mode})`)

// 상태 API 가 원본이다. 선택과 확인을 마친 뒤에만 기존 PUT 경로로 전환한다.
export function ModeControl() {
  const status = useQuery(statusQuery)
  useForbidden(status.error)
  const [selecting, setSelecting] = useState(false)
  const [picked, setPicked] = useState<ExecutionMode | null>(null)
  const [confirming, setConfirming] = useState<{ from: string; to: ExecutionMode } | null>(null)
  const current = status.data?.mode ?? null
  const failed = current === null && status.isError
  const reset = () => {
    setSelecting(false)
    setPicked(null)
    setConfirming(null)
  }
  const open = () => {
    if (current === null) return
    setPicked(isKnownMode(current) ? current : null)
    setSelecting(true)
  }

  return <div className="aiops-mode">
    <button type="button" className="aiops-mode-trigger" aria-label={`실행 모드 ${current === null ? failed ? '확인 실패' : '확인 중' : modeLabel(current)}`} aria-busy={current === null && !failed} aria-disabled={current === null} onClick={open}>
      {current === null ? failed ? '확인 실패' : '확인 중' : modeLabel(current)} <span aria-hidden="true">▾</span>
    </button>
    {failed && <Button variant="secondary" onClick={() => void status.refetch()}>다시 시도</Button>}
    {selecting && <Modal open title="실행 모드 변경" className="aiops-mode-modal" onClose={reset} footer={<>
      <Button variant="secondary" onClick={reset}>닫기</Button>
      <Button aria-disabled={picked === null} onClick={() => {
        if (picked === null || current === null) return
        if (picked === current) return reset()
        setSelecting(false)
        setConfirming({ from: current, to: picked })
      }}>{picked === current ? '현재 모드 유지' : '모드 선택'}</Button>
    </>}>
      <p>Agent의 조치 실행 방식을 선택하세요.</p>
      <div className="aiops-mode-options" role="radiogroup" aria-label="실행 모드 선택">
        {EXECUTION_MODES.map((mode) => <label key={mode} className={picked === mode ? 'is-selected' : ''}>
          <input type="radio" name="execution-mode" value={mode} checked={picked === mode} onChange={() => setPicked(mode)} />
          <strong>{mode}</strong><span>{MODE_SUMMARY[mode]}</span>
        </label>)}
      </div>
    </Modal>}
    {confirming && <ConfirmActionModal
      title="실행 모드를 바꿀까요?"
      description={<><strong className="aiops-mode-change">{`${modeLabel(confirming.from)} → ${confirming.to}`}</strong><span className="sr-only">. </span>{MODE_HINT[confirming.to]}</>}
      confirmLabel="모드 전환"
      variant="primary"
      withComment={false}
      successMessage={`실행 모드를 ${confirming.to} 로 바꿨어요.`}
      run={() => putMode(confirming.to)}
      onClose={reset}
    />}
  </div>
}
