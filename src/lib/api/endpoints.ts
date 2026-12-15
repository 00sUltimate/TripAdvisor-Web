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

// 상세는 목록 필드에 개요 · 시군구 · 동기화 시각을 더한다 (F03).
export interface PlaceDetail extends Place {
  overview: string | null
  sigunguCode: number | null
  syncedAt: string | null
}
export const fetchPlace = (placeId: number, signal?: AbortSignal) => apiFetch<PlaceDetail>(`/api/v1/places/${placeId}`, { signal })

export const REVIEW_PAGE_SIZE = 10
export interface Review {
  reviewId: number
  placeId: number
  memberId: number
  nickname: string
  rating: number
  content: string
  createdAt: string
  updatedAt: string
}
export interface ReviewPage {
  items: Review[]
  page: number
  size: number
  totalCount: number
}
export interface ReviewInput {
  rating: number
  content: string
}

// 리뷰 목록은 최신순이다 (F04). page 는 0부터.
export const fetchReviews = (placeId: number, page: number, signal?: AbortSignal) =>
  apiFetch<ReviewPage>(`/api/v1/places/${placeId}/reviews?page=${page}&size=${REVIEW_PAGE_SIZE}`, { signal })
export const createReview = (placeId: number, input: ReviewInput) =>
  apiFetch<Review>(`/api/v1/places/${placeId}/reviews`, { method: 'POST', body: input, auth: true })
export const updateReview = (reviewId: number, input: ReviewInput) =>
  apiFetch<Review>(`/api/v1/reviews/${reviewId}`, { method: 'PATCH', body: input, auth: true })
export const deleteReview = (reviewId: number) => apiFetch<void>(`/api/v1/reviews/${reviewId}`, { method: 'DELETE', auth: true })

// 날짜는 'YYYY-MM-DD'. 목록은 생성일 최신순이다 (F05).
export interface PlanSummary {
  planId: number
  title: string
  startDate: string
  endDate: string
  placeCount: number
  createdAt: string
}
export interface AddedPlanItem {
  itemId: number
  dayNo: number
  seq: number
  placeId: number
}

export const fetchPlans = async (signal?: AbortSignal) =>
  (await apiFetch<{ items: PlanSummary[] }>('/api/v1/plans', { auth: true, signal })).items
export const addPlanItem = (planId: number, dayNo: number, placeId: number) =>
  apiFetch<AddedPlanItem>(`/api/v1/plans/${planId}/items`, { method: 'POST', body: { dayNo, placeId }, auth: true })

// 상세 · 생성 · 수정 응답 (F05). days 는 항목이 있는 일차만 dayNo 오름차순이다 (WAS PlanDetail).
export interface PlanItem {
  itemId: number
  seq: number
  placeId: number
  title: string
  // 좌표가 없는 관광지는 null — 경로 선에서 뺀다.
  lat: number | null
  lng: number | null
  memo: string | null
}
export interface PlanDetail {
  planId: number
  title: string
  startDate: string
  endDate: string
  days: { dayNo: number; items: PlanItem[] }[]
  createdAt: string
}
// 생성 (POST) 과 전체 수정 (PUT) 의 같은 본문. 항목은 보낸 순서대로 seq 가 매겨진다.
export interface PlanInput {
  title: string
  startDate: string
  endDate: string
  days: { dayNo: number; items: { placeId: number; memo?: string }[] }[]
}

export const fetchPlan = (planId: number, signal?: AbortSignal) => apiFetch<PlanDetail>(`/api/v1/plans/${planId}`, { auth: true, signal })
export const createPlan = (input: PlanInput) => apiFetch<PlanDetail>('/api/v1/plans', { method: 'POST', body: input, auth: true })
export const updatePlan = (planId: number, input: PlanInput) =>
  apiFetch<PlanDetail>(`/api/v1/plans/${planId}`, { method: 'PUT', body: input, auth: true })
export const deletePlan = (planId: number) => apiFetch<void>(`/api/v1/plans/${planId}`, { method: 'DELETE', auth: true })
