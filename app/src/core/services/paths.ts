import { join } from 'node:path'

/**
 * 应用数据目录结构。
 *
 * 所有落盘位置集中在这里定义，业务代码只依赖 `AppPaths`，
 * 不自己拼路径，将来调整目录结构只需要改这一处。
 */
export interface AppPaths {
  /** 数据根目录。 */
  readonly base: string
  /** 用户设置。 */
  readonly settings: string
  /** 窗口位置与尺寸。 */
  readonly windowState: string
  /** 日志目录。 */
  readonly logDir: string
  /** 主日志文件。 */
  readonly logFile: string
  /** 工作台模块目录。 */
  readonly modulesDir: string
  /** 模块启停状态。 */
  readonly moduleState: string
  /** 模块命名空间存储目录。 */
  readonly storageDir: string
  /** 资料与笔记文档（索引，不含笔记正文）。 */
  readonly libraryFile: string
  /** 逐笔记文件目录（Markdown + JSON front matter）。 */
  readonly notesDir: string
  /** 附件目录。 */
  readonly attachmentsDir: string
}

export function resolveAppPaths(base: string): AppPaths {
  return {
    base,
    settings: join(base, 'settings.json'),
    windowState: join(base, 'window-state.json'),
    logDir: join(base, 'logs'),
    logFile: join(base, 'logs', 'main.log'),
    modulesDir: join(base, 'modules'),
    moduleState: join(base, 'modules-state.json'),
    storageDir: join(base, 'storage'),
    libraryFile: join(base, 'library', 'library.json'),
    notesDir: join(base, 'library', 'notes'),
    attachmentsDir: join(base, 'library', 'attachments'),
  }
}
