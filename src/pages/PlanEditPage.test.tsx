import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient } from '@tanstack/react-query'
import { MemoryRouter, useLocation } from 'react-router-dom'
import App from '../App'
import AppProviders from '../app/AppProviders'
import { tokenStore } from '../auth/tokenStore'
import type { PlanDetail, PlanInput, PlanItem } from '../lib/api/endpoints'
import { loadKakaoMap, type KakaoMaps } from '../lib/kakaoMap'
import { DATES_REQUIRED, DAY_FULL, DAY_OUT_OF_RANGE, END_BEFORE_START, PERIOD_TOO_LONG, TITLE_HINT, validatePlan } from '../features/plans/planModel'
import { DRAFT_CONFLICT, DRAFT_KEPT, DRAFT_RESTORED, SERVER_INVALID_PLAN } from './PlanEditPage'

vi.mock('../lib/kakaoMap', () => ({ loadKakaoMap: vi.fn() }))

const READ_ONLY_MESSAGE = '지금은 저장할 수 없어요. 잠시 후 다시 시도해 주세요.'
const SESSION_CHANGED = '세션이 바뀌어 저장하지 못했어요. 다시 시도해 주세요.'
const DRAFT_KEY = 'endlesstrip.planDraft.5'
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const problem = (status: number, code: string) => json(status, { code, detail: `server ${code}` })
const tokens = { accessToken: 'a-1', accessTokenExpiresIn: 1800, refreshToken: 'r-1', refreshTokenExpiresIn: 99 }

const item = (itemId: number, title: string, over: Partial<PlanItem> = {}): PlanItem => ({
  itemId,
  seq: 1,
  placeId: itemId * 10,
  title,
  lat: 35 + itemId / 100,
  lng: 129,
  memo: null,
  ...over,
})
const planDetail = (over: Partial<PlanDetail> = {}): PlanDetail => ({
  planId: 5,
  title: '부산 2박 3일',
  startDate: '2027-01-01',
  endDate: '2027-01-03',
  days: [
    { dayNo: 1, items: [item(1, '해운대해수욕장', { memo: '오전' }), item(2, '동백섬'), item(3, '광안리해수욕장', { lat: null, lng: null })] },
    { dayNo: 3, items: [item(4, '송정해수욕장')] },
  ],
  createdAt: '2026-12-01T00:00:00+09:00',
  ...over,
})
const place = (placeId: number, title: string) => ({
  placeId,
  contentTypeId: 12,
  title,
  addr: '부산',
  lat: 35.1,
  lng: 129.1,
  thumbnailUrl: null,
  avgRating: null,
  reviewCount: 0,
})

// 지도 SDK 의 최소 가짜 — 경로 선마다 path 길이를 남긴다.
function fakeKakao() {
  // live: 지도에 붙어 있는 overlay · polyline 수 (setMap(null) 로 떼면 준다).
  const calls = { maps: 0, overlays: 0, polylines: [] as number[], live: 0, removedPolylines: 0 }
  class LatLng {
    constructor(
      readonly lat: number,
      readonly lng: number,
    ) {}
  }
  class LatLngBounds {
    points: LatLng[] = []
    extend(point: LatLng) { this.points.push(point) }
  }
  const fitted: LatLng[][] = []
  class FakeMap {
    constructor(readonly container: HTMLElement) {
      calls.maps++
    }
    setCenter(point: LatLng) { fitted.push([point]) }
    setBounds(bounds: LatLngBounds) { fitted.push(bounds.points) }
    relayout() {}
  }
  class CustomOverlay {
    constructor(readonly options: { map: FakeMap; content: HTMLElement }) {
      calls.overlays++
      calls.live++
      options.map.container.append(options.content)
    }
    setZIndex(index: number) { this.options.content.style.zIndex = String(index) }
    setMap(map: unknown) {
      if (map !== null) return
      this.options.content.remove()
      calls.live--
    }
  }
  class Polyline {
    constructor(options: { path: unknown[] }) {
      calls.polylines.push(options.path.length)
      calls.live++
    }
    setMap(map: unknown) {
      if (map !== null) return
      calls.live--
      calls.removedPolylines++
    }
  }
  return { maps: { LatLng, LatLngBounds, Map: FakeMap, CustomOverlay, Polyline } as unknown as KakaoMaps, calls, fitted }
}

function Where() {
  const { pathname, search } = useLocation()
  return <output data-testid="where">{`${pathname}${search}`}</output>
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

type Handler = (url: URL, init?: RequestInit) => Response | Promise<Response>
function stubApi(routes: Record<string, Handler>) {
  const all: Record<string, Handler> = {
    'POST /api/v1/auth/refresh': () => json(200, tokens),
    'GET /api/v1/members/me': () => json(200, { memberId: me.id, email: 'me@test', nickname: '나', role: 'USER' }),
    'GET /api/v1/plans/5': () => json(200, planDetail()),
    'GET /api/v1/plans': () => json(200, { items: [] }),
    'GET /api/v1/areas': () => json(200, { items: [{ areaCode: 26, name: '부산', sigungus: [] }] }),
    'GET /api/v1/places': () => json(200, { items: [place(900, '감천문화마을')], page: 0, size: 20, totalCount: 1 }),
    ...routes,
  }
  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input, 'http://localhost')
    const handler = all[`${init?.method ?? 'GET'} ${url.pathname}`]
    return handler ? handler(url, init) : problem(404, 'ERR_NOT_FOUND')
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}
const callsTo = (m: ReturnType<typeof stubApi>, key: string) =>
  m.mock.calls.filter(([u, init]) => `${init?.method ?? 'GET'} ${new URL(u, 'http://localhost').pathname}` === key)
const bodyOf = (m: ReturnType<typeof stubApi>, key: string) => JSON.parse(String(callsTo(m, key).at(-1)![1]!.body)) as PlanInput
// 로그인한 회원 — 테스트 중에 바꿔 다른 회원의 로그인을 흉내 낸다.
const me = { id: 7 }
const storedDraft = (key = DRAFT_KEY) =>
  JSON.parse(sessionStorage.getItem(key) ?? 'null') as { title: string; memberId: number; days: { placeId: number }[][] } | null

const signIn = () => localStorage.setItem('endlesstrip.refreshToken', 'r-0')
const itemTitles = () =>
  Array.from(screen.queryByRole('list', { name: /장소 목록$/ })?.querySelectorAll(':scope > li strong') ?? [], (el) => el.textContent)
const titleInput = () => screen.getByRole('textbox', { name: '일정 제목' })
const save = () => screen.getByRole('button', { name: '저장' })

let kakao: ReturnType<typeof fakeKakao>
beforeEach(() => {
  tokenStore.clear()
  sessionStorage.clear()
  me.id = 7
  kakao = fakeKakao()
  vi.mocked(loadKakaoMap).mockResolvedValue(kakao.maps)
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  })
})
// 지도 SDK 는 비동기로 붙는다 — 화면을 먼저 내려야 unstub 뒤에 지도 effect 가 ResizeObserver 없이 돌지 않는다.
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('비회원이 편집 화면에 오면 현재 경로를 redirect 로 달아 S01 로 보낸다 (RequireAuth)', async () => {
  stubApi({})
  renderAt('/plans/5/edit')
  await waitFor(() => expect(where()).toBe('/login?redirect=%2Fplans%2F5%2Fedit'))
})

test('새 일정은 빈 Day 1 로 시작하고, 검색해 추가한 뒤 저장하면 POST 하고 S05 상세로 가며 성공 토스트를 띄운다', async () => {
  signIn()
  const fetchMock = stubApi({ 'POST /api/v1/plans': () => json(201, planDetail({ planId: 77, title: '새 여행', days: [] })) })
  const user = userEvent.setup()
  renderAt('/plans/new')
  expect(await screen.findByRole('heading', { name: '새 일정', level: 1 })).toBeInTheDocument()
  expect(screen.getAllByRole('button', { pressed: true })).toHaveLength(1)
  expect(screen.getByText('아직 담은 장소가 없어요.')).toBeInTheDocument()
  expect(screen.getByText('아래에서 장소를 검색해 추가해 주세요.')).toBeInTheDocument()
  await user.type(titleInput(), '  새 여행 ')
  await user.clear(screen.getByLabelText('시작일'))
  await user.type(screen.getByLabelText('시작일'), '2027-02-01')
  await user.clear(screen.getByLabelText('종료일'))
  await user.type(screen.getByLabelText('종료일'), '2027-02-02')
  await user.selectOptions(await screen.findByRole('combobox', { name: '지역' }), '26')
  await user.type(screen.getByRole('searchbox', { name: '검색어' }), '감천')
  await user.click(screen.getByRole('button', { name: '검색' }))
  const pin = await screen.findByRole('button', { name: 'A 감천문화마을 검색 결과로 이동' })
  expect(kakao.fitted.at(-1)).toEqual([{ lat: 35.1, lng: 129.1 }])
  expect(itemTitles()).toEqual([])
  await user.click(pin)
  expect(screen.getByRole('button', { name: '감천문화마을 Day 1에 추가' })).toHaveFocus()
  await user.click(await screen.findByRole('button', { name: '감천문화마을 Day 1에 추가' }))
  expect(pin).not.toBeInTheDocument()
  expect(kakao.calls.live).toBe(1)
  expect(itemTitles()).toEqual(['감천문화마을'])
  expect(callsTo(fetchMock, 'GET /api/v1/places')[0][0]).toContain('areaCode=26')
  await user.click(save())
  await waitFor(() => expect(where()).toBe('/plans/77'))
  expect(bodyOf(fetchMock, 'POST /api/v1/plans')).toEqual({
    title: '새 여행',
    startDate: '2027-02-01',
    endDate: '2027-02-02',
    days: [{ dayNo: 1, items: [{ placeId: 900 }] }],
  })
  expect(await screen.findByText('일정을 저장했어요.')).toBeInTheDocument()
  expect(sessionStorage.getItem('endlesstrip.planDraft.new')).toBeNull()
})

test('검색 위치까지 지도를 맞추되 경로는 유지하고 일차별로 이미 담은 장소의 핀을 중복 표시하지 않는다', async () => {
  signIn()
  const items = [place(10, '해운대해수욕장'), { ...place(901, '좌표 미등록'), lat: null }, place(900, '감천문화마을')]
  const fetchMock = stubApi({ 'GET /api/v1/places': () => json(200, { items }) })
  const user = userEvent.setup()
  renderAt('/plans/5/edit')
  await user.click(await screen.findByRole('button', { name: '검색' }))
  const pin = await screen.findByRole('button', { name: 'C 감천문화마을 검색 결과로 이동' })
  expect(screen.getAllByRole('button', { name: /검색 결과로 이동/ })).toHaveLength(1)
  expect(screen.getByRole('button', { name: '좌표 미등록 Day 1에 추가' })).toBeEnabled()
  expect(kakao.fitted.at(-1)).toEqual([{ lat: 35.01, lng: 129 }, { lat: 35.02, lng: 129 }, { lat: 35.1, lng: 129.1 }])
  expect(kakao.calls.polylines.at(-1)).toBe(2)
  const fitCount = kakao.fitted.length
  await user.hover(screen.getByText('감천문화마을'))
  expect(pin).toHaveClass('is-active')
  expect(kakao.fitted).toHaveLength(fitCount)
  await user.click(screen.getByRole('button', { name: /^Day 2/ }))
  expect(screen.getAllByRole('button', { name: /검색 결과로 이동/ })).toHaveLength(2)
  expect(kakao.calls.live).toBe(2)
  expect(callsTo(fetchMock, 'GET /api/v1/places')).toHaveLength(1)
  await user.click(screen.getByRole('button', { name: '검색 결과 닫기' }))
  expect(kakao.calls.live).toBe(0)
  expect(screen.getByRole('searchbox')).toHaveFocus()
})

test.each([200, 500])('재검색 결과가 비거나 실패하면 이전 검색 핀만 지운다 (%i)', async (status) => {
  signIn()
  stubApi({
    'GET /api/v1/places': url => url.searchParams.has('keyword')
      ? json(status, { items: [] })
      : json(200, { items: [place(900, '감천문화마을')] }),
  })
  const user = userEvent.setup()
  renderAt('/plans/5/edit')
  await user.click(await screen.findByRole('button', { name: '검색' }))
  const pin = await screen.findByRole('button', { name: /검색 결과로 이동/ })
  await user.type(screen.getByRole('searchbox'), '없는장소{Enter}')
  if (status === 200) await screen.findByText('조건에 맞는 관광지가 없어요.')
  else expect(await screen.findByRole('alert')).toHaveTextContent('일시적인 오류가 발생했어요.')
  expect(pin).not.toBeInTheDocument()
  expect(kakao.calls.live).toBe(3)
  expect(kakao.fitted.at(-1)).toHaveLength(2)
})

test('지도를 불러오지 못해도 검색 목록에서 장소를 담을 수 있다', async () => {
  signIn()
  vi.mocked(loadKakaoMap).mockRejectedValue(new Error('SDK unavailable'))
  stubApi({})
  const user = userEvent.setup()
  renderAt('/plans/new')
  await screen.findByText(/지도를 불러올 수 없어요/)
  await user.click(screen.getByRole('button', { name: '검색' }))
  await user.click(await screen.findByRole('button', { name: '감천문화마을 Day 1에 추가' }))
  expect(itemTitles()).toEqual(['감천문화마을'])
})

test('기존 일정은 저장된 항목으로 시작하고, 좌표 없는 관광지는 경로 선에서 빠진다', async () => {
  signIn()
  stubApi({})
  renderAt('/plans/5/edit')
  expect(await screen.findByDisplayValue('부산 2박 3일')).toBeInTheDocument()
  expect(itemTitles()).toEqual(['해운대해수욕장', '동백섬', '광안리해수욕장'])
  expect(screen.getByText('위치 정보 없음 · 경로에서 빠져요')).toBeInTheDocument()
  // Day 1 의 좌표 있는 두 곳만 선으로 잇는다.
  await waitFor(() => expect(kakao.calls.polylines.at(-1)).toBe(2))
  expect(screen.getAllByRole('button', { name: /^Day \d/ })).toHaveLength(3)
})

test('키보드만으로 순서를 바꾼다: [위로] 를 Enter 로 누르면 순서가 바뀌고 그 항목의 [위로] 에 포커스가 남으며 결과를 알린다', async () => {
  signIn()
  const fetchMock = stubApi({ 'PUT /api/v1/plans/5': () => json(200, planDetail()) })
  const user = userEvent.setup()
  renderAt('/plans/5/edit')
  const up = await screen.findByRole('button', { name: '광안리해수욕장 위로' })
  up.focus()
  await user.keyboard('{Enter}')
  expect(itemTitles()).toEqual(['해운대해수욕장', '광안리해수욕장', '동백섬'])
  expect(screen.getByRole('button', { name: '광안리해수욕장 위로' })).toHaveFocus()
  expect(screen.getByText('광안리해수욕장, Day 1의 2번째로 옮겼어요.')).toBeInTheDocument()
  await user.keyboard('{Enter}')
  expect(itemTitles()).toEqual(['광안리해수욕장', '해운대해수욕장', '동백섬'])
  expect(screen.getByRole('button', { name: '광안리해수욕장 위로' })).toHaveFocus()
  // 맨 위에서 다시 눌러도 그대로 — 포커스도 남는다 (aria-disabled).
  await user.keyboard('{Enter}')
  expect(itemTitles()).toEqual(['광안리해수욕장', '해운대해수욕장', '동백섬'])
  expect(screen.getByRole('button', { name: '광안리해수욕장 위로' })).toHaveAttribute('aria-disabled', 'true')
  expect(screen.getByRole('button', { name: '광안리해수욕장 위로' })).toHaveFocus()
  // [아래로] 도 같다.
  screen.getByRole('button', { name: '해운대해수욕장 아래로' }).focus()
  await user.keyboard('{Enter}')
  expect(itemTitles()).toEqual(['광안리해수욕장', '동백섬', '해운대해수욕장'])
  expect(screen.getByRole('button', { name: '해운대해수욕장 아래로' })).toHaveFocus()
  await user.click(save())
  await waitFor(() => expect(callsTo(fetchMock, 'PUT /api/v1/plans/5')).toHaveLength(1))
  // 메모는 화면에서 고치지 않아도 그대로 보낸다.
  expect(bodyOf(fetchMock, 'PUT /api/v1/plans/5').days).toEqual([
    { dayNo: 1, items: [{ placeId: 30 }, { placeId: 20 }, { placeId: 10, memo: '오전' }] },
    { dayNo: 3, items: [{ placeId: 40 }] },
  ])
})

test('"다른 일차로 이동" select 로 옮기면 그 일차를 보이고 같은 항목의 select 에 포커스가 남는다', async () => {
  signIn()
  stubApi({})
  const user = userEvent.setup()
  renderAt('/plans/5/edit')
  await user.selectOptions(await screen.findByRole('combobox', { name: '동백섬 다른 일차로 이동' }), '1')
  expect(screen.getByRole('button', { name: /^Day 2/ })).toHaveAttribute('aria-pressed', 'true')
  expect(itemTitles()).toEqual(['동백섬'])
  expect(screen.getByRole('combobox', { name: '동백섬 다른 일차로 이동' })).toHaveFocus()
  expect(screen.getByText('동백섬, Day 2의 1번째로 옮겼어요.')).toBeInTheDocument()
})

test('드래그로 순서와 일차를 옮긴다 (마우스 수단)', async () => {
  signIn()
  stubApi({})
  renderAt('/plans/5/edit')
  await screen.findByDisplayValue('부산 2박 3일')
  const rows = () => within(screen.getByRole('list', { name: /장소 목록$/ })).getAllByRole('listitem')
  const dataTransfer = { setData: vi.fn(), effectAllowed: '' }
  fireEvent.dragStart(rows()[2], { dataTransfer })
  fireEvent.dragOver(rows()[0], { dataTransfer })
  fireEvent.drop(rows()[0], { dataTransfer })
  expect(itemTitles()).toEqual(['광안리해수욕장', '해운대해수욕장', '동백섬'])
  fireEvent.dragStart(rows()[0], { dataTransfer })
  fireEvent.drop(screen.getByRole('button', { name: /^Day 3/ }), { dataTransfer })
  expect(screen.getByRole('button', { name: /^Day 3/ })).toHaveAttribute('aria-pressed', 'true')
  expect(itemTitles()).toEqual(['송정해수욕장', '광안리해수욕장'])
})

test('401 (세션 만료): 편집 내용을 sessionStorage 에 보관하고 S01 로 보낸 뒤, 로그인하면 복원해 안내한다', async () => {
  signIn()
  let refreshed = 0
  const fetchMock = stubApi({
    'POST /api/v1/auth/refresh': () => (refreshed++ === 0 ? json(200, tokens) : problem(401, 'ERR_INVALID_TOKEN')),
    'PUT /api/v1/plans/5': () => problem(401, 'ERR_UNAUTHORIZED'),
    'POST /api/v1/auth/login': () => json(200, tokens),
  })
  const user = userEvent.setup()
  renderAt('/plans/5/edit')
  await user.clear(await screen.findByDisplayValue('부산 2박 3일'))
  await user.type(titleInput(), '부산 바뀐 제목')
  await user.click(screen.getByRole('button', { name: '동백섬 빼기' }))
  await user.click(save())
  await waitFor(() => expect(where()).toBe('/login?redirect=%2Fplans%2F5%2Fedit'))
  expect(storedDraft()).toMatchObject({ title: '부산 바뀐 제목', startDate: '2027-01-01', endDate: '2027-01-03', memberId: 7 })
  expect(storedDraft()!.days.map((d) => d.map((it) => it.placeId))).toEqual([[10, 30], [], [40]])

  await user.type(screen.getByLabelText('이메일'), 'me@test')
  await user.type(screen.getByLabelText('비밀번호'), 'password1')
  await user.click(screen.getByRole('button', { name: '로그인' }))
  await waitFor(() => expect(where()).toBe('/plans/5/edit'))
  expect(await screen.findByText(DRAFT_RESTORED)).toBeInTheDocument()
  expect(titleInput()).toHaveValue('부산 바뀐 제목')
  expect(itemTitles()).toEqual(['해운대해수욕장', '광안리해수욕장'])
  // 로그인 뒤 일정을 새 세션으로 다시 받았다.
  expect(callsTo(fetchMock, 'GET /api/v1/plans/5').length).toBeGreaterThanOrEqual(2)

  // [버리기] 는 보관본을 지우고 서버 내용으로 되돌린다.
  await user.click(screen.getByRole('button', { name: '버리기' }))
  expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull()
  expect(titleInput()).toHaveValue('부산 2박 3일')
  expect(itemTitles()).toEqual(['해운대해수욕장', '동백섬', '광안리해수욕장'])
  expect(screen.queryByText(DRAFT_RESTORED)).not.toBeInTheDocument()
})

test('503 ERR_SERVICE_READ_ONLY: 공통 안내 한 번, 편집 내용을 보관하고 화면에도 그대로 둔다. 다시 저장에 성공하면 보관본을 지운다', async () => {
  signIn()
  let readOnly = true
  const fetchMock = stubApi({ 'PUT /api/v1/plans/5': () => (readOnly ? problem(503, 'ERR_SERVICE_READ_ONLY') : json(200, planDetail())) })
  const user = userEvent.setup()
  renderAt('/plans/5/edit')
  await user.type(await screen.findByDisplayValue('부산 2박 3일'), '!')
  await user.click(save())
  expect(await screen.findByText(DRAFT_KEPT)).toBeInTheDocument()
  expect(screen.getAllByText(READ_ONLY_MESSAGE)).toHaveLength(1)
  expect(storedDraft()?.title).toBe('부산 2박 3일!')
  expect(titleInput()).toHaveValue('부산 2박 3일!')
  expect(save()).toHaveFocus()
  readOnly = false
  await user.click(save())
  await waitFor(() => expect(where()).toBe('/plans/5'))
  expect(callsTo(fetchMock, 'PUT /api/v1/plans/5')).toHaveLength(2)
  expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull()
})

test('기간을 줄여 사라지는 일차에 항목이 있으면 그 일차에 경고하고 저장하지 않는다 (자동 삭제 없음)', async () => {
  signIn()
  const fetchMock = stubApi({ 'PUT /api/v1/plans/5': () => json(200, planDetail()) })
  const user = userEvent.setup()
  renderAt('/plans/5/edit')
  const end = await screen.findByLabelText('종료일')
  fireEvent.change(end, { target: { value: '2027-01-02' } })
  // Day 3 은 남고 (항목이 있다) 경고 표시가 붙는다.
  const day3 = screen.getByRole('button', { name: /^Day 3/ })
  expect(day3).toHaveAccessibleName(/확인 필요/)
  await user.click(save())
  expect(day3).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('alert')).toHaveTextContent(DAY_OUT_OF_RANGE)
  expect(screen.getByRole('heading', { name: /^Day 3/, level: 2 })).toHaveFocus()
  expect(itemTitles()).toEqual(['송정해수욕장'])
  expect(callsTo(fetchMock, 'PUT /api/v1/plans/5')).toHaveLength(0)
  // 항목을 Day 1 로 옮기면 Day 3 은 사라지고 저장할 수 있다.
  await user.selectOptions(screen.getByRole('combobox', { name: '송정해수욕장 다른 일차로 이동' }), '0')
  expect(screen.queryByRole('button', { name: /^Day 3/ })).not.toBeInTheDocument()
  await user.click(save())
  await waitFor(() => expect(callsTo(fetchMock, 'PUT /api/v1/plans/5')).toHaveLength(1))
  expect(bodyOf(fetchMock, 'PUT /api/v1/plans/5')).toMatchObject({ endDate: '2027-01-02', days: [{ dayNo: 1 }] })
})

test('기간 위반 (종료일 < 시작일, 30일 초과) 은 종료일 아래에 경고하고 저장하지 않는다', async () => {
  signIn()
  const fetchMock = stubApi({})
  const user = userEvent.setup()
  renderAt('/plans/5/edit')
  const end = await screen.findByLabelText('종료일')
  fireEvent.change(end, { target: { value: '2026-12-31' } })
  expect(end).toHaveAccessibleDescription(END_BEFORE_START)
  await user.click(save())
  expect(end).toHaveFocus()
  fireEvent.change(end, { target: { value: '2027-01-31' } })
  expect(end).toHaveAccessibleDescription(PERIOD_TOO_LONG)
  expect(screen.getByLabelText('시작일')).toHaveAttribute('aria-invalid', 'true')
  expect(callsTo(fetchMock, 'PUT /api/v1/plans/5')).toHaveLength(0)
})

test('한 일차에 20개를 넘기면 그 일차에 경고하고 저장하지 않는다', async () => {
  signIn()
  const many = Array.from({ length: 21 }, (_, i) => item(i + 1, `장소 ${i + 1}`))
  const fetchMock = stubApi({ 'GET /api/v1/plans/5': () => json(200, planDetail({ days: [{ dayNo: 1, items: [item(99, '첫 장소')] }, { dayNo: 2, items: many }] })) })
  const user = userEvent.setup()
  renderAt('/plans/5/edit')
  await screen.findByDisplayValue('부산 2박 3일')
  await user.click(save())
  expect(screen.getByRole('button', { name: /^Day 2/ })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('alert')).toHaveTextContent(DAY_FULL)
  expect(callsTo(fetchMock, 'PUT /api/v1/plans/5')).toHaveLength(0)
})

test('400 ERR_INVALID_PLAN (서버): 저장 전 검증으로 못 찾은 위반은 일반 경고로 보이고 편집 내용은 그대로 둔다', async () => {
  signIn()
  stubApi({ 'PUT /api/v1/plans/5': () => problem(400, 'ERR_INVALID_PLAN') })
  const user = userEvent.setup()
  renderAt('/plans/5/edit')
  await screen.findByDisplayValue('부산 2박 3일')
  await user.click(save())
  expect(await screen.findByRole('alert')).toHaveTextContent(SERVER_INVALID_PLAN)
  expect(itemTitles()).toEqual(['해운대해수욕장', '동백섬', '광안리해수욕장'])
  expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull()
})

test('400 ERR_INVALID_INPUT: 제목 입력창 아래에 형식 안내 (클라이언트 검증도 같은 문구)', async () => {
  signIn()
  const fetchMock = stubApi({ 'PUT /api/v1/plans/5': () => problem(400, 'ERR_INVALID_INPUT') })
  const user = userEvent.setup()
  renderAt('/plans/5/edit')
  const title = await screen.findByDisplayValue('부산 2박 3일')
  await user.click(save())
  await waitFor(() => expect(title).toHaveAccessibleDescription(TITLE_HINT))
  expect(title).toHaveFocus()
  await user.clear(title)
  await user.click(save())
  expect(title).toHaveAccessibleDescription(TITLE_HINT)
  expect(callsTo(fetchMock, 'PUT /api/v1/plans/5')).toHaveLength(1)
})

test('세션이 바뀐 뒤 받은 401 (로그인 상태 유지) 은 로그인으로 보내지 않고 다시 시도를 안내한다', async () => {
  signIn()
  stubApi({
    'PUT /api/v1/plans/5': () => {
      tokenStore.invalidate()
      return problem(401, 'ERR_UNAUTHORIZED')
    },
  })
  const user = userEvent.setup()
  renderAt('/plans/5/edit')
  await screen.findByDisplayValue('부산 2박 3일')
  await user.click(save())
  expect(await screen.findByRole('alert')).toHaveTextContent(SESSION_CHANGED)
  expect(where()).toBe('/plans/5/edit')
  // 다시 시도할 수 있게 보관본을 남긴다.
  expect(storedDraft()).toMatchObject({ title: '부산 2박 3일', memberId: 7 })
})

test.each([
  ['ERR_PLAN_NOT_FOUND', 404, '일정을 찾을 수 없어요.'],
  ['ERR_PLAN_FORBIDDEN', 403, '이 일정에 접근할 권한이 없어요.'],
])('불러오기 %s: 안내 토스트 후 목록 (S05) 으로 이동한다', async (code, status, message) => {
  signIn()
  stubApi({ 'GET /api/v1/plans/5': () => problem(status, code) })
  renderAt('/plans/5/edit')
  expect(await screen.findByText(message)).toBeInTheDocument()
  await waitFor(() => expect(where()).toBe('/plans'))
})

test('저장 중 403 ERR_PLAN_FORBIDDEN: 안내 토스트 후 목록 (S05) 으로 이동한다', async () => {
  signIn()
  stubApi({ 'PUT /api/v1/plans/5': () => problem(403, 'ERR_PLAN_FORBIDDEN') })
  const user = userEvent.setup()
  renderAt('/plans/5/edit')
  await screen.findByDisplayValue('부산 2박 3일')
  await user.click(save())
  expect(await screen.findByText('이 일정에 접근할 권한이 없어요.')).toBeInTheDocument()
  await waitFor(() => expect(where()).toBe('/plans'))
})

test('숫자가 아닌 planId 는 요청 없이 목록으로 보낸다', async () => {
  signIn()
  const fetchMock = stubApi({})
  renderAt('/plans/abc/edit')
  await waitFor(() => expect(where()).toBe('/plans'))
  expect(fetchMock.mock.calls.some(([u]) => String(u).startsWith('/api/v1/plans/'))).toBe(false)
})

test('모양이 틀린 보관본은 버리고 서버 내용으로 시작한다', async () => {
  signIn()
  sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ title: 1, days: 'x' }))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  stubApi({})
  renderAt('/plans/5/edit')
  expect(await screen.findByDisplayValue('부산 2박 3일')).toBeInTheDocument()
  expect(screen.queryByText(DRAFT_RESTORED)).not.toBeInTheDocument()
  expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull()
  await waitFor(() => expect(kakao.calls.maps).toBe(1))
})

async function logInAs(user: ReturnType<typeof userEvent.setup>, memberId: number) {
  me.id = memberId
  await user.type(screen.getByLabelText('이메일'), 'someone@test')
  await user.type(screen.getByLabelText('비밀번호'), 'password1')
  await user.click(screen.getByRole('button', { name: '로그인' }))
}
// 첫 refresh 만 성공하고 저장은 401 — 세션이 끝나 S01 로 간다.
const expiringRoutes = (save: string) => {
  let refreshed = 0
  return {
    'POST /api/v1/auth/refresh': () => (refreshed++ === 0 ? json(200, tokens) : problem(401, 'ERR_INVALID_TOKEN')),
    [save]: () => problem(401, 'ERR_UNAUTHORIZED'),
    'POST /api/v1/auth/login': () => json(200, tokens),
  }
}

test('새 일정 401: new 키로 보관하고, 같은 회원이 로그인하면 복원한다', async () => {
  signIn()
  stubApi(expiringRoutes('POST /api/v1/plans'))
  const user = userEvent.setup()
  renderAt('/plans/new')
  await user.type(await screen.findByRole('textbox', { name: '일정 제목' }), '새 여행')
  await user.click(save())
  await waitFor(() => expect(where()).toBe('/login?redirect=%2Fplans%2Fnew'))
  expect(storedDraft('endlesstrip.planDraft.new')).toMatchObject({ title: '새 여행', memberId: 7 })
  await logInAs(user, 7)
  await waitFor(() => expect(where()).toBe('/plans/new'))
  expect(await screen.findByText(DRAFT_RESTORED)).toBeInTheDocument()
  expect(titleInput()).toHaveValue('새 여행')
})

test('다른 회원이 같은 탭에서 로그인하면 보관본을 복원하지 않고 지운다', async () => {
  signIn()
  const fetchMock = stubApi(expiringRoutes('POST /api/v1/plans'))
  const user = userEvent.setup()
  renderAt('/plans/new')
  await user.type(await screen.findByRole('textbox', { name: '일정 제목' }), 'A 의 여행')
  await user.click(save())
  await waitFor(() => expect(where()).toBe('/login?redirect=%2Fplans%2Fnew'))
  expect(storedDraft('endlesstrip.planDraft.new')?.memberId).toBe(7)
  await logInAs(user, 8)
  await waitFor(() => expect(where()).toBe('/plans/new'))
  expect(await screen.findByRole('heading', { name: '새 일정', level: 1 })).toBeInTheDocument()
  expect(screen.queryByText(DRAFT_RESTORED)).not.toBeInTheDocument()
  expect(titleInput()).toHaveValue('')
  expect(sessionStorage.getItem('endlesstrip.planDraft.new')).toBeNull()
  expect(callsTo(fetchMock, 'POST /api/v1/plans')).toHaveLength(1) // A 의 401 한 번뿐 — B 계정으로 보내지 않았다.
})

test('보관한 뒤 서버 일정이 바뀌었으면 복원할 때 덮어쓰기 경고를 붙인다', async () => {
  signIn()
  let serverTitle = '부산 2박 3일'
  stubApi({
    'GET /api/v1/plans/5': () => json(200, planDetail({ title: serverTitle })),
    'PUT /api/v1/plans/5': () => problem(503, 'ERR_SERVICE_READ_ONLY'),
  })
  const user = userEvent.setup()
  renderAt('/plans/5/edit')
  await user.type(await screen.findByDisplayValue('부산 2박 3일'), '!')
  await user.click(save())
  expect(await screen.findByText(DRAFT_KEPT)).toBeInTheDocument()
  // 같은 서버 상태로 다시 열면 경고 없이 복원한다.
  cleanup()
  renderAt('/plans/5/edit')
  expect(await screen.findByText(DRAFT_RESTORED)).toBeInTheDocument()
  expect(screen.queryByText(DRAFT_CONFLICT, { exact: false })).not.toBeInTheDocument()
  // 다른 곳에서 일정이 바뀐 뒤 다시 열면 경고와 [버리기].
  cleanup()
  serverTitle = '다른 곳에서 바꾼 제목'
  renderAt('/plans/5/edit')
  expect(await screen.findByText(DRAFT_CONFLICT, { exact: false })).toBeInTheDocument()
  // 충돌을 풀지 않고 (저장 · 버리기 없이) 고친 뒤 다시 열어도 경고가 남는다 — 보관본의 원래 base 를 유지한다.
  await user.type(titleInput(), '#')
  cleanup()
  renderAt('/plans/5/edit')
  const notice = (await screen.findByText(DRAFT_CONFLICT, { exact: false })).closest<HTMLElement>('.plan-edit-notice')!
  expect(titleInput()).toHaveValue('부산 2박 3일!#')
  await user.click(within(notice).getByRole('button', { name: '버리기' }))
  expect(titleInput()).toHaveValue('다른 곳에서 바꾼 제목')
  expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull()
  await waitFor(() => expect(kakao.calls.maps).toBeGreaterThan(0))
})

test('503 뒤에 고친 내용도 보관본에 반영돼, 다시 열면 고친 제목이 복원된다', async () => {
  signIn()
  stubApi({ 'PUT /api/v1/plans/5': () => problem(503, 'ERR_SERVICE_READ_ONLY') })
  const user = userEvent.setup()
  renderAt('/plans/5/edit')
  await user.type(await screen.findByDisplayValue('부산 2박 3일'), '!')
  await user.click(save())
  expect(await screen.findByText(DRAFT_KEPT)).toBeInTheDocument()
  await user.type(titleInput(), '?')
  await user.click(screen.getByRole('button', { name: '동백섬 빼기' }))
  cleanup()
  renderAt('/plans/5/edit')
  expect(await screen.findByText(DRAFT_RESTORED)).toBeInTheDocument()
  expect(titleInput()).toHaveValue('부산 2박 3일!?')
  expect(itemTitles()).toEqual(['해운대해수욕장', '광안리해수욕장'])
  await waitFor(() => expect(kakao.calls.maps).toBeGreaterThan(0))
})

test('code 없는 503 도 편집 내용을 보관하고 오류를 보인다', async () => {
  signIn()
  stubApi({ 'PUT /api/v1/plans/5': () => new Response('Service Unavailable', { status: 503 }) })
  const user = userEvent.setup()
  renderAt('/plans/5/edit')
  await screen.findByDisplayValue('부산 2박 3일')
  await user.click(save())
  expect(await screen.findByText(DRAFT_KEPT)).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent('일시적인 오류가 발생했어요.')
  expect(storedDraft()).toMatchObject({ title: '부산 2박 3일', memberId: 7 })
})

test('일차를 바꾸거나 화면을 떠나면 이전 마커 · 경로 선을 지도에서 뗀다', async () => {
  signIn()
  stubApi({})
  const user = userEvent.setup()
  renderAt('/plans/5/edit')
  // Day 1: 좌표 있는 2곳 마커 + 선 1개.
  await waitFor(() => expect(kakao.calls.live).toBe(3))
  await user.click(screen.getByRole('button', { name: /^Day 3/ }))
  // Day 3: 이전 3개를 떼고 마커 1개만.
  await waitFor(() => expect(kakao.calls.live).toBe(1))
  expect(kakao.calls.removedPolylines).toBe(1)
  await user.click(screen.getByRole('link', { name: '내 일정' }))
  await waitFor(() => expect(where()).toBe('/plans'))
  expect(kakao.calls.live).toBe(0)
})

test('마지막 항목의 [아래로] 는 아무것도 바꾸지 않고 포커스를 그대로 둔다', async () => {
  signIn()
  stubApi({})
  const user = userEvent.setup()
  renderAt('/plans/5/edit')
  const down = await screen.findByRole('button', { name: '광안리해수욕장 아래로' })
  expect(down).toHaveAttribute('aria-disabled', 'true')
  down.focus()
  await user.keyboard('{Enter}')
  expect(itemTitles()).toEqual(['해운대해수욕장', '동백섬', '광안리해수욕장'])
  expect(down).toHaveFocus()
  await waitFor(() => expect(kakao.calls.maps).toBe(1))
})

test('없는 날짜 (2027-02-30) 는 기간 위반으로 본다 (date 입력이 거르지 못하는 보관본 · 직접 입력 경로)', () => {
  expect(validatePlan({ title: 't', startDate: '2027-02-01', endDate: '2027-02-30', days: [[]] }).period).toBe(DATES_REQUIRED)
  expect(validatePlan({ title: 't', startDate: '2027-02-01', endDate: '2027-02-28', days: [[]] }).period).toBeUndefined()
})

test('캐시에 옛 일정이 남아 있어도 편집기는 마운트 뒤 새로 받은 일정으로 시작하고, 저장하면 새 항목이 본문에 들어간다', async () => {
  signIn()
  let added = false
  const fetchMock = stubApi({
    'GET /api/v1/plans/5': () =>
      json(200, added ? planDetail({ days: [...planDetail().days, { dayNo: 2, items: [item(9, '감천문화마을')] }] }) : planDetail()),
    'PUT /api/v1/plans/5': () => json(200, planDetail()),
  })
  const user = userEvent.setup()
  renderAt('/plans/5')
  await screen.findByRole('heading', { name: '부산 2박 3일', level: 1 })
  // 다른 화면 (S03 [일정에 추가]) 에서 같은 일정에 항목이 추가됐다 — ['plan', 5] 캐시는 옛 값이다.
  added = true
  await user.click(screen.getByRole('link', { name: '수정' }))
  await user.click(await screen.findByRole('button', { name: /^Day 2/ }))
  expect(itemTitles()).toEqual(['감천문화마을'])
  await user.click(save())
  await waitFor(() => expect(callsTo(fetchMock, 'PUT /api/v1/plans/5')).toHaveLength(1))
  expect(bodyOf(fetchMock, 'PUT /api/v1/plans/5').days).toContainEqual({ dayNo: 2, items: [{ placeId: 90 }] })
})
