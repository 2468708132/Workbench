import { z } from 'zod'

/**
 * 资料与笔记的数据模型（阶段 4）。
 *
 * 全部数据存在数据目录的 `library/library.json` 一个文档里：个人使用规模下
 * 单文件读写最简单，写入走原子替换；附件本体放在 `library/attachments/`。
 */

export const LIBRARY_VERSION = 1

/** 单条笔记正文上限（字符）。 */
export const NOTE_BODY_MAX = 200_000
/** 附件单个文件上限（字节）。 */
export const ATTACHMENT_MAX_BYTES = 50 * 1024 * 1024
/** 整个资料文档上限（字节）。 */
export const LIBRARY_DOC_MAX_BYTES = 5 * 1024 * 1024

const idSchema = z.string().uuid()
const tagSchema = z.string().trim().min(1).max(30)
const tagsSchema = z.array(tagSchema).max(20)
const httpUrlSchema = z
  .string()
  .max(2048)
  .refine((value) => /^https?:\/\//i.test(value), '链接必须是 http(s) 地址')

export const libraryNoteSchema = z.object({
  id: idSchema,
  title: z.string().max(120),
  body: z.string().max(NOTE_BODY_MAX),
  tags: tagsSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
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

export const libraryDocumentSchema = z.object({
  version: z.literal(LIBRARY_VERSION),
  notes: z.array(libraryNoteSchema),
  links: z.array(libraryLinkSchema),
  attachments: z.array(libraryAttachmentSchema),
})

export type LibraryNote = z.infer<typeof libraryNoteSchema>
export type LibraryLink = z.infer<typeof libraryLinkSchema>
export type LibraryAttachment = z.infer<typeof libraryAttachmentSchema>
export type LibraryDocument = z.infer<typeof libraryDocumentSchema>

export function createEmptyLibrary(): LibraryDocument {
  return { version: LIBRARY_VERSION, notes: [], links: [], attachments: [] }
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
