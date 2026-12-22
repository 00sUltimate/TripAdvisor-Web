import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, useMutation } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { MemoryRouter, useLocation, useRoutes } from 'react-router-dom'
import App from './App'
import AppProviders from './app/AppProviders'
import { createQueryClient, shouldRetryQuery } from './app/queryClient'
import { appRoutes } from './app/routes'
import DesignPreviewPage from './pages/DesignPreviewPage'
import { tokenStore } from './auth/tokenStore'
import { ApiError, apiFetch } from './lib/api/client'

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const tokens = { accessToken: 'a-new', accessTokenExpiresIn: 1800, refreshToken: 'r-new', refreshTokenExpiresIn: 99 }
const member = (role: 'USER' | 'ADMIN') => ({ memberId: 1, email: 'a@b.c', nickname: '여행자', role })

function Where() {
  const { pathname, search, state } = useLocation()
  return <output data-testid="where">{`${pathname}${search} ${JSON.stringify(state)}`}</output>
}

function renderAt(path: string, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  render(
    <StrictMode>
      <AppProviders client={client}>
        <MemoryRouter initialEntries={[path]}>
          <Where />
          <App />
        </MemoryRouter>
      </AppProviders>
    </StrictMode>,
  )
}

// 새로고침 복원 경로로 로그인 상태를 만든다. 그 밖의 요청은 지역 목록으로 답한다.
function signedInAs(role: 'USER' | 'ADMIN') {
  localStorage.setItem('endlesstrip.refreshToken', 'r-old')
  vi.stubGlobal('fetch', vi.fn(async (url: string) =>
    url === '/api/v1/auth/refresh' ? json(200, tokens)
    : url === '/api/v1/members/me' ? json(200, member(role))
    : url === '/api/v1/auth/logout' ? new Response(null, { status: 204 })
    : json(200, { items: [] })))
}

beforeEach(() => tokenStore.clear())
afterEach(() => vi.unstubAllGlobals())

test('홈 (/) 은 관광지 탐색 화면이고 지역 선택지를 /api/v1/areas 에서 받는다', async () => {
  const areas = [{ areaCode: 11, name: '서울', sigungus: [] }, { areaCode: 26, name: '부산', sigungus: [] }]
  const fetchMock = vi.fn().mockImplementation((url: string) =>
    new Response(JSON.stringify(url === '/api/v1/areas' ? { items: areas } : { items: [], page: 0, size: 20, totalCount: 0 })))
  vi.stubGlobal('fetch', fetchMock)
  renderAt('/')
  expect(screen.getByRole('heading', { name: '다음 여행지를 발견해 보세요' })).toBeInTheDocument()
  expect(await screen.findByRole('option', { name: '부산' })).toBeInTheDocument()
  expect(fetchMock.mock.calls.map((c) => c[0])).toContain('/api/v1/areas')
})

test('지역 조회가 실패하면 오류 배너를 보이고 다시 시도할 수 있다', async () => {
  const fetchMock = vi.fn().mockImplementation(() => new Response('', { status: 500 }))
  vi.stubGlobal('fetch', fetchMock)
  renderAt('/')
  const banner = (await screen.findByText('지역 목록을 불러오지 못했어요.')).closest<HTMLElement>('[role="alert"]')!
  fetchMock.mockImplementation(() => new Response(JSON.stringify({ items: [{ areaCode: 11, name: '서울', sigungus: [] }] })))
  await userEvent.click(within(banner).getByRole('button', { name: '다시 시도' }))
  expect(await screen.findByRole('option', { name: '서울' })).toBeInTheDocument()
})

test('없는 경로는 404 안내를 보여 준다', () => {
  renderAt('/nope')
  expect(screen.getByText('페이지를 찾을 수 없습니다.')).toBeInTheDocument()
})

test('로그인 상태면 헤더에 닉네임 · 로그아웃이 보이고 ADMIN 이면 Agent 콘솔 링크가 보인다', async () => {
  signedInAs('ADMIN')
  renderAt('/plans')
  expect(await screen.findByRole('heading', { name: '내 일정' })).toBeInTheDocument()
  expect(screen.getByText('여행자')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '로그아웃' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Agent 콘솔' })).toHaveAttribute('href', '/ops')
})

test('USER 에게는 Agent 콘솔 링크가 없다', async () => {
  signedInAs('USER')
  renderAt('/plans')
  expect(await screen.findByRole('heading', { name: '내 일정' })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Agent 콘솔' })).not.toBeInTheDocument()
})

test('로그아웃하면 / 로 이동하고 로그인 링크가 보인다', async () => {
  signedInAs('USER')
  renderAt('/plans')
  await userEvent.click(await screen.findByRole('button', { name: '로그아웃' }))
  expect(await screen.findByRole('link', { name: '로그인' })).toHaveAttribute('href', '/login')
  expect(screen.getByTestId('where')).toHaveTextContent(/^\/ /)
  expect(tokenStore.getRefresh()).toBeNull()
})

test('/ 에서 로그아웃해도 세션이 지워지고 로그인 링크가 보인다', async () => {
  signedInAs('USER')
  renderAt('/')
  await userEvent.click(await screen.findByRole('button', { name: '로그아웃' }))
  expect(await screen.findByRole('link', { name: '로그인' })).toBeInTheDocument()
  expect(tokenStore.getRefresh()).toBeNull()
})

test('USER 가 /ops 에 가면 / 로 가며 권한 토스트가 1회 뜨고 state 가 지워진다', async () => {
  signedInAs('USER')
  renderAt('/ops')
  expect(await screen.findByText('권한이 없는 화면이에요.')).toBeInTheDocument()
  await vi.waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/ null')) // 라우터 갱신은 transition 이라 토스트보다 늦을 수 있다
  await new Promise((r) => setTimeout(r, 20))
  expect(screen.getAllByText('권한이 없는 화면이에요.')).toHaveLength(1)
})

test('ADMIN 은 콘솔 셸에서 /ops 대시보드를 보고, 실행 모드는 상태 API 값을 받기 전까지 추측하지 않는다', async () => {
  signedInAs('ADMIN')
  const fetchMock = vi.mocked(fetch)
  const fallback = fetchMock.getMockImplementation()!
  fetchMock.mockImplementation(async (url, init) =>
    url === '/api/v1/aiops/status'
      ? json(200, { mode: 'AUTO', wasTasks: { running: 2, desired: 2, min: 2, max: 6 }, p95Ms: 300, error5xxRate: 0, pgConnUsage: 0.4, lockdownLevel: 0, stale: [], activeDecisionId: null })
      : fallback(url, init))
  renderAt('/ops')
  expect(await screen.findByRole('heading', { name: 'Agent 운영 현황' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '실행 모드 확인 중' })).toHaveAttribute('aria-busy', 'true')
  expect(await screen.findByRole('button', { name: '실행 모드 AUTO' })).toHaveAttribute('aria-busy', 'false')
})

function SaveButton() {
  const save = useMutation({ mutationFn: () => apiFetch('/api/v1/plans', { method: 'POST', body: {} }) })
  return <button type="button" onClick={() => save.mutate()}>저장</button>
}

test('mutation 이 503 read-only 로 실패하면 공통 토스트가 뜬다 (다른 실패는 띄우지 않는다)', async () => {
  const fetchMock = vi.fn(async () => json(500, { code: 'ERR_INTERNAL' }))
  vi.stubGlobal('fetch', fetchMock)
  render(<AppProviders client={createQueryClient()}><SaveButton /></AppProviders>)
  // 상태 · code 중 하나만 맞으면 공통 안내 대상이 아니다.
  for (const [i, [status, code]] of ([[503, 'ERR_OTHER'], [500, 'ERR_SERVICE_READ_ONLY']] as const).entries()) {
    fetchMock.mockImplementation(async () => json(status, { code }))
    await userEvent.click(screen.getByRole('button', { name: '저장' }))
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(i + 1))
  }
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  fetchMock.mockImplementation(async () => json(503, { code: 'ERR_SERVICE_READ_ONLY' }))
  await userEvent.click(screen.getByRole('button', { name: '저장' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('지금은 저장할 수 없어요. 잠시 후 다시 시도해 주세요.')
  expect(fetchMock).toHaveBeenCalledTimes(3) // mutation 은 재시도하지 않는다
})

test('retry 판정: 4xx ApiError 는 재시도하지 않고 5xx · 네트워크는 2회까지', () => {
  for (const status of [400, 401, 404, 499]) expect(shouldRetryQuery(0, new ApiError({ status, code: 'ERR_X' }))).toBe(false)
  for (const e of [new ApiError({ status: 500, code: 'ERR_INTERNAL' }), new ApiError({ status: 0, code: 'ERR_NETWORK' }), new TypeError('x')]) {
    expect(shouldRetryQuery(0, e)).toBe(true)
    expect(shouldRetryQuery(1, e)).toBe(true)
    expect(shouldRetryQuery(2, e)).toBe(false)
  }
  expect(createQueryClient().getDefaultOptions().mutations?.retry).toBe(false)
})

function RoutesAt({ dev }: { dev: boolean }) {
  return useRoutes(appRoutes(dev ? <DesignPreviewPage /> : null))
}

test('/_design 은 개발 모드에서만 등록되고 운영 모드에서는 404 다', () => {
  const renderDesign = (dev: boolean) =>
    render(
      <AppProviders client={new QueryClient()}>
        <MemoryRouter initialEntries={['/_design']}>
          <RoutesAt dev={dev} />
        </MemoryRouter>
      </AppProviders>,
    )
  const { unmount } = renderDesign(false)
  expect(screen.getByText('페이지를 찾을 수 없습니다.')).toBeInTheDocument()
  unmount()
  renderDesign(true)
  expect(screen.queryByText('페이지를 찾을 수 없습니다.')).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Endless Trip / Design system' })).toBeInTheDocument()
})

test('보호 화면에서 세션 중 401 로 세션이 지워지면 /login?redirect=<현재 경로> 로 이동한다', async () => {
  signedInAs('USER')
  renderAt('/plans?x=1')
  expect(await screen.findByRole('heading', { name: '내 일정' })).toBeInTheDocument()
  vi.stubGlobal('fetch', vi.fn(async (url: string) =>
    url === '/api/v1/auth/refresh' ? json(401, { code: 'ERR_INVALID_TOKEN' }) : json(401, { code: 'ERR_UNAUTHORIZED' })))
  await act(() => apiFetch('/api/v1/plans', { auth: true }).catch(() => {}))
  await vi.waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/login?redirect=%2Fplans%3Fx%3D1 null'))
})

test('로그아웃 이동이 반영되기 전에 다른 곳으로 가면 로그아웃을 취소하고 나중에 / 로 가도 로그아웃되지 않는다', async () => {
  signedInAs('USER')
  renderAt('/plans')
  const logoutButton = await screen.findByRole('button', { name: '로그아웃' })
  act(() => {
    fireEvent.click(logoutButton)
    fireEvent.click(screen.getByRole('link', { name: '내 일정' }))
  })
  await vi.waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(/^\/plans /))
  await userEvent.click(screen.getByRole('link', { name: 'Endless Trip 홈' }))
  await vi.waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(/^\/ /))
  await new Promise((r) => setTimeout(r, 20))
  expect(screen.getByRole('button', { name: '로그아웃' })).toBeInTheDocument()
  expect(tokenStore.getRefresh()).toBe('r-new')
})
