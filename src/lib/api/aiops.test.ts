import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { tokenStore } from '../../auth/tokenStore'
import { fetchAiopsStatus, fetchDecisions } from './aiops'

beforeEach(() => tokenStore.set({ accessToken: 'a-1', refreshToken: 'r-1' }))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

test('목 플래그가 없으면 Agent API 를 JWT 와 함께 부른다', async () => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ items: [], page: 0, size: 20, totalCount: 0 })))
  vi.stubGlobal('fetch', fetchMock)
  await fetchDecisions()
  expect(fetchMock).toHaveBeenCalledTimes(1)
  const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
  expect(url).toBe('/api/v1/aiops/decisions?page=0&size=20')
  expect((init.headers as Record<string, string>).Authorization).toBe('Bearer a-1')
})

test('형태가 틀린 응답은 오류로 바꾼다', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ memberId: 1 }))))
  await expect(fetchAiopsStatus()).rejects.toMatchObject({ code: 'ERR_UNKNOWN' })
})

test('개발 서버에서 VITE_AIOPS_MOCK=true 면 네트워크 없이 목 상태를 쓴다', async () => {
  vi.stubEnv('VITE_AIOPS_MOCK', 'true')
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  const status = await fetchAiopsStatus()
  expect(status.mode).toBe('SUPERVISED')
  expect(fetchMock).not.toHaveBeenCalled()
})
