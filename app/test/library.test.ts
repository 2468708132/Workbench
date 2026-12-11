import { mkdtemp, mkdir, readdir, readFile, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createLogger } from '@core/services/logger'
import { LibraryError, createLibraryService, type LibraryService } from '@core/services/library'

/**
 * 资料服务测试：逐笔记文件、索引迁移、增删改查、搜索、附件与 Markdown 导出。
 */

let base: string
let file: string
let notesDir: string
let attachmentsDir: string

function createService(): LibraryService {
  return createLibraryService({
    file,
    notesDir,
    attachmentsDir,
    logger: createLogger({ file: join(base, 'test.log'), mirrorConsole: false }),
  })
}

function notePath(id: string): string {
  return join(notesDir, `${id}.md`)
}

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'sw-library-'))
  file = join(base, 'library', 'library.json')
  notesDir = join(base, 'library', 'notes')
  attachmentsDir = join(base, 'library', 'attachments')
})

afterEach(async () => {
  await rm(base, { recursive: true, force: true })
})

describe('资料服务', () => {
  it('每条笔记单独落盘，索引里不保存正文', async () => {
    const first = createService()
    const created = await first.createNote({
      title: '  标题  ',
      body: '正文内容',
      tags: [' C++ ', '算法', 'C++'],
    })

    const summary = created.notes[0]
    expect(summary?.title).toBe('标题')
    expect(summary?.tags).toEqual(['C++', '算法'])
    expect(summary).not.toHaveProperty('body')
    if (summary === undefined) return

    const text = await readFile(notePath(summary.id), 'utf8')
    expect(text.startsWith('---\n')).toBe(true)
    expect(text).toContain('"title": "标题"')
    expect(text.endsWith('---\n正文内容')).toBe(true)

    const indexText = await readFile(file, 'utf8')
    expect(indexText).toContain('"version": 2')
    expect(indexText).not.toContain('正文内容')

    const second = createService()
    const document = await second.get()
    expect(document.notes).toHaveLength(1)
    expect(document.notes[0]).not.toHaveProperty('body')

    const note = await second.getNote(summary.id)
    expect(note.title).toBe('标题')
    expect(note.body).toBe('正文内容')
    expect(note.tags).toEqual(['C++', '算法'])
  })

  it('更新与删除笔记只改单条文件', async () => {
    const service = createService()
    const created = await service.createNote({ title: '旧标题', body: '旧正文' })
    const id = created.notes[0]?.id ?? ''

    const updated = await service.updateNote({ id, title: '新标题', body: '新正文', tags: ['读书'] })
    const summary = updated.notes[0]
    expect(summary?.title).toBe('新标题')
    expect(summary?.tags).toEqual(['读书'])
    expect(summary).not.toHaveProperty('body')
    expect(await readFile(notePath(id), 'utf8')).toContain('新正文')

    const note = await service.getNote(id)
    expect(note.title).toBe('新标题')
    expect(note.body).toBe('新正文')
    expect(note.updatedAt >= note.createdAt).toBe(true)

    const deleted = await service.deleteNote(id)
    expect(deleted.notes).toHaveLength(0)
    await expect(readFile(notePath(id), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(service.getNote(id)).rejects.toBeInstanceOf(LibraryError)
    await expect(service.deleteNote(id)).rejects.toBeInstanceOf(LibraryError)
  })

  it('正文可以超过旧版的单文档上限', async () => {
    const service = createService()
    const body = 'A'.repeat(250_000)
    const created = await service.createNote({ title: '长笔记', body })
    const id = created.notes[0]?.id ?? ''
    const note = await service.getNote(id)
    expect(note.body).toHaveLength(body.length)
  })

  it('空笔记文件也可以正常读回', async () => {
    const service = createService()
    const created = await service.createNote({ title: '空笔记' })
    const id = created.notes[0]?.id ?? ''
    expect((await service.getNote(id)).body).toBe('')
  })

  it('搜索覆盖标题、标签和正文', async () => {
    const service = createService()
    const first = await service.createNote({
      title: '指针小结',
      body: '先把图画出，再看引用。',
      tags: ['C++', '基础'],
    })
    const second = await service.createNote({
      title: 'TCP 状态',
      body: '连接建立后进入 ESTABLISHED。',
      tags: ['网络'],
    })
    const firstId = first.notes[0]?.id ?? ''
    const secondId = second.notes[0]?.id ?? ''

    expect(await service.searchNotes('指针')).toEqual([firstId])
    expect(await service.searchNotes('ESTABLISHED')).toEqual([secondId])
    expect(await service.searchNotes('基础')).toEqual([firstId])
    expect(await service.searchNotes('图画出')).toEqual([firstId])
    expect(await service.searchNotes('   ')).toEqual([])
  })

  it('旧版单文档在启动时迁移为逐笔记文件', async () => {
    const legacyId = '9f1c2c1e-1111-4a2b-8c3d-000000000031'
    await mkdir(join(base, 'library'), { recursive: true })
    await writeFile(
      file,
      JSON.stringify({
        version: 1,
        notes: [
          {
            id: legacyId,
            title: '旧笔记',
            body: '旧版正文',
            tags: ['迁移'],
            createdAt: '2026-12-11T00:00:00.000Z',
            updatedAt: '2026-12-11T00:00:00.000Z',
          },
        ],
        links: [],
        attachments: [],
      }),
      'utf8',
    )

    const service = createService()
    const document = await service.get()

    expect(document.version).toBe(2)
    expect(document.notes[0]).not.toHaveProperty('body')
    expect(document.notes[0]?.title).toBe('旧笔记')
    expect(await readFile(notePath(legacyId), 'utf8')).toContain('旧版正文')
    expect((await service.getNote(legacyId)).body).toBe('旧版正文')

    const index = JSON.parse(await readFile(file, 'utf8')) as { version: number }
    expect(index.version).toBe(2)
    const files = await readdir(join(base, 'library'))
    expect(files).toContain('library.json.v1-backup.json')
  })

  it('索引丢失时可以从笔记文件重建', async () => {
    const service = createService()
    const created = await service.createNote({ title: '可恢复', body: '恢复正文', tags: ['备份'] })
    const id = created.notes[0]?.id ?? ''
    await unlink(file)

    const rebuilt = createService()
    const document = await rebuilt.get()
    expect(document.notes).toHaveLength(1)
    expect(document.notes[0]?.id).toBe(id)
    expect(document.notes[0]?.title).toBe('可恢复')
    expect((await rebuilt.getNote(id)).body).toBe('恢复正文')
  })

  it('资料索引损坏时留档并重建', async () => {
    await mkdir(join(base, 'library'), { recursive: true })
    await writeFile(file, '{ not json', 'utf8')

    const service = createService()
    const document = await service.get()

    expect(document.notes).toHaveLength(0)
    const files = await readdir(join(base, 'library'))
    expect(files.some((name) => name.includes('corrupt-'))).toBe(true)
  })

  it('链接可以增删与更新', async () => {
    const service = createService()
    const created = await service.addLink({ title: 'cppreference', url: 'https://zh.cppreference.com', tags: ['工具'] })
    expect(created.links).toHaveLength(1)
    expect(created.links[0]?.title).toBe('cppreference')

    const id = created.links[0]?.id ?? ''
    const updated = await service.updateLink({
      id,
      title: 'CPP 参考',
      url: 'https://en.cppreference.com',
      tags: ['工具', '参考'],
    })
    expect(updated.links[0]?.title).toBe('CPP 参考')
    expect(updated.links[0]?.url).toBe('https://en.cppreference.com')
    expect(updated.links[0]?.tags).toEqual(['工具', '参考'])

    const deleted = await service.deleteLink(id)
    expect(deleted.links).toHaveLength(0)

    await expect(service.updateLink({ id, title: '不存在' })).rejects.toBeInstanceOf(LibraryError)
  })

  it('附件导入会复制文件，删除时一并清理', async () => {
    const source = join(base, '笔记副本.txt')
    await writeFile(source, 'hello attachment', 'utf8')

    const service = createService()
    const imported = await service.importAttachment(source)
    const attachment = imported.attachments[0]

    expect(attachment?.name).toBe('笔记副本.txt')
    expect(attachment?.size).toBe(Buffer.byteLength('hello attachment'))
    // 存储名与源文件一致，数据目录里可以直接认出来
    expect(attachment?.storedName).toBe('笔记副本.txt')

    const stored = await service.attachmentFile(attachment?.id ?? '')
    expect(await readFile(stored, 'utf8')).toBe('hello attachment')
    expect(await readdir(attachmentsDir)).toEqual(['笔记副本.txt'])

    const deleted = await service.deleteAttachment(attachment?.id ?? '')
    expect(deleted.attachments).toHaveLength(0)
    expect(await readdir(attachmentsDir)).toHaveLength(0)
  })

  it('同名附件保留源文件名，重复导入追加序号', async () => {
    const firstDir = join(base, 'one')
    const secondDir = join(base, 'two')
    await mkdir(firstDir, { recursive: true })
    await mkdir(secondDir, { recursive: true })
    const firstSource = join(firstDir, '读书笔记.txt')
    const secondSource = join(secondDir, '读书笔记.txt')
    await writeFile(firstSource, '第一份', 'utf8')
    await writeFile(secondSource, '第二份', 'utf8')

    const service = createService()
    await service.importAttachment(firstSource)
    const second = await service.importAttachment(secondSource)

    expect(second.attachments.map((item) => item.storedName)).toEqual(['读书笔记 (2).txt', '读书笔记.txt'])
    expect(second.attachments.map((item) => item.name)).toEqual(['读书笔记.txt', '读书笔记.txt'])
    expect((await readdir(attachmentsDir)).sort()).toEqual(['读书笔记 (2).txt', '读书笔记.txt'])
    expect(await readFile(join(attachmentsDir, '读书笔记 (2).txt'), 'utf8')).toBe('第二份')
  })

  it('旧版 uuid 命名附件在启动时迁移为源文件名', async () => {
    const legacyId = '9f1c2c1e-1111-4a2b-8c3d-000000000009'
    await mkdir(attachmentsDir, { recursive: true })
    await writeFile(join(attachmentsDir, `${legacyId}.txt`), '旧附件内容', 'utf8')
    await mkdir(join(base, 'library'), { recursive: true })
    await writeFile(
      file,
      JSON.stringify({
        version: 1,
        notes: [],
        links: [],
        attachments: [
          {
            id: legacyId,
            name: '旧附件.txt',
            size: 15,
            storedName: `${legacyId}.txt`,
            createdAt: '2026-12-11T00:00:00.000Z',
          },
        ],
      }),
      'utf8',
    )

    const service = createService()
    const document = await service.get()

    expect(document.attachments[0]?.storedName).toBe('旧附件.txt')
    expect(await readdir(attachmentsDir)).toEqual(['旧附件.txt'])
    expect(await readFile(join(attachmentsDir, '旧附件.txt'), 'utf8')).toBe('旧附件内容')
    const stored = await service.attachmentFile(legacyId)
    expect(stored.endsWith('旧附件.txt')).toBe(true)
  })

  it('只导出单条笔记 Markdown，不包含链接与附件', async () => {
    const source = join(base, '附件.txt')
    await writeFile(source, 'x', 'utf8')

    const service = createService()
    const created = await service.createNote({ title: '指针小结', body: '先把图画出。', tags: ['C++'] })
    const noteId = created.notes[0]?.id ?? ''
    await service.createNote({ title: '另一条笔记', body: '不该出现在导出里', tags: [] })
    await service.addLink({ title: 'cppreference', url: 'https://zh.cppreference.com', tags: ['工具'] })
    await service.importAttachment(source)

    const exported = await service.exportNoteMarkdown(noteId)

    expect(exported.title).toBe('指针小结')
    expect(exported.markdown).toContain('# 指针小结')
    expect(exported.markdown).toContain('标签：C++')
    expect(exported.markdown).toContain('先把图画出。')
    expect(exported.markdown).not.toContain('另一条笔记')
    expect(exported.markdown).not.toContain('cppreference')
    expect(exported.markdown).not.toContain('附件.txt')

    await expect(
      service.exportNoteMarkdown('9f1c2c1e-1111-4a2b-8c3d-0000000000ff'),
    ).rejects.toBeInstanceOf(LibraryError)
  })
})
