import { readFile } from 'node:fs/promises'
import { extname, join, normalize, sep } from 'node:path'
import { protocol } from 'electron'
import { MODULE_ID_PATTERN } from '@shared/wapi'
import type { Logger } from '@core/services/logger'

/**
 * 模块文件协议 `wbmod://<module-id>/<entry>`。
 *
 * 为什么不用 file://：渲染层由 Vite 产物以 file:// 加载，跨源 `import()`
 * 一个 file:// 的模块会被浏览器/Electron 拒绝；自定义标准协议既能让
 * 动态 import 正常工作，又能把访问范围限制在模块目录内（防目录穿越）。
 */

const MIME_TYPES: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
}

export const MODULE_SCHEME = 'wbmod'

/** 在 app ready 之前调用：声明为特权协议，允许 ESM import 与 fetch。 */
export function declareModuleScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: MODULE_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
    },
  ])
}

/** 在 app ready 之后调用：把请求映射到模块目录内的文件。 */
export function registerModuleProtocol(modulesDir: string, logger: Logger): void {
  protocol.handle(MODULE_SCHEME, async (request) => {
    let moduleId = ''
    let relative = ''
    try {
      const url = new URL(request.url)
      moduleId = url.hostname
      relative = decodeURIComponent(url.pathname).replace(/^\/+/, '')
    } catch {
      return new Response('Bad Request', { status: 400 })
    }

    if (!MODULE_ID_PATTERN.test(moduleId)) {
      logger.warn('模块协议拒绝了非法 id', { moduleId })
      return new Response('Bad Request', { status: 400 })
    }

    const moduleRoot = join(modulesDir, moduleId)
    const target = normalize(join(moduleRoot, relative))
    if (target !== moduleRoot && !target.startsWith(moduleRoot + sep)) {
      logger.warn('模块协议拒绝了目录穿越', { moduleId, relative })
      return new Response('Forbidden', { status: 403 })
    }

    try {
      const data = await readFile(target)
      return new Response(new Uint8Array(data), {
        headers: {
          'content-type': MIME_TYPES[extname(target).toLowerCase()] ?? 'application/octet-stream',
          'cache-control': 'no-store',
        },
      })
    } catch {
      return new Response('Not Found', { status: 404 })
    }
  })

  logger.info('模块协议已注册', { scheme: `${MODULE_SCHEME}://` })
}
