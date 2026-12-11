import { watch as watchFs, type FSWatcher } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import {
  isCompatibleApiVersion,
  moduleManifestSchema,
  normalizeManifest,
  type ModuleDescriptor,
} from '@shared/wapi'
import { readJsonFile, writeJsonAtomic } from './atomic-file'
import type { Logger } from './logger'

/**
 * 模块扫描与启停状态。
 *
 * 只读磁盘、只写一个状态文件，不依赖 Electron，因此可以在纯 Node 下单测。
 * 扫描的核心原则是「坏模块不阻塞启动」：任何目录出问题都变成一条
 * `status: 'invalid'` 的模块记录，其余模块照常加载。
 */

export interface ModuleServiceOptions {
  readonly dir: string
  /** 启停状态文件（记录被用户停用的模块 id）。 */
  readonly stateFile: string
  readonly logger: Logger
  /** 热重载防抖时间，测试可以调小。 */
  readonly debounceMs?: number
}

/** 模块相关错误：主进程据此返回稳定错误码，渲染层不会拿到内部路径。 */
export type ModuleErrorCode = 'not_found' | 'forbidden'

export class ModuleError extends Error {
  readonly code: ModuleErrorCode

  constructor(code: ModuleErrorCode, message: string) {
    super(message)
    this.name = 'ModuleError'
    this.code = code
  }
}

export interface ModuleService {
  /** 扫描模块目录，返回按 id 排序的描述。 */
  scan(): Promise<ModuleDescriptor[]>
  /** 启用/停用并持久化，返回最新扫描结果。 */
  setEnabled(id: string, enabled: boolean): Promise<ModuleDescriptor[]>
  /** 监听目录变化（热重载）；返回取消函数。 */
  watch(onChange: (modules: ModuleDescriptor[]) => void): () => void
}

interface ModuleStateDocument {
  version: 1
  disabled: string[]
}

const STATE_VERSION = 1

function isStateDocument(value: unknown): value is ModuleStateDocument {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as { version?: unknown; disabled?: unknown }
  return (
    candidate.version === STATE_VERSION &&
    Array.isArray(candidate.disabled) &&
    candidate.disabled.every((item) => typeof item === 'string')
  )
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function createModuleService(options: ModuleServiceOptions): ModuleService {
  const { dir, stateFile, logger } = options
  const debounceMs = options.debounceMs ?? 300

  const readDisabled = async (): Promise<Set<string>> => {
    const read = await readJsonFile(stateFile)
    if (read.status === 'ok' && isStateDocument(read.value)) return new Set(read.value.disabled)
    return new Set()
  }

  const writeDisabled = async (disabled: Set<string>): Promise<void> => {
    const document: ModuleStateDocument = {
      version: STATE_VERSION,
      disabled: [...disabled].sort(),
    }
    await writeJsonAtomic(stateFile, document)
  }

  /** 扫描一个模块目录；任何异常都转换成 invalid 记录，不向上抛。 */
  const scanOne = async (
    folder: string,
    disabled: Set<string>,
  ): Promise<ModuleDescriptor> => {
    const base: ModuleDescriptor = {
      id: folder,
      version: '0.0.0',
      name: { zh: folder },
      workbenchApiVersion: '?',
      entry: 'client.js',
      permissions: [],
      pages: [],
      commands: [],
      icon: 'grid',
      status: 'invalid',
      enabled: false,
      folder,
    }

    const manifestPath = join(dir, folder, 'manifest.json')
    let text: string
    try {
      text = await readFile(manifestPath, 'utf8')
    } catch {
      return { ...base, error: '缺少 manifest.json' }
    }

    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch (error) {
      return { ...base, error: `manifest.json 不是合法 JSON：${messageOf(error)}` }
    }

    const parsed = moduleManifestSchema.safeParse(raw)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      const detail = issue === undefined ? '结构不符合 WAPI v1' : `${issue.path.join('.') || 'manifest'}：${issue.message}`
      return { ...base, error: `清单校验失败（${detail}）` }
    }

    const manifest = parsed.data
    const normalized = normalizeManifest(manifest)
    const descriptor: ModuleDescriptor = {
      ...base,
      id: manifest.id,
      version: manifest.version,
      name: manifest.name,
      workbenchApiVersion: manifest.workbenchApiVersion,
      entry: normalized.entry,
      permissions: normalized.permissions,
      pages: normalized.pages,
      commands: normalized.commands,
      icon: normalized.icon,
      enabled: !disabled.has(manifest.id),
    }

    if (manifest.description !== undefined) descriptor.description = manifest.description

    if (!isCompatibleApiVersion(manifest.workbenchApiVersion)) {
      return {
        ...descriptor,
        status: 'incompatible',
        enabled: false,
        error: `需要 WAPI ${manifest.workbenchApiVersion}，当前工作台提供 WAPI 1.x`,
      }
    }

    const entryPath = join(dir, folder, normalized.entry)
    try {
      const info = await stat(entryPath)
      if (!info.isFile()) return { ...descriptor, status: 'invalid', enabled: false, error: `入口不是文件：${normalized.entry}` }
    } catch {
      return { ...descriptor, status: 'invalid', enabled: false, error: `入口文件不存在：${normalized.entry}` }
    }

    return { ...descriptor, status: 'ready' }
  }

  const scan = async (): Promise<ModuleDescriptor[]> => {
    let folders: string[]
    try {
      const entries = await readdir(dir, { withFileTypes: true })
      folders = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'ENOENT') logger.warn('扫描模块目录失败', { dir, error: messageOf(error) })
      return []
    }

    const disabled = await readDisabled()
    const modules: ModuleDescriptor[] = []
    const seen = new Set<string>()

    for (const folder of folders.sort()) {
      const descriptor = await scanOne(folder, disabled)
      if (seen.has(descriptor.id)) {
        modules.push({ ...descriptor, status: 'invalid', enabled: false, error: `模块 id 重复：${descriptor.id}` })
        continue
      }
      seen.add(descriptor.id)
      modules.push(descriptor)
    }

    return modules.sort((a, b) => a.id.localeCompare(b.id))
  }

  return {
    scan,

    async setEnabled(id, enabled) {
      const disabled = await readDisabled()
      if (enabled) disabled.delete(id)
      else disabled.add(id)
      await writeDisabled(disabled)
      logger.info('模块启停状态已保存', { id, enabled })
      return scan()
    },

    watch(onChange) {
      let timer: NodeJS.Timeout | null = null
      let watcher: FSWatcher | null = null
      try {
        watcher = watchFs(dir, { recursive: true }, () => {
          if (timer !== null) clearTimeout(timer)
          timer = setTimeout(() => {
            timer = null
            void scan()
              .then(onChange)
              .catch((error: unknown) => logger.warn('热重载扫描失败', { error: messageOf(error) }))
          }, debounceMs)
        })
        watcher.on('error', (error) => logger.warn('模块目录监听失败', { error: messageOf(error) }))
      } catch (error) {
        logger.warn('无法监听模块目录', { dir, error: messageOf(error) })
      }

      return () => {
        if (timer !== null) clearTimeout(timer)
        timer = null
        watcher?.close()
        watcher = null
      }
    },
  }
}
