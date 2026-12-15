import type { DecisionStatus } from '../../ui/statusData'
import { ApiError, apiFetch } from './client'
import type { ExecutionMode } from './endpoints'

// AIOps Agent 콘솔 API (명세 4-7). ALB 가 /api/v1/aiops/* 를 Agent 로 보내고, Agent 는 WAS 와 같은 JWT 로 ADMIN 만 받는다.
export type { DecisionStatus }
// 열거형은 Agent 가 값을 늘릴 수 있다 — 모르는 값도 받아 원문 그대로 보인다 (응답 전체를 버리지 않는다).
export type Open<T extends string> = T | (string & {})
export type DecisionAction = 'SCALE_OUT' | 'SCALE_IN' | 'DB_LOCKDOWN' | 'DB_LOCKDOWN_RELEASE' | 'NO_ACTION'
export type DecisionKind = 'ACTION' | 'ROLLBACK'
export type ActionParams = { desiredCount?: number; level?: number }
export type ActionValues = Record<string, number>

export const EXECUTION_MODES: readonly ExecutionMode[] = ['OFF', 'DRY_RUN', 'SUPERVISED', 'AUTO']
export const isKnownMode = (v: string): v is ExecutionMode => (EXECUTION_MODES as readonly string[]).includes(v)

export interface AiopsStatus {
  mode: Open<ExecutionMode>
  wasTasks: { running: number; desired: number; min: number; max: number }
  p95Ms: number
  error5xxRate: number // 비율 (0~1)
  pgConnUsage: number // 비율 (0~1)
  lockdownLevel: number // 0 이면 락다운 없음
  stale: string[]
  activeDecisionId: string | null
}

// 명세 목록 필드 (decisionId · target · diagnosis · action · status · createdAt) 에 결정 문서 (4-2) 의 같은 이름 필드를 더 받는다.
// 오면 L1 · L2 · L3 와 롤백 (원 결정 · 복원 값) 을 구분해 보이고, 없으면 명세 필드만으로 보인다.
export interface DecisionSummary {
  decisionId: string
  target: string
  diagnosis: string | null
  action: Open<DecisionAction> | null
  status: Open<DecisionStatus>
  createdAt: string
  params?: ActionParams | null
  kind?: Open<DecisionKind>
  rollbackOf?: string | null
  eventId?: string | null
  before?: ActionValues | null
  after?: ActionValues | null
}

export interface EventRule {
  name: string
  value: number
  threshold: number
  severity: string
}
export interface AiopsEvent {
  eventId: string
  target: string
  rules: EventRule[]
  score: number
  status: string
  suppressReason: string | null
  escalatedFrom: string | null
  openedAt: string
  lastFiredAt: string
  closedAt: string | null
}

export interface AiOutput {
  optimize: boolean
  diagnosis: string
  target: string
  action: Open<DecisionAction>
  params: ActionParams
  reason: string
  confidence: number
}

// aiops_decisions 문서 (명세 4-2). 식별자는 경로의 decisionId 를 쓴다.
export interface Decision {
  eventId: string | null
  kind: Open<DecisionKind>
  rollbackOf: string | null
  policyVersion: number
  mode: Open<ExecutionMode>
  decidedBy: Open<'AI' | 'DEFAULT_POLICY'>
  aiInput: unknown
  aiOutput: AiOutput | null
  aiError: string | null
  aiLatencyMs: number | null
  guardrail: { passed: boolean; violations: string[] }
  status: Open<DecisionStatus>
  before: ActionValues | null
  after: ActionValues | null
  timeline: { at: string; step: string }[]
  approvedBy: number | null
  manualCompletedBy: number | null
}

export interface MetricSeries {
  name: string
  points: [number, number | null][] // [epochSec, value], 수집 공백은 null
}
export interface DecisionMetrics {
  from: string
  to: string
  series: MetricSeries[]
}

export interface Page<T> {
  items: T[]
  page: number
  size: number
  totalCount: number
}

// aiops_policies 문서 (명세 4-2). 화면은 숫자 값만 고치고, 모르는 필드는 그대로 다시 보낸다.
export interface PolicyRule {
  direction?: string
  [key: string]: unknown
}
export interface PolicyTarget {
  rules?: Record<string, PolicyRule>
  [key: string]: unknown
}
export interface Policy {
  _id: number
  aiCallsPerHourLimit: number
  targets: Record<string, PolicyTarget>
  createdBy?: number | null
  createdAt: string
  [key: string]: unknown
}
export interface PolicyVersion {
  version: number
  createdBy?: number | null
  createdAt: string
  active: boolean
}

export interface CallOptions {
  method?: string
  body?: unknown
  signal?: AbortSignal
}

// 개발 서버에서 VITE_AIOPS_MOCK=true 일 때만 메모리 목을 쓴다. 조건이 운영 빌드에서 false 로 접혀 목 모듈이 번들에서 빠진다.
function call<T>(path: string, options: CallOptions = {}): Promise<T> {
  if (import.meta.env.DEV && import.meta.env.VITE_AIOPS_MOCK === 'true') {
    return import('../../features/aiops/mock/mockAiops').then((mock) => mock.mockFetch<T>(path, options))
  }
  return apiFetch<T>(path, { ...options, auth: true })
}

// Agent 는 별도 배포물이라 계약이 어긋날 수 있다 — 화면이 렌더 중에 깨지기 전에 형태가 틀린 응답을 오류로 바꾼다.
// 화면이 읽는 필드만 검사한다. 열거형은 문자열인지만 보고, 모르는 값은 화면이 원문으로 보인다.
type Check = (v: unknown) => boolean
const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const str: Check = (v) => typeof v === 'string'
const num: Check = (v) => typeof v === 'number' && Number.isFinite(v)
const bool: Check = (v) => typeof v === 'boolean'
const nullable = (c: Check): Check => (v) => v === null || c(v)
const optional = (c: Check): Check => (v) => v === undefined || v === null || c(v)
const arrayOf = (c: Check): Check => (v) => Array.isArray(v) && v.every(c)
const shape = (fields: Record<string, Check>): Check => (v) => obj(v) && Object.entries(fields).every(([k, c]) => c(v[k]))
const numbers: Check = (v) => obj(v) && Object.values(v).every(num)

const statusShape = shape({
  mode: str,
  wasTasks: shape({ running: num, desired: num, min: num, max: num }),
  p95Ms: num,
  error5xxRate: num,
  pgConnUsage: num,
  lockdownLevel: num,
  stale: arrayOf(str),
  activeDecisionId: nullable(str),
})
const summaryShape = shape({
  decisionId: str,
  target: str,
  diagnosis: nullable(str),
  action: nullable(str),
  status: str,
  createdAt: str,
  params: optional(numbers),
  kind: optional(str),
  rollbackOf: optional(str),
  eventId: optional(str),
  before: optional(numbers),
  after: optional(numbers),
})
const eventShape = shape({
  eventId: str,
  target: str,
  status: str,
  escalatedFrom: nullable(str),
  rules: arrayOf(shape({ name: str, value: num, threshold: num, severity: str })),
})
const decisionShape = shape({
  eventId: nullable(str),
  kind: str,
  rollbackOf: nullable(str),
  policyVersion: num,
  mode: str,
  decidedBy: str,
  aiOutput: nullable(shape({ diagnosis: str, action: str, params: numbers, reason: str, confidence: num })),
  aiError: nullable(str),
  aiLatencyMs: nullable(num),
  guardrail: shape({ passed: bool, violations: arrayOf(str) }),
  status: str,
  before: nullable(numbers),
  after: nullable(numbers),
  timeline: arrayOf(shape({ at: str, step: str })),
})
const point: Check = (p) => Array.isArray(p) && p.length === 2 && num(p[0]) && nullable(num)(p[1])
const metricsShape = shape({ series: arrayOf(shape({ name: str, points: arrayOf(point) })) })
const recordOf = (c: Check): Check => (v) => obj(v) && Object.values(v).every(c)
const policyShape = shape({
  _id: num,
  aiCallsPerHourLimit: num,
  targets: recordOf((t) => obj(t) && optional(recordOf(shape({ direction: optional(str) })))(t.rules)),
  createdBy: optional(num),
  createdAt: str,
})
const policyVersionShape = shape({ version: num, createdBy: optional(num), createdAt: str, active: bool })
const pageOf = (item: Check): Check => shape({ items: arrayOf(item) })

function expectShape<T>(value: T, ok: Check): T {
  if (!ok(value)) throw new ApiError({ status: 200, code: 'ERR_UNKNOWN', detail: 'malformed AIOps response' })
  return value
}

const BASE = '/api/v1/aiops'
export const AIOPS_PAGE_SIZE = 20
const LOOKUP_PAGE_SIZE = 50

export const fetchAiopsStatus = async (signal?: AbortSignal) => expectShape(await call<AiopsStatus>(`${BASE}/status`, { signal }), statusShape)

export const fetchDecisions = async (signal?: AbortSignal) =>
  expectShape(await call<Page<DecisionSummary>>(`${BASE}/decisions?page=0&size=${AIOPS_PAGE_SIZE}`, { signal }), pageOf(summaryShape))

// status 를 주면 그 상태의 이벤트만, 없으면 최근 이벤트를 넉넉히 받는다 (결정 상세의 트리거 · 재진단 조회용).
export const fetchEvents = async (status: string | null, signal?: AbortSignal) => {
  const params = new URLSearchParams({ page: '0', size: String(status ? AIOPS_PAGE_SIZE : LOOKUP_PAGE_SIZE) })
  if (status) params.set('status', status)
  return expectShape(await call<Page<AiopsEvent>>(`${BASE}/events?${params}`, { signal }), pageOf(eventShape))
}

export const fetchDecision = async (decisionId: string, signal?: AbortSignal) =>
  expectShape(await call<Decision>(`${BASE}/decisions/${decisionId}`, { signal }), decisionShape)

export const fetchDecisionMetrics = async (decisionId: string, signal?: AbortSignal) =>
  expectShape(await call<DecisionMetrics>(`${BASE}/decisions/${decisionId}/metrics`, { signal }), metricsShape)

export type DecisionCommand = 'approve' | 'reject' | 'rollback' | 'manual-complete'
// 코멘트는 선택이다 — 비었으면 보내지 않는다.
export const postDecisionCommand = (decisionId: string, command: DecisionCommand, comment: string) =>
  call<unknown>(`${BASE}/decisions/${decisionId}/${command}`, { method: 'POST', body: comment.trim() ? { comment: comment.trim() } : {} })

export const putMode = (mode: ExecutionMode) => call<unknown>(`${BASE}/mode`, { method: 'PUT', body: { mode } })

// shortcut: 버전 목록은 첫 페이지 (최근 20개) 만 받는다, 그보다 오래된 버전으로 되돌릴 일이 생기면 페이지를 넘긴다.
export const fetchPolicyVersions = async (signal?: AbortSignal) =>
  expectShape(await call<Page<PolicyVersion>>(`${BASE}/policies?page=0&size=${AIOPS_PAGE_SIZE}`, { signal }), pageOf(policyVersionShape))

export const fetchCurrentPolicy = async (signal?: AbortSignal) => expectShape(await call<Policy>(`${BASE}/policies/current`, { signal }), policyShape)

// 201 이면 새 버전이 만들어져 활성화됐다 (명세 4-7). 본문은 정책 전체이고 mode 는 싣지 않는다.
export const putPolicy = (body: Record<string, unknown>) => call<unknown>(`${BASE}/policies`, { method: 'PUT', body })

export const activatePolicy = (version: number) => call<unknown>(`${BASE}/policies/${version}/activate`, { method: 'POST' })
