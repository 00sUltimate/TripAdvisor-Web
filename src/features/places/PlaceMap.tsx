import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Spinner } from '../../ui/controls'
import type { Place } from '../../lib/api/endpoints'
import { loadKakaoMap, type KakaoMaps } from '../../lib/kakaoMap'
import { fitMapViewport } from '../../lib/mapViewport'

const SEOUL_CENTER = { lat: 37.5665, lng: 126.978 }
const DEFAULT_LEVEL = 8

type Pinned = Place & { lat: number; lng: number }
const hasCoords = (place: Place): place is Pinned => place.lat !== null && place.lng !== null

export function PlaceRating({ place, detail = false }: { place: Place; detail?: boolean }) {
  return (
    <span className="explore-rating">
      {place.avgRating === null ? '평점 없음' : `★ ${place.avgRating.toFixed(1)}`}{' '}
      <span aria-hidden="true">{detail ? `· 리뷰 ${place.reviewCount}개` : `(${place.reviewCount})`}</span>
      <span className="sr-only">{`, 리뷰 ${place.reviewCount}개`}</span>
    </span>
  )
}

// 지도는 보조 수단이다 — 같은 정보와 이동은 목록에서 모두 할 수 있으므로, 지도가 실패하면 안내만 띄운다.
export function PlaceMap({ places, activeId, onFailure }: { places: Place[]; activeId: number | null; onFailure: () => void }) {
  const { search } = useLocation()
  const containerRef = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const pins = useRef(new Map<number, { pin: HTMLButtonElement; overlay: kakao.maps.CustomOverlay }>())
  const [sdk, setSdk] = useState<{ maps: KakaoMaps; map: kakao.maps.Map } | null>(null)
  const [selected, setSelected] = useState<Place | null>(null)
  // 카드가 목록 변경으로 사라질 때, 포커스가 카드 안에 있었으면 body 로 흘리지 않고 지도로 옮긴다.
  const focusInCard = useRef(false)
  const hadCard = useRef(false)
  // 목록이 바뀌어 사라진 관광지의 요약 카드는 닫힌 것으로 보고, 되돌아와도 다시 열리지 않게 선택도 비운다 (렌더 중 state 조정).
  const card = selected && places.some((p) => p.placeId === selected.placeId) ? selected : null
  if (selected && !card) setSelected(null)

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
        if (alive) onFailure()
      },
    )
    return () => {
      alive = false
    }
  }, [onFailure])

  useEffect(() => {
    if (!sdk || !containerRef.current) return
    const { maps, map } = sdk
    const registry = pins.current
    const bounds = new maps.LatLngBounds()
    const points: kakao.maps.LatLng[] = []
    for (const [index, place] of places.entries()) {
      if (!hasCoords(place)) continue
      const position = new maps.LatLng(place.lat, place.lng)
      points.push(position)
      bounds.extend(position)
      const pin = document.createElement('button')
      pin.type = 'button'
      pin.className = 'explore-pin'
      pin.textContent = String(index + 1)
      pin.setAttribute('aria-label', `${place.title} 지도 마커`)
      pin.onclick = () => setSelected(place)
      registry.set(place.placeId, { pin, overlay: new maps.CustomOverlay({ position, content: pin, map, yAnchor: 1, clickable: true }) })
    }
    const stop = fitMapViewport(containerRef.current, map, points, bounds)
    return () => {
      stop?.()
      for (const { overlay } of registry.values()) overlay.setMap(null)
      registry.clear()
    }
  }, [sdk, places])

  useEffect(() => {
    for (const [placeId, { pin, overlay }] of pins.current) {
      const active = placeId === (activeId ?? card?.placeId)
      pin.classList.toggle('is-active', active)
      overlay.setZIndex(active ? 1 : 0)
    }
  }, [sdk, places, activeId, card])

  useEffect(() => {
    if (card) cardRef.current?.focus()
    else if (hadCard.current && focusInCard.current) containerRef.current?.focus()
    hadCard.current = card !== null
    if (!card) focusInCard.current = false
  }, [card])

  const close = () => {
    if (card) pins.current.get(card.placeId)?.pin.focus()
    setSelected(null)
  }

  return (
    <section className="explore-map" aria-label="관광지 지도" data-ready={!!sdk}>
      {!sdk && <span className="explore-map-loading"><Spinner label="지도 불러오는 중" /></span>}
      <div ref={containerRef} className="explore-map-canvas" tabIndex={-1} />
      {card && (
        <div
          ref={cardRef}
          className="explore-map-card"
          role="dialog"
          aria-label={`${card.title} 요약`}
          tabIndex={-1}
          onFocus={() => (focusInCard.current = true)}
          onBlur={(e) => (focusInCard.current = e.currentTarget.contains(e.relatedTarget))}
          onKeyDown={(e) => {
            if (e.key === 'Escape') close()
          }}
        >
          <div>
            <strong>{card.title}</strong>
            <p>{card.addr ?? '주소 정보 없음'}</p>
            <PlaceRating place={card} />
          </div>
          <Link to={`/places/${card.placeId}`} state={{ exploreSearch: search }}>상세 보기</Link>
          <button type="button" className="explore-map-card-close" aria-label="요약 닫기" onClick={close}>
            ×
          </button>
        </div>
      )}
    </section>
  )
}
