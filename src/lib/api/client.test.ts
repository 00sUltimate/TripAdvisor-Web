import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { tokenStore } from '../../auth/tokenStore'
import { ApiError, apiFetch, describeApiError, refreshSession } from './client'
import { login, logout } from './endpoints'

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const tokens = (n: string) => ({ accessToken: `a-${n}`, accessTokenExpiresIn: 1800, refreshToken: `r-${n}`, refreshTokenExpiresIn: 99 })
const unauthorized = () => json(401, { title: 'Unauthorized', status: 401, code: 'ERR_UNAUTHORIZED' })

beforeEach(() => {
  tokenStore.clear()
  tokenStore.set({ accessToken: 'a-old', refreshToken: 'r-old' })
})
afterEach(() => vi.unstubAllGlobals())

async function caught(p: Promise<unknown>) {
  try {
    await p
  } catch (e) {
    return e as ApiError
  }
  throw new Error('expected rejection')
}

test('ProblemDetail 본문을 ApiError 로 파싱한다', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => json(400, { type: 'about:blank', title: 'Bad Request', status: 400, detail: '잘못됨', code: 'ERR_INVALID_PLAN' })))
  const e = await caught(apiFetch('/x'))
  expect(e).toMatchObject({ status: 400, code: 'ERR_INVALID_PLAN', detail: '잘못됨', title: 'Bad Request' })
})

test('JSON 이 아닌 본문은 ERR_UNKNOWN, 원인은 cause 로 보존한다', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>', { status: 502 })))
  const e = await caught(apiFetch('/x'))
  expect(e).toMatchObject({ status: 502, code: 'ERR_UNKNOWN' })
  expect(e.cause).toBeDefined()
})

test('네트워크 실패는 status 0 ERR_NETWORK, cause 보존', async () => {
  const boom = new TypeError('failed')
  vi.stubGlobal('fetch', vi.fn(async () => { throw boom }))
  const e = await caught(apiFetch('/x'))
  expect(e).toMatchObject({ status: 0, code: 'ERR_NETWORK' })
  expect(e.cause).toBe(boom)
})

test('204 는 undefined', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 204 })))
  expect(await apiFetch('/x', { method: 'POST', body: {} })).toBeUndefined()
})

test('401 ERR_UNAUTHORIZED → refresh 1회 → 원 요청 재시도 성공', async () => {
  const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
    if (url === '/api/v1/auth/refresh') return json(200, tokens('new'))
    const auth = (init.headers as Record<string, string>).Authorization
    return auth === 'Bearer a-new' ? json(200, { ok: true }) : unauthorized()
  })
  vi.stubGlobal('fetch', fetchMock)
  expect(await apiFetch('/x', { auth: true })).toEqual({ ok: true })
  expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(['/x', '/api/v1/auth/refresh', '/x'])
  expect(tokenStore.getRefresh()).toBe('r-new')
})

test('동시 401 이어도 refresh 는 1번만 나간다', async () => {
  const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
    if (url === '/api/v1/auth/refresh') {
      await new Promise((r) => setTimeout(r, 10))
      return json(200, tokens('new'))
    }
    const auth = (init.headers as Record<string, string>).Authorization
    return auth === 'Bearer a-new' ? json(200, { ok: true }) : unauthorized()
  })
  vi.stubGlobal('fetch', fetchMock)
  await Promise.all([apiFetch('/x', { auth: true }), apiFetch('/y', { auth: true })])
  expect(fetchMock.mock.calls.filter((c) => c[0] === '/api/v1/auth/refresh')).toHaveLength(1)
})

test('refresh 실패 → 세션 삭제 + ApiError', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) =>
    url === '/api/v1/auth/refresh' ? json(401, { code: 'ERR_INVALID_TOKEN' }) : unauthorized()))
  const e = await caught(apiFetch('/x', { auth: true }))
  expect(e).toMatchObject({ code: 'ERR_INVALID_TOKEN' })
  expect(tokenStore.getRefresh()).toBeNull()
  expect(tokenStore.getAccess()).toBeNull()
})

test('refresh 가 네트워크 오류로 실패하면 토큰을 남기고 ERR_NETWORK 를 전파한다', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/v1/auth/refresh') throw new TypeError('failed')
    return unauthorized()
  }))
  const e = await caught(apiFetch('/x', { auth: true }))
  expect(e.code).toBe('ERR_NETWORK')
  expect(tokenStore.getRefresh()).toBe('r-old')
})

test('refresh 가 500 이어도 토큰을 남긴다', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) =>
    url === '/api/v1/auth/refresh' ? json(500, { code: 'ERR_INTERNAL' }) : unauthorized()))
  const e = await caught(apiFetch('/x', { auth: true }))
  expect(e.status).toBe(500)
  expect(tokenStore.getRefresh()).toBe('r-old')
})

test('ERR_LOGIN_FAILED 는 refresh 하지 않는다', async () => {
  const fetchMock = vi.fn(async () => json(401, { code: 'ERR_LOGIN_FAILED' }))
  vi.stubGlobal('fetch', fetchMock)
  const e = await caught(apiFetch('/api/v1/auth/login', { method: 'POST', body: {}, auth: true }))
  expect(e.code).toBe('ERR_LOGIN_FAILED')
  expect(fetchMock).toHaveBeenCalledTimes(1)
})

test('refresh 가 400 · 403 으로 거부돼도 세션을 지운다', async () => {
  for (const status of [400, 403]) {
    tokenStore.set({ accessToken: 'a-old', refreshToken: 'r-old' })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url === '/api/v1/auth/refresh' ? json(status, { code: 'ERR_X' }) : unauthorized())))
    await caught(apiFetch('/x', { auth: true }))
    expect(tokenStore.getRefresh()).toBeNull()
  }
})

test('refresh 토큰이 없으면 refresh 를 부르지 않고 세션 삭제를 알린다', async () => {
  localStorage.removeItem('endlesstrip.refreshToken') // access 만 남은 세션
  const cleared = vi.fn()
  const off = tokenStore.subscribeClear(cleared)
  const fetchMock = vi.fn(async () => unauthorized())
  vi.stubGlobal('fetch', fetchMock)
  const e = await caught(apiFetch('/x', { auth: true }))
  off()
  expect(e.code).toBe('ERR_UNAUTHORIZED')
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(cleared).toHaveBeenCalledTimes(1)
})

test('refresh 뒤 재시도도 401 이면 세션을 지우고 에러를 던진다', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => (url === '/api/v1/auth/refresh' ? json(200, tokens('new')) : unauthorized())))
  const e = await caught(apiFetch('/x', { auth: true }))
  expect(e.code).toBe('ERR_UNAUTHORIZED')
  expect(tokenStore.getRefresh()).toBeNull()
})

test('logout: access 없이 401 → refresh 로 회전된 토큰이 재시도 body 에 실린다', async () => {
  tokenStore.clear()
  localStorage.setItem('endlesstrip.refreshToken', 'r-old')
  const bodies: unknown[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (url === '/api/v1/auth/refresh') return json(200, tokens('new'))
    bodies.push(JSON.parse(init.body as string))
    return (init.headers as Record<string, string>).Authorization ? new Response(null, { status: 204 }) : unauthorized()
  }))
  await logout()
  expect(bodies).toEqual([{ refreshToken: 'r-old' }, { refreshToken: 'r-new' }])
})

test('그사이 다른 refresh 로 access 가 바뀌었으면 refresh 없이 재시도한다', async () => {
  let first = true
  const fetchMock = vi.fn(async (url: string) => {
    if (url === '/x' && first) {
      first = false
      tokenStore.set({ accessToken: 'a-new', refreshToken: 'r-new' }) // 다른 요청의 refresh 가 끝난 상황
      return unauthorized()
    }
    return json(200, { ok: true })
  })
  vi.stubGlobal('fetch', fetchMock)
  expect(await apiFetch('/x', { auth: true })).toEqual({ ok: true })
  expect(fetchMock.mock.calls.filter((c) => c[0] === '/api/v1/auth/refresh')).toHaveLength(0)
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

test('2xx 인데 JSON 이 아니면 ERR_UNKNOWN, cause 보존', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('oops', { status: 200 })))
  const e = await caught(apiFetch('/x'))
  expect(e).toMatchObject({ status: 200, code: 'ERR_UNKNOWN' })
  expect(e.cause).toBeDefined()
})

test('signal 을 fetch 로 전달한다', async () => {
  const fetchMock = vi.fn(async () => json(200, {}))
  vi.stubGlobal('fetch', fetchMock)
  const { signal } = new AbortController()
  await apiFetch('/x', { signal })
  expect((fetchMock.mock.calls[0] as unknown[])[1]).toMatchObject({ signal })
})

test('describeApiError', () => {
  expect(describeApiError(new ApiError({ status: 503, code: 'ERR_SERVICE_READ_ONLY' }))).toBe('지금은 저장할 수 없어요. 잠시 후 다시 시도해 주세요.')
  expect(describeApiError(new ApiError({ status: 0, code: 'ERR_NETWORK' }))).toBe('서버에 연결할 수 없어요.')
  expect(describeApiError(new ApiError({ status: 500, code: 'ERR_INTERNAL' }))).toBe('일시적인 오류가 발생했어요. 잠시 후 다시 시도해 주세요.')
  expect(describeApiError(new ApiError({ status: 400, code: 'ERR_INVALID_PLAN', detail: '기간 오류' }))).toBe('기간 오류')
})

test('N1: 세션이 없는 비회원의 401 은 세션 삭제를 알리지 않는다', async () => {
  tokenStore.clear()
  const cleared = vi.fn()
  const off = tokenStore.subscribeClear(cleared)
  vi.stubGlobal('fetch', vi.fn(async () => unauthorized()))
  const e = await caught(apiFetch('/x', { auth: true }))
  off()
  expect(e.code).toBe('ERR_UNAUTHORIZED')
  expect(cleared).not.toHaveBeenCalled()
})

test('N6: clear 뒤 재로그인한 세션의 401 은 옛 refresh 에 합류하지 않는다', async () => {
  let release!: () => void
  const gate = new Promise<void>((r) => { release = r })
  let first = true
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (url === '/api/v1/auth/refresh') {
      if (first) {
        first = false
        await gate
      }
      return json(200, tokens('r2'))
    }
    return (init.headers as Record<string, string>).Authorization === 'Bearer a-r2' ? json(200, { ok: true }) : unauthorized()
  }))
  const stale = caught(refreshSession())
  tokenStore.clear()
  tokenStore.set({ accessToken: 'a-L', refreshToken: 'r-L' }) // 재로그인
  const fresh = apiFetch('/x', { auth: true })
  release()
  expect(await fresh).toEqual({ ok: true })
  expect((await stale).code).toBe('ERR_INVALID_TOKEN')
})

test('N6: 옛 refresh 가 끝나도 진행 중인 새 refresh 를 지우지 않는다 (같은 토큰 재사용 방지)', async () => {
  const gates: Array<() => void> = []
  const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
    if (url === '/api/v1/auth/refresh') {
      await new Promise<void>((r) => gates.push(r))
      return json(200, tokens(`r${gates.length}`))
    }
    return (init.headers as Record<string, string>).Authorization === 'Bearer a-r2' ? json(200, { ok: true }) : unauthorized()
  })
  vi.stubGlobal('fetch', fetchMock)
  const stale = caught(refreshSession())
  tokenStore.clear()
  tokenStore.set({ accessToken: 'a-L', refreshToken: 'r-L' })
  const x = apiFetch('/x', { auth: true })
  await vi.waitFor(() => expect(gates).toHaveLength(2))
  gates[0]() // 옛 refresh 가 먼저 끝난다
  await stale
  const y = apiFetch('/y', { auth: true }) // 새 refresh 진행 중에 합류해야 한다
  await new Promise((r) => setTimeout(r, 10))
  gates[1]()
  expect(await Promise.all([x, y])).toEqual([{ ok: true }, { ok: true }])
  const refreshBodies = fetchMock.mock.calls.filter((c) => c[0] === '/api/v1/auth/refresh').map((c) => c[1].body)
  expect(refreshBodies).toEqual([JSON.stringify({ refreshToken: 'r-old' }), JSON.stringify({ refreshToken: 'r-L' })])
})

test('N5: abort 는 ApiError 로 감싸지 않고 원래 에러를 던진다', async () => {
  const ac = new AbortController()
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    init.signal?.throwIfAborted()
    return json(200, {})
  }))
  ac.abort()
  const e: unknown = await apiFetch('/x', { signal: ac.signal }).catch((err: unknown) => err)
  expect(e).not.toBeInstanceOf(ApiError)
  expect(e).toMatchObject({ name: 'AbortError' })
})

test('refresh 응답 형태가 틀리면 ERR_UNKNOWN 으로 실패하고 토큰을 건드리지 않는다', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) =>
    url === '/api/v1/auth/refresh' ? json(200, { accessToken: 1 }) : unauthorized()))
  const e = await caught(apiFetch('/x', { auth: true }))
  expect(e).toMatchObject({ status: 200, code: 'ERR_UNKNOWN' })
  expect(tokenStore.getRefresh()).toBe('r-old')
  expect(tokenStore.getAccess()).toBe('a-old')
})

test('login 응답 형태가 틀리면 ERR_UNKNOWN 으로 실패한다', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => json(200, { accessToken: 'a', refreshToken: null })))
  const e = await caught(login('a@b.c', 'pw'))
  expect(e).toMatchObject({ status: 200, code: 'ERR_UNKNOWN' })
})

// 계정 A 로 보낸 logout 이 응답을 기다리는 사이 B 로그인이 시작 (invalidate) 또는 완료 (set) 된 뒤 401 을 받는 상황.
for (const [label, switchToB] of [
  ['로그인 완료 (토큰 교체)', () => { tokenStore.invalidate(); tokenStore.set({ accessToken: 'a-B', refreshToken: 'r-B' }) }],
  ['로그인 시작 (invalidate 만)', () => tokenStore.invalidate()],
] as const) {
  test(`세션이 바뀐 뒤 받은 401 은 refresh · 재시도 · clear 를 하지 않는다 — ${label}`, async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => { release = r })
    const sent: string[] = []
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      if (url === '/api/v1/auth/refresh') return json(200, tokens('x'))
      sent.push(`${(init.headers as Record<string, string>).Authorization ?? '-'} ${String(init.body)}`)
      if (sent.length === 1) {
        await gate
        return unauthorized()
      }
      return new Response(null, { status: 204 })
    })
    vi.stubGlobal('fetch', fetchMock)
    const cleared = vi.fn()
    const off = tokenStore.subscribeClear(cleared)
    const before = { access: tokenStore.getAccess(), refresh: tokenStore.getRefresh() }
    const p = caught(logout())
    await vi.waitFor(() => expect(sent).toHaveLength(1))
    switchToB()
    const after = { access: tokenStore.getAccess(), refresh: tokenStore.getRefresh() }
    release()
    const e = await p
    off()
    expect(e.code).toBe('ERR_UNAUTHORIZED')
    expect(sent).toEqual([`Bearer ${before.access} ${JSON.stringify({ refreshToken: before.refresh })}`])
    expect(fetchMock.mock.calls.filter((c) => c[0] === '/api/v1/auth/refresh')).toHaveLength(0)
    expect(cleared).not.toHaveBeenCalled()
    expect({ access: tokenStore.getAccess(), refresh: tokenStore.getRefresh() }).toEqual(after)
  })
}

test('refresh 뒤 재시도가 느린 사이 다른 계정으로 로그인하면 재시도의 401 로 새 세션을 지우지 않는다', async () => {
  let release!: () => void
  const gate = new Promise<void>((r) => { release = r })
  let attempts = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/v1/auth/refresh') return json(200, tokens('new'))
    attempts += 1
    if (attempts === 2) await gate
    return unauthorized()
  }))
  const cleared = vi.fn()
  const off = tokenStore.subscribeClear(cleared)
  const p = caught(apiFetch('/x', { auth: true }))
  await vi.waitFor(() => expect(attempts).toBe(2))
  tokenStore.invalidate()
  tokenStore.set({ accessToken: 'a-B', refreshToken: 'r-B' })
  release()
  expect((await p).code).toBe('ERR_UNAUTHORIZED')
  off()
  expect(cleared).not.toHaveBeenCalled()
  expect(tokenStore.getRefresh()).toBe('r-B')
})
