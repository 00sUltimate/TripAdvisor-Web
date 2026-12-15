import { useEffect, useRef, useState } from 'react'
import { loadKakaoMap, type KakaoMaps } from '../../lib/kakaoMap'

const SEOUL_CENTER = { lat: 37.5665, lng: 126.978 }
const DEFAULT_LEVEL = 8
const ROUTE_COLORS = ['#1f7a6d', '#c2571a', '#4b5fc1', '#a23b72', '#5c7d1e']

export interface RouteStop {
  title: string
  lat: number | null
  lng: number | null
}

// 일차마다 장소를 순서대로 선으로 잇는다. 마커 번호는 목록의 순번과 같고, 좌표가 없는 장소는 마커 · 선에서 빠진다.
// 지도는 보조 수단이다 — 같은 정보는 목록에 있으므로, 지도가 실패하면 안내만 띄운다 (PlaceMap 과 같다).
export function PlanRouteMap({ days, label }: { days: RouteStop[][]; label: string }) {
  const containerRef = useRef<HTMLDivElement>(null)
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
    if (!sdk) return
    const { maps, map } = sdk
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
        drawn.push(new maps.CustomOverlay({ position, content: pin, map }))
      })
      if (path.length > 1) {
        drawn.push(new maps.Polyline({ map, path, strokeWeight: 4, strokeColor: ROUTE_COLORS[dayIndex % ROUTE_COLORS.length], strokeOpacity: 0.85 }))
      }
    })
    // 점 하나에 setBounds 를 하면 최대 확대가 되므로 중심만 옮긴다.
    if (points.length === 1) map.setCenter(points[0])
    else if (points.length > 1) map.setBounds(bounds)
    return () => drawn.forEach((d) => d.setMap(null))
  }, [sdk, days])

  useEffect(() => {
    const container = containerRef.current
    if (!sdk || !container) return
    // 반응형 전환 등으로 컨테이너 크기가 바뀌면 SDK 가 타일을 다시 그려야 한다.
    const observer = new ResizeObserver(() => sdk.map.relayout())
    observer.observe(container)
    return () => observer.disconnect()
  }, [sdk])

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
