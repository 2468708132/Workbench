import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createLogger } from '@core/services/logger'
import { createModuleService, type ModuleService } from '@core/services/modules'

/**
 * 模块扫描与启停状态测试。
 *
 * 覆盖「坏模块不阻塞启动」这条核心原则：任何目录问题都应该变成
 * 一条 invalid 记录，而不是抛异常。
 */

let base: string
let modulesDir: string
let stateFile: string
let service: ModuleService

function validManifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'demo',
    version: '1.0.0',
    name: { zh: '示例模块', en: 'Demo' },
    workbenchApiVersion: '1.0',
    permissions: ['storage'],
    pages: [{ id: 'home', title: '首页', order: 10 }],
    ...overrides,
  }
}

async function writeModule(
  folder: string,
  manifest: Record<string, unknown> | string,
  options: { entry?: string; writeEntry?: boolean } = {},
): Promise<void> {
  const dir = join(modulesDir, folder)
  await mkdir(dir, { recursive: true })
  await writeFile(
    join(dir, 'manifest.json'),
    typeof manifest === 'string' ? manifest : JSON.stringify(manifest),
    'utf8',
  )
  const entry = options.entry ?? (typeof manifest === 'object' ? ((manifest['entry'] as string) ?? 'client.js') : 'client.js')
  if (options.writeEntry !== false) {
    await writeFile(join(dir, entry), 'export function activate() {}\n', 'utf8')
  }
}

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'sw-modules-'))
  modulesDir = join(base, 'modules')
  stateFile = join(base, 'modules-state.json')
  await mkdir(modulesDir, { recursive: true })
  service = createModuleService({
    dir: modulesDir,
    stateFile,
    logger: createLogger({ file: join(base, 'test.log'), mirrorConsole: false }),
  })
})

afterEach(async () => {
  await rm(base, { recursive: true, force: true })
})

describe('模块扫描', () => {
  it('扫描合法模块并补全缺省字段', async () => {
    await writeModule('demo', validManifest())

    const modules = await service.scan()

    expect(modules).toHaveLength(1)
    const [demo] = modules
    expect(demo?.status).toBe('ready')
    expect(demo?.enabled).toBe(true)
    expect(demo?.entry).toBe('client.js')
    expect(demo?.icon).toBe('grid')
    expect(demo?.permissions).toEqual(['storage'])
    expect(demo?.pages[0]?.title).toBe('首页')
  })

  it('缺少 manifest 的目录变成 invalid 记录，不影响其他模块', async () => {
    await mkdir(join(modulesDir, 'broken'))
    await writeModule('demo', validManifest({ id: 'demo2' }))

    const modules = await service.scan()

    expect(modules).toHaveLength(2)
    const broken = modules.find((item) => item.folder === 'broken')
    expect(broken?.status).toBe('invalid')
    expect(broken?.error).toContain('缺少 manifest.json')
    expect(modules.find((item) => item.id === 'demo2')?.status).toBe('ready')
  })

  it('manifest 不是合法 JSON 时给出可读原因', async () => {
    await writeModule('bad-json', '{ not json')

    const [module] = await service.scan()

    expect(module?.status).toBe('invalid')
    expect(module?.error).toContain('不是合法 JSON')
  })

  it('清单字段不合法时指出字段名', async () => {
    await writeModule('bad-field', validManifest({ id: 'Bad Id' }))

    const [module] = await service.scan()

    expect(module?.status).toBe('invalid')
    expect(module?.error).toContain('清单校验失败')
  })

  it('入口文件不存在时标记为 invalid', async () => {
    await writeModule('no-entry', validManifest({ id: 'no-entry' }), { writeEntry: false })

    const [module] = await service.scan()

    expect(module?.status).toBe('invalid')
    expect(module?.error).toContain('入口文件不存在')
  })

  it('WAPI 主版本不一致时拒绝加载', async () => {
    await writeModule('future', validManifest({ id: 'future', workbenchApiVersion: '2.0' }))

    const [module] = await service.scan()

    expect(module?.status).toBe('incompatible')
    expect(module?.enabled).toBe(false)
    expect(module?.error).toContain('2.0')
  })

  it('重复 id 的模块被标记为异常', async () => {
    await writeModule('one', validManifest({ id: 'dup' }))
    await writeModule('two', validManifest({ id: 'dup' }))

    const modules = await service.scan()
    const duplicates = modules.filter((item) => item.id === 'dup')

    expect(duplicates).toHaveLength(2)
    expect(duplicates.filter((item) => item.status === 'invalid')).toHaveLength(1)
  })

  it('停用状态落盘，重扫后仍然生效', async () => {
    await writeModule('demo', validManifest())

    const afterDisable = await service.setEnabled('demo', false)
    expect(afterDisable[0]?.enabled).toBe(false)

    const state = JSON.parse(await readFile(stateFile, 'utf8')) as { disabled: string[] }
    expect(state.disabled).toEqual(['demo'])

    const rescanned = await service.scan()
    expect(rescanned[0]?.enabled).toBe(false)

    const afterEnable = await service.setEnabled('demo', true)
    expect(afterEnable[0]?.enabled).toBe(true)
  })
})
