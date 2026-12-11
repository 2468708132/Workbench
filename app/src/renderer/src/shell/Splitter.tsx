import { useEffect, useRef, useState } from 'react'

/**
 * 三栏布局的分栏拖拽条。
 *
 * 交互：
 * - 按住拖动调整相邻面板宽度（左栏看右侧内容、AI 面板看左侧内容）；
 * - `min` / `max` 由调用方按窗口宽度算好，保证中间内容区不被挤没；
 * - 双击复位默认宽度，聚焦后可用方向键微调（Shift 加速）。
 *
 * 拖拽期间给 body 加 `resizing`：统一改成列宽光标、禁用选择，
 * 并让 AI 面板的 `<webview>` 临时 `pointer-events: none` —— 否则鼠标
 * 移到内嵌网页上时事件会被它吃掉，拖动会中断。
 */
export interface SplitterProps {
  readonly side: 'left' | 'right'
  readonly value: number
  readonly min: number
  readonly max: number
  readonly label: string
  /** 拖动过程中的即时宽度（只改本地状态）。 */
  readonly onResize: (value: number) => void
  /** 松手 / 键盘调整后的最终宽度（写入设置）。 */
  readonly onCommit: (value: number) => void
  /** 双击复位。 */
  readonly onReset: () => void
}

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value))

export function Splitter(props: SplitterProps): React.ReactNode {
  const { side, value, min, max, label, onResize, onCommit, onReset } = props
  const [dragging, setDragging] = useState(false)
  const origin = useRef<{ x: number; value: number } | null>(null)
  const latest = useRef(value)

  useEffect(() => {
    latest.current = value
  }, [value])

  useEffect(() => {
    if (!dragging) return undefined

    const onMove = (event: PointerEvent): void => {
      const base = origin.current
      if (base === null) return
      const delta = side === 'left' ? event.clientX - base.x : base.x - event.clientX
      const next = clamp(Math.round(base.value + delta), min, max)
      latest.current = next
      onResize(next)
    }
    const stop = (): void => {
      document.body.classList.remove('resizing')
      setDragging(false)
      origin.current = null
      onCommit(latest.current)
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      document.body.classList.remove('resizing')
    }
  }, [dragging, max, min, onCommit, onResize, side])

  const apply = (next: number): void => {
    const width = clamp(next, min, max)
    latest.current = width
    onResize(width)
    onCommit(width)
  }

  return (
    <div
      className={`splitter ${dragging ? 'dragging' : ''}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      title={`${label}（双击复位）`}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.preventDefault()
        event.currentTarget.focus()
        origin.current = { x: event.clientX, value: latest.current }
        setDragging(true)
        document.body.classList.add('resizing')
      }}
      onDoubleClick={onReset}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 40 : 8
        if (event.key === 'ArrowLeft') {
          event.preventDefault()
          apply(side === 'left' ? latest.current - step : latest.current + step)
        }
        if (event.key === 'ArrowRight') {
          event.preventDefault()
          apply(side === 'left' ? latest.current + step : latest.current - step)
        }
      }}
    />
  )
}
