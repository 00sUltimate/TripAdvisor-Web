import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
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
    }
    setCenter() {}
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
  return { maps: maps as unknown as KakaoMaps, fitted }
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
  render(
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

let kakao: ReturnType<typeof fakeKakao>
beforeEach(() => {
  tokenStore.clear()
  kakao = fakeKakao()
  vi.mocked(loadKakaoMap).mockResolvedValue(kakao.maps)
})
afterEach(() => vi.unstubAllGlobals())

test('기본은 서울 · 0페이지 · size 20 으로 조회하고 목록에 썸네일 · 제목 · 주소 · 평점 · 리뷰 수를 보인다', async () => {
  const fetchMock = stubApi(() => json(200, page([place(1, '경복궁')])))
  renderAt('/')
  const link = await within(list()).findByRole('link', { name: /경복궁/ })
  expect(link).toHaveAttribute('href', '/places/1')
  expect(within(link).getByText('경복궁 주소')).toBeInTheDocument()
  expect(within(link).getByText('★4.5 (128)')).toBeInTheDocument()
  expect(link.querySelector('img')).toHaveAttribute('src', 'https://img.test/1.jpg')
  expect(lastPlaceQuery(fetchMock)).toEqual({ areaCode: '11', page: '0', size: '20' })
  await userEvent.click(link)
  expect(await screen.findByRole('heading', { name: '관광지 상세' })).toBeInTheDocument()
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
  expect(screen.getByRole('navigation', { name: '페이지 탐색' })).toHaveTextContent('2 / 3')
})

test('페이지네이션은 1부터 보이고 API · URL 의 page 는 0부터 보낸다', async () => {
  const fetchMock = stubApi((url) => json(200, page([place(Number(url.searchParams.get('page')) + 1, '장소')], 57)))
  renderAt('/')
  const nav = await screen.findByRole('navigation', { name: '페이지 탐색' })
  expect(nav).toHaveTextContent('1 / 3')
  expect(within(nav).getByRole('button', { name: '이전 페이지' })).toBeDisabled()
  await userEvent.click(within(nav).getByRole('button', { name: '다음 페이지' }))
  expect(where()).toBe('/?areaCode=11&page=1')
  expect(await screen.findByRole('navigation', { name: '페이지 탐색' })).toHaveTextContent('2 / 3')
  expect(lastPlaceQuery(fetchMock).page).toBe('1')
  await userEvent.click(screen.getByRole('button', { name: '다음 페이지' }))
  await vi.waitFor(() => expect(screen.getByRole('navigation', { name: '페이지 탐색' })).toHaveTextContent('3 / 3'))
  expect(screen.getByRole('button', { name: '다음 페이지' })).toBeDisabled()
})

test('로딩 중에는 목록을 스켈레톤으로 바꾸고 [검색] 을 막으며 지도 마커는 유지한다', async () => {
  let release: (r: Response) => void = () => {}
  stubApi((url) =>
    url.searchParams.get('keyword') ? new Promise<Response>((r) => (release = r)) : json(200, page([place(1, '경복궁')])),
  )
  const user = userEvent.setup()
  renderAt('/')
  expect(await screen.findByRole('button', { name: '경복궁 지도 마커' })).toBeInTheDocument()
  await user.type(screen.getByRole('searchbox', { name: '검색어' }), '궁{Enter}')
  expect(await within(list()).findByText('불러오는 중')).toBeInTheDocument()
  expect(within(list()).queryByRole('link')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: '검색' })).toBeDisabled()
  expect(screen.getByRole('button', { name: '경복궁 지도 마커' })).toBeInTheDocument()
  release(json(200, page([place(2, '창덕궁')])))
  expect(await within(list()).findByRole('link', { name: /창덕궁/ })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '검색' })).toBeEnabled()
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
  renderAt('/?contentTypeId=99')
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
  expect(card).toHaveTextContent('★4.5 (128)')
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
