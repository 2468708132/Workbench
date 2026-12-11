// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { LibraryLink, LibraryNote, LibraryNoteSummary } from '@shared/library'
import type { Settings } from '@shared/settings'
import type { SystemInfo } from '@shared/ipc'

/**
 * 外壳渲染冒烟测试。
 *
 * 目的不是覆盖视觉，而是保证「挂载不炸、关键结构在、导航可用」——
 * 这类问题在没有浏览器可视验证时最容易漏掉。
 */

const SETTINGS: Settings = {
  version: 1,
  theme: 'dark',
  ai: { enabled: false, presentation: 'dock', dockWidth: 440 },
  modules: { hotReload: true, showApiVersion: false },
  layout: { sidebarWidth: 220 },
  updatedAt: '2026-12-11T00:00:00.000Z',
}

const SYSTEM_INFO: SystemInfo = {
  appVersion: '0.1.0-test',
  electron: 'n/a（测试）',
  chrome: 'n/a',
  node: '24.0.0',
  platform: 'win32',
  arch: 'x64',
  dataDir: 'C:\\test\\StudyWorkbench',
  logFile: 'C:\\test\\StudyWorkbench\\logs\\main.log',
  packaged: false,
}

// Vitest 默认不暴露全局钩子，RTL 的自动清理不会生效，这里显式注册
afterEach(cleanup)

/** 记录 settings:update 的补丁；桥接模块在首次 import 时缓存了 window.workbench，
 *  所以通过模块级变量共享，而不是在每个用例里替换桥对象。 */
let updatePatches: unknown[] = []
/** 可被单个用例覆盖的当前设置（桥接缓存了首次注入的对象，这里用变量联动）。 */
let currentSettings: Settings = SETTINGS
/** AI 独立窗口事件订阅者（模拟预加载桥的 onAiPopupEvent）。 */
const popupHandlers: Array<(event: 'closed' | 'dock') => void> = []
/** 资料页 mock 状态：笔记与链接列表、update 入参。 */
let libraryNotes: LibraryNote[] = []
let libraryLinks: LibraryLink[] = []
let noteUpdates: unknown[] = []
let linkUpdates: unknown[] = []
/** 复制按钮写入的内容（jsdom 没有剪贴板）。 */
let copiedText: string[] = []

const NEW_NOTE_ID = '9f1c2c1e-1111-4a2b-8c3d-000000000001'
const NEW_LINK_ID = '9f1c2c1e-1111-4a2b-8c3d-0000000000aa'

function toSummary(note: LibraryNote): LibraryNoteSummary {
  const { body: _body, ...summary } = note
  return summary
}

function librarySnapshot(): {
  document: { version: 2; notes: LibraryNoteSummary[]; links: LibraryLink[]; attachments: [] }
} {
  return {
    document: {
      version: 2,
      notes: libraryNotes.map(toSummary),
      links: libraryLinks,
      attachments: [],
    },
  }
}

beforeEach(() => {
  updatePatches = []
  currentSettings = SETTINGS
  popupHandlers.length = 0
  libraryNotes = []
  libraryLinks = []
  noteUpdates = []
  linkUpdates = []
  copiedText = []
  localStorage.clear()
  // jsdom 没有实现这两项，外壳代码会用到
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }),
  })
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: async (text: string) => {
        copiedText.push(text)
      },
    },
  })
  Element.prototype.scrollTo = () => undefined

  window.workbench = {
    invoke: async (channel: string, payload?: unknown) => {
      if (channel === 'settings:get') return { ok: true, value: currentSettings }
      if (channel === 'settings:update') {
        updatePatches.push(payload)
        return { ok: true, value: currentSettings }
      }
      if (channel === 'system:info') return { ok: true, value: SYSTEM_INFO }
      if (channel === 'modules:list' || channel === 'modules:reload' || channel === 'modules:set-enabled') {
        return { ok: true, value: { modules: [] } }
      }
      if (channel === 'library:get') {
        return { ok: true, value: librarySnapshot() }
      }
      if (channel === 'library:note:get') {
        const id = (payload as { id: string }).id
        const note = libraryNotes.find((item) => item.id === id)
        if (note === undefined) {
          return { ok: false, error: { code: 'library_not_found', message: id } }
        }
        return { ok: true, value: { note } }
      }
      if (channel === 'library:note:search') {
        const keyword = (payload as { keyword: string }).keyword.toLowerCase()
        const ids = libraryNotes
          .filter((note) =>
            `${note.title} ${note.body} ${note.tags.join(' ')}`.toLowerCase().includes(keyword),
          )
          .map((note) => note.id)
        return { ok: true, value: { ids } }
      }
      if (channel === 'library:note:create') {
        const now = '2026-12-11T00:00:00.000Z'
        libraryNotes = [
          { id: NEW_NOTE_ID, title: '', body: '', tags: [], createdAt: now, updatedAt: now },
        ]
        return { ok: true, value: librarySnapshot() }
      }
      if (channel === 'library:note:update') {
        noteUpdates.push(payload)
        const input = payload as { id: string; title: string; body: string; tags: string[] }
        libraryNotes = libraryNotes.map((note) =>
          note.id === input.id
            ? {
                ...note,
                title: input.title,
                body: input.body,
                tags: input.tags,
                updatedAt: '2026-12-11T00:01:00.000Z',
              }
            : note,
        )
        return { ok: true, value: librarySnapshot() }
      }
      if (channel === 'library:link:update') {
        linkUpdates.push(payload)
        const input = payload as { id: string; title: string; url: string; tags: string[] }
        libraryLinks = libraryLinks.map((link) =>
          link.id === input.id
            ? { ...link, title: input.title, url: input.url, tags: input.tags }
            : link,
        )
        return { ok: true, value: librarySnapshot() }
      }
      return { ok: false, error: { code: 'unknown_channel', message: channel } }
    },
    onAiPopupEvent(listener: (event: 'closed' | 'dock') => void) {
      popupHandlers.push(listener)
      return () => {
        const index = popupHandlers.indexOf(listener)
        if (index >= 0) popupHandlers.splice(index, 1)
      }
    },
    meta: { host: 'web', platform: 'test', versions: { electron: 'n/a', chrome: 'n/a', node: 'n/a' } },
  }
})

async function renderApp(): Promise<void> {
  const { App } = await import('../src/renderer/src/App')
  render(<App />)
  await waitFor(() => expect(screen.getByText('学习工作台')).toBeDefined())
}

describe('应用外壳', () => {
  it('渲染出顶栏、左侧栏与概览页', async () => {
    await renderApp()

    expect(screen.getByText('学习工作台')).toBeDefined()
    // 顶栏不再显示阶段标签
    expect(screen.queryByText('阶段 4 · 资料与笔记')).toBeNull()

    // 左侧栏核心入口
    expect(screen.getByRole('button', { name: '概览' })).toBeDefined()
    expect(screen.getByRole('button', { name: '资料' })).toBeDefined()
    expect(screen.getByRole('button', { name: '模块管理' })).toBeDefined()

    // 概览页三个区块
    expect(screen.getByText('继续上次')).toBeDefined()
    expect(screen.getByText('我的模块')).toBeDefined()
    expect(screen.getByText('最近资料')).toBeDefined()
  })

  it('浏览器入口未启用时顶栏按钮为禁用态', async () => {
    await renderApp()

    const browserButton = screen.getByRole('button', { name: '浏览器' })
    expect(browserButton.hasAttribute('disabled')).toBe(true)
  })

  it('点击左侧栏「资料」切到资料页', async () => {
    await renderApp()

    screen.getByRole('button', { name: '资料' }).click()

    await waitFor(() => expect(screen.getByText('新建笔记')).toBeDefined())
    expect(screen.getByRole('button', { name: '笔记' })).toBeDefined()
    expect(screen.getByRole('button', { name: '链接' })).toBeDefined()
    expect(screen.getByRole('button', { name: '附件' })).toBeDefined()
  })

  it('阅读态正文放在固定显示框里，编辑按钮打开弹窗', async () => {
    const now = '2026-12-11T00:00:00.000Z'
    libraryNotes = [
      { id: NEW_NOTE_ID, title: '已有笔记', body: '正文内容', tags: ['C++'], createdAt: now, updatedAt: now },
    ]

    await renderApp()
    screen.getByRole('button', { name: '资料' }).click()

    await waitFor(() => expect(screen.getAllByText('已有笔记').length).toBeGreaterThan(0))
    await waitFor(() => expect(document.querySelector('.note-body-view')?.textContent).toBe('正文内容'))
    expect(screen.getByRole('button', { name: '页内编辑' })).toBeDefined()

    fireEvent.click(screen.getByRole('button', { name: '编辑' }))

    await waitFor(() => expect(screen.getByRole('dialog', { name: '编辑笔记' })).toBeDefined())
    expect((screen.getByLabelText('笔记标题') as HTMLInputElement).value).toBe('已有笔记')
  })

  it('笔记弹窗是模态：点遮罩与按 Esc 都不关闭', async () => {
    await renderApp()
    screen.getByRole('button', { name: '资料' }).click()
    await waitFor(() => expect(screen.getByText('新建笔记')).toBeDefined())

    fireEvent.click(screen.getByRole('button', { name: '新建笔记' }))
    await waitFor(() => expect(screen.getByRole('dialog', { name: '编辑笔记' })).toBeDefined())

    fireEvent.click(document.querySelector('.dialog-mask') as HTMLElement)
    expect(screen.getByRole('dialog', { name: '编辑笔记' })).toBeDefined()

    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.getByRole('dialog', { name: '编辑笔记' })).toBeDefined()

    // 只有右上角关闭按钮可以关闭
    fireEvent.click(screen.getByRole('button', { name: '关闭编辑弹窗' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '编辑笔记' })).toBeNull())
  })

  it('弹窗保存后写回更新接口、保持打开并显示已保存', async () => {
    await renderApp()
    screen.getByRole('button', { name: '资料' }).click()
    await waitFor(() => expect(screen.getByText('新建笔记')).toBeDefined())

    fireEvent.click(screen.getByRole('button', { name: '新建笔记' }))
    await waitFor(() => expect(screen.getByRole('dialog', { name: '编辑笔记' })).toBeDefined())

    fireEvent.change(screen.getByLabelText('笔记标题'), { target: { value: '弹窗笔记' } })
    fireEvent.change(screen.getByLabelText('笔记正文'), { target: { value: '第一行\n第二行' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))

    await waitFor(() => expect(noteUpdates).toHaveLength(1))
    expect(noteUpdates[0]).toMatchObject({
      id: NEW_NOTE_ID,
      title: '弹窗笔记',
      body: '第一行\n第二行',
      tags: [],
    })

    // 保存后不关闭：只由取消/关闭按钮结束
    expect(screen.getByRole('dialog', { name: '编辑笔记' })).toBeDefined()
    expect(document.querySelector('.note-dialog-saved')?.textContent).toContain('已保存')

    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '编辑笔记' })).toBeNull())
  })

  it('链接可以编辑与复制', async () => {
    const now = '2026-12-11T00:00:00.000Z'
    libraryLinks = [
      { id: NEW_LINK_ID, title: '旧标题', url: 'https://example.com/old', tags: ['工具'], createdAt: now },
    ]

    await renderApp()
    screen.getByRole('button', { name: '资料' }).click()
    await waitFor(() => expect(screen.getByText('新建笔记')).toBeDefined())
    screen.getByRole('button', { name: '链接' }).click()

    await waitFor(() => expect(screen.getByText('旧标题')).toBeDefined())

    fireEvent.click(screen.getByRole('button', { name: '复制' }))
    await waitFor(() => expect(copiedText).toContain('https://example.com/old'))

    fireEvent.click(screen.getByRole('button', { name: '编辑' }))
    const dialog = await screen.findByRole('dialog', { name: '编辑链接' })

    fireEvent.change(within(dialog).getByLabelText('链接标题'), { target: { value: '新标题' } })
    fireEvent.change(within(dialog).getByLabelText('链接地址'), {
      target: { value: 'https://example.com/new' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: '保存' }))

    await waitFor(() => expect(linkUpdates).toHaveLength(1))
    expect(linkUpdates[0]).toMatchObject({
      id: NEW_LINK_ID,
      title: '新标题',
      url: 'https://example.com/new',
    })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '编辑链接' })).toBeNull())
  })

  it('设置页展示真实数据目录', async () => {
    await renderApp()

    screen.getByRole('button', { name: '打开设置' }).click()

    await waitFor(() => expect(screen.getByText('启用浏览器入口')).toBeDefined())
    expect(screen.getByText(SYSTEM_INFO.dataDir)).toBeDefined()
  })

  it('分栏条可用方向键调整宽度并提交设置', async () => {
    await renderApp()
    const splitters = screen.getAllByRole('separator')
    expect(splitters).toHaveLength(1)

    fireEvent.keyDown(splitters[0] as HTMLElement, { key: 'ArrowRight' })

    await waitFor(() => expect(updatePatches).toHaveLength(1))
    expect(updatePatches[0]).toEqual({ layout: { sidebarWidth: 228 } })
  })

  it('浏览器面板：地址栏打开标签页，可新建与关闭', async () => {
    currentSettings = { ...SETTINGS, ai: { ...SETTINGS.ai, enabled: true } }

    await renderApp()
    await waitFor(() => expect(document.querySelector('.browser')).not.toBeNull())
    expect(document.querySelectorAll('.browser-tab')).toHaveLength(0)
    expect(screen.getByText('输入网址开始浏览')).toBeDefined()

    // 地址栏输入域名（自动补 https://）后回车
    fireEvent.change(screen.getByLabelText('浏览器地址'), { target: { value: 'example.com/docs' } })
    fireEvent.keyDown(screen.getByLabelText('浏览器地址'), { key: 'Enter' })
    await waitFor(() => expect(screen.getByRole('tab').textContent).toBe('example.com'))

    // 新建标签页，切到空白页
    fireEvent.click(screen.getByRole('button', { name: '新建标签页' }))
    await waitFor(() => expect(document.querySelectorAll('.browser-tab')).toHaveLength(2))
    expect(document.querySelector('.browser-empty .t')?.textContent).toBe('新标签页')

    // 关闭当前空白标签页，回到第一个
    fireEvent.click(screen.getByRole('button', { name: '关闭标签页 新标签页' }))
    await waitFor(() => expect(document.querySelectorAll('.browser-tab')).toHaveLength(1))
    expect(screen.getByRole('tab').textContent).toBe('example.com')
  })

  it('浏览器弹层是非模态：没有遮罩，主界面仍可继续操作', async () => {
    currentSettings = {
      ...SETTINGS,
      ai: { ...SETTINGS.ai, enabled: true, presentation: 'modal' },
    }

    await renderApp()
    await waitFor(() => expect(document.querySelector('.ai-host')).not.toBeNull())

    // 非模态的关键：没有覆盖全屏的遮罩层
    expect(document.querySelector('.ai-backdrop')).toBeNull()

    // 弹窗打开时左侧导航依然可用
    screen.getByRole('button', { name: '资料' }).click()
    await waitFor(() => expect(screen.getByText('新建笔记')).toBeDefined())
  })

  it('独立窗口的 closed / dock 事件会同步回主窗口状态', async () => {
    currentSettings = {
      ...SETTINGS,
      ai: { ...SETTINGS.ai, enabled: true, presentation: 'modal' },
    }

    await renderApp()
    await waitFor(() => expect(document.querySelector('.ai-host.modal')).not.toBeNull())
    expect(popupHandlers).toHaveLength(1)

    // 用户关掉独立窗口 → 主窗口收起 AI 面板
    act(() => popupHandlers.forEach((handler) => handler('closed')))
    await waitFor(() => expect(document.querySelector('.ai-host.hidden')).not.toBeNull())

    // 点「停靠」→ 主窗口切回停靠形态，并把 presentation 落盘
    act(() => popupHandlers.forEach((handler) => handler('dock')))
    await waitFor(() => expect(document.querySelector('.ai-host.modal')).toBeNull())
    expect(
      updatePatches.some((patch) => {
        const ai = (patch as { ai?: { presentation?: string } }).ai
        return ai?.presentation === 'dock'
      }),
    ).toBe(true)
  })
})
