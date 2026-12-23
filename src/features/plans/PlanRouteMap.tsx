import { useEffect, useRef, useState } from 'react'
import { loadKakaoMap, type KakaoMaps } from '../../lib/kakaoMap'
import { fitMapViewport } from '../../lib/mapViewport'
import type { PlanSearch } from './usePlanSearch'

const SEOUL_CENTER = { lat: 37.5665, lng: 126.978 }
const DEFAULT_LEVEL = 8
const ROUTE_COLORS = ['#1f7a6d', '#c2571a', '#4b5fc1', '#a23b72', '#5c7d1e']

export interface RouteStop {
  placeId: number
  title: string
  lat: number | null
  lng: number | null
}

// 일차마다 장소를 순서대로 선으로 잇는다. 마커 번호는 목록의 순번과 같고, 좌표가 없는 장소는 마커 · 선에서 빠진다.
// 지도는 보조 수단이다 — 같은 정보는 목록에 있으므로, 지도가 실패하면 안내만 띄운다 (PlaceMap 과 같다).
export function PlanRouteMap({ days, label, results, activeId }: {
  days: RouteStop[][]
  label: string
  results?: PlanSearch['results']
  activeId?: number | null
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const pins = useRef(new Map<number, { pin: HTMLElement; overlay: kakao.maps.CustomOverlay }>())
  const [sdk, setSdk] = useState<{ maps: KakaoMaps; map: kakao.maps.Map } | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    loadKakaoMap().then(
      (maps) => {
        if (!alive || !containerRef.current) return
        const center = new maps.LatLng(SEOUL_CENTER.lat, SEOUL_CENTER.lng)
        setSdk({ maps, map: new maps.Map(containerRef.current, { center, level: DEFAULT_LEVEL }) })
      },
      (e: unknown) => {
        console.warn('Kakao map unavailable', e)
        if (alive) setFailed(true)
      },
    )
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (!sdk || !containerRef.current) return
    const { maps, map } = sdk
    const registry = pins.current
    const drawn: { setMap(map: kakao.maps.Map | null): void }[] = []
    const bounds = new maps.LatLngBounds()
    const points: kakao.maps.LatLng[] = []
    days.forEach((stops, dayIndex) => {
      const path: kakao.maps.LatLng[] = []
      stops.forEach((stop, i) => {
        if (stop.lat === null || stop.lng === null) return
        const position = new maps.LatLng(stop.lat, stop.lng)
        path.push(position)
        bounds.extend(position)
        points.push(position)
        const pin = document.createElement('span')
        pin.className = 'plan-map-pin'
        pin.textContent = String(i + 1)
        pin.style.background = ROUTE_COLORS[dayIndex % ROUTE_COLORS.length]
        pin.setAttribute('aria-hidden', 'true')
        const overlay = new maps.CustomOverlay({ position, content: pin, map })
        registry.set(stop.placeId, { pin, overlay })
        drawn.push(overlay)
      })
      if (path.length > 1) {
        drawn.push(new maps.Polyline({ map, path, strokeWeight: 4, strokeColor: ROUTE_COLORS[dayIndex % ROUTE_COLORS.length], strokeOpacity: 0.85 }))
      }
    })
    // 검색 핀은 화면 범위에만 포함한다. 경로 선과 방문 순서는 일정에 담은 장소로만 그린다.
    for (const { place, letter, routeNumber, buttonId } of results ?? []) {
      if (routeNumber || !letter || place.lat === null || place.lng === null) continue
      const position = new maps.LatLng(place.lat, place.lng)
      bounds.extend(position)
      points.push(position)
      const pin = document.createElement('button')
      pin.type = 'button'
      pin.className = 'plan-search-pin'
      pin.textContent = letter
      pin.title = place.title
      pin.setAttribute('aria-label', `${letter} ${place.title} 검색 결과로 이동`)
      pin.onclick = () => document.getElementById(buttonId)?.focus()
      const overlay = new maps.CustomOverlay({ position, content: pin, map, clickable: true, yAnchor: 1 })
      registry.set(place.placeId, { pin, overlay })
      drawn.push(overlay)
    }
    const stop = fitMapViewport(containerRef.current, map, points, bounds)
    return () => {
      stop?.()
      drawn.forEach((d) => d.setMap(null))
      registry.clear()
    }
  }, [sdk, days, results])

  // 목록 위로 마우스를 움직일 때 사용자가 조정한 지도 범위는 유지한다.
  useEffect(() => {
    if (activeId == null) return
    const target = pins.current.get(activeId)
    if (!target) return
    target.pin.classList.add('is-active')
    target.overlay.setZIndex(1)
    return () => {
      target.pin.classList.remove('is-active')
      target.overlay.setZIndex(0)
    }
  }, [activeId, sdk, days, results])

  return (
    <section className="plan-map" aria-label={label}>
      {failed ? (
        <p className="explore-map-fallback plan-map-canvas" role="status">
          지도를 불러올 수 없어요 — 목록은 그대로 쓸 수 있어요.
        </p>
      ) : (
        <div ref={containerRef} className="plan-map-canvas" />
      )}
    </section>
  )
}
