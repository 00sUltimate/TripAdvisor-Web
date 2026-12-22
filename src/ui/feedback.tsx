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

const PAGE_WINDOW = 5

// 현재 페이지 주변 최대 PAGE_WINDOW 개. 처음 · 끝에서는 창을 밀어 개수를 유지한다.
function pageWindow(page: number, totalPages: number): number[] {
  const size = Math.min(PAGE_WINDOW, totalPages)
  const start = Math.max(1, Math.min(page - Math.floor(PAGE_WINDOW / 2), totalPages - size + 1))
  return Array.from({ length: size }, (_, i) => start + i)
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
      {pageWindow(page, totalPages).map((n) => (
        <Button
          key={n}
          variant="ghost"
          className="ui-pagination-page"
          aria-current={n === page ? 'page' : undefined}
          aria-label={`${n} 페이지`}
          onClick={() => onPageChange(n)}
        >
          {n}
        </Button>
      ))}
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
