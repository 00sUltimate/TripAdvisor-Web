export type KakaoMaps = typeof kakao.maps

// 잘못된 키 · 등록되지 않은 도메인이면 script 는 붙어도 maps.load 콜백이 오지 않는다 — 기다림에 상한을 둔다.
export const SDK_TIMEOUT_MS = 10_000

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
    const timer = setTimeout(() => reject(new Error('Kakao Maps SDK load timed out')), SDK_TIMEOUT_MS)
    const fail = (message: string) => {
      clearTimeout(timer)
      reject(new Error(message))
    }
    const script = document.createElement('script')
    script.src = `//dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(appKey)}&autoload=false`
    script.onload = () => {
      const maps = window.kakao?.maps
      if (!maps) fail('Kakao Maps SDK loaded without window.kakao.maps')
      else
        maps.load(() => {
          clearTimeout(timer)
          resolve(maps)
        })
    }
    script.onerror = () => fail('Kakao Maps SDK failed to load')
    document.head.append(script)
  })
  return sdk
}
