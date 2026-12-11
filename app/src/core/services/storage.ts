import { join } from 'node:path'
import { NAMESPACE_PATTERN } from '@shared/ipc'
import { backupFile, readJsonFile, writeJsonAtomic } from './atomic-file'
import type { Logger } from './logger'

/**
 * 模块命名空间存储。
 *
 * 每个命名空间一个 JSON 文件（`<storage>/<namespace>.json`），
 * 命名空间由 IPC 契约正则约束，天然阻止 `../` 之类的路径穿越。
 * 同一命名空间的写入串行化，避免并发覆盖。
 */

/** 单命名空间文件上限。 */
const MAX_NAMESPACE_BYTES = 1024 * 1024

export type StorageErrorCode = 'invalid_namespace' | 'too_large'

export class StorageError extends Error {
  readonly code: StorageErrorCode

  constructor(code: StorageErrorCode, message: string) {
    super(message)
    this.name = 'StorageError'
    this.code = code
  }
}

export interface StorageService {
  get(namespace: string, key: string): Promise<unknown>
  set(namespace: string, key: string, value: unknown): Promise<void>
  list(namespace: string): Promise<string[]>
  delete(namespace: string, key: string): Promise<boolean>
}

interface NamespaceDocument {
  version: 1
  entries: Record<string, unknown>
}

function isNamespaceDocument(value: unknown): value is NamespaceDocument {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as { version?: unknown; entries?: unknown }
  return (
    candidate.version === 1 &&
    typeof candidate.entries === 'object' &&
    candidate.entries !== null &&
    !Array.isArray(candidate.entries)
  )
}

export interface StorageServiceOptions {
  readonly dir: string
  readonly logger: Logger
}

export function createStorageService(options: StorageServiceOptions): StorageService {
  const { dir, logger } = options
  /** 每个命名空间一条写入队列：读-改-写必须串行。 */
  const queues = new Map<string, Promise<void>>()

  const fileOf = (namespace: string): string => join(dir, `${namespace}.json`)

  const assertNamespace = (namespace: string): void => {
    if (!NAMESPACE_PATTERN.test(namespace)) {
      throw new StorageError('invalid_namespace', `命名空间不合法：${namespace}`)
    }
  }

  const readDocument = async (namespace: string): Promise<NamespaceDocument> => {
    const read = await readJsonFile(fileOf(namespace))
    if (read.status === 'ok' && isNamespaceDocument(read.value)) return read.value

    if (read.status === 'ok') {
      const backup = await backupFile(fileOf(namespace), `corrupt-${Date.now()}.json`)
      logger.warn('存储文件结构异常，已留档并重建', { namespace, backup })
    } else if (read.status === 'invalid') {
      const backup = await backupFile(fileOf(namespace), `corrupt-${Date.now()}.json`)
      logger.warn('存储文件无法解析，已留档并重建', { namespace, backup })
    }
    return { version: 1, entries: {} }
  }

  const enqueue = <T>(namespace: string, task: () => Promise<T>): Promise<T> => {
    const previous = queues.get(namespace) ?? Promise.resolve()
    const result = previous.then(task, task)
    queues.set(
      namespace,
      result.then(
        () => undefined,
        () => undefined,
      ),
    )
    return result
  }

  return {
    // 三个方法都声明为 async：参数不合法时以 rejected Promise 返回，
    // 调用方不会遇到「有时同步抛、有时异步拒」的两套错误路径。
    async get(namespace, key) {
      assertNamespace(namespace)
      return enqueue(namespace, async () => (await readDocument(namespace)).entries[key])
    },

    async set(namespace, key, value) {
      assertNamespace(namespace)
      return enqueue(namespace, async () => {
        const document = await readDocument(namespace)
        document.entries[key] = value
        const text = `${JSON.stringify(document, null, 2)}\n`
        if (Buffer.byteLength(text, 'utf8') > MAX_NAMESPACE_BYTES) {
          throw new StorageError('too_large', `命名空间 ${namespace} 超过 ${MAX_NAMESPACE_BYTES} 字节上限`)
        }
        await writeJsonAtomic(fileOf(namespace), document)
      })
    },

    async list(namespace) {
      assertNamespace(namespace)
      return enqueue(namespace, async () => Object.keys((await readDocument(namespace)).entries))
    },

    async delete(namespace, key) {
      assertNamespace(namespace)
      return enqueue(namespace, async () => {
        const document = await readDocument(namespace)
        if (!(key in document.entries)) return false
        delete document.entries[key]
        await writeJsonAtomic(fileOf(namespace), document)
        return true
      })
    },
  }
}
