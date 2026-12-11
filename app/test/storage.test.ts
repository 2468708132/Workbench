import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createLogger } from '@core/services/logger'
import { StorageError, createStorageService } from '@core/services/storage'

let directory: string

function createService(): ReturnType<typeof createStorageService> {
  return createStorageService({
    dir: directory,
    logger: createLogger({ file: join(directory, 'test.log') }),
  })
}

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'sw-storage-'))
})

afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

describe('存储服务', () => {
  it('写入后可以读回，并列出键名', async () => {
    const service = createService()
    await service.set('selfcheck', 'alpha', { value: 1 })
    await service.set('selfcheck', 'beta', [1, 2, 3])

    expect(await service.get('selfcheck', 'alpha')).toEqual({ value: 1 })
    expect(await service.get('selfcheck', 'beta')).toEqual([1, 2, 3])
    expect(await service.list('selfcheck')).toEqual(['alpha', 'beta'])
  })

  it('不存在的键返回 undefined', async () => {
    const service = createService()
    expect(await service.get('empty', 'missing')).toBeUndefined()
  })

  it('新实例能读到之前写入的数据', async () => {
    const first = createService()
    await first.set('persist', 'k', 'v')

    const second = createService()
    expect(await second.get('persist', 'k')).toBe('v')
  })

  it('拒绝路径穿越与非法命名空间', async () => {
    const service = createService()

    await expect(service.get('../escape', 'k')).rejects.toBeInstanceOf(StorageError)
    await expect(service.set('Bad Name', 'k', 1)).rejects.toBeInstanceOf(StorageError)
    await expect(service.list('..')).rejects.toBeInstanceOf(StorageError)
  })

  it('并发写入不会互相覆盖', async () => {
    const service = createService()
    await Promise.all([
      service.set('race', 'a', 1),
      service.set('race', 'b', 2),
      service.set('race', 'c', 3),
    ])

    const keys = await service.list('race')
    expect(keys).toEqual(['a', 'b', 'c'])
  })

  it('文件损坏时留档重建，不阻塞读写', async () => {
    await writeFile(join(directory, 'broken.json'), '{{{', 'utf8')
    const service = createService()

    expect(await service.list('broken')).toEqual([])
    await service.set('broken', 'k', 'v')
    expect(await service.get('broken', 'k')).toBe('v')

    const files = await readdir(directory)
    expect(files.some((name) => name.includes('corrupt-'))).toBe(true)
  })
})
