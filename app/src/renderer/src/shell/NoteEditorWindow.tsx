import { useCallback, useEffect, useRef, useState } from 'react'
import type { LibraryNote } from '@shared/library'
import type { Settings } from '@shared/settings'
import { describeError, invoke } from '../lib/ipc'
import { applyTheme, watchSystemTheme } from '../lib/theme'
import { splitTagInput } from '../lib/tags'
import { Icon } from '../shell/Icon'

/**
 * 笔记编辑独立窗口（`?view=note-editor&note=<id>`）。
 *
 * 这是模态子窗口的内容：窗口本身可以拖到主窗口区域外，保存直接写资料数据。
 * 按产品要求，窗口只由「取消」或右上角关闭按钮关闭；保存后停留在窗口内
 * 并显示已保存时间，方便继续修改。
 */
export function NoteEditorWindow(): React.ReactNode {
  const [note, setNote] = useState<LibraryNote | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [tags, setTags] = useState('')
  const [body, setBody] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const initial = useRef({ title: '', tags: '', body: '' })

  const noteId = new URLSearchParams(window.location.search).get('note') ?? ''

  useEffect(() => {
    document.title = '学习工作台 · 编辑笔记'
  }, [])

  // 主题与主窗口一致
  useEffect(() => {
    let cancelled = false
    let stopWatching: (() => void) | undefined
    void invoke('settings:get', undefined)
      .then((settings: Settings) => {
        if (cancelled) return
        applyTheme(settings.theme)
        if (settings.theme === 'system') {
          stopWatching = watchSystemTheme(() => {
            applyTheme('system')
          })
        }
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
      stopWatching?.()
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void invoke('library:get', undefined)
      .then((result) => {
        if (cancelled) return
        const found = result.document.notes.find((item) => item.id === noteId)
        if (found === undefined) {
          setLoadError('找不到这条笔记，它可能已被删除。')
          return
        }
        setNote(found)
        setTitle(found.title)
        setTags(found.tags.join('，'))
        setBody(found.body)
        initial.current = { title: found.title, tags: found.tags.join('，'), body: found.body }
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(describeError(error))
      })
    return () => {
      cancelled = true
    }
  }, [noteId])

  const dirty =
    initial.current.title !== title || initial.current.tags !== tags || initial.current.body !== body

  const requestClose = useCallback(() => {
    if (dirty && !window.confirm('放弃未保存的修改？')) return
    window.close()
  }, [dirty])

  const save = async (): Promise<void> => {
    if (saving || note === null) return
    setSaving(true)
    setSaveError(null)
    const nextTags = splitTagInput(tags)
    try {
      await invoke('library:note:update', { id: note.id, title, body, tags: nextTags })
      initial.current = { title, tags, body }
      setNote({ ...note, title, body, tags: nextTags, updatedAt: new Date().toISOString() })
      setSavedAt(
        new Date().toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      )
    } catch (error) {
      setSaveError(describeError(error))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="note-window">
      <header className="note-window-head">
        <Icon name="note" size={15} />
        <span className="note-window-title">编辑笔记</span>
        <span className="note-window-count">{body.length} 字</span>
        {savedAt !== null && <span className="note-window-saved">已保存 {savedAt}</span>}
        <span className="spacer" />
        <button
          type="button"
          className="btn ghost icon"
          aria-label="关闭编辑窗口"
          title="关闭"
          onClick={requestClose}
        >
          <Icon name="close" size={15} />
        </button>
      </header>

      {loadError !== null ? (
        <div className="note-window-empty">
          <div className="t">无法打开笔记</div>
          <div className="d">{loadError}</div>
          <button type="button" className="btn" onClick={() => window.close()}>
            关闭
          </button>
        </div>
      ) : note === null ? (
        <div className="note-window-empty">
          <div className="d">正在读取笔记…</div>
        </div>
      ) : (
        <>
          <div className="note-window-body">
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
          <footer className="note-window-foot">
            {saveError !== null && <span className="note-window-error">保存失败：{saveError}</span>}
            <span className="note-window-hint">{dirty ? '有未保存的修改' : '没有未保存的修改'}</span>
            <span className="spacer" />
            <button type="button" className="btn" onClick={requestClose}>
              取消
            </button>
            <button type="button" className="btn primary" disabled={saving || !dirty} onClick={() => void save()}>
              保存
            </button>
          </footer>
        </>
      )}
    </div>
  )
}
