import { createContext } from 'react'

export type ToastInput = {
  tone: 'success' | 'info' | 'error'
  message: string
  actionLabel?: string
  onAction?: () => void
}
export type ToastItem = ToastInput & { id: number }
export const ToastContext = createContext<((toast: ToastInput) => void) | null>(null)
