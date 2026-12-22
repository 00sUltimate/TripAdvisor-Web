import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { SESSION_CHANGED } from '../features/aiops/aiopsModel'
import { ConfirmActionModal } from '../features/aiops/ConfirmActionModal'
import { PolicyCompareModal } from '../features/aiops/policy/PolicyCompareModal'
import {
  fieldHint,
  fieldLabel,
  policyBody,
  policyChanges,
  policyFields,
  policyWarnings,
  rejectedMarks,
  targetKey,
  validatePolicy,
  type Draft,
  type FieldErrors,
  type PolicyField,
} from '../features/aiops/policy/policyModel'
import { statusQuery } from '../features/aiops/queries'
import { isForbidden, useForbidden } from '../features/aiops/useForbidden'
import { activatePolicy, fetchCurrentPolicy, fetchPolicyVersions, type Policy, type PolicyVersion } from '../lib/api/aiops'
import { ApiError, describeApiError } from '../lib/api/client'
import { localDate, localTime } from '../lib/localDate'
import { Button, TextField } from '../ui/controls'
import { ErrorBanner, Skeleton } from '../ui/feedback'
import { Icon } from '../ui/Icon'

const POLICY_INVALID = '정책 규칙 (범위 · 형식 · 후보 감지 규칙 값) 에 맞지 않아 저장하지 못했어요. 표시한 항목을 확인해 주세요.'
const TARGET_NOT_ALLOWED = '허용 목록 밖 대상이 있어 저장하지 못했어요. 표시한 대상을 확인해 주세요.'
const RELOAD_FAILED = '저장됨 · 최신 정책을 불러오지 못했어요.'

const currentPolicyQuery = {
  queryKey: ['aiops', 'policies', 'current'],
  queryFn: ({ signal }: { signal: AbortSignal }) => fetchCurrentPolicy(signal),
} as const
const versionsQuery = {
  queryKey: ['aiops', 'policies', 'versions'],
  queryFn: ({ signal }: { signal: AbortSignal }) => fetchPolicyVersions(signal),
} as const

const at = (iso: string) => `${localDate(iso)} ${localTime(iso)}`
const author = (id: number | null | undefined) => (id == null ? '—' : `#${id}`)

// S08 정책 설정 — 활성 정책 조회 · 편집 (변경 전후 비교 후 새 버전 저장) · 이전 버전 되돌리기.
export default function OpsPolicyPage() {
  const current = useQuery(currentPolicyQuery)
  useForbidden(current.error)
  // 편집은 이 시각 뒤에 받은 응답으로만 시작한다 — 캐시에 남은 옛 정책으로 시작하지 않고, 저장 · 활성화 뒤에는 새 활성 버전으로 다시 시작한다.
  // 시작한 뒤에 다시 받은 응답은 편집 중인 내용을 덮지 않는다 (렌더 중 state 조정).
  const [since, setSince] = useState<number | null>(() => Date.now())
  const [base, setBase] = useState<{ policy: Policy; generation: number } | null>(null)
  if (since !== null && current.data && current.dataUpdatedAt >= since) {
    setBase({ policy: current.data, generation: (base?.generation ?? 0) + 1 })
    setSince(null)
  }

  return (
    <div className="aiops-page">
      <header className="aiops-head">
        <div>
          <h1>정책 설정</h1>
          <p className="aiops-updated">활성 정책과 대상별 가드레일을 관리합니다.</p>
        </div>
      </header>
      {base ? (
        <>
          {since !== null && current.isError && (
            <div className="aiops-warning policy-reload" role="alert">
              <Icon name="warning" />
              <span>{RELOAD_FAILED}</span>
              <Button variant="secondary" onClick={() => void current.refetch()}>
                다시 불러오기
              </Button>
            </div>
          )}
          {/* 저장 · 활성화 뒤 새 활성 버전을 받기 전에는 옛 편집으로 다시 저장 · 활성화하지 못하게 막는다. */}
          <PolicyEditor key={base.generation} policy={base.policy} locked={since !== null} restarted={base.generation > 1} reload={() => setSince(Date.now())} />
        </>
      ) : current.isError ? (
        <ErrorBanner title="정책을 불러오지 못했어요." description={describeApiError(current.error)} onRetry={() => void current.refetch()} />
      ) : (
        <div role="status">
          <span className="sr-only">불러오는 중</span>
          <Skeleton height="96px" />
          <Skeleton height="320px" />
        </div>
      )}
    </div>
  )
}

function PolicyEditor({ policy, locked, restarted, reload }: { policy: Policy; locked: boolean; restarted: boolean; reload: () => void }) {
  const queryClient = useQueryClient()
  const forbid = useForbidden()
  const status = useQuery(statusQuery)
  const [draft, setDraft] = useState<Draft>({})
  // 서버 400 으로 강조한 항목 (키 → 문구). 그 항목을 고치면 지운다.
  const [rejected, setRejected] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  // draft 는 검증을 통과한 시점의 스냅샷이다 — 비교 모달과 PUT 본문은 이것으로 만든다 (재조회 사이의 변경이 검증 없이 나가지 않게).
  const [comparing, setComparing] = useState<{ latestVersion: number; draft: Draft } | null>(null)
  const [activating, setActivating] = useState<PolicyVersion | null>(null)
  const [checking, setChecking] = useState(false)
  const checkingRef = useRef(false)
  const [announcement, setAnnouncement] = useState('')

  const inputs = useRef(new Map<string, HTMLElement>())
  const register = (key: string) => (el: HTMLElement | null) => {
    if (el) inputs.current.set(key, el)
    else inputs.current.delete(key)
  }
  // 모달이 닫히며 연 버튼으로 돌려준 포커스 뒤에 옮겨야 한다 — 렌더가 끝난 뒤의 effect 에서 옮긴다.
  const focusAfter = useRef<string | null>(null)
  useEffect(() => {
    if (!focusAfter.current) return
    inputs.current.get(focusAfter.current)?.focus()
    focusAfter.current = null
  })
  // 저장 · 활성화 뒤 다시 시작하면 모달이 포커스를 돌려줄 버튼이 사라진다 — body 로 떨어졌으면 새 활성 버전 제목으로 옮긴다.
  const titleRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (restarted && document.activeElement === document.body) titleRef.current?.focus()
  }, [restarted])

  const fields = policyFields(policy)
  const errors: FieldErrors = { ...rejected, ...validatePolicy(policy, draft) }
  const warnings = policyWarnings(policy, draft)
  const changes = policyChanges(policy, draft)
  // 저장 직전 재조회 중에도 편집 · 되돌리기 · 활성화를 막는다.
  const frozen = locked || checking
  const dirty = changes.length > 0
  // 화면 순서대로 첫 위반 항목 (대상 머리 → 그 대상의 값).
  const firstInvalid = (errs: FieldErrors) => {
    const order = [fields[0].key, ...Object.keys(policy.targets).flatMap((t) => [targetKey(t), ...fields.filter((f) => f.path[1] === t).map((f) => f.key)])]
    return order.find((k) => errs[k])
  }
  // 서버 400 은 폼 경고 (role=alert) 가 읽으므로 다시 낭독하지 않는다.
  const focusFirst = (errs: FieldErrors, announce = true) => {
    const key = firstInvalid(errs)
    if (!key) return
    focusAfter.current = key
    if (announce) setAnnouncement(errs[key])
  }

  // 고친 항목과 그 대상의 서버 강조를 지운다.
  const change = (f: PolicyField, value: string) => {
    setDraft({ ...draft, [f.key]: value })
    const cleared = [f.key, f.path[0] === 'targets' ? targetKey(f.path[1]) : null]
    if (cleared.some((k) => k && rejected[k])) setRejected(Object.fromEntries(Object.entries(rejected).filter(([k]) => !cleared.includes(k))))
  }

  const startSave = async () => {
    if (locked || !dirty || checkingRef.current) return
    setFormError(null)
    const invalid = validatePolicy(policy, draft)
    if (Object.keys(invalid).length > 0) return focusFirst(invalid)
    const validated = draft
    checkingRef.current = true
    setChecking(true)
    try {
      // 편집하는 사이 다른 곳에서 활성 버전이 바뀌었는지 저장 직전에 다시 본다.
      const latest = await queryClient.fetchQuery({ ...currentPolicyQuery, staleTime: 0 })
      setComparing({ latestVersion: latest._id, draft: validated })
    } catch (e) {
      if (isForbidden(e)) return forbid()
      setFormError(e instanceof ApiError && e.status === 401 ? SESSION_CHANGED : describeApiError(e))
    } finally {
      checkingRef.current = false
      setChecking(false)
    }
  }

  // 서버는 어느 항목이 틀렸는지 알려 주지 않는다 (명세 4-8 응답에 위치가 없다). 직전 정책은 통과한 값이니 이번에 바꾼 항목 · 대상을 강조한다.
  const onRejected = (code: string) => {
    setComparing(null)
    const marks = rejectedMarks(policy, policyChanges(policy, comparing?.draft ?? draft), code)
    setRejected(marks)
    setFormError(code === 'ERR_TARGET_NOT_ALLOWED' ? TARGET_NOT_ALLOWED : POLICY_INVALID)
    focusFirst(marks, false)
  }

  const fieldInput = (f: PolicyField) => {
    const value = draft[f.key] ?? String(f.base)
    return (
      <TextField
        key={f.key}
        ref={register(f.key)}
        label={fieldLabel(f.path)}
        value={value}
        inputMode="decimal"
        readOnly={frozen}
        error={errors[f.key]}
        hint={[warnings[f.key] && `⚠ ${warnings[f.key]}`, fieldHint(f.path, value)].filter(Boolean).join(' · ') || undefined}
        onChange={(e) => change(f, e.target.value)}
      />
    )
  }

  return (
    <>
      <div className="policy-summary aiops-card"><span className="policy-active-pill">활성</span><div className="policy-summary-details"><h2 ref={titleRef} tabIndex={-1} className="policy-title">{`활성 정책 v${policy._id}`}</h2>
      <p className="aiops-meta">{`작성자 ${author(policy.createdBy)} · ${at(policy.createdAt)}`}</p></div>
      <small className="policy-mode-note">{`실행 모드 ${status.data?.mode ?? '확인 중'} · 실행 모드는 상단 헤더에서 바꿔요`}</small>
      <div className="policy-bar">
        <p role="status">{dirty ? `편집 중 · 바꾼 항목 ${changes.length}개` : '바꾼 항목이 없어요.'}</p>
        {dirty && (
          <Button
            variant="secondary"
            aria-disabled={frozen}
            onClick={() => {
              if (frozen) return
              setDraft({})
              setRejected({})
              setFormError(null)
            }}
          >
            되돌리기
          </Button>
        )}
        {/* disabled 로 하면 누른 직후 포커스가 사라진다 — aria-disabled 로 막고 startSave 에서 무시한다. */}
        <Button aria-disabled={locked || !dirty || checking} aria-busy={checking} onClick={() => void startSave()}>
          저장
        </Button>
      </div>
      </div>
      {formError && (
        <p className="place-review-form-error" role="alert">
          {formError}
        </p>
      )}

      <section className="aiops-card" aria-labelledby="policy-common-title">
        <h2 id="policy-common-title">AI 호출</h2>
        <div className="policy-fields">{fieldInput(fields[0])}</div>
      </section>
      {Object.entries(policy.targets).map(([target, values], i) => {
        const own = fields.filter((f) => f.path[1] === target && f.path.length === 3)
        const targetError = errors[targetKey(target)]
        const headingId = `policy-target-${i}`
        return (
          <section key={target} className={`aiops-card policy-target${targetError ? ' is-invalid' : ''}`} aria-labelledby={headingId}>
            <h2 id={headingId} ref={register(targetKey(target))} tabIndex={-1} className="aiops-mono">
              {target}
            </h2>
            {targetError && <p className="ui-field-error">{targetError}</p>}
            {own.length > 0 && <div className="policy-fields">{own.map(fieldInput)}</div>}
            {Object.keys(values.rules ?? {}).length > 0 && <div className="policy-rule-head" aria-hidden="true"><span>트리거 규칙</span><span>임계값</span><span>지속 시간 (초)</span><span>가중치</span><span>방향</span></div>}
            {Object.entries(values.rules ?? {}).map(([rule, ruleValues]) => (
              <fieldset key={rule} className="policy-rule">
                <legend>
                  <span className="aiops-mono">{rule}</span>
                  {typeof ruleValues.direction === 'string' && <span className="policy-direction">{ruleValues.direction === 'DOWN' ? '축소 방향' : ruleValues.direction === 'UP' ? '확대 방향' : ruleValues.direction}</span>}
                </legend>
                <div className="policy-fields">{fields.filter((f) => f.path[1] === target && f.path[3] === rule).map(fieldInput)}</div>
              </fieldset>
            ))}
          </section>
        )
      })}

      <VersionList locked={frozen} onActivate={setActivating} />

      {comparing && (
        <PolicyCompareModal
          baseVersion={policy._id}
          latestVersion={comparing.latestVersion}
          changes={policyChanges(policy, comparing.draft)}
          warnings={Object.entries(policyWarnings(policy, comparing.draft)).map(([key, message]) => ({ path: fields.find((f) => f.key === key)!.path, message }))}
          body={policyBody(policy, comparing.draft)}
          onRejected={onRejected}
          onSaved={reload}
          onClose={() => setComparing(null)}
        />
      )}
      {activating && (
        <ConfirmActionModal
          title={`정책 v${activating.version} 을 활성화할까요?`}
          description={`작성자 ${author(activating.createdBy)} · ${at(activating.createdAt)} 에 만든 버전이에요. 활성화하면 Agent 가 바로 이 버전으로 판정해요.${dirty ? ' 편집 중인 내용은 사라져요.' : ''}`}
          confirmLabel="활성화"
          variant="primary"
          withComment={false}
          successMessage={`정책 v${activating.version} 을 활성화했어요.`}
          run={() => activatePolicy(activating.version).then(reload)}
          onClose={() => setActivating(null)}
        />
      )}
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </>
  )
}

function VersionList({ locked, onActivate }: { locked: boolean; onActivate: (v: PolicyVersion) => void }) {
  const versions = useQuery(versionsQuery)
  useForbidden(versions.error)
  return (
    <section className="aiops-card policy-versions" aria-labelledby="policy-versions-title">
      <h2 id="policy-versions-title">정책 버전</h2>
      {versions.isError && !versions.data ? (
        <ErrorBanner title="버전 목록을 불러오지 못했어요." description={describeApiError(versions.error)} onRetry={() => void versions.refetch()} />
      ) : !versions.data ? (
        <div role="status">
          <span className="sr-only">불러오는 중</span>
          <Skeleton height="120px" />
        </div>
      ) : (
        <div className="aiops-table-wrap">
          <table className="aiops-table">
            <thead>
              <tr>
                <th scope="col">버전</th>
                <th scope="col">작성자</th>
                <th scope="col">시각</th>
                <th scope="col">상태</th>
              </tr>
            </thead>
            <tbody>
              {versions.data.items.map((v) => (
                <tr key={v.version}>
                  <td data-label="버전">{`v${v.version}`}</td>
                  <td data-label="작성자">{author(v.createdBy)}</td>
                  <td data-label="시각">
                    <time dateTime={v.createdAt}>{at(v.createdAt)}</time>
                  </td>
                  <td data-label="상태">
                    {v.active ? (
                      <strong className="policy-version-active">활성</strong>
                    ) : (
                      <Button variant="secondary" aria-label={`v${v.version} 활성화`} aria-disabled={locked} onClick={() => !locked && onActivate(v)}>
                        활성화
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
