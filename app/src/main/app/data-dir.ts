import { mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import { app } from 'electron'
import { DATA_DIR_ENV } from '@shared/constants'

/**
 * 数据目录解析。
 *
 * 需求：所有数据默认放在打包目录里（程序目录的 `data/`），同时允许用户自定义。
 * 优先级（从高到低）：
 *   1. 环境变量 STUDY_WORKBENCH_HOME（便携/测试用）
 *   2. 命令行 `--user-data-dir=<dir>`（显式指定）
 *   3. 程序目录的 `data-dir.json`（设置页「更改…」写入）
 *   4. 打包版：程序目录的 `data/`；开发版：仓库根 `.data/`
 *   5. 以上目录不可写时回退 Electron 默认 userData（%APPDATA%）
 *
 * 注意：必须在 app ready 之前调用 `app.setPath('userData', ...)`，
 * 这样 Chromium 的缓存、localStorage、登录态也落在同一个数据目录里。
 */

export const DATA_DIR_CONFIG_FILE = 'data-dir.json'

export type DataDirSource = 'env' | 'cli' | 'config' | 'portable' | 'development' | 'fallback'

export interface ResolvedDataDir {
  readonly dir: string
  readonly source: DataDirSource
  /** Chromium 自己的数据目录：打包版放在 data/runtime，避免和应用数据混在一起。 */
  readonly runtimeDir: string
}

function programDir(): string {
  return app.isPackaged ? dirname(app.getPath('exe')) : app.getAppPath()
}

/** 用户自定义数据目录的引导配置文件（放在程序目录根）。 */
export function dataDirConfigPath(): string {
  return join(programDir(), DATA_DIR_CONFIG_FILE)
}

/** 目录可写性探测：创建目录 + 写一个临时文件。 */
function canWrite(dir: string): boolean {
  try {
    mkdirSync(dir, { recursive: true })
    const probe = join(dir, `.write-probe-${process.pid}`)
    writeFileSync(probe, 'ok', 'utf8')
    unlinkSync(probe)
    return true
  } catch {
    return false
  }
}

function readConfiguredDir(): string | null {
  try {
    const raw = readFileSync(dataDirConfigPath(), 'utf8')
    const parsed = JSON.parse(raw) as { dataDir?: unknown }
    if (typeof parsed.dataDir !== 'string' || parsed.dataDir.trim() === '') return null
    const value = parsed.dataDir.trim()
    return isAbsolute(value) ? value : join(programDir(), value)
  } catch {
    return null
  }
}

export function resolveDataDirectory(): ResolvedDataDir {
  const envDir = (process.env[DATA_DIR_ENV] ?? '').trim()
  if (envDir !== '') {
    return { dir: envDir, source: 'env', runtimeDir: app.isPackaged ? join(envDir, 'runtime') : envDir }
  }

  const cliDir = (app.commandLine.getSwitchValue('user-data-dir') ?? '').trim()
  if (cliDir !== '') {
    return { dir: cliDir, source: 'cli', runtimeDir: app.isPackaged ? join(cliDir, 'runtime') : cliDir }
  }

  const configured = readConfiguredDir()
  if (configured !== null) {
    return {
      dir: configured,
      source: 'config',
      runtimeDir: app.isPackaged ? join(configured, 'runtime') : configured,
    }
  }

  const preferred = app.isPackaged
    ? join(programDir(), 'data')
    : join(app.getAppPath(), '..', '.data')
  if (canWrite(preferred)) {
    return {
      dir: preferred,
      source: app.isPackaged ? 'portable' : 'development',
      runtimeDir: app.isPackaged ? join(preferred, 'runtime') : preferred,
    }
  }

  const fallback = app.getPath('userData')
  return { dir: fallback, source: 'fallback', runtimeDir: fallback }
}

/** 写入自定义数据目录（设置页「更改…」调用；重启后生效）。 */
export function saveDataDirConfig(dir: string): void {
  writeFileSync(dataDirConfigPath(), `${JSON.stringify({ dataDir: dir }, null, 2)}\n`, 'utf8')
}

/** 删除自定义配置，回到默认数据目录（重启后生效）。 */
export function resetDataDirConfig(): void {
  rmSync(dataDirConfigPath(), { force: true })
}
