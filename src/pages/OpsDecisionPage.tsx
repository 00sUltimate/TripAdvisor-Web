import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ACTIVE_STATUSES,
  DECISION_NOT_FOUND,
  GUARDRAIL_LABELS,
  REFRESH_MS,
  RESULT_TEXT,
  STEP_LABELS,
  decidedAt,
  decisionActions,
  expiresAt,
  formatAction,
  formatChange,
  formatRuleValue,
  formatRemaining,
  nextDecision,
  observeProgress,
  parseDecisionId,
  pendingRollback,
  STATE_MOVED,
  type ActionSpec,
} from '../features/aiops/aiopsModel'
import { ConfirmActionModal } from '../features/aiops/ConfirmActionModal'
import { MetricCharts } from '../features/aiops/MetricCharts'
import { RunbookModal } from '../features/aiops/RunbookModal'
import { useForbidden } from '../features/aiops/useForbidden'
import { useNow } from '../features/aiops/useNow'
import { fetchDecision, fetchDecisionMetrics, fetchDecisions, fetchEvents, postDecisionCommand, type Decision } from '../lib/api/aiops'
import { ApiError, describeApiError } from '../lib/api/client'
import { localTime } from '../lib/localDate'
import { Button } from '../ui/controls'
import { ErrorBanner, Skeleton } from '../ui/feedback'
import { StatusBadge } from '../ui/status'
import { useToast } from '../ui/useToast'

const json = (v: unknown) => JSON.stringify(v, null, 2)

// S07 결정 상세 — 왜 그렇게 판단했는지 (트리거 · AI 진단 · 가드레일 · 타임라인 · 지표) 와 지금 할 수 있는 조치.
export default function OpsDecisionPage() {
  const { decisionId } = useParams()
  return <DecisionPage key={decisionId} decisionId={parseDecisionId(decisionId)} />
}


// 시안의 버튼 이름 ('조치 완료 표시' → '조치 완료'). 모델의 문구는 그대로 둔다.
const shortLabel = (spec: ActionSpec) => (spec.command === 'manual-complete' ? '조치 완료' : spec.label)
function DecisionPage({ decisionId }: { decisionId: string | null }) {
  const navigate = useNavigate()
  const toast = useToast()
  const decision = useQuery({
    ...decisionQuery(decisionId!),
    enabled: decisionId !== null,
    // 대기 · 진행 중인 결정은 Agent 가 상태를 바꾼다 — 대시보드와 같은 주기로 새로 받는다.
    refetchInterval: (q) => (q.state.data && ACTIVE_STATUSES.includes(q.state.data.status) ? REFRESH_MS : false),
  })
  useForbidden(decision.error)
  const notFound = decision.error instanceof ApiError && decision.error.code === 'ERR_DECISION_NOT_FOUND'
  const gone = decisionId === null || notFound

  // 형식이 틀린 id 는 요청 없이, 없는 결정은 안내 후 대시보드 (S06) 로. 같은 문구 토스트는 ToastProvider 가 한 번만 띄운다.
  useEffect(() => {
    if (!gone) return
    if (notFound) toast({ tone: 'error', message: DECISION_NOT_FOUND })
    void navigate('/ops', { replace: true })
  }, [gone, notFound, navigate, toast])
  if (gone) return null

  const data = decision.data
  return (
    <div className="aiops-page">
      <p>
        <Link to="/ops" className="aiops-back">
          ← 운영 현황
        </Link>
      </p>
      {decision.isError && !data ? (
        <ErrorBanner title="결정을 불러오지 못했어요." description={describeApiError(decision.error)} onRetry={() => void decision.refetch()} />
      ) : !data ? (
        <div role="status">
          <span className="sr-only">불러오는 중</span>
          <Skeleton height="40px" width="50%" />
          <Skeleton height="240px" />
        </div>
      ) : (
        <DecisionView decisionId={decisionId} decision={data} refresh={decision.refetch} />
      )}
    </div>
  )
}

const decisionQuery = (decisionId: string) => ({
  queryKey: ['aiops', 'decision', decisionId],
  queryFn: ({ signal }: { signal: AbortSignal }) => fetchDecision(decisionId, signal),
})
const decisionsQuery = {
  queryKey: ['aiops', 'decisions'],
  queryFn: ({ signal }: { signal: AbortSignal }) => fetchDecisions(signal),
} as const

function DecisionView({ decisionId, decision, refresh }: { decisionId: string; decision: Decision; refresh: () => unknown }) {
  const [confirming, setConfirming] = useState<ActionSpec | null>(null)
  const [runbook, setRunbook] = useState(false)
  const [moved, setMoved] = useState(0)
  const toast = useToast()
  const headingRef = useRef<HTMLHeadingElement>(null)
  const { status } = decision
  // 롤백 202 뒤에도 원 결정은 롤백이 끝날 때까지 SUCCEEDED 다 — 목록의 진행 중 롤백으로 판정하고, 그동안 둘 다 새로 받는다.
  const rollbackable = status === 'SUCCEEDED' && decision.kind === 'ACTION'
  const decisions = useQuery({
    ...decisionsQuery,
    enabled: rollbackable,
    refetchInterval: (q) => (pendingRollback(q.state.data?.items, decisionId) ? REFRESH_MS : false),
  })
  const rollingBack = rollbackable ? pendingRollback(decisions.data?.items, decisionId) : undefined
  useQuery({ ...decisionQuery(decisionId), enabled: rollingBack !== undefined, refetchInterval: REFRESH_MS })
  // 목록에서 롤백이 끝났는데 원 결정은 아직 SUCCEEDED 로 들고 있으면 한 번 더 받아 최종 상태를 맞춘다.
  const wasRollingBack = useRef(false)
  useEffect(() => {
    if (wasRollingBack.current && !rollingBack && rollbackable) refresh()
    wasRollingBack.current = rollingBack !== undefined
  }, [rollingBack, rollbackable, refresh])
  const actions = decisionActions(decision).filter((a) => !(rollingBack && a.command === 'rollback'))
  // 확인 모달이 열린 사이 갱신으로 그 조치를 더 할 수 없게 되면 모달을 닫고 알린다 (렌더 중 state 조정).
  if (confirming && !actions.some((a) => a.command === confirming.command)) {
    setConfirming(null)
    setMoved((n) => n + 1)
  }
  useEffect(() => {
    if (moved) toast({ tone: 'info', message: STATE_MOVED })
  }, [moved, toast])
  const until = expiresAt(decision)
  const running = status === 'APPROVED' || status === 'RUNNING'
  const now = useNow(until !== null || running)
  const remaining = until === null ? null : until - now

  // 만료 시각이 지나면 한 번 새로 받는다 (Agent 가 EXPIRED 로 바꿨을 것이다).
  const expired = remaining !== null && remaining <= 0
  useEffect(() => {
    if (expired) refresh()
  }, [expired, refresh])

  // 조치 뒤 상태가 바뀌어 누른 버튼이 사라지면 포커스가 body 로 떨어진다 — 결정 제목으로 옮긴다.
  const lastStatus = useRef(status)
  useEffect(() => {
    if (lastStatus.current === status) return
    lastStatus.current = status
    if (document.activeElement === document.body) headingRef.current?.focus()
  }, [status])

  return (
    <>
      <div className="aiops-decision-intro"><header className="aiops-decision-head">
        <h1 ref={headingRef} tabIndex={-1}>{`결정 #${decisionId}`}</h1>
      </header>
      <div className="aiops-decision-meta"><StatusBadge status={status} raw />
      <p className="aiops-meta">
        {decision.kind === 'ROLLBACK' && decision.rollbackOf ? (
          <>롤백 결정 · 원 결정 <Link to={`/ops/decisions/${decision.rollbackOf}`}>{decision.rollbackOf}</Link> · </>
        ) : null}
        {`${decision.aiOutput?.target ?? '대상 확인 불가'} · 정책 v${decision.policyVersion} · ${decision.mode} · ${decision.decidedBy === 'AI' ? 'AI 판단' : '기본 정책 판단'}`}
      </p>
        {remaining !== null && (
          // 매초 바뀌는 값이라 낭독하지 않는다 (role=timer 는 aria-live=off). 만료 시각은 고정 문구로 함께 둔다.
          <p className="aiops-countdown">
            만료까지 <span role="timer">{formatRemaining(remaining)}</span>
            <span className="sr-only">{` (${localTime(new Date(until!))} 만료)`}</span>
          </p>
        )}
      </div>

      {(actions.length > 0 || status === 'MANUAL_ACTION_REQUIRED') && (
        <div className="aiops-actions">
          {status === 'MANUAL_ACTION_REQUIRED' && (
            <Button variant="secondary" onClick={() => setRunbook(true)}>
              런북 보기
            </Button>
          )}
          {[...actions].sort((a, b) => Number(a.variant === 'primary') - Number(b.variant === 'primary')).map((spec) => (
            // 시안: 머리의 롤백은 보조 버튼이고, 위험 색은 확인 모달의 실행 버튼에만 쓴다.
            <Button key={spec.command} variant={spec.command === 'rollback' ? 'secondary' : spec.variant} onClick={() => setConfirming(spec)}>
              {shortLabel(spec)}
            </Button>
          ))}
        </div>
      )}
      </div>
      <dl className="aiops-decision-summary">
        <div><dt>AI 진단</dt><dd>{decision.aiOutput?.diagnosis ?? '—'}</dd></div>
        <div><dt>조치</dt><dd title={decision.kind !== 'ROLLBACK' && decision.aiOutput ? formatAction(decision.aiOutput.action, decision.aiOutput.params) : undefined}>{decision.kind === 'ROLLBACK' ? '롤백' : decision.aiOutput ? formatAction(decision.aiOutput.action, decision.aiOutput.params) : '—'}</dd></div>
        <div><dt>변경</dt><dd title={formatChange(decision.before, decision.after)}>{formatChange(decision.before, decision.after)}</dd></div>
        <div><dt>신뢰도</dt><dd>{decision.aiOutput?.confidence.toFixed(2) ?? '—'}</dd></div>
      </dl>
      {running && (
        <div className="aiops-progress">
          <span id="aiops-progress-label">{`관찰 구간 (2분 안정화 + 5분) ${observeProgress(decision, now)}%`}</span>
          <progress aria-labelledby="aiops-progress-label" max={100} value={observeProgress(decision, now)} />
        </div>
      )}
      {RESULT_TEXT[status] && (
        <div className="aiops-result">
          <p>{RESULT_TEXT[status]}</p>
          {status === 'ESCALATED' && <NextDecisionLink decisionId={decisionId} />}
          {rollingBack && (
            <p>
              {'롤백 진행 중 · 롤백 결정 '}
              <Link to={`/ops/decisions/${rollingBack.decisionId}`}>{rollingBack.decisionId}</Link>
            </p>
          )}
        </div>
      )}

      <div className="aiops-evidence-grid"><Reasoning decision={decision} />
      <section className="aiops-card" aria-labelledby="aiops-timeline-title">
        <h2 id="aiops-timeline-title">실행 · 검증 타임라인</h2>
        <ol className="aiops-timeline">
          {decision.timeline.map((s, i) => (
            <li key={`${s.step}-${i}`} className={s.step === 'MANUAL_ACTION_REQUIRED' ? 'is-critical' : ''}>
              <time dateTime={s.at}>{localTime(s.at)}</time>
              <span>
                {STEP_LABELS[s.step] ?? s.step}
                {s.step === 'AI_DECIDED' && decision.aiLatencyMs !== null ? ` (${(decision.aiLatencyMs / 1000).toFixed(1)}초)` : ''}
              </span>
            </li>
          ))}
        </ol>
      </section>
      </div>
      <Metrics decisionId={decisionId} status={status} live={running} markerMs={decidedAt(decision)} />
      <section className="aiops-card" aria-labelledby="aiops-raw-title">
        <h2 id="aiops-raw-title">AI 입력 · 출력 원문</h2>
        <details open>
          <summary><span className="sr-only">AI 입력 원문 보기</span><span aria-hidden="true">INPUT</span></summary>
          <pre className="aiops-raw">{json(decision.aiInput)}</pre>
        </details>
        <details open>
          <summary><span className="sr-only">AI 출력 원문 보기</span><span aria-hidden="true">OUTPUT</span></summary>
          <pre className="aiops-raw">{json(decision.aiOutput)}</pre>
        </details>
      </section>

      {confirming && (
        <ConfirmActionModal
          title={confirming.title}
          description={confirming.description}
          confirmLabel={shortLabel(confirming)}
          variant={confirming.variant}
          withComment
          successMessage={confirming.done}
          run={(comment) => postDecisionCommand(decisionId, confirming.command, comment)}
          onClose={() => setConfirming(null)}
        />
      )}
      {runbook && <RunbookModal onClose={() => setRunbook(false)} />}
    </>
  )
}

const recentEventsQuery = {
  queryKey: ['aiops', 'events', 'all'],
  queryFn: ({ signal }: { signal: AbortSignal }) => fetchEvents(null, signal),
} as const

function Reasoning({ decision }: { decision: Decision }) {
  const out = decision.aiOutput
  const event = useQuery({ ...recentEventsQuery, enabled: decision.eventId !== null })
  // shortcut: 이벤트 단건 API 가 없어 최근 이벤트 목록에서 찾는다, 오래된 결정은 트리거가 안 보일 수 있다 — 단건 API 가 생기면 바꾼다.
  const trigger = event.data?.items.find((e) => e.eventId === decision.eventId)
  const { passed, violations } = decision.guardrail
  // 롤백 결정은 원 결정의 트리거 · 진단을 그대로 싣는다 — 이 결정의 판단처럼 보이지 않게 원 결정 것임을 밝힌다.
  const rollback = decision.kind === 'ROLLBACK'
  const of = rollback ? ' (원 결정)' : ''

  return (
    <section className="aiops-card" aria-labelledby="aiops-reason-title">
      <h2 id="aiops-reason-title">판단 근거</h2>
      <dl className="aiops-facts">
        <dt>{`트리거${of}`}</dt>
        <dd>
          {decision.eventId === null
            ? '이벤트 없이 만든 결정이에요.'
            : trigger
              ? `${trigger.target}: ${trigger.rules.map((r) => `${r.name} ${formatRuleValue(r.name, r.value)} (임계 ${formatRuleValue(r.name, r.threshold)}, ${r.severity})`).join(' / ')}`
              : event.isError
                ? `트리거 이벤트를 불러오지 못했어요. (${decision.eventId})`
                : event.isPending
                  ? '불러오는 중'
                  : `최근 이벤트에서 ${decision.eventId} 를 찾지 못했어요.`}
        </dd>
        <dt>{`AI 진단${of}`}</dt>
        <dd>{out ? `${out.diagnosis} (신뢰도 ${out.confidence.toFixed(2)})` : `AI 응답 없음${decision.aiError ? ` (${decision.aiError})` : ''}`}</dd>
        <dt>{rollback ? '조치' : 'AI 조치'}</dt>
        <dd>{rollback ? `롤백 — 조치 전 값으로 복원 (${formatChange(decision.before, decision.after)})` : out ? `${formatAction(out.action, out.params)} — ${out.reason}` : '—'}</dd>
        <dt>변경</dt>
        <dd>{formatChange(decision.before, decision.after)}</dd>
        <dt>가드레일</dt>
        <dd>
          {passed ? (
            <span className="aiops-guardrail-pass">✔ 통과</span>
          ) : (
            <ul className="aiops-violations">
              {violations.map((v) => (
                <li key={v}>{`⚠ ${GUARDRAIL_LABELS[v] ?? v}`}</li>
              ))}
            </ul>
          )}
        </dd>
      </dl>
    </section>
  )
}

function Metrics({ decisionId, status, live, markerMs }: { decisionId: string; status: string; live: boolean; markerMs: number | null }) {
  // 관찰 구간 동안은 결정과 같은 주기로 받고, 상태가 바뀌면 (종결 포함) key 가 바뀌어 한 번 더 받는다. 그동안 이전 차트를 그대로 둔다.
  const metrics = useQuery({
    queryKey: ['aiops', 'metrics', decisionId, status],
    queryFn: ({ signal }) => fetchDecisionMetrics(decisionId, signal),
    placeholderData: keepPreviousData,
    refetchInterval: live ? REFRESH_MS : false,
  })
  return (
    <section className="aiops-card" aria-labelledby="aiops-metrics-title">
      <h2 id="aiops-metrics-title">결정 구간 지표</h2>
      {metrics.isError && !metrics.data ? (
        <ErrorBanner title="지표를 불러오지 못했어요." description={describeApiError(metrics.error)} onRetry={() => void metrics.refetch()} />
      ) : !metrics.data ? (
        <div role="status">
          <span className="sr-only">불러오는 중</span>
          <Skeleton height="150px" />
        </div>
      ) : (
        <MetricCharts series={metrics.data.series} markerSec={markerMs === null ? null : markerMs / 1000} />
      )}
    </section>
  )
}

// 재진단 결정 링크 (명세 S07 완료 상태). 재진단 이벤트의 escalatedFrom 으로 찾는다 (aiopsModel.nextDecision).
function NextDecisionLink({ decisionId }: { decisionId: string }) {
  const list = useQuery(decisionsQuery)
  const events = useQuery(recentEventsQuery)
  // 이벤트 조회가 끝나기 전 (또는 실패) 에는 추정으로 잘못 잇지 않도록 기다린다. 실패면 추정을 쓴다.
  const next = list.data && !events.isPending && nextDecision(list.data.items, events.data?.items ?? [], decisionId)
  if (!next) return null
  return (
    <p>
      {'재진단 결정: '}
      <Link to={`/ops/decisions/${next.decisionId}`}>{`${next.decisionId} (${formatAction(next.action, next.params)})`}</Link>
    </p>
  )
}
