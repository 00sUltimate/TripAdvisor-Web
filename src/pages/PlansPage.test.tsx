import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient } from '@tanstack/react-query'
import { MemoryRouter, useLocation } from 'react-router-dom'
import App from '../App'
import AppProviders from '../app/AppProviders'
import { tokenStore } from '../auth/tokenStore'
import type { PlanDetail, PlanSummary } from '../lib/api/endpoints'
import { loadKakaoMap, type KakaoMaps } from '../lib/kakaoMap'

vi.mock('../lib/kakaoMap', () => ({ loadKakaoMap: vi.fn() }))

const READ_ONLY_MESSAGE = '지금은 저장할 수 없어요. 잠시 후 다시 시도해 주세요.'
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const problem = (status: number, code: string) => json(status, { code, detail: `server ${code}` })
const tokens = { accessToken: 'a-1', accessTokenExpiresIn: 1800, refreshToken: 'r-1', refreshTokenExpiresIn: 99 }

const summary = (planId: number, title: string, placeCount = 2): PlanSummary => ({
  planId,
  title,
  startDate: '2027-01-01',
  endDate: '2027-01-03',
  placeCount,
  createdAt: `2026-12-0${planId}T10:00:00+09:00`,
})
const detail: PlanDetail = {
  planId: 5,
  title: '부산 2박 3일',
  startDate: '2027-01-01',
  endDate: '2027-01-03',
  days: [
    {
      dayNo: 1,
      items: [
        { itemId: 1, seq: 1, placeId: 10, title: '해운대해수욕장', lat: 35.15, lng: 129.16, memo: '오전' },
        { itemId: 2, seq: 2, placeId: 20, title: '동백섬', lat: null, lng: null, memo: null },
        { itemId: 3, seq: 3, placeId: 30, title: '광안리해수욕장', lat: 35.15, lng: 129.11, memo: null },
      ],
    },
    { dayNo: 3, items: [{ itemId: 4, seq: 1, placeId: 40, title: '송정해수욕장', lat: 35.17, lng: 129.2, memo: null }] },
  ],
  createdAt: '2026-12-01T10:00:00+09:00',
}

function fakeKakao() {
  const calls = { maps: 0, overlays: 0, polylines: [] as number[] }
  class LatLng {}
  class LatLngBounds {
    extend() {}
  }
  class FakeMap {
    constructor() {
      calls.maps++
    }
    setCenter() {}
    setBounds() {}
    relayout() {}
  }
  class CustomOverlay {
    constructor() {
      calls.overlays++
    }
    setMap() {}
  }
  class Polyline {
    constructor(options: { path: unknown[] }) {
      calls.polylines.push(options.path.length)
    }
    setMap() {}
  }
  return { maps: { LatLng, LatLngBounds, Map: FakeMap, CustomOverlay, Polyline } as unknown as KakaoMaps, calls }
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

type Handler = () => Response | Promise<Response>
function stubApi(routes: Record<string, Handler>) {
  const all: Record<string, Handler> = {
    'POST /api/v1/auth/refresh': () => json(200, tokens),
    'GET /api/v1/members/me': () => json(200, { memberId: 7, email: 'me@test', nickname: '나', role: 'USER' }),
    'GET /api/v1/plans': () => json(200, { items: [summary(2, '제주 한 바퀴', 5), summary(1, '부산 2박 3일')] }),
    'GET /api/v1/plans/5': () => json(200, detail),
    ...routes,
  }
  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    const handler = all[`${init?.method ?? 'GET'} ${new URL(input, 'http://localhost').pathname}`]
    return handler ? handler() : problem(404, 'ERR_NOT_FOUND')
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}
const callsTo = (m: ReturnType<typeof stubApi>, key: string) =>
  m.mock.calls.filter(([u, init]) => `${init?.method ?? 'GET'} ${new URL(u, 'http://localhost').pathname}` === key)

let kakao: ReturnType<typeof fakeKakao>
beforeEach(() => {
  tokenStore.clear()
  sessionStorage.clear()
  localStorage.setItem('endlesstrip.refreshToken', 'r-0')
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

test('목록: 일정 카드 (제목 · 기간 · 장소 수 · 생성일) 를 받은 순서 (최신순) 대로 보이고 상세로 연결한다', async () => {
  stubApi({})
  renderAt('/plans')
  const cards = await screen.findAllByRole('link', { name: /2027\.01\.01 – 2027\.01\.03/ })
  expect(cards.map((c) => c.querySelector('strong')!.textContent)).toEqual(['제주 한 바퀴', '부산 2박 3일'])
  expect(cards.map((c) => c.querySelector('.plans-card-meta')!.textContent)).toEqual([
    '2027.01.01 – 2027.01.03  ·  장소 5곳',
    '2027.01.01 – 2027.01.03  ·  장소 2곳',
  ])
  expect(cards.map((c) => c.querySelector('.sr-only')!.textContent)).toEqual(['2026-12-02 만듦', '2026-12-01 만듦'])
  expect(cards.map((c) => c.querySelector('.plans-badge')!.textContent)).toEqual(['3일 여행', '3일 여행'])
  expect(cards[0]).toHaveAttribute('href', '/plans/2')
  const create = screen.getAllByRole('link', { name: '+ 새 일정 만들기' })
  expect(create).toHaveLength(2)
  create.forEach((a) => expect(a).toHaveAttribute('href', '/plans/new'))
})


test('목록: 첫 장소의 대표 사진을 커버로 쓰고, 장소 없음 · 사진 없음 · 조회 실패는 글자 커버로 대신한다', async () => {
  const placeDetail = (placeId: number, thumbnailUrl: string | null) => ({
    placeId, contentTypeId: 12, title: '장소', addr: null, lat: null, lng: null, thumbnailUrl, avgRating: null, reviewCount: 0,
    overview: null, sigunguCode: 1, syncedAt: '2026-12-01T04:00:00+09:00',
  })
  const planWith = (planId: number, placeId: number) => ({ ...detail, planId, days: [{ dayNo: 1, items: [{ ...detail.days[0].items[0], placeId }] }] })
  const fetchMock = stubApi({
    'GET /api/v1/plans': () => json(200, { items: [summary(4, '실패 일정'), summary(3, '사진 없는 일정'), summary(2, '빈 일정', 0), summary(1, '사진 일정')] }),
    'GET /api/v1/plans/1': () => json(200, planWith(1, 11)),
    'GET /api/v1/places/11': () => json(200, placeDetail(11, '/__fixture/busan-coast.png')),
    'GET /api/v1/plans/3': () => json(200, planWith(3, 13)),
    'GET /api/v1/places/13': () => json(200, placeDetail(13, null)),
    'GET /api/v1/plans/4': () => problem(500, 'ERR_INTERNAL'),
  })
  renderAt('/plans')
  const card = async (title: string) => (await screen.findByText(title)).closest('a')!
  const photoCard = await card('사진 일정')
  await waitFor(() => expect(photoCard.querySelector('.plans-cover--photo img')).toHaveAttribute('src', '/__fixture/busan-coast.png'))
  expect(photoCard.querySelector('img')).toHaveAttribute('alt', '')
  for (const title of ['사진 없는 일정', '빈 일정', '실패 일정']) {
    const c = await card(title)
    expect(c.querySelector('.plans-cover--photo')).toBeNull()
    expect(c.querySelector('.plans-cover')).toHaveTextContent(title.slice(0, 1))
  }
  await waitFor(() => expect(callsTo(fetchMock, 'GET /api/v1/plans/4')).toHaveLength(1))
  expect(callsTo(fetchMock, 'GET /api/v1/plans/2')).toHaveLength(0) // 장소 0곳이면 상세를 받지 않는다
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test('목록이 비면 빈 상태와 [첫 일정 만들기] 를 보인다', async () => {
  stubApi({ 'GET /api/v1/plans': () => json(200, { items: [] }) })
  renderAt('/plans')
  expect(await screen.findByText('아직 만든 여행 일정이 없어요.')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: '첫 일정 만들기' })).toHaveAttribute('href', '/plans/new')
})

test('목록 5xx: 오류 안내와 [다시 시도]', async () => {
  let fail = true
  stubApi({ 'GET /api/v1/plans': () => (fail ? problem(500, 'ERR_INTERNAL') : json(200, { items: [summary(1, '부산 2박 3일')] })) })
  renderAt('/plans')
  const banner = (await screen.findByText('일정 목록을 불러오지 못했어요.')).closest<HTMLElement>('[role="alert"]')!
  fail = false
  await userEvent.click(within(banner).getByRole('button', { name: '다시 시도' }))
  expect(await screen.findByText('부산 2박 3일')).toBeInTheDocument()
})

test('목록 401 (세션 만료): S01 로 보낸다', async () => {
  let refreshed = 0
  stubApi({
    'POST /api/v1/auth/refresh': () => (refreshed++ === 0 ? json(200, tokens) : problem(401, 'ERR_INVALID_TOKEN')),
    'GET /api/v1/plans': () => problem(401, 'ERR_UNAUTHORIZED'),
  })
  renderAt('/plans')
  await waitFor(() => expect(where()).toBe('/login?redirect=%2Fplans'))
})

test('상세: 기간 안의 모든 일차를 타임라인으로 보이고 (빈 일차 포함), 일차별 경로를 좌표 있는 장소만 잇는다', async () => {
  stubApi({})
  renderAt('/plans/5')
  expect(await screen.findByRole('heading', { name: '부산 2박 3일', level: 1 })).toBeInTheDocument()
  const timeline = screen.getByRole('list', { name: '일차별 일정' })
  expect(within(timeline).getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
    'Day 1 1월 1일 금요일',
    'Day 2 1월 2일 토요일',
    'Day 3 1월 3일 일요일',
  ])
  expect(within(timeline).getByText('아직 담은 장소가 없어요.')).toBeInTheDocument()
  expect(within(timeline).getByRole('link', { name: '해운대해수욕장' })).toHaveAttribute('href', '/places/10')
  expect(screen.getByText('2027.01.01 – 2027.01.03 · 장소 4곳')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: '← 내 일정' })).toHaveAttribute('href', '/plans')
  expect(within(timeline).getByText('오전')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: '수정' })).toHaveAttribute('href', '/plans/5/edit')
  // Day 1 은 좌표 있는 2곳을 잇고, 한 곳뿐인 Day 3 은 선 없이 마커만.
  await waitFor(() => expect(kakao.calls.polylines).toEqual([2]))
  expect(kakao.calls.overlays).toBe(3)
})

test('삭제: 확인 모달에서 [삭제] 하면 DELETE 후 목록으로 가고 토스트를 띄운다. 취소하면 [삭제] 로 포커스가 돌아간다', async () => {
  const fetchMock = stubApi({ 'DELETE /api/v1/plans/5': () => new Response(null, { status: 204 }) })
  sessionStorage.setItem('endlesstrip.planDraft.5', '{}')
  sessionStorage.setItem('endlesstrip.planDraft.6', '{}')
  const user = userEvent.setup()
  renderAt('/plans/5')
  const open = await screen.findByRole('button', { name: '삭제' })
  await user.click(open)
  await user.click(within(screen.getByRole('dialog', { name: '일정을 삭제할까요?' })).getByRole('button', { name: '취소' }))
  expect(open).toHaveFocus()
  await user.click(open)
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '삭제' }))
  await waitFor(() => expect(where()).toBe('/plans'))
  expect(callsTo(fetchMock, 'DELETE /api/v1/plans/5')).toHaveLength(1)
  expect(await screen.findByText('일정을 삭제했어요.')).toBeInTheDocument()
  // 지운 일정의 보관본만 지운다.
  expect(sessionStorage.getItem('endlesstrip.planDraft.5')).toBeNull()
  expect(sessionStorage.getItem('endlesstrip.planDraft.6')).toBe('{}')
})

test('삭제 503 ERR_SERVICE_READ_ONLY: 공통 삭제 불가 안내를 한 번 띄우고 모달을 닫아 [삭제] 로 포커스를 돌려준다', async () => {
  stubApi({ 'DELETE /api/v1/plans/5': () => problem(503, 'ERR_SERVICE_READ_ONLY') })
  const user = userEvent.setup()
  renderAt('/plans/5')
  const open = await screen.findByRole('button', { name: '삭제' })
  await user.click(open)
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '삭제' }))
  expect(await screen.findByText(READ_ONLY_MESSAGE)).toBeInTheDocument()
  expect(screen.getAllByText(READ_ONLY_MESSAGE)).toHaveLength(1)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(open).toHaveFocus()
  expect(where()).toBe('/plans/5')
})

test.each([
  ['ERR_PLAN_NOT_FOUND', 404, '일정을 찾을 수 없어요.'],
  ['ERR_PLAN_FORBIDDEN', 403, '이 일정에 접근할 권한이 없어요.'],
])('상세 %s: 안내 토스트 후 목록으로 간다', async (code, status, message) => {
  stubApi({ 'GET /api/v1/plans/5': () => problem(status, code) })
  renderAt('/plans/5')
  expect(await screen.findByText(message)).toBeInTheDocument()
  await waitFor(() => expect(where()).toBe('/plans'))
})

test('숫자가 아닌 planId 의 상세는 요청 없이 목록으로 간다', async () => {
  const fetchMock = stubApi({})
  renderAt('/plans/x1')
  await waitFor(() => expect(where()).toBe('/plans'))
  expect(fetchMock.mock.calls.some(([u]) => String(u).startsWith('/api/v1/plans/'))).toBe(false)
})
