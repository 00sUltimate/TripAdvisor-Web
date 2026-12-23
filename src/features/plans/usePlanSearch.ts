import { useQuery } from '@tanstack/react-query'
import { useId, useMemo, useState } from 'react'
import { fetchPlaces, type PlaceQuery } from '../../lib/api/endpoints'
import type { EditorItem } from './planModel'

// 목록과 지도는 같은 검색 응답을 사용한다. 검색 결과는 저장할 일정에 포함하지 않는다.
export function usePlanSearch(stops: EditorItem[]) {
  const id = useId()
  const [query, setQuery] = useState<PlaceQuery | null>(null)
  const [activeId, setActiveId] = useState<number | null>(null)
  const places = useQuery({
    queryKey: ['places', query],
    queryFn: ({ signal }) => fetchPlaces(query!, signal),
    enabled: query !== null,
  })
  const items = places.isSuccess ? places.data.items : undefined
  const results = useMemo(() => items?.map((place, index) => {
    const routeIndex = stops.findIndex(stop => stop.placeId === place.placeId && stop.lat !== null && stop.lng !== null)
    // 첫 페이지(최대 20개)의 순서를 유지해 일차를 바꿔도 같은 검색 결과의 문자는 바뀌지 않는다.
    const letter = place.lat !== null && place.lng !== null ? String.fromCharCode(65 + index) : null
    return { place, routeNumber: routeIndex < 0 ? null : routeIndex + 1, letter, buttonId: `${id}-add-${place.placeId}` }
  }), [items, stops, id])

  const runSearch = (next: PlaceQuery | null) => {
    setActiveId(null)
    setQuery(next)
  }
  return { results, loading: places.isFetching, error: places.error, runSearch, activeId, setActiveId }
}

export type PlanSearch = ReturnType<typeof usePlanSearch>
