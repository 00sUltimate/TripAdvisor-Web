import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../auth/authContext'
import { SESSION_CHANGED } from '../features/places/ReviewForm'
import { PlaceSearchPanel } from '../features/plans/PlaceSearchPanel'
import {
  PLAN_NOT_FOUND,
  TITLE_HINT,
  dayDate,
  draftKey,
  emptyDraft,
  fitDays,
  fromDetail,
  hasErrors,
  loadDraft,
  newKey,
  parsePlanId,
  planSignature,
  removeDraft,
  saveDraft,
  toInput,
  validatePlan,
  type EditorItem,
  type PlanDraft,
} from '../features/plans/planModel'
import { PlanRouteMap } from '../features/plans/PlanRouteMap'
import { usePlanSearch } from '../features/plans/usePlanSearch'
import { goneMessage, usePlanGone } from '../features/plans/usePlanGone'
import { ApiError, describeApiError } from '../lib/api/client'
import { createPlan, fetchPlan, updatePlan, type Place, type PlanDetail, type PlanInput } from '../lib/api/endpoints'
import { Button, TextField } from '../ui/controls'
import { ErrorBanner, Skeleton } from '../ui/feedback'
import { useToast } from '../ui/useToast'

export const DRAFT_RESTORED = '임시 보관한 편집 내용을 불러왔어요.'
export const DRAFT_KEPT = '편집 내용을 이 브라우저에 임시 보관했어요. 잠시 후 다시 저장해 주세요.'
export const DRAFT_CONFLICT = '임시 보관한 뒤 다른 곳에서 일정이 바뀌었어요. 저장하면 그 변경을 덮어써요.'
export const SERVER_INVALID_PLAN = '일정 규칙에 맞지 않아 저장하지 못했어요. 기간 · 일차별 장소 수 · 담은 장소가 아직 있는지 확인해 주세요.'

const isReadOnly = (e: unknown) => e instanceof ApiError && e.status === 503 && e.code === 'ERR_SERVICE_READ_ONLY'
// 다시 시도하면 될 실패 — 편집 내용을 보관해 둔다 (code 없는 503 포함).
const keepsDraft = (e: unknown) => e instanceof ApiError && (e.status === 401 || e.status === 503)

// /plans/new 와 /plans/:planId/edit 가 같은 편집기를 쓴다. 일정이 바뀌면 편집 상태를 모두 새로 시작한다.
export default function PlanEditPage() {
  const { planId } = useParams()
  return planId === undefined ? <PlanEditor planId={null} base={emptyDraft} /> : <ExistingPlanEditor key={planId} raw={planId} />
}

function ExistingPlanEditor({ raw }: { raw: string }) {
  const planId = parsePlanId(raw)
  const plan = useQuery({
    queryKey: ['plan', planId],
    queryFn: ({ signal }) => fetchPlan(planId!, signal),
    enabled: planId !== null,
  })
  const gone = planId === null ? PLAN_NOT_FOUND : goneMessage(plan.error)
  usePlanGone(gone)
  // 캐시에는 다른 화면 (S03 [일정에 추가] 등) 이 바꾸기 전의 일정이 남아 있을 수 있다 — 그대로 시작해 저장하면 PUT 이 그 변경을 지운다.
  // 마운트 뒤 새로 받은 응답으로만 편집기를 시작하고, 시작한 뒤에는 다시 받은 응답이 편집 내용을 덮지 않도록 그대로 둔다 (렌더 중 state 조정).
  const fresh = plan.isSuccess && plan.isFetchedAfterMount && !plan.isFetching ? plan.data : null
  const [startedWith, setStartedWith] = useState<PlanDetail | null>(null)
  if (!startedWith && fresh) setStartedWith(fresh)
  if (gone) return null
  const data = startedWith ?? fresh
  if (data) return <PlanEditor planId={data.planId} base={() => fromDetail(data)} />
  return plan.isError && !plan.isFetching ? (
    <div className="plan-edit">
      <ErrorBanner title="일정을 불러오지 못했어요." description={describeApiError(plan.error)} onRetry={() => void plan.refetch()} />
    </div>
  ) : (
    <div className="plan-edit" role="status">
      <span className="sr-only">불러오는 중</span>
      <Skeleton height="44px" />
      <Skeleton className="explore-skeleton" height="320px" />
    </div>
  )
}

type Pos = { day: number; index: number }

// base 는 처음 한 번만 읽는다 — 다시 받은 서버 데이터가 편집 중인 내용을 덮지 않게.
function PlanEditor({ planId, base }: { planId: number | null; base: () => PlanDraft }) {
  const storageKey = draftKey(planId)
  const { status, member } = useAuth()
  // 보관본의 주인. 세션이 끝난 뒤 (member 가 비어도) 들어올 때의 회원으로 보관한다. RequireAuth 아래라 처음에는 항상 있다.
  const [ownerId, setOwnerId] = useState(member?.memberId ?? null)
  if (member && member.memberId !== ownerId) setOwnerId(member.memberId)
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const toast = useToast()
  const [start] = useState(() => {
    const server = base()
    const stored = member ? loadDraft(storageKey, member.memberId) : null
    const baseSignature = planId === null ? null : planSignature(server)
    const draft = stored?.draft ?? server
    return {
      draft: { ...draft, days: fitDays(draft.days, draft.startDate, draft.endDate) },
      restored: stored !== null,
      baseSignature,
      conflict: stored !== null && stored.base !== baseSignature,
      storedBase: stored ? stored.base : baseSignature,
    }
  })
  const [draft, setDraft] = useState(start.draft)
  const [restored, setRestored] = useState(start.restored)
  // 보관본이 있는 동안 (복원했거나 401 · 503 으로 남겼을 때) 은 고칠 때마다 보관본도 갱신한다.
  const [persisting, setPersisting] = useState(start.restored)
  // 보관본의 기준 서버 일정. 충돌한 보관본은 저장에 성공하거나 [버리기] 할 때까지 원래 base 를 유지해야 다시 열어도 경고가 남는다.
  const [storeBase, setStoreBase] = useState(start.storedBase)
  const store = (next: PlanDraft) => {
    if (ownerId !== null) saveDraft(storageKey, next, { memberId: ownerId, base: storeBase })
  }
  useEffect(() => {
    if (persisting) store(draft)
  })
  const [activeDay, setActiveDay] = useState(0)
  const [submitted, setSubmitted] = useState(false)
  const [serverTitleError, setServerTitleError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [kept, setKept] = useState(false)
  const [gone, setGone] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')
  usePlanGone(gone)

  const titleRef = useRef<HTMLInputElement>(null)
  const endRef = useRef<HTMLInputElement>(null)
  const dayHeadingRef = useRef<HTMLHeadingElement>(null)
  // 순서를 바꾸면 React 가 항목 DOM 을 옮기며 포커스를 잃을 수 있다 — 렌더 뒤 같은 항목의 같은 버튼으로 되돌린다.
  const focusAfter = useRef<string | null>(null)
  useEffect(() => {
    if (!focusAfter.current) return
    document.querySelector<HTMLElement>(`[data-focus="${focusAfter.current}"]`)?.focus()
    focusAfter.current = null
  })

  // 같은 렌더 안의 연속 제출은 isPending 이 아직 false 라 ref 로 막는다.
  const submitting = useRef(false)
  // 401 은 다음 렌더의 status 로 판정한다 (ReviewForm 과 같다). 세션이 끝났으면 RequireAuth 가 이 화면을 내리고
  // 현재 경로를 redirect 로 달아 S01 로 보낸다. 로그인 상태가 남아 있으면 옛 세션의 401 이라 다시 시도를 안내한다.
  const [got401, setGot401] = useState(false)
  if (got401 && status !== 'loading') {
    setGot401(false)
    if (status === 'authenticated') setFormError(SESSION_CHANGED)
  }

  const errors = validatePlan(draft)
  if (!submitted) errors.title = undefined
  const titleError = errors.title ?? serverTitleError ?? undefined
  const day = Math.min(activeDay, draft.days.length - 1)
  const items = draft.days[day]
  const dayLabel = `Day ${day + 1}`
  const mapDays = useMemo(() => [items], [items])
  const placeSearch = usePlanSearch(items)

  const update = (next: PlanDraft) => setDraft({ ...next, days: fitDays(next.days, next.startDate, next.endDate) })
  const announce = (message: string) => setAnnouncement(message)

  const move = (from: Pos, to: Pos) => {
    const days = draft.days.map((d) => d.slice())
    const [item] = days[from.day].splice(from.index, 1)
    days[to.day].splice(Math.min(to.index, days[to.day].length), 0, item)
    update({ ...draft, days })
    const index = days[to.day].indexOf(item)
    announce(`${item.title}, Day ${to.day + 1}의 ${index + 1}번째로 옮겼어요.`)
    return item
  }
  const step = (index: number, delta: -1 | 1, focusId: string) => {
    const target = index + delta
    if (target < 0 || target >= items.length) return // 끝에서 누른 것은 무시한다 (aria-disabled — 포커스는 남는다).
    focusAfter.current = focusId
    move({ day, index }, { day, index: target })
  }
  const moveToDay = (index: number, toDay: number) => {
    if (toDay === day) return
    const item = move({ day, index }, { day: toDay, index: draft.days[toDay].length })
    // 옮긴 일차를 보여 주고, 그 항목의 같은 select 에 포커스를 둔다.
    setActiveDay(toDay)
    focusAfter.current = `${item.key}-day`
  }
  const removeItem = (index: number) => {
    const days = draft.days.map((d) => d.slice())
    const [item] = days[day].splice(index, 1)
    update({ ...draft, days })
    announce(`${item.title} 을(를) ${dayLabel}에서 뺐어요.`)
    dayHeadingRef.current?.focus()
  }
  const addPlace = (place: Place) => {
    const item: EditorItem = { key: newKey(), placeId: place.placeId, title: place.title, lat: place.lat, lng: place.lng, memo: null }
    update({ ...draft, days: draft.days.map((d, i) => (i === day ? [...d, item] : d)) })
    announce(`${place.title}, ${dayLabel}의 ${items.length + 1}번째로 추가했어요.`)
  }

  // 드래그는 마우스 수단이다. 같은 동작은 항목의 [위로] [아래로] · 일차 select 로 키보드만으로 할 수 있다.
  const dragging = useRef<Pos | null>(null)
  const allowDrop = (e: DragEvent) => {
    if (dragging.current) e.preventDefault()
  }
  const dropAt = (e: DragEvent, to: Pos) => {
    e.preventDefault()
    const from = dragging.current
    dragging.current = null
    if (!from || (from.day === to.day && from.index === to.index)) return
    move(from, to)
    setActiveDay(to.day)
  }

  const discard = () => {
    removeDraft(storageKey)
    setPersisting(false)
    setStoreBase(start.baseSignature)
    const fresh = base()
    setDraft({ ...fresh, days: fitDays(fresh.days, fresh.startDate, fresh.endDate) })
    setRestored(false)
    setKept(false)
    setActiveDay(0)
    announce('임시 보관한 편집 내용을 버렸어요.')
  }

  const save = useMutation({
    mutationFn: (input: PlanInput) => (planId === null ? createPlan(input) : updatePlan(planId, input)),
    onSettled: () => {
      submitting.current = false
    },
    onSuccess: (saved) => {
      setPersisting(false)
      removeDraft(storageKey)
      queryClient.setQueryData(['plan', saved.planId], saved)
      void queryClient.invalidateQueries({ queryKey: ['plans'] })
      toast({ tone: 'success', message: '일정을 저장했어요.' })
      void navigate(`/plans/${saved.planId}`, { replace: true })
    },
    onError: (e) => {
      // 401 · 503 이면 제출 때 보관한 편집 내용을 남긴다 (로그인 뒤 · 잠시 뒤 복원). 그 밖의 실패는 화면에 그대로 있으니 지운다.
      setPersisting(keepsDraft(e))
      if (!keepsDraft(e)) removeDraft(storageKey)
      if (!(e instanceof ApiError)) return setFormError(describeApiError(e))
      if (e.status === 401) return setGot401(true)
      // 읽기 전용 안내 토스트는 ApiErrorToaster 가 띄운다 — 여기서는 보관했다는 사실만 알린다. code 없는 503 은 오류도 함께 보인다.
      if (e.status === 503) {
        if (!isReadOnly(e)) setFormError(describeApiError(e))
        return setKept(true)
      }
      if (e.code === 'ERR_INVALID_INPUT') {
        setServerTitleError(TITLE_HINT)
        return titleRef.current?.focus()
      }
      // 서버는 어느 일차 · 항목이 틀렸는지 알려 주지 않는다 (detail 은 영어 내부 문구). 위치는 저장 전 검증이 보이고 여기서는 일반 경고만 둔다.
      if (e.code === 'ERR_INVALID_PLAN') return setFormError(SERVER_INVALID_PLAN)
      const message = goneMessage(e)
      if (message) return setGone(message)
      setFormError(describeApiError(e))
    },
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (submitting.current) return
    setSubmitted(true)
    setFormError(null)
    setServerTitleError(null)
    setKept(false)
    const invalid = validatePlan(draft)
    if (invalid.title) return titleRef.current?.focus()
    if (invalid.period) return endRef.current?.focus()
    if (hasErrors(invalid)) {
      const badDay = Number(Object.keys(invalid.days)[0])
      setActiveDay(badDay)
      announce(`Day ${badDay + 1}: ${invalid.days[badDay]}`)
      // 일차를 바꾼 렌더 뒤에 제목으로 옮긴다.
      focusAfter.current = 'day-heading'
      return
    }
    store(draft)
    submitting.current = true
    save.mutate(toInput(draft))
  }

  if (gone) return null

  return (
    <div className="plan-edit">
      <Link to="/plans" className="plan-back">← 내 일정</Link>
      <div className="plan-edit-top"><div><h1 className="plan-edit-title">{planId === null ? '새 일정' : '일정 편집'}</h1><p>일정 기간을 설정하고 일차별 장소를 관리하세요.</p></div>
        <Button type="submit" form="plan-editor-form" aria-disabled={save.isPending} aria-busy={save.isPending}>저장</Button>
      </div>
      <form id="plan-editor-form" className="plan-edit-head" onSubmit={submit} noValidate>
        <TextField
          ref={titleRef}
          label="일정 제목"
          placeholder="여행 일정 이름"
          value={draft.title}
          error={titleError}
          onChange={(e) => {
            setServerTitleError(null)
            update({ ...draft, title: e.target.value })
          }}
        />
        <TextField
          label="시작일"
          type="date"
          value={draft.startDate}
          aria-invalid={Boolean(errors.period)}
          onChange={(e) => update({ ...draft, startDate: e.target.value })}
        />
        <TextField ref={endRef} label="종료일" type="date" value={draft.endDate} error={errors.period} onChange={(e) => update({ ...draft, endDate: e.target.value })} />
      </form>
      {restored && (
        <div className="plan-edit-notice" role="status">
          <p>{start.conflict ? `${DRAFT_RESTORED} ${DRAFT_CONFLICT}` : DRAFT_RESTORED}</p>
          <Button variant="secondary" onClick={discard}>
            버리기
          </Button>
        </div>
      )}
      {kept && (
        <p className="plan-edit-notice" role="status">
          {DRAFT_KEPT}
        </p>
      )}
      {formError && (
        <p className="place-review-form-error" role="alert">
          {formError}
        </p>
      )}
      <div className="plan-edit-body">
        <section className="plan-edit-days" aria-label="일차별 장소">
          <div className="plan-day-tabs" role="group" aria-label="일차 선택">
            {draft.days.map((_, i) => {
              const date = dayDate(draft.startDate, i)
              return (
                <button
                  key={i}
                  type="button"
                  className={`plan-day-tab${errors.days[i] ? ' is-invalid' : ''}`}
                  aria-pressed={i === day}
                  onClick={() => setActiveDay(i)}
                  onDragOver={allowDrop}
                  onDrop={(e) => dropAt(e, { day: i, index: draft.days[i].length })}
                >
                  <strong>{`Day ${i + 1}`}</strong>
                  <span>{date ? ` · ${date.slice(5).replace('-', '.')}` : ''}</span>
                  {errors.days[i] && (
                    <span className="plan-day-tab-mark">
                      <span aria-hidden="true">!</span>
                      <span className="sr-only">, 확인 필요</span>
                    </span>
                  )}
                </button>
              )
            })}
          </div>
          <h2 ref={dayHeadingRef} tabIndex={-1} data-focus="day-heading" className="plan-day-heading">
            {dayLabel} <span>{dayDate(draft.startDate, day) ? new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${dayDate(draft.startDate, day)}T00:00:00Z`)) : ''}</span>
          </h2>
          {errors.days[day] && (
            <p className="explore-filter-warning plan-day-warning" role="alert">
              {errors.days[day]}
            </p>
          )}
          {items.length === 0 ? (
            <div className="plan-day-empty"><strong>아직 담은 장소가 없어요.</strong><span>아래에서 장소를 검색해 추가해 주세요.</span></div>
          ) : (
            <ol className="plan-items" aria-label={`${dayLabel} 장소 목록`}>
              {items.map((item, i) => (
                <li
                  key={item.key}
                  className="plan-item"
                  draggable
                  onDragStart={(e) => {
                    dragging.current = { day, index: i }
                    e.dataTransfer.effectAllowed = 'move'
                    e.dataTransfer.setData('text/plain', item.title) // Firefox 는 데이터가 없으면 드래그를 시작하지 않는다.
                  }}
                  onDragEnd={() => (dragging.current = null)}
                  onDragOver={allowDrop}
                  onDrop={(e) => dropAt(e, { day, index: i })}
                >
                  <span className="plan-item-handle" aria-hidden="true">
                    ≡
                  </span>
                  <span className="plan-item-no">{i + 1}</span>
                  <span className="plan-item-title">
                    <strong>{item.title}</strong>
                    {(item.lat === null || item.lng === null) && <span className="plan-no-coords">위치 정보 없음 · 경로에서 빠져요</span>}
                  </span>
                  <span className="plan-item-actions">
                    <Button
                      variant="ghost"
                      data-focus={`${item.key}-up`}
                      aria-label={`${item.title} 위로`}
                      aria-disabled={i === 0}
                      onClick={() => step(i, -1, `${item.key}-up`)}
                    >
                      ↑
                    </Button>
                    <Button
                      variant="ghost"
                      data-focus={`${item.key}-down`}
                      aria-label={`${item.title} 아래로`}
                      aria-disabled={i === items.length - 1}
                      onClick={() => step(i, 1, `${item.key}-down`)}
                    >
                      ↓
                    </Button>
                    <select
                      className="plan-item-day"
                      data-focus={`${item.key}-day`}
                      aria-label={`${item.title} 다른 일차로 이동`}
                      value={day}
                      onChange={(e) => moveToDay(i, Number(e.target.value))}
                    >
                      {draft.days.map((_, d) => (
                        <option key={d} value={d}>{`Day ${d + 1}`}</option>
                      ))}
                    </select>
                    <Button variant="ghost" aria-label={`${item.title} 빼기`} onClick={() => removeItem(i)}>
                      ✕
                    </Button>
                  </span>
                </li>
              ))}
            </ol>
          )}
          <PlaceSearchPanel dayLabel={dayLabel} onAdd={addPlace} search={placeSearch} />
        </section>
        <PlanRouteMap days={mapDays} label={`${dayLabel} 경로 지도`} results={placeSearch.results} activeId={placeSearch.activeId} />
      </div>
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </div>
  )
}
