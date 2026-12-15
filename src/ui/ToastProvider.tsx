import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ToastContext } from './toastContext'
import type { ToastInput, ToastItem } from './toastContext'
import { Icon } from './Icon'

let nextToastId = 0

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([])
  // 연속 호출에서도 중복을 거르도록 렌더 밖 최신 목록을 함께 둔다.
  const toastsRef = useRef<ToastItem[]>([])
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>())

  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id)
    if (timer) clearTimeout(timer)
    timers.current.delete(id)
    toastsRef.current = toastsRef.current.filter((toast) => toast.id !== id)
    setToasts(toastsRef.current)
  }, [])

  const notify = useCallback(
    (toast: ToastInput) => {
      const autoClose = toast.tone !== 'error' && !toast.actionLabel && !toast.onAction
      const startTimer = (id: number) => {
        const previous = timers.current.get(id)
        if (previous) clearTimeout(previous)
        timers.current.set(
          id,
          setTimeout(() => dismiss(id), 4000),
        )
      }
      // 같은 tone · message 가 이미 떠 있으면 새로 쌓지 않고 타이머만 다시 시작한다.
      const existing = toastsRef.current.find(
        (item) => item.tone === toast.tone && item.message === toast.message,
      )
      if (existing) {
        if (autoClose) startTimer(existing.id)
        return
      }
      const id = ++nextToastId
      const item = { ...toast, id }
      toastsRef.current = [...toastsRef.current, item]
      setToasts(toastsRef.current)
      if (autoClose) startTimer(id)
    },
    [dismiss],
  )

  useEffect(() => {
    const activeTimers = timers.current
    return () => {
      for (const timer of activeTimers.values()) clearTimeout(timer)
      activeTimers.clear()
    }
  }, [])

  return (
    <ToastContext.Provider value={notify}>
      {children}
      <div className="ui-toast-stack">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`ui-toast ui-toast--${toast.tone}`}
            role={toast.tone === 'error' ? 'alert' : 'status'}
          >
            <span className="ui-toast-icon">
              <Icon
                name={
                  toast.tone === 'success' ? 'check' : toast.tone === 'info' ? 'diamond' : 'warning'
                }
              />
            </span>
            <span>{toast.message}</span>
            {toast.actionLabel && toast.onAction && (
              <button
                type="button"
                className="ui-toast-action"
                onClick={() => {
                  toast.onAction?.()
                  dismiss(toast.id)
                }}
              >
                {toast.actionLabel}
              </button>
            )}
            <button
              type="button"
              className="ui-toast-close"
              aria-label="알림 닫기"
              onClick={() => dismiss(toast.id)}
            >
              <Icon name="close" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}
