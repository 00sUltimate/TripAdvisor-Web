import { useMutation } from '@tanstack/react-query'
import { useId, useRef, useState, type FormEvent } from 'react'
import { useAuth } from '../../auth/authContext'
import { ApiError, describeApiError } from '../../lib/api/client'
import type { Review, ReviewInput } from '../../lib/api/endpoints'
import { Button } from '../../ui/controls'

const CONTENT_MAX = 1000
const RATINGS = [1, 2, 3, 4, 5]
export const RATING_HINT = '별점을 1~5점 중에서 골라 주세요.'
export const CONTENT_HINT = '내용은 1~1000자로 입력해 주세요.'
export const REVIEW_DUPLICATED = '이미 이 관광지에 리뷰를 작성했어요.'
export const SESSION_CHANGED = '세션이 바뀌어 저장하지 못했어요. 다시 시도해 주세요.'

const length = (s: string) => [...s].length // WAS 와 같이 code point 기준

type FieldErrors = { rating?: string; content?: string }
// 화면 공통 처리 (로그인 유도 · 토스트 · 이동) 를 마쳤으면 true. false 면 폼이 문구를 직접 보인다.
export type WriteErrorHandler = (e: unknown) => boolean

function validate(rating: number, content: string): FieldErrors {
  const errors: FieldErrors = {}
  if (!RATINGS.includes(rating)) errors.rating = RATING_HINT
  const trimmed = content.trim()
  if (length(trimmed) < 1 || length(trimmed) > CONTENT_MAX) errors.content = CONTENT_HINT
  return errors
}

export function ReviewForm({
  initial,
  submitLabel,
  save,
  onSaved,
  onError,
  onDuplicate,
  onCancel,
}: {
  initial?: ReviewInput
  submitLabel: string
  save: (input: ReviewInput) => Promise<Review>
  onSaved: () => void
  onError: WriteErrorHandler
  onDuplicate?: () => void
  onCancel?: () => void
}) {
  const id = useId()
  const { status } = useAuth()
  const [rating, setRating] = useState(initial?.rating ?? 0)
  const [content, setContent] = useState(initial?.content ?? '')
  const [errors, setErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const textarea = useRef<HTMLTextAreaElement>(null)
  // 같은 렌더 안의 연속 제출은 isPending 이 아직 false 라 ref 로 막는다.
  const submitting = useRef(false)
  // 401 은 다음 렌더의 status 로 판정한다 — onError 의 클로저는 세션이 지워지기 전 status 를 본다.
  // 세션이 끝났으면 (anonymous) 호출부가 로그인 유도를 맡고, 로그인 상태면 옛 세션의 401 이라 폼에서 다시 시도를 안내한다.
  const [got401, setGot401] = useState(false)
  if (got401 && status !== 'loading') {
    setGot401(false)
    if (status === 'authenticated') setFormError(SESSION_CHANGED)
  }
  const focusField = (invalid: FieldErrors) => {
    if (invalid.rating) document.getElementById(`${id}-rating-1`)?.focus()
    else if (invalid.content) textarea.current?.focus()
  }

  // 실패하면 입력값을 그대로 둔다 (503 읽기 전용에서도 작성 내용 유지 — 명세 S03).
  const mutation = useMutation({
    mutationFn: save,
    onSettled: () => {
      submitting.current = false
    },
    onSuccess: () => {
      if (!initial) {
        setRating(0)
        setContent('')
      }
      onSaved()
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'ERR_INVALID_INPUT') {
        // 서버는 어느 필드가 틀렸는지 알려 주지 않는다 — 두 필드 아래에 형식을 함께 안내한다.
        const invalid = { rating: RATING_HINT, content: CONTENT_HINT }
        setErrors(invalid)
        focusField(invalid)
        return
      }
      if (e instanceof ApiError && e.code === 'ERR_REVIEW_DUPLICATED') {
        setFormError(REVIEW_DUPLICATED)
        onDuplicate?.()
        return
      }
      if (e instanceof ApiError && e.status === 401) setGot401(true)
      if (!onError(e)) setFormError(describeApiError(e))
    },
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (submitting.current) return
    setFormError(null)
    const invalid = validate(rating, content)
    setErrors(invalid)
    if (invalid.rating || invalid.content) return focusField(invalid)
    submitting.current = true
    mutation.mutate({ rating, content: content.trim() })
  }

  return (
    <form className="place-review-form" onSubmit={submit} noValidate>
      {formError && (
        <p className="place-review-form-error" role="alert">
          {formError}
        </p>
      )}
      <fieldset className="place-rating-input" aria-describedby={errors.rating ? `${id}-rating-error` : undefined}>
        <legend>별점</legend>
        <div>
          {RATINGS.map((n) => (
            <label key={n} className={n <= rating ? 'is-on' : undefined}>
              <input
                type="radio"
                id={`${id}-rating-${n}`}
                name={`${id}-rating`}
                value={n}
                checked={rating === n}
                aria-invalid={Boolean(errors.rating)}
                onChange={() => {
                  setRating(n)
                  setErrors((v) => ({ ...v, rating: undefined }))
                }}
              />
              <span aria-hidden="true">★</span>
              <span className="sr-only">{`${n}점`}</span>
            </label>
          ))}
        </div>
        {errors.rating && (
          <p id={`${id}-rating-error`} className="ui-field-error">
            {errors.rating}
          </p>
        )}
      </fieldset>
      <div className="ui-field">
        <label htmlFor={`${id}-content`}>내용</label>
        <textarea
          ref={textarea}
          id={`${id}-content`}
          rows={4}
          value={content}
          autoFocus={Boolean(initial)}
          aria-invalid={Boolean(errors.content)}
          aria-describedby={`${id}-content-description`}
          onChange={(e) => {
            setContent(e.target.value)
            setErrors((v) => ({ ...v, content: undefined }))
          }}
        />
        <div id={`${id}-content-description`}>
          {errors.content && <p className="ui-field-error">{errors.content}</p>}
          <p className="ui-field-hint">{`${length(content.trim())} / ${CONTENT_MAX}`}</p>
        </div>
      </div>
      <div className="place-review-form-actions">
        {onCancel && (
          <Button type="button" variant="secondary" onClick={onCancel}>
            취소
          </Button>
        )}
        {/* disabled 로 하면 누른 직후 포커스가 사라진다 — aria-disabled 로 막고 중복 제출은 submit 에서 무시한다. */}
        <Button type="submit" aria-disabled={mutation.isPending} aria-busy={mutation.isPending}>
          {submitLabel}
        </Button>
      </div>
    </form>
  )
}
