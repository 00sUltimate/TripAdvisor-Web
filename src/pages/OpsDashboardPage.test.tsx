import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient } from '@tanstack/react-query'
import { MemoryRouter, useLocation } from 'react-router-dom'
import App from '../App'
import AppProviders from '../app/AppProviders'
import { tokenStore } from '../auth/tokenStore'
import type { AiopsStatus, DecisionSummary } from '../lib/api/aiops'

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const problem = (status: number, code: string) => json(status, { code, detail: `server ${code}` })
const tokens = { accessToken: 'a-1', accessTokenExpiresIn: 1800, refreshToken: 'r-1', refreshTokenExpiresIn: 99 }
const page = <T,>(items: T[]) => ({ items, page: 0, size: 20, totalCount: items.length })

const baseStatus: AiopsStatus = {
  mode: 'SUPERVISED',
  wasTasks: { running: 4, desired: 4, min: 2, max: 6 },
  p95Ms: 1320,
  error5xxRate: 0.004,
  pgConnUsage: 0.91,
  lockdownLevel: 2,
  stale: [],
  activeDecisionId: 'D-20261224-0015',
}
const decisions: DecisionSummary[] = [
  { decisionId: 'D-20261224-0015', target: 'db:lockdown', diagnosis: 'DB_BOTTLENECK', action: 'DB_LOCKDOWN', params: { level: 3 }, status: 'MANUAL_ACTION_REQUIRED', createdAt: '2026-12-24T21:10:00+09:00' },
  { decisionId: 'D-20261224-0014', target: 'db:lockdown', diagnosis: 'DB_BOTTLENECK', action: 'DB_LOCKDOWN', params: { level: 2 }, status: 'ESCALATED', createdAt: '2026-12-24T21:04:00+09:00' },
  { decisionId: 'D-20261224-0012', target: 'ecs:was-api', diagnosis: 'WAS_SATURATION', action: 'SCALE_OUT', status: 'SUCCEEDED', createdAt: '2026-12-24T20:31:00+09:00' },
]

function Where() {
  const { pathname } = useLocation()
  return <output data-testid="where">{pathname}</output>
}
const where = () => screen.getByTestId('where').textContent

function renderAt(path: string) {
  render(
    <AppProviders client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Where />
        <App />
      </MemoryRouter>
    </AppProviders>,
  )
}

type Handler = (init?: RequestInit, url?: URL) => Response | Promise<Response>
function stubApi(routes: Record<string, Handler>) {
  const all: Record<string, Handler> = {
    'POST /api/v1/auth/refresh': () => json(200, tokens),
    'GET /api/v1/members/me': () => json(200, { memberId: 1, email: 'ops@test', nickname: '운영자', role: 'ADMIN' }),
    'GET /api/v1/aiops/status': () => json(200, baseStatus),
    'GET /api/v1/aiops/decisions': () => json(200, page(decisions)),
    'GET /api/v1/aiops/events': () => json(200, page([])),
    ...routes,
  }
  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input, 'http://localhost')
    const handler = all[`${init?.method ?? 'GET'} ${url.pathname}`]
    return handler ? handler(init, url) : problem(404, 'ERR_NOT_FOUND')
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}
const callsTo = (m: ReturnType<typeof stubApi>, key: string) =>
  m.mock.calls.filter(([u, init]) => `${init?.method ?? 'GET'} ${new URL(u, 'http://localhost').pathname}` === key)

beforeEach(() => {
  tokenStore.clear()
  localStorage.setItem('endlesstrip.refreshToken', 'r-0')
})
afterEach(() => vi.unstubAllGlobals())

test('요약 바 · 수동 조치 경보 · 결정 목록 (최신순) 을 보이고 결정 상세로 잇는다', async () => {
  const fetchMock = stubApi({})
  renderAt('/ops')
  const summary = await screen.findByRole('region', { name: '현재 상태 요약' })
  expect(within(summary).getAllByRole('definition').map((d) => d.querySelector('strong')!.textContent)).toEqual(['4 / 6', '1320ms', '0.4%', '91%', 'L2'])
  expect(screen.queryByText(/지표 수집 지연/)).not.toBeInTheDocument()
  expect(await screen.findByText('수동 조치 권고: DB_LOCKDOWN L3 (db:lockdown)')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'D-20261224-0015 상세' })).toHaveAttribute('href', '/ops/decisions/D-20261224-0015')
  const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1)
  expect(rows.map((r) => within(r).getAllByRole('cell')[1].textContent)).toEqual(['D-20261224-0015', 'D-20261224-0014', 'D-20261224-0012'])
  expect(within(rows[2]).getByText('SCALE_OUT')).toBeInTheDocument()
  expect(within(rows[1]).getByRole('link')).toHaveAttribute('href', '/ops/decisions/D-20261224-0014')
  // 열린 이벤트만 묻는다.
  const [eventsUrl] = callsTo(fetchMock, 'GET /api/v1/aiops/events')[0]
  expect(new URL(eventsUrl, 'http://localhost').searchParams.get('status')).toBe('OPEN')
})

test('런북을 열고 닫으면 [런북] 으로 포커스가 돌아간다', async () => {
  stubApi({})
  const user = userEvent.setup()
  renderAt('/ops')
  const open = await screen.findByRole('button', { name: '런북' })
  await user.click(open)
  const dialog = screen.getByRole('dialog', { name: 'L3 수동 런북 (PgBouncer PAUSE / RESUME)' })
  expect(within(dialog).getAllByRole('listitem')).toHaveLength(5)
  await user.click(within(dialog).getByRole('button', { name: '닫기' }))
  expect(open).toHaveFocus()
})

test('stale 대상이 있으면 요약 바에 "지표 수집 지연" 경고, 승인 대기 · 열린 이벤트도 경보로 보인다', async () => {
  stubApi({
    'GET /api/v1/aiops/status': () => json(200, { ...baseStatus, stale: ['postgres:main'] }),
    'GET /api/v1/aiops/decisions': () => json(200, page([{ ...decisions[2], decisionId: 'D-20261224-0020', status: 'PENDING_APPROVAL' }])),
    'GET /api/v1/aiops/events': () => json(200, page([{ eventId: 'E-1' }, { eventId: 'E-2' }])),
  })
  renderAt('/ops')
  expect(await screen.findByText('지표 수집 지연: postgres:main — 이 대상은 판단을 보류해요.')).toBeInTheDocument()
  expect(await screen.findByText('승인 대기: SCALE_OUT (ecs:was-api)')).toBeInTheDocument()
  expect(await screen.findByText('열린 이벤트 2건')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '런북' })).not.toBeInTheDocument()
})

test('결정이 없으면 빈 상태 문구를 보인다', async () => {
  stubApi({ 'GET /api/v1/aiops/decisions': () => json(200, page([])) })
  renderAt('/ops')
  expect(await screen.findByText('최근 24시간 동안 감지된 이벤트가 없어요.')).toBeInTheDocument()
})

test('실행 모드 전환: 확인 모달을 거쳐 PUT /mode 하고 새 모드를 보인다. 취소하면 요청 없이 선택 상자로 포커스가 돌아간다', async () => {
  let mode = 'SUPERVISED'
  const fetchMock = stubApi({
    'GET /api/v1/aiops/status': () => json(200, { ...baseStatus, mode }),
    'PUT /api/v1/aiops/mode': (init) => {
      mode = (JSON.parse(String(init!.body)) as { mode: string }).mode
      return json(200, { mode })
    },
  })
  const user = userEvent.setup()
  renderAt('/ops')
  const select = await screen.findByRole('combobox', { name: '실행 모드' })
  await waitFor(() => expect(select).toHaveValue('SUPERVISED'))
  await user.selectOptions(select, 'AUTO')
  await user.click(within(screen.getByRole('dialog', { name: '실행 모드를 바꿀까요?' })).getByRole('button', { name: '취소' }))
  expect(select).toHaveFocus()
  expect(select).toHaveValue('SUPERVISED')
  expect(callsTo(fetchMock, 'PUT /api/v1/aiops/mode')).toHaveLength(0)

  await user.selectOptions(select, 'AUTO')
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).getByText('SUPERVISED → AUTO. 가드레일을 통과하면 자동으로 실행해요.')).toBeInTheDocument()
  await user.click(within(dialog).getByRole('button', { name: '모드 전환' }))
  expect(await screen.findByText('실행 모드를 AUTO 로 바꿨어요.')).toBeInTheDocument()
  await waitFor(() => expect(select).toHaveValue('AUTO'))
  expect(callsTo(fetchMock, 'PUT /api/v1/aiops/mode')).toHaveLength(1)
})

test('상태 API 403: S02 (/) 로 보내고 권한 안내를 띄운다', async () => {
  stubApi({ 'GET /api/v1/aiops/status': () => problem(403, 'ERR_FORBIDDEN') })
  renderAt('/ops')
  await waitFor(() => expect(where()).toBe('/'))
  expect(await screen.findByText('권한이 없는 화면이에요.')).toBeInTheDocument()
})

test('상태 API 5xx: 오류 안내와 [다시 시도]', async () => {
  let fail = true
  stubApi({ 'GET /api/v1/aiops/status': () => (fail ? problem(500, 'ERR_INTERNAL') : json(200, baseStatus)) })
  renderAt('/ops')
  const banner = (await screen.findByText('현재 상태를 불러오지 못했어요.')).closest<HTMLElement>('[role="alert"]')!
  fail = false
  await userEvent.click(within(banner).getByRole('button', { name: '다시 시도' }))
  expect(await screen.findByRole('region', { name: '현재 상태 요약' })).toBeInTheDocument()
})
