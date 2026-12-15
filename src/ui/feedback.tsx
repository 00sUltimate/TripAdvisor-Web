import type { ReactNode } from 'react'
import { Button } from './controls'
import { Icon } from './Icon'

export function Skeleton({
  className = '',
  width,
  height,
}: {
  className?: string
  width?: string
  height?: string
}) {
  return (
    <span
      className={`ui-skeleton ${className}`}
      aria-hidden="true"
      style={{ width, height }}
    />
  )
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <div className="ui-empty">
      <span className="ui-empty-mark">
        <Icon name="spark" width="30" height="30" />
      </span>
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      {action}
    </div>
  )
}

export function ErrorBanner({
  title,
  description,
  onRetry,
}: {
  title: string
  description?: string
  onRetry?: () => void
}) {
  return (
    <div className="ui-error-banner" role="alert">
      <span className="ui-error-symbol">
        <Icon name="warning" width="26" height="26" />
      </span>
      <div>
        <strong>{title}</strong>
        {description && <p>{description}</p>}
      </div>
      {onRetry && (
        <Button variant="secondary" onClick={onRetry}>
          다시 시도
        </Button>
      )}
    </div>
  )
}

export function Pagination({
  page,
  totalPages,
  onPageChange,
}: {
  page: number
  totalPages: number
  onPageChange: (page: number) => void
}) {
  if (totalPages < 1) return null
  return (
    <nav className="ui-pagination" aria-label="페이지 탐색">
      <Button
        variant="ghost"
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
        aria-label="이전 페이지"
      >
        <Icon name="arrowLeft" />
      </Button>
      <span>
        <strong>{page}</strong> / {totalPages}
      </span>
      <Button
        variant="ghost"
        disabled={page >= totalPages}
        onClick={() => onPageChange(page + 1)}
        aria-label="다음 페이지"
      >
        <Icon name="arrowRight" />
      </Button>
    </nav>
  )
}
