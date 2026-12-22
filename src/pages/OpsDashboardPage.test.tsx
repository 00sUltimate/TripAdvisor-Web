import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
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

const event = (eventId: string) => ({ eventId, target: 'postgres:main', rules: [], score: 1.2, status: 'OPEN', suppressReason: null, escalatedFrom: null, openedAt: '', lastFiredAt: '', closedAt: null })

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
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test('헤더의 연결 표시는 상태 조회를 따른다: 확인 중 → 시스템 연결, 실패면 연결 실패 (is-error)', async () => {
  let release!: (r: Response) => void
  stubApi({ 'GET /api/v1/aiops/status': () => new Promise<Response>((resolve) => (release = resolve)) })
  renderAt('/ops')
  expect(await screen.findByText(/연결 확인 중/)).not.toHaveClass('is-error')
  release(json(200, baseStatus))
  expect(await screen.findByText(/시스템 연결/)).not.toHaveClass('is-error')
})

test('상태 조회가 실패하면 헤더에 연결 실패를 보인다', async () => {
  stubApi({ 'GET /api/v1/aiops/status': () => problem(500, 'ERR_INTERNAL') })
  renderAt('/ops')
  expect(await screen.findByText(/연결 실패/)).toHaveClass('is-error')
  expect(screen.queryByText(/시스템 연결/)).not.toBeInTheDocument()
})

// 실행 모드 버튼 → 선택 모달에서 모드를 고르고 [모드 선택] → 확인 모달이 뜬 상태로 둔다.
async function pickMode(user: ReturnType<typeof userEvent.setup>, from: string, to: string) {
  await user.click(await screen.findByRole('button', { name: `실행 모드 ${from}` }))
  const picker = screen.getByRole('dialog', { name: '실행 모드 변경' })
  await user.click(within(within(picker).getByRole('radiogroup', { name: '실행 모드 선택' })).getByRole('radio', { name: new RegExp(`^${to}`) }))
  await user.click(within(picker).getByRole('button', { name: '모드 선택' }))
  return screen.getByRole('dialog', { name: '실행 모드를 바꿀까요?' })
}

test('요약 바 · 수동 조치 경보 · 결정 목록 (최신순) 을 보이고 결정 상세로 잇는다', async () => {
  const fetchMock = stubApi({})
  renderAt('/ops')
  const summary = await screen.findByRole('region', { name: '현재 상태 요약' })
  expect(within(summary).getAllByRole('definition').map((d) => d.querySelector('strong')!.textContent)).toEqual(['4 / 6', '1,320 ms', '0.4%', '91%', 'L2'])
  expect(screen.queryByText(/지표 수집 지연/)).not.toBeInTheDocument()
  expect(await screen.findByText('수동 조치 권고: DB_LOCKDOWN L3 (db:lockdown)')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'D-20261224-0015 상세' })).toHaveAttribute('href', '/ops/decisions/D-20261224-0015')
  expect(within(screen.getByRole('table')).getByRole('columnheader', { name: '결정 ID' })).toBeInTheDocument()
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
  const open = await screen.findByRole('button', { name: '런북 보기' })
  await user.click(open)
  const dialog = screen.getByRole('dialog', { name: 'DB 락다운 L3 런북' })
  expect(within(dialog).getAllByRole('listitem')).toHaveLength(5)
  await user.click(within(dialog).getByRole('button', { name: '닫기' }))
  expect(open).toHaveFocus()
})

test('stale 대상이 있으면 요약 바에 "지표 수집 지연" 경고, 승인 대기 · 열린 이벤트도 경보로 보인다', async () => {
  stubApi({
    'GET /api/v1/aiops/status': () => json(200, { ...baseStatus, stale: ['postgres:main'] }),
    'GET /api/v1/aiops/decisions': () => json(200, page([{ ...decisions[2], decisionId: 'D-20261224-0020', status: 'PENDING_APPROVAL' }])),
    'GET /api/v1/aiops/events': () => json(200, page([event('E-1'), event('E-2')])),
  })
  renderAt('/ops')
  expect(await screen.findByText('지표 수집 지연: postgres:main — 이 대상은 판단을 보류해요.')).toBeInTheDocument()
  expect(await screen.findByText('승인 대기: SCALE_OUT (ecs:was-api)')).toBeInTheDocument()
  expect(await screen.findByText('열린 이벤트 2건')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '런북 보기' })).not.toBeInTheDocument()
})

test('결정이 없으면 빈 상태 문구를 보인다', async () => {
  stubApi({ 'GET /api/v1/aiops/decisions': () => json(200, page([])) })
  renderAt('/ops')
  expect(await screen.findByText('최근 24시간 동안 감지된 이벤트가 없어요.')).toBeInTheDocument()
})

test('실행 모드: 버튼 → 선택 모달 → 확인 모달을 거쳐야 PUT 하고, 확인 모달을 취소하면 PUT 하지 않고 서버 값을 유지한다', async () => {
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
  const trigger = await screen.findByRole('button', { name: '실행 모드 SUPERVISED' })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  // 선택 모달: 현재 모드가 골라져 있고 같은 값이면 [현재 모드 유지] 로 닫기만 한다.
  await user.click(trigger)
  const picker = screen.getByRole('dialog', { name: '실행 모드 변경' })
  expect(within(picker).getByRole('radio', { name: /^SUPERVISED/ })).toBeChecked()
  await user.click(within(picker).getByRole('button', { name: '현재 모드 유지' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

  const cancelDialog = await pickMode(user, 'SUPERVISED', 'AUTO')
  await user.click(within(cancelDialog).getByRole('button', { name: '취소' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: '실행 모드 SUPERVISED' })).toHaveFocus()
  expect(screen.getByRole('button', { name: '실행 모드 SUPERVISED' })).toBeInTheDocument()
  expect(callsTo(fetchMock, 'PUT /api/v1/aiops/mode')).toHaveLength(0)

  const dialog = await pickMode(user, 'SUPERVISED', 'AUTO')
  expect(dialog.querySelector('.ui-modal-body p')).toHaveTextContent('SUPERVISED → AUTO. 가드레일을 통과하면 자동으로 실행해요.')
  await user.click(within(dialog).getByRole('button', { name: '모드 전환' }))
  expect(await screen.findByText('실행 모드를 AUTO 로 바꿨어요.')).toBeInTheDocument()
  expect(await screen.findByRole('button', { name: '실행 모드 AUTO' })).toBeInTheDocument()
  expect(callsTo(fetchMock, 'PUT /api/v1/aiops/mode')).toHaveLength(1)
})

test('모드 PUT 실패: 모달에 오류를 보이고 닫지 않는다', async () => {
  stubApi({ 'PUT /api/v1/aiops/mode': () => problem(500, 'ERR_INTERNAL') })
  const user = userEvent.setup()
  renderAt('/ops')
  const dialog = await pickMode(user, 'SUPERVISED', 'OFF')
  await user.click(within(dialog).getByRole('button', { name: '모드 전환' }))
  expect(await within(dialog).findByText('일시적인 오류가 발생했어요. 잠시 후 다시 시도해 주세요.')).toBeInTheDocument()
  expect(screen.getByRole('dialog')).toBeInTheDocument()
})

test('상태 API 가 실패하면 헤더 모드는 "확인 실패" (busy 아님) 이고 전환은 막히며, [다시 시도] 로 다시 받는다', async () => {
  let fail = true
  stubApi({ 'GET /api/v1/aiops/status': () => (fail ? problem(500, 'ERR_INTERNAL') : json(200, baseStatus)) })
  const user = userEvent.setup()
  renderAt('/ops')
  const trigger = await screen.findByRole('button', { name: '실행 모드 확인 중' })
  expect(trigger).toHaveAttribute('aria-busy', 'true')
  expect(await screen.findByRole('button', { name: '실행 모드 확인 실패' })).toHaveAttribute('aria-busy', 'false')
  await user.click(screen.getByRole('button', { name: '실행 모드 확인 실패' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  fail = false
  const header = screen.getByRole('navigation', { name: '운영 메뉴' })
  await user.click(within(header).getByRole('button', { name: '다시 시도' }))
  expect(await screen.findByRole('button', { name: '실행 모드 SUPERVISED' })).toHaveAttribute('aria-disabled', 'false')
})

test('모르는 실행 모드는 OFF 등으로 보이지 않고 "알 수 없음 (원문)" 으로 보이며, 전환 문구에서도 추측하지 않는다', async () => {
  stubApi({ 'GET /api/v1/aiops/status': () => json(200, { ...baseStatus, mode: 'TURBO' }) })
  const user = userEvent.setup()
  renderAt('/ops')
  const trigger = await screen.findByRole('button', { name: '실행 모드 알 수 없음 (TURBO)' })
  await user.click(trigger)
  // 모르는 값은 어느 라디오도 미리 고르지 않는다.
  for (const radio of within(screen.getByRole('dialog')).getAllByRole('radio')) expect(radio).not.toBeChecked()
  const dialog = await pickMode(user, '알 수 없음 (TURBO)', 'DRY_RUN')
  expect(dialog.querySelector('.ui-modal-body p')).toHaveTextContent(/^알 수 없음 \(TURBO\) → DRY_RUN\./)
})

test('모르는 결정 상태가 와도 목록이 그려지고 원문을 중립 표시로 보인다', async () => {
  stubApi({ 'GET /api/v1/aiops/decisions': () => json(200, page([{ ...decisions[2], status: 'PAUSED_BY_HUMAN' }])) })
  renderAt('/ops')
  expect(await screen.findByText('알 수 없는 상태 (PAUSED_BY_HUMAN)')).toBeInTheDocument()
  expect(screen.getByText('알 수 없는 상태 (PAUSED_BY_HUMAN)').closest('.ui-status')).toHaveClass('ui-status--neutral')
})

test('롤백 결정 행은 원 결정 링크와 실제 복원 값으로 보인다 (원 결정의 조치처럼 보이지 않는다)', async () => {
  stubApi({
    'GET /api/v1/aiops/decisions': () =>
      json(200, page([{ ...decisions[2], decisionId: 'D-20261224-0016', kind: 'ROLLBACK', rollbackOf: 'D-20261224-0012', before: { desiredCount: 4 }, after: { desiredCount: 2 }, status: 'RUNNING' }, { ...decisions[2], kind: 'ACTION' }])),
  })
  renderAt('/ops')
  const rows = within(await screen.findByRole('table')).getAllByRole('row').slice(1)
  const cells = within(rows[0]).getAllByRole('cell')
  expect(cells[3]).toHaveTextContent('롤백 · 원 결정 D-20261224-0012')
  expect(within(cells[3]).getByRole('link')).toHaveAttribute('href', '/ops/decisions/D-20261224-0012')
  expect(cells[4]).toHaveTextContent('복원 desiredCount 4 → 2')
  expect(within(rows[0]).queryByText('SCALE_OUT')).not.toBeInTheDocument()
  expect(within(rows[1]).getByText('SCALE_OUT')).toBeInTheDocument()
})

test.each(['GET /api/v1/aiops/decisions', 'GET /api/v1/aiops/events'])('%s 403 이어도 S02 (/) 로 보낸다', async (key) => {
  stubApi({ [key]: () => problem(403, 'ERR_FORBIDDEN') })
  renderAt('/ops')
  await waitFor(() => expect(where()).toBe('/'))
})

test('데이터가 있는 상태에서 결정 목록 · 이벤트 갱신이 실패하면 마지막 값을 두고 경고를 보인다', async () => {
  let fail = false
  stubApi({
    'GET /api/v1/aiops/decisions': () => (fail ? problem(500, 'ERR_INTERNAL') : json(200, page(decisions))),
    'GET /api/v1/aiops/events': () => (fail ? problem(500, 'ERR_INTERNAL') : json(200, page([event('E-1')]))),
  })
  const client = renderAt('/ops')
  expect(await screen.findByText('열린 이벤트 1건')).toBeInTheDocument()
  fail = true
  await act(() => client.refetchQueries({ queryKey: ['aiops'] }))
  expect(await screen.findByText(/^결정 목록을 새로 받지 못했어요\./)).toBeInTheDocument()
  expect(screen.getByText(/^열린 이벤트를 새로 받지 못했어요\./)).toBeInTheDocument()
  expect(screen.getByText('D-20261224-0012')).toBeInTheDocument()
  expect(screen.getByText('열린 이벤트 1건')).toBeInTheDocument()
})

test('요약 바 · 결정 목록 · 열린 이벤트를 30초마다 다시 받는다', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  const fetchMock = stubApi({})
  renderAt('/ops')
  await screen.findByRole('table')
  const count = () => ['status', 'decisions', 'events'].map((k) => callsTo(fetchMock, `GET /api/v1/aiops/${k}`).length)
  const before = count()
  await act(() => vi.advanceTimersByTimeAsync(29_000))
  expect(count()).toEqual(before)
  await act(() => vi.advanceTimersByTimeAsync(1_500))
  expect(count()).toEqual(before.map((n) => n + 1))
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
