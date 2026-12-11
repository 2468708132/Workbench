import { appendFileSync, mkdirSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { app, BrowserWindow, dialog, session } from 'electron'
import { APP_DISPLAY_NAME, APP_ID, APP_INTERNAL_NAME } from '@shared/constants'
import type { RuntimeInfo } from '@shared/ipc'
import { buildIpcHandlers, createAppContext, type AppContext } from '@core/context'
import { createMainWindow } from './app/window'
import { createAiWindowController } from './app/ai-window'
import { createDataDirHostHandlers } from './app/data-dir-host'
import { createLibraryHostHandlers } from './app/library-host'
import { createNoteWindowController } from './app/note-window'
import { declareModuleScheme, registerModuleProtocol } from './app/module-protocol'
import { resolveDataDirectory } from './app/data-dir'
import { registerIpcHandlers } from './ipc/register'
import { installApplicationMenu } from './menu'
import { createWindowStateStore } from '@core/services/window-state'
import { runSmokeTest } from '@core/smoke'

// 必须在 app ready 之前声明，否则模块的动态 import 会被当成非标准协议拦截
declareModuleScheme()

/**
 * 主进程入口。
 *
 * 职责边界：
 * - 这里只做「生命周期编排」，业务能力都在 services / ipc 里；
 * - 冒烟测试复用同一套装配逻辑，避免测试与运行走两条不同的路。
 */

/**
 * 引导日志：写到系统临时目录。
 *
 * 应用日志依赖数据目录与 logger 初始化，一旦启动早期就失败，
 * 日志反而是空的。这里用最原始的方式记录里程碑，便于排查
 * 「窗口没出现且没有任何输出」这类问题。
 */
const BOOT_LOG = join(tmpdir(), 'study-workbench-boot.log')

function boot(message: string): void {
  try {
    mkdirSync(dirname(BOOT_LOG), { recursive: true })
    appendFileSync(BOOT_LOG, `${new Date().toISOString()} ${message}\n`, 'utf8')
  } catch {
    // 引导日志失败不能影响启动
  }
}

/** 主进程以 CommonJS 输出，构建目录即 `out/main`。 */
const moduleDirectory = __dirname

const isSmokeRun = process.argv.includes('--smoke')
const isProbeRun = process.argv.includes('--probe')
const devServerUrl = process.env['ELECTRON_RENDERER_URL']

let mainWindow: BrowserWindow | null = null

boot(`启动：argv=${process.argv.join(' ')} electron=${process.versions.electron ?? 'n/a'}`)

process.on('uncaughtException', (error) => {
  boot(`未捕获异常：${error.stack ?? String(error)}`)
})

process.on('unhandledRejection', (reason) => {
  boot(`未处理的 Promise 拒绝：${String(reason)}`)
})

app.setName(APP_INTERNAL_NAME)
if (process.platform === 'win32') app.setAppUserModelId(APP_ID)

// 本机限制：未签名的 Electron 在默认沙箱路径下无法创建窗口（0x80000003 / 0xFFFF7003）。
// 打包版默认关闭 Chromium 渲染进程沙箱，让双击可运行；文档里写明了这一取舍。
if (app.isPackaged) app.commandLine.appendSwitch('no-sandbox')

// 数据目录：默认在程序目录 data/，可用引导配置或环境变量覆盖；Chromium 数据放 data/runtime。
const dataDir = resolveDataDirectory()
app.setPath('userData', dataDir.runtimeDir)
boot(`数据目录=${dataDir.dir}（来源 ${dataDir.source}，运行时 ${dataDir.runtimeDir}）`)

try {
  boot(`应用名=${APP_INTERNAL_NAME} 数据目录=${app.getPath('userData')}`)
} catch (error) {
  boot(`读取数据目录失败：${String(error)}`)
}

if (isSmokeRun) {
  boot('模式：冒烟测试')
  app
    .whenReady()
    .then(runSmokeAndExit)
    .catch(handleFatal)
} else if (isProbeRun) {
  boot('模式：启动探测（会真实创建一次窗口）')
  app
    .whenReady()
    .then(runProbeAndExit)
    .catch(handleFatal)
} else if (!app.requestSingleInstanceLock()) {
  boot('单实例锁未取得，退出')
  app.quit()
} else {
  boot('单实例锁已取得，等待 ready')
  app.on('second-instance', focusPrimaryWindow)
  app
    .whenReady()
    .then(bootstrap)
    .catch(handleFatal)
  app.on('window-all-closed', () => {
    boot('所有窗口已关闭')
    if (process.platform !== 'darwin') app.quit()
  })
}

async function bootstrap(): Promise<void> {
  boot('ready 已触发，开始装配')
  const context = await createAppContext(dataDir.dir)
  boot(`上下文就绪：${context.paths.base}`)

  // AI 弹窗是独立窗口（不受主窗口边界与最小化影响），由主窗口渲染层按需开关
  const aiWindow = createAiWindowController({
    preloadPath: join(moduleDirectory, '../preload/index.js'),
    rendererIndexHtml: join(moduleDirectory, '../renderer/index.html'),
    devServerUrl,
    backgroundColor: '#15171a',
    logger: context.logger.scope('window'),
    getMainWindow: () => mainWindow,
  })

  // 笔记编辑窗口：独立模态子窗口，可拖出主窗口区域；关闭后通知主窗口刷新资料
  const noteWindow = createNoteWindowController({
    preloadPath: join(moduleDirectory, '../preload/index.js'),
    rendererIndexHtml: join(moduleDirectory, '../renderer/index.html'),
    devServerUrl,
    backgroundColor: '#15171a',
    logger: context.logger.scope('window'),
    getMainWindow: () => mainWindow,
  })

  registerModuleProtocol(context.paths.modulesDir, context.logger.scope('modules'))

  const libraryHost = createLibraryHostHandlers({
    library: context.library,
    logger: context.logger.scope('library'),
    getMainWindow: () => mainWindow,
  })

  const dataDirHost = createDataDirHostHandlers({
    logger: context.logger.scope('settings'),
    getMainWindow: () => mainWindow,
    defaultDir: dataDir.dir,
  })

  registerIpcHandlers(
    {
      ...buildIpcHandlers(context, readRuntimeInfo()),
      ...aiWindow.handlers,
      ...noteWindow.handlers,
      ...libraryHost,
      ...dataDirHost,
    },
    context.logger,
  )
  installApplicationMenu(context.paths)
  if (devServerUrl === undefined) applyContentSecurityPolicy()

  mainWindow = await openWindow(context)
  boot('主窗口已创建')

  // 模块目录变化时推送给所有窗口，渲染层据此重载模块（热重载）
  const stopModulesWatch = context.modules.watch((modules) => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.webContents.send('modules:changed', modules)
    }
  })
  app.on('will-quit', stopModulesWatch)

  // 主窗口关闭后没有意义再留着 AI 弹窗与笔记编辑窗口（否则会拖住进程不退出）
  mainWindow.on('closed', () => {
    aiWindow.close()
    noteWindow.close()
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void openWindow(context).then((window) => {
        mainWindow = window
      })
    }
  })
}

async function openWindow(
  context: AppContext,
  options: { confirmClose: boolean } = { confirmClose: true },
): Promise<BrowserWindow> {
  const windowState = createWindowStateStore({
    file: context.paths.windowState,
    logger: context.logger.scope('window'),
  })

  const window = await createMainWindow({
    preloadPath: join(moduleDirectory, '../preload/index.js'),
    rendererIndexHtml: join(moduleDirectory, '../renderer/index.html'),
    devServerUrl,
    backgroundColor: '#15171a',
    title: APP_DISPLAY_NAME,
    windowState,
    logger: context.logger.scope('window'),
  })

  // 关闭主窗口（点 X、Alt+F4、菜单退出）时二次确认；取消则继续运行
  if (options.confirmClose) {
    let exitConfirmed = false
    window.on('close', (event) => {
      context.logger.info('收到主窗口关闭请求', { exitConfirmed })
      if (exitConfirmed) return
      event.preventDefault()
      const choice = dialog.showMessageBoxSync(window, {
        type: 'question',
        buttons: ['退出', '取消'],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
        title: `退出${APP_DISPLAY_NAME}`,
        message: `确定要退出${APP_DISPLAY_NAME}吗？`,
        detail: '笔记与设置都已自动保存。',
      })
      context.logger.info('退出确认结果', { choice })
      if (choice === 0) {
        exitConfirmed = true
        window.close()
      }
    })
  }

  return window
}

async function runSmokeAndExit(): Promise<void> {
  const context = await createAppContext(dataDir.dir)
  const result = await runSmokeTest(context, readRuntimeInfo())

  // Windows 下 Electron 是 GUI 子系统程序，stdout 未必被调用方捕获，
  // 因此结果同时落盘，便于自动化校验。
  await writeFile(join(context.paths.base, 'smoke-result.json'), `${JSON.stringify(result, null, 2)}\n`, 'utf8')
  console.log(`SMOKE_JSON ${JSON.stringify(result)}`)
  app.exit(result.ok ? 0 : 1)
}

/**
 * 启动探测：真实创建一次窗口，成功后写标记文件再退出。
 *
 * 启动器据此判断「这组启动参数能不能真正开出窗口」——
 * 只看退出码不够，因为崩溃可能发生在窗口创建阶段。
 */
async function runProbeAndExit(): Promise<void> {
  const context = await createAppContext(dataDir.dir)

  // 与正式启动保持一致：先挂上 IPC 处理器，否则渲染层调用会报 no handler
  registerIpcHandlers(buildIpcHandlers(context, readRuntimeInfo()), context.logger)

  const window = await openWindow(context, { confirmClose: false })

  // 给渲染进程一点时间完成首次绘制，尽量暴露「能建窗但一显示就崩」的情况
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 1500)
  })

  const marker = join(tmpdir(), 'study-workbench-probe.json')
  await writeFile(
    marker,
    `${JSON.stringify(
      {
        ok: true,
        electron: process.versions.electron ?? 'unknown',
        argv: process.argv.slice(1),
        at: new Date().toISOString(),
      },
      null,
      2,
    )}\n`,
    'utf8',
  )

  boot('探测：窗口创建成功')
  if (!window.isDestroyed()) window.destroy()
  app.exit(0)
}

/** 运行环境信息只在入口读取一次，向下作为数据传入，服务层不碰 Electron。 */
function readRuntimeInfo(): RuntimeInfo {
  return {
    appVersion: app.getVersion(),
    electron: process.versions.electron ?? 'unknown',
    chrome: process.versions.chrome ?? 'unknown',
    node: process.versions.node,
    platform: process.platform,
    arch: process.arch,
    packaged: app.isPackaged,
  }
}

function focusPrimaryWindow(): void {
  const window = mainWindow
  if (window === null || window.isDestroyed()) return
  if (window.isMinimized()) window.restore()
  window.focus()
}

/** 生产环境收紧内容安全策略；开发环境由 Vite 自己处理。 */
function applyContentSecurityPolicy(): void {
  const policy = [
    "default-src 'self'",
    // 模块代码通过 wbmod:// 动态 import
    "script-src 'self' wbmod:",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: wbmod:",
    "font-src 'self' data: wbmod:",
    "connect-src 'self' wbmod:",
  ].join('; ')

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [policy],
      },
    })
  })
}

function handleFatal(error: unknown): void {
  const message = error instanceof Error ? (error.stack ?? error.message) : String(error)
  boot(`致命错误：${message}`)
  console.error(message)
  try {
    dialog.showErrorBox('启动失败', message)
  } catch {
    // 非交互环境下无法弹窗，保持退出码即可
  }
  app.exit(1)
}
