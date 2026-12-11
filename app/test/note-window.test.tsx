// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { LibraryNote } from '@shared/library'
import type { Settings } from '@shared/settings'

/**
 * 笔记编辑独立窗口（?view=note-editor）的渲染测试：
 * 读取笔记、保存写回、保存后不关闭窗口（只由取消/关闭按钮结束）。
 */

const SETTINGS: Settings = {
  version: 1,
  theme: 'dark',
  ai: { enabled: false, presentation: 'dock', dockWidth: 440 },
  modules: { hotReload: true, showApiVersion: false },
  layout: { sidebarWidth: 220 },
  updatedAt: '2026-12-11T00:00:00.000Z',
}

const NOTE: LibraryNote = {
  id: '9f1c2c1e-1111-4a2b-8c3d-000000000021',
  title: '窗口笔记',
  body: '原正文',
  tags: ['C++'],
  createdAt: '2026-12-11T00:00:00.000Z',
  updatedAt: '2026-12-11T00:00:00.000Z',
}

let updates: unknown[] = []

afterEach(cleanup)

beforeEach(() => {
  updates = []
  window.history.replaceState({}, '', `?view=note-editor&note=${NOTE.id}`)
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

  window.workbench = {
    invoke: async (channel: string, payload?: unknown) => {
      if (channel === 'settings:get') return { ok: true, value: SETTINGS }
      if (channel === 'library:note:get') {
        return { ok: true, value: { note: NOTE } }
      }
      if (channel === 'library:note:update') {
        updates.push(payload)
        return {
          ok: true,
          value: {
            document: {
              version: 2,
              notes: [
                {
                  id: NOTE.id,
                  title: NOTE.title,
                  tags: NOTE.tags,
                  createdAt: NOTE.createdAt,
                  updatedAt: NOTE.updatedAt,
                },
              ],
              links: [],
              attachments: [],
            },
          },
        }
      }
      return { ok: false, error: { code: 'unknown_channel', message: channel } }
    },
    meta: {
      host: 'electron',
      platform: 'win32',
      versions: { electron: '44.7.0', chrome: '140.0.0', node: '24.0.0' },
    },
  }
})

describe('笔记编辑窗口', () => {
  it('读取笔记，保存后写回接口且窗口内容保持打开', async () => {
    const { NoteEditorWindow } = await import('../src/renderer/src/shell/NoteEditorWindow')
    render(<NoteEditorWindow />)

    await waitFor(() =>
      expect((screen.getByLabelText('笔记标题') as HTMLInputElement).value).toBe('窗口笔记'),
    )
    expect((screen.getByLabelText('笔记正文') as HTMLTextAreaElement).value).toBe('原正文')

    fireEvent.change(screen.getByLabelText('笔记正文'), { target: { value: '窗口里改的正文' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))

    await waitFor(() => expect(updates).toHaveLength(1))
    expect(updates[0]).toMatchObject({
      id: NOTE.id,
      title: '窗口笔记',
      body: '窗口里改的正文',
      tags: ['C++'],
    })

    // 保存后不关闭窗口，并显示已保存状态
    expect(screen.getByLabelText('笔记正文')).toBeDefined()
    expect(document.querySelector('.note-window-saved')?.textContent).toContain('已保存')
    expect((screen.getByRole('button', { name: '保存' }) as HTMLButtonElement).disabled).toBe(true)
  })
})
