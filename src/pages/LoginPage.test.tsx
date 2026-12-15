import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient } from '@tanstack/react-query'
import { MemoryRouter, useLocation } from 'react-router-dom'
import App from '../App'
import AppProviders from '../app/AppProviders'
import { tokenStore } from '../auth/tokenStore'

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const tokens = { accessToken: 'a-new', accessTokenExpiresIn: 1800, refreshToken: 'r-new', refreshTokenExpiresIn: 99 }
const member = (role: 'USER' | 'ADMIN') => ({ memberId: 1, email: 'a@b.c', nickname: '여행자', role })
const problem = (status: number, code: string) => json(status, { code, detail: `server ${code}` })

function Where() {
  const { pathname, search } = useLocation()
  return <output data-testid="where">{`${pathname}${search}`}</output>
}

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

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>
const stubApi = (handler: Handler) => {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) =>
    url === '/api/v1/areas' ? json(200, { items: [] }) : handler(url, init))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}
const callsTo = (m: ReturnType<typeof stubApi>, url: string) => m.mock.calls.filter((c) => c[0] === url)

beforeEach(() => tokenStore.clear())
afterEach(() => vi.unstubAllGlobals())

test('로그인 · 회원가입 탭이 있고 탭 상태는 ?tab=signup 에 둔다 (화살표 키로 전환)', async () => {
  stubApi(() => problem(500, 'X'))
  const user = userEvent.setup()
  renderAt('/login')
  expect(screen.getByRole('tablist')).toBeInTheDocument()
  expect(screen.getByRole('tab', { name: '로그인' })).toHaveAttribute('aria-selected', 'true')
  expect(screen.getByLabelText('이메일')).toHaveFocus()
  expect(screen.getByLabelText('비밀번호')).toHaveAttribute('autocomplete', 'current-password')
  await user.click(screen.getByRole('tab', { name: '회원가입' }))
  expect(screen.getByTestId('where')).toHaveTextContent('/login?tab=signup')
  expect(screen.getByLabelText('비밀번호')).toHaveAttribute('autocomplete', 'new-password')
  expect(screen.getByLabelText('닉네임')).toHaveAttribute('autocomplete', 'nickname')
  screen.getByRole('tab', { name: '회원가입' }).focus()
  await user.keyboard('{ArrowLeft}')
  expect(screen.getByRole('tab', { name: '로그인' })).toHaveAttribute('aria-selected', 'true')
  expect(screen.getByTestId('where')).toHaveTextContent(/^\/login$/)
})

test('401 ERR_LOGIN_FAILED 이면 폼 경고를 띄우고 /login 에 머문다', async () => {
  stubApi((url) => (url === '/api/v1/auth/login' ? problem(401, 'ERR_LOGIN_FAILED') : problem(500, 'X')))
  const user = userEvent.setup()
  renderAt('/login?redirect=%2Fplans')
  await user.type(screen.getByLabelText('이메일'), 'a@b.c')
  await user.type(screen.getByLabelText('비밀번호'), 'wrong-pass')
  await user.click(screen.getByRole('button', { name: '로그인' }))
  expect(await screen.findByText('이메일 또는 비밀번호가 올바르지 않습니다.')).toBeInTheDocument()
  expect(screen.getByTestId('where')).toHaveTextContent('/login?redirect=%2Fplans')
})

test('가입 409 ERR_EMAIL_DUPLICATED 이면 이메일 입력창 아래에 안내한다', async () => {
  const fetchMock = stubApi((url) => (url === '/api/v1/members' ? problem(409, 'ERR_EMAIL_DUPLICATED') : problem(500, 'X')))
  const user = userEvent.setup()
  renderAt('/login?tab=signup')
  await user.type(screen.getByLabelText('이메일'), 'a@b.c')
  await user.type(screen.getByLabelText('비밀번호'), 'password1')
  await user.type(screen.getByLabelText('닉네임'), '여행자')
  await user.click(screen.getByRole('button', { name: '회원가입' }))
  const message = await screen.findByText('이미 가입된 이메일입니다.')
  expect(screen.getByLabelText('이메일')).toHaveAccessibleDescription(message.textContent)
  expect(callsTo(fetchMock, '/api/v1/auth/login')).toHaveLength(0)
})

test('입력 형식이 틀리면 요청 없이 해당 입력창 아래에 안내한다 (비밀번호는 바이트도 센다)', async () => {
  const fetchMock = stubApi(() => problem(500, 'X'))
  const user = userEvent.setup()
  renderAt('/login?tab=signup')
  await user.type(screen.getByLabelText('이메일'), 'not-an-email')
  // 한글 25자 = 25 code point 이지만 75 바이트
  await user.type(screen.getByLabelText('비밀번호'), '가'.repeat(25))
  await user.click(screen.getByRole('button', { name: '회원가입' }))
  expect(screen.getByLabelText('이메일')).toHaveAccessibleDescription('이메일 형식으로 입력해 주세요.')
  expect(screen.getByLabelText('비밀번호')).toHaveAccessibleDescription(/72바이트/)
  expect(screen.getByLabelText('닉네임')).toHaveAccessibleDescription('닉네임은 1~30자로 입력해 주세요.')
  expect(callsTo(fetchMock, '/api/v1/members')).toHaveLength(0)
})

test('서버가 400 ERR_INVALID_INPUT 을 주면 폼 상단에 서버 문구를 띄운다', async () => {
  stubApi((url) => (url === '/api/v1/auth/login' ? problem(400, 'ERR_INVALID_INPUT') : problem(500, 'X')))
  const user = userEvent.setup()
  renderAt('/login')
  await user.type(screen.getByLabelText('이메일'), 'a@b.c')
  await user.type(screen.getByLabelText('비밀번호'), 'password1')
  await user.click(screen.getByRole('button', { name: '로그인' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('server ERR_INVALID_INPUT')
})

test('로딩 중에는 버튼이 비활성화되고 스피너가 나온다', async () => {
  let release!: (r: Response) => void
  stubApi((url) => (url === '/api/v1/auth/login' ? new Promise<Response>((r) => (release = r)) : problem(500, 'X')))
  const user = userEvent.setup()
  renderAt('/login')
  await user.type(screen.getByLabelText('이메일'), 'a@b.c')
  await user.type(screen.getByLabelText('비밀번호'), 'password1')
  await user.click(screen.getByRole('button', { name: '로그인' }))
  const button = screen.getAllByRole('button').find((b) => b.getAttribute('type') === 'submit')!
  expect(button).toBeDisabled()
  expect(screen.getByRole('status', { name: '처리 중' })).toBeInTheDocument()
  release(problem(401, 'ERR_LOGIN_FAILED'))
  expect(await screen.findByText('이메일 또는 비밀번호가 올바르지 않습니다.')).toBeInTheDocument()
  expect(button).toBeEnabled()
})

test('로그인에 성공하면 safeRedirect 를 거친 redirect 로 이동한다', async () => {
  stubApi((url) => (url === '/api/v1/auth/login' ? json(200, tokens) : url === '/api/v1/members/me' ? json(200, member('USER')) : problem(500, 'X')))
  const user = userEvent.setup()
  renderAt('/login?redirect=%2Fplans')
  await user.type(screen.getByLabelText('이메일'), 'A@B.C')
  await user.type(screen.getByLabelText('비밀번호'), 'password1')
  await user.click(screen.getByRole('button', { name: '로그인' }))
  expect(await screen.findByRole('heading', { name: '내 일정' })).toBeInTheDocument()
  expect(screen.getByTestId('where')).toHaveTextContent(/^\/plans$/)
})

test('redirect 가 외부 주소면 / 로 간다', async () => {
  stubApi((url) => (url === '/api/v1/auth/login' ? json(200, tokens) : url === '/api/v1/members/me' ? json(200, member('USER')) : problem(500, 'X')))
  const user = userEvent.setup()
  renderAt('/login?redirect=%2F%2Fevil.example')
  await user.type(screen.getByLabelText('이메일'), 'a@b.c')
  await user.type(screen.getByLabelText('비밀번호'), 'password1')
  await user.click(screen.getByRole('button', { name: '로그인' }))
  expect(await screen.findByRole('heading', { name: 'Endless Trip' })).toBeInTheDocument()
  expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/)
})

test('가입에 성공하면 같은 자격(소문자 이메일)으로 자동 로그인한다', async () => {
  const fetchMock = stubApi((url) =>
    url === '/api/v1/members' ? json(201, { memberId: 1, email: 'a@b.c', nickname: '여행자' })
    : url === '/api/v1/auth/login' ? json(200, tokens)
    : url === '/api/v1/members/me' ? json(200, member('USER'))
    : problem(500, 'X'))
  const user = userEvent.setup()
  renderAt('/login?tab=signup')
  await user.type(screen.getByLabelText('이메일'), 'A@B.C')
  await user.type(screen.getByLabelText('비밀번호'), 'password1')
  await user.type(screen.getByLabelText('닉네임'), '여행자')
  await user.click(screen.getByRole('button', { name: '회원가입' }))
  expect(await screen.findByText('여행자', { selector: '.travel-user' })).toBeInTheDocument()
  expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/)
  expect(JSON.parse(String(callsTo(fetchMock, '/api/v1/members')[0][1]?.body))).toEqual({ email: 'a@b.c', password: 'password1', nickname: '여행자' })
  expect(JSON.parse(String(callsTo(fetchMock, '/api/v1/auth/login')[0][1]?.body))).toEqual({ email: 'a@b.c', password: 'password1' })
})

test('이미 로그인한 사용자가 /login 에 오면 redirect 대상으로 보낸다', async () => {
  localStorage.setItem('endlesstrip.refreshToken', 'r-old')
  stubApi((url) => (url === '/api/v1/auth/refresh' ? json(200, tokens) : url === '/api/v1/members/me' ? json(200, member('USER')) : problem(500, 'X')))
  renderAt('/login?redirect=%2Fplans')
  expect(await screen.findByRole('heading', { name: '내 일정' })).toBeInTheDocument()
})

test('ADMIN 이 로그인하면 헤더에 Agent 콘솔 링크가 보인다', async () => {
  stubApi((url) => (url === '/api/v1/auth/login' ? json(200, tokens) : url === '/api/v1/members/me' ? json(200, member('ADMIN')) : problem(500, 'X')))
  const user = userEvent.setup()
  renderAt('/login')
  await user.type(screen.getByLabelText('이메일'), 'a@b.c')
  await user.type(screen.getByLabelText('비밀번호'), 'password1')
  await user.click(screen.getByRole('button', { name: '로그인' }))
  expect(await screen.findByRole('link', { name: 'Agent 콘솔' })).toHaveAttribute('href', '/ops')
})

test('가입은 됐는데 자동 로그인이 실패하면 로그인 탭으로 전환하고 안내와 이메일을 채운다', async () => {
  stubApi((url) => (url === '/api/v1/members' ? json(201, { memberId: 1, email: 'a@b.c', nickname: '여행자' }) : problem(500, 'ERR_INTERNAL')))
  const user = userEvent.setup()
  renderAt('/login?tab=signup&redirect=%2Fplans')
  await user.type(screen.getByLabelText('이메일'), 'A@B.C')
  await user.type(screen.getByLabelText('비밀번호'), 'password1')
  await user.type(screen.getByLabelText('닉네임'), '여행자')
  await user.click(screen.getByRole('button', { name: '회원가입' }))
  expect(await screen.findByText('가입이 완료됐어요. 로그인해 주세요.')).toBeInTheDocument()
  expect(screen.getByRole('tab', { name: '로그인' })).toHaveAttribute('aria-selected', 'true')
  expect(screen.getByTestId('where')).toHaveTextContent(/^\/login\?redirect=%2Fplans$/)
  expect(screen.getByLabelText('이메일')).toHaveValue('a@b.c')
})
