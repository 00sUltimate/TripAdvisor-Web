import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { ApiError, describeApiError } from '../../lib/api/client'
import { Button } from '../../ui/controls'
import { Modal } from '../../ui/Modal'
import { useToast } from '../../ui/useToast'
import { DECISION_NOT_FOUND, DECISION_STATE_CHANGED, SESSION_CHANGED } from './aiopsModel'
import { isForbidden, useForbidden } from './useForbidden'

interface Props {
  title: string
  description: ReactNode
  confirmLabel: string
  variant: 'primary' | 'secondary' | 'danger'
  withComment: boolean
  successMessage: string
  run: (comment: string) => Promise<unknown>
  onClose: () => void
}

// 위험한 조치 (승인 · 거절 · 롤백 · 조치 완료 · 모드 전환) 의 확인 모달. 열 때 마운트해 매번 빈 상태로 시작하고,
// 닫히면 Modal 이 연 버튼으로 포커스를 돌려준다.
export function ConfirmActionModal({ title, description, confirmLabel, variant, withComment, successMessage, run, onClose }: Props) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const toast = useToast()
  const forbid = useForbidden()
  const commentId = useId()
  const [comment, setComment] = useState('')
  const [error, setError] = useState<string | null>(null)
  // 같은 렌더 안의 연속 클릭은 isPending 이 아직 false 라 ref 로 막는다.
  const sending = useRef(false)
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['aiops'] })

  const action = useMutation({
    mutationFn: () => run(comment),
    onSettled: () => {
      sending.current = false
    },
    onSuccess: () => {
      toast({ tone: 'success', message: successMessage })
      refresh()
      onClose()
    },
    onError: (e) => {
      if (isForbidden(e)) return forbid()
      if (!(e instanceof ApiError)) return setError(describeApiError(e))
      // 409: 다른 운영자 · 만료 등으로 상태가 바뀌었다 — 안내 후 새로 받는다 (명세 S07 에러 상태).
      if (e.code === 'ERR_DECISION_STATE') {
        toast({ tone: 'error', message: DECISION_STATE_CHANGED })
        refresh()
        return onClose()
      }
      if (e.code === 'ERR_DECISION_NOT_FOUND') {
        toast({ tone: 'error', message: DECISION_NOT_FOUND })
        return void navigate('/ops', { replace: true })
      }
      // 공통 503 안내는 ApiErrorToaster 가 띄운다 — 같은 문구를 모달에 다시 쓰지 않는다.
      if (e.status === 503 && e.code === 'ERR_SERVICE_READ_ONLY') return onClose()
      // 세션이 끝난 401 은 RequireAdmin 이 S01 로 보낸다. 이 화면이 남아 있으면 옛 세션의 401 이다.
      setError(e.status === 401 ? SESSION_CHANGED : describeApiError(e))
    },
  })

  // 처리 중에는 닫기 · Esc · 취소를 막는다 — 결과를 받기 전에 닫으면 무엇이 됐는지 알 수 없다.
  const pending = action.isPending
  const dismiss = () => {
    if (!sending.current) onClose()
  }
  return (
    <Modal
      open
      title={title}
      className="aiops-confirm-modal"
      onClose={dismiss}
      footer={
        <>
          <Button variant="secondary" aria-disabled={pending} onClick={dismiss}>
            취소
          </Button>
          {/* disabled 로 하면 누른 직후 포커스가 사라진다 — aria-disabled 로 막고 중복 요청은 무시한다. */}
          <Button
            variant={variant}
            aria-disabled={pending}
            aria-busy={pending}
            onClick={() => {
              if (sending.current) return
              sending.current = true
              setError(null)
              action.mutate()
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {error && (
        <p className="place-review-form-error aiops-modal-error" role="alert">
          {error}
        </p>
      )}
      <p>{description}</p>
      {withComment && (
        <div className="ui-field">
          <label htmlFor={commentId}>코멘트 (선택)</label>
          <textarea id={commentId} className="aiops-comment" rows={1} placeholder="조치 내용 또는 사유를 입력하세요" value={comment} onChange={(event) => setComment(event.target.value)} />
        </div>
      )}
    </Modal>
  )
}
