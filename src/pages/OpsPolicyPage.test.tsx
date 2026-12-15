import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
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
  expect(await screen.findByText(/활성 정책 v7 · 작성자 #1/)).toHaveTextContent('실행 모드 SUPERVISED')
  expect(cpuThreshold()).toHaveValue('0.7')
  expect(screen.getByText('= 70%')).toBeInTheDocument()
  expect(screen.getByLabelText('확대 후 쿨다운 (초)')).toHaveValue('300')
  expect(screen.getByLabelText('시간당 AI 호출 상한 (회/시간)')).toHaveValue('20')
  expect(screen.getByLabelText('최대 풀 크기 (커넥션)')).toHaveValue('40')
  expect(saveButton()).toHaveAttribute('aria-disabled', 'true')
  expect(await screen.findByRole('button', { name: 'v6 활성화' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'v7 활성화' })).not.toBeInTheDocument()
  // 실행 모드는 헤더의 선택 상자 하나뿐이다 — 이 화면은 바꾸지 않는다.
  expect(screen.getAllByRole('combobox', { name: '실행 모드' })).toHaveLength(1)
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

  const dialog = await screen.findByRole('dialog', { name: '변경 내용을 확인해 주세요' })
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
  expect(await screen.findByText(/활성 정책 v8/)).toBeInTheDocument()
  expect(screen.getByText('바꾼 항목이 없어요.')).toBeInTheDocument()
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
  expect(screen.getByText(/활성 정책 v7/)).toBeInTheDocument()
})

test('저장 전 검증: 범위 · 형식 · 후보 감지 규칙 값 위반 항목을 강조하고 비교 모달 · PUT 없이 첫 항목으로 포커스를 옮긴다', async () => {
  const fetchMock = stubApi({})
  const user = userEvent.setup()
  renderAt()
  await edit(user, await screen.findByLabelText('임계값 (비율 0~1)'), '0.3')
  await edit(user, maxCount(), '9')
  expect(cpuThreshold()).toHaveAttribute('aria-invalid', 'true')
  expect(cpuThreshold()).toHaveAccessibleDescription(/후보 감지 규칙 값 \(50%\) 보다 낮출 수 없어요\./)
  expect(maxCount()).toHaveAttribute('aria-invalid', 'true')
  expect(maxCount()).toHaveAccessibleDescription(/2~6 사이여야 해요/)
  expect(screen.getByLabelText('최소 태스크 (개)')).toHaveAttribute('aria-invalid', 'false')
  await user.click(saveButton())
  expect(maxCount()).toHaveFocus()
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

test('400 ERR_TARGET_NOT_ALLOWED: 바꾼 값이 있는 대상을 강조한다', async () => {
  stubApi({ 'PUT /api/v1/aiops/policies': () => problem(400, 'ERR_TARGET_NOT_ALLOWED') })
  const user = userEvent.setup()
  renderAt()
  await edit(user, await screen.findByLabelText('최대 풀 크기 (커넥션)'), '30')
  await user.click(saveButton())
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '새 버전으로 저장' }))
  expect(await screen.findByText('허용 목록 밖 대상이 있어 저장하지 못했어요. 표시한 대상을 확인해 주세요.')).toBeInTheDocument()
  const lockdown = screen.getByRole('heading', { name: 'db:lockdown' })
  expect(lockdown.closest('section')).toHaveClass('is-invalid')
  expect(screen.getByRole('heading', { name: 'ecs:was-api' }).closest('section')).not.toHaveClass('is-invalid')
  await waitFor(() => expect(lockdown).toHaveFocus())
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
  const dialog = screen.getByRole('dialog', { name: '정책 v6 을 활성화할까요?' })
  expect(dialog).toHaveTextContent(/작성자 #2 · 2026-12-18 \d\d:30:00 에 만든 버전이에요\..*편집 중인 내용은 사라져요\./)
  await user.click(within(dialog).getByRole('button', { name: '취소' }))
  expect(open).toHaveFocus()
  expect(callsTo(fetchMock, 'POST /api/v1/aiops/policies/6/activate')).toHaveLength(0)

  await user.click(open)
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '활성화' }))
  expect(await screen.findByText('정책 v6 을 활성화했어요.')).toBeInTheDocument()
  expect(await screen.findByText(/활성 정책 v6 · 작성자 #2/)).toBeInTheDocument()
  expect(maxCount()).toHaveValue('6')
  expect(await screen.findByRole('button', { name: 'v7 활성화' })).toBeInTheDocument()
})

test('계약 밖 정책 응답은 빈 화면 대신 오류와 다시 시도를 보인다', async () => {
  stubApi({ 'GET /api/v1/aiops/policies/current': () => json(200, { _id: 7, targets: [] }) })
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
