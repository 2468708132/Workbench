import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { WorkbenchApi } from '@shared/api'
import type { AiPopupEvent, NoteEditorEvent } from '@shared/ipc'
import type { ModuleDescriptor } from '@shared/wapi'

/**
 * 预加载桥。
 *
 * 只暴露一个受控的 `invoke`、只读元信息与 AI 弹窗事件订阅，渲染进程拿不到
 * Node、拿不到 ipcRenderer 本身；通道白名单与参数校验全部在主进程完成。
 */
const api: WorkbenchApi = {
  invoke(channel: string, payload?: unknown): Promise<unknown> {
    return ipcRenderer.invoke(channel, payload) as Promise<unknown>
  },
  onAiPopupEvent(listener: (event: AiPopupEvent) => void): () => void {
    const handler = (_event: IpcRendererEvent, event: AiPopupEvent): void => {
      listener(event)
    }
    ipcRenderer.on('ai:popup-event', handler)
    return () => {
      ipcRenderer.removeListener('ai:popup-event', handler)
    }
  },
  onNoteEditorEvent(listener: (event: NoteEditorEvent) => void): () => void {
    const handler = (_event: IpcRendererEvent, event: NoteEditorEvent): void => {
      listener(event)
    }
    ipcRenderer.on('note:editor-event', handler)
    return () => {
      ipcRenderer.removeListener('note:editor-event', handler)
    }
  },
  onModulesChanged(listener: (modules: ModuleDescriptor[]) => void): () => void {
    const handler = (_event: IpcRendererEvent, modules: ModuleDescriptor[]): void => {
      listener(modules)
    }
    ipcRenderer.on('modules:changed', handler)
    return () => {
      ipcRenderer.removeListener('modules:changed', handler)
    }
  },
  meta: Object.freeze({
    host: 'electron' as const,
    platform: process.platform,
    versions: Object.freeze({
      electron: process.versions.electron ?? '',
      chrome: process.versions.chrome ?? '',
      node: process.versions.node,
    }),
  }),
}

contextBridge.exposeInMainWorld('workbench', api)
