import { expect, test } from 'vitest'
import { render, screen } from '@testing-library/react'
import { QueryClient } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import App from '../App'
import AppProviders from '../app/AppProviders'

test('없는 경로는 404 화면과 여행 탐색으로 돌아가는 링크를 보인다', () => {
  render(
    <AppProviders client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/no/such/page']}>
        <App />
      </MemoryRouter>
    </AppProviders>,
  )
  expect(screen.getByRole('heading', { name: '페이지를 찾을 수 없습니다.', level: 1 })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: '여행 탐색으로 돌아가기' })).toHaveAttribute('href', '/')
})
