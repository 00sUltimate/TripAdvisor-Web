import type { ActionParams, ActionValues, AiopsEvent, Decision, DecisionCommand, DecisionSummary } from '../../lib/api/aiops'

// 명세 1-10 · 1-11 의 대기 시간 · 관찰 구간 (`[가정]` 값).
export const PENDING_TTL_MS = 10 * 60_000
export const MANUAL_TTL_MS = 30 * 60_000
export const OBSERVE_MS = (2 + 5) * 60_000
export const REFRESH_MS = 30_000

export const DECISION_STATE_CHANGED = '상태가 바뀌어 처리할 수 없습니다.'
// 확인 모달이 열린 사이 갱신으로 그 조치를 더 할 수 없게 됐을 때.
export const STATE_MOVED = '상태가 바뀌었어요. 지금 상태를 확인해 주세요.'
export const DECISION_NOT_FOUND = '결정을 찾을 수 없어요.'
export const SESSION_CHANGED = '세션이 바뀌어 처리하지 못했어요. 다시 시도해 주세요.'
export const NO_EVENTS = '최근 24시간 동안 감지된 이벤트가 없어요.'
export const STALE_WARNING = '지표 수집 지연'

// 형식이 틀린 :decisionId 는 요청하지 않고 대시보드로 보낸다 (예: D-20261224-0014).
export const parseDecisionId = (raw: string | undefined) => (raw && /^D-\d{8}-\d{1,10}$/.test(raw) ? raw : null)

export const formatAction = (action: string | null | undefined, params?: ActionParams | null) => {
  if (!action) return '—'
  if (params?.level !== undefined) return `${action} L${params.level}`
  if (params?.desiredCount !== undefined) return `${action} → ${params.desiredCount}`
  return action
}
export const percent = (ratio: number, digits = 1) => `${(ratio * 100).toFixed(digits)}%`
// 롤백 등 실제로 바뀌는 값 (before → after). 예: desiredCount 4 → 2
export function formatChange(before: ActionValues | null | undefined, after: ActionValues | null | undefined): string {
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])]
  if (keys.length === 0) return '—'
  return keys.map((k) => `${k} ${before?.[k] ?? '—'} → ${after?.[k] ?? '—'}`).join(', ')
}

// 감지 규칙 값의 단위 (명세 1-8 표). 모르는 규칙은 원문 숫자를 그대로 보인다.
const ms = (v: number) => `${Math.round(v * 1000)}ms`
const pct = (v: number) => percent(v, 0)
const RULE_FORMAT: Record<string, (v: number) => string> = {
  was_p95_high: ms,
  cpu_high: pct,
  was_cpu_high: pct,
  was_req_per_task_high: pct,
  was_5xx_rate_high: (v) => percent(v),
  pg_conn_usage_high: pct,
  pg_cpu_high: pct,
}
export const formatRuleValue = (rule: string, v: number) => (RULE_FORMAT[rule] ?? String)(v)

export interface ActionSpec {
  command: DecisionCommand
  label: string
  title: string
  description: string
  variant: 'primary' | 'secondary' | 'danger'
  done: string
}

const APPROVE: ActionSpec = { command: 'approve', label: '승인', title: '이 결정을 승인할까요?', description: '이 조치의 실행을 승인합니다. Agent가 실행 후 상태를 검증합니다.', variant: 'primary', done: '승인했어요. 실행을 시작해요.' }
const REJECT: ActionSpec = { command: 'reject', label: '거절', title: '이 결정을 거절할까요?', description: '이 조치의 실행을 거절합니다. 운영 이력에 사유가 기록됩니다.', variant: 'secondary', done: '결정을 거절했어요.' }
const MANUAL_DONE: ActionSpec = { command: 'manual-complete', label: '조치 완료 표시', title: '수동 조치를 완료했나요?', description: '런북에 따른 조치를 확인한 뒤 완료 처리합니다. Agent는 상태를 평가하고 해제 결정을 제안합니다.', variant: 'primary', done: '수동 조치를 완료로 표시했어요.' }
// 시안 문구의 '조치 전 값' 에는 실제 before 값을 끼운다. 값이 없으면 값 없이 같은 문장을 쓴다.
const rollbackSpec = (before: ActionValues | null | undefined): ActionSpec => {
  const entries = Object.entries(before ?? {})
  // 조사가 값에 붙으면 받침에 따라 틀리므로 닫는 괄호 뒤에 붙인다.
  const target = entries.length > 0 ? `조치 전 값 (${entries.map(([k, v]) => `${k}: ${v}`).join(', ')}) 으로` : '조치 전 값으로'
  return { command: 'rollback', label: '롤백', title: '이 결정을 롤백할까요?', description: `${target} 복원하는 롤백 결정을 생성합니다.`, variant: 'danger', done: '롤백을 시작했어요.' }
}

// 상태별 버튼 (명세 S07 3-2, A08 AC). 승인 대기는 [승인] [거절], 수동 조치는 승인 없이 [조치 완료 표시] (런북은 따로),
// 성공한 조치는 [롤백]. 롤백 결정을 다시 롤백하는 경로는 명세에 없어 보이지 않는다. 그 밖 (진행 중 · 종결) 은 버튼이 없다.
export function decisionActions(decision: { status: string; kind: string; before?: ActionValues | null }): ActionSpec[] {
  switch (decision.status) {
    case 'PENDING_APPROVAL':
      return [APPROVE, REJECT]
    case 'MANUAL_ACTION_REQUIRED':
      return [MANUAL_DONE]
    case 'SUCCEEDED':
      return decision.kind === 'ACTION' ? [rollbackSpec(decision.before)] : []
    default:
      return []
  }
}

// 대기 상태에 들어간 뒤로는 타임라인에 새 단계가 붙지 않는다 — 마지막 단계 시각을 대기 시작으로 본다.
// shortcut: 문서에 만료 시각 필드가 없어 화면이 계산한다, Agent 가 expiresAt 을 내주면 그것으로 바꾼다.
export function expiresAt(decision: { status: string; timeline: Decision['timeline'] }): number | null {
  const ttl = decision.status === 'PENDING_APPROVAL' ? PENDING_TTL_MS : decision.status === 'MANUAL_ACTION_REQUIRED' ? MANUAL_TTL_MS : null
  const last = decision.timeline.at(-1)
  if (ttl === null || !last) return null
  const start = Date.parse(last.at)
  return Number.isNaN(start) ? null : start + ttl
}

export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

// 관찰 구간 (적용 후 2분 안정화 + 5분) 진행률, 0~100. 아직 적용 전이면 0.
export function observeProgress(decision: Pick<Decision, 'timeline'>, now: number): number {
  const applied = decision.timeline.find((s) => s.step === 'APPLIED')
  if (!applied) return 0
  return Math.min(100, Math.max(0, Math.round(((now - Date.parse(applied.at)) / OBSERVE_MS) * 100)))
}

// 차트의 결정 시점 — AI (또는 기본 정책) 가 결정한 단계, 없으면 첫 단계.
export function decidedAt(decision: Pick<Decision, 'timeline'>): number | null {
  const step = decision.timeline.find((s) => s.step === 'AI_DECIDED') ?? decision.timeline[0]
  return step ? Date.parse(step.at) : null
}

// ESCALATED 의 재진단 결정. 재진단 이벤트의 escalatedFrom (명세 4-2) 이 이 결정을 가리키면 그 이벤트로 만든 결정이다.
// shortcut: 목록 항목에 eventId 가 없거나 escalatedFrom 이 없는 응답이면, 전역 뮤텍스로 활성 결정이 하나뿐인 점에 기대
// 바로 다음에 만든 결정으로 추정한다 — Agent 가 목록에 eventId 를 내주면 추정 분기를 지운다.
export function nextDecision(list: DecisionSummary[], events: AiopsEvent[], decisionId: string): DecisionSummary | null {
  const reDiagnosis = events.find((e) => e.escalatedFrom === decisionId)
  if (reDiagnosis) return list.find((d) => d.eventId === reDiagnosis.eventId) ?? null
  const self = list.find((d) => d.decisionId === decisionId)
  if (!self) return null
  const after = list.filter((d) => Date.parse(d.createdAt) > Date.parse(self.createdAt))
  return after.reduce<DecisionSummary | null>((best, d) => (!best || Date.parse(d.createdAt) < Date.parse(best.createdAt) ? d : best), null)
}

export const ACTIVE_STATUSES: readonly string[] = ['PENDING_APPROVAL', 'APPROVED', 'RUNNING', 'MANUAL_ACTION_REQUIRED']

// 이 결정을 되돌리는 중인 롤백 결정. 로컬 플래그가 아니라 목록으로 판정해야 새로고침 뒤에도 같다.
// shortcut: 목록 첫 페이지 (최신 20건) 에서만 찾는다, 롤백 뒤 결정이 20건 넘게 쌓이면 놓친다 — 원 결정에 롤백 id 가 실리면 그것으로 바꾼다.
export function pendingRollback(list: DecisionSummary[] | undefined, decisionId: string): DecisionSummary | undefined {
  return list?.find((d) => d.rollbackOf === decisionId && ACTIVE_STATUSES.includes(d.status))
}

export const STEP_LABELS: Record<string, string> = {
  DETECTED: '감지',
  AI_REQUESTED: 'AI 요청',
  AI_DECIDED: 'AI 응답',
  APPROVED: '승인',
  REJECTED: '거절',
  APPLIED: '적용',
  VERIFIED: '검증',
  ESCALATED: '상향',
  MANUAL_ACTION_REQUIRED: '수동 조치 대기',
  MANUAL_DONE: '수동 조치 완료',
  EXPIRED: '만료',
  ROLLED_BACK: '롤백됨',
}

export const GUARDRAIL_LABELS: Record<string, string> = {
  TARGET_NOT_ALLOWED: '허용 대상 아님',
  OUT_OF_RANGE: '범위 초과',
  COOLDOWN: '쿨다운 중',
  ACTIVE_DECISION: '활성 결정 있음',
  LOW_CONFIDENCE: '신뢰도 미달',
  L3_MANUAL_ONLY: 'L3 자동 실행 금지 → 수동 권고',
  DEPLOYMENT_IN_PROGRESS: '배포 진행 중',
}

export const RESULT_TEXT: Record<string, string> = {
  SUCCEEDED: '관찰 구간에서 지표가 회복되어 조치가 성공했어요.',
  ROLLED_BACK: '조치를 조치 전 값으로 되돌렸어요.',
  ROLLBACK_FAILED: '롤백에 실패했어요. 현재 값을 직접 확인해 주세요.',
  ESCALATED: '관찰 구간에서 개선되지 않아 상향 대응으로 넘겼어요.',
  FAILED: '조치를 적용하지 못했어요.',
  REJECTED: '조치가 거절되어 실행되지 않았어요.',
  EXPIRED: '대기 시간이 지나 만료됐어요. 실행되지 않았어요.',
  NEEDS_REVIEW: 'AI 신뢰도가 낮아 실행하지 않았어요.',
  AI_FAILED: 'AI 판단이 실패했고 기본 정책도 조치하지 않았어요.',
  NO_ACTION: '조치가 필요하지 않다고 판단했어요.',
  DRY_RUN: '모의 실행 모드라 판단만 기록했어요.',
  MANUAL_DONE: '운영자가 수동 조치를 마쳤어요.',
}
