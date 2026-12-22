import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/authContext'
import { safeRedirect } from '../auth/safeRedirect'
import { ApiError, describeApiError } from '../lib/api/client'
import { signup } from '../lib/api/endpoints'
import { Button, TextField } from '../ui/controls'
import { ErrorBanner } from '../ui/feedback'
import coast from '../assets/busan-coast.png'

type Tab = 'login' | 'signup'
type Field = 'email' | 'password' | 'nickname'
type Errors = Partial<Record<Field, string>>

const TABS: { id: Tab; label: string }[] = [
  { id: 'login', label: '로그인' },
  { id: 'signup', label: '회원가입' },
]
const EMAIL_HINT = '이메일 형식으로 입력해 주세요.'
const PASSWORD_HINT = '비밀번호는 8~64자이고 72바이트 이하여야 해요.'
const NICKNAME_HINT = '닉네임은 1~30자로 입력해 주세요.'

const FIELDS: Field[] = ['email', 'password', 'nickname']
const length = (s: string) => [...s].length // code point 기준

// 서버가 400 에 필드 정보를 주지 않아 클라이언트에서 먼저 검증한다 (명세 F01).
function validate(tab: Tab, v: Record<Field, string>): Errors {
  const errors: Errors = {}
  if (!/^[^@\s]+@[^@\s]+$/.test(v.email)) errors.email = EMAIL_HINT
  if (tab === 'login') {
    if (!v.password) errors.password = '비밀번호를 입력해 주세요.'
    return errors
  }
  if (length(v.password) < 8 || length(v.password) > 64 || new TextEncoder().encode(v.password).length > 72) errors.password = PASSWORD_HINT
  if (length(v.nickname) < 1 || length(v.nickname) > 30) errors.nickname = NICKNAME_HINT
  return errors
}

type FocusTarget = 'email' | 'password' | null

function AuthForm({ tab, prefillEmail, focusOnMount, onRegistered }: { tab: Tab; prefillEmail: string | null; focusOnMount: FocusTarget; onRegistered: (email: string) => void }) {
  const { login } = useAuth()
  const queryClient = useQueryClient()
  const [errors, setErrors] = useState<Errors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const [initialFocus] = useState(focusOnMount)
  const isSignup = tab === 'signup'
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const focusField = (name: Field) => (form.current?.elements.namedItem(name) as HTMLInputElement | null)?.focus()

  // 탭을 바꿔 다시 마운트될 때는 포커스를 탭에 두고, 처음 들어왔을 때와 가입 직후에만 입력으로 보낸다.
  useEffect(() => {
    if (initialFocus) focusField(initialFocus)
  }, [initialFocus])

  const clear = (field: Field) => () => setErrors((e) => ({ ...e, [field]: undefined }))

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const values = {
      email: String(data.get('email')).trim().toLowerCase(),
      password: String(data.get('password')),
      nickname: String(data.get('nickname') ?? '').trim(),
    }
    setFormError(null)
    const invalid = validate(tab, values)
    setErrors(invalid)
    const firstInvalid = FIELDS.find((f) => invalid[f])
    if (firstInvalid) return focusField(firstInvalid)
    setBusy(true)
    let registered = false
    try {
      if (isSignup) {
        await signup(values.email, values.password, values.nickname)
        // 응답을 기다리는 사이 폼을 떠났다면 옛 자격으로 로그인해 새 세션을 덮어쓰지 않는다.
        if (!alive.current) return
        registered = true
      }
      await login(values.email, values.password)
      // 이동은 페이지의 status 감시가 맡는다. 이전 비회원 캐시는 새 세션으로 다시 받는다.
      void queryClient.invalidateQueries()
    } catch (err) {
      // 가입은 끝났는데 로그인이 실패했다 — 같은 폼을 다시 내면 409 가 되므로 로그인 탭으로 넘긴다.
      if (registered) onRegistered(values.email)
      else if (err instanceof ApiError && err.code === 'ERR_LOGIN_FAILED') setFormError('이메일 또는 비밀번호가 올바르지 않습니다.')
      else if (err instanceof ApiError && err.code === 'ERR_EMAIL_DUPLICATED') {
        setErrors({ email: '이미 가입된 이메일입니다.' })
        focusField('email')
      }
      else setFormError(describeApiError(err))
    } finally {
      if (alive.current) setBusy(false)
    }
  }

  return (
    <form ref={form} onSubmit={(e) => void onSubmit(e)} noValidate className="auth-form">
      {prefillEmail && <p role="status" className="rounded-sm bg-info-50 px-3 py-2 text-sm text-info-600">가입이 완료됐어요. 로그인해 주세요.</p>}
      {formError && <ErrorBanner title={formError} />}
      <TextField name="email" defaultValue={prefillEmail ?? undefined} type="email" label="이메일" placeholder="이메일을 입력하세요" autoComplete="email" error={errors.email} onChange={clear('email')} />
      <TextField
        name="password"
        type="password"
        label="비밀번호"
        placeholder={isSignup ? '8~64자, 72바이트 이하' : '비밀번호를 입력하세요'}
        autoComplete={isSignup ? 'new-password' : 'current-password'}
        error={errors.password}
        hint={isSignup && !errors.password ? PASSWORD_HINT : undefined}
        onChange={clear('password')}
      />
      {isSignup && <TextField name="nickname" label="닉네임" placeholder="1~30자" autoComplete="nickname" error={errors.nickname} onChange={clear('nickname')} />}
      <Button type="submit" loading={busy}>
        {isSignup ? '회원가입' : '로그인'}
      </Button>
    </form>
  )
}

export default function LoginPage() {
  const { status } = useAuth()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const tab: Tab = params.get('tab') === 'signup' ? 'signup' : 'login'
  const redirect = safeRedirect(params.get('redirect'))
  const [registeredEmail, setRegisteredEmail] = useState<string | null>(null)
  // 탭 전환은 라우터 transition 으로 늦게 반영된다 — 로그인 탭이 실제로 열린 뒤에만 안내를 보인다.
  const prefill = tab === 'login' ? registeredEmail : null
  const [entering, setEntering] = useState(true) // 처음 들어온 뒤 탭을 바꾸면 false

  // 이미 로그인했거나 방금 로그인에 성공하면 같은 경로로 나간다.
  useEffect(() => {
    if (status === 'authenticated') void navigate(redirect, { replace: true })
  }, [status, redirect, navigate])

  const select = (next: Tab) => {
    const p = new URLSearchParams(params)
    if (next === 'signup') p.set('tab', 'signup')
    else p.delete('tab')
    setParams(p, { replace: true })
    setRegisteredEmail(null)
    setEntering(false)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
    if (!step) return
    e.preventDefault()
    const next = TABS[(TABS.findIndex((t) => t.id === tab) + step + TABS.length) % TABS.length].id
    select(next)
    document.getElementById(`tab-${next}`)?.focus()
  }

  if (status !== 'anonymous') return null

  return (
    <div className="auth-page">
      <div className="auth-photo"><img src={coast} alt="" /><div className="auth-photo-copy"><strong>여행의 다음 장을<br />함께 열어보세요.</strong><p>마음에 드는 장소를 저장하고, 나만의 일정을 만들어 보세요.</p></div></div>
      <div className={`auth-card ${tab === 'signup' ? 'auth-card--signup' : ''}`}>
        <h1>Endless Trip</h1>
        <p className="auth-subtitle">{tab === 'signup' ? '새로운 여행을 준비하세요.' : '다시 만나서 반가워요.'}</p>
        <div role="tablist" aria-label="로그인 · 회원가입" onKeyDown={onKeyDown} className="auth-tabs">
          {TABS.map((t) => (
            <button
              key={t.id}
              id={`tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              aria-controls="auth-panel"
              tabIndex={tab === t.id ? 0 : -1}
              onClick={() => select(t.id)}
              className={tab === t.id ? 'is-active' : undefined}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div id="auth-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
          <AuthForm
            key={tab}
            tab={tab}
            prefillEmail={prefill}
            focusOnMount={prefill ? 'password' : entering ? 'email' : null}
            onRegistered={(email) => {
              select('login')
              setRegisteredEmail(email)
            }}
          />
        </div>
      </div>
    </div>
  )
}
