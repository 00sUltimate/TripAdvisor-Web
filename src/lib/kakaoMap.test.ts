import { afterEach, beforeEach, expect, test, vi } from 'vitest'

// 로더는 모듈 수준에서 SDK promise 를 캐시하므로 테스트마다 새로 import 한다.
const freshLoader = async () => (await import('./kakaoMap')).loadKakaoMap
const sdkScripts = () => [...document.head.querySelectorAll('script')].filter((s) => s.src.includes('dapi.kakao.com'))

beforeEach(() => {
  vi.resetModules()
  for (const s of sdkScripts()) s.remove()
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

test('앱 키가 없으면 script 를 붙이지 않고 실패한다', async () => {
  vi.stubEnv('VITE_KAKAO_MAP_APP_KEY', '')
  const load = await freshLoader()
  await expect(load()).rejects.toThrow('VITE_KAKAO_MAP_APP_KEY is not set')
  expect(sdkScripts()).toHaveLength(0)
})

test('SDK script 로드가 실패하면 실패한다', async () => {
  vi.stubEnv('VITE_KAKAO_MAP_APP_KEY', 'k')
  const load = await freshLoader()
  const loading = load()
  sdkScripts()[0].dispatchEvent(new Event('error'))
  await expect(loading).rejects.toThrow('Kakao Maps SDK failed to load')
})

test('autoload=false 로 script 를 한 번만 붙이고 maps.load 뒤에 maps 를 돌려준다', async () => {
  vi.stubEnv('VITE_KAKAO_MAP_APP_KEY', 'key&1')
  const maps = { load: vi.fn((cb: () => void) => cb()) }
  vi.stubGlobal('kakao', { maps })
  const load = await freshLoader()
  const first = load()
  const second = load()
  expect(sdkScripts()).toHaveLength(1)
  expect(sdkScripts()[0].getAttribute('src')).toBe('//dapi.kakao.com/v2/maps/sdk.js?appkey=key%261&autoload=false')
  sdkScripts()[0].dispatchEvent(new Event('load'))
  await expect(first).resolves.toBe(maps)
  expect(second).toBe(first)
  expect(maps.load).toHaveBeenCalledTimes(1)
})
