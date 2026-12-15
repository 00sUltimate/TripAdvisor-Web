import type { PlanDetail, PlanInput } from '../../lib/api/endpoints'
import { localDate } from '../../lib/localDate'

// WAS TripService 의 일정 규칙과 같은 값이다. 서버 400 은 어느 일차 · 항목인지 알려 주지 않아 저장 전에 같은 규칙으로 위치를 찾는다.
export const MAX_DAYS = 30
export const MAX_ITEMS_PER_DAY = 20
const TITLE_MAX = 100
const DAY_MS = 86_400_000

export const TITLE_HINT = '제목은 1~100자로 입력해 주세요.'
export const DATES_REQUIRED = '시작일과 종료일을 입력해 주세요.'
export const END_BEFORE_START = '종료일은 시작일과 같거나 뒤여야 해요.'
export const PERIOD_TOO_LONG = `여행 기간은 ${MAX_DAYS}일까지예요.`
export const DAY_FULL = `한 일차에는 ${MAX_ITEMS_PER_DAY}개까지 담을 수 있어요. 항목을 줄이거나 다른 일차로 옮겨 주세요.`
export const DAY_OUT_OF_RANGE = '기간 밖 일차예요. 항목을 다른 일차로 옮기거나 지워 주세요.'

export interface EditorItem {
  key: string // 화면에서만 쓰는 식별자 — 순서를 바꿔도 같은 항목의 버튼에 포커스를 돌려주려고 둔다.
  placeId: number
  title: string
  lat: number | null
  lng: number | null
  memo: string | null
}
// days[i] 는 Day i+1 이다. 기간이 줄어도 항목이 남은 일차는 지우지 않고 남긴다 (사용자가 정리한다).
export interface PlanDraft {
  title: string
  startDate: string
  endDate: string
  days: EditorItem[][]
}
export interface PlanErrors {
  title?: string
  period?: string
  days: Record<number, string> // days 의 index → 경고
}

let lastKey = 0
export const newKey = () => `item-${++lastKey}`

// 2027-02-30 처럼 엔진이 다음 달로 넘겨 읽는 값은 왕복 비교로 거부한다.
const isDate = (v: string) => {
  const t = /^\d{4}-\d{2}-\d{2}$/.test(v) ? Date.parse(v) : NaN
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === v
}
// 'YYYY-MM-DD' 는 UTC 자정으로 해석되므로 차이가 정확히 일 단위다. 날짜가 비었거나 틀리면 null.
export function dayCount(startDate: string, endDate: string): number | null {
  if (!isDate(startDate) || !isDate(endDate)) return null
  return Math.round((Date.parse(endDate) - Date.parse(startDate)) / DAY_MS) + 1
}
export const dayDate = (startDate: string, index: number) =>
  isDate(startDate) ? new Date(Date.parse(startDate) + index * DAY_MS).toISOString().slice(0, 10) : null

const validCount = (n: number | null) => (n !== null && n >= 1 && n <= MAX_DAYS ? n : null)

// 기간에 맞춰 일차 수를 늘리고, 기간 밖의 빈 일차만 뒤에서부터 걷어낸다. 기간이 틀렸으면 그대로 둔다 (일차는 최소 하나).
export function fitDays(days: EditorItem[][], startDate: string, endDate: string): EditorItem[][] {
  const n = validCount(dayCount(startDate, endDate))
  if (n === null) return days.length > 0 ? days : [[]]
  const out = days.slice()
  while (out.length < n) out.push([])
  while (out.length > n && out.at(-1)!.length === 0) out.pop()
  return out
}

export function validatePlan(draft: PlanDraft): PlanErrors {
  const errors: PlanErrors = { days: {} }
  const title = [...draft.title.trim()].length // WAS 와 같이 code point 기준
  if (title < 1 || title > TITLE_MAX) errors.title = TITLE_HINT
  const n = dayCount(draft.startDate, draft.endDate)
  if (n === null) errors.period = DATES_REQUIRED
  else if (n < 1) errors.period = END_BEFORE_START
  else if (n > MAX_DAYS) errors.period = PERIOD_TOO_LONG
  const valid = validCount(n)
  draft.days.forEach((items, i) => {
    if (valid !== null && i >= valid && items.length > 0) errors.days[i] = DAY_OUT_OF_RANGE
    else if (items.length > MAX_ITEMS_PER_DAY) errors.days[i] = DAY_FULL
  })
  return errors
}
export const hasErrors = (e: PlanErrors) => Boolean(e.title || e.period || Object.keys(e.days).length)

export function toInput(draft: PlanDraft): PlanInput {
  return {
    title: draft.title.trim(),
    startDate: draft.startDate,
    endDate: draft.endDate,
    days: draft.days
      .map((items, i) => ({ dayNo: i + 1, items: items.map((it) => ({ placeId: it.placeId, memo: it.memo ?? undefined })) }))
      .filter((d) => d.items.length > 0),
  }
}

export function fromDetail(plan: PlanDetail): PlanDraft {
  const days: EditorItem[][] = []
  for (const day of plan.days) days[day.dayNo - 1] = day.items.map(({ placeId, title, lat, lng, memo }) => ({ key: newKey(), placeId, title, lat, lng, memo }))
  return { title: plan.title, startDate: plan.startDate, endDate: plan.endDate, days: fitDays(Array.from(days, (d) => d ?? []), plan.startDate, plan.endDate) }
}

export const emptyDraft = (): PlanDraft => ({ title: '', startDate: localDate(new Date()), endDate: localDate(new Date()), days: [[]] })

// 편집 시작점 (서버 일정) 의 지문. 보관한 뒤 서버 일정이 바뀌었는지 복원할 때 비교한다.
export const planSignature = (d: PlanDraft) =>
  JSON.stringify([d.title, d.startDate, d.endDate, d.days.map((items) => items.map((it) => [it.placeId, it.memo]))])

// 401 · 503 으로 저장하지 못한 편집 내용을 같은 탭에 보관한다. 탭을 닫으면 사라져 공용 PC 에 남지 않는다 (sessionStorage).
// 같은 탭에서 다른 회원이 로그인할 수 있어 보관한 회원 (memberId) 을 함께 두고, 복원은 같은 회원에게만 한다.
export const draftKey = (planId: number | null) => `endlesstrip.planDraft.${planId ?? 'new'}`
export interface StoredDraft {
  draft: PlanDraft
  base: string | null // 기존 일정이면 보관 당시 서버 일정의 planSignature
}

export function saveDraft(key: string, draft: PlanDraft, owner: { memberId: number; base: string | null }) {
  const days = draft.days.map((items) => items.map(({ placeId, title, lat, lng, memo }) => ({ placeId, title, lat, lng, memo })))
  try {
    sessionStorage.setItem(key, JSON.stringify({ ...draft, days, ...owner }))
  } catch (e) {
    console.warn('plan draft not stored', e) // 용량 초과 · 저장소 차단 — 화면의 편집 내용은 그대로 남는다.
  }
}
export function removeDraft(key: string) {
  try {
    sessionStorage.removeItem(key)
  } catch (e) {
    console.warn('plan draft not removed', e)
  }
}

const isNumOrNull = (v: unknown) => v === null || (typeof v === 'number' && Number.isFinite(v))
// 저장소 값은 다른 버전 · 다른 회원이 남긴 것일 수도 있다 — 모양이 틀리거나 주인이 다르면 지우고 없는 것으로 본다.
export function loadDraft(key: string, memberId: number): StoredDraft | null {
  let raw: string | null
  try {
    raw = sessionStorage.getItem(key)
  } catch (e) {
    console.warn('plan draft unreadable', e)
    return null
  }
  if (raw === null) return null
  try {
    const v = JSON.parse(raw) as Record<string, unknown>
    const days = v.days
    const ok =
      v.memberId === memberId &&
      (v.base === null || typeof v.base === 'string') &&
      typeof v.title === 'string' &&
      typeof v.startDate === 'string' &&
      typeof v.endDate === 'string' &&
      Array.isArray(days) &&
      days.every(
        (items) =>
          Array.isArray(items) &&
          items.every((it: Record<string, unknown>) =>
            Number.isSafeInteger(it.placeId) && typeof it.title === 'string' && isNumOrNull(it.lat) && isNumOrNull(it.lng) && (it.memo === null || typeof it.memo === 'string'),
          ),
      )
    if (ok) {
      const stored = days as Omit<EditorItem, 'key'>[][]
      return {
        draft: { title: v.title as string, startDate: v.startDate as string, endDate: v.endDate as string, days: stored.map((items) => items.map((it) => ({ ...it, key: newKey() }))) },
        base: v.base as string | null,
      }
    }
  } catch (e) {
    console.warn('plan draft unreadable', e)
  }
  removeDraft(key)
  return null
}

// 숫자가 아닌 :planId 는 요청하지 않고 목록으로 보낸다 (S03 의 placeId 와 같다).
export const parsePlanId = (raw: string | undefined) => (raw && /^\d{1,15}$/.test(raw) ? Number(raw) : null)
export const PLAN_NOT_FOUND = '일정을 찾을 수 없어요.'
export const PLAN_FORBIDDEN = '이 일정에 접근할 권한이 없어요.'
