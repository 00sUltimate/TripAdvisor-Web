import type { ReactNode } from 'react'
import type { RouteObject } from 'react-router-dom'
import { RequireAdmin, RequireAuth } from '../auth/guards'
import ExplorePage from '../pages/ExplorePage'
import LoginPage from '../pages/LoginPage'
import NotFoundPage from '../pages/NotFoundPage'
import OpsDashboardPage from '../pages/OpsDashboardPage'
import OpsDecisionPage from '../pages/OpsDecisionPage'
import OpsPolicyPage from '../pages/OpsPolicyPage'
import PlaceDetailPage from '../pages/PlaceDetailPage'
import PlanDetailPage from '../pages/PlanDetailPage'
import PlanEditPage from '../pages/PlanEditPage'
import PlansPage from '../pages/PlansPage'
import { OpsShell, TravelShell } from './shells'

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
        { path: '*', element: <NotFoundPage /> },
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
            { path: '/ops/policies', element: <OpsPolicyPage /> },
          ],
        },
      ],
    },
    ...(designPreview ? [{ path: '/_design', element: designPreview }] : []),
  ]
}
