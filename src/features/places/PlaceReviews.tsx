import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../../auth/authContext'
import { ApiError, describeApiError } from '../../lib/api/client'
import { localDate } from '../../lib/localDate'
import { REVIEW_PAGE_SIZE, createReview, deleteReview, fetchReviews, updateReview, type Review } from '../../lib/api/endpoints'
import { Button } from '../../ui/controls'
import { EmptyState, ErrorBanner, Pagination, Skeleton } from '../../ui/feedback'
import { Modal } from '../../ui/Modal'
import { useToast } from '../../ui/useToast'
import { REVIEW_DUPLICATED, ReviewForm, type WriteErrorHandler } from './ReviewForm'

const SKELETON_ROWS = 3

const isReadOnly = (e: unknown) => e instanceof ApiError && e.status === 503 && e.code === 'ERR_SERVICE_READ_ONLY'
const reviewDomId = (reviewId: number) => `review-${reviewId}`

interface ReviewsProps {
  placeId: number
  avgRating: number | null
  reviewCount: number
  onUnauthorized: () => void
  onPlaceGone: () => void
}

export function PlaceReviews({ placeId, avgRating, reviewCount, onUnauthorized, onPlaceGone }: ReviewsProps) {
  const { status, member } = useAuth()
  const queryClient = useQueryClient()
  const toast = useToast()
  const headingRef = useRef<HTMLHeadingElement>(null)
  const [page, setPage] = useState(0) // API 기준, 0부터
  const [writing, setWriting] = useState(false)
  const reviews = useQuery({
    queryKey: ['reviews', placeId, page],
    queryFn: ({ signal }) => fetchReviews(placeId, page, signal),
    placeholderData: keepPreviousData,
  })
  const data = reviews.data
  const loading = reviews.isPending || reviews.isPlaceholderData
  const totalReviews = data?.totalCount ?? reviewCount
  const mine = (r: Review) => member !== null && r.memberId === member.memberId

  // 별점 요약 (상세) 과 목록을 함께 새로 받는다.
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['reviews', placeId] })
    void queryClient.invalidateQueries({ queryKey: ['place', placeId] })
  }

  const handleWriteError: WriteErrorHandler = (e) => {
    if (!(e instanceof ApiError)) return false
    if (e.status === 401) onUnauthorized()
    // 읽기 전용 안내는 ApiErrorToaster 가 띄운다 — 여기서 다시 띄우지 않고 작성 내용만 남긴다.
    else if (isReadOnly(e)) return true
    else if (e.code === 'ERR_REVIEW_FORBIDDEN' || e.code === 'ERR_REVIEW_NOT_FOUND') {
      toast({ tone: 'error', message: e.code === 'ERR_REVIEW_FORBIDDEN' ? '이 리뷰를 바꿀 권한이 없어요.' : '이미 삭제된 리뷰예요.' })
      refresh()
    } else if (e.code === 'ERR_PLACE_NOT_FOUND') onPlaceGone()
    else return false
    return true
  }

  // 목록을 다시 받은 뒤 할 일 — 삭제 뒤 제목으로 포커스, 409 뒤 내 리뷰로 스크롤.
  // 재조회가 끝나면 (성공 · 실패 모두) 한 번만 하고 지운다. since 는 요청 시점의 마지막 갱신 시각이다.
  const afterRefetch = useRef<{ action: 'focusHeading' | 'showMine'; since: number } | null>(null)
  const settledAt = Math.max(reviews.dataUpdatedAt, reviews.errorUpdatedAt)
  const refreshThen = (action: 'focusHeading' | 'showMine') => {
    afterRefetch.current = { action, since: settledAt }
    refresh()
  }
  useEffect(() => {
    const pending = afterRefetch.current
    if (!pending || settledAt <= pending.since) return
    afterRefetch.current = null
    if (pending.action === 'focusHeading') return headingRef.current?.focus()
    // 내 리뷰가 다시 받은 페이지에 있을 때만 옮긴다 (회원별 리뷰 조회 API 가 없다).
    const own = data?.items.find(mine)
    const el = own && document.getElementById(reviewDomId(own.reviewId))
    el?.scrollIntoView({ block: 'center' })
    el?.focus()
  })

  // 목록 조회에서 관광지가 없어졌으면 쓰기 경로와 같이 탐색 화면으로 보낸다.
  const listGone = reviews.error instanceof ApiError && reviews.error.code === 'ERR_PLACE_NOT_FOUND'
  useEffect(() => {
    if (listGone) onPlaceGone()
  }, [listGone, onPlaceGone])

  // 세션 복원 중에는 회원인지 아직 모른다 — 누른 것을 무시한다 (일정 추가 버튼과 같다).
  const openWrite = () => {
    if (status === 'loading') return
    if (status === 'authenticated') setWriting(true)
    else onUnauthorized()
  }

  return (
    <section className="place-reviews" aria-labelledby="place-reviews-heading">
      <div className="place-reviews-heading"><div><h2 id="place-reviews-heading" ref={headingRef} tabIndex={-1}>여행자 리뷰</h2><p>{avgRating === null ? `${totalReviews}개 리뷰` : `${avgRating.toFixed(1)} / 5.0 · ${totalReviews}개 리뷰`}</p></div><Button variant="secondary" aria-disabled={status === 'loading'} onClick={openWrite}>리뷰 작성</Button></div>
      {status === 'authenticated' ? (
        <Modal open={writing} title="리뷰 작성" className="ui-modal--review" onClose={() => setWriting(false)}><p className="place-review-intro">이 장소에 대한 여행 경험을 남겨보세요.</p><ReviewForm
          submitLabel="리뷰 등록"
          save={(input) => createReview(placeId, input)}
          onSaved={() => {
            setWriting(false)
            toast({ tone: 'success', message: '리뷰를 등록했어요.' })
            setPage(0)
            refresh()
          }}
          onError={handleWriteError}
          onDuplicate={() => {
            // aria-modal 이 열린 채로 뒤의 내 리뷰에 포커스를 줄 수 없다 — 폼의 안내가 사라지니 토스트로 알린다.
            setWriting(false)
            toast({ tone: 'error', message: REVIEW_DUPLICATED })
            refreshThen('showMine')
          }}
          onCancel={() => setWriting(false)}
        /></Modal>
      ) : null}
      <div aria-busy={loading}>
        {reviews.isError && !data ? (
          <ErrorBanner title="리뷰를 불러오지 못했어요." description={describeApiError(reviews.error)} onRetry={() => void reviews.refetch()} />
        ) : loading ? (
          <div role="status">
            <span className="sr-only">불러오는 중</span>
            {Array.from({ length: SKELETON_ROWS }, (_, i) => (
              <Skeleton key={i} className="explore-skeleton" height="72px" />
            ))}
          </div>
        ) : !data ? null : data.items.length > 0 ? (
          <ul className="place-review-list">
            {data.items.map((review) => (
              <ReviewItem
                key={review.reviewId}
                review={review}
                own={mine(review)}
                onError={handleWriteError}
                onChanged={refresh}
                onDeleted={() => refreshThen('focusHeading')}
              />
            ))}
          </ul>
        ) : data.totalCount > 0 ? (
          <EmptyState
            title="이 페이지에는 리뷰가 없어요"
            action={<Button variant="secondary" onClick={() => setPage(0)}>첫 페이지로</Button>}
          />
        ) : (
          <EmptyState title="첫 리뷰를 남겨 주세요." />
        )}
        {/* 로딩 중에도 언마운트하지 않아야 누른 페이지 버튼의 포커스가 남는다. Pagination 은 1부터, API 는 0부터 센다. */}
        {data && data.items.length > 0 && (
          <Pagination
            page={page + 1}
            totalPages={Math.ceil(data.totalCount / REVIEW_PAGE_SIZE)}
            onPageChange={(next) => {
              if (!loading) setPage(next - 1)
            }}
          />
        )}
      </div>
    </section>
  )
}

function Stars({ rating }: { rating: number }) {
  return (
    <span className="place-review-stars">
      <span aria-hidden="true">{'★'.repeat(rating) + '☆'.repeat(5 - rating)}</span>
      <span className="sr-only">{`별점 ${rating}점`}</span>
    </span>
  )
}

function ReviewItem({
  review,
  own,
  onError,
  onChanged,
  onDeleted,
}: {
  review: Review
  own: boolean
  onError: WriteErrorHandler
  onChanged: () => void
  onDeleted: () => void
}) {
  const toast = useToast()
  const [editing, setEditing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const actions = useRef<HTMLDivElement>(null)
  const wasEditing = useRef(false)
  // 수정 폼을 닫으면 사라졌던 [수정] 버튼으로 포커스를 돌려준다.
  useEffect(() => {
    if (wasEditing.current && !editing) actions.current?.querySelector('button')?.focus()
    wasEditing.current = editing
  }, [editing])

  const remove = useMutation({
    mutationFn: () => deleteReview(review.reviewId),
    onSuccess: () => {
      setConfirming(false)
      toast({ tone: 'success', message: '리뷰를 삭제했어요.' })
      onDeleted()
    },
    onError: (e) => {
      setConfirming(false)
      if (!onError(e)) toast({ tone: 'error', message: describeApiError(e) })
    },
  })

  return (
    <li id={reviewDomId(review.reviewId)} className="place-review" tabIndex={-1}>
      <div className="place-review-head">
        <strong>{review.nickname}</strong>
        <Stars rating={review.rating} />
        <time dateTime={review.createdAt}>{localDate(review.createdAt)}</time>
        {own && <span className="place-review-mine">내 리뷰</span>}
      </div>
      {editing ? (
        <ReviewForm
          initial={review}
          submitLabel="수정 완료"
          save={(input) => updateReview(review.reviewId, input)}
          onSaved={() => {
            toast({ tone: 'success', message: '리뷰를 수정했어요.' })
            setEditing(false)
            onChanged()
          }}
          onError={(e) => {
            // 권한 · 없는 리뷰는 목록을 새로 받으므로 수정 폼을 닫는다.
            if (e instanceof ApiError && (e.code === 'ERR_REVIEW_FORBIDDEN' || e.code === 'ERR_REVIEW_NOT_FOUND')) setEditing(false)
            return onError(e)
          }}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <p className="place-review-content">{review.content}</p>
      )}
      {own && !editing && (
        <div ref={actions} className="place-review-actions">
          <Button variant="ghost" onClick={() => setEditing(true)}>
            수정
          </Button>
          <Button variant="ghost" onClick={() => setConfirming(true)}>
            삭제
          </Button>
        </div>
      )}
      <Modal
        open={confirming}
        title="리뷰를 삭제할까요?"
        onClose={() => setConfirming(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              취소
            </Button>
            <Button
              variant="danger"
              aria-disabled={remove.isPending}
              aria-busy={remove.isPending}
              onClick={() => {
                if (!remove.isPending) remove.mutate()
              }}
            >
              삭제
            </Button>
          </>
        }
      >
        <p>삭제한 리뷰는 되돌릴 수 없어요.</p>
      </Modal>
    </li>
  )
}
