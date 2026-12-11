import { useCallback, useRef, useState } from 'react'
import type { LibraryLink } from '@shared/library'
import { splitTagInput } from '../lib/tags'
import { Icon } from '../shell/Icon'

export interface LinkEditValue {
  readonly title: string
  readonly url: string
  readonly tags: string[]
}

export interface LinkEditorDialogProps {
  readonly link: LibraryLink
  readonly busy: boolean
  readonly onClose: () => void
  readonly onSave: (value: LinkEditValue) => void
}

/**
 * 链接编辑弹窗（页面内模态）。
 *
 * 与笔记弹窗保持一致：遮罩点击与 Esc 都不关闭，只有「取消 / 关闭」按钮能关闭，
 * 避免编辑到一半误触丢内容。
 */
export function LinkEditorDialog(props: LinkEditorDialogProps): React.ReactNode {
  const { link, busy, onClose, onSave } = props
  const [title, setTitle] = useState(link.title)
  const [url, setUrl] = useState(link.url)
  const [tags, setTags] = useState(link.tags.join('，'))
  const [error, setError] = useState<string | null>(null)
  const initial = useRef({ title: link.title, url: link.url, tags: link.tags.join('，') })

  const dirty =
    title !== initial.current.title || url !== initial.current.url || tags !== initial.current.tags

  const requestClose = useCallback(() => {
    if (dirty && !window.confirm('放弃未保存的修改？')) return
    onClose()
  }, [dirty, onClose])

  const submit = (): void => {
    if (busy) return
    const nextTitle = title.trim()
    const nextUrl = url.trim()
    if (nextTitle === '') {
      setError('标题不能为空')
      return
    }
    if (!/^https?:\/\//i.test(nextUrl)) {
      setError('链接要以 http:// 或 https:// 开头')
      return
    }
    setError(null)
    onSave({ title: nextTitle, url: nextUrl, tags: splitTagInput(tags) })
  }

  return (
    <div className="dialog-mask">
      <div className="dialog link-dialog" role="dialog" aria-modal="true" aria-label="编辑链接">
        <div className="note-dialog-head">
          <h3>编辑链接</h3>
          <span className="spacer" />
          <button
            type="button"
            className="btn ghost icon"
            aria-label="关闭编辑链接弹窗"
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
            aria-label="链接标题"
            autoFocus
            onChange={(event) => setTitle(event.target.value)}
          />
          <input
            className="text-input"
            style={{ width: '100%', minWidth: 0 }}
            value={url}
            placeholder="https://…"
            aria-label="链接地址"
            onChange={(event) => setUrl(event.target.value)}
          />
          <input
            className="text-input"
            style={{ width: '100%', minWidth: 0 }}
            value={tags}
            placeholder="标签，用逗号分隔"
            aria-label="链接标签"
            onChange={(event) => setTags(event.target.value)}
          />
          {error !== null && <div className="link-dialog-error">{error}</div>}
        </div>
        <div className="d-foot">
          <span className="spacer" />
          <button type="button" className="btn" onClick={requestClose}>
            取消
          </button>
          <button type="button" className="btn primary" disabled={busy} onClick={submit}>
            保存
          </button>
        </div>
      </div>
    </div>
  )
}
