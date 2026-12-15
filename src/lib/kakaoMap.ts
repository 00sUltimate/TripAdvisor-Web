export type KakaoMaps = typeof kakao.maps

let sdk: Promise<KakaoMaps> | null = null

// SDK script 는 앱 전체에서 한 번만 붙인다. 실패도 캐시한다.
// shortcut: 로드 실패는 새로고침 전까지 다시 시도하지 않는다, 지도 재시도 버튼이 필요해지면 실패 시 sdk 를 비운다.
export function loadKakaoMap(): Promise<KakaoMaps> {
  sdk ??= new Promise<KakaoMaps>((resolve, reject) => {
    const appKey: unknown = import.meta.env.VITE_KAKAO_MAP_APP_KEY
    if (typeof appKey !== 'string' || !appKey) {
      reject(new Error('VITE_KAKAO_MAP_APP_KEY is not set'))
      return
    }
    const script = document.createElement('script')
    script.src = `//dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(appKey)}&autoload=false`
    script.onload = () => {
      const maps = window.kakao?.maps
      if (!maps) reject(new Error('Kakao Maps SDK loaded without window.kakao.maps'))
      else maps.load(() => resolve(maps))
    }
    script.onerror = () => reject(new Error('Kakao Maps SDK failed to load'))
    document.head.append(script)
  })
  return sdk
}
