import { writeFile } from 'node:fs/promises'
import { BrowserWindow, dialog, shell } from 'electron'
import type { IpcHandlerMap } from '@core/ipc/dispatch'
import type { LibraryService } from '@core/services/library'
import type { Logger } from '@core/services/logger'

/**
 * 资料相关的 Electron 专用处理器：原生文件选择、默认程序打开、导出到磁盘。
 *
 * 这些能力离不开主进程（dialog / shell），所以不放在 core 层；
 * Web 宿主没有对应通道，渲染层会按宿主隐藏入口。
 */

export interface LibraryHostOptions {
  readonly library: LibraryService
  readonly logger: Logger
  readonly getMainWindow: () => BrowserWindow | null
}

type LibraryHostHandlers = Pick<
  IpcHandlerMap,
  'library:attachment:import' | 'library:attachment:open' | 'library:note:export'
>

export function createLibraryHostHandlers(options: LibraryHostOptions): LibraryHostHandlers {
  const parentWindow = (): BrowserWindow | null => {
    const window = options.getMainWindow()
    return window !== null && !window.isDestroyed() ? window : null
  }

  return {
    'library:attachment:import': async () => {
      const parent = parentWindow()
      const selection = await (parent === null
        ? dialog.showOpenDialog({
            title: '导入附件',
            properties: ['openFile', 'multiSelections'],
          })
        : dialog.showOpenDialog(parent, {
            title: '导入附件',
            properties: ['openFile', 'multiSelections'],
          }))

      if (selection.canceled || selection.filePaths.length === 0) {
        return { document: await options.library.get(), imported: 0 }
      }

      let document = await options.library.get()
      let imported = 0
      for (const filePath of selection.filePaths) {
        try {
          document = await options.library.importAttachment(filePath)
          imported += 1
        } catch (error) {
          options.logger.warn('导入附件失败', { filePath, error: String(error) })
        }
      }
      return { document, imported }
    },

    'library:attachment:open': async ({ id }) => {
      const file = await options.library.attachmentFile(id)
      const failure = await shell.openPath(file)
      if (failure !== '') throw new Error(`无法打开附件：${failure}`)
      return { ok: true as const }
    },

    'library:note:export': async ({ id }) => {
      const { title, markdown } = await options.library.exportNoteMarkdown(id)
      const safeTitle = title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 80)
      const defaultPath = `${safeTitle}.md`
      const parent = parentWindow()
      const selection = await (parent === null
        ? dialog.showSaveDialog({
            title: '导出笔记',
            defaultPath,
            filters: [{ name: 'Markdown', extensions: ['md'] }],
          })
        : dialog.showSaveDialog(parent, {
            title: '导出笔记',
            defaultPath,
            filters: [{ name: 'Markdown', extensions: ['md'] }],
          }))

      if (selection.canceled || selection.filePath === undefined) return { path: null }
      await writeFile(selection.filePath, markdown, 'utf8')
      options.logger.info('笔记已导出', { path: selection.filePath })
      return { path: selection.filePath }
    },
  }
}
