import { expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useRoutes } from 'react-router-dom'
import { appRoutes } from '../app/routes'
import DesignPreviewPage from '../pages/DesignPreviewPage'

// App 은 미리보기를 lazy 로 불러오므로 동기 렌더를 위해 같은 라우트에 직접 넘긴다.
function App() {
  return useRoutes(appRoutes(<DesignPreviewPage />))
}

test('/_design은 API 호출 없이 공통 컴포넌트와 두 셸을 보여 준다', () => {
  const fetchSpy = vi.spyOn(globalThis, 'fetch')
  try {
    render(<MemoryRouter initialEntries={['/_design']}><App /></MemoryRouter>)
    expect(screen.getByRole('heading', { name: '두 경험, 하나의 언어' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Agent 운영 현황' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '다음 여행지를 발견해 보세요' })).toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()
  } finally {
    fetchSpy.mockRestore()
  }
})

test('/_design 의 보기 전환 링크가 해당 보기로 바꾼다', async () => {
  render(<MemoryRouter initialEntries={['/_design']}><App /></MemoryRouter>)
  await userEvent.click(screen.getByRole('link', { name: /콘솔만 보기/ }))
  expect(screen.queryByRole('heading', { name: '두 경험, 하나의 언어' })).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Agent 운영 현황' })).toBeInTheDocument()
})
