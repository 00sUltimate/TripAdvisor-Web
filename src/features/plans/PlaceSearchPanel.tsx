import { useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { describeApiError } from '../../lib/api/client'
import { fetchAreas, type Place } from '../../lib/api/endpoints'
import { Button, Select, TextField } from '../../ui/controls'
import { Skeleton } from '../../ui/feedback'
import type { PlanSearch } from './usePlanSearch'

// 서울 — 탐색 화면 (S02) 과 같은 기본 지역.
const DEFAULT_AREA_CODE = 11
const KEYWORD_MAX = 50

// S02 와 같은 관광지 목록 API 로 찾아 지금 고른 일차에 붙인다.
// shortcut: 첫 페이지 (20개) 만 보인다, 검색 결과를 넘겨 봐야 하면 Pagination 을 붙인다.
export function PlaceSearchPanel({ dayLabel, onAdd, search }: { dayLabel: string; onAdd: (place: Place) => void; search: PlanSearch }) {
  const areas = useQuery({ queryKey: ['areas'], queryFn: fetchAreas })
  const [areaCode, setAreaCode] = useState(DEFAULT_AREA_CODE)
  const [keyword, setKeyword] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const { results, loading, error, runSearch, setActiveId } = search

  return (
    <section className="plan-search" aria-labelledby="plan-search-heading">
      <h2 id="plan-search-heading" className="sr-only">관광지 검색해 추가</h2>
      <form
        className="plan-search-form"
        role="search"
        onSubmit={(e) => {
          e.preventDefault()
          if (!loading) runSearch({ areaCode, keyword: keyword.trim() || undefined, page: 0 })
        }}
      >
        <Select label="지역" value={areaCode} onChange={(e) => setAreaCode(Number(e.target.value))}>
          {(areas.data ?? [{ areaCode: DEFAULT_AREA_CODE, name: '서울', sigungus: [] }]).map((a) => (
            <option key={a.areaCode} value={a.areaCode}>
              {a.name}
            </option>
          ))}
        </Select>
        <TextField ref={inputRef} label="검색어" type="search" maxLength={KEYWORD_MAX} value={keyword} onChange={(e) => setKeyword(e.target.value)} />
        {/* disabled 로 하면 Enter · 클릭 직후 포커스가 사라진다 — aria-disabled 로 막고 제출은 위에서 무시한다. */}
        <Button type="submit" variant="secondary" aria-disabled={loading}>
          검색
        </Button>
      </form>
      <div aria-busy={loading}>
        {error ? (
          <p className="explore-filter-warning" role="alert">
            {describeApiError(error)}
          </p>
        ) : loading && !results ? (
          <div role="status">
            <span className="sr-only">불러오는 중</span>
            <Skeleton className="explore-skeleton" height="44px" />
          </div>
        ) : results?.length === 0 ? (
          <p className="plan-search-empty">조건에 맞는 관광지가 없어요.</p>
        ) : results && (
          <>
            <div className="plan-search-summary">
              <strong>검색 결과 {results.length}곳</strong>
              <button type="button" onClick={() => {
                runSearch(null)
                inputRef.current?.focus()
              }}>검색 결과 닫기</button>
            </div>
            <ul className="plan-search-results">
              {results.map(({ place, letter, routeNumber, buttonId }) => (
                <li
                  key={place.placeId}
                  onMouseEnter={() => setActiveId(place.placeId)}
                  onMouseLeave={() => setActiveId(null)}
                  onFocus={() => setActiveId(place.placeId)}
                  onBlur={() => setActiveId(null)}
                >
                  {(routeNumber || letter) && (
                    <b className={routeNumber ? 'plan-map-pin' : 'plan-search-letter'}>
                      <span className="sr-only">{routeNumber ? '일정 순번 ' : '검색 핀 '}</span>{routeNumber ?? letter}
                    </b>
                  )}
                  <span>
                    <strong>{place.title}</strong>
                    <span>{place.addr ?? '주소 정보 없음'}</span>
                    {!letter && !routeNumber && <span>위치 정보 없음</span>}
                  </span>
                  <Button id={buttonId} variant="ghost" aria-label={`${place.title} ${dayLabel}에 추가`} onClick={() => onAdd(place)}>
                    추가
                  </Button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  )
}
