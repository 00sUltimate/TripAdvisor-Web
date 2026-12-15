import { ApiError } from '../../../lib/api/client'
import type { ExecutionMode } from '../../../lib/api/endpoints'
import type { AiopsEvent, AiopsStatus, CallOptions, Decision, DecisionMetrics, DecisionStatus, DecisionSummary, MetricSeries, Policy, PolicyVersion } from '../../../lib/api/aiops'

// 개발용 AIOps Agent 목 — 메모리 안의 상태 기계다 (VITE_AIOPS_MOCK=true 인 개발 서버에서만 불린다).
// 시나리오: SC2 (SCALE_OUT 2→4, SUCCEEDED) · SC3 (L1 ESCALATED → L2 자동 상향 ESCALATED → L3 MANUAL_ACTION_REQUIRED).
// 수동 조치를 완료하면 Agent 가 락다운 해제를 제안한다 — SUPERVISED 면 승인 대기라 승인 · 거절을 따라 볼 수 있다.
// 코멘트에 #409 를 넣으면 다른 운영자가 먼저 처리한 것처럼 상태를 바꾸고 409 ERR_DECISION_STATE 를 돌려준다.
// 정책: v5 · v6 · v7 (활성) 이 있고 저장 (새 버전) · 활성화가 목 상태를 바꾼다. 시간당 AI 호출 상한을 400 으로 저장하면
// 서버가 위반을 찾은 것처럼 400 ERR_POLICY_INVALID, 허용 목록 밖 대상을 보내면 400 ERR_TARGET_NOT_ALLOWED 다.

const MIN = 60_000
const LATENCY_MS = 250
// 목에서는 관찰 구간 7분을 기다리지 않는다.
const MOCK_OBSERVE_MS = 20_000
const ACTIVE: readonly string[] = ['PENDING_APPROVAL', 'APPROVED', 'RUNNING', 'MANUAL_ACTION_REQUIRED']

type Stored = Decision & { decisionId: string; target: string; createdAt: string; metrics: MetricSeries[] }

interface State {
  status: Omit<AiopsStatus, 'activeDecisionId'>
  decisions: Stored[]
  events: AiopsEvent[]
  seq: number
  policies: Policy[]
  activePolicy: number
}

const POLICY_TARGETS = ['ecs:was-api', 'db:lockdown']
export const MOCK_INVALID_AI_CALLS = 400

// aiops_policies 문서 (명세 4-2 예시) 에 1-8 표의 WAS 규칙을 더했다. 버전마다 값을 조금씩 달리한다.
function policy(version: number, at: number, p95: number, aiCalls: number): Policy {
  return {
    _id: version,
    aiCallsPerHourLimit: aiCalls,
    targets: {
      'ecs:was-api': {
        minCount: 2,
        maxCount: 6,
        maxStep: 2,
        cooldownOutSec: 300,
        cooldownInSec: 900,
        rules: {
          cpu_high: { threshold: 0.7, forSec: 180, weight: 1.0, direction: 'UP' },
          was_p95_high: { threshold: p95, forSec: 180, weight: 1.0, direction: 'UP' },
          was_req_per_task_high: { threshold: 0.8, forSec: 180, weight: 1.0, direction: 'UP' },
          was_5xx_rate_high: { threshold: 0.02, forSec: 120, weight: 2.0, direction: 'UP' },
        },
      },
      'db:lockdown': { minPoolSize: 10, maxPoolSize: 40, cooldownSec: 180, l1TtlSec: 1800, l2TtlSec: 1800 },
    },
    createdBy: 1,
    createdAt: iso(at),
  }
}

const iso = (ms: number) => new Date(ms).toISOString()
const ymd = (ms: number) => iso(ms).slice(0, 10).replaceAll('-', '')

// 결정 전 15분 ~ 관찰 구간 끝을 30초 간격으로. 결정 시점까지 from → peak 로 오르고, 그 뒤 to 로 간다 (결정적, 난수 없음).
function series(name: string, at: number, from: number, peak: number, to: number): MetricSeries {
  const points: [number, number][] = []
  for (let t = at - 15 * MIN; t <= at + 7 * MIN; t += 30_000) {
    const k = t <= at ? (t - (at - 15 * MIN)) / (15 * MIN) : Math.min(1, (t - at) / (3 * MIN))
    const base = t <= at ? from + (peak - from) * k * k : peak + (to - peak) * k
    points.push([Math.round(t / 1000), Number((base * (1 + 0.03 * Math.sin(t / 47_000))).toFixed(3))])
  }
  return { name, points }
}

function timeline(at: number, steps: [string, number][]) {
  return steps.map(([step, offset]) => ({ at: iso(at + offset), step }))
}

function seed(now: number): State {
  const day = ymd(now)
  const id = (n: number) => `D-${day}-${String(n).padStart(4, '0')}`
  const ev = (n: number) => `E-${day}-${String(n).padStart(4, '0')}`
  const base = { policyVersion: 7, mode: 'AUTO' as ExecutionMode, decidedBy: 'AI' as const, kind: 'ACTION' as const, rollbackOf: null, approvedBy: null, manualCompletedBy: null, aiError: null }
  const sc2 = now - 95 * MIN
  const l1 = now - 19 * MIN
  const l2 = l1 + 7 * MIN
  const l3 = l2 + 7 * MIN
  const lockInput = (level: number) => ({
    window: '15m',
    series: { pgLockWaiting: [14, 19, 23], pgCpu: [0.71, 0.78, 0.83], p95: [0.92, 1.1, 1.32], pgbWaiting: [12, 27, 41] },
    allowedActions: ['DB_LOCKDOWN', 'DB_LOCKDOWN_RELEASE', 'NO_ACTION'],
    recentDecisions: level > 1 ? [id(13 + level - 2)] : [],
  })
  const lockDecision = (n: number, level: number, at: number, status: DecisionStatus, reason: string, confidence: number): Stored => ({
    ...base,
    decisionId: id(n),
    target: 'db:lockdown',
    createdAt: iso(at),
    eventId: ev(40 + level - 1),
    aiInput: lockInput(level),
    aiOutput: { optimize: true, diagnosis: 'DB_BOTTLENECK', target: 'db:lockdown', action: 'DB_LOCKDOWN', params: { level }, reason, confidence },
    aiLatencyMs: 9800 + level * 600,
    guardrail: level === 3 ? { passed: false, violations: ['L3_MANUAL_ONLY'] } : { passed: true, violations: [] },
    status,
    before: { lockdownLevel: level - 1 },
    after: { lockdownLevel: level },
    timeline:
      level === 3
        ? timeline(at, [['DETECTED', -11_000], ['AI_REQUESTED', -10_800], ['AI_DECIDED', 0], ['MANUAL_ACTION_REQUIRED', 400]])
        : timeline(at, [['DETECTED', -11_000], ['AI_REQUESTED', -10_800], ['AI_DECIDED', 0], ['APPLIED', 1000], ['ESCALATED', 7 * MIN]]),
    metrics: [
      series('pgLockWaiting', at, 4 + level * 4, 12 + level * 5, 13 + level * 5),
      series('pgCpu', at, 0.5, 0.7 + level * 0.04, 0.72 + level * 0.04),
      series('p95', at, 0.45, 0.85 + level * 0.15, 0.9 + level * 0.15),
      series('pgbWaiting', at, 0, 8 + level * 11, 12 + level * 11),
    ],
  })
  const lockEvent = (level: number, at: number, from: string | null): AiopsEvent => ({
    eventId: ev(40 + level - 1),
    target: 'postgres:main',
    rules: [
      { name: 'pg_lock_waiting_high', value: 13 + level * 5, threshold: 10, severity: 'critical' },
      { name: 'pgbouncer_waiting', value: 8 + level * 11, threshold: 0, severity: 'warning' },
    ],
    score: 1 + level * 0.4,
    status: level === 3 ? 'DECIDED' : 'CLOSED',
    suppressReason: null,
    escalatedFrom: from,
    openedAt: iso(at - 11_000),
    lastFiredAt: iso(at - 11_000),
    closedAt: level === 3 ? null : iso(at + 7 * MIN),
  })

  return {
    seq: 15,
    policies: [policy(7, now - 3 * 24 * 60 * MIN, 0.8, 20), policy(6, now - 9 * 24 * 60 * MIN, 1.0, 20), policy(5, now - 20 * 24 * 60 * MIN, 1.0, 10)],
    activePolicy: 7,
    status: {
      // SC3 뒤 운영자가 감독 모드로 바꿨다 — 해제 제안이 승인 대기로 들어온다. 결정의 mode 는 결정 시점 스냅샷 (AUTO).
      mode: 'SUPERVISED',
      wasTasks: { running: 4, desired: 4, min: 2, max: 6 },
      p95Ms: 1320,
      error5xxRate: 0.004,
      pgConnUsage: 0.91,
      lockdownLevel: 2,
      stale: [],
    },
    events: [
      lockEvent(3, l3, id(14)),
      lockEvent(2, l2, id(13)),
      lockEvent(1, l1, null),
      {
        eventId: ev(31),
        target: 'ecs:was-api',
        rules: [
          { name: 'was_p95_high', value: 1.04, threshold: 0.8, severity: 'warning' },
          { name: 'was_req_per_task_high', value: 0.92, threshold: 0.8, severity: 'warning' },
        ],
        score: 1.3,
        status: 'CLOSED',
        suppressReason: null,
        escalatedFrom: null,
        openedAt: iso(sc2 - 11_000),
        lastFiredAt: iso(sc2 - 11_000),
        closedAt: iso(sc2 + 7 * MIN),
      },
    ],
    decisions: [
      lockDecision(15, 3, l3, 'MANUAL_ACTION_REQUIRED', 'L2 이후에도 락 대기 세션이 23 으로 늘었고 PgBouncer 대기 41. 일시정지 (L3) 외에 남은 자동 조치가 없음', 0.77),
      lockDecision(14, 2, l2, 'ESCALATED', 'L1 관찰 구간에서 락 대기 · PG CPU · p95 가 개선되지 않음 → 비핵심 쓰기 차단 (L2) 으로 상향', 0.74),
      lockDecision(13, 1, l1, 'ESCALATED', 'WAS CPU 41% 로 여유, PgBouncer 대기 27 · PG 락 대기 19 → DB 병목, WAS 증설 무효', 0.79),
      {
        ...base,
        decisionId: id(12),
        target: 'ecs:was-api',
        createdAt: iso(sc2),
        eventId: ev(31),
        aiInput: {
          window: '15m',
          series: { cpuAvg: [0.78, 0.81], p95: [0.98, 1.04], pgbWaiting: [0, 0] },
          allowedActions: ['SCALE_OUT', 'DB_LOCKDOWN', 'NO_ACTION'],
          recentDecisions: [],
        },
        aiOutput: { optimize: true, diagnosis: 'WAS_SATURATION', target: 'ecs:was-api', action: 'SCALE_OUT', params: { desiredCount: 4 }, reason: '대상당 요청이 처리량의 92%, CPU 81%, DB 대기 없음 → WAS 부족', confidence: 0.82 },
        aiLatencyMs: 11234,
        guardrail: { passed: true, violations: [] },
        status: 'SUCCEEDED',
        before: { desiredCount: 2 },
        after: { desiredCount: 4 },
        timeline: timeline(sc2, [['DETECTED', -11_000], ['AI_REQUESTED', -10_800], ['AI_DECIDED', 0], ['APPLIED', 1000], ['VERIFIED', 7 * MIN]]),
        metrics: [series('p95', sc2, 0.42, 1.04, 0.38), series('cpuAvg', sc2, 0.45, 0.81, 0.47), series('pgbWaiting', sc2, 0, 0, 0)],
      },
    ],
  }
}

let state = seed(Date.now())
// 테스트가 매번 같은 처음 상태에서 시작하게 한다.
export const resetMock = (now = Date.now()) => {
  state = seed(now)
}

const fail = (status: number, code: string, detail?: string): never => {
  throw new ApiError({ status, code, detail })
}
const stateError = () => fail(409, 'ERR_DECISION_STATE', '상태가 바뀌어 처리할 수 없습니다.')

// 읽을 때마다 시간이 지난 만큼 상태를 앞으로 보낸다 (만료 · 관찰 구간 종료).
function advance(now: number) {
  for (const d of state.decisions) {
    const last = Date.parse(d.timeline.at(-1)!.at)
    const ttl = d.status === 'PENDING_APPROVAL' ? 10 * MIN : d.status === 'MANUAL_ACTION_REQUIRED' ? 30 * MIN : null
    if (ttl !== null && now - last > ttl) close(d, 'EXPIRED', now)
    if (d.status === 'RUNNING' && now - last > MOCK_OBSERVE_MS) finish(d, now)
  }
}

function close(d: Stored, status: DecisionStatus, now: number) {
  d.status = status
  d.timeline.push({ at: iso(now), step: status })
  const event = state.events.find((e) => e.eventId === d.eventId)
  if (event && !ACTIVE.includes(status)) Object.assign(event, { status: 'CLOSED', closedAt: iso(now) })
}

function finish(d: Stored, now: number) {
  close(d, 'SUCCEEDED', now)
  d.timeline.at(-1)!.step = 'VERIFIED'
  // 롤백이 끝나야 원 결정을 ROLLED_BACK 으로 닫는다 (202 는 시작일 뿐이다).
  const original = d.kind === 'ROLLBACK' && state.decisions.find((x) => x.decisionId === d.rollbackOf)
  if (original) close(original, 'ROLLED_BACK', now)
  const s = state.status
  if (d.after?.desiredCount !== undefined) s.wasTasks = { ...s.wasTasks, running: d.after.desiredCount, desired: d.after.desiredCount }
  if (d.after?.lockdownLevel !== undefined) {
    s.lockdownLevel = d.after.lockdownLevel
    if (d.after.lockdownLevel === 0) Object.assign(s, { p95Ms: 430, pgConnUsage: 0.62, error5xxRate: 0.001 })
  }
}

function apply(d: Stored, now: number) {
  d.status = 'RUNNING'
  d.timeline.push({ at: iso(now), step: 'APPLIED' })
}

// 수동 조치 뒤 Agent 가 락다운 해제를 제안한다. 실행 모드에 따라 승인 대기 · 자동 실행 · 기록만 한다.
function proposeRelease(now: number) {
  const mode = state.status.mode
  if (mode === 'OFF') return
  state.seq += 1
  const decisionId = `D-${ymd(now)}-${String(state.seq).padStart(4, '0')}`
  const status: DecisionStatus = mode === 'SUPERVISED' ? 'PENDING_APPROVAL' : mode === 'AUTO' ? 'RUNNING' : 'DRY_RUN'
  const level = state.status.lockdownLevel
  state.decisions.unshift({
    decisionId,
    target: 'db:lockdown',
    createdAt: iso(now),
    eventId: null,
    kind: 'ACTION',
    rollbackOf: null,
    policyVersion: 7,
    mode,
    decidedBy: 'AI',
    aiInput: { window: '15m', series: { pgLockWaiting: [9, 4, 1], p95: [0.7, 0.52, 0.44] }, allowedActions: ['DB_LOCKDOWN_RELEASE', 'NO_ACTION'], recentDecisions: [] },
    aiOutput: { optimize: true, diagnosis: 'TRANSIENT', target: 'db:lockdown', action: 'DB_LOCKDOWN_RELEASE', params: {}, reason: '수동 조치 뒤 락 대기가 1 로 줄고 p95 440ms → 락다운 해제', confidence: 0.86 },
    aiError: null,
    aiLatencyMs: 8700,
    guardrail: { passed: true, violations: [] },
    status,
    before: { lockdownLevel: level },
    after: { lockdownLevel: 0 },
    timeline: timeline(now, status === 'RUNNING' ? [['AI_DECIDED', 0], ['APPLIED', 0]] : [['AI_DECIDED', 0]]),
    approvedBy: null,
    manualCompletedBy: null,
    metrics: [series('pgLockWaiting', now, 23, 9, 1), series('p95', now, 1.32, 0.7, 0.44)],
  })
}

// 롤백 결정 (명세 1-10): 원 결정의 트리거 · 진단을 싣고, 실제 조치는 before / after 를 뒤집은 복원이다.
function rollback(d: Stored, now: number) {
  state.seq += 1
  state.decisions.unshift({
    ...structuredClone(d),
    decisionId: `D-${ymd(now)}-${String(state.seq).padStart(4, '0')}`,
    createdAt: iso(now),
    kind: 'ROLLBACK',
    rollbackOf: d.decisionId,
    mode: state.status.mode,
    status: 'RUNNING',
    before: d.after,
    after: d.before,
    guardrail: { passed: true, violations: [] },
    timeline: [{ at: iso(now), step: 'APPLIED' }],
    approvedBy: 1,
    metrics: d.metrics.map((m) => series(m.name, now, m.points.at(-1)?.[1] ?? 0, m.points.at(-1)?.[1] ?? 0, (m.points.at(-1)?.[1] ?? 0) * 1.1)),
  })
}

const summary = (d: Stored): DecisionSummary => ({
  decisionId: d.decisionId,
  target: d.target,
  diagnosis: d.aiOutput?.diagnosis ?? null,
  action: d.aiOutput?.action ?? null,
  params: d.aiOutput?.params ?? null,
  status: d.status,
  createdAt: d.createdAt,
  kind: d.kind,
  rollbackOf: d.rollbackOf,
  eventId: d.eventId,
  before: d.before,
  after: d.after,
})
const page = <T,>(items: T[]) => ({ items, page: 0, size: items.length, totalCount: items.length })

type Body = { comment?: string; mode?: ExecutionMode; aiCallsPerHourLimit?: unknown; targets?: unknown } | undefined

function policyRoute(method: string, path: string, body: Body, now: number): unknown {
  if (method === 'GET' && path === '/policies') {
    const items: PolicyVersion[] = state.policies.map((p) => ({ version: p._id, createdBy: p.createdBy, createdAt: p.createdAt, active: p._id === state.activePolicy }))
    return page(items)
  }
  if (method === 'GET' && path === '/policies/current') return state.policies.find((p) => p._id === state.activePolicy)
  if (method === 'PUT' && path === '/policies') {
    if (typeof body?.targets !== 'object' || body.targets === null || typeof body.aiCallsPerHourLimit !== 'number') return fail(400, 'ERR_INVALID_INPUT')
    if (Object.keys(body.targets).some((t) => !POLICY_TARGETS.includes(t))) return fail(400, 'ERR_TARGET_NOT_ALLOWED', 'target not allowed')
    if (body.aiCallsPerHourLimit === MOCK_INVALID_AI_CALLS) return fail(400, 'ERR_POLICY_INVALID', 'policy out of range')
    const version = Math.max(...state.policies.map((p) => p._id)) + 1
    state.policies.unshift({ ...(structuredClone(body) as Policy), _id: version, createdBy: 1, createdAt: iso(now) })
    state.activePolicy = version
    return { version }
  }
  const m = /^\/policies\/(\d+)\/activate$/.exec(path)
  if (method === 'POST' && m && state.policies.some((p) => p._id === Number(m[1]))) {
    state.activePolicy = Number(m[1])
    return { version: state.activePolicy }
  }
  return fail(404, 'ERR_NOT_FOUND')
}

function route(method: string, url: URL, body: Body, now: number): unknown {
  advance(now)
  const path = url.pathname.replace(/^\/api\/v1\/aiops/, '')
  const q = url.searchParams
  if (method === 'GET' && path === '/status') {
    return { ...state.status, activeDecisionId: state.decisions.find((d) => ACTIVE.includes(d.status))?.decisionId ?? null }
  }
  if (method === 'PUT' && path === '/mode') {
    const mode = body?.mode
    if (!mode || !['OFF', 'DRY_RUN', 'SUPERVISED', 'AUTO'].includes(mode)) return fail(400, 'ERR_INVALID_INPUT')
    state.status.mode = mode
    return { mode }
  }
  if (path.startsWith('/policies')) return policyRoute(method, path, body, now)
  if (method === 'GET' && path === '/events') {
    return page(state.events.filter((e) => (!q.get('status') || e.status === q.get('status')) && (!q.get('target') || e.target === q.get('target'))))
  }
  if (method === 'GET' && path === '/decisions') {
    return page(state.decisions.filter((d) => (!q.get('status') || d.status === q.get('status')) && (!q.get('target') || d.target === q.get('target'))).map(summary))
  }
  const m = /^\/decisions\/([^/]+)(?:\/([a-z-]+))?$/.exec(path)
  const d = m && state.decisions.find((x) => x.decisionId === m[1])
  if (!m) return fail(404, 'ERR_NOT_FOUND')
  if (!d) return fail(404, 'ERR_DECISION_NOT_FOUND', '결정을 찾을 수 없습니다.')
  const sub = m[2]
  if (method === 'GET' && !sub) {
    // 목에서만 쓰는 필드는 빼고 aiops_decisions 문서 형태로 준다.
    return Object.fromEntries(Object.entries(d).filter(([k]) => !['metrics', 'decisionId', 'target', 'createdAt'].includes(k)))
  }
  if (method === 'GET' && sub === 'metrics') {
    // 아직 오지 않은 시각의 점은 없다 — 지금까지만 준다.
    const series = d.metrics.map((m) => ({ ...m, points: m.points.filter(([sec]) => sec * 1000 <= now) }))
    const points = series.flatMap((m) => m.points.map((p) => p[0]))
    return { from: iso(Math.min(...points) * 1000), to: iso(Math.max(...points) * 1000), series } satisfies DecisionMetrics
  }
  if (method !== 'POST') return fail(405, 'ERR_METHOD_NOT_ALLOWED')
  if (body?.comment?.includes('#409')) {
    if (d.status === 'PENDING_APPROVAL' || d.status === 'MANUAL_ACTION_REQUIRED') close(d, 'EXPIRED', now)
    return stateError()
  }
  switch (sub) {
    case 'approve':
      if (d.status !== 'PENDING_APPROVAL') return stateError()
      d.approvedBy = 1
      d.timeline.push({ at: iso(now), step: 'APPROVED' })
      apply(d, now)
      return { status: d.status }
    case 'reject':
      if (d.status !== 'PENDING_APPROVAL') return stateError()
      close(d, 'REJECTED', now)
      return { status: d.status }
    case 'manual-complete':
      if (d.status !== 'MANUAL_ACTION_REQUIRED') return stateError()
      d.manualCompletedBy = 1
      close(d, 'MANUAL_DONE', now)
      proposeRelease(now)
      return { status: d.status }
    case 'rollback':
      // 이미 롤백이 진행 중이면 다시 시작하지 않는다.
      if (d.status !== 'SUCCEEDED' || d.kind !== 'ACTION' || state.decisions.some((x) => x.rollbackOf === d.decisionId)) return stateError()
      rollback(d, now)
      return { status: 'RUNNING' }
    default:
      return fail(404, 'ERR_NOT_FOUND')
  }
}

export async function mockFetch<T>(path: string, { method = 'GET', body, signal }: CallOptions): Promise<T> {
  await new Promise((resolve) => setTimeout(resolve, LATENCY_MS))
  if (signal?.aborted) throw new DOMException('aborted', 'AbortError')
  // React Query 가 받은 객체를 목 상태와 나눠 갖지 않도록 복사해서 준다.
  return structuredClone(route(method, new URL(path, 'http://mock'), body as Body, Date.now())) as T
}
