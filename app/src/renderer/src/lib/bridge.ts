import type { WorkbenchApi } from '@shared/api'

/**
 * 宿主桥接。
 *
 * 渲染层只认 `WorkbenchApi`，不关心自己跑在 Electron 还是浏览器里：
 * - Electron 宿主：预加载脚本注入 `window.workbench`；
 * - Web 宿主：走本地 HTTP，令牌由服务端注入到页面。
 */

function createHttpApi(): WorkbenchApi {
  const token = window.__WB_TOKEN__ ?? ''

  return {
    async invoke(channel: string, payload?: unknown): Promise<unknown> {
      const response = await fetch('/api/invoke', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-wb-token': token,
        },
        body: JSON.stringify({ channel, payload }),
      })
      if (!response.ok) {
        throw new Error(`本地服务返回 HTTP ${response.status}`)
      }
      return (await response.json()) as unknown
    },
    meta: Object.freeze({
      host: 'web' as const,
      platform: navigator.platform,
      versions: Object.freeze({
        electron: 'n/a（浏览器）',
        chrome: navigator.userAgent,
        node: 'n/a（浏览器）',
      }),
    }),
  }
}

export const workbench: WorkbenchApi =
  typeof window !== 'undefined' && window.workbench !== undefined ? window.workbench : createHttpApi()
