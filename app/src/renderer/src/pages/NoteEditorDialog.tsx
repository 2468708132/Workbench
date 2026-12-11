import { useCallback, useRef, useState } from 'react'
import type { LibraryNote } from '@shared/library'
import { splitTagInput } from '../lib/tags'
import { Icon } from '../shell/Icon'

/** 弹窗编辑提交的内容。 */
export interface NoteEditValue {
  readonly title: string
  readonly body: string
  readonly tags: string[]
}

export interface NoteEditorDialogProps {
  readonly note: LibraryNote
  readonly busy: boolean
  /** 关闭弹窗（已处理未保存确认）。 */
  readonly onClose: () => void
  /** 保存；返回 true 表示成功（弹窗保持打开并显示已保存时间）。 */
  readonly onSave: (value: NoteEditValue) => Promise<boolean>
  /** 提供时才显示删除按钮。 */
  readonly onDelete?: () => void
}

/**
 * 笔记的页面内弹窗编辑器（Web 宿主兜底；桌面版用独立编辑窗口）。
 *
 * 产品要求：模态、只能通过「取消 / 关闭」按钮关闭——点遮罩、按 Esc 都不关。
 * 正文固定在弹窗自己的滚动区域里，内容再长也不会改变弹窗尺寸。
 */
export function NoteEditorDialog(props: NoteEditorDialogProps): React.ReactNode {
  const { note, busy, onClose, onSave, onDelete } = props
  const [title, setTitle] = useState(note.title)
  const [tags, setTags] = useState(note.tags.join('，'))
  const [body, setBody] = useState(note.body)
  const [saving, setSaving] = useState(false)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const initial = useRef({ title: note.title, tags: note.tags.join('，'), body: note.body })

  const dirty =
    title !== initial.current.title || tags !== initial.current.tags || body !== initial.current.body

  const requestClose = useCallback(() => {
    if (dirty && !window.confirm('放弃未保存的修改？')) return
    onClose()
  }, [dirty, onClose])

  const submit = async (): Promise<void> => {
    if (busy || saving) return
    setSaving(true)
    try {
      const ok = await onSave({ title, body, tags: splitTagInput(tags) })
      if (ok) {
        initial.current = { title, tags, body }
        setSavedAt(
          new Date().toLocaleTimeString('zh-CN', {
            hour12: false,
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          }),
        )
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="dialog-mask">
      <div className="dialog note-dialog" role="dialog" aria-modal="true" aria-label="编辑笔记">
        <div className="note-dialog-head">
          <h3>编辑笔记</h3>
          <span className="note-dialog-count">{body.length} 字</span>
          {savedAt !== null && <span className="note-dialog-saved">已保存 {savedAt}</span>}
          <span className="spacer" />
          <button
            type="button"
            className="btn ghost icon"
            aria-label="关闭编辑弹窗"
            title="关闭"
            onClick={requestClose}
          >
            <Icon name="close" size={15} />
          </button>
        </div>
        <div className="note-dialog-body">
          <input
            className="text-input"
            style={{ width: '100%', minWidth: 0 }}
            value={title}
            placeholder="标题"
            aria-label="笔记标题"
            autoFocus
            onChange={(event) => setTitle(event.target.value)}
          />
          <input
            className="text-input"
            style={{ width: '100%', minWidth: 0 }}
            value={tags}
            placeholder="标签，用逗号分隔（例如：C++，指针）"
            aria-label="笔记标签"
            onChange={(event) => setTags(event.target.value)}
          />
          <textarea
            className="note-body-input"
            value={body}
            placeholder="写点什么…"
            aria-label="笔记正文"
            onChange={(event) => setBody(event.target.value)}
          />
        </div>
        <div className="d-foot">
          {onDelete !== undefined && (
            <button type="button" className="btn ghost" disabled={busy || saving} onClick={onDelete}>
              删除
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="btn" onClick={requestClose}>
            取消
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy || saving}
            onClick={() => void submit()}
          >
            保存
          </button>
        </div>
      </div>
    </div>
  )
}
