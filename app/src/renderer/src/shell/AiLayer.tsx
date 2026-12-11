import { useShell } from '../state/shell'
import { workbench } from '../lib/bridge'
import { BrowserPanel } from './BrowserPanel'
import { Icon } from './Icon'

/**
 * 浏览器常驻层（主窗口内）。
 *
 * 两种承载方式：
 * - 停靠：贴右侧的面板，宽度可拖拽（见 Splitter）；
 * - 弹窗：Electron 宿主交给独立 BrowserWindow（见 main/app/ai-window.ts）——
 *   独立窗口不受主窗口边界裁剪，主窗口最小化也不受影响；Web 宿主没有多窗口
 *   能力，退化为页面内浮层。
 *
 * 停靠与弹窗共用 `persist:ai` 分区，所以登录状态一致。
 */
export function AiLayer(): React.ReactNode {
  const { settings, aiOpen, closeAi, aiForm, setAiForm, dockWidth } = useShell()
  const host = workbench.meta.host

  const enabled = settings?.ai.enabled ?? false
  const visible = aiOpen && enabled
  // Electron 宿主下弹窗由独立窗口承载，本页面不再渲染任何浮层
  const handledByPopup = host === 'electron' && aiForm === 'modal'

  if (!enabled || handledByPopup) return null

  const classes = ['ai-host', aiForm === 'modal' ? 'modal' : '', visible ? '' : 'hidden']
    .filter(Boolean)
    .join(' ')

  return (
    <aside className={classes} style={{ ['--ai-w' as string]: `${dockWidth}px` }}>
      <div className="ai-head">
        <span className="ai-title">
          <Icon name="globe" size={14} />
          浏览器
        </span>
        <div className="ai-actions">
          <button
            type="button"
            className={aiForm === 'dock' ? 'on' : ''}
            title="停靠到右侧"
            aria-label="停靠到右侧"
            onClick={() => setAiForm('dock')}
          >
            <Icon name="dock" size={14} />
          </button>
          <button
            type="button"
            className={aiForm === 'modal' ? 'on' : ''}
            title="弹出为独立窗口"
            aria-label="弹出为独立窗口"
            onClick={() => setAiForm('modal')}
          >
            <Icon name="modal" size={14} />
          </button>
          <button type="button" title="关闭（Esc）" aria-label="关闭浏览器面板" onClick={closeAi}>
            <Icon name="close" size={14} />
          </button>
        </div>
      </div>

      <BrowserPanel />
    </aside>
  )
}
