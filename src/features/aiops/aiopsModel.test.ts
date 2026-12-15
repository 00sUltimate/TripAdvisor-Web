import { expect, test } from 'vitest'
import { expiresAt, formatAction, formatRemaining, nextDecision, observeProgress, parseDecisionId } from './aiopsModel'
import type { DecisionSummary } from '../../lib/api/aiops'

const T0 = Date.parse('2026-12-24T21:00:00+09:00')
const at = (ms: number) => new Date(T0 + ms).toISOString()

test('만료 시각: 승인 대기는 대기 시작 + 10분, 수동 조치는 + 30분, 그 밖은 없다', () => {
  const timeline = [{ at: at(-60_000), step: 'DETECTED' }, { at: at(0), step: 'AI_DECIDED' }]
  expect(expiresAt({ status: 'PENDING_APPROVAL', timeline })).toBe(T0 + 10 * 60_000)
  expect(expiresAt({ status: 'MANUAL_ACTION_REQUIRED', timeline })).toBe(T0 + 30 * 60_000)
  expect(expiresAt({ status: 'RUNNING', timeline })).toBeNull()
  expect(expiresAt({ status: 'PENDING_APPROVAL', timeline: [] })).toBeNull()
})

test('남은 시간은 MM:SS 로 올림하고 음수는 00:00', () => {
  expect(formatRemaining(27 * 60_000 + 41_000)).toBe('27:41')
  expect(formatRemaining(400)).toBe('00:01')
  expect(formatRemaining(-5000)).toBe('00:00')
})

test('관찰 구간 진행률은 적용 시각부터 7분 기준 0~100', () => {
  const timeline = [{ at: at(0), step: 'APPLIED' }]
  expect(observeProgress({ timeline }, T0 - 1000)).toBe(0)
  expect(observeProgress({ timeline }, T0 + 210_000)).toBe(50)
  expect(observeProgress({ timeline }, T0 + 3_600_000)).toBe(100)
  expect(observeProgress({ timeline: [] }, T0)).toBe(0)
})

test('재진단 결정은 이 결정 바로 다음에 만든 결정이다', () => {
  const d = (decisionId: string, ms: number) => ({ decisionId, createdAt: at(ms) }) as DecisionSummary
  const list = [d('D-3', 20), d('D-2', 10), d('D-1', 0)]
  expect(nextDecision(list, 'D-1')?.decisionId).toBe('D-2')
  expect(nextDecision(list, 'D-3')).toBeNull()
  expect(nextDecision(list, 'D-9')).toBeNull()
})

test('decisionId 형식과 조치 표기', () => {
  expect(parseDecisionId('D-20261224-0014')).toBe('D-20261224-0014')
  for (const bad of [undefined, '', '14', 'D-2026-0014', 'D-20261224-0014/x']) expect(parseDecisionId(bad)).toBeNull()
  expect(formatAction('DB_LOCKDOWN', { level: 3 })).toBe('DB_LOCKDOWN L3')
  expect(formatAction('SCALE_OUT', { desiredCount: 4 })).toBe('SCALE_OUT → 4')
  expect(formatAction(null)).toBe('—')
})
