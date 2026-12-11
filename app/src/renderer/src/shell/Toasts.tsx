import { useShell } from '../state/shell'

/** 轻量提示：底部居中，自动消失。 */
export function Toasts(): React.ReactNode {
  const { toasts } = useShell()

  if (toasts.length === 0) return null

  return (
    <div className="toast-host" role="status" aria-live="polite">
      {toasts.map((item) => (
        <div key={item.id} className="toast">
          <span className="dot ok" />
          {item.message}
        </div>
      ))}
    </div>
  )
}
