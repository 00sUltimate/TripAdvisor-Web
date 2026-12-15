import { afterEach, expect, test, vi } from 'vitest'
import { localDate } from './localDate'

// TZ 를 바꾸면 Node 가 이후 Date 계산에 그 시간대를 쓴다.
afterEach(() => vi.unstubAllEnvs())

test('UTC 시각을 브라우저 시간대의 날짜로 바꾼다 (KST 오전 9시 전은 UTC 로는 전날)', () => {
  vi.stubEnv('TZ', 'Asia/Seoul')
  expect(localDate('2026-12-19T16:00:00Z')).toBe('2026-12-20')
  expect(localDate('2026-12-20T10:00:00+09:00')).toBe('2026-12-20')
  vi.stubEnv('TZ', 'UTC')
  expect(localDate('2026-12-19T16:00:00Z')).toBe('2026-12-19')
})

test('읽을 수 없는 값은 앞 10자를 그대로 보인다', () => {
  expect(localDate('not-a-date-at-all')).toBe('not-a-date')
})
