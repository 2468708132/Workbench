import { useCallback, useEffect, useMemo, useState } from 'react'
import type { LibraryDocument, LibraryLink, LibraryNote } from '@shared/library'
import { workbench } from '../lib/bridge'
import { copyText } from '../lib/clipboard'
import { describeError, invoke } from '../lib/ipc'
import { splitTagInput } from '../lib/tags'
import { Icon } from '../shell/Icon'
import { useShell } from '../state/shell'
import { LinkEditorDialog } from './LinkEditorDialog'
import type { LinkEditValue } from './LinkEditorDialog'
import { NoteEditorDialog } from './NoteEditorDialog'
import type { NoteEditValue } from './NoteEditorDialog'

type Segment = 'notes' | 'links' | 'attachments'

const SEGMENTS: ReadonlyArray<{ value: Segment; label: string }> = [
  { value: 'notes', label: '笔记' },
  { value: 'links', label: '链接' },
  { value: 'attachments', label: '附件' },
]

function formatTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('zh-CN', { hour12: false })
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${bytes} B`
}

interface EditDraft {
  readonly noteId: string
  title: string
  body: string
  tags: string
}

/** 资料：笔记 / 链接 / 附件，数据真实落盘在数据目录的 library/ 下。 */
export function LibraryPage(): React.ReactNode {
  const { toast } = useShell()
  const host = workbench.meta.host
  const canUseNative = host === 'electron'

  const [document, setDocument] = useState<LibraryDocument | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [segment, setSegment] = useState<Segment>('notes')
  const [query, setQuery] = useState('')
  const [activeTag, setActiveTag] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState('')
  /** 当前笔记的正文：列表只拿摘要，打开时才经 library:note:get 读文件。 */
  const [activeNote, setActiveNote] = useState<LibraryNote | null>(null)
  const [noteError, setNoteError] = useState<string | null>(null)
  /** 笔记保存/窗口关闭后让正文重新读取。 */
  const [contentTick, setContentTick] = useState(0)
  /** 正文命中搜索的笔记 id；标题/标签命中仍在本地即时过滤。 */
  const [searchIds, setSearchIds] = useState<ReadonlySet<string>>(new Set())
  const [editing, setEditing] = useState<EditDraft | null>(null)
  const [editorOpen, setEditorOpen] = useState(false)
  const [linkEditing, setLinkEditing] = useState<LibraryLink | null>(null)
  const [busy, setBusy] = useState(false)
  const [linkForm, setLinkForm] = useState({ title: '', url: '', tags: '' })

  useEffect(() => {
    let cancelled = false
    void invoke('library:get', undefined)
      .then((result) => {
        if (!cancelled) setDocument(result.document)
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(describeError(error))
      })
    return () => {
      cancelled = true
    }
  }, [])

  // 笔记编辑窗口关闭后重新读取资料：窗口里可能已经保存过
  useEffect(() => {
    return workbench.onNoteEditorEvent?.(() => {
      void invoke('library:get', undefined)
        .then((result) => setDocument(result.document))
        .catch(() => undefined)
      setContentTick((value) => value + 1)
    })
  }, [])

  const keyword = query.trim().toLowerCase()

  // 正文搜索是异步的：只读标题/标签不入盘，正文命中由服务读笔记文件后返回。
  useEffect(() => {
    if (keyword === '') {
      setSearchIds(new Set())
      return undefined
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      void invoke('library:note:search', { keyword })
        .then((result) => {
          if (!cancelled) setSearchIds(new Set(result.ids))
        })
        .catch(() => {
          if (!cancelled) setSearchIds(new Set())
        })
    }, 250)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [keyword, document])

  const allTags = useMemo(() => {
    const tags = new Set<string>()
    for (const note of document?.notes ?? []) for (const tag of note.tags) tags.add(tag)
    return [...tags].sort((left, right) => left.localeCompare(right))
  }, [document])

  const notes = useMemo(() => {
    const list = document?.notes ?? []
    return list.filter((note) => {
      if (activeTag !== null && !note.tags.includes(activeTag)) return false
      if (keyword === '') return true
      const localHit = `${note.title} ${note.tags.join(' ')}`.toLowerCase().includes(keyword)
      return localHit || searchIds.has(note.id)
    })
  }, [activeTag, document, keyword, searchIds])

  const activeSummary = notes.find((note) => note.id === selectedId) ?? notes[0]

  // 选中笔记变化、或保存后，按 id 读取这一条笔记的正文文件。
  useEffect(() => {
    const id = activeSummary?.id
    if (id === undefined) {
      setActiveNote(null)
      setNoteError(null)
      return undefined
    }

    let cancelled = false
    setActiveNote(null)
    setNoteError(null)
    void invoke('library:note:get', { id })
      .then((result) => {
        if (!cancelled) setActiveNote(result.note)
      })
      .catch((error: unknown) => {
        if (!cancelled) setNoteError(describeError(error))
      })
    return () => {
      cancelled = true
    }
  }, [activeSummary?.id, contentTick])

  const links = useMemo(() => {
    const list = document?.links ?? []
    return list.filter((link) => {
      if (activeTag !== null && !link.tags.includes(activeTag)) return false
      if (keyword === '') return true
      return `${link.title} ${link.url} ${link.tags.join(' ')}`.toLowerCase().includes(keyword)
    })
  }, [activeTag, document, keyword])

  const attachments = useMemo(() => {
    const list = document?.attachments ?? []
    return list.filter((file) => keyword === '' || file.name.toLowerCase().includes(keyword))
  }, [document, keyword])

  const run = useCallback(
    async (task: () => Promise<LibraryDocument>, label: string): Promise<LibraryDocument | null> => {
      setBusy(true)
      try {
        const next = await task()
        setDocument(next)
        return next
      } catch (error) {
        toast(`${label}：${describeError(error)}`)
        return null
      } finally {
        setBusy(false)
      }
    },
    [toast],
  )

  /** 打开笔记编辑：桌面版用独立模态窗口（可拖出主窗口区域），Web 宿主退回页面内弹窗。 */
  const openNoteEditor = (noteId: string): void => {
    if (!canUseNative) {
      setEditorOpen(true)
      return
    }
    void invoke('note:editor:open', { noteId }).catch((error: unknown) => {
      toast(`打开编辑窗口失败：${describeError(error)}`)
    })
  }

  const startEdit = useCallback((note: LibraryNote) => {
    setEditing({ noteId: note.id, title: note.title, body: note.body, tags: note.tags.join('，') })
  }, [])

  /** 提交一次笔记更新；成功返回 true，失败已由 run 弹出提示。 */
  const persistNote = useCallback(
    async (id: string, value: NoteEditValue): Promise<boolean> => {
      const next = await run(
        async () =>
          (
            await invoke('library:note:update', {
              id,
              title: value.title,
              body: value.body,
              tags: value.tags,
            })
          ).document,
        '保存笔记失败',
      )
      if (next !== null) setContentTick((value) => value + 1)
      return next !== null
    },
    [run],
  )

  const createNote = async (): Promise<void> => {
    setBusy(true)
    try {
      const result = await invoke('library:note:create', {})
      setDocument(result.document)
      const fresh = result.document.notes[0]
      if (fresh !== undefined) {
        setSelectedId(fresh.id)
        setEditing(null)
        setContentTick((value) => value + 1)
        if (canUseNative) openNoteEditor(fresh.id)
        else setEditorOpen(true)
      }
      toast('已新建笔记')
    } catch (error) {
      toast(`新建笔记失败：${describeError(error)}`)
    } finally {
      setBusy(false)
    }
  }

  const saveEdit = async (): Promise<void> => {
    if (editing === null) return
    const saved = await persistNote(editing.noteId, {
      title: editing.title,
      body: editing.body,
      tags: splitTagInput(editing.tags),
    })
    if (saved) {
      setEditing(null)
      toast('笔记已保存')
    }
  }

  const saveFromDialog = async (value: NoteEditValue): Promise<boolean> => {
    if (activeNote === null) return false
    const saved = await persistNote(activeNote.id, value)
    if (saved) {
      setEditing(null)
      toast('笔记已保存')
    }
    return saved
  }

  const deleteNote = async (id: string): Promise<void> => {
    if (!window.confirm('删除这条笔记？此操作不可撤销。')) return
    const next = await run(async () => (await invoke('library:note:delete', { id })).document, '删除笔记失败')
    if (next !== null) {
      setEditing(null)
      setEditorOpen(false)
      setSelectedId(next.notes[0]?.id ?? '')
      setActiveNote(null)
      setContentTick((value) => value + 1)
      toast('笔记已删除')
    }
  }

  const addLink = async (): Promise<void> => {
    const title = linkForm.title.trim()
    const url = linkForm.url.trim()
    if (title === '' || url === '') {
      toast('标题和链接都要填')
      return
    }
    if (!/^https?:\/\//i.test(url)) {
      toast('链接要以 http:// 或 https:// 开头')
      return
    }
    const next = await run(
      async () =>
        (
          await invoke('library:link:add', {
            title,
            url,
            tags: splitTagInput(linkForm.tags),
          })
        ).document,
      '添加链接失败',
    )
    if (next !== null) {
      setLinkForm({ title: '', url: '', tags: '' })
      toast('链接已添加')
    }
  }

  const deleteLink = async (id: string): Promise<void> => {
    if (!window.confirm('删除这条链接？')) return
    await run(async () => (await invoke('library:link:delete', { id })).document, '删除链接失败')
  }

  const saveLinkEdit = async (value: LinkEditValue): Promise<void> => {
    if (linkEditing === null) return
    const next = await run(
      async () =>
        (
          await invoke('library:link:update', {
            id: linkEditing.id,
            title: value.title,
            url: value.url,
            tags: value.tags,
          })
        ).document,
      '更新链接失败',
    )
    if (next !== null) {
      setLinkEditing(null)
      toast('链接已更新')
    }
  }

  const copyLink = async (link: LibraryLink): Promise<void> => {
    const copied = await copyText(link.url)
    toast(copied ? '链接已复制到剪贴板' : '复制失败，请手动选择链接地址')
  }

  const importAttachment = async (): Promise<void> => {
    setBusy(true)
    try {
      const result = await invoke('library:attachment:import', undefined)
      setDocument(result.document)
      toast(result.imported > 0 ? `已导入 ${result.imported} 个附件` : '未选择文件')
    } catch (error) {
      toast(`导入附件失败：${describeError(error)}`)
    } finally {
      setBusy(false)
    }
  }

  const openAttachment = async (id: string): Promise<void> => {
    try {
      await invoke('library:attachment:open', { id })
    } catch (error) {
      toast(`打开附件失败：${describeError(error)}`)
    }
  }

  const deleteAttachment = async (id: string): Promise<void> => {
    if (!window.confirm('删除这个附件？文件会一并删除。')) return
    await run(async () => (await invoke('library:attachment:delete', { id })).document, '删除附件失败')
  }

  /** 单条笔记导出为 Markdown（只导出笔记本身，不包含链接与附件）。 */
  const exportNote = async (id: string): Promise<void> => {
    try {
      const result = await invoke('library:note:export', { id })
      if (result.path === null) toast('已取消导出')
      else toast(`已导出到 ${result.path}`)
    } catch (error) {
      toast(`导出失败：${describeError(error)}`)
    }
  }

  if (loadError !== null) {
    return (
      <div className="page">
        <div className="errorbox">
          <div className="t">资料加载失败</div>
          <div className="d">{loadError}</div>
          <button type="button" className="btn primary" onClick={() => window.location.reload()}>
            重新加载
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>资料</h1>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
        <div className="seg lg">
          {SEGMENTS.map((item) => (
            <button
              key={item.value}
              type="button"
              className={segment === item.value ? 'on' : ''}
              onClick={() => setSegment(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <label className="search">
          <Icon name="search" size={14} />
          <input
            value={query}
            placeholder="搜索标题、正文或标签"
            aria-label="搜索资料"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        {allTags.length > 0 && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`chip ${activeTag === null ? 'brand' : ''}`}
              onClick={() => setActiveTag(null)}
            >
              全部
            </button>
            {allTags.map((tag) => (
              <button
                key={tag}
                type="button"
                className={`chip ${activeTag === tag ? 'brand' : ''}`}
                onClick={() => setActiveTag(activeTag === tag ? null : tag)}
              >
                {tag}
              </button>
            ))}
          </div>
        )}
      </div>

      {document === null && (
        <div className="skel">
          {[0, 1, 2].map((row) => (
            <div className="skel-row" key={row}>
              <div className="sk circle" />
              <div style={{ flex: 1 }}>
                <div className="sk" style={{ width: '40%', marginBottom: 8 }} />
                <div className="sk" style={{ width: '70%' }} />
              </div>
            </div>
          ))}
        </div>
      )}

      {document !== null && segment === 'notes' && (
        <div className="lib-split">
          <div className="note-list">
            <div style={{ padding: '10px 12px', borderBottom: '1px solid var(--border-l1)' }}>
              <button type="button" className="btn primary" disabled={busy} onClick={() => void createNote()}>
                <Icon name="plus" size={14} />
                新建笔记
              </button>
            </div>
            {notes.length === 0 ? (
              <div className="empty" style={{ padding: '30px 16px' }}>
                <Icon name="note" size={32} />
                <div className="t">没有匹配的笔记</div>
                <div className="d">换个关键词或标签，或者新建一条。</div>
              </div>
            ) : (
              notes.map((note) => (
                <button
                  key={note.id}
                  type="button"
                  className={`note ${activeSummary?.id === note.id ? 'on' : ''}`}
                  onClick={() => {
                    setSelectedId(note.id)
                    setEditing(null)
                  }}
                >
                  <div className="t">{note.title.trim() === '' ? '（无标题）' : note.title}</div>
                  <div className="m">
                    {note.tags.map((tag) => (
                      <span className="tag" key={tag}>
                        {tag}
                      </span>
                    ))}
                    <span>{formatTime(note.updatedAt)}</span>
                  </div>
                </button>
              ))
            )}
          </div>

          {activeSummary !== undefined && editing !== null && editing.noteId === activeSummary.id ? (
            <article className="note-detail note-editor">
              <input
                className="text-input"
                style={{ minWidth: 0, width: '100%' }}
                value={editing.title}
                placeholder="标题"
                aria-label="笔记标题"
                onChange={(event) => setEditing({ ...editing, title: event.target.value })}
              />
              <input
                className="text-input"
                style={{ minWidth: 0, width: '100%', marginTop: 8 }}
                value={editing.tags}
                placeholder="标签，用逗号分隔（例如：C++，指针）"
                aria-label="笔记标签"
                onChange={(event) => setEditing({ ...editing, tags: event.target.value })}
              />
              <textarea
                className="note-body-input"
                value={editing.body}
                placeholder="写点什么…"
                aria-label="笔记正文"
                onChange={(event) => setEditing({ ...editing, body: event.target.value })}
              />
              <div className="note-actions">
                <button type="button" className="btn primary" disabled={busy} onClick={() => void saveEdit()}>
                  保存
                </button>
                <button type="button" className="btn" onClick={() => setEditing(null)}>
                  取消
                </button>
                <span className="spacer" />
                <span className="note-body-foot">{editing.body.length} 字</span>
                <button type="button" className="btn ghost" onClick={() => void deleteNote(activeSummary.id)}>
                  删除
                </button>
              </div>
            </article>
          ) : activeSummary !== undefined && activeNote !== null && activeNote.id === activeSummary.id ? (
            <article className="note-detail">
              <h2>{activeNote.title.trim() === '' ? '（无标题）' : activeNote.title}</h2>
              <div className="meta">
                {activeNote.tags.map((tag) => (
                  <span className="tag" key={tag}>
                    {tag}
                  </span>
                ))}
                <span>更新于 {formatTime(activeNote.updatedAt)}</span>
              </div>
              <div
                className={`note-body-view${activeNote.body.trim() === '' ? ' muted' : ''}`}
                aria-label="笔记内容"
              >
                {activeNote.body.trim() === '' ? '（空笔记）' : activeNote.body}
              </div>
              <div className="note-detail-actions">
                <span className="note-body-foot">共 {activeNote.body.length} 字</span>
                <span className="spacer" />
                {canUseNative && (
                  <button
                    type="button"
                    className="btn"
                    title="把这条笔记导出为 Markdown 文件"
                    onClick={() => void exportNote(activeNote.id)}
                  >
                    <Icon name="down" size={14} />
                    导出 Markdown
                  </button>
                )}
                <button type="button" className="btn" onClick={() => startEdit(activeNote)}>
                  页内编辑
                </button>
                <button type="button" className="btn primary" onClick={() => openNoteEditor(activeNote.id)}>
                  编辑
                </button>
                <button type="button" className="btn ghost" onClick={() => void deleteNote(activeNote.id)}>
                  删除
                </button>
              </div>
            </article>
          ) : activeSummary !== undefined ? (
            <article className="note-detail">
              <div className="placeholder">
                <div className="t">{noteError === null ? '正在读取笔记…' : '笔记读取失败'}</div>
                {noteError !== null && <div>{noteError}</div>}
              </div>
            </article>
          ) : null}
        </div>
      )}

      {document !== null && segment === 'links' && (
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="card-title">添加链接</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              className="text-input"
              style={{ flex: '1 1 220px', minWidth: 0 }}
              placeholder="标题"
              aria-label="链接标题"
              value={linkForm.title}
              onChange={(event) => setLinkForm({ ...linkForm, title: event.target.value })}
            />
            <input
              className="text-input"
              style={{ flex: '2 1 320px', minWidth: 0 }}
              placeholder="https://…"
              aria-label="链接地址"
              value={linkForm.url}
              onChange={(event) => setLinkForm({ ...linkForm, url: event.target.value })}
            />
            <input
              className="text-input"
              style={{ flex: '1 1 160px', minWidth: 0 }}
              placeholder="标签"
              aria-label="链接标签"
              value={linkForm.tags}
              onChange={(event) => setLinkForm({ ...linkForm, tags: event.target.value })}
            />
            <button type="button" className="btn primary" disabled={busy} onClick={() => void addLink()}>
              添加
            </button>
          </div>
        </div>
      )}

      {document !== null && segment === 'links' && (
        links.length === 0 ? (
          <div className="empty">
            <Icon name="link" size={44} />
            <div className="t">还没有收藏链接</div>
            <div className="d">把常用文档、课程主页放进来。</div>
          </div>
        ) : (
          <div className="list">
            {links.map((link) => (
              <div key={link.id} className="row">
                <span className="row-ico">
                  <Icon name="link" size={15} />
                </span>
                <div className="row-main">
                  <div className="row-title">{link.title}</div>
                  <div className="row-sub">{link.url}</div>
                </div>
                <div className="row-tail">
                  {link.tags.map((tag) => (
                    <span className="tag" key={tag}>
                      {tag}
                    </span>
                  ))}
                  <span className="card-sub">{formatTime(link.createdAt)}</span>
                  <button type="button" className="btn" onClick={() => setLinkEditing(link)}>
                    编辑
                  </button>
                  <button type="button" className="btn" onClick={() => void copyLink(link)}>
                    复制
                  </button>
                  <button type="button" className="btn ghost" onClick={() => void deleteLink(link.id)}>
                    删除
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {document !== null && segment === 'attachments' && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
            <button
              type="button"
              className="btn primary"
              disabled={busy || !canUseNative}
              onClick={() => void importAttachment()}
              title={canUseNative ? '选择文件并复制到数据目录' : 'Web 宿主暂不支持文件选择'}
            >
              <Icon name="plus" size={14} />
              导入附件
            </button>
            {!canUseNative && <span className="muted">Web 宿主暂不支持导入与打开本地文件，桌面版可用。</span>}
          </div>

          {attachments.length === 0 ? (
            <div className="empty">
              <Icon name="file" size={44} />
              <div className="t">还没有附件</div>
              <div className="d">资料文件会复制到数据目录，模块与 AI 访问不到。</div>
            </div>
          ) : (
            <div className="list">
              {attachments.map((file) => (
                <div key={file.id} className="row">
                  <span className="row-ico">
                    <Icon name="file" size={15} />
                  </span>
                  <div className="row-main">
                    <div className="row-title">{file.name}</div>
                    <div className="row-sub">
                      {formatBytes(file.size)} · 导入于 {formatTime(file.createdAt)}
                    </div>
                  </div>
                  <div className="row-tail">
                    <button
                      type="button"
                      className="btn"
                      disabled={!canUseNative}
                      onClick={() => void openAttachment(file.id)}
                    >
                      打开
                    </button>
                    <button type="button" className="btn ghost" onClick={() => void deleteAttachment(file.id)}>
                      删除
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {linkEditing !== null && (
        <LinkEditorDialog
          key={linkEditing.id}
          link={linkEditing}
          busy={busy}
          onClose={() => setLinkEditing(null)}
          onSave={(value) => void saveLinkEdit(value)}
        />
      )}

      {editorOpen && !canUseNative && segment === 'notes' && activeNote !== null && (
        <NoteEditorDialog
          key={activeNote.id}
          note={activeNote}
          busy={busy}
          onClose={() => setEditorOpen(false)}
          onSave={saveFromDialog}
          onDelete={() => void deleteNote(activeNote.id)}
        />
      )}
    </div>
  )
}
