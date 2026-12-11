import { randomUUID } from 'node:crypto'
import { copyFile, mkdir, rename, stat, unlink } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import {
  ATTACHMENT_MAX_BYTES,
  createEmptyLibrary,
  LIBRARY_DOC_MAX_BYTES,
  libraryDocumentSchema,
  normalizeTags,
  type LibraryDocument,
  type LibraryNote,
  type LinkUpdateInput,
  type NoteCreateInput,
  type NoteUpdateInput,
} from '@shared/library'
import { backupFile, readJsonFile, writeJsonAtomic } from './atomic-file'
import type { Logger } from './logger'

/**
 * 资料与笔记服务。
 *
 * 约定与 storage 服务一致：读优先磁盘、坏文件留档重建、写盘原子替换且串行化。
 * 附件只在导入/删除时碰文件系统，文档里只存相对存储名，绝不把绝对路径
 * 暴露给渲染层。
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
  get(): Promise<LibraryDocument>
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
  /** library.json 的绝对路径。 */
  readonly file: string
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
  const { file, attachmentsDir, logger } = options
  let queue: Promise<unknown> = Promise.resolve()

  const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
    const result = queue.then(task, task)
    queue = result.then(
      () => undefined,
      () => undefined,
    )
    return result
  }

  const readDocument = async (): Promise<LibraryDocument> => {
    const read = await readJsonFile(file)
    if (read.status === 'missing') return createEmptyLibrary()
    if (read.status === 'ok') {
      const parsed = libraryDocumentSchema.safeParse(read.value)
      if (parsed.success) return parsed.data
    }
    const backup = await backupFile(file, `corrupt-${Date.now()}.json`)
    logger.warn('资料文件损坏，已留档并重建', { backup })
    return createEmptyLibrary()
  }

  const writeDocument = async (document: LibraryDocument): Promise<void> => {
    const text = `${JSON.stringify(document, null, 2)}\n`
    if (Buffer.byteLength(text, 'utf8') > LIBRARY_DOC_MAX_BYTES) {
      throw new LibraryError('too_large', `资料文档超过 ${formatBytes(LIBRARY_DOC_MAX_BYTES)} 上限`)
    }
    await writeJsonAtomic(file, document)
  }

  const requireNote = (document: LibraryDocument, id: string): LibraryNote => {
    const note = document.notes.find((item) => item.id === id)
    if (note === undefined) throw new LibraryError('not_found', `找不到笔记：${id}`)
    return note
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
    const document = await readDocument()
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
    if (changed) await writeDocument(document)
  }

  // 启动时在队列最前面跑一次（幂等）：旧附件文件改名后再响应第一次读取
  void enqueue(migrateAttachmentNames).catch((error: unknown) => {
    logger.warn('附件文件名迁移失败', { error: messageOf(error) })
  })

  return {
    get: () => enqueue(readDocument),

    createNote: (input) =>
      enqueue(async () => {
        const document = await readDocument()
        const now = new Date().toISOString()
        const note: LibraryNote = {
          id: randomUUID(),
          title: (input.title ?? '').trim(),
          body: input.body ?? '',
          tags: normalizeTags(input.tags),
          createdAt: now,
          updatedAt: now,
        }
        document.notes.unshift(note)
        await writeDocument(document)
        return document
      }),

    updateNote: (input) =>
      enqueue(async () => {
        const document = await readDocument()
        const note = requireNote(document, input.id)
        if (input.title !== undefined) note.title = input.title.trim()
        if (input.body !== undefined) note.body = input.body
        if (input.tags !== undefined) note.tags = normalizeTags(input.tags)
        note.updatedAt = new Date().toISOString()
        await writeDocument(document)
        return document
      }),

    deleteNote: (id) =>
      enqueue(async () => {
        const document = await readDocument()
        requireNote(document, id)
        document.notes = document.notes.filter((item) => item.id !== id)
        await writeDocument(document)
        return document
      }),

    addLink: (input) =>
      enqueue(async () => {
        const document = await readDocument()
        document.links.unshift({
          id: randomUUID(),
          title: input.title.trim(),
          url: input.url.trim(),
          tags: normalizeTags(input.tags),
          createdAt: new Date().toISOString(),
        })
        await writeDocument(document)
        return document
      }),

    updateLink: (input) =>
      enqueue(async () => {
        const document = await readDocument()
        const link = document.links.find((item) => item.id === input.id)
        if (link === undefined) throw new LibraryError('not_found', `找不到链接：${input.id}`)
        if (input.title !== undefined) link.title = input.title.trim()
        if (input.url !== undefined) link.url = input.url.trim()
        if (input.tags !== undefined) link.tags = normalizeTags(input.tags)
        await writeDocument(document)
        return document
      }),

    deleteLink: (id) =>
      enqueue(async () => {
        const document = await readDocument()
        if (!document.links.some((item) => item.id === id)) {
          throw new LibraryError('not_found', `找不到链接：${id}`)
        }
        document.links = document.links.filter((item) => item.id !== id)
        await writeDocument(document)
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
          const document = await readDocument()
          document.attachments.unshift({
            id,
            name,
            size: info.size,
            storedName,
            createdAt: new Date().toISOString(),
          })
          await writeDocument(document)
          return document
        } catch (error) {
          // 文档写不进去时把已经复制过去的文件删掉，避免留下孤儿文件
          await unlink(join(attachmentsDir, storedName)).catch(() => undefined)
          throw error
        }
      }),

    deleteAttachment: (id) =>
      enqueue(async () => {
        const document = await readDocument()
        const attachment = document.attachments.find((item) => item.id === id)
        if (attachment === undefined) throw new LibraryError('not_found', `找不到附件：${id}`)
        document.attachments = document.attachments.filter((item) => item.id !== id)
        await writeDocument(document)
        await unlink(join(attachmentsDir, attachment.storedName)).catch((error: unknown) => {
          logger.warn('删除附件文件失败', { id, error: messageOf(error) })
        })
        return document
      }),

    attachmentFile: async (id) => {
      const document = await readDocument()
      const attachment = document.attachments.find((item) => item.id === id)
      if (attachment === undefined) throw new LibraryError('not_found', `找不到附件：${id}`)
      return join(attachmentsDir, attachment.storedName)
    },

    exportNoteMarkdown: async (id) => {
      const document = await readDocument()
      const note = document.notes.find((item) => item.id === id)
      if (note === undefined) throw new LibraryError('not_found', `找不到笔记：${id}`)

      const title = note.title.trim() === '' ? '（无标题）' : note.title.trim()
      const lines: string[] = [`# ${title}`, '']
      if (note.tags.length > 0) lines.push(`标签：${note.tags.join('、')}`)
      lines.push(`更新：${note.updatedAt}`, '')
      lines.push(note.body.trim() === '' ? '（空笔记）' : note.body.trim(), '')
      return { title, markdown: lines.join('\n') }
    },
  }
}
