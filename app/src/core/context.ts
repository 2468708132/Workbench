import { mkdir } from 'node:fs/promises'
import { createIpcHandlers } from '@core/ipc/handlers'
import type { IpcHandlerMap } from '@core/ipc/dispatch'
import type { RuntimeInfo } from '@shared/ipc'
import { createLogger, type Logger } from '@core/services/logger'
import { createLibraryService, type LibraryService } from '@core/services/library'
import { createModuleService, type ModuleService } from '@core/services/modules'
import { resolveAppPaths, type AppPaths } from '@core/services/paths'
import { createSettingsService, type SettingsService } from '@core/services/settings'
import { createStorageService, type StorageService } from '@core/services/storage'

/**
 * 应用上下文：把服务装配在一起，供启动流程与冒烟测试共用。
 *
 * 依赖方向始终是「入口 → 上下文 → 服务」，服务之间不互相引用，
 * 因此每个服务都可以脱离 Electron 单独测试。
 */
export interface AppContext {
  readonly paths: AppPaths
  readonly logger: Logger
  readonly settings: SettingsService
  readonly storage: StorageService
  readonly modules: ModuleService
  readonly library: LibraryService
}

export interface AppContextOptions {
  /** 同时把日志打到控制台；测试中关闭以保持输出干净。 */
  readonly mirrorConsole?: boolean
}

export async function createAppContext(
  baseDir: string,
  options: AppContextOptions = {},
): Promise<AppContext> {
  const paths = resolveAppPaths(baseDir)
  const logger = createLogger({
    file: paths.logFile,
    mirrorConsole: options.mirrorConsole ?? true,
  }).scope('app')

  const settings = createSettingsService({
    file: paths.settings,
    logger: logger.scope('settings'),
  })
  await settings.init()

  const storage = createStorageService({
    dir: paths.storageDir,
    logger: logger.scope('storage'),
  })

  // 首次启动就把数据目录的各个分区建好，结构一眼能看懂
  await Promise.all([
    mkdir(paths.modulesDir, { recursive: true }),
    mkdir(paths.storageDir, { recursive: true }),
    mkdir(paths.notesDir, { recursive: true }),
    mkdir(paths.attachmentsDir, { recursive: true }),
  ])
  const modules = createModuleService({
    dir: paths.modulesDir,
    stateFile: paths.moduleState,
    logger: logger.scope('modules'),
  })

  const library = createLibraryService({
    file: paths.libraryFile,
    notesDir: paths.notesDir,
    attachmentsDir: paths.attachmentsDir,
    logger: logger.scope('library'),
  })
  // 旧版单文档迁移、附件改名在启动时完成，避免第一次打开资料页才做重活。
  await library.ready()

  logger.info('应用上下文就绪', { baseDir })
  return { paths, logger, settings, storage, modules, library }
}

/** 用上下文装配 IPC 处理器（单独导出便于测试时替换运行环境信息）。 */
export function buildIpcHandlers(context: AppContext, runtime: RuntimeInfo): IpcHandlerMap {
  return createIpcHandlers(context, runtime)
}
