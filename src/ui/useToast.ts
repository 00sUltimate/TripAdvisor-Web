import { useContext } from 'react'
import { ToastContext } from './toastContext'

export function useToast() {
  const notify = useContext(ToastContext)
  if (!notify) throw new Error('useToast는 ToastProvider 안에서 사용해야 합니다.')
  return notify
}
