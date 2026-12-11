import { useEffect, useState } from 'react'
import type { Settings } from '@shared/settings'
import { invoke } from '../lib/ipc'
import { applyTheme, watchSystemTheme } from '../lib/theme'
import { BrowserPanel } from './BrowserPanel'
import { Icon } from './Icon'

/**
 * 浏览器独立窗口的渲染层。
 *
 * 由主进程用 `?view=ai` 加载：只有浏览器面板本身，没有工作台外壳。
 * 「停靠」会让主窗口恢复并切回停靠形态，「关闭」直接关窗。
 */
export function AiPopup(): React.ReactNode {
  const [settings, setSettings] = useState<Settings | null>(null)

  // 窗口标题用页面标题覆盖（主窗口与弹窗共用同一份 index.html）
  useEffect(() => {
    document.title = '学习工作台 · 浏览器'
  }, [])

  useEffect(() => {
    let cancelled = false
    void invoke('settings:get', undefined)
      .then((value) => {
        if (cancelled) return
        setSettings(value)
        applyTheme(value.theme)
      })
      .catch((error: unknown) => {
        if (!cancelled) console.error('读取设置失败', error)
      })
    return () => {
      cancelled = true
    }
  }, [])

  // 跟随系统配色（与主窗口一致）
  useEffect(() => {
    if (settings === null || settings.theme !== 'system') return undefined
    return watchSystemTheme(() => {
      applyTheme('system')
    })
  }, [settings])

  const dock = (): void => {
    void invoke('ai:popup-action', { action: 'dock' }).catch((error: unknown) => {
      console.error('切回停靠失败', error)
    })
  }
  const close = (): void => {
    void invoke('ai:popup-action', { action: 'close' }).catch((error: unknown) => {
      console.error('关闭浏览器窗口失败', error)
    })
  }

  // Esc 关闭窗口
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      void invoke('ai:popup-action', { action: 'close' }).catch(() => undefined)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <div className="ai-popup">
      <div className="ai-head">
        <span className="ai-title">
          <Icon name="globe" size={14} />
          浏览器
        </span>
        <span className="ai-meta">
          <span className="chip">独立窗口</span>
        </span>
        <div className="ai-actions">
          <button type="button" title="停靠回主窗口" aria-label="停靠回主窗口" onClick={dock}>
            <Icon name="dock" size={14} />
          </button>
          <button type="button" title="关闭（Esc）" aria-label="关闭浏览器窗口" onClick={close}>
            <Icon name="close" size={14} />
          </button>
        </div>
      </div>

      <BrowserPanel />
    </div>
  )
}
