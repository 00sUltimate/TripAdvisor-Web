import type { ReactNode } from 'react'
import type { RouteObject } from 'react-router-dom'
import { RequireAdmin, RequireAuth } from '../auth/guards'
import ExplorePage from '../pages/ExplorePage'
import LoginPage from '../pages/LoginPage'
import OpsDashboardPage from '../pages/OpsDashboardPage'
import OpsDecisionPage from '../pages/OpsDecisionPage'
import PlaceDetailPage from '../pages/PlaceDetailPage'
import PlanDetailPage from '../pages/PlanDetailPage'
import PlanEditPage from '../pages/PlanEditPage'
import PlansPage from '../pages/PlansPage'
import { OpsShell, TravelShell } from './shells'

const placeholder = (title: string) => <h1 className="p-6 text-2xl font-bold text-ink">{title}</h1>

// /ops/policies 의 본문은 자리만 잡아 둔다 (#9 에서 교체).
// designPreview 가 null 이면 (운영 빌드) /_design 을 등록하지 않아 404 가 된다.
export function appRoutes(designPreview: ReactNode | null): RouteObject[] {
  return [
    {
      element: <TravelShell />,
      children: [
        { path: '/', element: <ExplorePage /> },
        { path: '/places/:placeId', element: <PlaceDetailPage /> },
        { path: '/login', element: <LoginPage /> },
        {
          element: <RequireAuth />,
          children: [
            { path: '/plans', element: <PlansPage /> },
            { path: '/plans/new', element: <PlanEditPage /> },
            { path: '/plans/:planId', element: <PlanDetailPage /> },
            { path: '/plans/:planId/edit', element: <PlanEditPage /> },
          ],
        },
        { path: '*', element: <p className="p-6 text-muted">페이지를 찾을 수 없습니다.</p> },
      ],
    },
    {
      element: <RequireAdmin />,
      children: [
        {
          element: <OpsShell />,
          children: [
            { path: '/ops', element: <OpsDashboardPage /> },
            { path: '/ops/decisions/:decisionId', element: <OpsDecisionPage /> },
            { path: '/ops/policies', element: placeholder('정책 설정') },
          ],
        },
      ],
    },
    ...(designPreview ? [{ path: '/_design', element: designPreview }] : []),
  ]
}
