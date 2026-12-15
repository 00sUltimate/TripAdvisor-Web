import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ApiError, refreshSession } from '../lib/api/client'
import { getMe, login as loginApi, logout as logoutApi, type Member } from '../lib/api/endpoints'
import { AuthContext, type AuthValue } from './authContext'
import { tokenStore } from './tokenStore'

export default function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [member, setMember] = useState<Member | null>(null)
  const [status, setStatus] = useState<AuthValue['status']>(() => (tokenStore.getRefresh() ? 'loading' : 'anonymous'))

  useEffect(() => {
    // refresh 실패 등으로 클라이언트가 세션을 지우면 상태도 따라간다.
    const unsubscribe = tokenStore.subscribeClear(() => {
      setMember(null)
      setStatus('anonymous')
      // 다른 회원의 캐시가 남지 않게 한다. clear() 는 fetch 중인 쿼리를 지워 observer 가 pending 에 멈추므로
      // reset 으로 데이터만 비우고 활성 쿼리는 다시 가져온다 (비회원 401 이면 error 로 끝난다).
      void queryClient.resetQueries()
      queryClient.getMutationCache().clear()
    })
    if (!tokenStore.getRefresh()) return unsubscribe
    let cancelled = false
    const epoch = tokenStore.getEpoch()
    refreshSession()
      .then(async () => {
        try {
          return await getMe()
        } catch (e) {
          // refresh 는 됐지만 회원 조회가 실패했다 (5xx · 네트워크). anonymous 로 보이는데 access 가 남으면
          // 요청만 로그인 상태로 나간다 — access 만 버리고 refresh 는 다음 새로고침의 재시도를 위해 남긴다.
          if (!cancelled && tokenStore.getEpoch() === epoch) tokenStore.dropAccess()
          throw e
        }
      })
      .then((me) => {
        if (cancelled || tokenStore.getEpoch() !== epoch) return
        setMember(me)
        setStatus('authenticated')
      })
      .catch((e: unknown) => {
        console.warn('session restore failed', e)
        // 인증 거부면 refreshSession 이 이미 세션을 지웠다. 네트워크 · 5xx 는 토큰을 남겨 다음 새로고침에서 다시 복원한다.
        // 복원이 늦게 실패하는 사이 로그인이 끝났을 수 있다 — loading 일 때만 anonymous 로 바꾼다.
        if (!cancelled) setStatus((s) => (s === 'loading' ? 'anonymous' : s))
      })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [queryClient])

  const login = useCallback(async (email: string, password: string) => {
    // 응답을 기다리는 사이 세션이 지워졌다 — 조용히 끝내면 로그인 화면이 성공으로 본다.
    const aborted = () => new ApiError({ status: 401, code: 'ERR_INVALID_TOKEN' })
    // 진행 중인 복원 · refresh 응답이 이 로그인 뒤에 도착해 이전 세션으로 덮지 않게 무효화한다.
    tokenStore.invalidate()
    const epoch = tokenStore.getEpoch()
    const tokens = await loginApi(email, password)
    if (tokenStore.getEpoch() !== epoch) throw aborted()
    tokenStore.set(tokens)
    let me: Member
    try {
      me = await getMe()
    } catch (e) {
      // 그사이 다른 로그인이 시작 · 완료됐으면 지금 저장된 세션은 이 로그인의 것이 아니다 — 지우지 않는다.
      if (tokenStore.getEpoch() === epoch) tokenStore.clear()
      throw e
    }
    if (tokenStore.getEpoch() !== epoch) throw aborted()
    setMember(me)
    setStatus('authenticated')
  }, [])

  const logout = useCallback(async () => {
    const epoch = tokenStore.getEpoch()
    const sentRefresh = tokenStore.getRefresh()
    try {
      if (sentRefresh) await logoutApi()
    } catch (e) {
      console.warn('logout request failed; clearing local session', e)
    } finally {
      // 요청을 기다리는 사이 새 로그인이 성공해 토큰이 바뀌었으면 그 세션은 지우지 않는다 (서버에는 옛 refresh 토큰으로
      // logout 이 갔으므로 옛 세션만 폐기된다). 로그인이 실패해 epoch 만 바뀌었으면 토큰이 그대로라 원래 세션을 지운다.
      if (tokenStore.getEpoch() === epoch || tokenStore.getRefresh() === sentRefresh) tokenStore.clear()
    }
  }, [])

  const value = useMemo(() => ({ member, status, login, logout }), [member, status, login, logout])
  return <AuthContext value={value}>{children}</AuthContext>
}
