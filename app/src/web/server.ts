import { randomBytes } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { extname, join, normalize, sep } from 'node:path'
import { buildIpcHandlers, createAppContext } from '@core/context'
import { createIpcDispatcher } from '@core/ipc/dispatch'
import type { RuntimeInfo } from '@shared/ipc'

/**
 * Web 宿主：用本地 HTTP 服务承载同一套渲染层与核心服务。
 *
 * 定位：当 Electron 无法在当前环境创建窗口时的等价运行方式。
 * 与 Electron 宿主共用 core 层（设置、存储、IPC 分发器），
 * 只把「进程间调用」换成「HTTP 调用」。
 *
 * 安全边界：
 * - 只监听 127.0.0.1，不接受外部连接；
 * - 所有 API 请求必须带本次运行随机生成的令牌，令牌只注入到返回的 index.html 里；
 * - 静态文件访问限制在 staticDir 内，防目录穿越。
 */

export interface WebHostOptions {
  readonly baseDir: string
  readonly staticDir: string
  readonly appVersion: string
  readonly preferredPort: number
  /** 端口被占用时可以顺延尝试的次数。 */
  readonly portAttempts?: number
}

export interface WebHost {
  readonly url: string
  close(): Promise<void>
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
}

const MAX_BODY_BYTES = 1024 * 1024

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('请求体过大'))
        request.destroy()
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    request.on('error', reject)
  })
}

function sendJson(response: ServerResponse, status: number, value: unknown): void {
  const body = JSON.stringify(value)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  response.end(body)
}

export async function startWebHost(options: WebHostOptions): Promise<WebHost> {
  const context = await createAppContext(options.baseDir)
  const runtime: RuntimeInfo = {
    appVersion: options.appVersion,
    electron: 'n/a（Web 宿主）',
    chrome: 'n/a（浏览器提供）',
    node: process.versions.node,
    platform: process.platform,
    arch: process.arch,
    packaged: false,
  }
  const dispatch = createIpcDispatcher(buildIpcHandlers(context, runtime), context.logger)
  const token = randomBytes(18).toString('hex')

  const rawIndex = await readFile(join(options.staticDir, 'index.html'), 'utf8')
  const injectedIndex = rawIndex.replace(
    '</head>',
    `  <script>window.__WB_TOKEN__ = ${JSON.stringify(token)}</script>\n  </head>`,
  )

  const serveStatic = async (pathname: string, response: ServerResponse): Promise<void> => {
    const relative = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, '')
    const target = join(options.staticDir, relative)
    if (!target.startsWith(options.staticDir + sep) && target !== options.staticDir) {
      response.writeHead(403).end('Forbidden')
      return
    }
    try {
      const info = await stat(target)
      if (!info.isFile()) {
        response.writeHead(404).end('Not Found')
        return
      }
      response.writeHead(200, {
        'content-type': MIME_TYPES[extname(target).toLowerCase()] ?? 'application/octet-stream',
        'content-length': info.size,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      })
      createReadStream(target).pipe(response)
    } catch {
      response.writeHead(404).end('Not Found')
    }
  }

  /** 模块文件：/modules/<module-id>/<entry>，限制在数据目录的 modules 下。 */
  const modulesRoot = join(options.baseDir, 'modules')
  const serveModuleFile = async (pathname: string, response: ServerResponse): Promise<void> => {
    const relative = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, '')
    const target = join(modulesRoot, relative)
    if (!target.startsWith(modulesRoot + sep)) {
      response.writeHead(403).end('Forbidden')
      return
    }
    try {
      const info = await stat(target)
      if (!info.isFile()) {
        response.writeHead(404).end('Not Found')
        return
      }
      response.writeHead(200, {
        'content-type': MIME_TYPES[extname(target).toLowerCase()] ?? 'application/octet-stream',
        'content-length': info.size,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      })
      createReadStream(target).pipe(response)
    } catch {
      response.writeHead(404).end('Not Found')
    }
  }

  const server = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1')

      if (url.pathname === '/api/invoke') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { ok: false, error: { code: 'method_not_allowed', message: '只接受 POST' } })
          return
        }
        if (request.headers['x-wb-token'] !== token) {
          sendJson(response, 403, { ok: false, error: { code: 'forbidden', message: '令牌无效' } })
          return
        }
        try {
          const raw = await readBody(request)
          const parsed = JSON.parse(raw) as { channel?: unknown; payload?: unknown }
          const channel = typeof parsed.channel === 'string' ? parsed.channel : ''
          const result = await dispatch(channel, parsed.payload)
          sendJson(response, 200, result)
        } catch (error) {
          sendJson(response, 400, {
            ok: false,
            error: { code: 'bad_request', message: error instanceof Error ? error.message : String(error) },
          })
        }
        return
      }

      if (url.pathname === '/' || url.pathname === '/index.html') {
        response.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
        })
        response.end(injectedIndex)
        return
      }

      if (url.pathname.startsWith('/modules/')) {
        await serveModuleFile(url.pathname.slice('/modules/'.length), response)
        return
      }

      await serveStatic(url.pathname, response)
    })().catch((error: unknown) => {
      context.logger.error('请求处理失败', { error: String(error) })
      if (!response.headersSent) response.writeHead(500).end('Internal Server Error')
    })
  })

  const attempts = options.portAttempts ?? 20
  const port = await new Promise<number>((resolve, reject) => {
    let attempt = 0
    const tryListen = (candidate: number): void => {
      server
        .once('error', (error: NodeJS.ErrnoException) => {
          if (error.code === 'EADDRINUSE' && attempt < attempts) {
            attempt += 1
            tryListen(candidate + 1)
            return
          }
          reject(error)
        })
        .listen(candidate, '127.0.0.1', () => {
          server.removeAllListeners('error')
          const address = server.address()
          resolve(typeof address === 'object' && address !== null ? address.port : candidate)
        })
    }
    tryListen(options.preferredPort)
  })

  const url = `http://127.0.0.1:${port}`
  context.logger.info('Web 宿主已启动', { url, baseDir: options.baseDir })

  return {
    url,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve())
      }),
  }
}
