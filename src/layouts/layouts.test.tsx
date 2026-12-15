import { expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { TravelLayout } from './TravelLayout'
import { OpsLayout } from './OpsLayout'

const member = { memberId: 1, email: 'admin@example.test', nickname: '관리자', role: 'ADMIN' as const }

test('TravelLayout은 관리자에게만 Agent 콘솔 링크를 보인다', () => {
  const { rerender } = render(<MemoryRouter><TravelLayout member={member} onLogout={() => {}}>내용</TravelLayout></MemoryRouter>)
  expect(screen.getByRole('link', { name: 'Agent 콘솔' })).toHaveAttribute('href', '/ops')
  rerender(<MemoryRouter><TravelLayout member={null} onLogout={() => {}}>내용</TravelLayout></MemoryRouter>)
  expect(screen.queryByRole('link', { name: 'Agent 콘솔' })).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: '로그인' })).toHaveAttribute('href', '/login')
})

test('TravelLayout은 로그아웃 콜백을 호출한다', async () => {
  const onLogout = vi.fn()
  render(<MemoryRouter><TravelLayout member={member} onLogout={onLogout}>내용</TravelLayout></MemoryRouter>)
  await userEvent.click(screen.getByRole('button', { name: '로그아웃' }))
  expect(onLogout).toHaveBeenCalledOnce()
})

test('OpsLayout은 실행 모드 변경을 props로 전달한다', async () => {
  const onModeChange = vi.fn()
  render(<MemoryRouter><OpsLayout member={member} mode="DRY_RUN" onModeChange={onModeChange}>내용</OpsLayout></MemoryRouter>)
  await userEvent.selectOptions(screen.getByRole('combobox', { name: '실행 모드' }), 'AUTO')
  expect(onModeChange).toHaveBeenCalledWith('AUTO')
  expect(screen.getByRole('link', { name: '정책 설정' })).toHaveAttribute('href', '/ops/policies')
})

test('TravelLayout 의 로그인 링크는 현재 위치를 redirect 로 달고, / 와 /login 에서는 붙이지 않는다', () => {
  const at = (path: string) => {
    const { unmount } = render(<MemoryRouter initialEntries={[path]}><TravelLayout member={null} onLogout={() => {}}>내용</TravelLayout></MemoryRouter>)
    const href = screen.getByRole('link', { name: '로그인' }).getAttribute('href')
    unmount()
    return href
  }
  expect(at('/plans?x=1')).toBe('/login?redirect=%2Fplans%3Fx%3D1')
  expect(at('/')).toBe('/login')
  expect(at('/login?tab=signup')).toBe('/login')
})
