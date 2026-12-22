import { expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, useRoutes } from 'react-router-dom'
import { appRoutes } from '../app/routes'
import DesignPreviewPage from '../pages/DesignPreviewPage'

// App 은 미리보기를 lazy 로 불러오므로 동기 렌더를 위해 같은 라우트에 직접 넘긴다.
function App() {
  return useRoutes(appRoutes(<DesignPreviewPage />))
}

test('/_design은 API 호출 없이 디자인 시스템 화면을 보여 준다', () => {
  const fetchSpy = vi.spyOn(globalThis, 'fetch')
  try {
    render(<MemoryRouter initialEntries={['/_design']}><App /></MemoryRouter>)
    expect(screen.getByRole('heading', { level: 1, name: 'Endless Trip / Design system' })).toBeInTheDocument()
    for (const name of ['Color', 'Typography · Pretendard Variable', 'Controls', 'Spacing & radius'])
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '기본 버튼' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: '필드 레이블' })).toHaveValue('입력 값')
    expect(fetchSpy).not.toHaveBeenCalled()
  } finally {
    fetchSpy.mockRestore()
  }
})

test('/_design?view=ops 를 붙여도 같은 디자인 시스템 화면이 나온다 (보기 전환은 없다)', () => {
  render(<MemoryRouter initialEntries={['/_design?view=ops']}><App /></MemoryRouter>)
  expect(screen.getByRole('heading', { level: 1, name: 'Endless Trip / Design system' })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: /콘솔만 보기/ })).not.toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Agent 운영 현황' })).not.toBeInTheDocument()
})
