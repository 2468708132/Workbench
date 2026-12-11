import { randomUUID } from 'node:crypto'
import { copyFile, mkdir, readFile, readdir, rename, stat, unlink } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import {
  ATTACHMENT_MAX_BYTES,
  createEmptyLibrary,
  LEGACY_LIBRARY_VERSION,
  LIBRARY_INDEX_MAX_BYTES,
  LIBRARY_VERSION,
  libraryDocumentSchema,
  libraryEntityIdSchema,
  libraryNoteSchema,
  legacyLibraryDocumentSchema,
  normalizeTags,
  NOTE_BODY_MAX,
  toNoteSummary,
  type LegacyLibraryDocument,
  type LibraryDocument,
  type LibraryNote,
  type LibraryNoteSummary,
  type LinkUpdateInput,
  type NoteCreateInput,
  type NoteUpdateInput,
} from '@shared/library'
import { backupFile, readJsonFile, writeJsonAtomic, writeTextAtomic } from './atomic-file'
import { NoteFileError, parseNoteFile, serializeNoteFile } from './note-file'
import type { Logger } from './logger'

/**
 * 资料与笔记服务。
 *
 * 存储结构（2026-12 起）：
 * - `library.json` 只保存索引：笔记摘要、链接、附件；
 * - `library/notes/<id>.md` 每条笔记一个文件（Markdown + JSON front matter）；
 * - `library/attachments/` 附件本体。
 *
 * 读列表只读索引，打开/导出某条笔记时才读它的正文文件；写笔记只改一个
 * 笔记文件 + 索引，不再重写整个资料库。旧版单文档会在启动时自动迁移。
 *
 * 写盘仍走「临时文件 + rename」，所有操作在同一队列里串行。
 */

export type LibraryErrorCode = 'not_found' | 'too_large' | 'invalid_file'

export class LibraryError extends Error {
  readonly code: LibraryErrorCode

  constructor(code: LibraryErrorCode, message: string) {
    super(message)
    this.name = 'LibraryError'
    this.code = code
  }
}

export interface LibraryService {
  /** 等待启动迁移/目录初始化完成（失败只记录日志，不阻塞启动）。 */
  ready(): Promise<void>
  /** 读取索引（笔记只有摘要，不含正文）。 */
  get(): Promise<LibraryDocument>
  /** 读取某条笔记的完整内容。 */
  getNote(id: string): Promise<LibraryNote>
  /** 在标题、标签和正文里搜索，返回匹配的笔记 id（保持索引顺序）。 */
  searchNotes(keyword: string): Promise<string[]>
  createNote(input: NoteCreateInput): Promise<LibraryDocument>
  updateNote(input: NoteUpdateInput): Promise<LibraryDocument>
  deleteNote(id: string): Promise<LibraryDocument>
  addLink(input: { title: string; url: string; tags?: string[] | undefined }): Promise<LibraryDocument>
  updateLink(input: LinkUpdateInput): Promise<LibraryDocument>
  deleteLink(id: string): Promise<LibraryDocument>
  /** 从任意路径复制一份附件进数据目录。 */
  importAttachment(sourcePath: string): Promise<LibraryDocument>
  deleteAttachment(id: string): Promise<LibraryDocument>
  /** 附件在磁盘上的绝对路径（主进程打开文件时用）。 */
  attachmentFile(id: string): Promise<string>
  /** 把一条笔记导出成 Markdown（返回标题用于保存对话框默认文件名）。 */
  exportNoteMarkdown(id: string): Promise<{ title: string; markdown: string }>
}

export interface LibraryServiceOptions {
  /** library.json（索引）的绝对路径。 */
  readonly file: string
  /** library/notes/ 的绝对路径。 */
  readonly notesDir: string
  /** 附件目录的绝对路径。 */
  readonly attachmentsDir: string
  readonly logger: Logger
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${bytes} B`
}

/** 附件存储名上限（与模型里的 name 上限一致）。 */
const ATTACHMENT_NAME_MAX = 200

/**
 * 生成可落盘的附件文件名：去掉 Windows 非法字符、首尾空白，保留扩展名。
 * 正常文件名原样保留，方便在数据目录里直接找到。
 */
export function sanitizeAttachmentName(name: string): string {
  const raw = basename(name)
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
  if (raw === '') return '附件'

  const extension = extname(raw).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
  const rawStem = extension === '' ? raw : raw.slice(0, -extension.length)
  const stem = rawStem.slice(0, ATTACHMENT_NAME_MAX - extension.length - 8).trim() || '附件'
  return `${stem}${extension}`
}

export function createLibraryService(options: LibraryServiceOptions): LibraryService {
  const { file, notesDir, attachmentsDir, logger } = options
  let queue: Promise<unknown> = Promise.resolve()

  const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
    const result = queue.then(task, task)
    queue = result.then(
      () => undefined,
      () => undefined,
    )
    return result
  }

  const assertNoteId = (id: string): void => {
    if (!libraryEntityIdSchema.safeParse(id).success) {
      throw new LibraryError('not_found', `找不到笔记：${id}`)
    }
  }

  const noteFile = (id: string): string => {
    assertNoteId(id)
    return join(notesDir, `${id}.md`)
  }

  const writeIndex = async (document: LibraryDocument): Promise<void> => {
    const text = `${JSON.stringify(document, null, 2)}\n`
    if (Buffer.byteLength(text, 'utf8') > LIBRARY_INDEX_MAX_BYTES) {
      throw new LibraryError(
        'too_large',
        `笔记索引超过 ${formatBytes(LIBRARY_INDEX_MAX_BYTES)} 上限（正文不在索引里，请检查是否有异常大的标签/标题）`,
      )
    }
    await writeJsonAtomic(file, document)
  }

  const writeNote = async (note: LibraryNote): Promise<void> => {
    if (note.body.length > NOTE_BODY_MAX) {
      throw new LibraryError('too_large', `笔记正文超过 ${NOTE_BODY_MAX.toLocaleString('zh-CN')} 字符上限`)
    }
    const parsed = libraryNoteSchema.safeParse(note)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      throw new LibraryError(
        'invalid_file',
        `笔记内容校验失败：${issue === undefined ? '结构不符合要求' : issue.message}`,
      )
    }
    await mkdir(notesDir, { recursive: true })
    await writeTextAtomic(noteFile(parsed.data.id), serializeNoteFile(parsed.data))
  }

  const readNote = async (id: string): Promise<LibraryNote> => {
    const path = noteFile(id)
    let text: string
    try {
      text = await readFile(path, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new LibraryError('not_found', `找不到笔记：${id}`)
      }
      throw error
    }

    let note: LibraryNote
    try {
      note = parseNoteFile(text)
    } catch (error) {
      if (error instanceof NoteFileError) {
        throw new LibraryError('invalid_file', `笔记文件损坏：${error.message}`)
      }
      throw error
    }
    if (note.id !== id) {
      throw new LibraryError('invalid_file', `笔记文件的 id 与文件名不一致：${id}`)
    }
    return note
  }

  /** 从 notes/ 目录重建索引：用于索引丢失/损坏后的恢复。 */
  const rebuildIndexFromNotes = async (): Promise<LibraryDocument> => {
    let entries: string[]
    try {
      entries = (await readdir(notesDir, { withFileTypes: true }))
        .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.md'))
        .map((entry) => entry.name)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      entries = []
    }

    const summaries: LibraryNoteSummary[] = []
    for (const name of entries) {
      const id = name.slice(0, -3)
      if (!libraryEntityIdSchema.safeParse(id).success) continue
      try {
        const note = await readNote(id)
        summaries.push(toNoteSummary(note))
      } catch (error) {
        logger.warn('重建笔记索引时跳过损坏文件', { file: name, error: messageOf(error) })
      }
    }
    summaries.sort(
      (left, right) => right.createdAt.localeCompare(left.createdAt) || left.id.localeCompare(right.id),
    )

    const document: LibraryDocument = { ...createEmptyLibrary(), notes: summaries }
    await writeIndex(document)
    logger.info('笔记索引已重建', { count: summaries.length })
    return document
  }

  const migrateLegacyDocument = async (legacy: LegacyLibraryDocument): Promise<LibraryDocument> => {
    await mkdir(notesDir, { recursive: true })
    const summaries: LibraryNoteSummary[] = []

    for (const note of legacy.notes) {
      const path = noteFile(note.id)
      let exists = false
      try {
        await stat(path)
        exists = true
      } catch {
        // 不存在，正常写入
      }
      if (!exists) await writeNote(note)
      summaries.push(toNoteSummary(note))
    }

    const document: LibraryDocument = {
      version: LIBRARY_VERSION,
      notes: summaries,
      links: legacy.links,
      attachments: legacy.attachments,
    }

    // 留一份旧索引，迁移出问题时仍可人工找回链接/附件列表。
    try {
      const raw = await readFile(file, 'utf8')
      await writeTextAtomic(`${file}.v${LEGACY_LIBRARY_VERSION}-backup.json`, raw)
    } catch (error) {
      logger.warn('旧资料索引备份失败', { error: messageOf(error) })
    }

    await writeIndex(document)
    logger.info('资料索引已迁移为逐笔记文件', { count: summaries.length })
    return document
  }

  const readIndex = async (): Promise<LibraryDocument> => {
    const read = await readJsonFile(file)

    if (read.status === 'ok') {
      const current = libraryDocumentSchema.safeParse(read.value)
      if (current.success) return current.data

      const legacy = legacyLibraryDocumentSchema.safeParse(read.value)
      if (legacy.success) return migrateLegacyDocument(legacy.data)
    }

    if (read.status === 'missing') {
      return rebuildIndexFromNotes()
    }

    const backup = await backupFile(file, `corrupt-${Date.now()}.json`)
    logger.warn('资料索引损坏，已留档并从笔记文件重建', { backup })
    return rebuildIndexFromNotes()
  }

  const requireSummary = (document: LibraryDocument, id: string): LibraryNoteSummary => {
    const summary = document.notes.find((item) => item.id === id)
    if (summary === undefined) throw new LibraryError('not_found', `找不到笔记：${id}`)
    return summary
  }

  /** 打开笔记时同步索引元数据：支持用户在文件系统里直接改标题/标签。 */
  const syncSummary = async (document: LibraryDocument, note: LibraryNote): Promise<void> => {
    const index = document.notes.findIndex((item) => item.id === note.id)
    const summary = toNoteSummary(note)
    if (index < 0) {
      document.notes.unshift(summary)
    } else {
      const previous = document.notes[index]
      if (previous === undefined) return
      if (
        previous.title === summary.title &&
        previous.updatedAt === summary.updatedAt &&
        previous.createdAt === summary.createdAt &&
        previous.tags.length === summary.tags.length &&
        previous.tags.every((tag, position) => tag === summary.tags[position])
      ) {
        return
      }
      document.notes[index] = summary
    }
    await writeIndex(document)
  }

  const attachmentExists = async (candidate: string): Promise<boolean> => {
    try {
      await stat(join(attachmentsDir, candidate))
      return true
    } catch {
      return false
    }
  }

  /** 源文件名已存在时追加 “ (2)”“ (3)”，避免覆盖已有附件。 */
  const resolveStoredName = async (name: string): Promise<string> => {
    if (!(await attachmentExists(name))) return name
    const extension = extname(name)
    const stem = extension === '' ? name : name.slice(0, -extension.length)
    for (let index = 2; index < 1000; index += 1) {
      const candidate = `${stem} (${index})${extension}`
      if (!(await attachmentExists(candidate))) return candidate
    }
    throw new LibraryError('invalid_file', '同名附件过多，请给源文件改名后重试')
  }

  /** 旧版把附件存成 <uuid>.<ext>；迁移为源文件名，数据目录里可以直接认出来。 */
  const migrateAttachmentNames = async (): Promise<void> => {
    const document = await readIndex()
    let changed = false
    for (const attachment of document.attachments) {
      const preferred = sanitizeAttachmentName(attachment.name)
      if (attachment.storedName === preferred) continue
      try {
        await stat(join(attachmentsDir, attachment.storedName))
      } catch {
        continue
      }
      try {
        const storedName = await resolveStoredName(preferred)
        await rename(join(attachmentsDir, attachment.storedName), join(attachmentsDir, storedName))
        attachment.storedName = storedName
        changed = true
      } catch (error) {
        logger.warn('附件重命名失败', { id: attachment.id, error: messageOf(error) })
      }
    }
    if (changed) await writeIndex(document)
  }

  // 启动时在队列最前面跑一次（幂等）：迁移旧索引、旧附件名后再响应第一次读取。
  const ready = enqueue(async () => {
    await mkdir(notesDir, { recursive: true })
    await readIndex()
    await migrateAttachmentNames()
  }).then(
    () => undefined,
    (error: unknown) => {
      logger.warn('资料目录初始化/迁移失败', { error: messageOf(error) })
    },
  )

  return {
    ready: () => ready,

    get: () => enqueue(readIndex),

    getNote: (id) =>
      enqueue(async () => {
        const note = await readNote(id)
        try {
          await syncSummary(await readIndex(), note)
        } catch (error) {
          logger.warn('同步笔记索引失败', { id, error: messageOf(error) })
        }
        return note
      }),

    searchNotes: (keyword) =>
      enqueue(async () => {
        const needle = keyword.trim().toLowerCase()
        if (needle === '') return []
        const document = await readIndex()
        const matched: string[] = []
        for (const summary of document.notes) {
          if (
            summary.title.toLowerCase().includes(needle) ||
            summary.tags.some((tag) => tag.toLowerCase().includes(needle))
          ) {
            matched.push(summary.id)
            continue
          }
          try {
            const note = await readNote(summary.id)
            if (note.body.toLowerCase().includes(needle)) matched.push(summary.id)
          } catch (error) {
            logger.warn('搜索时跳过损坏笔记', { id: summary.id, error: messageOf(error) })
          }
        }
        return matched
      }),

    createNote: (input) =>
      enqueue(async () => {
        const document = await readIndex()
        const now = new Date().toISOString()
        const note: LibraryNote = {
          id: randomUUID(),
          title: (input.title ?? '').trim(),
          body: input.body ?? '',
          tags: normalizeTags(input.tags),
          createdAt: now,
          updatedAt: now,
        }
        await writeNote(note)
        document.notes.unshift(toNoteSummary(note))
        try {
          await writeIndex(document)
        } catch (error) {
          await unlink(noteFile(note.id)).catch(() => undefined)
          throw error
        }
        return document
      }),

    updateNote: (input) =>
      enqueue(async () => {
        const document = await readIndex()
        requireSummary(document, input.id)
        const existing = await readNote(input.id)
        const next: LibraryNote = {
          ...existing,
          title: input.title === undefined ? existing.title : input.title.trim(),
          body: input.body === undefined ? existing.body : input.body,
          tags: input.tags === undefined ? existing.tags : normalizeTags(input.tags),
          updatedAt: new Date().toISOString(),
        }

        await writeNote(next)
        const summary = toNoteSummary(next)
        document.notes = document.notes.map((item) => (item.id === next.id ? summary : item))
        try {
          await writeIndex(document)
        } catch (error) {
          // 索引没写成功就把正文回滚，避免列表和正文长期不一致。
          await writeNote(existing).catch((rollbackError: unknown) => {
            logger.warn('笔记索引写入失败后回滚正文也失败', {
              id: input.id,
              error: messageOf(rollbackError),
            })
          })
          throw error
        }
        return document
      }),

    deleteNote: (id) =>
      enqueue(async () => {
        const document = await readIndex()
        requireSummary(document, id)
        document.notes = document.notes.filter((item) => item.id !== id)
        await writeIndex(document)
        await unlink(noteFile(id)).catch((error: unknown) => {
          logger.warn('删除笔记文件失败', { id, error: messageOf(error) })
        })
        return document
      }),

    addLink: (input) =>
      enqueue(async () => {
        const document = await readIndex()
        document.links.unshift({
          id: randomUUID(),
          title: input.title.trim(),
          url: input.url.trim(),
          tags: normalizeTags(input.tags),
          createdAt: new Date().toISOString(),
        })
        await writeIndex(document)
        return document
      }),

    updateLink: (input) =>
      enqueue(async () => {
        const document = await readIndex()
        const link = document.links.find((item) => item.id === input.id)
        if (link === undefined) throw new LibraryError('not_found', `找不到链接：${input.id}`)
        if (input.title !== undefined) link.title = input.title.trim()
        if (input.url !== undefined) link.url = input.url.trim()
        if (input.tags !== undefined) link.tags = normalizeTags(input.tags)
        await writeIndex(document)
        return document
      }),

    deleteLink: (id) =>
      enqueue(async () => {
        const document = await readIndex()
        if (!document.links.some((item) => item.id === id)) {
          throw new LibraryError('not_found', `找不到链接：${id}`)
        }
        document.links = document.links.filter((item) => item.id !== id)
        await writeIndex(document)
        return document
      }),

    importAttachment: (sourcePath) =>
      enqueue(async () => {
        let info
        try {
          info = await stat(sourcePath)
        } catch {
          throw new LibraryError('invalid_file', `无法读取文件：${sourcePath}`)
        }
        if (!info.isFile()) throw new LibraryError('invalid_file', '只能导入文件，不支持目录')
        if (info.size > ATTACHMENT_MAX_BYTES) {
          throw new LibraryError('too_large', `附件超过 ${formatBytes(ATTACHMENT_MAX_BYTES)} 上限`)
        }

        const id = randomUUID()
        const name = basename(sourcePath).slice(0, ATTACHMENT_NAME_MAX)

        await mkdir(attachmentsDir, { recursive: true })
        // 存成源文件名（重名时加序号），导入后可以在数据目录里直接找到副本
        const storedName = await resolveStoredName(sanitizeAttachmentName(name))
        await copyFile(sourcePath, join(attachmentsDir, storedName))

        try {
          const document = await readIndex()
          document.attachments.unshift({
            id,
            name,
            size: info.size,
            storedName,
            createdAt: new Date().toISOString(),
          })
          await writeIndex(document)
          return document
        } catch (error) {
          // 索引写不进去时把已经复制过去的文件删掉，避免留下孤儿文件
          await unlink(join(attachmentsDir, storedName)).catch(() => undefined)
          throw error
        }
      }),

    deleteAttachment: (id) =>
      enqueue(async () => {
        const document = await readIndex()
        const attachment = document.attachments.find((item) => item.id === id)
        if (attachment === undefined) throw new LibraryError('not_found', `找不到附件：${id}`)
        document.attachments = document.attachments.filter((item) => item.id !== id)
        await writeIndex(document)
        await unlink(join(attachmentsDir, attachment.storedName)).catch((error: unknown) => {
          logger.warn('删除附件文件失败', { id, error: messageOf(error) })
        })
        return document
      }),

    attachmentFile: async (id) => {
      const document = await readIndex()
      const attachment = document.attachments.find((item) => item.id === id)
      if (attachment === undefined) throw new LibraryError('not_found', `找不到附件：${id}`)
      return join(attachmentsDir, attachment.storedName)
    },

    exportNoteMarkdown: async (id) => {
      const note = await readNote(id)
      const title = note.title.trim() === '' ? '（无标题）' : note.title.trim()
      const lines: string[] = [`# ${title}`, '']
      if (note.tags.length > 0) lines.push(`标签：${note.tags.join('、')}`)
      lines.push(`更新：${note.updatedAt}`, '')
      lines.push(note.body.trim() === '' ? '（空笔记）' : note.body.trim(), '')
      return { title, markdown: lines.join('\n') }
    },
  }
}
