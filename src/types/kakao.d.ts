// 카카오맵 SDK 중 화면이 쓰는 부분만 선언한다 (npm 타입 패키지를 들이지 않는다).
declare namespace kakao.maps {
  class LatLng {
    constructor(lat: number, lng: number)
  }
  class LatLngBounds {
    extend(latlng: LatLng): void
  }
  class Map {
    constructor(container: HTMLElement, options: { center: LatLng; level: number })
    setCenter(latlng: LatLng): void
    setBounds(bounds: LatLngBounds): void
    relayout(): void
  }
  class CustomOverlay {
    constructor(options: { position: LatLng; content: HTMLElement; map?: Map; yAnchor?: number; clickable?: boolean })
    setMap(map: Map | null): void
    setZIndex(zIndex: number): void
  }
  // 일정 화면 (S04 · S05) 의 일차별 경로 선.
  class Polyline {
    constructor(options: { path: LatLng[]; map?: Map; strokeWeight?: number; strokeColor?: string; strokeOpacity?: number })
    setMap(map: Map | null): void
  }
  function load(callback: () => void): void
}

interface Window {
  kakao?: { maps: typeof kakao.maps }
}
