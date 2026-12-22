import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ApiError, describeApiError } from '../../lib/api/client'
import { addPlanItem, fetchPlans, type PlanSummary } from '../../lib/api/endpoints'
import { Button, Select } from '../../ui/controls'
import { ErrorBanner, Skeleton } from '../../ui/feedback'
import { Modal } from '../../ui/Modal'
import { useToast } from '../../ui/useToast'
import { SESSION_CHANGED } from './ReviewForm'

const DAY_MS = 86_400_000
export const PLAN_DAY_FULL = '이 일차에는 더 추가할 수 없어요.'

// 'YYYY-MM-DD' 는 UTC 자정으로 해석되므로 차이가 정확히 일 단위다.
const dayCount = (plan: PlanSummary) => Math.round((Date.parse(plan.endDate) - Date.parse(plan.startDate)) / DAY_MS) + 1
const dayDate = (plan: PlanSummary, dayNo: number) => new Date(Date.parse(plan.startDate) + (dayNo - 1) * DAY_MS).toISOString().slice(0, 10)

// 열 때마다 새로 마운트한다 (호출부가 open 이고 로그인 상태일 때만 그린다) — 이전 선택 · 오류가 남지 않게.
// 세션이 끝나면 (anonymous) 호출부가 이 모달을 내리고 로그인 유도로 바꾼다.
export function PlanPickerModal({ placeId, onClose }: { placeId: number; onClose: () => void }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const toast = useToast()
  const plans = useQuery({ queryKey: ['plans'], queryFn: ({ signal }) => fetchPlans(signal) })
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [dayNo, setDayNo] = useState(1)
  const [dayError, setDayError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const plan = plans.data?.find((p) => p.planId === selectedId) ?? plans.data?.[0]
  // 목록을 다시 받아 기본 일정이 바뀌거나 기간이 줄면 고른 일차가 범위를 벗어난다 — 표시 · 전송 모두 1로 되돌린다.
  const day = plan && dayNo <= dayCount(plan) ? dayNo : 1
  const clearErrors = () => {
    setDayError(null)
    setFormError(null)
  }

  const add = useMutation({
    mutationFn: (target: { planId: number; dayNo: number }) => addPlanItem(target.planId, target.dayNo, placeId),
    onSuccess: (_, target) => {
      void queryClient.invalidateQueries({ queryKey: ['plans'] })
      // 캐시된 일정 상세 · 편집기 시작점이 추가 전 항목으로 남지 않게 한다.
      void queryClient.invalidateQueries({ queryKey: ['plan', target.planId] })
      onClose()
      toast({ tone: 'success', message: '일정에 추가했어요.', actionLabel: '일정 열기', onAction: () => void navigate(`/plans/${target.planId}/edit`) })
    },
    onError: (e) => {
      if (!(e instanceof ApiError)) return setFormError(describeApiError(e))
      // 세션이 끝난 401 이면 호출부가 모달을 내린다. 이 모달이 남아 있으면 로그인 상태 — 옛 세션의 401 이다.
      if (e.status === 401) return setFormError(SESSION_CHANGED)
      // 읽기 전용 안내는 ApiErrorToaster 가 띄운다. 모달은 그대로 두어 다시 시도할 수 있게 한다.
      if (e.status === 503 && e.code === 'ERR_SERVICE_READ_ONLY') return
      if (e.code === 'ERR_INVALID_PLAN') return setDayError(PLAN_DAY_FULL)
      if (e.code === 'ERR_PLAN_FORBIDDEN' || e.code === 'ERR_PLAN_NOT_FOUND') {
        toast({ tone: 'error', message: e.code === 'ERR_PLAN_FORBIDDEN' ? '이 일정에 추가할 권한이 없어요.' : '일정을 찾을 수 없어요.' })
        setSelectedId(null)
        void plans.refetch()
        return
      }
      setFormError(describeApiError(e))
    },
  })

  const submit = () => {
    if (!plan || add.isPending) return
    clearErrors()
    add.mutate({ planId: plan.planId, dayNo: day })
  }

  let body
  if (plans.isPending) {
    body = (
      <div role="status">
        <span className="sr-only">불러오는 중</span>
        <Skeleton className="explore-skeleton" height="44px" />
        <Skeleton className="explore-skeleton" height="44px" />
      </div>
    )
  } else if (plans.isError) {
    body = <ErrorBanner title="일정 목록을 불러오지 못했어요." description={describeApiError(plans.error)} onRetry={() => void plans.refetch()} />
  } else if (!plan) {
    body = (
      <div className="place-plan-empty">
        <p>아직 만든 여행 일정이 없어요.</p>
        <Link to="/plans/new" className="ui-button ui-button--primary">
          새 일정 만들기
        </Link>
      </div>
    )
  } else {
    body = (
      <form
        id="place-plan-form"
        className="place-plan-form"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <Select
          label="일정"
          value={plan.planId}
          onChange={(e) => {
            setSelectedId(Number(e.target.value))
            setDayNo(1)
            clearErrors()
          }}
        >
          {plans.data.map((p) => (
            <option key={p.planId} value={p.planId}>
              {`${p.title} (${p.startDate} ~ ${p.endDate})`}
            </option>
          ))}
        </Select>
        <Select
          label="일차"
          value={day}
          error={dayError ?? undefined}
          onChange={(e) => {
            setDayNo(Number(e.target.value))
            clearErrors()
          }}
        >
          {Array.from({ length: dayCount(plan) }, (_, i) => (
            <option key={i + 1} value={i + 1}>
              {`Day ${i + 1} (${dayDate(plan, i + 1)})`}
            </option>
          ))}
        </Select>
      </form>
    )
  }

  return (
    <Modal
      open
      className="ui-modal--plan"
      title="일정에 추가"
      onClose={onClose}
      footer={
        plan ? (
          <>
            <Button variant="secondary" onClick={onClose}>
              취소
            </Button>
            {/* disabled 로 하면 누른 직후 포커스가 사라진다 — aria-disabled 로 막고 중복 제출은 submit 에서 무시한다. */}
            <Button type="submit" form="place-plan-form" aria-disabled={add.isPending} aria-busy={add.isPending}>
              추가
            </Button>
          </>
        ) : (
          // 헤더의 X 는 시각적으로 숨겨져 있어 불러오는 중 · 실패 · 일정 없음에도 보이는 닫기 수단이 필요하다.
          <Button variant="secondary" onClick={onClose}>
            닫기
          </Button>
        )
      }
    >
      <p className="place-plan-intro">장소를 담을 일정과 일차를 선택하세요.</p>
      {formError && (
        <p className="place-review-form-error place-plan-error" role="alert">
          {formError}
        </p>
      )}
      {body}
    </Modal>
  )
}
