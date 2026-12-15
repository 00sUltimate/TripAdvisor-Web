import { afterEach, expect, test, vi } from 'vitest'
import { localDate, localTime } from './localDate'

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

test('시각도 브라우저 시간대의 HH:MM:SS 로 보인다', () => {
  vi.stubEnv('TZ', 'Asia/Seoul')
  expect(localTime('2026-12-24T12:02:05Z')).toBe('21:02:05')
  vi.stubEnv('TZ', 'UTC')
  expect(localTime('2026-12-24T21:02:05+09:00')).toBe('12:02:05')
  expect(localTime('nope')).toBe('nope')
})
