import {
  createDefaultSettings,
  mergeSettings,
  settingsSchema,
  type Settings,
  type SettingsPatch,
} from '@shared/settings'
import { backupFile, readJsonFile, writeJsonAtomic } from './atomic-file'
import type { Logger } from './logger'

/**
 * 设置服务。
 *
 * 约定：
 * - 读：磁盘内容优先；损坏则留档并回落默认值，绝不因坏文件启动失败。
 * - 写：先校验、再原子落盘、最后才更新内存并广播，写失败不会留下半更新的状态。
 */

export interface SettingsService {
  /** 首次初始化，返回当前设置。 */
  init(): Promise<Settings>
  /** 读取当前设置；未初始化时抛错。 */
  get(): Settings
  /** 合并局部更新并持久化。 */
  update(patch: SettingsPatch): Promise<Settings>
  /** 订阅变更，返回取消订阅函数。 */
  onChange(listener: (next: Settings) => void): () => void
}

export interface SettingsServiceOptions {
  readonly file: string
  readonly logger: Logger
}

export function createSettingsService(options: SettingsServiceOptions): SettingsService {
  const { file, logger } = options
  let current: Settings | null = null
  const listeners = new Set<(next: Settings) => void>()

  const emit = (next: Settings): void => {
    for (const listener of listeners) {
      try {
        listener(next)
      } catch (error) {
        logger.warn('设置变更订阅者抛错', { error: String(error) })
      }
    }
  }

  const requireCurrent = (): Settings => {
    if (current === null) throw new Error('设置服务尚未初始化')
    return current
  }

  return {
    async init() {
      const read = await readJsonFile(file)

      if (read.status === 'missing') {
        const defaults = createDefaultSettings()
        await writeJsonAtomic(file, defaults)
        current = defaults
        logger.info('已创建设置文件', { file })
        return defaults
      }

      if (read.status === 'ok') {
        const full = settingsSchema.safeParse(read.value)
        if (full.success) {
          current = full.data
          logger.info('已读取设置', { theme: full.data.theme })
          return full.data
        }
      }

      // 内容不合法：留档后回落默认值，保证应用可用
      const backup = await backupFile(file, `invalid-${Date.now()}.json`)
      const defaults = createDefaultSettings()
      await writeJsonAtomic(file, defaults)
      current = defaults
      logger.warn('设置内容无效，已恢复默认值', { backup })
      return defaults
    },

    get() {
      return requireCurrent()
    },

    async update(patch) {
      const merged = settingsSchema.parse(mergeSettings(requireCurrent(), patch))
      await writeJsonAtomic(file, merged)
      current = merged
      emit(merged)
      return merged
    },

    onChange(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
