import { Component, type ErrorInfo, type ReactNode } from 'react'
import { ErrorBanner } from '../ui/feedback'

export const RENDER_FAILED = '화면을 표시하지 못했어요.'

interface Props {
  resetKey: string
  children: ReactNode
}
interface State {
  failed: boolean
  key: string
}

// 렌더 오류 하나로 앱 전체가 빈 화면이 되지 않게 막는다. resetKey (경로) 가 바뀌면 다시 그려 본다.
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false, key: this.props.resetKey }

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true }
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.resetKey === state.key ? null : { failed: false, key: props.resetKey }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('render failed', error, info.componentStack)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="app-render-error">
        <ErrorBanner title={RENDER_FAILED} description="새로고침하거나 다른 화면으로 이동해 주세요." />
        <button type="button" className="ui-button ui-button--primary" onClick={() => window.location.reload()}>
          새로고침
        </button>
      </div>
    )
  }
}
