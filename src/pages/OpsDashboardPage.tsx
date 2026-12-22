import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { NO_EVENTS, REFRESH_MS, STALE_WARNING, formatAction, formatChange, percent } from '../features/aiops/aiopsModel'
import { statusQuery } from '../features/aiops/queries'
import { RunbookModal } from '../features/aiops/RunbookModal'
import { useForbidden } from '../features/aiops/useForbidden'
import { fetchDecisions, fetchEvents, type AiopsStatus, type DecisionSummary } from '../lib/api/aiops'
import { describeApiError } from '../lib/api/client'
import { localDate, localTime } from '../lib/localDate'
import { Button } from '../ui/controls'
import { EmptyState, ErrorBanner, Skeleton } from '../ui/feedback'
import { Icon } from '../ui/Icon'
import { StatusBadge } from '../ui/status'

// S06 AIOps 대시보드 — 지금 무엇을 하는지 (요약 바 · 목록), 무엇이 막혔는지 (경보 배너) 를 한 화면에. 30초마다 갱신한다.
export default function OpsDashboardPage() {
  const status = useQuery(statusQuery)
  const decisions = useQuery({ queryKey: ['aiops', 'decisions'], queryFn: ({ signal }) => fetchDecisions(signal), refetchInterval: REFRESH_MS })
  const openEvents = useQuery({ queryKey: ['aiops', 'events', 'OPEN'], queryFn: ({ signal }) => fetchEvents('OPEN', signal), refetchInterval: REFRESH_MS })
  useForbidden(status.error, decisions.error, openEvents.error)

  return (
    <div className="aiops-page">
      <header className="aiops-head">
        <div>
          <h1>Agent 운영 현황</h1>
          {status.dataUpdatedAt > 0 && <p className="aiops-updated">{`${localDate(new Date(status.dataUpdatedAt))} ${localTime(new Date(status.dataUpdatedAt))} · 마지막 갱신`}</p>}
        </div>
      </header>
      <StatusBar query={status} />
      <AlertBanners decisions={decisions.data?.items ?? []} openEvents={openEvents.data?.items.length ?? 0} />
      <RefreshFailed query={openEvents} subject="열린 이벤트를" evenWithoutData />
      <section className="aiops-card" aria-labelledby="aiops-decisions-title">
        <div className="aiops-card-heading"><h2 id="aiops-decisions-title">최근 Agent 결정</h2>{decisions.data && <span>{`최근 결정 ${decisions.data.items.length}건`}</span>}</div>
        <RefreshFailed query={decisions} subject="결정 목록을" />
        {decisions.isError && !decisions.data ? (
          <ErrorBanner title="결정 목록을 불러오지 못했어요." description={describeApiError(decisions.error)} onRetry={() => void decisions.refetch()} />
        ) : !decisions.data ? (
          <div role="status">
            <span className="sr-only">불러오는 중</span>
            <Skeleton height="160px" />
          </div>
        ) : decisions.data.items.length === 0 ? (
          <EmptyState title={NO_EVENTS} />
        ) : (
          <DecisionTable items={decisions.data.items} />
        )}
      </section>
    </div>
  )
}

function StatusBar({ query }: { query: UseQueryResult<AiopsStatus> }) {
  const s = query.data
  if (query.isError && !s) {
    return <ErrorBanner title="현재 상태를 불러오지 못했어요." description={describeApiError(query.error)} onRetry={() => void query.refetch()} />
  }
  if (!s) {
    return (
      <div role="status">
        <span className="sr-only">불러오는 중</span>
        <Skeleton height="96px" />
      </div>
    )
  }
  const items: [string, string, string][] = [
    ['WAS 태스크', `${s.wasTasks.running} / ${s.wasTasks.max}`, `최소 ${s.wasTasks.min} · 최대 ${s.wasTasks.max}`],
    ['응답 p95', `${s.p95Ms.toLocaleString('en-US')} ms`, 'WAS 태스크 합산'],
    ['5xx 비율', percent(s.error5xxRate), 'WAS 응답 기준'],
    ['PG 커넥션', percent(s.pgConnUsage, 0), '활성 / max_connections'],
    ['DB 락다운', s.lockdownLevel > 0 ? `L${s.lockdownLevel}` : '없음', s.lockdownLevel > 0 ? '단계 적용 중' : '현재 조치 없음'],
  ]
  return (
    <section aria-label="현재 상태 요약">
      <dl className="aiops-metrics">
        {items.map(([label, value, note]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              <strong>{value}</strong>
              <span>{note}</span>
            </dd>
          </div>
        ))}
      </dl>
      {s.stale.length > 0 && (
        <p className="aiops-warning" role="alert">
          <Icon name="warning" />
          {`${STALE_WARNING}: ${s.stale.join(', ')} — 이 대상은 판단을 보류해요.`}
        </p>
      )}
      <RefreshFailed query={query} subject="상태를" />
    </section>
  )
}

// 갱신 실패는 지운 화면 대신 마지막 값과 함께 알린다. evenWithoutData 면 처음 조회 실패도 여기서 알린다 (따로 배너가 없는 조회).
function RefreshFailed({ query, subject, evenWithoutData = false }: { query: UseQueryResult<unknown>; subject: string; evenWithoutData?: boolean }) {
  if (!query.isError || (query.data === undefined && !evenWithoutData)) return null
  const what = query.data === undefined ? `${subject} 불러오지 못했어요.` : `${subject} 새로 받지 못했어요. 마지막으로 받은 값을 보이고 있어요.`
  return (
    <p className="aiops-warning aiops-refresh-failed" role="alert">
      <Icon name="warning" />
      {`${what} (${describeApiError(query.error)})`}
    </p>
  )
}

// 경보 상태 (명세 S06 3-2): 승인 대기 · 수동 조치 권고 결정과 열린 이벤트를 위에서 강조한다.
function AlertBanners({ decisions, openEvents }: { decisions: DecisionSummary[]; openEvents: number }) {
  const [runbook, setRunbook] = useState(false)
  const waiting = decisions.filter((d) => d.status === 'PENDING_APPROVAL' || d.status === 'MANUAL_ACTION_REQUIRED')
  if (waiting.length === 0 && openEvents === 0) return null
  return (
    <div className="aiops-alerts">
      {waiting.map((d) => {
        const manual = d.status === 'MANUAL_ACTION_REQUIRED'
        return (
          <div key={d.decisionId} className={`aiops-alert${manual ? '' : ' aiops-alert--pending'}`}>
            <div>
              <span className="aiops-alert-pill">{manual ? '수동 조치 필요' : '승인 대기'}</span>
              <strong>{`${manual ? '수동 조치 권고' : '승인 대기'}: ${formatAction(d.action, d.params)} (${d.target})`}</strong>
              <p>{manual ? '가드레일이 자동 실행을 막았어요. 런북대로 조치한 뒤 완료로 표시해 주세요.' : 'SUPERVISED 모드라 운영자 승인을 기다려요. 10분 안에 승인하지 않으면 만료돼요.'}</p>
            </div>
            <div className="aiops-alert-actions">
              {manual && (
                <Button variant="secondary" onClick={() => setRunbook(true)}>
                  런북 보기
                </Button>
              )}
              <Link to={`/ops/decisions/${d.decisionId}`} className="ui-button ui-button--primary" aria-label={`${d.decisionId} 상세`}>
                결정 상세
              </Link>
            </div>
          </div>
        )
      })}
      {openEvents > 0 && (
        <div className="aiops-alert aiops-alert--info">
          <Icon name="clock" width="26" height="26" />
          <div>
            <strong>{`열린 이벤트 ${openEvents}건`}</strong>
            <p>감지된 이상을 Agent 가 판단하고 있어요.</p>
          </div>
        </div>
      )}
      {runbook && <RunbookModal onClose={() => setRunbook(false)} />}
    </div>
  )
}

function DecisionTable({ items }: { items: DecisionSummary[] }) {
  return (
    <div className="aiops-table-wrap">
      <table className="aiops-table">
        <thead>
          <tr>
            <th scope="col">시각</th>
            <th scope="col">결정 ID</th>
            <th scope="col">대상</th>
            <th scope="col">진단</th>
            <th scope="col">조치</th>
            <th scope="col">상태</th>
          </tr>
        </thead>
        <tbody>
          {items.map((d) => (
            <tr key={d.decisionId}>
              <td data-label="시각">
                <time dateTime={d.createdAt} title={localDate(d.createdAt)}>
                  {localTime(d.createdAt)}
                </time>
              </td>
              <td data-label="결정">
                <Link to={`/ops/decisions/${d.decisionId}`}>{d.decisionId}</Link>
              </td>
              <td data-label="대상">{d.target}</td>
              {d.kind === 'ROLLBACK' ? (
                // 롤백 결정은 원 결정의 진단 · 조치를 싣고 있다 — 원 결정의 조치처럼 보이지 않게 롤백과 실제 복원 값을 보인다.
                <>
                  <td data-label="진단">
                    {'롤백 · 원 결정 '}
                    {d.rollbackOf ? <Link to={`/ops/decisions/${d.rollbackOf}`}>{d.rollbackOf}</Link> : '—'}
                  </td>
                  <td data-label="조치">{d.before || d.after ? `복원 ${formatChange(d.before, d.after)}` : '롤백'}</td>
                </>
              ) : (
                <>
                  <td data-label="진단">{d.diagnosis ?? '—'}</td>
                  <td data-label="조치">{formatAction(d.action, d.params)}</td>
                </>
              )}
              <td data-label="상태">
                <StatusBadge status={d.status} raw />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
