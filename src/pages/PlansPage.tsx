import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { describeApiError } from '../lib/api/client'
import { fetchPlans } from '../lib/api/endpoints'
import { localDate } from '../lib/localDate'
import { EmptyState, ErrorBanner, Skeleton } from '../ui/feedback'

const SKELETON_ROWS = 3
export const PLANS_EMPTY = '아직 만든 여행 일정이 없어요.'

// S05 목록 — 본인 일정만 생성일 최신순으로 온다 (WAS 가 정렬한다). 401 은 세션이 끝나 RequireAuth 가 S01 로 보낸다.
export default function PlansPage() {
  // S03 의 일정 선택 모달과 같은 key 를 써서 저장 · 삭제 뒤 한 번에 새로 받는다.
  const plans = useQuery({ queryKey: ['plans'], queryFn: ({ signal }) => fetchPlans(signal) })
  const data = plans.data

  return (
    <div className="plans">
      <header className="plans-head">
        <h1>내 일정</h1>
        <Link to="/plans/new" className="ui-button ui-button--primary">
          새 일정 만들기
        </Link>
      </header>
      {plans.isError && !data ? (
        <ErrorBanner title="일정 목록을 불러오지 못했어요." description={describeApiError(plans.error)} onRetry={() => void plans.refetch()} />
      ) : !data ? (
        <div role="status">
          <span className="sr-only">불러오는 중</span>
          {Array.from({ length: SKELETON_ROWS }, (_, i) => (
            <Skeleton key={i} className="explore-skeleton" height="88px" />
          ))}
        </div>
      ) : data.length === 0 ? (
        <EmptyState
          title={PLANS_EMPTY}
          action={
            <Link to="/plans/new" className="ui-button ui-button--primary">
              첫 일정 만들기
            </Link>
          }
        />
      ) : (
        <ul className="plans-list">
          {data.map((plan) => (
            <li key={plan.planId}>
              <Link to={`/plans/${plan.planId}`} className="plans-card">
                <strong>{plan.title}</strong>
                <span>{`${plan.startDate} ~ ${plan.endDate}`}</span>
                <span>{`장소 ${plan.placeCount}곳 · ${localDate(plan.createdAt)} 만듦`}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
