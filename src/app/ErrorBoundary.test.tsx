import { afterEach, expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { ErrorBoundary } from './ErrorBoundary'

function Boom({ when }: { when: boolean }) {
  if (when) throw new Error('boom')
  return <p>정상 화면</p>
}

function Harness() {
  const [path, setPath] = useState('/a')
  return (
    <>
      <button type="button" onClick={() => setPath('/b')}>이동</button>
      <ErrorBoundary resetKey={path}>
        <Boom when={path === '/a'} />
      </ErrorBoundary>
    </>
  )
}

afterEach(() => vi.restoreAllMocks())

test('렌더 오류는 빈 화면 대신 안내와 [새로고침] 을 보이고, 경로가 바뀌면 다시 그린다', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  render(<Harness />)
  expect(screen.getByText('화면을 표시하지 못했어요.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '새로고침' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: '이동' }))
  expect(screen.getByText('정상 화면')).toBeInTheDocument()
  expect(screen.queryByText('화면을 표시하지 못했어요.')).not.toBeInTheDocument()
})
