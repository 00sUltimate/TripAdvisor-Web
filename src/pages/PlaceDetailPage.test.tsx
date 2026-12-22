import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient } from '@tanstack/react-query'
import { MemoryRouter, useLocation } from 'react-router-dom'
import App from '../App'
import AppProviders from '../app/AppProviders'
import { tokenStore } from '../auth/tokenStore'
import type { PlaceDetail, PlanSummary, Review } from '../lib/api/endpoints'
import { loadKakaoMap, type KakaoMaps } from '../lib/kakaoMap'

vi.mock('../lib/kakaoMap', () => ({ loadKakaoMap: vi.fn() }))

const READ_ONLY_MESSAGE = '지금은 저장할 수 없어요. 잠시 후 다시 시도해 주세요.'
const ME = 7
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const problem = (status: number, code: string) => json(status, { code, detail: `server ${code}` })
const tokens = { accessToken: 'a-1', accessTokenExpiresIn: 1800, refreshToken: 'r-1', refreshTokenExpiresIn: 99 }

const detail = (over: Partial<PlaceDetail> = {}): PlaceDetail => ({
  placeId: 1,
  contentTypeId: 12,
  title: '경복궁',
  addr: '서울 종로구 사직로 161',
  lat: 37.57,
  lng: 126.97,
  thumbnailUrl: 'https://img.test/1.jpg',
  avgRating: 4.5,
  reviewCount: 2,
  overview: '조선의 법궁.<br>근정전이 있다.',
  sigunguCode: 110,
  syncedAt: '2026-12-01T04:00:00+09:00',
  ...over,
})
const review = (reviewId: number, memberId: number, over: Partial<Review> = {}): Review => ({
  reviewId,
  placeId: 1,
  memberId,
  nickname: memberId === ME ? '나' : `회원${memberId}`,
  rating: 4,
  content: `리뷰 ${reviewId}`,
  createdAt: '2026-12-10T10:00:00+09:00',
  updatedAt: '2026-12-10T10:00:00+09:00',
  ...over,
})
const reviewPage = (items: Review[], totalCount = items.length) => ({ items, page: 0, size: 10, totalCount })
const plan = (planId: number, title: string, startDate: string, endDate: string): PlanSummary => ({
  planId,
  title,
  startDate,
  endDate,
  placeCount: 0,
  createdAt: '2026-12-01T00:00:00+09:00',
})

// 지도 SDK 의 최소 가짜 — 만든 지도 · 마커 수를 센다. 404 로 탐색 화면 (S02) 에 가도 그 지도가 돌 만큼은 갖춘다.
function fakeKakao() {
  const calls = { maps: 0, overlays: 0 }
  class LatLng {
    constructor(
      readonly lat: number,
      readonly lng: number,
    ) {}
  }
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
    setZIndex() {}
  }
  return { maps: { LatLng, LatLngBounds, Map: FakeMap, CustomOverlay } as unknown as KakaoMaps, calls }
}

function Where() {
  const { pathname, search } = useLocation()
  return <output data-testid="where">{`${pathname}${search}`}</output>
}
const where = () => screen.getByTestId('where').textContent

function renderAt(path = '/places/1') {
  render(
    <AppProviders client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Where />
        <App />
      </MemoryRouter>
    </AppProviders>,
  )
}

// "METHOD /path" → 응답. 등록하지 않은 호출은 404 ERR_NOT_FOUND. 로그인 상태면 refresh · me 를 기본으로 채운다.
type Handler = (url: URL, init?: RequestInit) => Response | Promise<Response>
function stubApi(routes: Record<string, Handler>) {
  const all: Record<string, Handler> = {
    'POST /api/v1/auth/refresh': () => json(200, tokens),
    'GET /api/v1/members/me': () => json(200, { memberId: ME, email: 'me@test', nickname: '나', role: 'USER' }),
    'GET /api/v1/places/1': () => json(200, detail()),
    'GET /api/v1/places/1/reviews': () => json(200, reviewPage([review(11, 3), review(12, ME)])),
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
const bodyOf = (m: ReturnType<typeof stubApi>, key: string) => JSON.parse(String(callsTo(m, key).at(-1)![1]!.body)) as unknown

const signIn = () => localStorage.setItem('endlesstrip.refreshToken', 'r-0')
// 리뷰 작성 폼은 [리뷰 작성] 으로 여는 모달 안에 있다 (세션 복원 전에는 비회원 취급이라 로그인 모달이 열리므로 복원을 기다린다).
async function openReviewModal(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole('button', { name: '일정에 추가' })
  await waitFor(() => expect(screen.getByRole('button', { name: '일정에 추가' })).not.toHaveAttribute('aria-disabled', 'true'))
  await user.click(screen.getByRole('button', { name: '리뷰 작성' }))
  await screen.findByRole('dialog', { name: '리뷰 작성' })
  return screen.findByRole('button', { name: '리뷰 등록' })
}
async function fillReview(user: ReturnType<typeof userEvent.setup>, stars: number, text: string) {
  await openReviewModal(user)
  await user.click(screen.getAllByRole('radio', { name: `${stars}점` })[0])
  await user.type(screen.getAllByRole('textbox', { name: '내용' })[0], text)
}

let kakao: ReturnType<typeof fakeKakao>
beforeEach(() => {
  tokenStore.clear()
  kakao = fakeKakao()
  vi.mocked(loadKakaoMap).mockResolvedValue(kakao.maps)
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  })
})
afterEach(() => vi.unstubAllGlobals())

test('초기 상태: 대표 이미지 · 개요 · 주소 · 미니 지도 · 별점 요약 · 리뷰 목록 · [일정에 추가] 를 보인다', async () => {
  stubApi({})
  renderAt()
  expect(await screen.findByRole('heading', { name: '경복궁', level: 1 })).toBeInTheDocument()
  expect(screen.getByText('서울 종로구 사직로 161')).toBeInTheDocument()
  expect(document.querySelector('.place-hero-image')).toHaveAttribute('src', 'https://img.test/1.jpg')
  // <br> 은 줄바꿈으로만 바꾸고 HTML 로 그리지 않는다.
  expect(screen.getByRole('region', { name: '소개' }).querySelector('p')!.textContent).toBe('조선의 법궁.\n근정전이 있다.')
  expect(screen.getByText(/★ 4\.5/)).toHaveTextContent('★ 4.5 · 리뷰 2개')
  expect(screen.getByRole('region', { name: '위치 지도' })).toBeInTheDocument()
  await waitFor(() => expect(kakao.calls).toEqual({ maps: 1, overlays: 1 }))
  const list = within(screen.getByRole('region', { name: '여행자 리뷰' }))
  expect(await list.findByText('리뷰 11')).toBeInTheDocument()
  expect(list.getByText('리뷰 12')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '일정에 추가' })).toBeInTheDocument()
  expect(list.getByText('4.5 / 5.0 · 2개 리뷰')).toBeInTheDocument()
  // 비회원에게는 본인 리뷰 버튼이 없고, 작성 폼은 모달을 열기 전에는 없다.
  expect(list.queryByRole('button', { name: '수정' })).not.toBeInTheDocument()
})

test('비회원이 [리뷰 작성] 을 누르면 작성 모달 대신 로그인 유도 모달을 띄운다', async () => {
  stubApi({})
  const user = userEvent.setup()
  renderAt()
  await user.click(await screen.findByRole('button', { name: '리뷰 작성' }))
  expect(screen.getByRole('dialog', { name: '로그인이 필요해요' })).toBeInTheDocument()
  expect(screen.queryByRole('dialog', { name: '리뷰 작성' })).not.toBeInTheDocument()
})

test('좌표가 없으면 미니 지도를 숨기고, 평점이 없으면 "평점 없음", 리뷰가 없으면 빈 상태를 보인다', async () => {
  stubApi({
    'GET /api/v1/places/1': () => json(200, detail({ lat: null, lng: null, avgRating: null, reviewCount: 0 })),
    'GET /api/v1/places/1/reviews': () => json(200, reviewPage([])),
  })
  renderAt()
  expect(await screen.findByText('첫 리뷰를 남겨 주세요.')).toBeInTheDocument()
  expect(screen.getByText(/평점 없음/)).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: '위치 지도' })).not.toBeInTheDocument()
  expect(loadKakaoMap).not.toHaveBeenCalled()
})

test('지도 SDK 를 불러오지 못하면 미니 지도 자리에 안내를 띄운다', async () => {
  vi.mocked(loadKakaoMap).mockRejectedValue(new Error('no key'))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  stubApi({})
  renderAt()
  expect(await screen.findByText('지도를 불러올 수 없어요.')).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: '경복궁', level: 1 })).toBeInTheDocument()
})

test('리뷰 목록은 10개씩, Pagination 은 1부터 보이고 API 의 page 는 0부터 보낸다', async () => {
  const fetchMock = stubApi({
    'GET /api/v1/places/1/reviews': (url) => {
      const n = Number(url.searchParams.get('page'))
      return json(200, { ...reviewPage([review(100 + n, 3)], 25), page: n })
    },
  })
  renderAt()
  const nav = await screen.findByRole('navigation', { name: '페이지 탐색' })
  expect(within(nav).getByRole('button', { name: '1 페이지' })).toHaveAttribute('aria-current', 'page')
  await userEvent.click(within(nav).getByRole('button', { name: '다음 페이지' }))
  expect(await screen.findByText('리뷰 101')).toBeInTheDocument()
  expect(callsTo(fetchMock, 'GET /api/v1/places/1/reviews').map(([u]) => new URL(u, 'http://localhost').search)).toEqual([
    '?page=0&size=10',
    '?page=1&size=10',
  ])
  expect(within(nav).getByRole('button', { name: '2 페이지' })).toHaveAttribute('aria-current', 'page')
})

test('회원은 별점 · 내용으로 리뷰를 등록하고, 등록 뒤 폼을 비우고 목록 · 별점 요약을 다시 받는다', async () => {
  signIn()
  const fetchMock = stubApi({ 'POST /api/v1/places/1/reviews': () => json(201, review(13, ME)) })
  const user = userEvent.setup()
  renderAt()
  await fillReview(user, 4, '  궁궐이 넓어요  ')
  await user.click(screen.getByRole('button', { name: '리뷰 등록' }))
  expect(await screen.findByText('리뷰를 등록했어요.')).toBeInTheDocument()
  expect(bodyOf(fetchMock, 'POST /api/v1/places/1/reviews')).toEqual({ rating: 4, content: '궁궐이 넓어요' })
  expect(callsTo(fetchMock, 'POST /api/v1/places/1/reviews')[0][1]!.headers).toMatchObject({ Authorization: 'Bearer a-1' })
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '리뷰 작성' })).not.toBeInTheDocument())
  await waitFor(() => expect(callsTo(fetchMock, 'GET /api/v1/places/1/reviews')).toHaveLength(2))
  expect(callsTo(fetchMock, 'GET /api/v1/places/1')).toHaveLength(2)
})

test('400 ERR_INVALID_INPUT: 별점 · 내용 아래에 형식 안내를 보인다 (클라이언트 검증도 같은 문구)', async () => {
  signIn()
  const fetchMock = stubApi({ 'POST /api/v1/places/1/reviews': () => problem(400, 'ERR_INVALID_INPUT') })
  const user = userEvent.setup()
  renderAt()
  await user.click(await openReviewModal(user))
  expect(screen.getByText('별점을 1~5점 중에서 골라 주세요.')).toBeInTheDocument()
  expect(screen.getByText('내용은 1~1000자로 입력해 주세요.')).toBeInTheDocument()
  expect(callsTo(fetchMock, 'POST /api/v1/places/1/reviews')).toHaveLength(0)

  await fillReview(user, 5, '좋아요')
  expect(screen.queryByText('별점을 1~5점 중에서 골라 주세요.')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '리뷰 등록' }))
  expect(await screen.findByText('별점을 1~5점 중에서 골라 주세요.')).toBeInTheDocument()
  expect(screen.getByText('내용은 1~1000자로 입력해 주세요.')).toBeInTheDocument()
  expect(screen.getAllByRole('textbox', { name: '내용' })[0]).toHaveAttribute('aria-invalid', 'true')
  // 서버 400 에서도 클라이언트 검증과 같이 첫 오류 필드 (별점) 로 포커스를 옮기고, 라디오마다 aria-invalid 를 단다.
  const radios = within(screen.getAllByRole('group', { name: '별점' })[0]).getAllByRole('radio')
  expect(radios[0]).toHaveFocus()
  for (const radio of radios) expect(radio).toHaveAttribute('aria-invalid', 'true')
})

test('409 ERR_REVIEW_DUPLICATED: 안내 문구를 띄우고 내 리뷰로 스크롤 · 포커스한다', async () => {
  signIn()
  const scroll = vi.fn()
  Element.prototype.scrollIntoView = scroll
  const fetchMock = stubApi({ 'POST /api/v1/places/1/reviews': () => problem(409, 'ERR_REVIEW_DUPLICATED') })
  const user = userEvent.setup()
  renderAt()
  await screen.findByText('리뷰 12')
  await fillReview(user, 3, '또 써요')
  await user.click(screen.getByRole('button', { name: '리뷰 등록' }))
  expect(await screen.findByText('이미 이 관광지에 리뷰를 작성했어요.')).toBeInTheDocument()
  // 목록을 다시 받은 뒤에 내 리뷰로 옮긴다.
  await waitFor(() => expect(callsTo(fetchMock, 'GET /api/v1/places/1/reviews')).toHaveLength(2))
  await waitFor(() => expect(scroll).toHaveBeenCalledTimes(1))
  const mine = document.getElementById('review-12')!
  expect(scroll.mock.contexts[0]).toBe(mine)
  expect(mine).toHaveFocus()
  // aria-modal 이 남아 있으면 뒤의 리뷰로 포커스를 줄 수 없다.
  expect(screen.queryByRole('dialog', { name: '리뷰 작성' })).not.toBeInTheDocument()
})

test('리뷰 작성 모달은 [취소] 로 닫힌다', async () => {
  signIn()
  stubApi({})
  const user = userEvent.setup()
  renderAt()
  await openReviewModal(user)
  const dialog = screen.getByRole('dialog', { name: '리뷰 작성' })
  await user.click(within(dialog).getByRole('button', { name: '취소' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('503 ERR_SERVICE_READ_ONLY: 공통 안내를 한 번만 띄우고 작성 중인 별점 · 내용을 그대로 둔다', async () => {
  signIn()
  const fetchMock = stubApi({ 'POST /api/v1/places/1/reviews': () => problem(503, 'ERR_SERVICE_READ_ONLY') })
  const user = userEvent.setup()
  renderAt()
  await fillReview(user, 2, '나중에 다시 저장')
  await user.click(screen.getByRole('button', { name: '리뷰 등록' }))
  expect(await screen.findByText(READ_ONLY_MESSAGE)).toBeInTheDocument()
  expect(screen.getAllByText(READ_ONLY_MESSAGE)).toHaveLength(1)
  expect(screen.getAllByRole('textbox', { name: '내용' })[0]).toHaveValue('나중에 다시 저장')
  expect(screen.getAllByRole('radio', { name: '2점' })[0]).toBeChecked()
  // 그대로 다시 낼 수 있다.
  await user.click(screen.getByRole('button', { name: '리뷰 등록' }))
  await waitFor(() => expect(callsTo(fetchMock, 'POST /api/v1/places/1/reviews')).toHaveLength(2))
  expect(bodyOf(fetchMock, 'POST /api/v1/places/1/reviews')).toEqual({ rating: 2, content: '나중에 다시 저장' })
})

test('401 ERR_UNAUTHORIZED (세션 만료): 로그인 유도 모달을 띄우고 [로그인] 은 현재 경로를 redirect 로 붙여 S01 로 보낸다', async () => {
  signIn()
  let refreshed = 0
  stubApi({
    // 첫 refresh (세션 복원) 만 성공하고, 쓰기 중 refresh 는 거부된다.
    'POST /api/v1/auth/refresh': () => (refreshed++ === 0 ? json(200, tokens) : problem(401, 'ERR_INVALID_TOKEN')),
    'POST /api/v1/places/1/reviews': () => problem(401, 'ERR_UNAUTHORIZED'),
  })
  const user = userEvent.setup()
  renderAt()
  await fillReview(user, 4, '만료된 세션')
  await user.click(screen.getByRole('button', { name: '리뷰 등록' }))
  const dialog = await screen.findByRole('dialog', { name: '로그인이 필요해요' })
  await user.click(within(dialog).getByRole('button', { name: '로그인' }))
  expect(where()).toBe('/login?redirect=%2Fplaces%2F1')
})

test('비회원이 [일정에 추가] 를 누르면 로그인 유도 모달을 띄우고, 닫으면 포커스가 버튼으로 돌아간다', async () => {
  const fetchMock = stubApi({})
  const user = userEvent.setup()
  renderAt()
  const open = await screen.findByRole('button', { name: '일정에 추가' })
  await user.click(open)
  const dialog = screen.getByRole('dialog', { name: '로그인이 필요해요' })
  await user.click(within(dialog).getByRole('button', { name: '취소' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(open).toHaveFocus()
  expect(callsTo(fetchMock, 'GET /api/v1/plans')).toHaveLength(0)
})

test('404 ERR_PLACE_NOT_FOUND: 안내 후 탐색 화면 (S02) 으로 이동한다', async () => {
  stubApi({ 'GET /api/v1/places/1': () => problem(404, 'ERR_PLACE_NOT_FOUND'), 'GET /api/v1/places/1/reviews': () => problem(404, 'ERR_PLACE_NOT_FOUND') })
  renderAt()
  expect(await screen.findByText('관광지를 찾을 수 없어요.')).toBeInTheDocument()
  await waitFor(() => expect(where()).toBe('/'))
  // 탐색 화면의 지도가 다 뜬 뒤에 끝내야 정리 (전역 stub 해제) 뒤에 지도 effect 가 돌지 않는다.
  await waitFor(() => expect(kakao.calls.maps).toBe(1))
})

test('숫자가 아닌 placeId 는 요청 없이 없는 관광지로 보고 S02 로 이동한다', async () => {
  const fetchMock = stubApi({})
  renderAt('/places/abc')
  expect(await screen.findByText('관광지를 찾을 수 없어요.')).toBeInTheDocument()
  await waitFor(() => expect(where()).toBe('/'))
  expect(fetchMock.mock.calls.some(([u]) => String(u).startsWith('/api/v1/places/abc'))).toBe(false)
  await waitFor(() => expect(kakao.calls.maps).toBe(1))
})

test('5xx 로 상세를 못 받으면 오류 안내와 [다시 시도] 를 보이고, 다시 시도하면 상세를 보인다', async () => {
  let fail = true
  stubApi({ 'GET /api/v1/places/1': () => (fail ? problem(500, 'ERR_INTERNAL') : json(200, detail())) })
  renderAt()
  expect(await screen.findByText('관광지 정보를 불러오지 못했어요.')).toBeInTheDocument()
  fail = false
  await userEvent.click(screen.getByRole('button', { name: '다시 시도' }))
  expect(await screen.findByRole('heading', { name: '경복궁', level: 1 })).toBeInTheDocument()
})

test('본인 리뷰만 [수정] [삭제] 가 있고, 수정하면 PATCH 로 저장한 뒤 [수정] 으로 포커스를 돌려준다', async () => {
  signIn()
  const fetchMock = stubApi({ 'PATCH /api/v1/reviews/12': () => json(200, review(12, ME, { rating: 5, content: '고쳤어요' })) })
  const user = userEvent.setup()
  renderAt()
  const mine = await screen.findByText('리뷰 12').then((el) => el.closest('li')!)
  const other = screen.getByText('리뷰 11').closest('li')!
  expect(within(other).queryByRole('button', { name: '수정' })).not.toBeInTheDocument()
  await user.click(within(mine).getByRole('button', { name: '수정' }))
  const text = within(mine).getByRole('textbox', { name: '내용' })
  expect(text).toHaveValue('리뷰 12')
  expect(text).toHaveFocus()
  await user.click(within(mine).getByRole('radio', { name: '5점' }))
  await user.clear(text)
  await user.type(text, '고쳤어요')
  await user.click(within(mine).getByRole('button', { name: '수정 완료' }))
  expect(await screen.findByText('리뷰를 수정했어요.')).toBeInTheDocument()
  expect(bodyOf(fetchMock, 'PATCH /api/v1/reviews/12')).toEqual({ rating: 5, content: '고쳤어요' })
  expect(within(mine).getByRole('button', { name: '수정' })).toHaveFocus()
})

test('403 ERR_REVIEW_FORBIDDEN: 권한 안내 토스트를 띄우고 목록을 새로 받는다', async () => {
  signIn()
  const fetchMock = stubApi({ 'DELETE /api/v1/reviews/12': () => problem(403, 'ERR_REVIEW_FORBIDDEN') })
  const user = userEvent.setup()
  renderAt()
  const mine = await screen.findByText('리뷰 12').then((el) => el.closest('li')!)
  await user.click(within(mine).getByRole('button', { name: '삭제' }))
  const dialog = screen.getByRole('dialog', { name: '리뷰를 삭제할까요?' })
  await user.click(within(dialog).getByRole('button', { name: '삭제' }))
  expect(await screen.findByText('이 리뷰를 바꿀 권한이 없어요.')).toBeInTheDocument()
  await waitFor(() => expect(callsTo(fetchMock, 'GET /api/v1/places/1/reviews')).toHaveLength(2))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('삭제를 확인하면 DELETE 를 보내고, 목록에서 빠진 뒤 포커스를 리뷰 제목으로 옮긴다', async () => {
  signIn()
  let deleted = false
  const fetchMock = stubApi({
    'DELETE /api/v1/reviews/12': () => {
      deleted = true
      return new Response(null, { status: 204 })
    },
    'GET /api/v1/places/1/reviews': () => json(200, reviewPage(deleted ? [review(11, 3)] : [review(11, 3), review(12, ME)])),
  })
  const user = userEvent.setup()
  renderAt()
  const mine = await screen.findByText('리뷰 12').then((el) => el.closest('li')!)
  await user.click(within(mine).getByRole('button', { name: '삭제' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '삭제' }))
  expect(await screen.findByText('리뷰를 삭제했어요.')).toBeInTheDocument()
  await waitFor(() => expect(screen.queryByText('리뷰 12')).not.toBeInTheDocument())
  expect(callsTo(fetchMock, 'DELETE /api/v1/reviews/12')).toHaveLength(1)
  expect(screen.getByRole('heading', { name: '여행자 리뷰' })).toHaveFocus()
})

const plans = [plan(10, '서울 나들이', '2027-01-01', '2027-01-03'), plan(20, '당일치기', '2027-02-01', '2027-02-01')]
async function openPlanModal(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: '일정에 추가' }))
  return screen.getByRole('dialog', { name: '일정에 추가' })
}

test('[일정에 추가]: 내 일정 · 일차를 골라 추가하면 토스트와 [일정 열기] (→ S04) 를 보인다', async () => {
  signIn()
  const fetchMock = stubApi({
    'GET /api/v1/plans': () => json(200, { items: plans }),
    'POST /api/v1/plans/10/items': () => json(201, { itemId: 501, dayNo: 3, seq: 1, placeId: 1 }),
  })
  const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries')
  const user = userEvent.setup()
  renderAt()
  const dialog = await openPlanModal(user)
  const day = await within(dialog).findByRole('combobox', { name: '일차' })
  expect(within(day).getAllByRole('option').map((o) => o.textContent)).toEqual(['Day 1 (2027-01-01)', 'Day 2 (2027-01-02)', 'Day 3 (2027-01-03)'])
  await user.selectOptions(within(dialog).getByRole('combobox', { name: '일정' }), '20')
  expect(within(within(dialog).getByRole('combobox', { name: '일차' })).getAllByRole('option')).toHaveLength(1)
  await user.selectOptions(within(dialog).getByRole('combobox', { name: '일정' }), '10')
  await user.selectOptions(within(dialog).getByRole('combobox', { name: '일차' }), '3')
  await user.click(within(dialog).getByRole('button', { name: '추가' }))
  expect(await screen.findByText('일정에 추가했어요.')).toBeInTheDocument()
  expect(bodyOf(fetchMock, 'POST /api/v1/plans/10/items')).toEqual({ dayNo: 3, placeId: 1 })
  // 편집기 (S04) 가 추가 전 캐시로 시작하지 않게 그 일정의 상세도 새로 받게 한다.
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['plan', 10] })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: '일정에 추가' })).toHaveFocus()
  await user.click(screen.getByRole('button', { name: '일정 열기' }))
  expect(where()).toBe('/plans/10/edit')
})

test('일정이 없으면 [새 일정 만들기] (→ S04) 를 보인다', async () => {
  signIn()
  stubApi({ 'GET /api/v1/plans': () => json(200, { items: [] }) })
  const user = userEvent.setup()
  renderAt()
  const dialog = await openPlanModal(user)
  expect(await within(dialog).findByText('아직 만든 여행 일정이 없어요.')).toBeInTheDocument()
  expect(within(dialog).getByRole('link', { name: '새 일정 만들기' })).toHaveAttribute('href', '/plans/new')
  expect(within(dialog).queryByRole('button', { name: '추가' })).not.toBeInTheDocument()
  await closeByFooter(user, dialog)
})

// 헤더의 X 는 시각적으로 숨겨져 있어 footer 의 [닫기] 가 마우스로 닫을 유일한 수단이다 (X 는 DOM 에 먼저, footer 가 뒤).
async function closeByFooter(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement) {
  const closers = within(dialog).getAllByRole('button', { name: '닫기' })
  expect(closers).toHaveLength(2)
  await user.click(closers[1])
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
}

test('일정 목록을 불러오는 중에도 [닫기] 로 닫을 수 있다', async () => {
  signIn()
  stubApi({ 'GET /api/v1/plans': () => new Promise<Response>(() => {}) })
  const user = userEvent.setup()
  renderAt()
  const dialog = await openPlanModal(user)
  expect(within(dialog).getByText('불러오는 중')).toBeInTheDocument()
  await closeByFooter(user, dialog)
})

test('일정 목록 조회가 실패해도 [닫기] 로 닫을 수 있다', async () => {
  signIn()
  stubApi({ 'GET /api/v1/plans': () => problem(500, 'ERR_INTERNAL') })
  const user = userEvent.setup()
  renderAt()
  const dialog = await openPlanModal(user)
  expect(await within(dialog).findByText('일정 목록을 불러오지 못했어요.')).toBeInTheDocument()
  await closeByFooter(user, dialog)
})

test('400 ERR_INVALID_PLAN: 일정 추가 모달에 "이 일차에는 더 추가할 수 없어요." 를 보이고 모달을 유지한다', async () => {
  signIn()
  stubApi({ 'GET /api/v1/plans': () => json(200, { items: plans }), 'POST /api/v1/plans/10/items': () => problem(400, 'ERR_INVALID_PLAN') })
  const user = userEvent.setup()
  renderAt()
  const dialog = await openPlanModal(user)
  await user.click(await within(dialog).findByRole('button', { name: '추가' }))
  expect(await within(dialog).findByText('이 일차에는 더 추가할 수 없어요.')).toBeInTheDocument()
  expect(within(dialog).getByRole('combobox', { name: '일차' })).toHaveAttribute('aria-invalid', 'true')
})

test('403 ERR_PLAN_FORBIDDEN: 권한 안내 토스트를 띄우고 일정 목록을 새로 받는다', async () => {
  signIn()
  const fetchMock = stubApi({ 'GET /api/v1/plans': () => json(200, { items: plans }), 'POST /api/v1/plans/10/items': () => problem(403, 'ERR_PLAN_FORBIDDEN') })
  const user = userEvent.setup()
  renderAt()
  const dialog = await openPlanModal(user)
  await user.click(await within(dialog).findByRole('button', { name: '추가' }))
  expect(await screen.findByText('이 일정에 추가할 권한이 없어요.')).toBeInTheDocument()
  await waitFor(() => expect(callsTo(fetchMock, 'GET /api/v1/plans')).toHaveLength(2))
})

test('일정 추가가 503 ERR_SERVICE_READ_ONLY 면 공통 안내만 한 번 띄우고 모달 · 선택을 유지한다', async () => {
  signIn()
  stubApi({ 'GET /api/v1/plans': () => json(200, { items: plans }), 'POST /api/v1/plans/10/items': () => problem(503, 'ERR_SERVICE_READ_ONLY') })
  const user = userEvent.setup()
  renderAt()
  const dialog = await openPlanModal(user)
  await user.selectOptions(await within(dialog).findByRole('combobox', { name: '일차' }), '2')
  await user.click(within(dialog).getByRole('button', { name: '추가' }))
  expect(await screen.findByText(READ_ONLY_MESSAGE)).toBeInTheDocument()
  expect(screen.getAllByText(READ_ONLY_MESSAGE)).toHaveLength(1)
  expect(screen.getByRole('dialog', { name: '일정에 추가' })).toBeInTheDocument()
  expect(within(dialog).getByRole('combobox', { name: '일차' })).toHaveValue('2')
})

test('일정 추가 중 세션이 끝나면 (401) 일정 모달을 닫고 로그인 유도 모달을 띄운다', async () => {
  signIn()
  let refreshed = 0
  stubApi({
    'POST /api/v1/auth/refresh': () => (refreshed++ === 0 ? json(200, tokens) : problem(401, 'ERR_INVALID_TOKEN')),
    'GET /api/v1/plans': () => json(200, { items: plans }),
    'POST /api/v1/plans/10/items': () => problem(401, 'ERR_UNAUTHORIZED'),
  })
  const user = userEvent.setup()
  renderAt()
  const dialog = await openPlanModal(user)
  await user.click(await within(dialog).findByRole('button', { name: '추가' }))
  expect(await screen.findByRole('dialog', { name: '로그인이 필요해요' })).toBeInTheDocument()
  expect(screen.queryByRole('dialog', { name: '일정에 추가' })).not.toBeInTheDocument()
})

const SESSION_CHANGED = '세션이 바뀌어 저장하지 못했어요. 다시 시도해 주세요.'
// 요청을 보낸 뒤 세션이 바뀐 것처럼 만든다 — apiFetch 는 이 401 을 refresh · clear 없이 그대로 올린다 (status 는 authenticated 유지).
const staleUnauthorized = () => {
  tokenStore.invalidate()
  return problem(401, 'ERR_UNAUTHORIZED')
}

test('개요의 태그는 벗기고 엔티티는 풀어 텍스트로만 보인다 (요소를 만들지 않는다)', async () => {
  stubApi({ 'GET /api/v1/places/1': () => json(200, detail({ overview: 'A&amp;B<strong>E</strong><img src=x onerror="alert(1)">' })) })
  renderAt()
  const overview = await screen.findByRole('region', { name: '소개' })
  expect(overview.querySelector('p')!.textContent).toBe('A&BE')
  expect(overview.querySelectorAll('img, strong')).toHaveLength(0)
})

test('세션 복원 중 (loading) 에는 [일정에 추가] 를 눌러도 아무것도 열지 않는다', async () => {
  signIn()
  const fetchMock = stubApi({ 'POST /api/v1/auth/refresh': () => new Promise<Response>(() => {}) })
  const user = userEvent.setup()
  renderAt()
  const open = await screen.findByRole('button', { name: '일정에 추가' })
  expect(open).toHaveAttribute('aria-disabled', 'true')
  await user.click(open)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(open).toHaveFocus()
  expect(callsTo(fetchMock, 'GET /api/v1/plans')).toHaveLength(0)
})

test('세션 복원 중 (loading) 에는 [리뷰 작성] 이 아무 모달도 열지 않고, 복원 뒤에는 작성 모달을 연다', async () => {
  signIn()
  let restore!: (r: Response) => void
  stubApi({ 'POST /api/v1/auth/refresh': () => new Promise<Response>((resolve) => (restore = resolve)) })
  const user = userEvent.setup()
  renderAt()
  const write = await screen.findByRole('button', { name: '리뷰 작성' })
  expect(write).toHaveAttribute('aria-disabled', 'true')
  await user.click(write)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(write).toHaveFocus()
  restore(json(200, tokens))
  await waitFor(() => expect(write).toHaveAttribute('aria-disabled', 'false'))
  await user.click(write)
  expect(await screen.findByRole('dialog', { name: '리뷰 작성' })).toBeInTheDocument()
})

test('리뷰 목록 조회가 ERR_PLACE_NOT_FOUND 면 안내 후 S02 로 이동한다', async () => {
  stubApi({ 'GET /api/v1/places/1/reviews': () => problem(404, 'ERR_PLACE_NOT_FOUND') })
  renderAt()
  expect(await screen.findByText('관광지를 찾을 수 없어요.')).toBeInTheDocument()
  await waitFor(() => expect(where()).toBe('/'))
  await waitFor(() => expect(kakao.calls.maps).toBeGreaterThan(0))
})

test('리뷰 등록 중 관광지가 없어지면 (ERR_PLACE_NOT_FOUND) 안내 후 S02 로 이동한다', async () => {
  signIn()
  stubApi({ 'POST /api/v1/places/1/reviews': () => problem(404, 'ERR_PLACE_NOT_FOUND') })
  const user = userEvent.setup()
  renderAt()
  await fillReview(user, 4, '사라진 곳')
  await user.click(screen.getByRole('button', { name: '리뷰 등록' }))
  expect(await screen.findByText('관광지를 찾을 수 없어요.')).toBeInTheDocument()
  await waitFor(() => expect(where()).toBe('/'))
  await waitFor(() => expect(kakao.calls.maps).toBeGreaterThan(0))
})

test('세션이 바뀐 뒤 받은 401 (로그인 상태 유지) 은 로그인 유도 대신 폼에 다시 시도를 안내하고 입력값을 둔다', async () => {
  signIn()
  stubApi({ 'POST /api/v1/places/1/reviews': staleUnauthorized })
  const user = userEvent.setup()
  renderAt()
  await fillReview(user, 3, '옛 세션의 응답')
  await user.click(screen.getByRole('button', { name: '리뷰 등록' }))
  expect(await screen.findByText(SESSION_CHANGED)).toBeInTheDocument()
  expect(screen.queryByRole('dialog', { name: '로그인이 필요해요' })).not.toBeInTheDocument()
  expect(screen.getAllByRole('textbox', { name: '내용' })[0]).toHaveValue('옛 세션의 응답')
  expect(screen.getAllByRole('radio', { name: '3점' })[0]).toBeChecked()
})

test('연속으로 제출해도 리뷰 POST 는 한 번만 나간다', async () => {
  signIn()
  const fetchMock = stubApi({ 'POST /api/v1/places/1/reviews': () => json(201, review(13, ME)) })
  const user = userEvent.setup()
  renderAt()
  await fillReview(user, 4, '한 번만')
  const submit = screen.getByRole('button', { name: '리뷰 등록' })
  fireEvent.click(submit)
  fireEvent.click(submit)
  expect(await screen.findByText('리뷰를 등록했어요.')).toBeInTheDocument()
  expect(callsTo(fetchMock, 'POST /api/v1/places/1/reviews')).toHaveLength(1)
})

async function editMine(user: ReturnType<typeof userEvent.setup>) {
  const mine = await screen.findByText('리뷰 12').then((el) => el.closest('li')!)
  await user.click(within(mine).getByRole('button', { name: '수정' }))
  const text = within(mine).getByRole('textbox', { name: '내용' })
  await user.type(text, ' 추가')
  await user.click(within(mine).getByRole('button', { name: '수정 완료' }))
  return mine
}

test('수정 중 403 ERR_REVIEW_FORBIDDEN: 권한 안내 토스트, 수정 폼을 닫고 목록을 새로 받는다', async () => {
  signIn()
  const fetchMock = stubApi({ 'PATCH /api/v1/reviews/12': () => problem(403, 'ERR_REVIEW_FORBIDDEN') })
  const user = userEvent.setup()
  renderAt()
  const mine = await editMine(user)
  expect(await screen.findByText('이 리뷰를 바꿀 권한이 없어요.')).toBeInTheDocument()
  expect(within(mine).queryByRole('textbox')).not.toBeInTheDocument()
  await waitFor(() => expect(callsTo(fetchMock, 'GET /api/v1/places/1/reviews')).toHaveLength(2))
})

test('수정 중 404 ERR_REVIEW_NOT_FOUND: 안내 토스트를 띄우고 목록을 새로 받는다', async () => {
  signIn()
  const fetchMock = stubApi({ 'PATCH /api/v1/reviews/12': () => problem(404, 'ERR_REVIEW_NOT_FOUND') })
  const user = userEvent.setup()
  renderAt()
  await editMine(user)
  expect(await screen.findByText('이미 삭제된 리뷰예요.')).toBeInTheDocument()
  await waitFor(() => expect(callsTo(fetchMock, 'GET /api/v1/places/1/reviews')).toHaveLength(2))
  expect(where()).toBe('/places/1')
})

test('수정 중 503 ERR_SERVICE_READ_ONLY: 공통 안내 한 번, 수정 중인 내용을 그대로 둔다', async () => {
  signIn()
  stubApi({ 'PATCH /api/v1/reviews/12': () => problem(503, 'ERR_SERVICE_READ_ONLY') })
  const user = userEvent.setup()
  renderAt()
  const mine = await editMine(user)
  expect(await screen.findByText(READ_ONLY_MESSAGE)).toBeInTheDocument()
  expect(screen.getAllByText(READ_ONLY_MESSAGE)).toHaveLength(1)
  expect(within(mine).getByRole('textbox', { name: '내용' })).toHaveValue('리뷰 12 추가')
})

test('삭제 중 503 ERR_SERVICE_READ_ONLY: 공통 안내 한 번, 리뷰는 그대로 남는다', async () => {
  signIn()
  stubApi({ 'DELETE /api/v1/reviews/12': () => problem(503, 'ERR_SERVICE_READ_ONLY') })
  const user = userEvent.setup()
  renderAt()
  const mine = await screen.findByText('리뷰 12').then((el) => el.closest('li')!)
  await user.click(within(mine).getByRole('button', { name: '삭제' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '삭제' }))
  expect(await screen.findByText(READ_ONLY_MESSAGE)).toBeInTheDocument()
  expect(screen.getAllByText(READ_ONLY_MESSAGE)).toHaveLength(1)
  expect(screen.getByText('리뷰 12')).toBeInTheDocument()
})

test('403 뒤 다시 받은 목록에서 기본 일정이 바뀌면 고른 일차를 범위 안 (Day 1) 으로 되돌려 보낸다', async () => {
  signIn()
  let refetched = false
  const fetchMock = stubApi({
    'GET /api/v1/plans': () => {
      const items = refetched ? [plan(30, '하루', '2027-03-01', '2027-03-01')] : [plan(10, '닷새', '2027-01-01', '2027-01-05')]
      refetched = true
      return json(200, { items })
    },
    'POST /api/v1/plans/10/items': () => problem(403, 'ERR_PLAN_FORBIDDEN'),
    'POST /api/v1/plans/30/items': () => json(201, { itemId: 1, dayNo: 1, seq: 1, placeId: 1 }),
  })
  const user = userEvent.setup()
  renderAt()
  const dialog = await openPlanModal(user)
  await user.selectOptions(await within(dialog).findByRole('combobox', { name: '일차' }), '4')
  await user.click(within(dialog).getByRole('button', { name: '추가' }))
  await within(dialog).findByRole('option', { name: /하루/ })
  expect(within(dialog).getByRole('combobox', { name: '일차' })).toHaveValue('1')
  await user.click(within(dialog).getByRole('button', { name: '추가' }))
  expect(await screen.findByText('일정에 추가했어요.')).toBeInTheDocument()
  expect(bodyOf(fetchMock, 'POST /api/v1/plans/30/items')).toEqual({ dayNo: 1, placeId: 1 })
})

test('404 ERR_PLAN_NOT_FOUND: 안내 토스트를 띄우고 일정 목록을 새로 받는다', async () => {
  signIn()
  const fetchMock = stubApi({ 'GET /api/v1/plans': () => json(200, { items: plans }), 'POST /api/v1/plans/10/items': () => problem(404, 'ERR_PLAN_NOT_FOUND') })
  const user = userEvent.setup()
  renderAt()
  const dialog = await openPlanModal(user)
  await user.click(await within(dialog).findByRole('button', { name: '추가' }))
  expect(await screen.findByText('일정을 찾을 수 없어요.')).toBeInTheDocument()
  await waitFor(() => expect(callsTo(fetchMock, 'GET /api/v1/plans')).toHaveLength(2))
})

test('일정 추가 중 세션이 바뀐 뒤 받은 401 은 모달을 닫지 않고 모달 상단에 다시 시도를 안내한다', async () => {
  signIn()
  stubApi({ 'GET /api/v1/plans': () => json(200, { items: plans }), 'POST /api/v1/plans/10/items': staleUnauthorized })
  const user = userEvent.setup()
  renderAt()
  const dialog = await openPlanModal(user)
  await user.selectOptions(await within(dialog).findByRole('combobox', { name: '일차' }), '2')
  await user.click(within(dialog).getByRole('button', { name: '추가' }))
  expect(await within(dialog).findByRole('alert')).toHaveTextContent(SESSION_CHANGED)
  expect(screen.getByRole('dialog', { name: '일정에 추가' })).toBeInTheDocument()
  expect(screen.queryByRole('dialog', { name: '로그인이 필요해요' })).not.toBeInTheDocument()
  // 일차 오류 자리 (select 아래) 가 아니라 본문 상단에 둔다.
  expect(within(dialog).getByRole('combobox', { name: '일차' })).toHaveAttribute('aria-invalid', 'false')
  expect(within(dialog).getByRole('combobox', { name: '일차' })).toHaveValue('2')
})
