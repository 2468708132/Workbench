import { BrowserWindow, screen, shell } from 'electron'
import type { Logger } from '@core/services/logger'
import type { WindowBounds, WindowStateStore } from '@core/services/window-state'
import { guardWebviews } from './webview'

/**
 * 主窗口创建。
 *
 * 负责：读取上次窗口状态 → 修正到可见区域 → 创建窗口 →
 * 防抖保存尺寸位置 → 拦截外部导航。
 */

const MIN_WIDTH = 900
const MIN_HEIGHT = 620
const SAVE_DEBOUNCE_MS = 400

export interface MainWindowOptions {
  readonly preloadPath: string
  readonly rendererIndexHtml: string
  /** 开发模式下的 Vite 地址；为空则加载本地构建产物。 */
  readonly devServerUrl: string | undefined
  readonly backgroundColor: string
  readonly title: string
  readonly windowState: WindowStateStore
  readonly logger: Logger
}

/**
 * 把保存的位置修正到当前显示器可见范围内。
 * 显示器数量或分辨率变化后，旧坐标可能已经在屏幕外。
 */
function clampToDisplays(saved: WindowBounds): WindowBounds {
  const width = Math.max(MIN_WIDTH, Math.min(saved.width, 8192))
  const height = Math.max(MIN_HEIGHT, Math.min(saved.height, 8192))

  if (saved.x === undefined || saved.y === undefined) {
    return { width, height, maximized: saved.maximized }
  }

  const candidate = { x: saved.x, y: saved.y, width, height }
  const { workArea } = screen.getDisplayMatching(candidate)

  const visible =
    candidate.x + width > workArea.x &&
    candidate.y + height > workArea.y &&
    candidate.x < workArea.x + workArea.width &&
    candidate.y < workArea.y + workArea.height

  if (!visible) {
    return {
      width: Math.min(width, workArea.width),
      height: Math.min(height, workArea.height),
      maximized: saved.maximized,
    }
  }

  return { width, height, x: candidate.x, y: candidate.y, maximized: saved.maximized }
}

export async function createMainWindow(options: MainWindowOptions): Promise<BrowserWindow> {
  const bounds = clampToDisplays(await options.windowState.load())

  const window = new BrowserWindow({
    width: bounds.width,
    height: bounds.height,
    ...(bounds.x !== undefined ? { x: bounds.x } : {}),
    ...(bounds.y !== undefined ? { y: bounds.y } : {}),
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    show: false,
    title: options.title,
    backgroundColor: options.backgroundColor,
    autoHideMenuBar: false,
    webPreferences: {
      preload: options.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      // 预加载以 CommonJS 输出，因此可以开启 sandbox：渲染进程运行在
      // 更受限的沙箱里，预加载脚本里也只有 electron 这一个可用模块。
      sandbox: true,
      spellcheck: false,
      // AI 面板用 <webview> 承载第三方对话站点：它是独立 WebContents，
      // 不受目标站点 X-Frame-Options 限制。挂载前的校验见下方 will-attach-webview。
      webviewTag: true,
    },
  })

  if (bounds.maximized) window.maximize()

  window.once('ready-to-show', () => {
    window.show()
    options.logger.info('主窗口已显示')
  })

  const persistBounds = (): void => {
    if (window.isDestroyed()) return
    const current = window.isMaximized() ? window.getNormalBounds() : window.getBounds()
    void options.windowState.save({
      width: current.width,
      height: current.height,
      x: current.x,
      y: current.y,
      maximized: window.isMaximized(),
    })
  }

  let saveTimer: NodeJS.Timeout | null = null
  const schedulePersist = (): void => {
    if (saveTimer !== null) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      saveTimer = null
      persistBounds()
    }, SAVE_DEBOUNCE_MS)
  }

  window.on('resize', schedulePersist)
  window.on('move', schedulePersist)
  window.on('close', () => {
    if (saveTimer !== null) {
      clearTimeout(saveTimer)
      saveTimer = null
    }
    persistBounds()
  })

  // 外部链接一律交给系统浏览器，绝不在应用窗口内打开
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  // 内嵌 webview 的安全闸门与加载日志（与 AI 弹窗共用同一套规则）
  guardWebviews(window, options.logger.scope('window'))

  window.webContents.on('will-navigate', (event, url) => {
    const isDevServer = options.devServerUrl !== undefined && url.startsWith(options.devServerUrl)
    const isLocalFile = url.startsWith('file://')
    if (isDevServer || isLocalFile) return
    event.preventDefault()
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
  })

  window.webContents.on('render-process-gone', (_event, details) => {
    options.logger.error('渲染进程异常退出', { reason: details.reason, exitCode: details.exitCode })
  })

  if (options.devServerUrl !== undefined) {
    await window.loadURL(options.devServerUrl)
  } else {
    await window.loadFile(options.rendererIndexHtml)
  }

  return window
}
