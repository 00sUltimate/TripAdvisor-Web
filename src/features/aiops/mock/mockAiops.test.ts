import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { AiopsStatus, Decision, DecisionMetrics, DecisionSummary, Page, Policy, PolicyVersion } from '../../../lib/api/aiops'
import { MOCK_INVALID_AI_CALLS, mockFetch, resetMock } from './mockAiops'

beforeEach(() => resetMock())
afterEach(() => vi.useRealTimers())
const list = () => mockFetch<Page<DecisionSummary>>('/api/v1/aiops/decisions?page=0&size=20', {})
const post = (id: string, command: string, comment = '') => mockFetch(`/api/v1/aiops/decisions/${id}/${command}`, { method: 'POST', body: { comment } })

test('SC2 · SC3 결정이 최신순으로 있고 L3 만 수동 조치 대기다', async () => {
  const { items } = await list()
  expect(items.map((d) => [d.action, d.params, d.status])).toEqual([
    ['DB_LOCKDOWN', { level: 3 }, 'MANUAL_ACTION_REQUIRED'],
    ['DB_LOCKDOWN', { level: 2 }, 'ESCALATED'],
    ['DB_LOCKDOWN', { level: 1 }, 'ESCALATED'],
    ['SCALE_OUT', { desiredCount: 4 }, 'SUCCEEDED'],
  ])
  const status = await mockFetch<AiopsStatus>('/api/v1/aiops/status', {})
  expect(status.activeDecisionId).toBe(items[0].decisionId)
})

test('조치 완료 → MANUAL_DONE, 감독 모드면 해제 결정이 승인 대기로 오고 승인하면 실행된다. 상태가 틀린 조치는 409', async () => {
  const l3 = (await list()).items[0].decisionId
  await post(l3, 'manual-complete')
  await expect(post(l3, 'manual-complete')).rejects.toMatchObject({ status: 409, code: 'ERR_DECISION_STATE' })
  const [release, done] = (await list()).items
  expect(done.status).toBe('MANUAL_DONE')
  expect([release.action, release.status]).toEqual(['DB_LOCKDOWN_RELEASE', 'PENDING_APPROVAL'])
  await post(release.decisionId, 'approve')
  expect((await mockFetch<Decision>(`/api/v1/aiops/decisions/${release.decisionId}`, {})).status).toBe('RUNNING')
})

test('롤백 202 는 RUNNING 롤백 결정 (before / after 반전) 을 만들고, 관찰이 끝나야 원 결정을 ROLLED_BACK 으로 닫는다. #409 는 409 를 재현한다', async () => {
  const sc2 = (await list()).items[3].decisionId
  await expect(post(sc2, 'rollback', '#409')).rejects.toMatchObject({ status: 409 })
  await post(sc2, 'rollback')
  let items = (await list()).items
  expect(items.find((d) => d.decisionId === sc2)?.status).toBe('SUCCEEDED')
  expect([items[0].kind, items[0].rollbackOf, items[0].status, items[0].before, items[0].after]).toEqual(['ROLLBACK', sc2, 'RUNNING', { desiredCount: 4 }, { desiredCount: 2 }])
  // 진행 중인 롤백이 있으면 다시 시작하지 않는다.
  await expect(post(sc2, 'rollback')).rejects.toMatchObject({ status: 409 })
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(Date.now() + 60_000)
  items = (await list()).items
  vi.useRealTimers()
  expect(items.find((d) => d.decisionId === sc2)?.status).toBe('ROLLED_BACK')
  expect(items[0].status).toBe('SUCCEEDED')
  expect((await mockFetch<AiopsStatus>('/api/v1/aiops/status', {})).wasTasks.desired).toBe(2)
})

test('지표 시계열은 지금 시각까지만 준다', async () => {
  const l3 = (await list()).items[0].decisionId
  const { series } = await mockFetch<DecisionMetrics>(`/api/v1/aiops/decisions/${l3}/metrics`, {})
  expect(series.length).toBeGreaterThan(0)
  for (const s of series) expect(Math.max(...s.points.map((p) => p[0])) * 1000).toBeLessThanOrEqual(Date.now())
})

test('#409 코멘트로 승인 대기 · 수동 조치를 처리하면 만료된 것처럼 바뀌고 409 다', async () => {
  const l3 = (await list()).items[0].decisionId
  await expect(post(l3, 'manual-complete', '먼저 처리됨 #409')).rejects.toMatchObject({ status: 409 })
  expect((await list()).items[0].status).toBe('EXPIRED')
})

test('실행 모드 전환은 목 상태를 바꾸고 모르는 값은 400', async () => {
  await mockFetch('/api/v1/aiops/mode', { method: 'PUT', body: { mode: 'AUTO' } })
  expect((await mockFetch<AiopsStatus>('/api/v1/aiops/status', {})).mode).toBe('AUTO')
  await expect(mockFetch('/api/v1/aiops/mode', { method: 'PUT', body: { mode: 'FAST' } })).rejects.toMatchObject({ status: 400 })
})

const current = () => mockFetch<Policy>('/api/v1/aiops/policies/current', {})
const versions = async () => (await mockFetch<Page<PolicyVersion>>('/api/v1/aiops/policies?page=0&size=20', {})).items.map((v) => [v.version, v.active])

test('정책: 저장은 새 버전을 만들어 활성화하고, 활성화는 이전 버전으로 되돌린다', async () => {
  expect(await versions()).toEqual([[7, true], [6, false], [5, false]])
  const { _id, createdBy, createdAt, ...body } = await current()
  expect([_id, createdBy, typeof createdAt]).toEqual([7, 1, 'string'])
  await mockFetch('/api/v1/aiops/policies', { method: 'PUT', body: { ...body, aiCallsPerHourLimit: 30 } })
  expect(await versions()).toEqual([[8, true], [7, false], [6, false], [5, false]])
  expect((await current()).aiCallsPerHourLimit).toBe(30)
  await mockFetch('/api/v1/aiops/policies/5/activate', { method: 'POST' })
  expect((await current())._id).toBe(5)
  await expect(mockFetch('/api/v1/aiops/policies/99/activate', { method: 'POST' })).rejects.toMatchObject({ status: 404 })
})

test('정책: 상한 400 은 ERR_POLICY_INVALID, 허용 목록 밖 대상은 ERR_TARGET_NOT_ALLOWED 로 거부하고 버전을 만들지 않는다', async () => {
  const body = await current()
  await expect(mockFetch('/api/v1/aiops/policies', { method: 'PUT', body: { ...body, aiCallsPerHourLimit: MOCK_INVALID_AI_CALLS } })).rejects.toMatchObject({ status: 400, code: 'ERR_POLICY_INVALID' })
  await expect(mockFetch('/api/v1/aiops/policies', { method: 'PUT', body: { ...body, targets: { ...body.targets, 'redis:main': {} } } })).rejects.toMatchObject({ status: 400, code: 'ERR_TARGET_NOT_ALLOWED' })
  expect((await versions()).length).toBe(3)
})
