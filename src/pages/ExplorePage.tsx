import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { PlaceMap, PlaceRating } from '../features/places/PlaceMap'
import { ApiError, describeApiError } from '../lib/api/client'
import { CONTENT_TYPES, PLACE_PAGE_SIZE, fetchAreas, fetchPlaces, type Area, type PlaceQuery } from '../lib/api/endpoints'
import { Button, Select, TextField } from '../ui/controls'
import { EmptyState, ErrorBanner, Pagination, Skeleton } from '../ui/feedback'

// 서울 — WAS 의 areaCode 기본값 (법정동 시도 코드).
const DEFAULT_AREA_CODE = 11
const KEYWORD_MAX = 50
const SKELETON_ROWS = 4

const toInt = (v: string | null) => {
  const n = v ? Number(v) : NaN
  return Number.isInteger(n) ? n : undefined
}

// URL 이 필터 · 페이지의 단일 출처다 (새로고침 · 뒤로가기에서 그대로 복원된다). page 는 API 와 같이 0부터 센다.
function readQuery(params: URLSearchParams): PlaceQuery {
  return {
    areaCode: toInt(params.get('areaCode')) ?? DEFAULT_AREA_CODE,
    sigunguCode: toInt(params.get('sigunguCode')),
    contentTypeId: toInt(params.get('contentTypeId')),
    keyword: params.get('keyword') ?? undefined,
    page: Math.max(0, toInt(params.get('page')) ?? 0),
  }
}

function toParams(query: PlaceQuery) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== '') params.set(key, String(value))
  if (query.page === 0) params.delete('page')
  return params
}

export default function ExplorePage() {
  const [params, setParams] = useSearchParams()
  const query = readQuery(params)
  const [activeId, setActiveId] = useState<number | null>(null)
  const areas = useQuery({ queryKey: ['areas'], queryFn: fetchAreas })
  // 새 조건을 받는 동안 이전 결과를 지도에 남겨 둔다 (로딩 중 마커 유지).
  const places = useQuery({
    queryKey: ['places', query],
    queryFn: ({ signal }) => fetchPlaces(query, signal),
    placeholderData: keepPreviousData,
  })
  const loading = places.isPending || places.isPlaceholderData || (places.isError && places.isFetching)
  const error = places.error
  const filterError = error instanceof ApiError && error.status === 400 && error.code === 'ERR_INVALID_FILTER' ? error : null
  const search = (next: PlaceQuery) => setParams(toParams(next))

  return (
    <div className="explore">
      <div className="explore-intro">
        <h1>다음 여행지를 발견해 보세요</h1>
        <p>지도에서 위치를 보고, 마음에 드는 장소를 골라 보세요.</p>
      </div>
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
      <div className="explore-results">
        <PlaceMap places={places.data?.items ?? []} activeId={activeId} />
        <section className="explore-list" aria-label="관광지 목록" aria-busy={loading}>
          {loading ? (
            <div role="status">
              <span className="sr-only">불러오는 중</span>
              {Array.from({ length: SKELETON_ROWS }, (_, i) => (
                <Skeleton key={i} className="explore-skeleton" height="96px" />
              ))}
            </div>
          ) : !places.data ? null : places.data.items.length === 0 ? (
            <EmptyState title="조건에 맞는 관광지가 없어요." />
          ) : (
            <>
              <ul>
                {places.data.items.map((place) => (
                  <li key={place.placeId}>
                    <Link
                      to={`/places/${place.placeId}`}
                      className="explore-place"
                      onMouseEnter={() => setActiveId(place.placeId)}
                      onMouseLeave={() => setActiveId(null)}
                      onFocus={() => setActiveId(place.placeId)}
                      onBlur={() => setActiveId(null)}
                    >
                      {place.thumbnailUrl ? (
                        <img className="explore-thumb" src={place.thumbnailUrl} alt="" loading="lazy" />
                      ) : (
                        <span className="explore-thumb" aria-hidden="true" />
                      )}
                      <span className="explore-place-body">
                        <strong>{place.title}</strong>
                        <span>{place.addr ?? '주소 정보 없음'}</span>
                        <PlaceRating place={place} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              {/* Pagination 은 1부터, API · URL 은 0부터 센다. */}
              <Pagination
                page={query.page + 1}
                totalPages={Math.ceil(places.data.totalCount / PLACE_PAGE_SIZE)}
                onPageChange={(page) => search({ ...query, page: page - 1 })}
              />
            </>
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
        onSearch({ ...draft, page: 0 })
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
      <Button type="submit" disabled={loading}>
        검색
      </Button>
    </form>
  )
}
