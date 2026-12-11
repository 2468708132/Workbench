import type { ModuleDescriptor } from './wapi'

/**
 * 预加载桥对外暴露的接口（`window.workbench`）。
 *
 * 主进程与渲染进程都引用这个类型，保证预加载实现与渲染进程调用一致。
 */
export interface WorkbenchRuntimeVersions {
  readonly electron: string
  readonly chrome: string
  readonly node: string
}

export interface WorkbenchApi {
  /**
   * 调用一个 IPC 通道。
   *
   * 通道名与载荷由主进程校验；渲染进程侧的类型约束来自 `@shared/ipc`。
   */
  invoke(channel: string, payload?: unknown): Promise<unknown>
  /**
   * 订阅 AI 弹窗事件（仅 Electron 宿主提供）。
   * 返回取消订阅函数。
   */
  onAiPopupEvent?(listener: (event: 'closed' | 'dock') => void): () => void
  /**
   * 订阅笔记编辑窗口事件（仅 Electron 宿主提供）：窗口关闭后主窗口刷新资料数据。
   * 返回取消订阅函数。
   */
  onNoteEditorEvent?(listener: (event: 'closed') => void): () => void
  /**
   * 订阅模块目录变化（热重载，仅 Electron 宿主提供）。
   * 返回取消订阅函数。
   */
  onModulesChanged?(listener: (modules: ModuleDescriptor[]) => void): () => void
  readonly meta: {
    /** 当前宿主：electron 原生窗口，web 本地 HTTP 服务。 */
    readonly host: 'electron' | 'web'
    readonly platform: string
    readonly versions: WorkbenchRuntimeVersions
  }
}
