import { z } from 'zod'
import { readJsonFile, writeJsonAtomic } from './atomic-file'
import type { Logger } from './logger'

/**
 * 窗口位置与尺寸的持久化。
 *
 * 只做「存」与「取」，不依赖 Electron 类型，方便单测；
 * 边界修正（越界、超出显示器）留给创建窗口的一方。
 */

export const windowBoundsSchema = z.object({
  width: z.number().int().min(800).max(8192),
  height: z.number().int().min(600).max(8192),
  x: z.number().int().min(-32000).max(32000).optional(),
  y: z.number().int().min(-32000).max(32000).optional(),
  maximized: z.boolean(),
})

export type WindowBounds = z.infer<typeof windowBoundsSchema>

export const DEFAULT_WINDOW_BOUNDS: WindowBounds = {
  width: 1280,
  height: 820,
  maximized: false,
}

export interface WindowStateStore {
  load(): Promise<WindowBounds>
  save(bounds: WindowBounds): Promise<void>
}

export interface WindowStateStoreOptions {
  readonly file: string
  readonly logger: Logger
}

export function createWindowStateStore(options: WindowStateStoreOptions): WindowStateStore {
  const { file, logger } = options

  return {
    async load() {
      const read = await readJsonFile(file)
      if (read.status !== 'ok') return { ...DEFAULT_WINDOW_BOUNDS }
      const parsed = windowBoundsSchema.safeParse(read.value)
      if (!parsed.success) {
        logger.warn('窗口状态无效，使用默认尺寸')
        return { ...DEFAULT_WINDOW_BOUNDS }
      }
      return parsed.data
    },

    async save(bounds) {
      try {
        await writeJsonAtomic(file, bounds)
      } catch (error) {
        logger.warn('保存窗口状态失败', { error: String(error) })
      }
    },
  }
}
