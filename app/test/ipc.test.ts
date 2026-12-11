import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildIpcHandlers, createAppContext } from '@core/context'
import type { IpcDispatcher } from '@core/ipc/dispatch'
import { createIpcDispatcher } from '@core/ipc/dispatch'
import { IPC_ERROR_CODES, type IpcResponse, type RuntimeInfo, type SystemInfo } from '@shared/ipc'
import type { LibraryDocument } from '@shared/library'

/**
 * IPC 端到端测试。
 *
 * 这条路径与渲染进程实际调用完全一致：分发器 → 处理器 → 服务 → 磁盘。
 * 唯一被替换掉的是 Electron 提供的运行环境信息。
 */

const RUNTIME: RuntimeInfo = {
  appVersion: '0.1.0-test',
  electron: '45.7.0',
  chrome: '140.0.0',
  node: '24.0.0',
  platform: 'win32',
  arch: 'x64',
  packaged: false,
}

let directory: string

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'sw-ipc-'))
})

afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

async function setup(): Promise<IpcDispatcher> {
  const context = await createAppContext(directory, { mirrorConsole: false })
  return createIpcDispatcher(buildIpcHandlers(context, RUNTIME), context.logger)
}

describe('IPC 链路', () => {
  it('system:info 返回运行环境与数据路径', async () => {
    const dispatch = await setup()
    const response = (await dispatch('system:info', undefined)) as IpcResponse<SystemInfo>

    expect(response.ok).toBe(true)
    if (!response.ok) return
    expect(response.value.appVersion).toBe('0.1.0-test')
    expect(response.value.dataDir).toBe(directory)
    expect(response.value.logFile).toContain('main.log')
  })

  it('settings:update 会真正落盘', async () => {
    const dispatch = await setup()

    const response = await dispatch('settings:update', { theme: 'dark' })
    expect(response.ok).toBe(true)

    const onDisk = JSON.parse(await readFile(join(directory, 'settings.json'), 'utf8')) as {
      theme: string
    }
    expect(onDisk.theme).toBe('dark')
  })

  it('入参不合法时返回 invalid_input 而不是抛异常', async () => {
    const dispatch = await setup()

    const response = await dispatch('settings:update', { theme: 'neon' })
    expect(response.ok).toBe(false)
    if (response.ok) return
    expect(response.error.code).toBe(IPC_ERROR_CODES.invalidInput)
  })

  it('存储写入后可以原样读回', async () => {
    const dispatch = await setup()
    const payload = { list: [1, 2, 3], nested: { ok: true } }

    const written = await dispatch('storage:set', { namespace: 'e2e', key: 'k', value: payload })
    expect(written.ok).toBe(true)

    const read = (await dispatch('storage:get', { namespace: 'e2e', key: 'k' })) as IpcResponse<{
      value: unknown
    }>
    expect(read.ok).toBe(true)
    if (!read.ok) return
    expect(read.value.value).toEqual(payload)
  })

  it('未定义的通道返回 unknown_channel', async () => {
    const dispatch = await setup()
    const response = await dispatch('nope:nothing', undefined)

    expect(response.ok).toBe(false)
    if (response.ok) return
    expect(response.error.code).toBe(IPC_ERROR_CODES.unknownChannel)
  })

  it('路径穿越命名空间被契约层拦下', async () => {
    const dispatch = await setup()
    const response = await dispatch('storage:get', { namespace: '../escape', key: 'k' })

    expect(response.ok).toBe(false)
    if (response.ok) return
    expect(response.error.code).toBe(IPC_ERROR_CODES.invalidInput)
  })

  it('模块存储按清单权限收口，未声明的能力被拒绝', async () => {
    const demoDir = join(directory, 'modules', 'demo')
    await mkdir(demoDir, { recursive: true })
    await writeFile(
      join(demoDir, 'manifest.json'),
      JSON.stringify({
        id: 'demo',
        version: '1.0.0',
        name: { zh: '示例模块' },
        workbenchApiVersion: '1.0',
        permissions: ['storage'],
      }),
      'utf8',
    )
    await writeFile(join(demoDir, 'client.js'), 'export function activate() {}\n', 'utf8')

    const deniedDir = join(directory, 'modules', 'no-storage')
    await mkdir(deniedDir, { recursive: true })
    await writeFile(
      join(deniedDir, 'manifest.json'),
      JSON.stringify({
        id: 'no-storage',
        version: '1.0.0',
        name: { zh: '无权限模块' },
        workbenchApiVersion: '1.0',
        permissions: [],
      }),
      'utf8',
    )
    await writeFile(join(deniedDir, 'client.js'), 'export function activate() {}\n', 'utf8')

    const dispatch = await setup()

    const listed = (await dispatch('modules:list', undefined)) as IpcResponse<{
      modules: Array<{ id: string; status: string }>
    }>
    expect(listed.ok).toBe(true)
    if (!listed.ok) return
    expect(listed.value.modules.map((item) => item.id)).toEqual(['demo', 'no-storage'])

    const written = await dispatch('modules:storage:set', { id: 'demo', key: 'k', value: { n: 1 } })
    expect(written.ok).toBe(true)

    const read = (await dispatch('modules:storage:get', { id: 'demo', key: 'k' })) as IpcResponse<{
      value: unknown
    }>
    expect(read.ok && read.value.value).toEqual({ n: 1 })

    const forbidden = await dispatch('modules:storage:get', { id: 'no-storage', key: 'k' })
    expect(forbidden.ok).toBe(false)
    if (forbidden.ok) return
    expect(forbidden.error.code).toBe(IPC_ERROR_CODES.moduleForbidden)

    const missing = await dispatch('modules:storage:get', { id: 'ghost', key: 'k' })
    expect(missing.ok).toBe(false)
    if (missing.ok) return
    expect(missing.error.code).toBe(IPC_ERROR_CODES.moduleNotFound)
  })

  it('资料通道：笔记增删改查与错误码', async () => {
    const dispatch = await setup()

    const created = (await dispatch('library:note:create', {
      title: '测试笔记',
      body: '正文',
      tags: ['C++'],
    })) as IpcResponse<{ document: LibraryDocument }>
    expect(created.ok).toBe(true)
    if (!created.ok) return
    const note = created.value.document.notes[0]
    expect(note?.title).toBe('测试笔记')
    if (note === undefined) return

    const updated = (await dispatch('library:note:update', {
      id: note.id,
      title: '改过的标题',
    })) as IpcResponse<{ document: LibraryDocument }>
    expect(updated.ok && updated.value.document.notes[0]?.title).toBe('改过的标题')

    const fetched = (await dispatch('library:get', undefined)) as IpcResponse<{ document: LibraryDocument }>
    expect(fetched.ok && fetched.value.document.notes).toHaveLength(1)

    const detail = await dispatch('library:note:get', { id: note.id })
    expect(detail.ok).toBe(true)
    if (detail.ok) {
      expect((detail.value as { note: { body: string } }).note.body).toBe('正文')
    }

    const searched = await dispatch('library:note:search', { keyword: '正文' })
    expect(searched.ok).toBe(true)
    if (searched.ok) {
      expect((searched.value as { ids: string[] }).ids).toEqual([note.id])
    }

    const deleted = await dispatch('library:note:delete', { id: note.id })
    expect(deleted.ok).toBe(true)

    const missing = await dispatch('library:note:delete', { id: note.id })
    expect(missing.ok).toBe(false)
    if (missing.ok) return
    expect(missing.error.code).toBe(IPC_ERROR_CODES.libraryNotFound)
  })

  it('资料通道：链接可以更新并校验入参', async () => {
    const dispatch = await setup()

    const added = (await dispatch('library:link:add', {
      title: '文档',
      url: 'https://example.com/docs',
      tags: ['学习'],
    })) as IpcResponse<{ document: LibraryDocument }>
    expect(added.ok).toBe(true)
    if (!added.ok) return
    const link = added.value.document.links[0]
    if (link === undefined) return

    const updated = (await dispatch('library:link:update', {
      id: link.id,
      title: '新文档',
      url: 'https://example.com/new',
      tags: ['学习', '常用'],
    })) as IpcResponse<{ document: LibraryDocument }>
    expect(updated.ok).toBe(true)
    if (!updated.ok) return
    expect(updated.value.document.links[0]).toMatchObject({
      title: '新文档',
      url: 'https://example.com/new',
      tags: ['学习', '常用'],
    })

    const invalid = await dispatch('library:link:update', { id: link.id, url: 'ftp://nope' })
    expect(invalid.ok).toBe(false)
    if (invalid.ok) return
    expect(invalid.error.code).toBe(IPC_ERROR_CODES.invalidInput)

    const missing = await dispatch('library:link:update', {
      id: '9f1c2c1e-1111-4a2b-8c3d-0000000000ff',
      title: '不存在',
    })
    expect(missing.ok).toBe(false)
    if (missing.ok) return
    expect(missing.error.code).toBe(IPC_ERROR_CODES.libraryNotFound)
  })
})
