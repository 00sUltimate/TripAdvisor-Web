import { expect, test } from 'vitest'
import type { Policy } from '../../../lib/api/aiops'
import { SERVER_REJECTED_FIELD, SERVER_REJECTED_TARGET, fieldHint, fieldKey, fieldLabel, policyBody, policyChanges, policyWarnings, rejectedMarks, targetKey, validatePolicy } from './policyModel'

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

test('범위 · 형식 · 최소 ≤ 최대를 항목 위치로 알려 준다', () => {
  expect(validatePolicy(policy, {})).toEqual({})
  const errors = validatePolicy(policy, {
    [cpu]: '-0.3',
    [maxCount]: '9',
    [fieldKey(['targets', 'ecs:was-api', 'cooldownOutSec'])]: '30.5',
    [fieldKey(['aiCallsPerHourLimit'])]: 'abc',
    [fieldKey(['targets', 'db:lockdown', 'minPoolSize'])]: '35',
    [fieldKey(['targets', 'db:lockdown', 'maxPoolSize'])]: '20',
  })
  expect(errors).toEqual({
    [cpu]: '0 이상이어야 해요.',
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

test('십진수만 받고, 정밀도를 넘거나 명세에 없는 값의 상한을 넘으면 거절한다', () => {
  const ai = fieldKey(['aiCallsPerHourLimit'])
  for (const raw of ['0x1F', '1e3', '.5e1', '1.', '', ' ']) expect(validatePolicy(policy, { [ai]: raw })[ai]).toBe('숫자를 입력해 주세요.')
  expect(validatePolicy(policy, { [ai]: '12345678901234567' })[ai]).toBe('정밀도를 넘는 값이에요. 자릿수를 줄여 주세요.')
  expect(validatePolicy(policy, { [cpu]: '0.1234567890123456789' })[cpu]).toBe('정밀도를 넘는 값이에요. 자릿수를 줄여 주세요.')
  expect(validatePolicy(policy, { [cpu]: '0.000000000000001' })).toEqual({})
  expect(validatePolicy(policy, { [ai]: '1001' })[ai]).toBe('1000 이하여야 해요.')
  expect(validatePolicy(policy, { [fieldKey(['targets', 'ecs:was-api', 'rules', 'cpu_high', 'weight'])]: '11' })).toHaveProperty([fieldKey(['targets', 'ecs:was-api', 'rules', 'cpu_high', 'weight'])], '10 이하여야 해요.')
  expect(validatePolicy(policy, { [fieldKey(['targets', 'ecs:was-api', 'cooldownOutSec'])]: '86401' })).toHaveProperty([fieldKey(['targets', 'ecs:was-api', 'cooldownOutSec'])], '86400 이하여야 해요.')
})

test('후보 감지 규칙 값보다 낮은 확대 방향 임계값은 오류가 아니라 경고다. 축소 방향 (DOWN) 규칙은 비교하지 않는다', () => {
  expect(validatePolicy(policy, { [cpu]: '0.3' })).toEqual({})
  expect(policyWarnings(policy, { [cpu]: '0.3' })).toEqual({ [cpu]: '후보 감지 규칙 값(50%)보다 낮아요' })
  expect(policyWarnings(policy, { [cpu]: '0.5' })).toEqual({})
  const down: Policy = { ...policy, targets: { 'ecs:was-api': { rules: { cpu_high: { threshold: 0.2, forSec: 900, weight: 1, direction: 'DOWN' } } } } }
  expect(policyWarnings(down, {})).toEqual({})
})

test('서버 400 강조: ERR_POLICY_INVALID 는 바꾼 항목, ERR_TARGET_NOT_ALLOWED 는 허용 목록 밖 대상을 먼저, 없으면 모든 대상', () => {
  const changes = policyChanges(policy, { [cpu]: '0.75' })
  expect(rejectedMarks(policy, changes, 'ERR_POLICY_INVALID')).toEqual({ [cpu]: SERVER_REJECTED_FIELD })
  expect(rejectedMarks(policy, changes, 'ERR_TARGET_NOT_ALLOWED')).toEqual({ [targetKey('ecs:was-api')]: SERVER_REJECTED_TARGET, [targetKey('db:lockdown')]: SERVER_REJECTED_TARGET })
  const withRedis: Policy = { ...policy, targets: { ...policy.targets, 'redis:main': { cooldownSec: 60 } } }
  expect(rejectedMarks(withRedis, changes, 'ERR_TARGET_NOT_ALLOWED')).toEqual({ [targetKey('redis:main')]: SERVER_REJECTED_TARGET })
})
