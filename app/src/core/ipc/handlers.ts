import type { RuntimeInfo } from '@shared/ipc'
import type { ModuleDescriptor, ModulePermission } from '@shared/wapi'
import type { IpcHandlerMap } from './dispatch'
import type { AppContext } from '@core/context'
import { ModuleError } from '@core/services/modules'

/**
 * IPC 处理器实现。
 *
 * 只做「取参数 → 调服务 → 返回纯数据」，不引用 Electron，
 * 因此这条链路可以在纯 Node 环境下做端到端测试。
 *
 * 模块相关通道一律先做「模块 id + 权限」二次校验：渲染层可以伪造
 * 任意请求，但主进程只按清单里声明的权限放行。
 */
export function createIpcHandlers(context: AppContext, runtime: RuntimeInfo): IpcHandlerMap {
  const { paths, settings, storage, modules, library } = context

  const requireModule = async (id: string, permission: ModulePermission): Promise<ModuleDescriptor> => {
    const list = await modules.scan()
    const found = list.find((item) => item.id === id)
    if (found === undefined) throw new ModuleError('not_found', `找不到模块：${id}`)
    if (found.status !== 'ready') {
      throw new ModuleError('not_found', `模块不可用：${found.error ?? found.status}`)
    }
    if (!found.enabled) throw new ModuleError('forbidden', `模块已停用：${id}`)
    if (!found.permissions.includes(permission)) {
      throw new ModuleError('forbidden', `模块 ${id} 未声明 ${permission} 权限`)
    }
    return found
  }

  return {
    'system:info': () => ({ ...runtime, dataDir: paths.base, logFile: paths.logFile }),

    'settings:get': () => settings.get(),

    'settings:update': (patch) => settings.update(patch),

    'storage:get': async ({ namespace, key }) => ({
      value: (await storage.get(namespace, key)) ?? null,
    }),

    'storage:set': async ({ namespace, key, value }) => {
      await storage.set(namespace, key, value)
      return { ok: true as const }
    },

    'storage:list': async ({ namespace }) => ({
      keys: await storage.list(namespace),
    }),

    'modules:list': async () => ({ modules: await modules.scan() }),

    'modules:reload': async () => ({ modules: await modules.scan() }),

    'modules:set-enabled': async ({ id, enabled }) => ({
      modules: await modules.setEnabled(id, enabled),
    }),

    'modules:storage:get': async ({ id, key }) => {
      await requireModule(id, 'storage')
      return { value: (await storage.get(id, key)) ?? null }
    },

    'modules:storage:set': async ({ id, key, value }) => {
      await requireModule(id, 'storage')
      await storage.set(id, key, value)
      return { ok: true as const }
    },

    'modules:storage:list': async ({ id }) => {
      await requireModule(id, 'storage')
      return { keys: await storage.list(id) }
    },

    'modules:storage:delete': async ({ id, key }) => {
      await requireModule(id, 'storage')
      return { removed: await storage.delete(id, key) }
    },

    'modules:log': async ({ id, level, message }) => {
      await requireModule(id, 'log')
      context.logger.scope(`module:${id}`)[level](message)
      return { ok: true as const }
    },

    'library:get': async () => ({ document: await library.get() }),

    'library:note:get': async ({ id }) => ({ note: await library.getNote(id) }),

    'library:note:search': async ({ keyword }) => ({ ids: await library.searchNotes(keyword) }),

    'library:note:create': async (input) => ({ document: await library.createNote(input) }),

    'library:note:update': async (input) => ({ document: await library.updateNote(input) }),

    'library:note:delete': async ({ id }) => ({ document: await library.deleteNote(id) }),

    'library:link:add': async (input) => ({ document: await library.addLink(input) }),

    'library:link:update': async (input) => ({ document: await library.updateLink(input) }),

    'library:link:delete': async ({ id }) => ({ document: await library.deleteLink(id) }),

    'library:attachment:delete': async ({ id }) => ({ document: await library.deleteAttachment(id) }),
  }
}
