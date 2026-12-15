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

// 콘텐츠 유형 8종 (F02). 그 밖의 값은 WAS 가 400 ERR_INVALID_FILTER 로 거절한다.
export const CONTENT_TYPES = [
  [12, '관광지'], [14, '문화시설'], [15, '축제'], [25, '여행코스'],
  [28, '레포츠'], [32, '숙박'], [38, '쇼핑'], [39, '음식점'],
] as const
export const PLACE_PAGE_SIZE = 20

export interface Place {
  placeId: number
  contentTypeId: number
  title: string
  addr: string | null
  // 좌표가 없는 관광지는 null — 목록에만 보이고 마커를 그리지 않는다.
  lat: number | null
  lng: number | null
  thumbnailUrl: string | null
  avgRating: number | null
  reviewCount: number
}
export interface PlaceQuery {
  areaCode: number
  sigunguCode?: number
  contentTypeId?: number
  keyword?: string
  page: number // API 기준, 0부터
}
export interface PlacePage {
  items: Place[]
  page: number
  size: number
  totalCount: number
}

export const fetchPlaces = (query: PlaceQuery, signal?: AbortSignal) => {
  const params = new URLSearchParams({ size: String(PLACE_PAGE_SIZE) })
  for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== '') params.set(key, String(value))
  return apiFetch<PlacePage>(`/api/v1/places?${params}`, { signal })
}
