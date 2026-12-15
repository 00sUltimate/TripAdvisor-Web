// WAS 는 TIMESTAMPTZ 를 UTC 오프셋으로 내보낸다 — 앞 10자를 자르면 KST 오전 9시 전 시각이 전날로 보인다. 브라우저 시간대의 날짜로 바꾼다.
export function localDate(value: string | Date): string {
  const d = typeof value === 'string' ? new Date(value) : value
  if (Number.isNaN(d.getTime())) return typeof value === 'string' ? value.slice(0, 10) : ''
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
