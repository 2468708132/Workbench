import { BrowserWindow, dialog } from 'electron'
import type { IpcHandlerMap } from '@core/ipc/dispatch'
import type { Logger } from '@core/services/logger'
import { dataDirConfigPath, resetDataDirConfig, saveDataDirConfig } from './data-dir'

/**
 * 数据目录设置的 Electron 专用处理器。
 *
 * 自定义目录写在程序目录的 `data-dir.json` 里，下次启动时由
 * `resolveDataDirectory()` 读取；当前进程不切换目录（避免运行时把数据分散到两处）。
 */

export interface DataDirHostOptions {
  readonly logger: Logger
  readonly getMainWindow: () => BrowserWindow | null
  /** 未自定义时的默认数据目录（「恢复默认」返回给渲染层显示）。 */
  readonly defaultDir: string
}

type DataDirHostHandlers = Pick<IpcHandlerMap, 'app:data-dir:choose' | 'app:data-dir:reset'>

export function createDataDirHostHandlers(options: DataDirHostOptions): DataDirHostHandlers {
  const parentWindow = (): BrowserWindow | null => {
    const window = options.getMainWindow()
    return window !== null && !window.isDestroyed() ? window : null
  }

  return {
    'app:data-dir:choose': async () => {
      const parent = parentWindow()
      const selection = await (parent === null
        ? dialog.showOpenDialog({
            title: '选择数据目录',
            properties: ['openDirectory', 'createDirectory'],
          })
        : dialog.showOpenDialog(parent, {
            title: '选择数据目录',
            properties: ['openDirectory', 'createDirectory'],
          }))

      const target = selection.canceled ? undefined : selection.filePaths[0]
      if (target === undefined) return { path: null }

      saveDataDirConfig(target)
      options.logger.info('已设置自定义数据目录（重启后生效）', {
        path: target,
        config: dataDirConfigPath(),
      })
      return { path: target }
    },

    'app:data-dir:reset': async () => {
      resetDataDirConfig()
      options.logger.info('已恢复默认数据目录（重启后生效）', { path: options.defaultDir })
      return { path: options.defaultDir }
    },
  }
}
