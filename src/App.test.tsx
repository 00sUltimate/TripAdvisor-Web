import { afterEach, expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import App from './App'

function renderAt(path: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

afterEach(() => vi.unstubAllGlobals())

test('홈에서 제목과 지역 개수를 보여 준다', async () => {
  const areas = [{ areaCode: 11, name: '서울', sigungus: [] }, { areaCode: 26, name: '부산', sigungus: [] }]
  const fetchMock = vi.fn().mockImplementation(() => new Response(JSON.stringify({ items: areas })))
  vi.stubGlobal('fetch', fetchMock)
  renderAt('/')
  expect(screen.getByRole('heading', { name: 'Endless Trip' })).toBeInTheDocument()
  expect(await screen.findByText('지역 2개')).toBeInTheDocument()
  expect(fetchMock).toHaveBeenCalledWith('/api/v1/areas')
})

test('지역 조회가 실패하면 오류 문구를 보여 준다', async () => {
  vi.stubGlobal('fetch', vi.fn().mockImplementation(() => new Response('', { status: 500 })))
  renderAt('/')
  expect(await screen.findByText('지역을 불러오지 못했습니다.')).toBeInTheDocument()
})

test('없는 경로는 404 안내를 보여 준다', () => {
  renderAt('/nope')
  expect(screen.getByText('페이지를 찾을 수 없습니다.')).toBeInTheDocument()
})
