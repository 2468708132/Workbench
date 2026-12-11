import * as React from 'react'
import type { ModuleDescriptor, ModulePermission } from '@shared/wapi'
import { invariant } from '../lib/invariant'
import { invoke } from '../lib/ipc'
import { workbench } from '../lib/bridge'
import type {
  CommandRegistration,
  ModuleActivate,
  ModuleDisposer,
  ModuleEntry,
  OverviewCardRegistration,
  PageRegistration,
  SettingsSectionRegistration,
  Wapi,
} from './types'

/**
 * 模块运行时（渲染层）。
 *
 * 负责：按启停状态动态 import 模块入口 → 构造权限化 WAPI → 调用 activate →
 * 收集注册项；停用/热重载时调用注销函数并清理注册。
 *
 * 模块与宿主同处一个渲染进程（首版不做进程隔离，文档里如实写明），
 * 权限收口靠 WAPI 门面与主进程二次校验，错误隔离靠 per-module 错误边界。
 */

export interface ModuleState {
  readonly status: 'loading' | 'active' | 'error'
  readonly error?: string
}

export interface RuntimePage extends PageRegistration {
  readonly moduleId: string
}

export interface RuntimeCard extends OverviewCardRegistration {
  readonly moduleId: string
}

export interface RuntimeCommand extends CommandRegistration {
  readonly moduleId: string
}

export interface RuntimeSection extends SettingsSectionRegistration {
  readonly moduleId: string
}

export interface RuntimeSnapshot {
  readonly pages: readonly RuntimePage[]
  readonly cards: readonly RuntimeCard[]
  readonly commands: readonly RuntimeCommand[]
  readonly sections: readonly RuntimeSection[]
  readonly states: Readonly<Record<string, ModuleState>>
}

export interface ModuleRuntimeDeps {
  navigate(route: string): void
  openAi(): void
  toast(message: string): void
}

const ACTIVATE_TIMEOUT_MS = 8000

function moduleEntryUrl(descriptor: ModuleDescriptor): string {
  const path = descriptor.entry
    .split(/[\\/]/)
    .filter((part) => part !== '' && part !== '.')
    .map((part) => encodeURIComponent(part))
    .join('/')
  return workbench.meta.host === 'electron'
    ? `wbmod://${descriptor.id}/${path}`
    : `/modules/${descriptor.id}/${path}`
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(`模块激活超时（超过 ${ms}ms）`)), ms)
    promise.then(
      (value) => {
        window.clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        window.clearTimeout(timer)
        reject(error instanceof Error ? error : new Error(String(error)))
      },
    )
  })
}

export class ModuleRuntime {
  private readonly loaded = new Map<string, { descriptor: ModuleDescriptor; disposers: ModuleDisposer[] }>()
  /** 正在加载的模块 id：避免 React 严格模式下 effect 双跑导致重复 activate。 */
  private readonly loading = new Set<string>()
  /** 代际：热重载会自增，用于丢弃过期的加载结果。 */
  private generation = 0
  private readonly states = new Map<string, ModuleState>()
  private readonly pages = new Map<string, RuntimePage>()
  private readonly cards = new Map<string, RuntimeCard>()
  private readonly commands = new Map<string, RuntimeCommand>()
  private readonly sections = new Map<string, RuntimeSection>()
  private readonly listeners = new Set<() => void>()
  private readonly events = new Map<string, Set<(payload: unknown) => void>>()
  private snapshot: RuntimeSnapshot | null = null

  constructor(private readonly deps: ModuleRuntimeDeps) {}

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot(): RuntimeSnapshot {
    if (this.snapshot === null) {
      const byOrder = <T extends { order?: number; moduleId: string }>(left: T, right: T): number =>
        (left.order ?? 0) - (right.order ?? 0) || left.moduleId.localeCompare(right.moduleId)
      this.snapshot = {
        pages: [...this.pages.values()].sort(byOrder),
        cards: [...this.cards.values()].sort(byOrder),
        commands: [...this.commands.values()].sort(byOrder),
        sections: [...this.sections.values()].sort(byOrder),
        states: Object.fromEntries(this.states),
      }
    }
    return this.snapshot
  }

  /** 按最新的模块清单加载/卸载（停用、异常、移除都会卸载）。 */
  async apply(descriptors: readonly ModuleDescriptor[]): Promise<void> {
    const enabled = new Map(
      descriptors.filter((item) => item.enabled && item.status === 'ready').map((item) => [item.id, item]),
    )
    for (const id of [...this.loaded.keys()]) {
      if (!enabled.has(id)) this.unload(id)
    }
    for (const [id, descriptor] of enabled) {
      if (!this.loaded.has(id) && !this.loading.has(id)) await this.load(descriptor)
    }
    this.bump()
  }

  /** 热重载：先全部卸载再按新清单加载（模块开发时用于看到新代码）。 */
  async reloadAll(descriptors: readonly ModuleDescriptor[]): Promise<void> {
    this.generation += 1
    for (const id of [...this.loaded.keys()]) this.unload(id)
    for (const id of [...this.states.keys()]) this.states.delete(id)
    this.bump()
    await this.apply(descriptors)
  }

  /** 重载单个模块（模块页「重载」按钮、异常重试）。 */
  async reload(id: string): Promise<void> {
    const current = this.loaded.get(id)
    if (current === undefined) return
    const descriptor = current.descriptor
    this.unload(id)
    await this.load(descriptor)
    this.bump()
  }

  private bump(): void {
    this.snapshot = null
    for (const listener of this.listeners) listener()
  }

  private unload(id: string): void {
    const entry = this.loaded.get(id)
    if (entry !== undefined) {
      for (const dispose of entry.disposers.splice(0).reverse()) {
        try {
          dispose()
        } catch {
          // 注销函数抛错不应该影响其他模块
        }
      }
      this.loaded.delete(id)
    }
    this.dropRegistrations(id)
    this.states.delete(id)
  }

  private dropRegistrations(id: string): void {
    for (const [key, value] of this.pages) if (value.moduleId === id) this.pages.delete(key)
    for (const [key, value] of this.cards) if (value.moduleId === id) this.cards.delete(key)
    for (const [key, value] of this.commands) if (value.moduleId === id) this.commands.delete(key)
    for (const [key, value] of this.sections) if (value.moduleId === id) this.sections.delete(key)
  }

  private async load(descriptor: ModuleDescriptor): Promise<void> {
    const generation = this.generation
    this.loading.add(descriptor.id)
    this.states.set(descriptor.id, { status: 'loading' })
    this.bump()

    const disposers: ModuleDisposer[] = []
    try {
      const url = `${moduleEntryUrl(descriptor)}?v=${Date.now()}`
      const entry = (await import(/* @vite-ignore */ url)) as ModuleEntry
      const activate: ModuleActivate | undefined =
        typeof entry.activate === 'function'
          ? entry.activate
          : typeof entry.default === 'function'
            ? entry.default
            : entry.default?.activate
      if (activate === undefined) throw new Error('入口没有导出 activate(api) 函数')

      const wapi = this.createApi(descriptor, disposers)
      const result = await withTimeout(Promise.resolve(activate(wapi)), ACTIVATE_TIMEOUT_MS)
      if (typeof result === 'function') disposers.push(result)

      // 加载期间发生过热重载/停用：丢弃这次结果，不注册到运行时
      if (generation !== this.generation) {
        for (const dispose of disposers.splice(0).reverse()) {
          try {
            dispose()
          } catch {
            // 忽略
          }
        }
        this.dropRegistrations(descriptor.id)
        return
      }

      this.loaded.set(descriptor.id, { descriptor, disposers })
      this.states.set(descriptor.id, { status: 'active' })
    } catch (error) {
      for (const dispose of disposers.splice(0).reverse()) {
        try {
          dispose()
        } catch {
          // 忽略
        }
      }
      this.dropRegistrations(descriptor.id)
      this.loaded.delete(descriptor.id)
      this.states.set(descriptor.id, {
        status: 'error',
        error: error instanceof Error ? error.message : String(error),
      })
    } finally {
      this.loading.delete(descriptor.id)
    }

    this.bump()
  }

  private createApi(descriptor: ModuleDescriptor, disposers: ModuleDisposer[]): Wapi {
    const { id } = descriptor
    const permissions = descriptor.permissions as readonly ModulePermission[]

    const check = (permission: ModulePermission, feature: string): void => {
      invariant(
        permissions.includes(permission),
        `模块 ${id} 未声明 ${permission} 权限（${feature}）`,
      )
    }

    const ui = {
      registerPage: (page: PageRegistration): (() => void) => {
        check('ui', 'ui.registerPage')
        const key = `${id}:${page.id}`
        this.pages.set(key, { ...page, moduleId: id })
        this.bump()
        const dispose = (): void => {
          this.pages.delete(key)
          this.bump()
        }
        disposers.push(dispose)
        return dispose
      },
      registerOverviewCard: (card: OverviewCardRegistration): (() => void) => {
        check('ui', 'ui.registerOverviewCard')
        const key = `${id}:${card.id}`
        this.cards.set(key, { ...card, moduleId: id })
        this.bump()
        const dispose = (): void => {
          this.cards.delete(key)
          this.bump()
        }
        disposers.push(dispose)
        return dispose
      },
      registerCommand: (command: CommandRegistration): (() => void) => {
        check('ui', 'ui.registerCommand')
        const key = `${id}:${command.id}`
        this.commands.set(key, { ...command, moduleId: id })
        this.bump()
        const dispose = (): void => {
          this.commands.delete(key)
          this.bump()
        }
        disposers.push(dispose)
        return dispose
      },
      registerSettingsSection: (section: SettingsSectionRegistration): (() => void) => {
        check('ui', 'ui.registerSettingsSection')
        const key = `${id}:${section.id}`
        this.sections.set(key, { ...section, moduleId: id })
        this.bump()
        const dispose = (): void => {
          this.sections.delete(key)
          this.bump()
        }
        disposers.push(dispose)
        return dispose
      },
    }

    const storage = {
      get: async <T = unknown>(key: string): Promise<T | null> => {
        check('storage', 'storage.get')
        const result = await invoke('modules:storage:get', { id, key })
        return (result.value ?? null) as T | null
      },
      set: async (key: string, value: unknown): Promise<void> => {
        check('storage', 'storage.set')
        await invoke('modules:storage:set', { id, key, value })
      },
      list: async (): Promise<string[]> => {
        check('storage', 'storage.list')
        const result = await invoke('modules:storage:list', { id })
        return result.keys
      },
      delete: async (key: string): Promise<boolean> => {
        check('storage', 'storage.delete')
        const result = await invoke('modules:storage:delete', { id, key })
        return result.removed
      },
    }

    const events = {
      on: (event: string, handler: (payload: unknown) => void): (() => void) => {
        check('events', 'events.on')
        let handlers = this.events.get(event)
        if (handlers === undefined) {
          handlers = new Set()
          this.events.set(event, handlers)
        }
        handlers.add(handler)
        const dispose = (): void => {
          handlers.delete(handler)
          if (handlers.size === 0) this.events.delete(event)
        }
        disposers.push(dispose)
        return dispose
      },
      emit: (event: string, payload?: unknown): void => {
        check('events', 'events.emit')
        for (const handler of this.events.get(event) ?? []) {
          try {
            handler(payload)
          } catch (error) {
            this.deps.toast(`模块事件处理失败：${error instanceof Error ? error.message : String(error)}`)
          }
        }
      },
    }

    const workbenchApi = {
      navigate: (route: string): void => {
        check('workbench', 'workbench.navigate')
        this.deps.navigate(route)
      },
      openAi: (): void => {
        check('workbench', 'workbench.openAi')
        this.deps.openAi()
      },
      toast: (message: string): void => {
        check('workbench', 'workbench.toast')
        this.deps.toast(message)
      },
    }

    const log = {
      info: (message: string): void => {
        check('log', 'log.info')
        void invoke('modules:log', { id, level: 'info' as const, message: String(message) }).catch(() => undefined)
      },
      warn: (message: string): void => {
        check('log', 'log.warn')
        void invoke('modules:log', { id, level: 'warn' as const, message: String(message) }).catch(() => undefined)
      },
      error: (message: string): void => {
        check('log', 'log.error')
        void invoke('modules:log', { id, level: 'error' as const, message: String(message) }).catch(() => undefined)
      },
    }

    return { moduleId: id, permissions, ui, storage, events, workbench: workbenchApi, log, react: React }
  }
}
