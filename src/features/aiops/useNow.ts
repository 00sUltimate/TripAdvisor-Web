import { useEffect, useState } from 'react'

// 카운트다운 · 진행률용 현재 시각. active 가 false 면 타이머를 걸지 않는다.
export function useNow(active: boolean, intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(id)
  }, [active, intervalMs])
  return now
}
