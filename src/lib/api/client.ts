import { tokenStore } from '../../auth/tokenStore'

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly detail: string | undefined
  readonly title: string | undefined

  constructor(
    init: { status: number; code: string; detail?: string; title?: string },
    options?: { cause?: unknown },
  ) {
    super(init.detail ?? init.title ?? init.code, options)
    this.name = 'ApiError'
    this.status = init.status
    this.code = init.code
    this.detail = init.detail
    this.title = init.title
  }
}

export interface TokenPair {
  accessToken: string
  refreshToken: string
}

// 형태가 틀린 응답을 그대로 저장하면 localStorage 에 "undefined" 가 들어간다 — 저장 전에 거부한다.
export function toTokenPair(v: unknown): TokenPair {
  const t = (v ?? {}) as Record<string, unknown>
  if (typeof t.accessToken !== 'string' || typeof t.refreshToken !== 'string') {
    throw new ApiError({ status: 200, code: 'ERR_UNKNOWN', detail: 'malformed token response' })
  }
  return { accessToken: t.accessToken, refreshToken: t.refreshToken }
}

interface Options {
  method?: string
  // 함수면 시도마다 평가한다 (refresh 로 토큰이 바뀐 뒤 재시도에서 최신 값을 싣기 위해).
  body?: unknown
  signal?: AbortSignal
  auth?: boolean
}

const str = (v: unknown) => (typeof v === 'string' ? v : undefined)

async function toApiError(res: Response): Promise<ApiError> {
  let problem: Record<string, unknown> = {}
  let cause: unknown
  try {
    const json: unknown = await res.json()
    if (json && typeof json === 'object') problem = json as Record<string, unknown>
  } catch (e) {
    cause = e // JSON 이 아닌 본문 (프록시 502 등) — code 는 ERR_UNKNOWN 으로 둔다.
  }
  return new ApiError(
    { status: res.status, code: str(problem.code) ?? 'ERR_UNKNOWN', detail: str(problem.detail), title: str(problem.title) },
    { cause },
  )
}

async function request<T>(path: string, { method = 'GET', body: bodyOrFn, auth = false, signal }: Options): Promise<T> {
  const headers: Record<string, string> = {}
  const body = typeof bodyOrFn === 'function' ? (bodyOrFn as () => unknown)() : bodyOrFn
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const token = tokenStore.getAccess()
  if (auth && token) headers.Authorization = `Bearer ${token}`
  let res: Response
  try {
    res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal })
  } catch (e) {
    // 호출자가 취소한 요청은 네트워크 오류가 아니다 — React Query 등이 취소로 알아보도록 그대로 던진다.
    if (signal?.aborted || (e instanceof Error && e.name === 'AbortError')) throw e
    throw new ApiError({ status: 0, code: 'ERR_NETWORK' }, { cause: e })
  }
  if (res.status === 204) return undefined as T
  if (!res.ok) throw await toApiError(res)
  try {
    return (await res.json()) as T
  } catch (e) {
    throw new ApiError({ status: res.status, code: 'ERR_UNKNOWN' }, { cause: e })
  }
}

// WAS 가 refresh 토큰을 회전시키므로 동시 401 이어도 refresh 는 한 번만 보낸다.
// 알려진 대가: refresh 응답이 유실되면 (네트워크 · 파싱) 서버는 회전했는데 클라이언트는 옛 토큰을 들고 있다.
// 다음 refresh 때 재사용으로 감지되어 그 회원의 전 기기 세션이 폐기된다 (토큰 유지 정책의 대가).
let refreshing: { promise: Promise<void>; epoch: number } | null = null

export function refreshSession(): Promise<void> {
  const epoch = tokenStore.getEpoch()
  // 세션이 바뀌었으면 (clear · 로그인) 옛 refresh 에 합류하지 않는다 — 옛 promise 는 epoch 불일치로 실패한다.
  if (refreshing?.epoch === epoch) return refreshing.promise
  const p: Promise<void> = (async () => {
    const refreshToken = tokenStore.getRefresh()
    if (!refreshToken) throw new ApiError({ status: 401, code: 'ERR_INVALID_TOKEN' })
    let tokens: TokenPair
    try {
      tokens = toTokenPair(await request<unknown>('/api/v1/auth/refresh', { method: 'POST', body: { refreshToken } }))
    } catch (e) {
      // 인증 거부일 때만 세션을 지운다. 네트워크 오류 · 5xx 는 토큰을 남겨 다음 시도에서 복원할 수 있게 한다.
      // 그사이 세션이 바뀌었으면 (로그인 · clear) 거부된 것은 옛 토큰이다 — 새 세션을 지우지 않는다.
      const rejected = e instanceof ApiError && [400, 401, 403].includes(e.status)
      if (rejected && tokenStore.getEpoch() === epoch) tokenStore.clear()
      throw e
    }
    // 응답을 기다리는 사이 세션이 지워졌다 (로그아웃 등) — 되살리지 않는다.
    if (tokenStore.getEpoch() !== epoch) throw new ApiError({ status: 401, code: 'ERR_INVALID_TOKEN' })
    tokenStore.set(tokens)
  })().finally(() => {
    if (refreshing?.promise === p) refreshing = null // 세션이 바뀐 뒤 시작된 새 refresh 는 지우지 않는다.
  })
  refreshing = { promise: p, epoch }
  return p
}

const isExpired = (e: unknown) => e instanceof ApiError && e.status === 401 && e.code === 'ERR_UNAUTHORIZED'
// 비회원의 401 로 clear 하면 구독자가 공개 데이터 캐시까지 지운다 — 지울 세션이 있을 때만 알린다.
const clearIfSession = () => {
  if (tokenStore.getAccess() || tokenStore.getRefresh()) tokenStore.clear()
}

export async function apiFetch<T>(path: string, options: Options = {}): Promise<T> {
  const sentAccess = tokenStore.getAccess()
  const epoch = tokenStore.getEpoch()
  // 요청을 보낸 뒤 세션이 바뀌었으면 (로그인 · clear) 이 401 은 옛 세션의 것이다. refresh · 새 세션 토큰으로 재시도 ·
  // clear 를 하지 않고 오류를 그대로 던진다 — 예: 옛 logout 이 새 refresh 토큰을 실어 새 세션을 폐기하는 것을 막는다.
  const sameSession = () => tokenStore.getEpoch() === epoch
  try {
    return await request<T>(path, options)
  } catch (e) {
    if (!options.auth || !isExpired(e) || !sameSession()) throw e
    if (!tokenStore.getRefresh()) {
      clearIfSession() // 갱신할 수단이 없다 — 세션이 끝났음을 구독자에게 알린다.
      throw e
    }
    // 그사이 같은 세션의 다른 refresh 로 access 가 바뀌었으면 refresh 없이 바로 재시도한다.
    // refreshSession 은 진행 중에 세션이 바뀌면 스스로 거절하므로 재시도 전에 다시 볼 필요가 없다.
    if (tokenStore.getAccess() === sentAccess) await refreshSession()
    try {
      return await request<T>(path, options)
    } catch (e2) {
      if (isExpired(e2) && sameSession()) clearIfSession()
      throw e2
    }
  }
}

export function describeApiError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 503 && e.code === 'ERR_SERVICE_READ_ONLY') return '지금은 저장할 수 없어요. 잠시 후 다시 시도해 주세요.'
    if (e.code === 'ERR_NETWORK') return '서버에 연결할 수 없어요.'
    if (e.status >= 500) return '일시적인 오류가 발생했어요. 잠시 후 다시 시도해 주세요.'
    if (e.detail) return e.detail
  }
  return '문제가 발생했어요. 잠시 후 다시 시도해 주세요.'
}
