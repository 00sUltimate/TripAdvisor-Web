import type { Policy } from '../../../lib/api/aiops'
import { formatRuleValue } from '../aiopsModel'

// 조치 대상 허용 목록 (명세 1-9 가드레일). 이 밖의 대상은 Agent 가 400 ERR_TARGET_NOT_ALLOWED 로 거부한다.
export const ALLOWED_TARGETS: readonly string[] = ['ecs:was-api', 'db:lockdown']

// 위반 항목을 편집 화면에서 강조해야 하는 400 (명세 4-8).
export const POLICY_REJECTIONS: readonly string[] = ['ERR_POLICY_INVALID', 'ERR_TARGET_NOT_ALLOWED']

// 후보 감지 규칙 값 (명세 1-8 의 고정 Prometheus 규칙). 확대 방향 임계값이 이보다 낮으면 후보 알림이 먼저 오지 않아 판정을 놓칠 수 있다.
// shortcut: 명세가 값을 [가정] 으로만 두어 근거 없는 값이다 — 저장을 막지 않고 경고만 한다. Alertmanager 규칙 (WBS 5.2) 이 확정되면 그 값으로 맞춘다.
export const CANDIDATE_THRESHOLDS: Record<string, number> = {
  cpu_high: 0.5,
  was_cpu_high: 0.5,
  was_p95_high: 0.5,
  was_req_per_task_high: 0.5,
  was_5xx_rate_high: 0.01,
  pg_conn_usage_high: 0.6,
  pg_cpu_high: 0.5,
  pg_lock_waiting_high: 5,
}

// 정책 문서에서 사용자가 고친 값. 키는 문서 경로 (fieldKey), 값은 입력 원문이다.
export type Draft = Record<string, string>
export type FieldErrors = Record<string, string>
export interface PolicyField {
  key: string
  path: string[]
  base: number
}
export interface PolicyChange {
  key: string
  path: string[]
  before: number
  after: string
}

// 대상 이름에 어떤 문자가 와도 겹치지 않게 경로 배열 그대로 키로 쓴다.
export const fieldKey = (path: string[]) => JSON.stringify(path)
export const targetKey = (target: string) => fieldKey(['targets', target])
export const formatPath = (path: string[]) => path.join(' › ')

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

// 편집 대상: AI 호출 상한, 대상별 숫자 값 (범위 · 쿨다운 등), 규칙별 숫자 값 (임계값 · 지속 · 가중치). 숫자가 아닌 값은 고치지 않고 그대로 보낸다.
export function policyFields(policy: Policy): PolicyField[] {
  const fields: PolicyField[] = []
  const add = (path: string[], v: unknown) => {
    if (isNumber(v)) fields.push({ key: fieldKey(path), path, base: v })
  }
  add(['aiCallsPerHourLimit'], policy.aiCallsPerHourLimit)
  for (const [target, values] of Object.entries(policy.targets)) {
    for (const [k, v] of Object.entries(values)) add(['targets', target, k], v)
    for (const [rule, ruleValues] of Object.entries(values.rules ?? {})) {
      for (const [k, v] of Object.entries(ruleValues)) add(['targets', target, 'rules', rule, k], v)
    }
  }
  return fields
}

const LABELS: Record<string, string> = {
  aiCallsPerHourLimit: '시간당 AI 호출 상한',
  threshold: '임계값',
  forSec: '지속',
  weight: '가중치',
  minCount: '최소 태스크',
  maxCount: '최대 태스크',
  maxStep: '1회 최대 변경',
  cooldownOutSec: '확대 후 쿨다운',
  cooldownInSec: '축소 후 쿨다운',
  minPoolSize: '최소 풀 크기',
  maxPoolSize: '최대 풀 크기',
  cooldownSec: '단계 변경 후 쿨다운',
  l1TtlSec: 'L1 유지',
  l2TtlSec: 'L2 유지',
}
const UNITS: Record<string, string> = {
  aiCallsPerHourLimit: '회/시간',
  weight: '배',
  minCount: '개',
  maxCount: '개',
  maxStep: '개',
  minPoolSize: '커넥션',
  maxPoolSize: '커넥션',
}
// 임계값 단위는 규칙마다 다르다 (명세 1-8 표). 비율은 0.7 = 70% 처럼 문서 값 그대로 쓴다.
const RATIO_RULES = new Set(['cpu_high', 'was_cpu_high', 'was_req_per_task_high', 'was_5xx_rate_high', 'pg_conn_usage_high', 'pg_cpu_high'])
const THRESHOLD_UNITS: Record<string, string> = { was_p95_high: '초', pg_lock_waiting_high: '세션' }
const INTEGER_KEYS = new Set(['aiCallsPerHourLimit', 'minCount', 'maxCount', 'maxStep', 'minPoolSize', 'maxPoolSize'])
// 가드레일 범위 (명세 1-9): desiredCount 2~6 · 한 번에 ±2 이내, PgBouncer default_pool_size 10~40.
const RANGES: Record<string, [number, number]> = { minCount: [2, 6], maxCount: [2, 6], maxStep: [1, 2], minPoolSize: [10, 40], maxPoolSize: [10, 40] }
// shortcut: 명세에 상한이 없는 값 (가중치 · 지속 · AI 호출 상한 · 쿨다운 · TTL) 은 오타를 막을 만큼만 넉넉히 잡았다, Agent 가 상한을 정하면 그 값으로 맞춘다.
const MAX: Record<string, number> = { weight: 10, forSec: 3600, aiCallsPerHourLimit: 1000 }
const MAX_SEC = 86_400
// 십진수만 받는다 — Number() 는 0x1F · 1e3 · .5e1 도 숫자로 읽는다.
const DECIMAL = /^-?\d+(\.\d+)?$/
const MAX_DIGITS = 15
const MIN_MAX: [string, string][] = [
  ['minCount', 'maxCount'],
  ['minPoolSize', 'maxPoolSize'],
]

const leaf = (path: string[]) => path[path.length - 1]
const ruleOf = (path: string[]) => (path.length === 5 && path[2] === 'rules' ? path[3] : null)

function unitOf(path: string[]): string {
  const k = leaf(path)
  if (k === 'threshold') {
    const rule = ruleOf(path) ?? ''
    return RATIO_RULES.has(rule) ? '비율 0~1' : (THRESHOLD_UNITS[rule] ?? '')
  }
  return UNITS[k] ?? (k.endsWith('Sec') ? '초' : '')
}

export function fieldLabel(path: string[]): string {
  const unit = unitOf(path)
  const label = LABELS[leaf(path)] ?? leaf(path)
  return unit ? `${label} (${unit})` : label
}

// 임계값을 사람이 읽는 값으로 함께 보인다 (예: 0.7 → 70%). 단위가 없는 규칙은 보이지 않는다.
export function fieldHint(path: string[], raw: string): string | undefined {
  const rule = ruleOf(path)
  const v = Number(raw)
  if (leaf(path) !== 'threshold' || !rule || raw.trim() === '' || !Number.isFinite(v)) return undefined
  const shown = formatRuleValue(rule, v)
  return shown === String(v) ? undefined : `= ${shown}`
}

const inputOf = (draft: Draft, f: PolicyField) => draft[f.key] ?? String(f.base)

// 유효 숫자가 double 로 그대로 담기지 않는 입력은 보낼 값이 입력과 달라진다.
function parseDecimal(raw: string): number | string {
  if (!DECIMAL.test(raw)) return '숫자를 입력해 주세요.'
  const [int, frac = ''] = raw.replace('-', '').split('.')
  const digits = (int + frac.replace(/0+$/, '')).replace(/^0+/, '')
  const v = Number(raw)
  if (!Number.isSafeInteger(Math.trunc(v)) || digits.length > MAX_DIGITS) return '정밀도를 넘는 값이에요. 자릿수를 줄여 주세요.'
  return v
}

function checkValue(path: string[], v: number): string | null {
  const k = leaf(path)
  const sec = k.endsWith('Sec')
  if ((INTEGER_KEYS.has(k) || sec) && !Number.isInteger(v)) return '정수로 입력해 주세요.'
  if (v < 0) return '0 이상이어야 해요.'
  const range = RANGES[k]
  if (range && (v < range[0] || v > range[1])) return `${range[0]}~${range[1]} 사이여야 해요 (가드레일 범위).`
  const max = MAX[k] ?? (sec ? MAX_SEC : undefined)
  if (max !== undefined && v > max) return `${max} 이하여야 해요.`
  const rule = ruleOf(path)
  if (k === 'threshold' && rule && RATIO_RULES.has(rule) && v > 1) return '비율이라 0~1 사이여야 해요.'
  return null
}

// 저장 전 검증 (명세 S08 에러 상태). Agent 의 400 은 어느 항목이 틀렸는지 알려 주지 않아 위치는 여기서 찾는다.
export function validatePolicy(policy: Policy, draft: Draft): FieldErrors {
  const errors: FieldErrors = {}
  for (const target of Object.keys(policy.targets)) {
    if (!ALLOWED_TARGETS.includes(target)) errors[targetKey(target)] = `허용 목록 밖 대상이에요. 조치 대상은 ${ALLOWED_TARGETS.join(' · ')} 뿐이에요.`
  }
  const values = new Map<string, number>()
  for (const f of policyFields(policy)) {
    const v = parseDecimal(inputOf(draft, f).trim())
    const message = typeof v === 'string' ? v : checkValue(f.path, v)
    if (message) errors[f.key] = message
    else values.set(f.key, v as number)
  }
  for (const target of Object.keys(policy.targets)) {
    for (const [lo, hi] of MIN_MAX) {
      const min = values.get(fieldKey(['targets', target, lo]))
      const max = values.get(fieldKey(['targets', target, hi]))
      if (min !== undefined && max !== undefined && min > max) errors[fieldKey(['targets', target, hi])] = `${LABELS[lo]} (${min}) 보다 작을 수 없어요.`
    }
  }
  return errors
}

// 저장은 막지 않는 경고 — 확대 방향 임계값이 후보 감지 규칙 값보다 낮을 때. 축소 방향 (DOWN) 규칙은 비교하지 않는다.
export function policyWarnings(policy: Policy, draft: Draft): FieldErrors {
  const warnings: FieldErrors = {}
  for (const f of policyFields(policy)) {
    const rule = ruleOf(f.path)
    const floor = rule === null ? undefined : CANDIDATE_THRESHOLDS[rule]
    if (leaf(f.path) !== 'threshold' || floor === undefined || policy.targets[f.path[1]].rules?.[rule!]?.direction === 'DOWN') continue
    const v = parseDecimal(inputOf(draft, f).trim())
    if (typeof v === 'number' && v < floor) warnings[f.key] = `후보 감지 규칙 값(${formatRuleValue(rule!, floor)})보다 낮아요`
  }
  return warnings
}

// 서버 400 의 강조 위치. 응답에 위치가 없어 (명세 4-8) 직전 정책은 통과했다는 전제로 이번에 바꾼 항목을 표시한다.
// 허용 목록 위반은 클라이언트 허용 목록 밖 대상을, 없으면 (서버 허용 목록이 다르다) 모든 대상을 표시한다.
export const SERVER_REJECTED_FIELD = '서버가 거부한 저장에서 바꾼 값이에요. 범위 · 형식 · 후보 감지 규칙 값을 확인해 주세요.'
export const SERVER_REJECTED_TARGET = '서버가 허용 목록 밖 대상이 있다고 거부했어요. 이 대상도 확인해 주세요.'
export function rejectedMarks(policy: Policy, changes: PolicyChange[], code: string): FieldErrors {
  if (code !== 'ERR_TARGET_NOT_ALLOWED') return Object.fromEntries(changes.map((c) => [c.key, SERVER_REJECTED_FIELD]))
  const all = Object.keys(policy.targets)
  const outside = all.filter((t) => !ALLOWED_TARGETS.includes(t))
  return Object.fromEntries((outside.length > 0 ? outside : all).map((t) => [targetKey(t), SERVER_REJECTED_TARGET]))
}

// 바뀐 항목만 (명세 S08 편집 상태의 변경 전후 비교). 0.70 처럼 같은 수를 다르게 쓴 것은 바뀐 것이 아니다. 숫자가 아닌 입력은 바뀐 것이다.
export function policyChanges(policy: Policy, draft: Draft): PolicyChange[] {
  return policyFields(policy).flatMap((f) => {
    const raw = draft[f.key]
    if (raw === undefined || (typeof parseDecimal(raw.trim()) === 'number' && Number(raw) === f.base)) return []
    return [{ key: f.key, path: f.path, before: f.base, after: raw.trim() }]
  })
}

// 서버가 매기는 필드 (버전 · 작성자 · 시각) 는 빼고, 그 밖의 문서는 모르는 필드까지 그대로 보낸다 (PUT 은 정책 전체를 받는다).
const SERVER_FIELDS = ['_id', 'createdBy', 'createdAt']
export function policyBody(policy: Policy, draft: Draft): Record<string, unknown> {
  const body: Record<string, unknown> = structuredClone(policy)
  for (const k of SERVER_FIELDS) delete body[k]
  for (const change of policyChanges(policy, draft)) {
    let node = body
    for (const k of change.path.slice(0, -1)) node = node[k] as Record<string, unknown>
    node[leaf(change.path)] = Number(change.after)
  }
  return body
}
