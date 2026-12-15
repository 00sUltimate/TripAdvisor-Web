import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { MemoryRouter, useLocation, useNavigationType } from 'react-router-dom'
import userEvent from '@testing-library/user-event'
import App from '../App'
import { apiFetch } from '../lib/api/client'
import AuthProvider from './AuthProvider'
import { useAuth, type AuthValue } from './authContext'
import { safeRedirect } from './safeRedirect'
import { ToastProvider } from '../ui/ToastProvider'
import { tokenStore } from './tokenStore'
import { useLoginRedirect } from './useLoginRedirect'

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const tokens = { accessToken: 'a-new', accessTokenExpiresIn: 1800, refreshToken: 'r-new', refreshTokenExpiresIn: 99 }
const me = (role: 'USER' | 'ADMIN') => ({ memberId: 1, email: 'a@b.c', nickname: 'n', role })

function Probe() {
  const { status } = useAuth()
  const { pathname, search } = useLocation()
  return (
    <>
      <p>{`${status} ${pathname}${search}`}</p>
      <small data-testid="state">{JSON.stringify(useLocation().state)}</small>
    </>
  )
}

const box: { auth?: AuthValue } = {}
function Grab() {
  const auth = useAuth()
  useEffect(() => {
    box.auth = auth
  })
  return <p>{auth.status}</p>
}

function renderApp(path: string) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={[path]}>
            <Probe />
            <App />
          </MemoryRouter>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>,
  )
}

beforeEach(() => tokenStore.clear())
afterEach(() => vi.unstubAllGlobals())

test('새로고침 복원: refresh 토큰이 있으면 getMe 결과로 authenticated', async () => {
  localStorage.setItem('endlesstrip.refreshToken', 'r-old')
  vi.stubGlobal('fetch', vi.fn(async (url: string) =>
    url === '/api/v1/auth/refresh' ? json(200, tokens) : json(200, me('USER'))))
  renderApp('/plans')
  expect(await screen.findByRole('heading', { name: '내 일정' })).toBeInTheDocument()
  expect(screen.getByText('authenticated /plans')).toBeInTheDocument()
})

test('복원 실패 시 anonymous 로 /login 으로 보낸다', async () => {
  localStorage.setItem('endlesstrip.refreshToken', 'r-old')
  vi.stubGlobal('fetch', vi.fn(async () => json(401, { code: 'ERR_INVALID_TOKEN' })))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  renderApp('/plans')
  expect(await screen.findByText('anonymous /login?redirect=%2Fplans')).toBeInTheDocument()
  expect(localStorage.getItem('endlesstrip.refreshToken')).toBeNull()
})

test('복원 중 네트워크 실패면 anonymous 이고 refresh 토큰은 남는다', async () => {
  localStorage.setItem('endlesstrip.refreshToken', 'r-old')
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('failed') }))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  renderApp('/')
  expect(await screen.findByText('anonymous /')).toBeInTheDocument()
  expect(localStorage.getItem('endlesstrip.refreshToken')).toBe('r-old')
})

test('RequireAuth 는 비로그인 시 현재 경로+쿼리를 redirect 로 달고 /login 으로 보낸다', () => {
  renderApp('/plans?x=1')
  expect(screen.getByText('anonymous /login?redirect=%2Fplans%3Fx%3D1')).toBeInTheDocument()
})

test('RequireAdmin 은 USER 를 / 로 보낸다', async () => {
  localStorage.setItem('endlesstrip.refreshToken', 'r-old')
  vi.stubGlobal('fetch', vi.fn(async (url: string) =>
    url === '/api/v1/auth/refresh' ? json(200, tokens) : url === '/api/v1/members/me' ? json(200, me('USER')) : json(200, { items: [] })))
  renderApp('/ops')
  expect(await screen.findByText('authenticated /')).toBeInTheDocument()
  // 가드가 실은 notice 는 TravelShell 이 토스트로 띄운 뒤 지운다 (App.test 에서 상세 검증).
  expect(await screen.findByText('권한이 없는 화면이에요.')).toBeInTheDocument()
})

test('ADMIN 은 /ops 를 본다', async () => {
  localStorage.setItem('endlesstrip.refreshToken', 'r-old')
  vi.stubGlobal('fetch', vi.fn(async (url: string) =>
    url === '/api/v1/auth/refresh' ? json(200, tokens) : json(200, me('ADMIN'))))
  renderApp('/ops')
  expect(await screen.findByText('운영')).toBeInTheDocument()
})

test('refresh 실패로 세션이 지워지면 status 가 anonymous 가 된다', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) =>
    url === '/api/v1/auth/login' ? json(200, tokens)
    : url === '/api/v1/members/me' ? json(200, me('USER'))
    : url === '/api/v1/auth/refresh' ? json(401, { code: 'ERR_INVALID_TOKEN' })
    : json(401, { code: 'ERR_UNAUTHORIZED' })))
  render(<QueryClientProvider client={new QueryClient()}><AuthProvider><Grab /></AuthProvider></QueryClientProvider>)
  await screen.findByText('anonymous')
  await box.auth!.login('a@b.c', 'pw')
  await screen.findByText('authenticated')
  await expect(apiFetch('/x', { auth: true })).rejects.toMatchObject({ code: 'ERR_INVALID_TOKEN' })
  await screen.findByText('anonymous')
})

test('logout 은 요청이 실패해도 로컬 세션을 지우고 경고를 남긴다', async () => {
  tokenStore.set({ accessToken: 'a', refreshToken: 'r' })
  vi.stubGlobal('fetch', vi.fn(async () => json(500, { code: 'ERR_INTERNAL' })))
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  render(<QueryClientProvider client={new QueryClient()}><AuthProvider><Grab /></AuthProvider></QueryClientProvider>)
  await box.auth!.logout()
  expect(warn).toHaveBeenCalled()
  expect(tokenStore.getRefresh()).toBeNull()
})

test('safeRedirect', () => {
  for (const bad of ['//evil.com', 'https://evil.com', 'javascript:alert(1)', '/\\evil.com', '/\t/evil.com', '/\n/evil.com', '/\r\\evil.com', '', null, undefined]) {
    expect(safeRedirect(bad)).toBe('/')
  }
  expect(safeRedirect('/plans?x=1')).toBe('/plans?x=1')
})

test('복원 refresh 가 진행 중일 때 logout 이 끝나면 응답이 와도 세션이 되살아나지 않는다', async () => {
  localStorage.setItem('endlesstrip.refreshToken', 'r-old')
  let release!: () => void
  const gate = new Promise<void>((r) => { release = r })
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/v1/auth/refresh') {
      await gate
      return json(200, tokens)
    }
    return url === '/api/v1/auth/logout' ? new Response(null, { status: 204 }) : json(200, me('USER'))
  }))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  render(<QueryClientProvider client={new QueryClient()}><AuthProvider><Grab /></AuthProvider></QueryClientProvider>)
  await screen.findByText('loading')
  await act(() => box.auth!.logout())
  await act(async () => {
    release()
    await gate
  })
  expect(await screen.findByText('anonymous')).toBeInTheDocument()
  expect(localStorage.getItem('endlesstrip.refreshToken')).toBeNull()
  expect(tokenStore.getAccess()).toBeNull()
})

test('세션이 지워지면 React Query 캐시가 비워진다', () => {
  const qc = new QueryClient()
  qc.setQueryData(['areas'], [1])
  render(<QueryClientProvider client={qc}><AuthProvider><Grab /></AuthProvider></QueryClientProvider>)
  act(() => tokenStore.clear())
  expect(qc.getQueryData(['areas'])).toBeUndefined()
})

test('N7: 진행 중 쿼리가 세션 삭제를 일으키면 error 로 끝나고 이전 회원 캐시는 남지 않는다', async () => {
  tokenStore.set({ accessToken: 'a-old', refreshToken: 'r-old' })
  vi.stubGlobal('fetch', vi.fn(async (url: string) =>
    url === '/api/v1/auth/refresh' ? json(200, tokens) : json(401, { code: 'ERR_UNAUTHORIZED' })))
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  qc.setQueryData(['private'], 'secret') // 비활성 캐시
  function Mine() {
    const q = useQuery({ queryKey: ['mine'], queryFn: () => apiFetch('/x', { auth: true }) })
    return <p>{`mine ${q.status}/${q.fetchStatus}`}</p>
  }
  render(<QueryClientProvider client={qc}><AuthProvider><Mine /></AuthProvider></QueryClientProvider>)
  expect(await screen.findByText('mine error/idle')).toBeInTheDocument()
  expect(tokenStore.getRefresh()).toBeNull()
  expect(qc.getQueryData(['private'])).toBeUndefined()
})

test('N7: 세션 삭제 시 활성 쿼리의 이전 회원 데이터도 지운다', async () => {
  tokenStore.set({ accessToken: 'a-old', refreshToken: 'r-old' })
  let calls = 0
  vi.stubGlobal('fetch', vi.fn(async () => json(200, { n: ++calls })))
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  function Mine() {
    const q = useQuery({ queryKey: ['mine'], queryFn: () => apiFetch<{ n: number }>('/x', { auth: true }) })
    return <p>{`mine ${q.data?.n ?? '-'}`}</p>
  }
  render(<QueryClientProvider client={qc}><AuthProvider><Mine /></AuthProvider></QueryClientProvider>)
  await screen.findByText('mine 1')
  vi.stubGlobal('fetch', vi.fn(async () => json(401, { code: 'ERR_UNAUTHORIZED' })))
  act(() => tokenStore.clear())
  expect(qc.getQueryData(['mine'])).toBeUndefined()
})

test('N2: 로그인 도중 세션이 지워지면 login 은 ERR_INVALID_TOKEN 으로 실패한다', async () => {
  let release!: () => void
  const gate = new Promise<void>((r) => { release = r })
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/v1/auth/login') {
      await gate
      return json(200, tokens)
    }
    return json(200, me('USER'))
  }))
  render(<QueryClientProvider client={new QueryClient()}><AuthProvider><Grab /></AuthProvider></QueryClientProvider>)
  const p = box.auth!.login('a@b.c', 'pw')
  act(() => tokenStore.clear())
  release()
  await expect(p).rejects.toMatchObject({ status: 401, code: 'ERR_INVALID_TOKEN' })
  expect(screen.getByText('anonymous')).toBeInTheDocument()
  expect(tokenStore.getRefresh()).toBeNull()
})

test('N3: 복원이 로그인 뒤에 늦게 실패해도 authenticated 를 덮지 않는다', async () => {
  localStorage.setItem('endlesstrip.refreshToken', 'r-old')
  let fail!: () => void
  const gate = new Promise<void>((r) => { fail = r })
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/v1/auth/refresh') {
      await gate
      throw new TypeError('failed')
    }
    return url === '/api/v1/auth/login' ? json(200, tokens) : json(200, me('USER'))
  }))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  render(<QueryClientProvider client={new QueryClient()}><AuthProvider><Grab /></AuthProvider></QueryClientProvider>)
  await act(() => box.auth!.login('a@b.c', 'pw'))
  expect(screen.getByText('authenticated')).toBeInTheDocument()
  await act(async () => {
    fail()
    await new Promise((r) => setTimeout(r, 20))
  })
  expect(screen.getByText('authenticated')).toBeInTheDocument()
})

test('복원 응답이 느린 사이 다른 계정으로 로그인하면 늦은 복원 결과가 새 세션을 덮지 않는다', async () => {
  localStorage.setItem('endlesstrip.refreshToken', 'r-A')
  let release!: () => void
  const gate = new Promise<void>((r) => { release = r })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (url === '/api/v1/auth/refresh') {
      await gate
      return json(200, { accessToken: 'a-A2', refreshToken: 'r-A2' })
    }
    if (url === '/api/v1/auth/login') return json(200, { accessToken: 'a-B', refreshToken: 'r-B' })
    const auth = (init.headers as Record<string, string>).Authorization
    return json(200, { ...me('USER'), nickname: auth === 'Bearer a-B' ? 'B' : 'A' })
  }))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const cleared = vi.fn()
  const off = tokenStore.subscribeClear(cleared)
  render(<QueryClientProvider client={new QueryClient()}><AuthProvider><Grab /></AuthProvider></QueryClientProvider>)
  await screen.findByText('loading')
  await act(() => box.auth!.login('a@b.c', 'pw'))
  await act(async () => {
    release()
    await new Promise((r) => setTimeout(r, 20))
  })
  off()
  expect(screen.getByText('authenticated')).toBeInTheDocument()
  expect(box.auth!.member?.nickname).toBe('B')
  expect(tokenStore.getRefresh()).toBe('r-B')
  expect(tokenStore.getAccess()).toBe('a-B')
  expect(cleared).not.toHaveBeenCalled()
})

test('복원 중 refresh 는 됐지만 getMe 가 5xx 면 anonymous 이고 access 만 버린다', async () => {
  localStorage.setItem('endlesstrip.refreshToken', 'r-old')
  vi.stubGlobal('fetch', vi.fn(async (url: string) =>
    url === '/api/v1/auth/refresh' ? json(200, tokens) : json(500, { code: 'ERR_INTERNAL' })))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  render(<QueryClientProvider client={new QueryClient()}><AuthProvider><Grab /></AuthProvider></QueryClientProvider>)
  expect(await screen.findByText('anonymous')).toBeInTheDocument()
  expect(tokenStore.getAccess()).toBeNull()
  expect(tokenStore.getRefresh()).toBe('r-new')
})

test('login 응답 형태가 틀리면 토큰을 저장하지 않는다', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => json(200, { accessToken: 'a' })))
  render(<QueryClientProvider client={new QueryClient()}><AuthProvider><Grab /></AuthProvider></QueryClientProvider>)
  await expect(box.auth!.login('a@b.c', 'pw')).rejects.toMatchObject({ code: 'ERR_UNKNOWN' })
  expect(tokenStore.getRefresh()).toBeNull()
  expect(tokenStore.getAccess()).toBeNull()
})

function RedirectButton() {
  const toLogin = useLoginRedirect()
  const { pathname, search } = useLocation()
  return (
    <>
      <button type="button" onClick={toLogin}>go</button>
      <p>{`${useNavigationType()} ${pathname}${search}`}</p>
    </>
  )
}

test('useLoginRedirect 는 현재 경로+쿼리를 redirect 로 달고 /login 으로 replace 이동한다', async () => {
  render(<MemoryRouter initialEntries={['/plans?x=1']}><RedirectButton /></MemoryRouter>)
  await userEvent.click(screen.getByRole('button', { name: 'go' }))
  expect(await screen.findByText('REPLACE /login?redirect=%2Fplans%3Fx%3D1')).toBeInTheDocument()
})

test('복원 refresh 가 로그인 뒤에 늦게 401 로 거부돼도 새 로그인 세션을 지우지 않는다', async () => {
  localStorage.setItem('endlesstrip.refreshToken', 'r-A')
  let release!: () => void
  const gate = new Promise<void>((r) => { release = r })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (url === '/api/v1/auth/refresh') {
      await gate
      return json(401, { code: 'ERR_INVALID_TOKEN' })
    }
    if (url === '/api/v1/auth/login') return json(200, { accessToken: 'a-B', refreshToken: 'r-B' })
    const auth = (init.headers as Record<string, string>).Authorization
    return json(200, { ...me('USER'), nickname: auth === 'Bearer a-B' ? 'B' : 'A' })
  }))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const cleared = vi.fn()
  const off = tokenStore.subscribeClear(cleared)
  render(<QueryClientProvider client={new QueryClient()}><AuthProvider><Grab /></AuthProvider></QueryClientProvider>)
  await screen.findByText('loading')
  await act(() => box.auth!.login('a@b.c', 'pw'))
  await act(async () => {
    release()
    await new Promise((r) => setTimeout(r, 20))
  })
  off()
  expect(screen.getByText('authenticated')).toBeInTheDocument()
  expect(box.auth!.member?.nickname).toBe('B')
  expect(tokenStore.getRefresh()).toBe('r-B')
  expect(cleared).not.toHaveBeenCalled()
})

test('logout 요청이 느린 사이 새 로그인이 끝나면 logout 은 새 세션을 지우지 않는다', async () => {
  tokenStore.set({ accessToken: 'a-A', refreshToken: 'r-A' })
  let release!: () => void
  const gate = new Promise<void>((r) => { release = r })
  const logoutBodies: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (url === '/api/v1/auth/logout') {
      logoutBodies.push(String(init.body))
      await gate
      return new Response(null, { status: 204 })
    }
    if (url === '/api/v1/auth/login') return json(200, { accessToken: 'a-B', refreshToken: 'r-B' })
    return json(200, { ...me('USER'), nickname: 'B' })
  }))
  const cleared = vi.fn()
  const off = tokenStore.subscribeClear(cleared)
  render(<QueryClientProvider client={new QueryClient()}><AuthProvider><Grab /></AuthProvider></QueryClientProvider>)
  const out = box.auth!.logout()
  await act(() => box.auth!.login('a@b.c', 'pw'))
  await act(async () => {
    release()
    await out
  })
  off()
  expect(logoutBodies).toEqual([JSON.stringify({ refreshToken: 'r-A' })]) // 서버에는 옛 세션 폐기만 간다
  expect(screen.getByText('authenticated')).toBeInTheDocument()
  expect(tokenStore.getRefresh()).toBe('r-B')
  expect(tokenStore.getAccess()).toBe('a-B')
  expect(cleared).not.toHaveBeenCalled()
})

test('logout 요청 중 다른 로그인이 실패해 epoch 만 바뀌어도 logout 은 원래 세션을 지운다', async () => {
  localStorage.setItem('endlesstrip.refreshToken', 'r-A')
  let release!: () => void
  const gate = new Promise<void>((r) => { release = r })
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/v1/auth/refresh') return json(200, { accessToken: 'a-A', refreshToken: 'r-A1' })
    if (url === '/api/v1/auth/logout') {
      await gate
      return new Response(null, { status: 204 })
    }
    if (url === '/api/v1/auth/login') return json(401, { code: 'ERR_LOGIN_FAILED' })
    return json(200, { ...me('USER'), nickname: 'A' })
  }))
  render(<QueryClientProvider client={new QueryClient()}><AuthProvider><Grab /></AuthProvider></QueryClientProvider>)
  await screen.findByText('authenticated')
  const out = box.auth!.logout()
  await expect(box.auth!.login('b', 'bad')).rejects.toMatchObject({ code: 'ERR_LOGIN_FAILED' })
  await act(async () => {
    release()
    await out
  })
  expect(screen.getByText('anonymous')).toBeInTheDocument()
  expect(tokenStore.getRefresh()).toBeNull()
  expect(tokenStore.getAccess()).toBeNull()
})

test('B 로그인의 getMe 가 느린 사이 C 로그인이 끝나면 B 의 getMe 실패가 C 세션을 지우지 않는다', async () => {
  let release!: () => void
  const gate = new Promise<void>((r) => { release = r })
  let logins = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (url === '/api/v1/auth/login') {
      logins += 1
      return json(200, logins === 1 ? { accessToken: 'a-B', refreshToken: 'r-B' } : { accessToken: 'a-C', refreshToken: 'r-C' })
    }
    if ((init.headers as Record<string, string>).Authorization === 'Bearer a-B') {
      await gate
      return json(500, { code: 'ERR_INTERNAL' })
    }
    return json(200, { ...me('USER'), nickname: 'C' })
  }))
  const cleared = vi.fn()
  const off = tokenStore.subscribeClear(cleared)
  render(<QueryClientProvider client={new QueryClient()}><AuthProvider><Grab /></AuthProvider></QueryClientProvider>)
  const b = box.auth!.login('b', 'pw').catch((e: unknown) => e)
  await vi.waitFor(() => expect(tokenStore.getRefresh()).toBe('r-B'))
  await act(() => box.auth!.login('c', 'pw'))
  await act(async () => {
    release()
    await b
  })
  off()
  expect(await b).toMatchObject({ status: 500 })
  expect(screen.getByText('authenticated')).toBeInTheDocument()
  expect(box.auth!.member?.nickname).toBe('C')
  expect(tokenStore.getRefresh()).toBe('r-C')
  expect(cleared).not.toHaveBeenCalled()
})
