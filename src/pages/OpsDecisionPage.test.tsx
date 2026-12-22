import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient } from '@tanstack/react-query'
import { MemoryRouter, useLocation } from 'react-router-dom'
import App from '../App'
import AppProviders from '../app/AppProviders'
import { tokenStore } from '../auth/tokenStore'
import type { Decision, DecisionStatus, DecisionSummary } from '../lib/api/aiops'

const ID = 'D-20261224-0014'
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const problem = (status: number, code: string) => json(status, { code, detail: `server ${code}` })
const tokens = { accessToken: 'a-1', accessTokenExpiresIn: 1800, refreshToken: 'r-1', refreshTokenExpiresIn: 99 }
const statusBody = { mode: 'SUPERVISED', wasTasks: { running: 4, desired: 4, min: 2, max: 6 }, p95Ms: 420, error5xxRate: 0.001, pgConnUsage: 0.62, lockdownLevel: 0, stale: [], activeDecisionId: null }

const decision = (status: Decision['status'], over: Partial<Decision> = {}): Decision => ({
  eventId: 'E-20261224-0031',
  kind: 'ACTION',
  rollbackOf: null,
  policyVersion: 7,
  mode: 'SUPERVISED',
  decidedBy: 'AI',
  aiInput: { window: '15m', series: { p95: [0.98, 1.04] } },
  aiOutput: { optimize: true, diagnosis: 'WAS_SATURATION', target: 'ecs:was-api', action: 'SCALE_OUT', params: { desiredCount: 4 }, reason: 'WAS 부족', confidence: 0.82 },
  aiError: null,
  aiLatencyMs: 11234,
  guardrail: { passed: true, violations: [] },
  status,
  before: { desiredCount: 2 },
  after: { desiredCount: 4 },
  // 대기 상태의 만료는 마지막 단계 시각 기준 — 지금 막 들어온 것으로 둔다.
  timeline: [
    { at: new Date(Date.now() - 60_000).toISOString(), step: 'DETECTED' },
    { at: new Date(Date.now() - 1000).toISOString(), step: 'AI_DECIDED' },
  ],
  approvedBy: null,
  manualCompletedBy: null,
  ...over,
})
const summary = (decisionId: string, createdAt: string, status: DecisionStatus = 'SUCCEEDED'): DecisionSummary => ({
  decisionId,
  target: 'db:lockdown',
  diagnosis: 'DB_BOTTLENECK',
  action: 'DB_LOCKDOWN',
  params: { level: 2 },
  status,
  createdAt,
})
const metrics = {
  from: '2026-12-24T20:47:00+09:00',
  to: '2026-12-24T21:09:00+09:00',
  series: [
    { name: 'p95', points: [[1000, 0.5], [1030, 1.04], [1060, 0.4]] },
    { name: 'pgbWaiting', points: [[1000, 0], [1030, 0], [1060, 0]] },
  ],
}

function Where() {
  const { pathname } = useLocation()
  return <output data-testid="where">{pathname}</output>
}
const where = () => screen.getByTestId('where').textContent

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <AppProviders client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Where />
        <App />
      </MemoryRouter>
    </AppProviders>,
  )
  return client
}

type Handler = (init?: RequestInit) => Response | Promise<Response>
function stubApi(routes: Record<string, Handler>) {
  const all: Record<string, Handler> = {
    'POST /api/v1/auth/refresh': () => json(200, tokens),
    'GET /api/v1/members/me': () => json(200, { memberId: 1, email: 'ops@test', nickname: '운영자', role: 'ADMIN' }),
    'GET /api/v1/aiops/status': () => json(200, statusBody),
    'GET /api/v1/aiops/events': () => json(200, { items: [{ eventId: 'E-20261224-0031', target: 'ecs:was-api', rules: [{ name: 'was_p95_high', value: 1.04, threshold: 0.8, severity: 'warning' }], score: 1.3, status: 'DECIDED', suppressReason: null, escalatedFrom: null, openedAt: '', lastFiredAt: '', closedAt: null }], page: 0, size: 50, totalCount: 1 }),
    'GET /api/v1/aiops/decisions': () => json(200, { items: [], page: 0, size: 20, totalCount: 0 }),
    [`GET /api/v1/aiops/decisions/${ID}/metrics`]: () => json(200, metrics),
    ...routes,
  }
  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    const handler = all[`${init?.method ?? 'GET'} ${new URL(input, 'http://localhost').pathname}`]
    return handler ? handler(init) : problem(404, 'ERR_NOT_FOUND')
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}
const callsTo = (m: ReturnType<typeof stubApi>, key: string) =>
  m.mock.calls.filter(([u, init]) => `${init?.method ?? 'GET'} ${new URL(u, 'http://localhost').pathname}` === key)
const detailRoute = (body: () => Decision) => ({ [`GET /api/v1/aiops/decisions/${ID}`]: () => json(200, body()) })

beforeEach(() => {
  tokenStore.clear()
  localStorage.setItem('endlesstrip.refreshToken', 'r-0')
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const LABELS = ['승인', '거절', '런북 보기', '조치 완료', '롤백'] as const
const visibleButtons = () => LABELS.filter((name) => screen.queryByRole('button', { name }))

// 명세 S07 3-2 · A08 AC: 상태별로 보이는 조치 버튼.
test.each<[DecisionStatus, string[]]>([
  ['PENDING_APPROVAL', ['승인', '거절']],
  ['MANUAL_ACTION_REQUIRED', ['런북 보기', '조치 완료']],
  ['APPROVED', []],
  ['RUNNING', []],
  ['SUCCEEDED', ['롤백']],
  ['ROLLED_BACK', []],
  ['ROLLBACK_FAILED', []],
  ['ESCALATED', []],
  ['REJECTED', []],
  ['EXPIRED', []],
  ['MANUAL_DONE', []],
])('%s 결정의 조치 버튼은 %j 이다', async (status, expected) => {
  stubApi(detailRoute(() => decision(status)))
  renderAt(`/ops/decisions/${ID}`)
  await screen.findByRole('heading', { name: `결정 #${ID}`, level: 1 })
  expect(visibleButtons()).toEqual(expected)
  // 대기 상태만 만료 카운트다운, 진행 상태만 관찰 구간 진행률을 보인다.
  const waiting = status === 'PENDING_APPROVAL' || status === 'MANUAL_ACTION_REQUIRED'
  expect(screen.queryByRole('timer') !== null).toBe(waiting)
  expect(screen.queryByRole('progressbar') !== null).toBe(status === 'APPROVED' || status === 'RUNNING')
})

test('롤백 결정은 SUCCEEDED 여도 다시 롤백하지 않는다', async () => {
  stubApi(detailRoute(() => decision('SUCCEEDED', { kind: 'ROLLBACK', rollbackOf: 'D-20261224-0012' })))
  renderAt(`/ops/decisions/${ID}`)
  expect(await screen.findByRole('link', { name: 'D-20261224-0012' })).toHaveAttribute('href', '/ops/decisions/D-20261224-0012')
  expect(visibleButtons()).toEqual([])
})

test('상세: 트리거 · AI 진단 · 조치 · 가드레일 · 타임라인 · 지표와 그 표를 보인다', async () => {
  stubApi(detailRoute(() => decision('MANUAL_ACTION_REQUIRED', { guardrail: { passed: false, violations: ['L3_MANUAL_ONLY', 'NEW_RULE'] } })))
  const user = userEvent.setup()
  renderAt(`/ops/decisions/${ID}`)
  expect(await screen.findByText('ecs:was-api: was_p95_high 1040ms (임계 800ms, warning)')).toBeInTheDocument()
  expect(screen.getByText('WAS_SATURATION (신뢰도 0.82)')).toBeInTheDocument()
  expect(screen.getByText('SCALE_OUT → 4 — WAS 부족')).toBeInTheDocument()
  // 같은 변경 값이 요약 카드와 판단 근거에 한 번씩 나온다.
  const summary = document.querySelector<HTMLElement>('.aiops-decision-summary')!
  expect(within(summary).getByText('변경').nextElementSibling).toHaveTextContent(/^desiredCount 2 → 4$/)
  const reason = screen.getByRole('region', { name: '판단 근거' })
  expect(within(reason).getByText('desiredCount 2 → 4')).toBeInTheDocument()
  expect(screen.getByText('⚠ L3 자동 실행 금지 → 수동 권고')).toBeInTheDocument()
  expect(screen.getByText('⚠ NEW_RULE')).toBeInTheDocument()
  expect(screen.getByText('AI 응답 (11.2초)')).toBeInTheDocument()
  expect(screen.getByRole('timer')).toHaveTextContent(/^(29:59|30:00)$/)
  // 그래프와 같은 정보를 요약 문구와 표로도 준다.
  const chart = await screen.findByRole('img', { name: /WAS 응답 p95/ })
  // 이름은 라벨 · 단위 · 요약 순이다. 단위와 요약 사이 구분이 없어 'p95ms시작' 으로 읽히는 점은 구현 쪽 의심 (보고 참조).
  expect(chart).toHaveAccessibleName(/^WAS 응답 p95.*시작 500ms · 끝 400ms · 최대 1040ms$/)
  const toggle = screen.getByRole('button', { name: '표로 보기' })
  await user.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('table', { name: 'PgBouncer 대기 클라이언트' })).toBeVisible()
})

test('승인: 확인 모달에서 코멘트와 함께 POST 하고, 성공하면 새로 받아 진행 상태를 보인다', async () => {
  let current = decision('PENDING_APPROVAL')
  const fetchMock = stubApi({
    ...detailRoute(() => current),
    [`POST /api/v1/aiops/decisions/${ID}/approve`]: () => {
      current = decision('RUNNING', { timeline: [...current.timeline, { at: new Date().toISOString(), step: 'APPLIED' }] })
      return json(202, {})
    },
  })
  const user = userEvent.setup()
  renderAt(`/ops/decisions/${ID}`)
  await user.click(await screen.findByRole('button', { name: '승인' }))
  const dialog = screen.getByRole('dialog', { name: '결정을 승인할까요?' })
  await user.type(within(dialog).getByLabelText('코멘트 (선택)'), ' 확인함 ')
  await user.click(within(dialog).getByRole('button', { name: '승인' }))
  expect(await screen.findByText('승인했어요. 실행을 시작해요.')).toBeInTheDocument()
  expect(await screen.findByRole('progressbar')).toBeInTheDocument()
  const [, init] = callsTo(fetchMock, `POST /api/v1/aiops/decisions/${ID}/approve`)[0]
  expect(JSON.parse(String(init!.body))).toEqual({ comment: '확인함' })
  expect((init!.headers as Record<string, string>).Authorization).toBe('Bearer a-1')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  // 누른 버튼이 사라졌으니 포커스는 결정 제목으로 간다.
  expect(screen.getByRole('heading', { name: `결정 #${ID}`, level: 1 })).toHaveFocus()
})

test('409 ERR_DECISION_STATE: 안내 후 모달을 닫고 결정을 새로 받는다', async () => {
  let current = decision('PENDING_APPROVAL')
  const fetchMock = stubApi({
    ...detailRoute(() => current),
    [`POST /api/v1/aiops/decisions/${ID}/reject`]: () => {
      current = decision('EXPIRED')
      return problem(409, 'ERR_DECISION_STATE')
    },
  })
  const user = userEvent.setup()
  renderAt(`/ops/decisions/${ID}`)
  await user.click(await screen.findByRole('button', { name: '거절' }))
  const before = callsTo(fetchMock, `GET /api/v1/aiops/decisions/${ID}`).length
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '거절' }))
  expect(await screen.findByText('상태가 바뀌어 처리할 수 없습니다.')).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(await screen.findByText('대기 시간이 지나 만료됐어요. 실행되지 않았어요.')).toBeInTheDocument()
  expect(callsTo(fetchMock, `GET /api/v1/aiops/decisions/${ID}`).length).toBeGreaterThan(before)
  expect(visibleButtons()).toEqual([])
  expect(where()).toBe(`/ops/decisions/${ID}`)
})

test('취소하면 모달을 연 버튼으로 포커스가 돌아가고 요청하지 않는다', async () => {
  const fetchMock = stubApi(detailRoute(() => decision('SUCCEEDED')))
  const user = userEvent.setup()
  renderAt(`/ops/decisions/${ID}`)
  const open = await screen.findByRole('button', { name: '롤백' })
  await user.click(open)
  await user.click(within(screen.getByRole('dialog', { name: '조치를 롤백할까요?' })).getByRole('button', { name: '취소' }))
  expect(open).toHaveFocus()
  expect(callsTo(fetchMock, `POST /api/v1/aiops/decisions/${ID}/rollback`)).toHaveLength(0)
})

test('조치 중 403: S02 (/) 로 보내고 권한 안내를 띄운다', async () => {
  stubApi({ ...detailRoute(() => decision('MANUAL_ACTION_REQUIRED')), [`POST /api/v1/aiops/decisions/${ID}/manual-complete`]: () => problem(403, 'ERR_FORBIDDEN') })
  const user = userEvent.setup()
  renderAt(`/ops/decisions/${ID}`)
  await user.click(await screen.findByRole('button', { name: '조치 완료' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '조치 완료' }))
  await waitFor(() => expect(where()).toBe('/'))
  expect(await screen.findByText('권한이 없는 화면이에요.')).toBeInTheDocument()
})

test('상세 조회 403: S02 (/) 로 보낸다', async () => {
  stubApi({ [`GET /api/v1/aiops/decisions/${ID}`]: () => problem(403, 'ERR_FORBIDDEN') })
  renderAt(`/ops/decisions/${ID}`)
  await waitFor(() => expect(where()).toBe('/'))
  expect(await screen.findByText('권한이 없는 화면이에요.')).toBeInTheDocument()
})

test('조치 중 401 (세션이 바뀐 뒤): 로그인으로 보내지 않고 다시 시도를 안내한다', async () => {
  stubApi({ ...detailRoute(() => decision('SUCCEEDED')), [`POST /api/v1/aiops/decisions/${ID}/rollback`]: () => problem(401, 'ERR_INVALID_TOKEN') })
  const user = userEvent.setup()
  renderAt(`/ops/decisions/${ID}`)
  await user.click(await screen.findByRole('button', { name: '롤백' }))
  const dialog = screen.getByRole('dialog')
  const confirm = within(dialog).getByRole('button', { name: '롤백' })
  await user.click(confirm)
  expect(await within(dialog).findByText('세션이 바뀌어 처리하지 못했어요. 다시 시도해 주세요.')).toBeInTheDocument()
  expect(confirm).toHaveFocus()
  expect(where()).toBe(`/ops/decisions/${ID}`)
})

test('없는 결정 (404): 안내 후 대시보드로 간다', async () => {
  stubApi({ [`GET /api/v1/aiops/decisions/${ID}`]: () => problem(404, 'ERR_DECISION_NOT_FOUND') })
  renderAt(`/ops/decisions/${ID}`)
  expect(await screen.findByText('결정을 찾을 수 없어요.')).toBeInTheDocument()
  await waitFor(() => expect(where()).toBe('/ops'))
})

test('형식이 틀린 decisionId 는 요청 없이 대시보드로 간다', async () => {
  const fetchMock = stubApi({})
  renderAt('/ops/decisions/x-1')
  await waitFor(() => expect(where()).toBe('/ops'))
  expect(fetchMock.mock.calls.some(([u]) => String(u).startsWith('/api/v1/aiops/decisions/'))).toBe(false)
})

test('ESCALATED 는 바로 다음에 만든 결정을 재진단 결정으로 잇는다', async () => {
  stubApi({
    ...detailRoute(() => decision('ESCALATED')),
    'GET /api/v1/aiops/decisions': () =>
      json(200, {
        items: [
          summary('D-20261224-0016', '2026-12-24T21:20:00+09:00'),
          summary('D-20261224-0015', '2026-12-24T21:10:00+09:00'),
          summary(ID, '2026-12-24T21:04:00+09:00', 'ESCALATED'),
          summary('D-20261224-0013', '2026-12-24T20:57:00+09:00'),
        ],
        page: 0,
        size: 20,
        totalCount: 4,
      }),
  })
  renderAt(`/ops/decisions/${ID}`)
  expect(await screen.findByRole('link', { name: 'D-20261224-0015 (DB_LOCKDOWN L2)' })).toHaveAttribute('href', '/ops/decisions/D-20261224-0015')
})

test('모르는 상태 · 종류는 원문으로 보이고 조치 버튼을 내지 않는다', async () => {
  stubApi(detailRoute(() => decision('PAUSED_BY_HUMAN', { kind: 'SHADOW' })))
  renderAt(`/ops/decisions/${ID}`)
  expect(await screen.findByText('알 수 없는 상태 (PAUSED_BY_HUMAN)')).toBeInTheDocument()
  expect(visibleButtons()).toEqual([])
})

test.each<[string, Partial<Record<keyof Decision, unknown>>]>([
  ['guardrail: null', { guardrail: null }],
  ['timeline 항목이 객체가 아님', { timeline: ['x'] }],
  ['aiOutput.params: null', { aiOutput: { ...decision('SUCCEEDED').aiOutput, params: null } }],
])('계약에 없는 응답 (%s) 은 빈 화면 대신 오류 배너를 보인다', async (_, over) => {
  stubApi(detailRoute(() => ({ ...decision('SUCCEEDED'), ...over }) as Decision))
  renderAt(`/ops/decisions/${ID}`)
  const banner = (await screen.findByText('결정을 불러오지 못했어요.')).closest<HTMLElement>('[role="alert"]')!
  expect(within(banner).getByRole('button', { name: '다시 시도' })).toBeInTheDocument()
})

test('롤백 결정 상세: 트리거 · 진단은 원 결정의 것임을 밝히고, 조치 칸에는 실제 롤백 (복원 값) 을 보인다', async () => {
  stubApi(detailRoute(() => decision('RUNNING', { kind: 'ROLLBACK', rollbackOf: 'D-20261224-0012', before: { desiredCount: 4 }, after: { desiredCount: 2 } })))
  renderAt(`/ops/decisions/${ID}`)
  expect(await screen.findByText('트리거 (원 결정)')).toBeInTheDocument()
  expect(screen.getByText('AI 진단 (원 결정)')).toBeInTheDocument()
  expect(screen.getByText('롤백 — 조치 전 값으로 복원 (desiredCount 4 → 2)')).toBeInTheDocument()
  expect(screen.queryByText(/SCALE_OUT → 4/)).not.toBeInTheDocument()
})

test('확인 모달이 열린 사이 갱신으로 그 조치를 할 수 없게 되면 모달을 닫고 상태가 바뀌었다고 알린다', async () => {
  let current = decision('PENDING_APPROVAL')
  const fetchMock = stubApi(detailRoute(() => current))
  const user = userEvent.setup()
  const client = renderAt(`/ops/decisions/${ID}`)
  await user.click(await screen.findByRole('button', { name: '승인' }))
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  current = decision('EXPIRED')
  await act(() => client.refetchQueries({ queryKey: ['aiops', 'decision', ID] }))
  expect(await screen.findByText('상태가 바뀌었어요. 지금 상태를 확인해 주세요.')).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(callsTo(fetchMock, `POST /api/v1/aiops/decisions/${ID}/approve`)).toHaveLength(0)
})

test('처리 중에는 취소 · Esc · 닫기로 모달을 닫지 않는다', async () => {
  let release!: (r: Response) => void
  stubApi({ ...detailRoute(() => decision('PENDING_APPROVAL')), [`POST /api/v1/aiops/decisions/${ID}/reject`]: () => new Promise<Response>((r) => (release = r)) })
  const user = userEvent.setup()
  renderAt(`/ops/decisions/${ID}`)
  await user.click(await screen.findByRole('button', { name: '거절' }))
  const dialog = screen.getByRole('dialog')
  await user.click(within(dialog).getByRole('button', { name: '거절' }))
  const cancel = within(dialog).getByRole('button', { name: '취소' })
  await waitFor(() => expect(cancel).toHaveAttribute('aria-disabled', 'true'))
  await user.click(cancel)
  await user.keyboard('{Escape}')
  await user.click(within(dialog).getByRole('button', { name: '닫기' }))
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  release(json(200, {}))
  expect(await screen.findByText('결정을 거절했어요.')).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('만료 카운트다운이 0 이 되면 결정을 다시 받는다', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  const last = Date.now() - 10 * 60_000 + 2_000 // 2초 뒤 만료
  const fetchMock = stubApi(detailRoute(() => decision('PENDING_APPROVAL', { timeline: [{ at: new Date(last).toISOString(), step: 'AI_DECIDED' }] })))
  renderAt(`/ops/decisions/${ID}`)
  await screen.findByRole('timer')
  const before = callsTo(fetchMock, `GET /api/v1/aiops/decisions/${ID}`).length
  await act(() => vi.advanceTimersByTimeAsync(3_000))
  expect(screen.getByRole('timer')).toHaveTextContent('00:00')
  await waitFor(() => expect(callsTo(fetchMock, `GET /api/v1/aiops/decisions/${ID}`).length).toBe(before + 1))
})

test('ESCALATED: 재진단 이벤트의 escalatedFrom 이 있으면 추정 대신 그 이벤트로 만든 결정을 잇는다', async () => {
  stubApi({
    ...detailRoute(() => decision('ESCALATED')),
    'GET /api/v1/aiops/events': () =>
      json(200, { items: [{ eventId: 'E-77', target: 'postgres:main', rules: [], score: 1, status: 'DECIDED', suppressReason: null, escalatedFrom: ID, openedAt: '', lastFiredAt: '', closedAt: null }], page: 0, size: 50, totalCount: 1 }),
    'GET /api/v1/aiops/decisions': () =>
      json(200, {
        items: [
          { ...summary('D-20261224-0016', '2026-12-24T21:20:00+09:00'), eventId: 'E-77' },
          { ...summary('D-20261224-0015', '2026-12-24T21:10:00+09:00'), eventId: 'E-70' },
          summary(ID, '2026-12-24T21:04:00+09:00', 'ESCALATED'),
        ],
        page: 0,
        size: 20,
        totalCount: 3,
      }),
  })
  renderAt(`/ops/decisions/${ID}`)
  expect(await screen.findByRole('link', { name: 'D-20261224-0016 (DB_LOCKDOWN L2)' })).toHaveAttribute('href', '/ops/decisions/D-20261224-0016')
})

test('차트: 수집 공백 (null) 에서 선을 끊고, 점 1개 지표는 점으로, 정수 지표의 같은 눈금 라벨은 한 번만 그린다', async () => {
  stubApi({
    ...detailRoute(() => decision('SUCCEEDED')),
    [`GET /api/v1/aiops/decisions/${ID}/metrics`]: () =>
      json(200, {
        from: '',
        to: '',
        series: [
          { name: 'p95', points: [[1000, 0.5], [1030, null], [1060, 0.4], [1090, 0.45]] },
          { name: 'pgCpu', points: [[1000, 0.7]] },
          { name: 'pgbWaiting', points: [[1000, 0], [1030, 1], [1060, 0]] },
        ],
      }),
  })
  renderAt(`/ops/decisions/${ID}`)
  const p95 = await screen.findByRole('img', { name: /WAS 응답 p95/ })
  expect(p95).toHaveAccessibleName(/수집 공백 1구간/)
  expect(p95.querySelector('path')!.getAttribute('d')!.match(/M/g)).toHaveLength(2)
  expect(p95.querySelectorAll('circle')).toHaveLength(1) // 공백 앞의 외딴 첫 점
  const cpu = screen.getByRole('img', { name: /PG CPU/ })
  expect(cpu.querySelectorAll('circle')).toHaveLength(1)
  const waiting = screen.getByRole('img', { name: /PgBouncer/ })
  const labels = [...waiting.querySelectorAll('.aiops-chart-grid text')].map((t) => t.textContent)
  expect(new Set(labels).size).toBe(labels.length)
})

test('진행 중에는 지표도 결정과 같은 주기로 새로 받고, 종결로 바뀌면 한 번 더 받는다', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  const applied = { at: new Date(Date.now() - 60_000).toISOString(), step: 'APPLIED' }
  let current = decision('RUNNING', { timeline: [...decision('RUNNING').timeline, applied] })
  const fetchMock = stubApi(detailRoute(() => current))
  renderAt(`/ops/decisions/${ID}`)
  await screen.findByRole('img', { name: /WAS 응답 p95/ })
  const metricsCalls = () => callsTo(fetchMock, `GET /api/v1/aiops/decisions/${ID}/metrics`).length
  const first = metricsCalls()
  await act(() => vi.advanceTimersByTimeAsync(30_500))
  await waitFor(() => expect(metricsCalls()).toBe(first + 1))
  current = decision('SUCCEEDED', { timeline: current.timeline })
  await act(() => vi.advanceTimersByTimeAsync(30_000))
  expect(await screen.findByText('관찰 구간에서 지표가 회복되어 조치가 성공했어요.')).toBeInTheDocument()
  await waitFor(() => expect(metricsCalls()).toBe(first + 2))
  // 종결 뒤로는 더 받지 않는다.
  await act(() => vi.advanceTimersByTimeAsync(90_000))
  expect(metricsCalls()).toBe(first + 2)
})

test('롤백 202 뒤: 원 결정이 ROLLED_BACK 이 될 때까지 롤백 진행 중과 롤백 결정 링크를 보이고 [롤백] 을 숨긴다', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  const RB = 'D-20261224-0020'
  let current = decision('SUCCEEDED')
  let items: DecisionSummary[] = []
  stubApi({
    ...detailRoute(() => current),
    'GET /api/v1/aiops/decisions': () => json(200, { items, page: 0, size: 20, totalCount: items.length }),
    [`POST /api/v1/aiops/decisions/${ID}/rollback`]: () => {
      items = [{ ...summary(RB, new Date().toISOString(), 'RUNNING'), kind: 'ROLLBACK', rollbackOf: ID }]
      return json(202, { status: 'RUNNING' })
    },
  })
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  renderAt(`/ops/decisions/${ID}`)
  await user.click(await screen.findByRole('button', { name: '롤백' }))
  await user.click(within(screen.getByRole('dialog', { name: '조치를 롤백할까요?' })).getByRole('button', { name: '롤백' }))
  expect(await screen.findByText(/롤백 진행 중/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: RB })).toHaveAttribute('href', `/ops/decisions/${RB}`)
  expect(screen.queryByRole('button', { name: '롤백' })).not.toBeInTheDocument()
  // 롤백이 끝나면 Agent 가 원 결정을 ROLLED_BACK 으로 닫는다.
  items = [{ ...items[0], status: 'SUCCEEDED' }]
  current = decision('ROLLED_BACK')
  await act(() => vi.advanceTimersByTimeAsync(30_500))
  expect(await screen.findByText('조치를 조치 전 값으로 되돌렸어요.')).toBeInTheDocument()
  expect(screen.queryByText(/롤백 진행 중/)).not.toBeInTheDocument()
})

test('새로 들어와도 목록에 진행 중인 롤백이 있으면 [롤백] 대신 롤백 진행 중을 보인다', async () => {
  const RB = 'D-20261224-0020'
  stubApi({
    ...detailRoute(() => decision('SUCCEEDED')),
    'GET /api/v1/aiops/decisions': () => json(200, { items: [{ ...summary(RB, new Date().toISOString(), 'RUNNING'), kind: 'ROLLBACK', rollbackOf: ID }], page: 0, size: 20, totalCount: 1 }),
  })
  renderAt(`/ops/decisions/${ID}`)
  expect(await screen.findByRole('link', { name: RB })).toBeInTheDocument()
  expect(screen.getByText(/롤백 진행 중/)).toBeInTheDocument()
  expect(visibleButtons()).toEqual([])
})
