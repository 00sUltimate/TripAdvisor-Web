import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { SESSION_CHANGED } from '../features/places/ReviewForm'
import { PLAN_NOT_FOUND, dayCount, dayDate, draftKey, parsePlanId, removeDraft } from '../features/plans/planModel'
import { PlanRouteMap } from '../features/plans/PlanRouteMap'
import { goneMessage, usePlanGone } from '../features/plans/usePlanGone'
import { ApiError, describeApiError } from '../lib/api/client'
import { deletePlan, fetchPlan, type PlanDetail } from '../lib/api/endpoints'
import { Button } from '../ui/controls'
import { ErrorBanner, Skeleton } from '../ui/feedback'
import { Modal } from '../ui/Modal'
import { useToast } from '../ui/useToast'

const displayDay = (date: string | null) => date ? new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'long', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`)) : ''

export default function PlanDetailPage() {
  const { planId } = useParams()
  return <PlanDetailView key={planId} planId={parsePlanId(planId)} />
}

function PlanDetailView({ planId }: { planId: number | null }) {
  const plan = useQuery({
    queryKey: ['plan', planId],
    queryFn: ({ signal }) => fetchPlan(planId!, signal),
    enabled: planId !== null,
  })
  // 401 은 세션이 끝나 RequireAuth 가 S01 로 보낸다. 403 · 404 는 안내 토스트 후 목록.
  const [deletedGone, setDeletedGone] = useState<string | null>(null)
  const gone = planId === null ? PLAN_NOT_FOUND : (deletedGone ?? goneMessage(plan.error))
  usePlanGone(gone)
  if (gone) return null
  const data = plan.data

  return (
    <div className="plan-detail">
      {plan.isError && !data ? (
        <ErrorBanner title="일정을 불러오지 못했어요." description={describeApiError(plan.error)} onRetry={() => void plan.refetch()} />
      ) : !data ? (
        <div role="status">
          <span className="sr-only">불러오는 중</span>
          <Skeleton height="40px" width="50%" />
          <Skeleton className="explore-skeleton" height="240px" />
        </div>
      ) : (
        <PlanBody plan={data} onGone={setDeletedGone} />
      )}
    </div>
  )
}

function PlanBody({ plan, onGone }: { plan: PlanDetail; onGone: (message: string) => void }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const toast = useToast()
  const [confirming, setConfirming] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  // 같은 렌더 안의 연속 클릭은 isPending 이 아직 false 라 ref 로 막는다.
  const deleting = useRef(false)
  // 항목이 없는 일차도 기간 안이면 보인다 (WAS 는 항목이 있는 일차만 준다).
  const days = useMemo(() => {
    const n = dayCount(plan.startDate, plan.endDate) ?? 0
    return Array.from({ length: Math.max(n, ...plan.days.map((d) => d.dayNo)) }, (_, i) => plan.days.find((d) => d.dayNo === i + 1)?.items ?? [])
  }, [plan])

  const remove = useMutation({
    mutationFn: () => deletePlan(plan.planId),
    onSettled: () => {
      deleting.current = false
    },
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: ['plan', plan.planId] })
      removeDraft(draftKey(plan.planId)) // 지운 일정의 보관본은 복원할 곳이 없다.
      void queryClient.invalidateQueries({ queryKey: ['plans'] })
      toast({ tone: 'success', message: '일정을 삭제했어요.' })
      void navigate('/plans', { replace: true })
    },
    onError: (e) => {
      // 삭제 불가 (503) 안내는 ApiErrorToaster 가 띄운다 — 모달만 닫는다.
      if (e instanceof ApiError && e.status === 503 && e.code === 'ERR_SERVICE_READ_ONLY') return setConfirming(false)
      const gone = goneMessage(e)
      if (gone) return onGone(gone)
      // 세션이 끝난 401 은 RequireAuth 가 S01 로 보낸다. 이 화면이 남아 있으면 옛 세션의 401 이다.
      setDeleteError(e instanceof ApiError && e.status === 401 ? SESSION_CHANGED : describeApiError(e))
    },
  })

  return (
    <>
      <Link to="/plans" className="plan-back">← 내 일정</Link>
      <header className="plan-detail-head">
        <div>
          <h1>{plan.title}</h1>
          <p>{`${plan.startDate.replaceAll('-', '.')} – ${plan.endDate.replaceAll('-', '.')}  ·  장소 ${days.flat().length}곳`}</p>
        </div>
        <div className="plan-detail-actions">
          <Link to={`/plans/${plan.planId}/edit`} className="ui-button ui-button--secondary">
            수정
          </Link>
          <Button
            variant="danger"
            onClick={() => {
              setDeleteError(null)
              setConfirming(true)
            }}
          >
            삭제
          </Button>
        </div>
      </header>
      <div className="plan-detail-body">
        <ol className="plan-timeline" aria-label="일차별 일정">
          {days.map((items, i) => (
            <li key={i}>
              <h2>{`Day ${i + 1}`} <span>{displayDay(dayDate(plan.startDate, i))}</span></h2>
              {items.length === 0 ? (
                <p className="plan-timeline-empty">아직 담은 장소가 없어요.</p>
              ) : (
                <ol>
                  {items.map((item, index) => (
                    <li key={item.itemId}>
                      <span className="plan-timeline-number">{index + 1}</span>
                      <Link to={`/places/${item.placeId}`}>{item.title}</Link>
                      {item.lat === null || item.lng === null ? <span className="plan-no-coords">위치 정보 없음</span> : null}
                      {item.memo && <p>{item.memo}</p>}
                    </li>
                  ))}
                </ol>
              )}
            </li>
          ))}
        </ol>
        <PlanRouteMap days={days} label="일정 경로 지도" />
      </div>
      <Modal
        open={confirming}
        title="일정을 삭제할까요?"
        className="plan-delete-modal"
        onClose={() => setConfirming(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              취소
            </Button>
            {/* disabled 로 하면 누른 직후 포커스가 사라진다 — aria-disabled 로 막고 중복 요청은 무시한다. */}
            <Button
              variant="danger"
              aria-disabled={remove.isPending}
              aria-busy={remove.isPending}
              onClick={() => {
                if (deleting.current) return
                deleting.current = true
                setDeleteError(null)
                remove.mutate()
              }}
            >
              삭제
            </Button>
          </>
        }
      >
        {deleteError && (
          <p className="place-review-form-error place-plan-error" role="alert">
            {deleteError}
          </p>
        )}
        <p>{`"${plan.title}" 일정과 담은 장소가 모두 지워져요.`}</p>
      </Modal>
    </>
  )
}
