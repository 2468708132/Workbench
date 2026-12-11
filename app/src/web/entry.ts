import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { DATA_DIR_ENV } from '@shared/constants'
import { startWebHost } from './server'

/**
 * Web 宿主入口（普通 Node 进程，不依赖 Electron）。
 *
 * 用法：node out/web/entry.cjs [--port 49321] [--no-open]
 */

function parseFlag(name: string): string | undefined {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : undefined
}

function resolveDataDir(): string {
  const override = (process.env[DATA_DIR_ENV] ?? '').trim()
  if (override !== '') return override
  const appData = process.env['APPDATA']
  if (typeof appData === 'string' && appData.trim() !== '') return join(appData, 'StudyWorkbench')
  return join(homedir(), '.study-workbench')
}

function readAppVersion(root: string): string {
  try {
    const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version?: string }
    return manifest.version ?? '0.0.0'
  } catch {
    return '0.0.0'
  }
}

function openBrowser(url: string): void {
  const command = process.platform === 'win32' ? 'cmd' : process.platform === 'darwin' ? 'open' : 'xdg-open'
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url]
  try {
    const child = spawn(command, args, { stdio: 'ignore', detached: true })
    child.unref()
  } catch {
    console.log(`无法自动打开浏览器，请手动访问：${url}`)
  }
}

async function main(): Promise<void> {
  const root = process.cwd()
  const staticDir = join(root, 'out', 'renderer')

  if (!existsSync(join(staticDir, 'index.html'))) {
    console.error('\n找不到渲染层产物。请先执行：npm run build\n')
    process.exit(1)
  }

  const preferredPort = Number.parseInt(parseFlag('--port') ?? '49321', 10)

  const host = await startWebHost({
    baseDir: resolveDataDir(),
    staticDir,
    appVersion: readAppVersion(root),
    preferredPort: Number.isFinite(preferredPort) ? preferredPort : 49321,
  })

  console.log('\n=== 学习工作台（Web 宿主）===')
  console.log(`  地址: ${host.url}`)
  console.log(`  数据: ${resolveDataDir()}`)
  console.log('  关闭：在此窗口按 Ctrl+C\n')

  if (!process.argv.includes('--no-open')) openBrowser(host.url)

  const shutdown = (): void => {
    void host.close().then(() => process.exit(0))
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

main().catch((error: unknown) => {
  console.error('启动失败：', error instanceof Error ? error.stack ?? error.message : String(error))
  process.exit(1)
})
