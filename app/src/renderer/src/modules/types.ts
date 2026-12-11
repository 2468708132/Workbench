import type { ComponentType } from 'react'
import type * as ReactNamespace from 'react'
import type { ModulePermission } from '@shared/wapi'

/**
 * WAPI v1 的渲染层 API 类型（模块作者看到的契约）。
 *
 * 模块入口导出 `activate(wapi)`，通过 wapi 注册页面/卡片/命令/设置节，
 * 读写自己命名空间的存储，或使用宿主提供的 React 实例渲染界面。
 */

export interface PageRegistration {
  /** 页面 id，需要与 manifest.pages 中声明的 id 对应。 */
  readonly id: string
  readonly title: string
  readonly icon?: string
  readonly order?: number
  readonly component: ComponentType
}

export interface OverviewCardRegistration {
  readonly id: string
  readonly title?: string
  readonly component: ComponentType
}

export interface CommandRegistration {
  readonly id: string
  readonly title: string
  readonly description?: string
  readonly run: () => void
}

export interface SettingsSectionRegistration {
  readonly id: string
  readonly title: string
  readonly component: ComponentType
}

export interface WapiUi {
  registerPage(page: PageRegistration): () => void
  registerOverviewCard(card: OverviewCardRegistration): () => void
  registerCommand(command: CommandRegistration): () => void
  registerSettingsSection(section: SettingsSectionRegistration): () => void
}

export interface WapiStorage {
  get<T = unknown>(key: string): Promise<T | null>
  set(key: string, value: unknown): Promise<void>
  list(): Promise<string[]>
  delete(key: string): Promise<boolean>
}

export interface WapiEvents {
  on(event: string, handler: (payload: unknown) => void): () => void
  emit(event: string, payload?: unknown): void
}

export interface WapiWorkbench {
  navigate(route: string): void
  openAi(): void
  toast(message: string): void
}

export interface WapiLog {
  info(message: string): void
  warn(message: string): void
  error(message: string): void
}

export interface Wapi {
  readonly moduleId: string
  readonly permissions: readonly ModulePermission[]
  readonly ui: WapiUi
  readonly storage: WapiStorage
  readonly events: WapiEvents
  readonly workbench: WapiWorkbench
  readonly log: WapiLog
  /** 宿主提供的 React 实例，模块不需要（也无法）自带 React。 */
  readonly react: typeof ReactNamespace
}

export type ModuleDisposer = () => void

export type ModuleActivate = (api: Wapi) => void | ModuleDisposer | Promise<void | ModuleDisposer>

export interface ModuleEntry {
  activate?: ModuleActivate
  default?: { activate?: ModuleActivate } | ModuleActivate
}
