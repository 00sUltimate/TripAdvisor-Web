import type { DecisionStatus } from '../../ui/statusData'
import { ApiError, apiFetch } from './client'
import type { ExecutionMode } from './endpoints'

// AIOps Agent 콘솔 API (명세 4-7). ALB 가 /api/v1/aiops/* 를 Agent 로 보내고, Agent 는 WAS 와 같은 JWT 로 ADMIN 만 받는다.
export type { DecisionStatus }
export type DecisionAction = 'SCALE_OUT' | 'SCALE_IN' | 'DB_LOCKDOWN' | 'DB_LOCKDOWN_RELEASE' | 'NO_ACTION'
export type ActionParams = { desiredCount?: number; level?: number }

export interface AiopsStatus {
  mode: ExecutionMode
  wasTasks: { running: number; desired: number; min: number; max: number }
  p95Ms: number
  error5xxRate: number // 비율 (0~1)
  pgConnUsage: number // 비율 (0~1)
  lockdownLevel: number // 0 이면 락다운 없음
  stale: string[]
  activeDecisionId: string | null
}

export interface DecisionSummary {
  decisionId: string
  target: string
  diagnosis: string | null
  action: DecisionAction | null
  // 명세 목록 필드 밖이다. 오면 L1 · L2 · L3 를 구분해 보이고, 없으면 조치 이름만 보인다.
  params?: ActionParams | null
  status: DecisionStatus
  createdAt: string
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
  action: DecisionAction
  params: ActionParams
  reason: string
  confidence: number
}

// aiops_decisions 문서 (명세 4-2). 식별자는 경로의 decisionId 를 쓴다.
export interface Decision {
  eventId: string | null
  kind: 'ACTION' | 'ROLLBACK'
  rollbackOf: string | null
  policyVersion: number
  mode: ExecutionMode
  decidedBy: 'AI' | 'DEFAULT_POLICY'
  aiInput: unknown
  aiOutput: AiOutput | null
  aiError: string | null
  aiLatencyMs: number | null
  guardrail: { passed: boolean; violations: string[] }
  status: DecisionStatus
  before: Record<string, number> | null
  after: Record<string, number> | null
  timeline: { at: string; step: string }[]
  approvedBy: number | null
  manualCompletedBy: number | null
}

export interface MetricSeries {
  name: string
  points: [number, number][] // [epochSec, value]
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

// Agent 는 별도 배포물이라 계약이 어긋날 수 있다 — 화면이 깨지기 전에 형태가 틀린 응답을 오류로 바꾼다.
function expectShape<T>(value: T, ok: (v: T) => boolean): T {
  if (!value || typeof value !== 'object' || !ok(value)) throw new ApiError({ status: 200, code: 'ERR_UNKNOWN', detail: 'malformed AIOps response' })
  return value
}
const isPage = <T,>(v: Page<T>) => Array.isArray(v.items)

const BASE = '/api/v1/aiops'
export const AIOPS_PAGE_SIZE = 20
const LOOKUP_PAGE_SIZE = 50

export const fetchAiopsStatus = async (signal?: AbortSignal) =>
  expectShape(await call<AiopsStatus>(`${BASE}/status`, { signal }), (v) => typeof v.wasTasks === 'object' && v.wasTasks !== null && Array.isArray(v.stale))

export const fetchDecisions = async (signal?: AbortSignal) =>
  expectShape(await call<Page<DecisionSummary>>(`${BASE}/decisions?page=0&size=${AIOPS_PAGE_SIZE}`, { signal }), isPage)

// status 를 주면 그 상태의 이벤트만, 없으면 최근 이벤트를 넉넉히 받는다 (결정 상세의 트리거 조회용).
export const fetchEvents = async (status: string | null, signal?: AbortSignal) => {
  const params = new URLSearchParams({ page: '0', size: String(status ? AIOPS_PAGE_SIZE : LOOKUP_PAGE_SIZE) })
  if (status) params.set('status', status)
  return expectShape(await call<Page<AiopsEvent>>(`${BASE}/events?${params}`, { signal }), isPage)
}

export const fetchDecision = async (decisionId: string, signal?: AbortSignal) =>
  expectShape(await call<Decision>(`${BASE}/decisions/${decisionId}`, { signal }), (v) => Array.isArray(v.timeline) && typeof v.guardrail === 'object')

export const fetchDecisionMetrics = async (decisionId: string, signal?: AbortSignal) =>
  expectShape(await call<DecisionMetrics>(`${BASE}/decisions/${decisionId}/metrics`, { signal }), (v) => Array.isArray(v.series))

export type DecisionCommand = 'approve' | 'reject' | 'rollback' | 'manual-complete'
// 코멘트는 선택이다 — 비었으면 보내지 않는다.
export const postDecisionCommand = (decisionId: string, command: DecisionCommand, comment: string) =>
  call<unknown>(`${BASE}/decisions/${decisionId}/${command}`, { method: 'POST', body: comment.trim() ? { comment: comment.trim() } : {} })

export const putMode = (mode: ExecutionMode) => call<unknown>(`${BASE}/mode`, { method: 'PUT', body: { mode } })
