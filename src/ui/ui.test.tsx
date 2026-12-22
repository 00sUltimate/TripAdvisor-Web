import { useState } from 'react'
import { expect, test, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Button, Select, Spinner, TextField } from './controls'
import { EmptyState, ErrorBanner, Pagination, Skeleton } from './feedback'
import { Modal } from './Modal'
import { StatusBadge } from './status'
import { ToastProvider } from './ToastProvider'
import { useToast } from './useToast'
import { Icon } from './Icon'

test('Button은 로딩 중 비활성화되고 상태를 알린다', () => {
  render(<Button loading>저장</Button>)
  expect(screen.getByRole('button', { name: /저장/ })).toBeDisabled()
  expect(screen.getByRole('button', { name: /저장/ })).toHaveAttribute('aria-busy', 'true')
})

test('TextField의 오류 문구가 입력에 연결된다', () => {
  render(<TextField label="이메일" error="형식 오류" />)
  const input = screen.getByRole('textbox', { name: '이메일' })
  expect(input).toHaveAttribute('aria-invalid', 'true')
  expect(input).toHaveAccessibleDescription('형식 오류')
})

test('Select는 라벨과 선택값을 연결한다', async () => {
  render(
    <Select label="지역">
      <option>서울</option>
      <option>부산</option>
    </Select>,
  )
  await userEvent.selectOptions(screen.getByRole('combobox', { name: '지역' }), '부산')
  expect(screen.getByRole('combobox', { name: '지역' })).toHaveValue('부산')
})

function ToastTrigger({ action }: { action: () => void }) {
  const toast = useToast()
  return (
    <button
      onClick={() =>
        toast({
          tone: 'error',
          message: '불러오기 실패',
          actionLabel: '다시 시도',
          onAction: action,
        })
      }
    >
      알림 표시
    </button>
  )
}

test('Toast의 다시 시도 버튼이 동작하고 알림이 닫힌다', async () => {
  const action = vi.fn()
  render(
    <ToastProvider>
      <ToastTrigger action={action} />
    </ToastProvider>,
  )
  await userEvent.click(screen.getByRole('button', { name: '알림 표시' }))
  expect(screen.getByRole('alert')).toHaveTextContent('불러오기 실패')
  await userEvent.click(screen.getByRole('button', { name: '다시 시도' }))
  expect(action).toHaveBeenCalledOnce()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

function TimedToastTrigger({
  tone,
  withAction = false,
}: {
  tone: 'success' | 'info' | 'error'
  withAction?: boolean
}) {
  const toast = useToast()
  return (
    <button
      onClick={() =>
        toast({
          tone,
          message: '상태 알림',
          ...(withAction ? { actionLabel: '확인', onAction: () => {} } : {}),
        })
      }
    >
      알림 표시
    </button>
  )
}

test.each(['success', 'info'] as const)('%s 토스트는 4초 뒤 자동으로 닫힌다', (tone) => {
  vi.useFakeTimers()
  try {
    render(
      <ToastProvider>
        <TimedToastTrigger tone={tone} />
      </ToastProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: '알림 표시' }))
    act(() => vi.advanceTimersByTime(3999))
    expect(screen.getByRole('status')).toHaveTextContent('상태 알림')
    act(() => vi.advanceTimersByTime(1))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  } finally {
    vi.useRealTimers()
  }
})

test.each([
  { tone: 'error' as const, withAction: false },
  { tone: 'success' as const, withAction: true },
])(
  'error 또는 액션 토스트는 자동으로 닫히지 않는다: $tone / action=$withAction',
  ({ tone, withAction }) => {
    vi.useFakeTimers()
    try {
      const { unmount } = render(
        <ToastProvider>
          <TimedToastTrigger tone={tone} withAction={withAction} />
        </ToastProvider>,
      )
      fireEvent.click(screen.getByRole('button', { name: '알림 표시' }))
      act(() => vi.advanceTimersByTime(4000))
      expect(screen.getByText('상태 알림')).toBeInTheDocument()
      unmount()
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  },
)

test('ToastProvider는 언마운트될 때 자동 닫기 타이머를 정리한다', () => {
  vi.useFakeTimers()
  try {
    const { unmount } = render(
      <ToastProvider>
        <TimedToastTrigger tone="success" />
      </ToastProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: '알림 표시' }))
    expect(vi.getTimerCount()).toBe(1)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})

test('Modal은 포커스를 가두고 Esc로 닫는다', async () => {
  const onClose = vi.fn()
  render(
    <Modal open title="확인" onClose={onClose}>
      <button>첫 버튼</button>
      <button>마지막 버튼</button>
    </Modal>,
  )
  const dialog = screen.getByRole('dialog', { name: '확인' })
  expect(dialog).toHaveFocus()
  await userEvent.tab()
  expect(screen.getByRole('button', { name: '닫기' })).toHaveFocus()
  await userEvent.tab({ shift: true })
  expect(screen.getByRole('button', { name: '마지막 버튼' })).toHaveFocus()
  await userEvent.keyboard('{Escape}')
  expect(onClose).toHaveBeenCalledOnce()
})

test('Skeleton은 live region 없이 장식으로 숨겨진다', () => {
  const { container } = render(<Skeleton />)
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true')
})

test('EmptyState는 live region 을 만들지 않는다', () => {
  render(<EmptyState title="결과 없음" />)
  expect(screen.getByRole('heading', { name: '결과 없음' })).toBeInTheDocument()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

test('ErrorBanner는 재시도를 제공한다', async () => {
  const onRetry = vi.fn()
  render(<ErrorBanner title="실패" onRetry={onRetry} />)
  await userEvent.click(screen.getByRole('button', { name: '다시 시도' }))
  expect(onRetry).toHaveBeenCalledOnce()
  expect(screen.getByRole('alert')).toHaveTextContent('실패')
})

test('StatusBadge는 색 이외에 상태 문구를 제공한다', () => {
  render(<StatusBadge status="MANUAL_ACTION_REQUIRED" />)
  expect(screen.getByText('수동 조치 필요')).toBeInTheDocument()
})

test('Spinner는 처리 중 상태를 알린다', () => {
  render(<Spinner label="저장 중" />)
  expect(screen.getByRole('status', { name: '저장 중' })).toBeInTheDocument()
})

test('Icon은 장식으로 접근성 트리에서 제외된다', () => {
  const { container } = render(<Icon name="spark" />)
  expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
})

test('Pagination은 다음 페이지로 이동한다', async () => {
  const onPageChange = vi.fn()
  render(<Pagination page={2} totalPages={3} onPageChange={onPageChange} />)
  await userEvent.click(screen.getByRole('button', { name: '다음 페이지' }))
  expect(onPageChange).toHaveBeenCalledWith(3)
})

test.each([
  [1, 3, [1, 2, 3]],
  [1, 20, [1, 2, 3, 4, 5]],
  [2, 20, [1, 2, 3, 4, 5]],
  [7, 20, [5, 6, 7, 8, 9]],
  [19, 20, [16, 17, 18, 19, 20]],
  [20, 20, [16, 17, 18, 19, 20]],
])('Pagination 번호는 현재 %i / 전체 %i 에서 %j 이고 현재만 aria-current 다', async (page, total, shown) => {
  const onPageChange = vi.fn()
  render(<Pagination page={page} totalPages={total} onPageChange={onPageChange} />)
  const nav = screen.getByRole('navigation', { name: '페이지 탐색' })
  const numbers = within(nav).getAllByRole('button', { name: /^\d+ 페이지$/ })
  expect(numbers.map((b) => b.textContent)).toEqual(shown.map(String))
  expect(numbers.filter((b) => b.getAttribute('aria-current') === 'page').map((b) => b.textContent)).toEqual([String(page)])
  await userEvent.click(numbers[0])
  expect(onPageChange).toHaveBeenCalledWith(shown[0])
})

test('Pagination은 범위 밖 page 가 와도 1~total 을 그리고 현재 표시 없이 깨지지 않는다', () => {
  render(<Pagination page={99} totalPages={3} onPageChange={vi.fn()} />)
  const numbers = within(screen.getByRole('navigation', { name: '페이지 탐색' })).getAllByRole('button', { name: /^\d+ 페이지$/ })
  expect(numbers.map((b) => b.textContent)).toEqual(['1', '2', '3'])
})

function ModalHarness() {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  return (
    <>
      <button onClick={() => setOpen(true)}>열기</button>
      {/* 인라인 onClose: 렌더마다 새 함수가 만들어진다 */}
      <Modal open={open} title="일정" onClose={() => setOpen(false)}>
        <TextField label="이름" value={name} onChange={(event) => setName(event.target.value)} />
      </Modal>
    </>
  )
}

test('Modal 안 controlled 입력은 부모가 리렌더돼도 포커스를 유지한다', async () => {
  render(<ModalHarness />)
  await userEvent.click(screen.getByRole('button', { name: '열기' }))
  await userEvent.click(screen.getByRole('textbox', { name: '이름' }))
  await userEvent.keyboard('abc')
  expect(screen.getByRole('textbox', { name: '이름' })).toHaveValue('abc')
})

test('Modal을 닫으면 포커스가 트리거로 돌아간다', async () => {
  render(<ModalHarness />)
  const trigger = screen.getByRole('button', { name: '열기' })
  await userEvent.click(trigger)
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(trigger).toHaveFocus()
})

test('같은 tone · message 토스트는 쌓이지 않고 타이머만 다시 시작한다', () => {
  vi.useFakeTimers()
  try {
    render(
      <ToastProvider>
        <TimedToastTrigger tone="success" />
      </ToastProvider>,
    )
    const trigger = screen.getByRole('button', { name: '알림 표시' })
    fireEvent.click(trigger)
    act(() => vi.advanceTimersByTime(3000))
    fireEvent.click(trigger)
    expect(screen.getAllByText('상태 알림')).toHaveLength(1)
    act(() => vi.advanceTimersByTime(3000))
    expect(screen.getByText('상태 알림')).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(1000))
    expect(screen.queryByText('상태 알림')).not.toBeInTheDocument()
  } finally {
    vi.useRealTimers()
  }
})

test('TextField 는 호출부 aria-describedby 를 합치고 error 와 hint 를 함께 연결한다', () => {
  render(
    <>
      <p id="extra">추가 안내</p>
      <TextField label="이메일" error="형식 오류" hint="예: a@b.c" aria-describedby="extra" />
    </>,
  )
  const input = screen.getByRole('textbox', { name: '이메일' })
  expect(input).toHaveAccessibleDescription('추가 안내 형식 오류 예: a@b.c')
  expect(input).toHaveAttribute('aria-invalid', 'true')
})

test('Select 도 error 와 hint 를 함께 연결한다', () => {
  render(
    <Select label="지역" error="필수" hint="하나 선택" aria-describedby="x">
      <option>서울</option>
    </Select>,
  )
  const select = screen.getByRole('combobox', { name: '지역' })
  expect(select.getAttribute('aria-describedby')).toMatch(/^x /)
  expect(select).toHaveAccessibleDescription('필수 하나 선택')
})
