import { useQuery } from '@tanstack/react-query'
import { fetchAreas } from '../api'

// S02 관광지 탐색 화면 자리 — 지금은 API 연결 확인용이다.
export default function HomePage() {
  const { data, isPending, isError } = useQuery({ queryKey: ['areas'], queryFn: fetchAreas })
  return (
    <main className="p-6">
      <h1 className="text-3xl font-bold text-sky-600">Endless Trip</h1>
      <p className="mt-2">
        {isPending ? '지역 불러오는 중…' : isError ? '지역을 불러오지 못했습니다.' : `지역 ${data.length}개`}
      </p>
    </main>
  )
}
