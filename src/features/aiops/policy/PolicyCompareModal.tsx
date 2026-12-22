import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { putPolicy } from '../../../lib/api/aiops'
import { ApiError, describeApiError } from '../../../lib/api/client'
import { Button } from '../../../ui/controls'
import { Icon } from '../../../ui/Icon'
import { Modal } from '../../../ui/Modal'
import { useToast } from '../../../ui/useToast'
import { SESSION_CHANGED } from '../aiopsModel'
import { isForbidden, useForbidden } from '../useForbidden'
import { POLICY_REJECTIONS, formatPath, type PolicyChange } from './policyModel'

interface Props {
  baseVersion: number
  // 저장 직전에 다시 받은 활성 버전. 편집을 시작한 버전과 다르면 경고한다.
  latestVersion: number
  changes: PolicyChange[]
  // 저장은 막지 않는 경고 (후보 감지 규칙 값보다 낮은 임계값 등).
  warnings: { path: string[]; message: string }[]
  body: Record<string, unknown>
  onRejected: (code: string) => void
  onSaved: () => void
  onClose: () => void
}

// 저장 전 변경 전후 비교 (명세 S08 편집 상태). [새 버전으로 저장] 을 눌러야 PUT 을 보낸다.
export function PolicyCompareModal({ baseVersion, latestVersion, changes, warnings, body, onRejected, onSaved, onClose }: Props) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const forbid = useForbidden()
  const [error, setError] = useState<string | null>(null)
  // 같은 렌더 안의 연속 클릭은 isPending 이 아직 false 라 ref 로 막는다.
  const sending = useRef(false)

  const save = useMutation({
    mutationFn: () => putPolicy(body),
    onSettled: () => {
      sending.current = false
    },
    onSuccess: () => {
      toast({ tone: 'success', message: '새 정책 버전을 저장하고 활성화했어요.' })
      onSaved()
      void queryClient.invalidateQueries({ queryKey: ['aiops', 'policies'] })
      onClose()
    },
    onError: (e) => {
      if (isForbidden(e)) return forbid()
      if (!(e instanceof ApiError)) return setError(describeApiError(e))
      if (e.status === 400 && POLICY_REJECTIONS.includes(e.code)) return onRejected(e.code)
      // 공통 503 안내는 ApiErrorToaster 가 띄운다. 편집 내용은 화면에 남는다.
      if (e.status === 503 && e.code === 'ERR_SERVICE_READ_ONLY') return onClose()
      // 세션이 끝난 401 은 RequireAdmin 이 S01 로 보낸다. 이 화면이 남아 있으면 옛 세션의 401 이다.
      setError(e.status === 401 ? SESSION_CHANGED : describeApiError(e))
    },
  })

  // 처리 중에는 닫기 · Esc · 취소를 막는다 — 결과를 받기 전에 닫으면 저장됐는지 알 수 없다.
  const pending = save.isPending
  const dismiss = () => {
    if (!sending.current) onClose()
  }
  const moved = latestVersion !== baseVersion
  return (
    <Modal
      open
      title="정책 변경 비교"
      className="policy-compare-modal"
      onClose={dismiss}
      footer={
        <>
          <Button variant="secondary" aria-disabled={pending} onClick={dismiss}>
            취소
          </Button>
          <Button
            aria-disabled={pending}
            aria-busy={pending}
            onClick={() => {
              if (sending.current) return
              sending.current = true
              setError(null)
              save.mutate()
            }}
          >
            새 버전으로 저장
          </Button>
        </>
      }
    >
      {error && (
        <p className="place-review-form-error aiops-modal-error" role="alert">
          {error}
        </p>
      )}
      {moved && (
        <p className="aiops-warning policy-moved" role="alert">
          <Icon name="warning" />
          {`편집을 시작한 뒤 활성 버전이 v${latestVersion} 으로 바뀌었어요. 저장하면 v${baseVersion} 에 이 변경을 더한 정책이 새 버전이 돼요.`}
        </p>
      )}
      <p>{`v${baseVersion} 에서 ${changes.length}개 항목을 바꿔 새 버전으로 저장하고 바로 활성화해요.`}</p>
      <div className="aiops-table-wrap">
        <table className="aiops-table policy-diff">
          <thead>
            <tr>
              <th scope="col">경로</th>
              <th scope="col">이전 값</th>
              <th scope="col">새 값</th>
            </tr>
          </thead>
          <tbody>
            {changes.map((c) => (
              <tr key={c.key}>
                <td data-label="경로" className="aiops-mono">
                  {formatPath(c.path)}
                </td>
                <td data-label="이전 값">{c.before}</td>
                <td data-label="새 값">
                  {/* 입력 원문이 아니라 실제로 보낼 값 (예: 0.750 → 0.75). */}
                  <strong>{Number(c.after)}</strong>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {warnings.map((w) => (
        <p key={w.path.join('/')} className="aiops-warning">
          <Icon name="warning" />
          {`${formatPath(w.path)}: ${w.message}`}
        </p>
      ))}
    </Modal>
  )
}
