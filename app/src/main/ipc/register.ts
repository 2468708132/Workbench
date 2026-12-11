import { ipcMain } from 'electron'
import { ipcContracts } from '@shared/ipc'
import type { Logger } from '@core/services/logger'
import { createIpcDispatcher, type IpcHandlerMap } from '@core/ipc/dispatch'

export type { IpcHandlerMap } from '@core/ipc/dispatch'

/**
 * 把分发器挂到 Electron 的 ipcMain 上。
 *
 * 这一层只做绑定与解绑，所有校验与错误翻译都在 `dispatch.ts` 里，
 * 因此本文件几乎是不可测的薄壳，可测逻辑不依赖 Electron。
 */
export function registerIpcHandlers(handlers: IpcHandlerMap, logger: Logger): () => void {
  const dispatch = createIpcDispatcher(handlers, logger)
  const channels = Object.keys(ipcContracts)

  for (const channel of channels) {
    ipcMain.handle(channel, (_event, raw: unknown) => dispatch(channel, raw))
  }

  logger.info('IPC 通道已注册', { count: channels.length })

  return () => {
    for (const channel of channels) ipcMain.removeHandler(channel)
  }
}
