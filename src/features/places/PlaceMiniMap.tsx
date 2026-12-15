import { useEffect, useRef, useState } from 'react'
import { loadKakaoMap } from '../../lib/kakaoMap'

const MINI_MAP_LEVEL = 4

// 좌표가 있는 관광지만 그린다 (호출부가 null 좌표를 걸러 낸다). 지도를 못 불러와도 주소는 위에 있으므로 안내만 띄운다.
// shortcut: 창 크기가 바뀌어도 relayout 하지 않는다, 미니 지도 폭이 런타임에 자주 바뀌면 ResizeObserver 를 붙인다 (PlaceMap 참고).
export function PlaceMiniMap({ lat, lng }: { lat: number; lng: number }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    loadKakaoMap().then(
      (maps) => {
        if (!alive || !containerRef.current) return
        const position = new maps.LatLng(lat, lng)
        const map = new maps.Map(containerRef.current, { center: position, level: MINI_MAP_LEVEL })
        const pin = document.createElement('span')
        pin.className = 'explore-pin place-mini-pin'
        pin.setAttribute('aria-hidden', 'true')
        new maps.CustomOverlay({ position, content: pin, map, yAnchor: 1 })
      },
      (e: unknown) => {
        console.warn('Kakao map unavailable', e)
        if (alive) setFailed(true)
      },
    )
    return () => {
      alive = false
    }
  }, [lat, lng])

  return (
    <section className="place-mini-map" aria-label="위치 지도">
      {failed ? (
        <p className="explore-map-fallback place-mini-map-canvas" role="status">
          지도를 불러올 수 없어요.
        </p>
      ) : (
        <div ref={containerRef} className="place-mini-map-canvas" />
      )}
    </section>
  )
}
