import type { BrowserWindow } from 'electron'
import type { Logger } from '@core/services/logger'

/**
 * webview 安全闸门（主窗口与 AI 弹窗共用）。
 *
 * 内嵌第三方对话站点用 `<webview>`：它是独立 WebContents，不受目标站点
 * X-Frame-Options 限制，但必须强制关闭 Node 能力、只允许 http(s)，
 * 否则等于给第三方页面开了后门。
 */
export function guardWebviews(window: BrowserWindow, logger: Logger): void {
  window.webContents.on('will-attach-webview', (event, webPreferences, params) => {
    delete webPreferences.preload
    webPreferences.nodeIntegration = false
    webPreferences.contextIsolation = true
    webPreferences.sandbox = true
    if (!/^https?:\/\//i.test(params.src ?? '')) {
      event.preventDefault()
      logger.warn('已拦截非 http(s) 的 webview', { src: params.src ?? '' })
    }
  })

  // 记录内嵌网页的加载结果，便于排查「面板空白」这类问题
  window.webContents.on('did-attach-webview', (_event, contents) => {
    logger.info('webview 已附加', { src: contents.getURL() })
    contents.on('did-finish-load', () => {
      logger.info('webview 加载完成', { url: contents.getURL() })
    })
    contents.on('did-fail-load', (_failed, code, description, validatedUrl) => {
      logger.warn('webview 加载失败', { code, description, url: validatedUrl })
    })
  })
}
