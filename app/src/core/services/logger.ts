import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { dirname } from 'node:path'

/**
 * 轻量滚动日志。
 *
 * 设计取舍：日志量很小，同步追加换来实现简单与顺序确定；
 * 任何写入失败都被吞掉，日志问题绝不能影响主流程。
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

export interface Logger {
  debug(message: string, meta?: Record<string, unknown>): void
  info(message: string, meta?: Record<string, unknown>): void
  warn(message: string, meta?: Record<string, unknown>): void
  error(message: string, meta?: Record<string, unknown>): void
  /** 派生子 logger，输出带 `[父/子]` 前缀。 */
  scope(name: string): Logger
}

export interface LoggerOptions {
  /** 日志文件绝对路径。 */
  file: string
  /** 单文件阈值，超过后轮转为 `.bak`。默认 2 MiB。 */
  maxBytes?: number
  /** 低于该级别的日志直接丢弃。默认 info。 */
  level?: LogLevel
  /** 同时输出到控制台（开发时开启）。 */
  mirrorConsole?: boolean
}

const LEVEL_WEIGHT: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
}

export function createLogger(options: LoggerOptions): Logger {
  const maxBytes = options.maxBytes ?? 2 * 1024 * 1024
  const minWeight = LEVEL_WEIGHT[options.level ?? 'info']
  const mirror = options.mirrorConsole ?? false
  let directoryReady = false

  const ensureDirectory = (): void => {
    if (directoryReady) return
    mkdirSync(dirname(options.file), { recursive: true })
    directoryReady = true
  }

  const rotateIfNeeded = (): void => {
    try {
      if (!existsSync(options.file)) return
      if (statSync(options.file).size < maxBytes) return
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      renameSync(options.file, `${options.file}.${stamp}.bak`)
    } catch {
      // 轮转失败不影响写入与主流程
    }
  }

  const write = (
    level: LogLevel,
    scope: string,
    message: string,
    meta?: Record<string, unknown>,
  ): void => {
    if (LEVEL_WEIGHT[level] < minWeight) return

    let line = `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)}`
    if (scope !== '') line += ` [${scope}]`
    line += ` ${message}`
    if (meta !== undefined) {
      try {
        line += ` ${JSON.stringify(meta)}`
      } catch {
        line += ' [meta 无法序列化]'
      }
    }

    if (mirror) {
      if (level === 'error') console.error(line)
      else if (level === 'warn') console.warn(line)
      else console.log(line)
    }

    try {
      ensureDirectory()
      rotateIfNeeded()
      appendFileSync(options.file, `${line}\n`, 'utf8')
    } catch {
      // 落盘失败时保持静默，避免日志反噬业务
    }
  }

  const build = (scope: string): Logger => ({
    debug: (message, meta) => write('debug', scope, message, meta),
    info: (message, meta) => write('info', scope, message, meta),
    warn: (message, meta) => write('warn', scope, message, meta),
    error: (message, meta) => write('error', scope, message, meta),
    scope: (name) => build(scope === '' ? name : `${scope}/${name}`),
  })

  return build('')
}
