import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createLogger } from '@core/services/logger'
import { createSettingsService } from '@core/services/settings'
import { SETTINGS_SCHEMA_VERSION } from '@shared/constants'
import { SIDEBAR_WIDTH_DEFAULT } from '@shared/settings'

let directory: string
let file: string

function createService(): ReturnType<typeof createSettingsService> {
  return createSettingsService({
    file,
    logger: createLogger({ file: join(directory, 'test.log') }),
  })
}

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'sw-settings-'))
  file = join(directory, 'settings.json')
})

afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

describe('设置服务', () => {
  it('文件不存在时写入默认值并返回', async () => {
    const service = createService()
    const settings = await service.init()

    expect(settings.version).toBe(SETTINGS_SCHEMA_VERSION)
    expect(settings.theme).toBe('system')

    const onDisk = JSON.parse(await readFile(file, 'utf8')) as { theme: string }
    expect(onDisk.theme).toBe('system')
  })

  it('更新后重新初始化能读回同一份设置', async () => {
    const first = createService()
    await first.init()
    await first.update({ theme: 'dark', ai: { enabled: true, dockWidth: 560 } })

    const second = createService()
    const reloaded = await second.init()

    expect(reloaded.theme).toBe('dark')
    expect(reloaded.ai.enabled).toBe(true)
    expect(reloaded.ai.dockWidth).toBe(560)
  })

  it('嵌套补丁只改命中字段，其余字段保持不变', async () => {
    const service = createService()
    await service.init()
    await service.update({ ai: { dockWidth: 560 } })

    const updated = await service.update({ ai: { enabled: true } })

    expect(updated.ai.enabled).toBe(true)
    expect(updated.ai.dockWidth).toBe(560)
    expect(updated.ai.presentation).toBe('dock')
  })

  it('内容损坏时留档并回落默认值', async () => {
    await writeFile(file, '{ not json', 'utf8')

    const service = createService()
    const settings = await service.init()

    expect(settings.theme).toBe('system')
    const files = await readdir(directory)
    expect(files.some((name) => name.includes('invalid-'))).toBe(true)
  })

  it('合法 JSON 但结构不符时同样回落默认值', async () => {
    await writeFile(file, JSON.stringify({ theme: 'neon', version: 1 }), 'utf8')

    const service = createService()
    const settings = await service.init()

    expect(settings.theme).toBe('system')
    const files = await readdir(directory)
    expect(files.some((name) => name.includes('invalid-'))).toBe(true)
  })

  it('写入不合法的值会被 schema 拦下，磁盘内容不变', async () => {
    const service = createService()
    await service.init()
    const before = await readFile(file, 'utf8')

    await expect(service.update({ theme: 'neon' as never })).rejects.toThrow()

    const after = await readFile(file, 'utf8')
    expect(after).toBe(before)
    expect(service.get().theme).toBe('system')
  })

  it('变更订阅者在更新后收到通知，取消订阅后不再收到', async () => {
    const service = createService()
    await service.init()

    const seen: string[] = []
    const unsubscribe = service.onChange((next) => seen.push(next.theme))

    await service.update({ theme: 'light' })
    unsubscribe()
    await service.update({ theme: 'dark' })

    expect(seen).toEqual(['light'])
  })

  it('旧设置文件缺少 layout 时补默认值，且可以写入新的左侧栏宽度', async () => {
    const legacy = {
      version: SETTINGS_SCHEMA_VERSION,
      theme: 'dark',
      ai: { enabled: true, url: 'https://example.com', presentation: 'dock', dockWidth: 440 },
      modules: { hotReload: true, showApiVersion: false },
      updatedAt: '2026-12-11T00:00:00.000Z',
    }
    await writeFile(file, JSON.stringify(legacy), 'utf8')

    const service = createService()
    const initial = await service.init()
    expect(initial.layout.sidebarWidth).toBe(SIDEBAR_WIDTH_DEFAULT)

    const updated = await service.update({ layout: { sidebarWidth: 280 } })
    expect(updated.layout.sidebarWidth).toBe(280)
    expect(updated.theme).toBe('dark')
  })
})
