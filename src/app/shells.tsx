import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/authContext'
import { ConfirmActionModal } from '../features/aiops/ConfirmActionModal'
import { statusQuery } from '../features/aiops/queries'
import { useForbidden } from '../features/aiops/useForbidden'
import { putMode } from '../lib/api/aiops'
import type { ExecutionMode } from '../lib/api/endpoints'
import { OpsLayout } from '../layouts/OpsLayout'
import { TravelLayout } from '../layouts/TravelLayout'
import { useToast } from '../ui/useToast'

export function TravelShell() {
  const { member, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const toast = useToast()
  const forbidden = (location.state as { notice?: unknown } | null)?.notice === 'forbidden'
  // StrictMode 의 effect 재실행에서도 같은 이동에 토스트를 두 번 띄우지 않게 위치 key 로 막는다.
  const noticed = useRef<string | null>(null)

  useEffect(() => {
    if (!forbidden || noticed.current === location.key) return
    noticed.current = location.key
    toast({ tone: 'error', message: '권한이 없는 화면이에요.' })
    // state 를 지워 새로고침 · 뒤로가기로 다시 뜨지 않게 한다.
    void navigate(location.pathname + location.search, { replace: true, state: null })
  }, [forbidden, location.key, location.pathname, location.search, navigate, toast])

  // 라우터는 위치 변경을 transition 으로 반영해, logout 뒤 navigate('/') 하면 세션 삭제로 인한 렌더가 먼저 와서
  // RequireAuth 가 /login 으로 보낸다. 그래서 / 로 이동이 반영된 뒤에 세션을 지운다.
  const leaving = useRef(false)
  useEffect(() => {
    if (!leaving.current) return
    // / 로 가기 전에 다른 곳으로 이동했으면 로그아웃을 취소한다 — 나중에 / 로 갈 때 뜻밖에 로그아웃되지 않게.
    leaving.current = false
    if (location.pathname === '/') void logout()
  }, [location.key, location.pathname, logout])

  return (
    <TravelLayout
      member={member}
      onLogout={() => {
        leaving.current = true
        void navigate('/')
      }}
    >
      <Outlet />
    </TravelLayout>
  )
}

export function OpsShell() {
  const { member } = useAuth()
  // 실행 모드는 상태 API 가 원본이고, 바꾸는 길은 PUT /api/v1/aiops/mode 하나다 (명세 1-9). 확인 모달을 거친다.
  const status = useQuery(statusQuery)
  useForbidden(status.error)
  const [next, setNext] = useState<ExecutionMode | null>(null)
  const mode = status.data?.mode ?? null
  return (
    <OpsLayout member={member} mode={mode} onModeChange={(value) => mode !== null && value !== mode && setNext(value)}>
      <Outlet />
      {next && (
        <ConfirmActionModal
          title="실행 모드를 바꿀까요?"
          description={`${mode} → ${next}. ${MODE_HINT[next]}`}
          confirmLabel="모드 전환"
          variant="primary"
          withComment={false}
          successMessage={`실행 모드를 ${next} 로 바꿨어요.`}
          run={() => putMode(next)}
          onClose={() => setNext(null)}
        />
      )}
    </OpsLayout>
  )
}

const MODE_HINT: Record<ExecutionMode, string> = {
  OFF: 'Agent 가 판단하지 않아요.',
  DRY_RUN: '판단과 기록만 하고 실행하지 않아요.',
  SUPERVISED: '모든 실행에 운영자 승인이 필요해요.',
  AUTO: '가드레일을 통과하면 자동으로 실행해요.',
}
