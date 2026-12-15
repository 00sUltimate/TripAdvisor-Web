import { expect, test } from 'vitest'
import type { Policy } from '../../../lib/api/aiops'
import { fieldHint, fieldKey, fieldLabel, policyBody, policyChanges, targetKey, validatePolicy } from './policyModel'

const policy: Policy = {
  _id: 7,
  aiCallsPerHourLimit: 20,
  targets: {
    'ecs:was-api': { minCount: 2, maxCount: 6, maxStep: 2, cooldownOutSec: 300, rules: { cpu_high: { threshold: 0.7, forSec: 180, weight: 1, direction: 'UP' } } },
    'db:lockdown': { minPoolSize: 10, maxPoolSize: 40, futureFlag: true },
  },
  createdBy: 1,
  createdAt: '2026-12-20T10:00:00+09:00',
  notes: { owner: 'ops' },
}
const cpu = fieldKey(['targets', 'ecs:was-api', 'rules', 'cpu_high', 'threshold'])
const maxCount = fieldKey(['targets', 'ecs:was-api', 'maxCount'])

test('범위 · 형식 · 후보 감지 규칙 값 · 최소 ≤ 최대를 항목 위치로 알려 준다', () => {
  expect(validatePolicy(policy, {})).toEqual({})
  const errors = validatePolicy(policy, {
    [cpu]: '0.3',
    [maxCount]: '9',
    [fieldKey(['targets', 'ecs:was-api', 'cooldownOutSec'])]: '30.5',
    [fieldKey(['aiCallsPerHourLimit'])]: 'abc',
    [fieldKey(['targets', 'db:lockdown', 'minPoolSize'])]: '35',
    [fieldKey(['targets', 'db:lockdown', 'maxPoolSize'])]: '20',
  })
  expect(errors).toEqual({
    [cpu]: '후보 감지 규칙 값 (50%) 보다 낮출 수 없어요.',
    [maxCount]: '2~6 사이여야 해요 (가드레일 범위).',
    [fieldKey(['targets', 'ecs:was-api', 'cooldownOutSec'])]: '정수로 입력해 주세요.',
    [fieldKey(['aiCallsPerHourLimit'])]: '숫자를 입력해 주세요.',
    [fieldKey(['targets', 'db:lockdown', 'maxPoolSize'])]: '최소 풀 크기 (35) 보다 작을 수 없어요.',
  })
  expect(validatePolicy(policy, { [cpu]: '1.2' })[cpu]).toBe('비율이라 0~1 사이여야 해요.')
})

test('허용 목록 밖 대상은 대상 위치로 알려 준다', () => {
  const errors = validatePolicy({ ...policy, targets: { ...policy.targets, 'redis:main': { cooldownSec: 60 } } }, {})
  expect(Object.keys(errors)).toEqual([targetKey('redis:main')])
})

test('바뀐 항목만 비교하고, 본문은 서버 필드를 빼고 모르는 필드를 그대로 둔 채 숫자로 보낸다', () => {
  const draft = { [cpu]: '0.75', [maxCount]: '6.0' }
  expect(policyChanges(policy, draft)).toEqual([{ key: cpu, path: ['targets', 'ecs:was-api', 'rules', 'cpu_high', 'threshold'], before: 0.7, after: '0.75' }])
  const body = policyBody(policy, draft)
  expect(body).not.toHaveProperty('_id')
  expect(body).not.toHaveProperty('createdAt')
  expect(body.notes).toEqual({ owner: 'ops' })
  expect(body.targets).toMatchObject({ 'ecs:was-api': { rules: { cpu_high: { threshold: 0.75, direction: 'UP' } } }, 'db:lockdown': { futureFlag: true } })
  expect(policy.targets['ecs:was-api'].rules!.cpu_high.threshold).toBe(0.7)
})

test('숫자 입력은 단위를 라벨에, 비율 임계값은 퍼센트를 힌트로 보인다', () => {
  expect(fieldLabel(['targets', 'ecs:was-api', 'rules', 'cpu_high', 'threshold'])).toBe('임계값 (비율 0~1)')
  expect(fieldLabel(['targets', 'ecs:was-api', 'cooldownOutSec'])).toBe('확대 후 쿨다운 (초)')
  expect(fieldLabel(['aiCallsPerHourLimit'])).toBe('시간당 AI 호출 상한 (회/시간)')
  expect(fieldHint(['targets', 'ecs:was-api', 'rules', 'cpu_high', 'threshold'], '0.75')).toBe('= 75%')
  expect(fieldHint(['targets', 'ecs:was-api', 'rules', 'unknown_rule', 'threshold'], '3')).toBeUndefined()
})
