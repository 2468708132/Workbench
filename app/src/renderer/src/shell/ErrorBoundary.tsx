import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  readonly children: ReactNode
  /** 出错时展示的区域名，例如「概览」。 */
  readonly scope: string
}

interface State {
  readonly error: Error | null
}

/**
 * 错误边界：单个页面渲染失败时只影响该区域，外壳与其它页面继续可用。
 * 阶段 3 起模块页面也会复用这里的隔离思路。
 */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`[${this.props.scope}] 渲染失败`, error, info.componentStack)
  }

  override render(): ReactNode {
    const { error } = this.state
    if (error === null) return this.props.children

    return (
      <div className="page">
        <div className="errorbox">
          <div className="t">{this.props.scope}渲染失败</div>
          <div className="d">{error.message}</div>
          <button type="button" className="btn" onClick={() => this.setState({ error: null })}>
            重试
          </button>
        </div>
      </div>
    )
  }
}
