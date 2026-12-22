import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient } from '@tanstack/react-query'
import { MemoryRouter, useLocation } from 'react-router-dom'
import App from '../App'
import AppProviders from '../app/AppProviders'
import { tokenStore } from '../auth/tokenStore'
import type { Policy } from '../lib/api/aiops'

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const problem = (status: number, code: string) => json(status, { code, detail: `server ${code}` })
const tokens = { accessToken: 'a-1', accessTokenExpiresIn: 1800, refreshToken: 'r-1', refreshTokenExpiresIn: 99 }
const statusBody = { mode: 'SUPERVISED', wasTasks: { running: 4, desired: 4, min: 2, max: 6 }, p95Ms: 420, error5xxRate: 0.001, pgConnUsage: 0.62, lockdownLevel: 0, stale: [], activeDecisionId: null }

const policy = (version: number, over: Partial<Policy> = {}): Policy => ({
  _id: version,
  aiCallsPerHourLimit: 20,
  targets: {
    'ecs:was-api': { minCount: 2, maxCount: 6, maxStep: 2, cooldownOutSec: 300, cooldownInSec: 900, rules: { cpu_high: { threshold: 0.7, forSec: 180, weight: 1, direction: 'UP' } } },
    'db:lockdown': { minPoolSize: 10, maxPoolSize: 40, cooldownSec: 180 },
  },
  createdBy: 1,
  createdAt: '2026-12-20T10:00:00+09:00',
  // 화면이 모르는 필드 — 그대로 다시 보내야 한다.
  notes: { owner: 'ops' },
  ...over,
})
const versions = (active: number) => ({
  items: [7, 6, 5].map((v) => ({ version: v, createdBy: v === 6 ? 2 : 1, createdAt: '2026-12-18T09:30:00+09:00', active: v === active })),
  page: 0,
  size: 20,
  totalCount: 3,
})

function Where() {
  const { pathname } = useLocation()
  return <output data-testid="where">{pathname}</output>
}
const where = () => screen.getByTestId('where').textContent

function renderAt(path = '/ops/policies') {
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
    'GET /api/v1/aiops/policies/current': () => json(200, policy(7)),
    'GET /api/v1/aiops/policies': () => json(200, versions(7)),
    'GET /api/v1/aiops/decisions': () => json(200, { items: [], page: 0, size: 20, totalCount: 0 }),
    'GET /api/v1/aiops/events': () => json(200, { items: [], page: 0, size: 20, totalCount: 0 }),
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

beforeEach(() => {
  tokenStore.clear()
  localStorage.setItem('endlesstrip.refreshToken', 'r-0')
})
afterEach(() => {
  vi.unstubAllGlobals()
})

const cpuThreshold = () => within(screen.getByRole('group', { name: /cpu_high/ })).getByLabelText('임계값 (비율 0~1)')
const maxCount = () => screen.getByLabelText('최대 태스크 (개)')
const saveButton = () => screen.getByRole('button', { name: '저장' })

async function edit(user: ReturnType<typeof userEvent.setup>, input: HTMLElement, value: string) {
  await user.clear(input)
  await user.type(input, value)
}

test('조회: 활성 정책 값 · 단위 · 실행 모드 · 버전 목록을 보이고, 바꾼 항목이 없으면 [저장] 은 막혀 있다', async () => {
  stubApi({})
  renderAt()
  expect(await screen.findByRole('heading', { name: '활성 정책 v7' })).toBeInTheDocument()
  expect(screen.getByText(/^작성자 #1 · /)).not.toHaveTextContent('실행 모드')
  expect(screen.getByText('실행 모드 SUPERVISED · 실행 모드는 상단 헤더에서 바꿔요')).toBeInTheDocument()
  expect(cpuThreshold()).toHaveValue('0.7')
  expect(screen.getByText('= 70%')).toBeInTheDocument()
  expect(screen.getByLabelText('확대 후 쿨다운 (초)')).toHaveValue('300')
  expect(screen.getByLabelText('시간당 AI 호출 상한 (회/시간)')).toHaveValue('20')
  expect(screen.getByLabelText('최대 풀 크기 (커넥션)')).toHaveValue('40')
  expect(saveButton()).toHaveAttribute('aria-disabled', 'true')
  expect(await screen.findByRole('button', { name: 'v6 활성화' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'v7 활성화' })).not.toBeInTheDocument()
  // 실행 모드는 헤더의 버튼 하나뿐이다 — 이 화면은 바꾸지 않는다.
  expect(screen.getAllByRole('button', { name: /^실행 모드 / })).toHaveLength(1)
  expect(screen.queryByRole('combobox', { name: '실행 모드' })).not.toBeInTheDocument()
})

test('저장: 바뀐 항목만 비교 모달에 보이고, [새 버전으로 저장] 하면 모르는 필드를 보존한 정책 전체를 PUT 하고 새 활성 버전으로 다시 연다', async () => {
  let active = 7
  const fetchMock = stubApi({
    'GET /api/v1/aiops/policies/current': () => json(200, active === 7 ? policy(7) : policy(8, { aiCallsPerHourLimit: 20, createdBy: 1 })),
    'PUT /api/v1/aiops/policies': () => {
      active = 8
      return json(201, { version: 8 })
    },
  })
  const user = userEvent.setup()
  renderAt()
  await edit(user, await screen.findByLabelText('임계값 (비율 0~1)'), '0.75')
  expect(screen.getByText('편집 중 · 바꾼 항목 1개')).toBeInTheDocument()
  await user.click(saveButton())

  const dialog = await screen.findByRole('dialog', { name: '정책 변경 비교' })
  const rows = within(dialog).getAllByRole('row').slice(1)
  expect(rows.map((r) => within(r).getAllByRole('cell').map((c) => c.textContent))).toEqual([['targets › ecs:was-api › rules › cpu_high › threshold', '0.7', '0.75']])
  expect(within(dialog).queryByText(/활성 버전이 v/)).not.toBeInTheDocument()
  expect(callsTo(fetchMock, 'PUT /api/v1/aiops/policies')).toHaveLength(0)

  await user.click(within(dialog).getByRole('button', { name: '새 버전으로 저장' }))
  expect(await screen.findByText('새 정책 버전을 저장하고 활성화했어요.')).toBeInTheDocument()
  const [, init] = callsTo(fetchMock, 'PUT /api/v1/aiops/policies')[0]
  const body = JSON.parse(String(init?.body))
  expect(body).not.toHaveProperty('_id')
  expect(body.notes).toEqual({ owner: 'ops' })
  expect(body.targets['ecs:was-api'].rules.cpu_high).toEqual({ threshold: 0.75, forSec: 180, weight: 1, direction: 'UP' })
  expect(body.targets['db:lockdown']).toEqual({ minPoolSize: 10, maxPoolSize: 40, cooldownSec: 180 })
  expect(await screen.findByRole('heading', { name: '활성 정책 v8' })).toBeInTheDocument()
  expect(screen.getByText('바꾼 항목이 없어요.')).toBeInTheDocument()
  // 다시 시작하며 사라진 [저장] 대신 새 활성 버전 제목으로 포커스를 옮긴다 (body 로 떨어지지 않는다).
  await waitFor(() => expect(screen.getByRole('heading', { name: '활성 정책 v8' })).toHaveFocus())
})

test('편집을 시작한 뒤 다른 곳에서 활성 버전이 바뀌었으면 비교 모달에서 경고한다', async () => {
  let current = policy(7)
  stubApi({ 'GET /api/v1/aiops/policies/current': () => json(200, current) })
  const user = userEvent.setup()
  renderAt()
  await edit(user, await screen.findByLabelText('최대 태스크 (개)'), '5')
  current = policy(9)
  await user.click(saveButton())
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByRole('alert')).toHaveTextContent('편집을 시작한 뒤 활성 버전이 v9 으로 바뀌었어요.')
  // 편집 화면은 시작한 버전 (v7) 그대로다.
  expect(screen.getByRole('heading', { name: '활성 정책 v7' })).toBeInTheDocument()
})

test('저장 전 검증: 범위 · 형식 위반 항목을 강조하고 비교 모달 · PUT 없이 첫 항목으로 포커스를 옮긴다', async () => {
  const fetchMock = stubApi({})
  const user = userEvent.setup()
  renderAt()
  await edit(user, await screen.findByLabelText('임계값 (비율 0~1)'), '-0.3')
  await edit(user, maxCount(), '9')
  expect(cpuThreshold()).toHaveAttribute('aria-invalid', 'true')
  expect(cpuThreshold()).toHaveAccessibleDescription(/0 이상이어야 해요\./)
  expect(maxCount()).toHaveAttribute('aria-invalid', 'true')
  expect(maxCount()).toHaveAccessibleDescription(/2~6 사이여야 해요/)
  expect(screen.getByLabelText('최소 태스크 (개)')).toHaveAttribute('aria-invalid', 'false')
  await user.click(saveButton())
  expect(maxCount()).toHaveFocus()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await edit(user, maxCount(), '5')
  await user.click(saveButton())
  expect(cpuThreshold()).toHaveFocus()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(callsTo(fetchMock, 'PUT /api/v1/aiops/policies')).toHaveLength(0)
})

test('허용 목록 밖 대상이 있는 정책은 그 대상을 강조하고 저장하지 않는다', async () => {
  const fetchMock = stubApi({
    'GET /api/v1/aiops/policies/current': () => json(200, policy(7, { targets: { ...policy(7).targets, 'redis:main': { cooldownSec: 60 } } })),
  })
  const user = userEvent.setup()
  renderAt()
  const heading = await screen.findByRole('heading', { name: 'redis:main' })
  expect(heading.closest('section')).toHaveClass('is-invalid')
  expect(within(heading.closest('section')!).getByText(/허용 목록 밖 대상이에요/)).toBeInTheDocument()
  await edit(user, screen.getByLabelText('시간당 AI 호출 상한 (회/시간)'), '30')
  await user.click(saveButton())
  expect(heading).toHaveFocus()
  expect(callsTo(fetchMock, 'PUT /api/v1/aiops/policies')).toHaveLength(0)
})

test('400 ERR_POLICY_INVALID: 모달을 닫고 이번에 바꾼 항목을 강조해 포커스를 옮기며, 그 항목을 고치면 강조를 지운다', async () => {
  stubApi({ 'PUT /api/v1/aiops/policies': () => problem(400, 'ERR_POLICY_INVALID') })
  const user = userEvent.setup()
  renderAt()
  await edit(user, await screen.findByLabelText('임계값 (비율 0~1)'), '0.65')
  await user.click(saveButton())
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '새 버전으로 저장' }))
  expect(await screen.findByText('정책 규칙 (범위 · 형식 · 후보 감지 규칙 값) 에 맞지 않아 저장하지 못했어요. 표시한 항목을 확인해 주세요.')).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(cpuThreshold()).toHaveAttribute('aria-invalid', 'true')
  expect(cpuThreshold()).toHaveAccessibleDescription(/서버가 거부한 저장에서 바꾼 값이에요/)
  await waitFor(() => expect(cpuThreshold()).toHaveFocus())
  expect(maxCount()).toHaveAttribute('aria-invalid', 'false')
  await edit(user, cpuThreshold(), '0.8')
  expect(cpuThreshold()).toHaveAttribute('aria-invalid', 'false')
})

test('400 ERR_TARGET_NOT_ALLOWED: 허용 목록 밖 대상을 알 수 없으면 모든 대상을 강조하고, 대상의 값을 고치면 그 대상의 강조를 지운다', async () => {
  stubApi({ 'PUT /api/v1/aiops/policies': () => problem(400, 'ERR_TARGET_NOT_ALLOWED') })
  const user = userEvent.setup()
  renderAt()
  await edit(user, await screen.findByLabelText('최대 풀 크기 (커넥션)'), '30')
  await user.click(saveButton())
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '새 버전으로 저장' }))
  expect(await screen.findByText('허용 목록 밖 대상이 있어 저장하지 못했어요. 표시한 대상을 확인해 주세요.')).toBeInTheDocument()
  const lockdown = screen.getByRole('heading', { name: 'db:lockdown' })
  const was = screen.getByRole('heading', { name: 'ecs:was-api' })
  expect(lockdown.closest('section')).toHaveClass('is-invalid')
  expect(was.closest('section')).toHaveClass('is-invalid')
  // 허용 목록 안의 대상을 "허용 목록 밖" 이라고 단정하지 않는다.
  expect(within(was.closest('section')!).getByText('서버가 허용 목록 밖 대상이 있다고 거부했어요. 이 대상도 확인해 주세요.')).toBeInTheDocument()
  expect(screen.queryByText(/허용 목록 밖 대상이에요/)).not.toBeInTheDocument()
  await waitFor(() => expect(was).toHaveFocus())
  await edit(user, screen.getByLabelText('최대 풀 크기 (커넥션)'), '35')
  expect(lockdown.closest('section')).not.toHaveClass('is-invalid')
  expect(was.closest('section')).toHaveClass('is-invalid')
})

test('저장 중 401 (세션이 바뀐 뒤): 로그인으로 보내지 않고 모달에서 다시 시도를 안내한다', async () => {
  stubApi({ 'PUT /api/v1/aiops/policies': () => problem(401, 'ERR_INVALID_TOKEN') })
  const user = userEvent.setup()
  renderAt()
  await edit(user, await screen.findByLabelText('최대 태스크 (개)'), '5')
  await user.click(saveButton())
  const dialog = await screen.findByRole('dialog')
  await user.click(within(dialog).getByRole('button', { name: '새 버전으로 저장' }))
  expect(await within(dialog).findByText('세션이 바뀌어 처리하지 못했어요. 다시 시도해 주세요.')).toBeInTheDocument()
  expect(where()).toBe('/ops/policies')
})

test.each([
  ['조회', { 'GET /api/v1/aiops/policies/current': () => problem(403, 'ERR_FORBIDDEN') }, false],
  ['저장', { 'PUT /api/v1/aiops/policies': () => problem(403, 'ERR_FORBIDDEN') }, true],
])('%s 403: S02 (/) 로 보낸다', async (_, routes, save) => {
  stubApi(routes)
  const user = userEvent.setup()
  renderAt()
  if (save) {
    await edit(user, await screen.findByLabelText('최대 태스크 (개)'), '5')
    await user.click(saveButton())
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '새 버전으로 저장' }))
  }
  await waitFor(() => expect(where()).toBe('/'))
  expect(await screen.findByText('권한이 없는 화면이에요.')).toBeInTheDocument()
})

test('이전 버전 활성화: 버전 · 작성자 · 시각과 편집 중 경고를 확인한 뒤 POST 하고 새 활성 버전으로 다시 연다', async () => {
  let active = 7
  const fetchMock = stubApi({
    'GET /api/v1/aiops/policies/current': () => json(200, policy(active, active === 6 ? { createdBy: 2 } : {})),
    'GET /api/v1/aiops/policies': () => json(200, versions(active)),
    'POST /api/v1/aiops/policies/6/activate': () => {
      active = 6
      return json(200, {})
    },
  })
  const user = userEvent.setup()
  renderAt()
  await edit(user, await screen.findByLabelText('최대 태스크 (개)'), '5')
  const open = screen.getByRole('button', { name: 'v6 활성화' })
  await user.click(open)
  const dialog = screen.getByRole('dialog', { name: '이전 정책 활성화' })
  expect(dialog).toHaveTextContent('v6 정책을 다시 활성화합니다. 현재 적용 중인 정책 (v7) 과 다른 설정이 반영됩니다. 편집 중인 내용은 사라져요.')
  await user.click(within(dialog).getByRole('button', { name: '취소' }))
  expect(open).toHaveFocus()
  expect(callsTo(fetchMock, 'POST /api/v1/aiops/policies/6/activate')).toHaveLength(0)

  await user.click(open)
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'v6 활성화' }))
  expect(await screen.findByText('정책 v6 을 활성화했어요.')).toBeInTheDocument()
  expect(await screen.findByRole('heading', { name: '활성 정책 v6' })).toBeInTheDocument()
  expect(screen.getByText(/^작성자 #2 · /)).toBeInTheDocument()
  expect(maxCount()).toHaveValue('6')
  // 활성화한 버전의 행 버튼은 사라진다 — 새 활성 버전 제목으로 포커스를 옮긴다.
  await waitFor(() => expect(screen.getByRole('heading', { name: '활성 정책 v6' })).toHaveFocus())
  expect(await screen.findByRole('button', { name: 'v7 활성화' })).toBeInTheDocument()
})

test.each([
  ['targets 가 배열', { _id: 7, targets: [] }],
  ['대상이 객체가 아님', { ...policy(7), targets: { 'ecs:was-api': null } }],
  ['rules 가 배열', { ...policy(7), targets: { 'ecs:was-api': { rules: [] } } }],
  ['규칙 direction 이 문자열이 아님', { ...policy(7), targets: { 'ecs:was-api': { rules: { cpu_high: { threshold: 0.7, direction: 1 } } } } }],
])('계약 밖 정책 응답 (%s) 은 빈 화면 대신 오류와 다시 시도를 보인다', async (_, body) => {
  stubApi({ 'GET /api/v1/aiops/policies/current': () => json(200, body) })
  renderAt()
  const banner = (await screen.findByText('정책을 불러오지 못했어요.')).closest<HTMLElement>('[role="alert"]')!
  expect(within(banner).getByRole('button', { name: '다시 시도' })).toBeInTheDocument()
})

test('저장 중에는 취소 · Esc · 닫기로 비교 모달을 닫지 않고, 취소하면 [저장] 으로 포커스가 돌아간다', async () => {
  let release!: (r: Response) => void
  stubApi({ 'PUT /api/v1/aiops/policies': () => new Promise<Response>((r) => (release = r)) })
  const user = userEvent.setup()
  renderAt()
  await edit(user, await screen.findByLabelText('최대 태스크 (개)'), '5')
  await user.click(saveButton())
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '취소' }))
  expect(saveButton()).toHaveFocus()
  await user.click(saveButton())
  const dialog = await screen.findByRole('dialog')
  await user.click(within(dialog).getByRole('button', { name: '새 버전으로 저장' }))
  const cancel = within(dialog).getByRole('button', { name: '취소' })
  await waitFor(() => expect(cancel).toHaveAttribute('aria-disabled', 'true'))
  await user.click(cancel)
  await user.keyboard('{Escape}')
  await user.click(within(dialog).getByRole('button', { name: '닫기' }))
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  release(json(201, { version: 8 }))
  expect(await screen.findByText('새 정책 버전을 저장하고 활성화했어요.')).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('저장 뒤 재조회가 실패하면 저장한 편집으로 다시 저장 · 활성화하지 못하게 막고, 다시 불러오면 새 버전으로 연다', async () => {
  let state: 'v7' | 'fail' | 'v8' = 'v7'
  const fetchMock = stubApi({
    'GET /api/v1/aiops/policies/current': () => (state === 'v7' ? json(200, policy(7)) : state === 'fail' ? problem(500, 'ERR_INTERNAL') : json(200, policy(8, { aiCallsPerHourLimit: 30 }))),
    'PUT /api/v1/aiops/policies': () => {
      state = 'fail'
      return json(201, { version: 8 })
    },
  })
  const user = userEvent.setup()
  renderAt()
  const limit = () => screen.getByLabelText('시간당 AI 호출 상한 (회/시간)')
  await edit(user, await screen.findByLabelText('시간당 AI 호출 상한 (회/시간)'), '30')
  await user.click(saveButton())
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '새 버전으로 저장' }))
  expect(await screen.findByText('저장됨 · 최신 정책을 불러오지 못했어요.')).toBeInTheDocument()
  expect(limit()).toHaveAttribute('readonly')
  expect(saveButton()).toHaveAttribute('aria-disabled', 'true')
  expect(screen.getByRole('button', { name: 'v6 활성화' })).toHaveAttribute('aria-disabled', 'true')
  await user.click(saveButton())
  await user.click(screen.getByRole('button', { name: 'v6 활성화' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(callsTo(fetchMock, 'PUT /api/v1/aiops/policies')).toHaveLength(1)

  state = 'v8'
  await user.click(screen.getByRole('button', { name: '다시 불러오기' }))
  expect(await screen.findByRole('heading', { name: '활성 정책 v8' })).toBeInTheDocument()
  expect(limit()).not.toHaveAttribute('readonly')
  expect(limit()).toHaveValue('30')
  expect(screen.getByText('바꾼 항목이 없어요.')).toBeInTheDocument()
  expect(screen.queryByText('저장됨 · 최신 정책을 불러오지 못했어요.')).not.toBeInTheDocument()
})

test.each(['0x1F', '1e3', '.5e1', '12345678901234567'])('십진수가 아니거나 정밀도를 넘는 입력 (%s) 은 거절한다', async (raw) => {
  stubApi({})
  const user = userEvent.setup()
  renderAt()
  await edit(user, await screen.findByLabelText('시간당 AI 호출 상한 (회/시간)'), raw)
  expect(screen.getByLabelText('시간당 AI 호출 상한 (회/시간)')).toHaveAttribute('aria-invalid', 'true')
  await user.click(saveButton())
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('비교 모달은 입력 원문이 아니라 실제로 보낼 숫자를 보인다', async () => {
  stubApi({})
  const user = userEvent.setup()
  renderAt()
  await edit(user, await screen.findByLabelText('임계값 (비율 0~1)'), '0.750')
  await user.click(saveButton())
  const row = within(await screen.findByRole('dialog')).getAllByRole('row')[1]
  expect(within(row).getAllByRole('cell').map((c) => c.textContent)).toEqual(['targets › ecs:was-api › rules › cpu_high › threshold', '0.7', '0.75'])
})

test('후보 감지 규칙 값보다 낮은 임계값은 막지 않고 입력 옆과 비교 모달에서 경고한다', async () => {
  const fetchMock = stubApi({ 'PUT /api/v1/aiops/policies': () => json(201, { version: 8 }) })
  const user = userEvent.setup()
  renderAt()
  await edit(user, await screen.findByLabelText('임계값 (비율 0~1)'), '0.3')
  expect(cpuThreshold()).toHaveAttribute('aria-invalid', 'false')
  expect(cpuThreshold()).toHaveAccessibleDescription(/후보 감지 규칙 값\(50%\)보다 낮아요/)
  await user.click(saveButton())
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByText('targets › ecs:was-api › rules › cpu_high › threshold: 후보 감지 규칙 값(50%)보다 낮아요')).toBeInTheDocument()
  await user.click(within(dialog).getByRole('button', { name: '새 버전으로 저장' }))
  await waitFor(() => expect(callsTo(fetchMock, 'PUT /api/v1/aiops/policies')).toHaveLength(1))
})

test('바뀐 항목이 없으면 [저장] 을 눌러도 다시 조회하거나 모달을 열지 않는다', async () => {
  const fetchMock = stubApi({})
  const user = userEvent.setup()
  renderAt()
  await screen.findByRole('heading', { name: '활성 정책 v7' })
  const before = callsTo(fetchMock, 'GET /api/v1/aiops/policies/current').length
  await user.click(saveButton())
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(callsTo(fetchMock, 'GET /api/v1/aiops/policies/current')).toHaveLength(before)
})

test.each([
  [403, 'ERR_FORBIDDEN'],
  [401, 'ERR_INVALID_TOKEN'],
])('저장 직전 재조회 %i: 403 은 / 로 보내고 401 은 다시 시도를 안내한다', async (status, code) => {
  let fail = false
  stubApi({ 'GET /api/v1/aiops/policies/current': () => (fail ? problem(status, code) : json(200, policy(7))) })
  const user = userEvent.setup()
  renderAt()
  await edit(user, await screen.findByLabelText('최대 태스크 (개)'), '5')
  fail = true
  await user.click(saveButton())
  if (status === 403) {
    await waitFor(() => expect(where()).toBe('/'))
  } else {
    expect(await screen.findByText('세션이 바뀌어 처리하지 못했어요. 다시 시도해 주세요.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(where()).toBe('/ops/policies')
  }
})

test('저장 중 503 읽기 전용: 공통 토스트 한 번, 모달을 닫고 편집을 남기며 [저장] 에 포커스를 둔다', async () => {
  stubApi({ 'PUT /api/v1/aiops/policies': () => problem(503, 'ERR_SERVICE_READ_ONLY') })
  const user = userEvent.setup()
  renderAt()
  await edit(user, await screen.findByLabelText('최대 태스크 (개)'), '5')
  await user.click(saveButton())
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '새 버전으로 저장' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(await screen.findAllByText('지금은 저장할 수 없어요. 잠시 후 다시 시도해 주세요.')).toHaveLength(1)
  expect(maxCount()).toHaveValue('5')
  expect(saveButton()).toHaveFocus()
})

test('[새 버전으로 저장] 을 연달아 눌러도 PUT 은 한 번이다', async () => {
  let release!: (r: Response) => void
  const fetchMock = stubApi({ 'PUT /api/v1/aiops/policies': () => new Promise<Response>((r) => (release = r)) })
  const user = userEvent.setup()
  renderAt()
  await edit(user, await screen.findByLabelText('최대 태스크 (개)'), '5')
  await user.click(saveButton())
  const confirm = within(await screen.findByRole('dialog')).getByRole('button', { name: '새 버전으로 저장' })
  await user.tripleClick(confirm)
  expect(callsTo(fetchMock, 'PUT /api/v1/aiops/policies')).toHaveLength(1)
  release(json(201, { version: 8 }))
  expect(await screen.findByText('새 정책 버전을 저장하고 활성화했어요.')).toBeInTheDocument()
})

test('편집하지 않았으면 활성화 모달에 편집 경고가 없다', async () => {
  stubApi({})
  const user = userEvent.setup()
  renderAt()
  await user.click(await screen.findByRole('button', { name: 'v6 활성화' }))
  const dialog = screen.getByRole('dialog', { name: '이전 정책 활성화' })
  expect(dialog).toHaveTextContent('v6 정책을 다시 활성화합니다. 현재 적용 중인 정책 (v7) 과 다른 설정이 반영됩니다.')
  expect(dialog).not.toHaveTextContent('편집 중인 내용은 사라져요.')
})

test('저장 직전 재조회 중에는 편집을 막고, 그사이 값이 바뀌어도 비교 모달과 PUT 은 검증한 값 그대로다', async () => {
  let hold: ((r: Response) => void) | null = null
  let calls = 0
  const fetchMock = stubApi({
    'GET /api/v1/aiops/policies/current': () => (++calls === 1 ? json(200, policy(7)) : new Promise<Response>((r) => (hold = r))),
    'PUT /api/v1/aiops/policies': () => json(201, { version: 8 }),
  })
  const user = userEvent.setup()
  renderAt()
  await edit(user, await screen.findByLabelText('최대 태스크 (개)'), '5')
  await user.click(saveButton())
  await waitFor(() => expect(hold).not.toBeNull())
  expect(maxCount()).toHaveAttribute('readonly')
  expect(screen.getByRole('button', { name: '되돌리기' })).toHaveAttribute('aria-disabled', 'true')
  expect(screen.getByRole('button', { name: 'v6 활성화' })).toHaveAttribute('aria-disabled', 'true')
  await user.click(screen.getByRole('button', { name: '되돌리기' }))
  // readOnly 를 우회한 변경 (예: 막기 전 렌더에서 온 입력) 도 검증한 값을 바꾸지 못한다.
  fireEvent.change(maxCount(), { target: { value: '' } })
  hold!(json(200, policy(7)))
  const dialog = await screen.findByRole('dialog')
  const row = within(dialog).getAllByRole('row')[1]
  expect(within(row).getAllByRole('cell').map((c) => c.textContent)).toEqual(['targets › ecs:was-api › maxCount', '6', '5'])
  await user.click(within(dialog).getByRole('button', { name: '새 버전으로 저장' }))
  expect(await screen.findByText('새 정책 버전을 저장하고 활성화했어요.')).toBeInTheDocument()
  const [, init] = callsTo(fetchMock, 'PUT /api/v1/aiops/policies')[0]
  expect(JSON.parse(String(init?.body)).targets['ecs:was-api'].maxCount).toBe(5)
})
