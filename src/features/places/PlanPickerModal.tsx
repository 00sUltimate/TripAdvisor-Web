import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ApiError, describeApiError } from '../../lib/api/client'
import { addPlanItem, fetchPlans, type PlanSummary } from '../../lib/api/endpoints'
import { Button, Select } from '../../ui/controls'
import { ErrorBanner, Skeleton } from '../../ui/feedback'
import { Modal } from '../../ui/Modal'
import { useToast } from '../../ui/useToast'

const DAY_MS = 86_400_000
export const PLAN_DAY_FULL = '이 일차에는 더 추가할 수 없어요.'

// 'YYYY-MM-DD' 는 UTC 자정으로 해석되므로 차이가 정확히 일 단위다.
const dayCount = (plan: PlanSummary) => Math.round((Date.parse(plan.endDate) - Date.parse(plan.startDate)) / DAY_MS) + 1
const dayDate = (plan: PlanSummary, dayNo: number) => new Date(Date.parse(plan.startDate) + (dayNo - 1) * DAY_MS).toISOString().slice(0, 10)

// 열 때마다 새로 마운트한다 (호출부가 open 일 때만 그린다) — 이전 선택 · 오류가 남지 않게.
export function PlanPickerModal({ placeId, onClose, onUnauthorized }: { placeId: number; onClose: () => void; onUnauthorized: () => void }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const toast = useToast()
  const plans = useQuery({ queryKey: ['plans'], queryFn: ({ signal }) => fetchPlans(signal) })
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [dayNo, setDayNo] = useState(1)
  const [error, setError] = useState<string | null>(null)
  const plan = plans.data?.find((p) => p.planId === selectedId) ?? plans.data?.[0]

  const add = useMutation({
    mutationFn: (target: { planId: number; dayNo: number }) => addPlanItem(target.planId, target.dayNo, placeId),
    onSuccess: (_, target) => {
      void queryClient.invalidateQueries({ queryKey: ['plans'] })
      onClose()
      toast({ tone: 'success', message: '일정에 추가했어요.', actionLabel: '일정 열기', onAction: () => void navigate(`/plans/${target.planId}/edit`) })
    },
    onError: (e) => {
      if (!(e instanceof ApiError)) return setError(describeApiError(e))
      if (e.status === 401) return onUnauthorized()
      // 읽기 전용 안내는 ApiErrorToaster 가 띄운다. 모달은 그대로 두어 다시 시도할 수 있게 한다.
      if (e.status === 503 && e.code === 'ERR_SERVICE_READ_ONLY') return
      if (e.code === 'ERR_INVALID_PLAN') return setError(PLAN_DAY_FULL)
      if (e.code === 'ERR_PLAN_FORBIDDEN' || e.code === 'ERR_PLAN_NOT_FOUND') {
        toast({ tone: 'error', message: e.code === 'ERR_PLAN_FORBIDDEN' ? '이 일정에 추가할 권한이 없어요.' : '일정을 찾을 수 없어요.' })
        setSelectedId(null)
        void plans.refetch()
        return
      }
      setError(describeApiError(e))
    },
  })

  const submit = () => {
    if (!plan || add.isPending) return
    setError(null)
    add.mutate({ planId: plan.planId, dayNo })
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
            setError(null)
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
          value={dayNo}
          error={error ?? undefined}
          onChange={(e) => {
            setDayNo(Number(e.target.value))
            setError(null)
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
      title="일정에 추가"
      onClose={onClose}
      footer={
        plan && (
          <>
            <Button variant="secondary" onClick={onClose}>
              취소
            </Button>
            {/* disabled 로 하면 누른 직후 포커스가 사라진다 — aria-disabled 로 막고 중복 제출은 submit 에서 무시한다. */}
            <Button type="submit" form="place-plan-form" aria-disabled={add.isPending} aria-busy={add.isPending}>
              추가
            </Button>
          </>
        )
      }
    >
      {body}
    </Modal>
  )
}
