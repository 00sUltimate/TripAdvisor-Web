import { useQuery } from '@tanstack/react-query'
import { fetchAreas } from '../lib/api/endpoints'
import { ErrorBanner, Skeleton } from '../ui/feedback'

// S02 관광지 탐색 화면 자리 — 지금은 API 연결 확인용이다. 레이아웃 디자인은 #5.
export default function HomePage() {
  const { data, isPending, isError, refetch } = useQuery({ queryKey: ['areas'], queryFn: fetchAreas })
  return (
    <section className="p-6">
      <h1 className="text-3xl font-bold text-brand-700">Endless Trip</h1>
      <div className="mt-2 text-ink">
        {isPending ? (
          <div role="status">
            <span className="sr-only">불러오는 중</span>
            <Skeleton width="8rem" height="1.25rem" />
          </div>
        ) : isError ? (
          <ErrorBanner title="지역을 불러오지 못했습니다." onRetry={() => void refetch()} />
        ) : (
          <p>{`지역 ${data.length}개`}</p>
        )}
      </div>
    </section>
  )
}
