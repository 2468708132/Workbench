import { BrowserWindow, shell } from 'electron'
import { APP_DISPLAY_NAME } from '@shared/constants'
import type { IpcHandlerMap } from '@core/ipc/dispatch'
import type { Logger } from '@core/services/logger'

/**
 * 笔记编辑窗口（独立模态子窗口）。
 *
 * 为什么不用页面内弹窗：页面内浮层只能显示在主窗口视口里，而要求是
 * 「弹窗位置可以移动、不限于主窗口区域」。独立 BrowserWindow 没有这个限制；
 * 同时给它 `parent` + `modal`，编辑期间主窗口不可操作（模态），
 * 但窗口本身仍可自由拖动（包括移出主窗口范围）。
 *
 * 窗口内直接走 `library:note:update` 保存；窗口关闭后由 `note:editor-event`
 * 通知主窗口重新读取资料数据。
 */

export interface NoteWindowOptions {
  readonly preloadPath: string
  readonly rendererIndexHtml: string
  readonly devServerUrl: string | undefined
  readonly backgroundColor: string
  readonly logger: Logger
  readonly getMainWindow: () => BrowserWindow | null
}

export interface NoteWindowController {
  readonly handlers: Pick<IpcHandlerMap, 'note:editor:open'>
  readonly close: () => void
  readonly isOpen: () => boolean
}

const NOTE_WINDOW_WIDTH = 840
const NOTE_WINDOW_HEIGHT = 680

export function createNoteWindowController(options: NoteWindowOptions): NoteWindowController {
  let editorWindow: BrowserWindow | null = null

  const notifyMain = (): void => {
    const main = options.getMainWindow()
    if (main === null || main.isDestroyed()) return
    main.webContents.send('note:editor-event', 'closed')
  }

  const open = (noteId: string): void => {
    if (editorWindow !== null && !editorWindow.isDestroyed()) {
      // 模态窗口打开时主窗口本来就点不动，这里只是把已有窗口提到前面
      editorWindow.show()
      editorWindow.focus()
      return
    }

    const main = options.getMainWindow()
    const editor = new BrowserWindow({
      width: NOTE_WINDOW_WIDTH,
      height: NOTE_WINDOW_HEIGHT,
      minWidth: 560,
      minHeight: 440,
      title: `${APP_DISPLAY_NAME} · 编辑笔记`,
      backgroundColor: options.backgroundColor,
      autoHideMenuBar: true,
      show: false,
      ...(main !== null ? { parent: main, modal: true } : {}),
      webPreferences: {
        preload: options.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    })
    editor.removeMenu()
    editor.once('ready-to-show', () => editor.show())

    editor.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
      return { action: 'deny' }
    })

    editor.on('closed', () => {
      editorWindow = null
      notifyMain()
    })

    editorWindow = editor

    if (options.devServerUrl !== undefined) {
      const url = `${options.devServerUrl}?view=note-editor&note=${encodeURIComponent(noteId)}`
      void editor.loadURL(url).catch((error: unknown) => {
        options.logger.warn('笔记编辑窗口加载失败', { error: String(error) })
      })
    } else {
      void editor
        .loadFile(options.rendererIndexHtml, { query: { view: 'note-editor', note: noteId } })
        .catch((error: unknown) => {
          options.logger.warn('笔记编辑窗口加载失败', { error: String(error) })
        })
    }
  }

  return {
    handlers: {
      'note:editor:open': ({ noteId }) => {
        open(noteId)
        return { ok: true as const }
      },
    },
    close: () => {
      if (editorWindow === null || editorWindow.isDestroyed()) return
      editorWindow.close()
    },
    isOpen: () => editorWindow !== null && !editorWindow.isDestroyed(),
  }
}
