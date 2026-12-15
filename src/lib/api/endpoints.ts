import { tokenStore } from '../../auth/tokenStore'
import { apiFetch, toTokenPair } from './client'

export type Role = 'USER' | 'ADMIN'
// AIOps 실행 모드 (GET /api/v1/aiops/status · PUT /api/v1/aiops/mode).
export type ExecutionMode = 'OFF' | 'DRY_RUN' | 'SUPERVISED' | 'AUTO'
export interface Member {
  memberId: number
  email: string
  nickname: string
  role: Role
}
export interface Area {
  areaCode: number
  name: string
  sigungus: { sigunguCode: number; name: string }[]
}

export const login = async (email: string, password: string) =>
  toTokenPair(await apiFetch<unknown>('/api/v1/auth/login', { method: 'POST', body: { email, password } }))

// body 를 시도마다 평가해, 401 → refresh 뒤 재시도에서 회전된 최신 refresh 토큰을 보낸다.
export const logout = () =>
  apiFetch<void>('/api/v1/auth/logout', { method: 'POST', body: () => ({ refreshToken: tokenStore.getRefresh() }), auth: true })

export const signup = (email: string, password: string, nickname: string) =>
  apiFetch<{ memberId: number; email: string; nickname: string }>('/api/v1/members', {
    method: 'POST',
    body: { email, password, nickname },
  })

export const getMe = () => apiFetch<Member>('/api/v1/members/me', { auth: true })

export const fetchAreas = async () => (await apiFetch<{ items: Area[] }>('/api/v1/areas')).items
