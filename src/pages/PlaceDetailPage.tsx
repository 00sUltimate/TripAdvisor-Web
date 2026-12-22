import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../auth/authContext'
import { useLoginRedirect } from '../auth/useLoginRedirect'
import { PlaceRating } from '../features/places/PlaceMap'
import { PlaceMiniMap } from '../features/places/PlaceMiniMap'
import { PlaceReviews } from '../features/places/PlaceReviews'
import { PlanPickerModal } from '../features/places/PlanPickerModal'
import { ApiError, describeApiError } from '../lib/api/client'
import { CONTENT_TYPES, fetchPlace } from '../lib/api/endpoints'
import { Button } from '../ui/controls'
import { Icon } from '../ui/Icon'
import { ErrorBanner, Skeleton } from '../ui/feedback'
import { Modal } from '../ui/Modal'
import { useToast } from '../ui/useToast'

export const PLACE_NOT_FOUND = '관광지를 찾을 수 없어요.'

// TourAPI 개요는 HTML 조각 (<br> · 태그 · 엔티티) 이다. <br> 은 줄바꿈으로 바꾸고 나머지 태그는 벗겨 텍스트로만 그린다.
// DOMParser 문서는 스크립트를 실행하지 않고 이미지도 불러오지 않는다.
const plainOverview = (overview: string) =>
  (new DOMParser().parseFromString(overview.replace(/<br\s*\/?>/gi, '\n'), 'text/html').body.textContent ?? '').trim()

// 관광지가 바뀌면 리뷰 페이지 · 모달 · 지도 상태를 모두 새로 시작한다.
export default function PlaceDetailPage() {
  const { placeId } = useParams()
  return <PlaceDetail key={placeId} rawId={placeId ?? ''} />
}

function PlaceDetail({ rawId }: { rawId: string }) {
  const { state } = useLocation()
  const exploreSearch = typeof state?.exploreSearch === 'string' ? state.exploreSearch : ''
  const placeId = /^\d{1,15}$/.test(rawId) ? Number(rawId) : null
  const { status } = useAuth()
  const navigate = useNavigate()
  const loginRedirect = useLoginRedirect()
  const toast = useToast()
  const [dialog, setDialog] = useState<'plan' | 'login' | null>(null)
  const [placeGone, setPlaceGone] = useState(false)
  const place = useQuery({
    queryKey: ['place', placeId],
    queryFn: ({ signal }) => fetchPlace(placeId!, signal),
    enabled: placeId !== null,
  })
  const error = place.error
  const gone = placeId === null || placeGone || (error instanceof ApiError && error.code === 'ERR_PLACE_NOT_FOUND')

  // 404: 안내 후 탐색 화면 (S02) 으로. 같은 문구 토스트는 ToastProvider 가 한 번만 띄운다.
  useEffect(() => {
    if (!gone) return
    toast({ tone: 'error', message: PLACE_NOT_FOUND })
    void navigate('/', { replace: true })
  }, [gone, navigate, toast])

  // 세션이 바뀐 뒤 받은 401 은 새 세션의 것이 아니다 — 로그인 상태면 유도 모달을 띄우지 않는다 (렌더 중 state 조정).
  // 일정 모달이 열린 채 세션이 끝나면 (일정 목록 401 등) 로그인 유도로 바꾼다.
  if (dialog === 'login' && status === 'authenticated') setDialog(null)
  const loginOpen = (dialog === 'login' || dialog === 'plan') && status === 'anonymous'
  // 세션 복원 중에는 회원인지 아직 모른다 — 누른 것을 무시한다 (포커스가 남도록 disabled 대신 aria-disabled).
  const openPlan = () => {
    if (status !== 'loading') setDialog(status === 'authenticated' ? 'plan' : 'login')
  }
  const unauthorized = () => setDialog('login')

  if (gone) return null
  const data = place.data

  return (
    <div className="place-detail">
      {error && !data ? (
        <ErrorBanner title="관광지 정보를 불러오지 못했어요." description={describeApiError(error)} onRetry={() => void place.refetch()} />
      ) : !data ? (
        <div className="place-hero" role="status">
          <span className="sr-only">불러오는 중</span>
          <Skeleton className="place-hero-image" />
          <div className="place-hero-body">
            <Skeleton height="36px" width="60%" />
            <Skeleton height="18px" width="80%" />
          </div>
        </div>
      ) : (
        <>
          <Link to={{ pathname: '/', search: exploreSearch }} className="place-back">← 여행지 탐색</Link>
          <header className="place-hero">
            <div className="place-cover" aria-hidden="true">
              {data.thumbnailUrl && <img className="place-hero-image" src={data.thumbnailUrl} alt="" onError={(event) => { event.currentTarget.hidden = true }} />}
            </div>
            <div className="place-hero-body">
              <span className="place-category">{CONTENT_TYPES.find(([id]) => id === data.contentTypeId)?.[1] ?? '여행지'}</span>
              <h1>{data.title}</h1>
              <p className="place-addr"><Icon name="pin" />{data.addr ?? '주소 정보 없음'}</p>
              <PlaceRating place={data} detail />
              <div>
                <Button aria-disabled={status === 'loading'} onClick={openPlan}>
                  <span aria-hidden="true">+</span> 일정에 추가
                </Button>
              </div>
            </div>
          </header>
          <div className="place-info">
            {data.overview && (
              <section className="place-overview" aria-labelledby="place-overview-heading">
                <h2 id="place-overview-heading">소개</h2>
                <p>{plainOverview(data.overview)}</p>
              </section>
            )}
            {data.lat !== null && data.lng !== null && <PlaceMiniMap lat={data.lat} lng={data.lng} />}
          </div>
        </>
      )}
      {placeId !== null && <PlaceReviews placeId={placeId} avgRating={data?.avgRating ?? null} reviewCount={data?.reviewCount ?? 0} onUnauthorized={unauthorized} onPlaceGone={() => setPlaceGone(true)} />}
      {dialog === 'plan' && status === 'authenticated' && placeId !== null && (
        <PlanPickerModal placeId={placeId} onClose={() => setDialog(null)} />
      )}
      <Modal
        open={loginOpen}
        className="ui-modal--login"
        title="로그인이 필요해요"
        onClose={() => setDialog(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDialog(null)}>
              취소
            </Button>
            <Button onClick={() => void loginRedirect()}>로그인</Button>
          </>
        }
      >
        <p>리뷰 작성과 일정 추가는 로그인한 회원만 할 수 있어요.</p>
      </Modal>
    </div>
  )
}
