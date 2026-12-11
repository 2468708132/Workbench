import {
  NOTE_BODY_MAX,
  libraryNoteSchema,
  libraryNoteSummarySchema,
  type LibraryNote,
} from '@shared/library'

/**
 * 单条笔记的文件格式。
 *
 * 扩展名用 `.md`，内容 = Markdown 正文 + JSON front matter：
 *
 * ```
 * ---
 * {
 *   "id": "...",
 *   "title": "...",
 *   "tags": ["..."],
 *   "createdAt": "...",
 *   "updatedAt": "..."
 * }
 * ---
 * 正文……
 * ```
 *
 * front matter 用 JSON 而不是 YAML：不引第三方解析器、转义规则确定，
 * 标题里出现 `---`、换行或引号也不会破坏格式；正文本身可以是任意 Markdown。
 */

export class NoteFileError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'NoteFileError'
  }
}

const FRONT_MATTER_PATTERN = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/

export function serializeNoteFile(note: LibraryNote): string {
  const { body, ...summary } = note
  return `---\n${JSON.stringify(summary, null, 2)}\n---\n${body}`
}

export function parseNoteFile(text: string): LibraryNote {
  const match = FRONT_MATTER_PATTERN.exec(text)
  if (match === null) {
    throw new NoteFileError('笔记文件缺少 front matter（应以 --- 开头）')
  }

  const metadataText = match[1] ?? ''
  const body = match[2] ?? ''

  let metadata: unknown
  try {
    metadata = JSON.parse(metadataText) as unknown
  } catch {
    throw new NoteFileError('笔记文件的 front matter 不是合法 JSON')
  }

  const summary = libraryNoteSummarySchema.safeParse(metadata)
  if (!summary.success) {
    const issue = summary.error.issues[0]
    throw new NoteFileError(
      `笔记元数据校验失败：${issue === undefined ? '结构不符合要求' : issue.message}`,
    )
  }

  if (body.length > NOTE_BODY_MAX) {
    throw new NoteFileError(`笔记正文超过 ${NOTE_BODY_MAX.toLocaleString('zh-CN')} 字符上限`)
  }

  const note = { ...summary.data, body }
  const parsed = libraryNoteSchema.safeParse(note)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    throw new NoteFileError(
      `笔记内容校验失败：${issue === undefined ? '结构不符合要求' : issue.message}`,
    )
  }
  return parsed.data
}
