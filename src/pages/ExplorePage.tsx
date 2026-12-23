import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useCallback, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { PlaceMap, PlaceRating } from '../features/places/PlaceMap'
import { ApiError, describeApiError } from '../lib/api/client'
import { CONTENT_TYPES, PLACE_PAGE_SIZE, fetchAreas, fetchPlaces, type Area, type PlaceQuery } from '../lib/api/endpoints'
import { Button, Select, TextField } from '../ui/controls'
import { EmptyState, ErrorBanner, Pagination, Skeleton } from '../ui/feedback'
import { Icon } from '../ui/Icon'

// 서울 — WAS 의 areaCode 기본값 (법정동 시도 코드).
const DEFAULT_AREA_CODE = 11
const KEYWORD_MAX = 50
const SKELETON_ROWS = 4

// 0x1A · 1e21 같은 표기는 Number() 로는 정수지만 URL 값으로는 받지 않는다.
const toInt = (v: string | null) => (v && /^\d{1,9}$/.test(v) ? Number(v) : undefined)

// URL 이 필터 · 페이지의 단일 출처다 (새로고침 · 뒤로가기에서 그대로 복원된다). page 는 API 와 같이 0부터 센다.
// 선택지에 없는 값은 버린다 — select 표시값과 실제 조회 조건이 어긋나지 않게. areas 를 못 받았으면 지역 · 시군구는 그대로 둔다.
function readQuery(params: URLSearchParams, areas: Area[] | undefined): PlaceQuery {
  const rawArea = toInt(params.get('areaCode')) ?? DEFAULT_AREA_CODE
  const area = areas?.find((a) => a.areaCode === rawArea)
  const sigunguCode = toInt(params.get('sigunguCode'))
  const contentTypeId = toInt(params.get('contentTypeId'))
  return {
    areaCode: !areas || area ? rawArea : DEFAULT_AREA_CODE,
    sigunguCode: !areas || area?.sigungus.some((s) => s.sigunguCode === sigunguCode) ? sigunguCode : undefined,
    contentTypeId: CONTENT_TYPES.some(([id]) => id === contentTypeId) ? contentTypeId : undefined,
    keyword: params.get('keyword') ?? undefined,
    page: toInt(params.get('page')) ?? 0,
  }
}

function toParams(query: PlaceQuery) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== '') params.set(key, String(value))
  if (query.page === 0) params.delete('page')
  return params
}

function ExploreIntro() {
  return (
    <header className="explore-intro">
      <div>
        <h1>다음 여행지를<br /> 발견해 보세요</h1>
        <p>지도에서 찾은 장소를 내 일정에 담아보세요.</p>
      </div>
    </header>
  )
}

export default function ExplorePage() {
  const [params, setParams] = useSearchParams()
  const [activeId, setActiveId] = useState<number | null>(null)
  const [view, setView] = useState<'list' | 'map'>('list')
  const [mapFailed, setMapFailed] = useState(false)
  const onMapFailure = useCallback(() => setMapFailed(true), [])
  const areas = useQuery({ queryKey: ['areas'], queryFn: fetchAreas })
  const query = readQuery(params, areas.data)
  // 새 조건을 받는 동안 이전 결과를 지도에 남겨 둔다 (로딩 중 마커 유지).
  // 지역 선택지로 URL 값을 판정한 뒤에 조회한다 — 판정 전 값으로 한 번 더 보내지 않게.
  const places = useQuery({
    queryKey: ['places', query],
    queryFn: ({ signal }) => fetchPlaces(query, signal),
    placeholderData: keepPreviousData,
    enabled: !areas.isPending,
  })
  const data = places.data
  const loading = places.isPending || places.isPlaceholderData || (places.isError && places.isFetching)
  const error = places.error
  const filterError = error instanceof ApiError && error.status === 400 && error.code === 'ERR_INVALID_FILTER' ? error : null
  const search = (next: PlaceQuery) => setParams(toParams(next))
  const areaName = areas.data?.find((area) => area.areaCode === query.areaCode)?.name
  const hasPins = !mapFailed && data?.items.some((place) => place.lat !== null && place.lng !== null)
  const resultCount = data && !loading ? `${data.totalCount}개 장소` : ''

  return (
    <div className="explore">
      <ExploreIntro />
      {error && !filterError && (
        <ErrorBanner title="관광지를 불러오지 못했어요." description={describeApiError(error)} onRetry={() => void places.refetch()} />
      )}
      {areas.isError && <ErrorBanner title="지역 목록을 불러오지 못했어요." onRetry={() => void areas.refetch()} />}
      <FilterForm query={query} areas={areas.data ?? []} loading={loading} onSearch={search} />
      {filterError && (
        <p className="explore-filter-warning" role="alert">
          {filterError.detail ?? '검색 조건을 확인해 주세요.'}
        </p>
      )}
      <div className="explore-results" data-view={hasPins ? view : 'list'}>
        <div className="explore-results-heading">
          <h2>{areaName ? `${areaName}의 여행지` : '여행지'}</h2>
          <p>{[resultCount, !mapFailed && (loading || hasPins) && '지도에서 선택'].filter(Boolean).join(' · ')}</p>
          {hasPins && (
            <div className="explore-switch" role="group" aria-label="검색 결과 보기">
              <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}><Icon name="list" />목록</button>
              <button type="button" aria-pressed={view === 'map'} onClick={() => setView('map')}><Icon name="map" />지도</button>
            </div>
          )}
        </div>
        {mapFailed ? (
          <section className="explore-map" aria-label="관광지 지도">
            <p className="explore-map-fallback" role="status">지도를 불러올 수 없어요 — 목록은 그대로 쓸 수 있어요.</p>
          </section>
        ) : (
          <PlaceMap places={data?.items ?? []} activeId={activeId} onFailure={onMapFailure} />
        )}
        <section className="explore-list" aria-label="관광지 목록" aria-busy={loading}>
          <div className="explore-list-heading"><h2>검색 결과</h2><p>{areaName ?? '여행지'} · {CONTENT_TYPES.find(([id]) => id === query.contentTypeId)?.[1] ?? '전체'}</p></div>
          {loading ? (
            <div role="status">
              <span className="sr-only">불러오는 중</span>
              {Array.from({ length: SKELETON_ROWS }, (_, i) => (
                <Skeleton key={i} className="explore-skeleton" height="96px" />
              ))}
            </div>
          ) : !data ? null : data.items.length > 0 ? (
            <ul>
              {data.items.map((place, index) => (
                <li key={place.placeId}>
                  <Link
                    to={`/places/${place.placeId}`}
                    state={{ exploreSearch: params.toString() }}
                    className={`explore-place${activeId === place.placeId ? ' is-active' : ''}`}
                    onMouseEnter={() => setActiveId(place.placeId)}
                    onMouseLeave={() => setActiveId(null)}
                    onFocus={() => setActiveId(place.placeId)}
                    onBlur={() => setActiveId(null)}
                  >
                    <span className="explore-thumb" aria-hidden="true">
                      <Icon name="pin" width="26" height="26" />
                      {place.thumbnailUrl && <img src={place.thumbnailUrl} alt="" loading="lazy" onError={(event) => { event.currentTarget.hidden = true }} />}
                      {place.lat !== null && place.lng !== null && <b>{index + 1}</b>}
                    </span>
                    <span className="explore-place-body">
                      <span className="explore-place-category">{CONTENT_TYPES.find(([id]) => id === place.contentTypeId)?.[1] ?? '여행지'}</span>
                      <strong>{place.title}</strong>
                      <span>{place.addr ?? '주소 정보 없음'}</span>
                      <PlaceRating place={place} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : data.totalCount > 0 ? (
            <EmptyState
              title="이 페이지에는 결과가 없어요"
              action={<Button variant="secondary" onClick={() => search({ ...query, page: 0 })}>첫 페이지로</Button>}
            />
          ) : (
            <EmptyState title="조건에 맞는 관광지가 없어요." description="다른 지역이나 검색어로 다시 찾아보세요." />
          )}
          {/* 로딩 중에도 언마운트하지 않아야 누른 페이지 버튼의 포커스가 남는다. 그동안 누른 것은 무시한다.
              Pagination 은 1부터, API · URL 은 0부터 센다. */}
          {data && data.items.length > 0 && (
            <Pagination
              page={query.page + 1}
              totalPages={Math.ceil(data.totalCount / PLACE_PAGE_SIZE)}
              onPageChange={(page) => {
                if (!loading) search({ ...query, page: page - 1 })
              }}
            />
          )}
        </section>
      </div>
    </div>
  )
}

function FilterForm({ query, areas, loading, onSearch }: { query: PlaceQuery; areas: Area[]; loading: boolean; onSearch: (q: PlaceQuery) => void }) {
  const [draft, setDraft] = useState(query)
  // 뒤로가기 등으로 URL 이 바뀌면 입력 중인 값을 URL 값으로 되돌린다 (렌더 중 동기화 — React 권장 패턴).
  const queryKey = toParams(query).toString()
  const [syncedKey, setSyncedKey] = useState(queryKey)
  if (syncedKey !== queryKey) {
    setSyncedKey(queryKey)
    setDraft(query)
  }
  const sigungus = areas.find((a) => a.areaCode === draft.areaCode)?.sigungus ?? []
  const optionalInt = (v: string) => (v ? Number(v) : undefined)

  return (
    <form
      className="explore-filters"
      role="search"
      onSubmit={(e) => {
        e.preventDefault()
        if (!loading) onSearch({ ...draft, page: 0 })
      }}
    >
      <Select label="지역" value={draft.areaCode} onChange={(e) => setDraft({ ...draft, areaCode: Number(e.target.value), sigunguCode: undefined })}>
        {areas.map((a) => (
          <option key={a.areaCode} value={a.areaCode}>
            {a.name}
          </option>
        ))}
      </Select>
      <Select label="시군구" value={draft.sigunguCode ?? ''} onChange={(e) => setDraft({ ...draft, sigunguCode: optionalInt(e.target.value) })}>
        <option value="">전체</option>
        {sigungus.map((s) => (
          <option key={s.sigunguCode} value={s.sigunguCode}>
            {s.name}
          </option>
        ))}
      </Select>
      <Select label="유형" value={draft.contentTypeId ?? ''} onChange={(e) => setDraft({ ...draft, contentTypeId: optionalInt(e.target.value) })}>
        <option value="">전체</option>
        {CONTENT_TYPES.map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </Select>
      <TextField
        label="검색어"
        type="search"
        maxLength={KEYWORD_MAX}
        placeholder="어디로 떠나고 싶나요?"
        value={draft.keyword ?? ''}
        onChange={(e) => setDraft({ ...draft, keyword: e.target.value })}
      />
      {/* disabled 로 하면 Enter · 클릭 직후 포커스가 사라진다 — aria-disabled 로 막고 제출은 위에서 무시한다. */}
      <Button type="submit" aria-disabled={loading}>
        <Icon name="search" />장소 검색
      </Button>
    </form>
  )
}
