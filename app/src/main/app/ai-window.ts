import { BrowserWindow, shell } from 'electron'
import { APP_DISPLAY_NAME } from '@shared/constants'
import type { AiPopupEvent } from '@shared/ipc'
import type { IpcHandlerMap } from '@core/ipc/dispatch'
import type { Logger } from '@core/services/logger'
import { guardWebviews } from './webview'

/**
 * 浏览器弹窗（独立窗口）。
 *
 * 为什么不用页面内的浮层：浮层受主窗口边界裁剪、随主窗口最小化一起消失，
 * 也不能跨出主窗口摆放。独立 BrowserWindow 没有这些限制，且与主窗口共用
 * `persist:ai` 分区，登录状态与停靠形态一致。
 *
 * 窗口生命周期由主窗口的渲染层通过 `ai:popup` 控制；弹窗内的「停靠 / 关闭」
 * 通过 `ai:popup-action` 回到这里，再由 `ai:popup-event` 通知主窗口。
 */

export interface AiWindowOptions {
  readonly preloadPath: string
  readonly rendererIndexHtml: string
  readonly devServerUrl: string | undefined
  readonly backgroundColor: string
  readonly logger: Logger
  readonly getMainWindow: () => BrowserWindow | null
}

export interface AiWindowController {
  /** 供 IPC 分发器合并的处理器。 */
  readonly handlers: Pick<IpcHandlerMap, 'ai:popup' | 'ai:popup-action'>
  readonly isOpen: () => boolean
  readonly close: () => void
}

const POPUP_WIDTH = 900
const POPUP_HEIGHT = 640

export function createAiWindowController(options: AiWindowOptions): AiWindowController {
  let window: BrowserWindow | null = null
  /** 关窗时要补发给主窗口的事件（停靠还是普通关闭），避免关闭动作丢语义。 */
  let pendingEvent: AiPopupEvent | null = null

  const notifyMain = (event: AiPopupEvent): void => {
    const main = options.getMainWindow()
    if (main === null || main.isDestroyed()) return
    main.webContents.send('ai:popup-event', event)
  }

  const open = (): void => {
    if (window !== null && !window.isDestroyed()) {
      window.show()
      window.focus()
      return
    }

    const popup = new BrowserWindow({
      width: POPUP_WIDTH,
      height: POPUP_HEIGHT,
      minWidth: 560,
      minHeight: 420,
      title: `${APP_DISPLAY_NAME} · 浏览器`,
      backgroundColor: options.backgroundColor,
      autoHideMenuBar: true,
      show: false,
      webPreferences: {
        preload: options.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webviewTag: true,
      },
    })
    popup.removeMenu()
    popup.once('ready-to-show', () => popup.show())

    popup.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
      return { action: 'deny' }
    })
    guardWebviews(popup, options.logger.scope('ai-window'))

    popup.on('closed', () => {
      window = null
      const event = pendingEvent ?? 'closed'
      pendingEvent = null
      notifyMain(event)
    })

    window = popup

    if (options.devServerUrl !== undefined) {
      void popup.loadURL(`${options.devServerUrl}?view=ai`).catch((error: unknown) => {
        options.logger.warn('AI 弹窗加载失败', { error: String(error) })
      })
    } else {
      void popup
        .loadFile(options.rendererIndexHtml, { query: { view: 'ai' } })
        .catch((error: unknown) => {
          options.logger.warn('AI 弹窗加载失败', { error: String(error) })
        })
    }
  }

  const close = (): void => {
    if (window === null || window.isDestroyed()) return
    window.close()
  }

  const dockBack = (): void => {
    const main = options.getMainWindow()
    if (main !== null && !main.isDestroyed()) {
      if (main.isMinimized()) main.restore()
      main.show()
      main.focus()
    }
    if (window === null || window.isDestroyed()) {
      notifyMain('dock')
      return
    }
    pendingEvent = 'dock'
    window.close()
  }

  return {
    handlers: {
      'ai:popup': ({ open: shouldOpen }) => {
        if (shouldOpen) open()
        else close()
        return { open: window !== null && !window.isDestroyed() }
      },
      'ai:popup-action': ({ action }) => {
        if (action === 'dock') {
          dockBack()
        } else if (window !== null && !window.isDestroyed()) {
          pendingEvent = 'closed'
          window.close()
        }
        return { ok: true as const }
      },
    },
    isOpen: () => window !== null && !window.isDestroyed(),
    close,
  }
}
