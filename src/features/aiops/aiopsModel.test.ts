import { expect, test } from 'vitest'
import { decisionActions, expiresAt, formatAction, formatChange, formatRemaining, formatRuleValue, nextDecision, observeProgress, parseDecisionId } from './aiopsModel'
import type { AiopsEvent, DecisionSummary } from '../../lib/api/aiops'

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

test('재진단 결정: escalatedFrom 이 이 결정을 가리키는 이벤트로 만든 결정을 우선하고, 없을 때만 바로 다음 결정으로 추정한다', () => {
  const d = (decisionId: string, ms: number, eventId: string | null = null) => ({ decisionId, createdAt: at(ms), eventId }) as DecisionSummary
  const list = [d('D-3', 20, 'E-3'), d('D-2', 10, 'E-2'), d('D-1', 0, 'E-1')]
  const ev = (eventId: string, escalatedFrom: string | null) => ({ eventId, escalatedFrom }) as AiopsEvent
  expect(nextDecision(list, [ev('E-3', 'D-1')], 'D-1')?.decisionId).toBe('D-3')
  // escalatedFrom 이 있는데 그 결정이 목록에 없으면 추정하지 않는다.
  expect(nextDecision(list, [ev('E-9', 'D-1')], 'D-1')).toBeNull()
  expect(nextDecision(list, [], 'D-1')?.decisionId).toBe('D-2')
  expect(nextDecision(list, [], 'D-3')).toBeNull()
  expect(nextDecision(list, [], 'D-9')).toBeNull()
})

test('롤백 · 규칙 값 표기', () => {
  expect(formatChange({ desiredCount: 4 }, { desiredCount: 2 })).toBe('desiredCount 4 → 2')
  expect(formatChange(null, { lockdownLevel: 0 })).toBe('lockdownLevel — → 0')
  expect(formatChange(null, null)).toBe('—')
  expect(formatRuleValue('was_p95_high', 1.04)).toBe('1040ms')
  expect(formatRuleValue('was_req_per_task_high', 0.92)).toBe('92%')
  expect(formatRuleValue('new_rule', 0.123)).toBe('0.123')
})

test('decisionId 형식과 조치 표기', () => {
  expect(parseDecisionId('D-20261224-0014')).toBe('D-20261224-0014')
  for (const bad of [undefined, '', '14', 'D-2026-0014', 'D-20261224-0014/x']) expect(parseDecisionId(bad)).toBeNull()
  expect(formatAction('DB_LOCKDOWN', { level: 3 })).toBe('DB_LOCKDOWN L3')
  expect(formatAction('SCALE_OUT', { desiredCount: 4 })).toBe('SCALE_OUT → 4')
  expect(formatAction(null)).toBe('—')
})

test('조치 확인 모달 문구는 시안대로이고, 롤백 설명에는 실제 조치 전 값이 들어간다', () => {
  const [approve, reject] = decisionActions({ status: 'PENDING_APPROVAL', kind: 'ACTION' })
  expect([approve.title, reject.title]).toEqual(['이 결정을 승인할까요?', '이 결정을 거절할까요?'])
  expect(decisionActions({ status: 'MANUAL_ACTION_REQUIRED', kind: 'ACTION' })[0].title).toBe('수동 조치를 완료했나요?')
  const rollback = (before?: Record<string, number> | null) => decisionActions({ status: 'SUCCEEDED', kind: 'ACTION', before })[0]
  expect(rollback().title).toBe('이 결정을 롤백할까요?')
  expect(rollback({ desiredCount: 2 }).description).toBe('조치 전 값 (desiredCount: 2) 으로 복원하는 롤백 결정을 생성합니다.')
  expect(rollback(null).description).toBe('조치 전 값으로 복원하는 롤백 결정을 생성합니다.')
})
