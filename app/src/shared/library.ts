import { z } from 'zod'

/**
 * 资料与笔记的数据模型（阶段 4，2026-12 改为逐笔记文件）。
 *
 * 存储布局：
 * - `library/library.json` 只保存索引（笔记摘要 / 链接 / 附件），很小；
 * - `library/notes/<id>.md` 每条笔记一个文件，格式是 Markdown + JSON front matter；
 * - `library/attachments/` 附件本体。
 *
 * 这样单条笔记再长、笔记再多，也不会把所有正文塞进一个 JSON 文档；
 * 读取列表只读索引，打开某条笔记时才读它的正文文件。
 */

export const LIBRARY_VERSION = 2
export const LEGACY_LIBRARY_VERSION = 1

/** 单条笔记正文上限（字符）。逐笔记文件后可以放宽很多。 */
export const NOTE_BODY_MAX = 2_000_000
/** 附件单个文件上限（字节）。 */
export const ATTACHMENT_MAX_BYTES = 50 * 1024 * 1024
/** 索引文件上限（字节）。只含元数据，不放正文。 */
export const LIBRARY_INDEX_MAX_BYTES = 20 * 1024 * 1024

const idSchema = z.string().uuid()
const tagSchema = z.string().trim().min(1).max(30)
const tagsSchema = z.array(tagSchema).max(20)
const httpUrlSchema = z
  .string()
  .max(2048)
  .refine((value) => /^https?:\/\//i.test(value), '链接必须是 http(s) 地址')

/** 笔记摘要：列表、搜索、索引文件里用的轻量结构，不含正文。 */
export const libraryNoteSummarySchema = z.object({
  id: idSchema,
  title: z.string().max(120),
  tags: tagsSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
})

/** 完整笔记：打开/编辑/导出时才读取正文文件。 */
export const libraryNoteSchema = libraryNoteSummarySchema.extend({
  body: z.string().max(NOTE_BODY_MAX),
})

export const libraryLinkSchema = z.object({
  id: idSchema,
  title: z.string().min(1).max(120),
  url: httpUrlSchema,
  tags: tagsSchema,
  createdAt: z.string(),
})

export const libraryAttachmentSchema = z.object({
  id: idSchema,
  name: z.string().min(1).max(200),
  size: z.number().int().min(0).max(ATTACHMENT_MAX_BYTES),
  /** 附件目录内的存储文件名（不向渲染层暴露绝对路径）。 */
  storedName: z.string().min(1).max(260),
  createdAt: z.string(),
})

/** 当前版本的索引文档。 */
export const libraryDocumentSchema = z.object({
  version: z.literal(LIBRARY_VERSION),
  notes: z.array(libraryNoteSummarySchema),
  links: z.array(libraryLinkSchema),
  attachments: z.array(libraryAttachmentSchema),
})

/** 旧版单文档（正文也在 library.json 里），仅用于启动时迁移。 */
export const legacyLibraryDocumentSchema = z.object({
  version: z.literal(LEGACY_LIBRARY_VERSION),
  notes: z.array(libraryNoteSchema),
  links: z.array(libraryLinkSchema),
  attachments: z.array(libraryAttachmentSchema),
})

export type LibraryNoteSummary = z.infer<typeof libraryNoteSummarySchema>
export type LibraryNote = z.infer<typeof libraryNoteSchema>
export type LibraryLink = z.infer<typeof libraryLinkSchema>
export type LibraryAttachment = z.infer<typeof libraryAttachmentSchema>
export type LibraryDocument = z.infer<typeof libraryDocumentSchema>
export type LegacyLibraryDocument = z.infer<typeof legacyLibraryDocumentSchema>

/** 实体 id 的校验（服务层也用它，防止直接调用时路径穿越）。 */
export const libraryEntityIdSchema = idSchema

export function createEmptyLibrary(): LibraryDocument {
  return { version: LIBRARY_VERSION, notes: [], links: [], attachments: [] }
}

export function toNoteSummary(note: LibraryNote | LibraryNoteSummary): LibraryNoteSummary {
  return {
    id: note.id,
    title: note.title,
    tags: note.tags,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
  }
}

/* ------------------------------------------------------------------ */
/* IPC 入参契约                                                         */
/* ------------------------------------------------------------------ */

export const noteCreateSchema = z.object({
  title: z.string().max(120).optional(),
  body: z.string().max(NOTE_BODY_MAX).optional(),
  tags: tagsSchema.optional(),
})

export const noteUpdateSchema = z.object({
  id: idSchema,
  title: z.string().max(120).optional(),
  body: z.string().max(NOTE_BODY_MAX).optional(),
  tags: tagsSchema.optional(),
})

export const noteSearchSchema = z.object({
  keyword: z.string().trim().min(1).max(200),
})

export const libraryIdSchema = z.object({ id: idSchema })

export const linkAddSchema = z.object({
  title: z.string().trim().min(1).max(120),
  url: httpUrlSchema,
  tags: tagsSchema.optional(),
})

export const linkUpdateSchema = z.object({
  id: idSchema,
  title: z.string().trim().min(1).max(120).optional(),
  url: httpUrlSchema.optional(),
  tags: tagsSchema.optional(),
})

export const noteExportSchema = z.object({
  id: idSchema,
})

export type NoteCreateInput = z.infer<typeof noteCreateSchema>
export type NoteUpdateInput = z.infer<typeof noteUpdateSchema>
export type LinkAddInput = z.infer<typeof linkAddSchema>
export type LinkUpdateInput = z.infer<typeof linkUpdateSchema>

/** 归一化标签：去首尾空格、去空、去重，最多保留 20 个。 */
export function normalizeTags(tags: readonly string[] | undefined): string[] {
  if (tags === undefined) return []
  const seen = new Set<string>()
  for (const tag of tags) {
    const trimmed = tag.trim()
    if (trimmed === '' || seen.has(trimmed)) continue
    seen.add(trimmed)
    if (seen.size >= 20) break
  }
  return [...seen]
}
