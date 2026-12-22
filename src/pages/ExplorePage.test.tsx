import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient } from '@tanstack/react-query'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import App from '../App'
import AppProviders from '../app/AppProviders'
import { tokenStore } from '../auth/tokenStore'
import type { Place } from '../lib/api/endpoints'
import { loadKakaoMap, type KakaoMaps } from '../lib/kakaoMap'

vi.mock('../lib/kakaoMap', () => ({ loadKakaoMap: vi.fn() }))

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const areas = [
  { areaCode: 11, name: '서울', sigungus: [{ sigunguCode: 680, name: '강남구' }] },
  { areaCode: 26, name: '부산', sigungus: [{ sigunguCode: 350, name: '해운대구' }, { sigunguCode: 500, name: '수영구' }] },
]
const place = (placeId: number, title: string, coords: { lat: number; lng: number } | null = { lat: 35.1, lng: 129.1 }): Place => ({
  placeId,
  contentTypeId: 12,
  title,
  addr: `${title} 주소`,
  lat: coords?.lat ?? null,
  lng: coords?.lng ?? null,
  thumbnailUrl: `https://img.test/${placeId}.jpg`,
  avgRating: 4.5,
  reviewCount: 128,
})
const page = (items: Place[], totalCount = items.length, pageNo = 0) => ({ items, page: pageNo, size: 20, totalCount })

// 카카오 SDK 의 최소 가짜 — CustomOverlay 의 content 를 지도 container 에 붙여 DOM 으로 확인한다.
function fakeKakao() {
  const fitted: { lat: number; lng: number }[][] = []
  const calls = { maps: 0, setCenter: 0, relayout: 0 }
  class LatLng {
    lat: number
    lng: number
    constructor(lat: number, lng: number) {
      this.lat = lat
      this.lng = lng
    }
  }
  class LatLngBounds {
    points: LatLng[] = []
    extend(p: LatLng) {
      this.points.push(p)
    }
  }
  class FakeMap {
    el: HTMLElement
    constructor(el: HTMLElement) {
      this.el = el
      calls.maps++
    }
    setCenter() {
      calls.setCenter++
    }
    relayout() {
      calls.relayout++
    }
    setBounds(b: LatLngBounds) {
      fitted.push(b.points.map(({ lat, lng }) => ({ lat, lng })))
    }
  }
  class CustomOverlay {
    content: HTMLElement
    constructor(o: { content: HTMLElement; map?: FakeMap }) {
      this.content = o.content
      if (o.map) this.setMap(o.map)
    }
    setMap(m: FakeMap | null) {
      if (m) m.el.append(this.content)
      else this.content.remove()
    }
    setZIndex() {}
  }
  const maps = { LatLng, LatLngBounds, Map: FakeMap, CustomOverlay, load: (cb: () => void) => cb() }
  return { maps: maps as unknown as KakaoMaps, fitted, calls }
}

function Where() {
  const { pathname, search } = useLocation()
  return <output data-testid="where">{`${pathname}${search}`}</output>
}
function Back() {
  const navigate = useNavigate()
  return <button type="button" onClick={() => void navigate(-1)}>뒤로</button>
}

function renderAt(path: string) {
  return render(
    <AppProviders client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Where />
        <Back />
        <App />
      </MemoryRouter>
    </AppProviders>,
  )
}

type Handler = (url: URL) => Response | Promise<Response>
function stubApi(places: Handler) {
  const fetchMock = vi.fn(async (input: string) => {
    const url = new URL(input, 'http://localhost')
    if (url.pathname === '/api/v1/areas') return json(200, { items: areas })
    if (url.pathname === '/api/v1/places') return places(url)
    return json(404, { code: 'ERR_NOT_FOUND' })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}
const placeCalls = (m: ReturnType<typeof stubApi>) =>
  m.mock.calls.map(([u]) => new URL(u, 'http://localhost')).filter((u) => u.pathname === '/api/v1/places')
const lastPlaceQuery = (m: ReturnType<typeof stubApi>) => Object.fromEntries(placeCalls(m).at(-1)!.searchParams)
const where = () => screen.getByTestId('where').textContent
const list = () => screen.getByRole('region', { name: '관광지 목록' })

// jsdom 에는 ResizeObserver 가 없다 — 콜백을 모아 두고 테스트가 직접 부른다.
const resizeCallbacks: (() => void)[] = []
class FakeResizeObserver {
  callback: () => void
  constructor(callback: () => void) {
    this.callback = callback
  }
  observe() {
    resizeCallbacks.push(this.callback)
  }
  disconnect() {
    resizeCallbacks.splice(resizeCallbacks.indexOf(this.callback), 1)
  }
}

let kakao: ReturnType<typeof fakeKakao>
beforeEach(() => {
  tokenStore.clear()
  kakao = fakeKakao()
  vi.mocked(loadKakaoMap).mockResolvedValue(kakao.maps)
  resizeCallbacks.length = 0
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)
})
afterEach(() => vi.unstubAllGlobals())

test('기본은 서울 · 0페이지 · size 20 으로 조회하고 목록에 썸네일 · 제목 · 주소 · 평점 · 리뷰 수를 보인다', async () => {
  const fetchMock = stubApi(() => json(200, page([place(1, '경복궁')])))
  renderAt('/')
  const link = await within(list()).findByRole('link', { name: /경복궁/ })
  expect(link).toHaveAttribute('href', '/places/1')
  expect(within(link).getByText('경복궁 주소')).toBeInTheDocument()
  expect(link).toHaveTextContent('★ 4.5 (128), 리뷰 128개')
  expect(link.querySelector('img')).toHaveAttribute('src', 'https://img.test/1.jpg')
  expect(lastPlaceQuery(fetchMock)).toEqual({ areaCode: '11', page: '0', size: '20' })
  await userEvent.click(link)
  expect(await screen.findByRole('heading', { name: '여행자 리뷰' })).toBeInTheDocument()
  expect(where()).toBe('/places/1')
})

test('시군구 선택지는 고른 지역에 따라 바뀌고, Enter 로 검색하면 필터가 URL 에 실린다 · 뒤로가기로 되돌아간다', async () => {
  const fetchMock = stubApi(() => json(200, page([place(1, '해운대')])))
  const user = userEvent.setup()
  renderAt('/')
  const area = screen.getByRole('combobox', { name: '지역' })
  await screen.findByRole('option', { name: '부산' })
  expect(within(screen.getByRole('combobox', { name: '시군구' })).getAllByRole('option').map((o) => o.textContent)).toEqual(['전체', '강남구'])
  await user.selectOptions(area, '26')
  expect(within(screen.getByRole('combobox', { name: '시군구' })).getAllByRole('option').map((o) => o.textContent)).toEqual(['전체', '해운대구', '수영구'])
  await user.selectOptions(screen.getByRole('combobox', { name: '시군구' }), '350')
  await user.selectOptions(screen.getByRole('combobox', { name: '유형' }), '12')
  await user.type(screen.getByRole('searchbox', { name: '검색어' }), '해변{Enter}')
  expect(where()).toBe('/?areaCode=26&sigunguCode=350&contentTypeId=12&keyword=%ED%95%B4%EB%B3%80')
  await vi.waitFor(() =>
    expect(lastPlaceQuery(fetchMock)).toEqual({ areaCode: '26', sigunguCode: '350', contentTypeId: '12', keyword: '해변', page: '0', size: '20' }),
  )
  await user.click(screen.getByRole('button', { name: '뒤로' }))
  expect(where()).toBe('/')
  expect(screen.getByRole('searchbox', { name: '검색어' })).toHaveValue('')
  expect(screen.getByRole('combobox', { name: '지역' })).toHaveValue('11')
})

test('새로고침 (URL 로 진입) 하면 필터 · 페이지를 URL 에서 복원해 조회한다', async () => {
  const fetchMock = stubApi(() => json(200, page([place(1, '해운대')], 57, 1)))
  renderAt('/?areaCode=26&sigunguCode=350&contentTypeId=12&keyword=해변&page=1')
  await within(list()).findByRole('link', { name: /해운대/ })
  expect(lastPlaceQuery(fetchMock)).toEqual({ areaCode: '26', sigunguCode: '350', contentTypeId: '12', keyword: '해변', page: '1', size: '20' })
  expect(screen.getByRole('combobox', { name: '지역' })).toHaveValue('26')
  expect(screen.getByRole('combobox', { name: '시군구' })).toHaveValue('350')
  expect(screen.getByRole('combobox', { name: '유형' })).toHaveValue('12')
  expect(screen.getByRole('searchbox', { name: '검색어' })).toHaveValue('해변')
  expect(within(screen.getByRole('navigation', { name: '페이지 탐색' })).getByRole('button', { name: '2 페이지' })).toHaveAttribute('aria-current', 'page')
})

test.each(['목록', '지도'])('%s에서 연 상세의 탐색 링크가 필터와 페이지를 유지한다', async (source) => {
  const user = userEvent.setup()
  const item = place(1, '해운대')
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/v1/areas') return json(200, { items: areas })
    if (url === '/api/v1/places/1') return json(200, { ...item, overview: null })
    if (url.includes('/reviews')) return json(200, page([]))
    return json(200, page([item], 40, 1))
  }))
  const path = '/?areaCode=26&sigunguCode=350&page=1'
  renderAt(path)
  const link = await within(list()).findByRole('link', { name: /해운대/ })
  if (source === '지도') {
    const mapButton = screen.getByRole('button', { name: '지도' })
    await user.click(mapButton)
    expect(mapButton).toHaveAttribute('aria-pressed', 'true')
    await user.click(await screen.findByRole('button', { name: '해운대 지도 마커' }))
    await user.click(screen.getByRole('link', { name: '상세 보기' }))
  } else {
    await user.click(link)
  }
  await user.click(await screen.findByRole('link', { name: /여행지 탐색/ }))
  expect(where()).toBe(path)
  expect(await screen.findByRole('button', { name: '2 페이지' })).toHaveAttribute('aria-current', 'page')
})

test('페이지네이션은 1부터 보이고 API · URL 의 page 는 0부터 보낸다', async () => {
  const fetchMock = stubApi((url) => json(200, page([place(Number(url.searchParams.get('page')) + 1, '장소')], 57)))
  renderAt('/')
  const nav = await screen.findByRole('navigation', { name: '페이지 탐색' })
  expect(within(nav).getByRole('button', { name: '1 페이지' })).toHaveAttribute('aria-current', 'page')
  expect(within(nav).getAllByRole('button')).toHaveLength(5) // 이전 · 1 2 3 · 다음
  expect(within(nav).getByRole('button', { name: '이전 페이지' })).toBeDisabled()
  const next = within(nav).getByRole('button', { name: '다음 페이지' })
  await userEvent.click(next)
  expect(where()).toBe('/?areaCode=11&page=1')
  await screen.findByRole('navigation', { name: '페이지 탐색' })
  expect(within(screen.getByRole('navigation', { name: '페이지 탐색' })).getByRole('button', { name: '2 페이지' })).toHaveAttribute('aria-current', 'page')
  await within(list()).findByRole('link', { name: /장소/ })
  // 로딩 중에도 Pagination 이 남아 누른 버튼의 포커스가 body 로 사라지지 않는다.
  expect(screen.getByRole('button', { name: '다음 페이지' })).toBe(next)
  expect(next).toHaveFocus()
  expect(lastPlaceQuery(fetchMock).page).toBe('1')
  await userEvent.click(screen.getByRole('button', { name: '다음 페이지' }))
  await vi.waitFor(() => expect(within(screen.getByRole('navigation', { name: '페이지 탐색' })).getByRole('button', { name: '3 페이지' })).toHaveAttribute('aria-current', 'page'))
  expect(screen.getByRole('button', { name: '다음 페이지' })).toBeDisabled()
})

test('결과 제목: 불러오는 중에는 개수를 그리지 않고, 지역 목록을 못 받으면 "여행지" 만 쓴다', async () => {
  let release: (r: Response) => void = () => {}
  const fetchMock = vi.fn(async (input: string) => {
    const url = new URL(input, 'http://localhost')
    if (url.pathname === '/api/v1/areas') return json(500, { code: 'ERR_INTERNAL' })
    return new Promise<Response>((r) => (release = r))
  })
  vi.stubGlobal('fetch', fetchMock)
  renderAt('/')
  expect(await screen.findByRole('heading', { name: '여행지' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: '여행지의 여행지' })).not.toBeInTheDocument()
  expect(screen.queryByText(/개 장소/)).not.toBeInTheDocument()
  expect(screen.getByText('지도에서 선택')).toBeInTheDocument()
  await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u).startsWith('/api/v1/places'))).toBe(true))
  release(json(200, page([place(1, '경복궁')])))
  expect(await screen.findByText('1개 장소 · 지도에서 선택')).toBeInTheDocument()
})

test('로딩 중에는 목록을 스켈레톤으로 바꾸고 [검색] 을 막으며 지도 마커는 유지한다', async () => {
  let release: (r: Response) => void = () => {}
  const fetchMock = stubApi((url) =>
    url.searchParams.get('keyword') ? new Promise<Response>((r) => (release = r)) : json(200, page([place(1, '경복궁')])),
  )
  const user = userEvent.setup()
  renderAt('/')
  expect(await screen.findByRole('button', { name: '경복궁 지도 마커' })).toBeInTheDocument()
  await user.type(screen.getByRole('searchbox', { name: '검색어' }), '궁{Enter}')
  expect(await within(list()).findByText('불러오는 중')).toBeInTheDocument()
  expect(within(list()).queryByRole('link')).not.toBeInTheDocument()
  const submit = screen.getByRole('button', { name: '장소 검색' })
  expect(submit).toHaveAttribute('aria-disabled', 'true')
  expect(screen.getByRole('searchbox', { name: '검색어' })).toHaveFocus()
  const sent = placeCalls(fetchMock).length
  await user.type(screen.getByRole('searchbox', { name: '검색어' }), '{Enter}')
  await user.click(submit)
  expect(submit).toHaveFocus()
  expect(placeCalls(fetchMock)).toHaveLength(sent) // 로딩 중 제출은 무시한다
  expect(screen.getByRole('button', { name: '경복궁 지도 마커' })).toBeInTheDocument()
  release(json(200, page([place(2, '창덕궁')])))
  expect(await within(list()).findByRole('link', { name: /창덕궁/ })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '장소 검색' })).toHaveAttribute('aria-disabled', 'false')
  expect(screen.queryByRole('button', { name: '경복궁 지도 마커' })).not.toBeInTheDocument()
})

test('결과가 없으면 빈 상태 안내를 보인다', async () => {
  stubApi(() => json(200, page([])))
  renderAt('/')
  expect(await within(list()).findByText('조건에 맞는 관광지가 없어요.')).toBeInTheDocument()
  expect(screen.queryByRole('navigation', { name: '페이지 탐색' })).not.toBeInTheDocument()
})

test('400 ERR_INVALID_FILTER 는 필터 영역 아래에 경고로 보이고 상단 오류 안내는 띄우지 않는다', async () => {
  stubApi(() => json(400, { code: 'ERR_INVALID_FILTER', detail: '지원하지 않는 콘텐츠 유형입니다.' }))
  renderAt('/?contentTypeId=12')
  const warning = await screen.findByRole('alert')
  expect(warning).toHaveTextContent('지원하지 않는 콘텐츠 유형입니다.')
  expect(screen.getByRole('search').nextElementSibling).toBe(warning)
  expect(screen.queryByText('관광지를 불러오지 못했어요.')).not.toBeInTheDocument()
})

test('5xx 는 상단 오류 안내와 [다시 시도] 를 띄우고, 다시 시도하면 목록을 보인다', async () => {
  const fetchMock = stubApi(() => json(503, { code: 'ERR_INTERNAL' }))
  renderAt('/')
  const banner = await screen.findByRole('alert')
  expect(banner).toHaveTextContent('관광지를 불러오지 못했어요.')
  expect(banner.compareDocumentPosition(screen.getByRole('search')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  fetchMock.mockImplementation(async (input: string) =>
    input.startsWith('/api/v1/areas') ? json(200, { items: areas }) : json(200, page([place(1, '경복궁')])))
  await userEvent.click(within(banner).getByRole('button', { name: '다시 시도' }))
  expect(await within(list()).findByRole('link', { name: /경복궁/ })).toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(where()).toBe('/')
})

test('좌표가 있는 항목만 마커로 그려 범위를 맞추고, 목록 hover · focus 로 마커를 강조하며 마커 클릭으로 요약 카드를 연다', async () => {
  stubApi(() =>
    json(200, page([place(1, '해운대', { lat: 35.15, lng: 129.16 }), place(2, '좌표없음', null), place(3, '광안리', { lat: 35.15, lng: 129.11 })])),
  )
  renderAt('/')
  const map = screen.getByRole('region', { name: '관광지 지도' })
  const haeundae = await within(map).findByRole('button', { name: '해운대 지도 마커' })
  expect(within(map).getAllByRole('button', { name: /지도 마커/ })).toHaveLength(2)
  expect(haeundae).toHaveTextContent('1')
  expect(within(map).getByRole('button', { name: '광안리 지도 마커' })).toHaveTextContent('3')
  expect(within(list()).getByRole('link', { name: /좌표없음/ })).toBeInTheDocument()
  expect(kakao.fitted.at(-1)).toEqual([{ lat: 35.15, lng: 129.16 }, { lat: 35.15, lng: 129.11 }])

  const item = within(list()).getByRole('link', { name: /해운대/ })
  fireEvent.mouseEnter(item)
  expect(haeundae).toHaveClass('is-active')
  fireEvent.mouseLeave(item)
  expect(haeundae).not.toHaveClass('is-active')
  fireEvent.focus(item)
  expect(haeundae).toHaveClass('is-active')
  fireEvent.blur(item)

  await userEvent.click(haeundae)
  const card = screen.getByRole('dialog', { name: '해운대 요약' })
  expect(card).toHaveTextContent('해운대 주소')
  expect(card).toHaveTextContent('★ 4.5 (128)')
  expect(within(card).getByRole('link', { name: '상세 보기' })).toHaveAttribute('href', '/places/1')
  expect(card).toHaveFocus()
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(haeundae).toHaveFocus()
})

test('지도를 불러오지 못하면 (키 없음 · SDK 실패) 지도 자리에 안내를 띄우고 목록과 필터는 그대로 동작한다', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.mocked(loadKakaoMap).mockRejectedValue(new Error('VITE_KAKAO_MAP_APP_KEY is not set'))
  const fetchMock = stubApi((url) => json(200, page([place(1, url.searchParams.get('keyword') ? '광장시장' : '경복궁')])))
  renderAt('/')
  expect(await screen.findByText('지도를 불러올 수 없어요 — 목록은 그대로 쓸 수 있어요.')).toBeInTheDocument()
  expect(await within(list()).findByRole('link', { name: /경복궁/ })).toBeInTheDocument()
  await userEvent.type(screen.getByRole('searchbox', { name: '검색어' }), '시장{Enter}')
  expect(await within(list()).findByRole('link', { name: /광장시장/ })).toBeInTheDocument()
  expect(lastPlaceQuery(fetchMock).keyword).toBe('시장')
})

test('URL 의 선택지에 없는 값 (유형 · 지역 · 다른 지역의 시군구 · 정수 아닌 표기) 은 버리고 표시값과 같은 조건으로 조회한다', async () => {
  const fetchMock = stubApi(() => json(200, page([place(1, '해운대')])))
  let view = renderAt('/?areaCode=26&sigunguCode=680&contentTypeId=99')
  await within(list()).findByRole('link', { name: /해운대/ })
  expect(placeCalls(fetchMock)).toHaveLength(1) // 판정 전 값으로 먼저 보내지 않는다
  expect(lastPlaceQuery(fetchMock)).toEqual({ areaCode: '26', page: '0', size: '20' })
  expect(screen.getByRole('combobox', { name: '지역' })).toHaveValue('26')
  expect(screen.getByRole('combobox', { name: '시군구' })).toHaveValue('')
  expect(screen.getByRole('combobox', { name: '유형' })).toHaveValue('')
  view.unmount()
  view = renderAt('/?areaCode=0x1A&page=1e21')
  await within(list()).findByRole('link', { name: /해운대/ })
  expect(lastPlaceQuery(fetchMock)).toEqual({ areaCode: '11', page: '0', size: '20' })
  expect(screen.getByRole('combobox', { name: '지역' })).toHaveValue('11')
  view.unmount()
  renderAt('/?areaCode=77&sigunguCode=680')
  await within(list()).findByRole('link', { name: /해운대/ })
  expect(lastPlaceQuery(fetchMock)).toEqual({ areaCode: '11', page: '0', size: '20' }) // 강남구 680 은 서울 소속이지만 지역이 버려지면 함께 버린다
})

test('50자를 넘는 검색어는 그대로 보내 서버의 400 ERR_INVALID_FILTER 를 필터 경고로 보인다', async () => {
  const long = '가'.repeat(51)
  const fetchMock = stubApi((url) =>
    (url.searchParams.get('keyword') ?? '').length > 50
      ? json(400, { code: 'ERR_INVALID_FILTER', detail: '검색어는 50자 이하여야 합니다.' })
      : json(200, page([])))
  renderAt(`/?keyword=${long}`)
  expect(await screen.findByRole('alert')).toHaveTextContent('검색어는 50자 이하여야 합니다.')
  expect(lastPlaceQuery(fetchMock).keyword).toBe(long)
})

test('범위를 넘는 page 면 결과 없음 대신 안내와 [첫 페이지로] 를 보인다', async () => {
  stubApi((url) => json(200, url.searchParams.get('page') === '0' ? page([place(1, '경복궁')], 57) : page([], 57, 9)))
  renderAt('/?page=9')
  expect(await within(list()).findByText('이 페이지에는 결과가 없어요')).toBeInTheDocument()
  expect(within(list()).queryByText('조건에 맞는 관광지가 없어요.')).not.toBeInTheDocument()
  await userEvent.click(within(list()).getByRole('button', { name: '첫 페이지로' }))
  expect(where()).toBe('/?areaCode=11')
  expect(await within(list()).findByRole('link', { name: /경복궁/ })).toBeInTheDocument()
})

test('평점이 없으면 "평점 없음" 으로 보인다', async () => {
  stubApi(() => json(200, page([{ ...place(1, '새 장소'), avgRating: null, reviewCount: 0 }])))
  renderAt('/')
  expect(await within(list()).findByRole('link', { name: /새 장소/ })).toHaveTextContent('평점 없음 (0), 리뷰 0개')
})

test('지도 컨테이너 크기가 바뀌면 relayout 하고, 언마운트하면 observer 를 해제한다', async () => {
  stubApi(() => json(200, page([place(1, '해운대')])))
  const { unmount } = renderAt('/')
  await screen.findByRole('button', { name: '해운대 지도 마커' })
  expect(resizeCallbacks).toHaveLength(1)
  resizeCallbacks[0]()
  expect(kakao.calls.relayout).toBe(1)
  unmount()
  expect(resizeCallbacks).toHaveLength(0)
})

test('지도 너비가 달라지면 모든 마커가 보이도록 범위를 다시 맞춘다', async () => {
  stubApi(() => json(200, page([place(1, '해운대'), place(2, '광안리', { lat: 35.15, lng: 129.11 })])))
  renderAt('/')
  const marker = await screen.findByRole('button', { name: '해운대 지도 마커' })
  expect(kakao.fitted).toHaveLength(1)
  Object.defineProperty(marker.parentElement, 'clientWidth', { value: 340 })
  resizeCallbacks[0]()
  resizeCallbacks[0]()
  expect(kakao.fitted).toHaveLength(2)
  expect(kakao.fitted[1]).toEqual(kakao.fitted[0])
})

test('마커가 하나면 범위 대신 중심만 옮긴다', async () => {
  stubApi(() => json(200, page([place(1, '해운대'), place(2, '좌표없음', null)])))
  renderAt('/')
  await screen.findByRole('button', { name: '해운대 지도 마커' })
  expect(kakao.calls.setCenter).toBe(1)
  expect(kakao.fitted).toHaveLength(0)
})

test('언마운트 뒤에 SDK 가 준비되면 지도를 만들지 않는다', async () => {
  let ready: (m: KakaoMaps) => void = () => {}
  vi.mocked(loadKakaoMap).mockReturnValue(new Promise((r) => (ready = r)))
  stubApi(() => json(200, page([])))
  const { unmount } = renderAt('/')
  await within(list()).findByText('조건에 맞는 관광지가 없어요.')
  unmount()
  ready(kakao.maps)
  await new Promise((r) => setTimeout(r, 0))
  expect(kakao.calls.maps).toBe(0)
})

test('선택한 관광지가 다른 페이지로 사라졌다가 돌아와도 카드는 다시 열리지 않고 포커스도 가져가지 않는다', async () => {
  stubApi((url) => json(200, page([place(Number(url.searchParams.get('page')) + 1, `장소${Number(url.searchParams.get('page')) + 1}`)], 57)))
  renderAt('/')
  await userEvent.click(await screen.findByRole('button', { name: '장소1 지도 마커' }))
  expect(screen.getByRole('dialog', { name: '장소1 요약' })).toHaveFocus()
  await userEvent.click(screen.getByRole('button', { name: '다음 페이지' }))
  await within(list()).findByRole('link', { name: /장소2/ })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: '이전 페이지' }))
  await within(list()).findByRole('link', { name: /장소1/ })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  // 첫 페이지에서는 [이전 페이지] 가 비활성화되어 포커스가 남는지는 시점에 따라 갈린다 — 카드가 포커스를 가져가지 않았는지만 본다.
  expect(screen.getByRole('region', { name: '관광지 지도' }).querySelector('.explore-map-canvas')).not.toHaveFocus()
})

test('카드 안에 포커스가 있는 채로 그 관광지가 목록에서 사라지면 포커스를 지도로 옮긴다', async () => {
  stubApi((url) => json(200, page([place(url.searchParams.get('keyword') ? 2 : 1, url.searchParams.get('keyword') ? '광안리' : '해운대')])))
  renderAt('/')
  await userEvent.click(await screen.findByRole('button', { name: '해운대 지도 마커' }))
  expect(screen.getByRole('dialog', { name: '해운대 요약' })).toHaveFocus()
  // fireEvent 는 포커스를 옮기지 않는다 — 카드에 포커스를 둔 채로 목록을 바꾼다.
  fireEvent.change(screen.getByRole('searchbox', { name: '검색어' }), { target: { value: '바다' } })
  fireEvent.submit(screen.getByRole('search'))
  await within(list()).findByRole('link', { name: /광안리/ })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('region', { name: '관광지 지도' }).querySelector('.explore-map-canvas')).toHaveFocus()
})
