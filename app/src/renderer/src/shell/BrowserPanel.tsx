import { createElement, useCallback, useEffect, useState } from 'react'
import { workbench } from '../lib/bridge'
import { Icon } from './Icon'

/**
 * 浏览器面板：地址栏 + 多标签页。
 *
 * 本质是通用网页浏览器（不再绑定某个 AI 站点）：
 * - Electron 宿主用 `<webview>`（独立 WebContents，不受目标站点 iframe 限制）；
 * - Web 宿主退回 `<iframe>`，被站点拒绝时提示换桌面版。
 * - 标签页与当前地址写入 localStorage，停靠/独立窗口切换后保留。
 */

interface BrowserTab {
  readonly id: string
  url: string
}

interface TabInfo {
  loaded: boolean
  error: boolean
  title: string
  /** 页面内部跳转后的实际地址（地址栏同步用，不回写 tab.url）。 */
  currentUrl: string
}

const STORAGE_KEY = 'study-workbench.browser.v1'
const MAX_TABS = 8

const EMPTY_INFO: TabInfo = { loaded: false, error: false, title: '', currentUrl: '' }

function createTabId(): string {
  return `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

function loadState(): { tabs: BrowserTab[]; activeId: string } {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw !== null) {
      const parsed = JSON.parse(raw) as { tabs?: unknown; activeId?: unknown }
      if (Array.isArray(parsed.tabs)) {
        const tabs = parsed.tabs
          .filter(
            (item): item is BrowserTab =>
              typeof item === 'object' &&
              item !== null &&
              typeof (item as BrowserTab).id === 'string' &&
              typeof (item as BrowserTab).url === 'string',
          )
          .slice(0, MAX_TABS)
        const activeId =
          typeof parsed.activeId === 'string' && tabs.some((tab) => tab.id === parsed.activeId)
            ? parsed.activeId
            : (tabs[0]?.id ?? '')
        if (tabs.length > 0) return { tabs, activeId }
      }
    }
  } catch {
    // 存储损坏时退回空浏览器
  }
  return { tabs: [], activeId: '' }
}

/** 把地址栏输入（域名 / 带协议地址）转成可加载的 URL；无效返回 null。 */
export function normalizeBrowserUrl(input: string): string | null {
  const trimmed = input.trim()
  if (trimmed === '') return null
  if (/^(https?|file):\/\//i.test(trimmed)) return trimmed
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) return null
  if (/^localhost(:\d+)?([/?#]|$)/i.test(trimmed)) return `http://${trimmed}`
  if (/^(\d{1,3}\.){3}\d{1,3}(:\d+)?([/?#]|$)/.test(trimmed)) return `http://${trimmed}`
  if (/^[^\s/?#]+\.[^\s/?#]+/.test(trimmed)) return `https://${trimmed}`
  return null
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return url
  }
}

export function BrowserPanel(): React.ReactNode {
  const host = workbench.meta.host
  const [state, setState] = useState(loadState)
  const [address, setAddress] = useState('')
  const [hint, setHint] = useState<string | null>(null)
  const [infos, setInfos] = useState<Record<string, TabInfo>>({})

  const tabs = state.tabs
  const activeId = state.activeId
  const activeTab = tabs.find((tab) => tab.id === activeId)

  // 持久化标签页，切换停靠/独立窗口后保留
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    } catch {
      // 存储不可用时只在当前窗口内保留
    }
  }, [state])

  // 地址栏跟随当前标签页
  useEffect(() => {
    const info = activeTab === undefined ? undefined : infos[activeTab.id]
    setAddress(info?.currentUrl !== undefined && info.currentUrl !== '' ? info.currentUrl : (activeTab?.url ?? ''))
  }, [activeTab?.id, activeTab?.url, infos])

  const updateInfo = useCallback((tabId: string, patch: Partial<TabInfo>) => {
    setInfos((previous) => ({
      ...previous,
      [tabId]: { ...(previous[tabId] ?? EMPTY_INFO), ...patch },
    }))
  }, [])

  const bindWebview = useCallback(
    (node: HTMLElement | null, tabId: string): void => {
      if (node === null || node.dataset['wbBound'] === '1') return
      node.dataset['wbBound'] = '1'
      node.addEventListener('did-finish-load', () => {
        updateInfo(tabId, { loaded: true, error: false })
      })
      node.addEventListener('did-fail-load', () => {
        updateInfo(tabId, { loaded: false, error: true })
      })
      node.addEventListener('did-navigate', (event: Event) => {
        const url = (event as Event & { url?: string }).url
        if (typeof url === 'string' && url !== '') {
          updateInfo(tabId, { currentUrl: url, loaded: true, error: false })
        }
      })
      node.addEventListener('page-title-updated', (event: Event) => {
        const title = (event as Event & { title?: string }).title
        if (typeof title === 'string') updateInfo(tabId, { title })
      })
    },
    [updateInfo],
  )

  const go = (): void => {
    const next = normalizeBrowserUrl(address)
    if (next === null) {
      setHint('请输入有效网址，例如 https://www.example.com')
      return
    }
    setHint(null)
    if (activeTab === undefined) {
      const tab: BrowserTab = { id: createTabId(), url: next }
      setState({ tabs: [...tabs, tab], activeId: tab.id })
      return
    }
    setState({
      tabs: tabs.map((tab) => (tab.id === activeTab.id ? { ...tab, url: next } : tab)),
      activeId,
    })
  }

  const addTab = (): void => {
    const tab: BrowserTab = { id: createTabId(), url: '' }
    setState({ tabs: [...tabs.slice(-(MAX_TABS - 1)), tab], activeId: tab.id })
    setHint(null)
  }

  const selectTab = (tabId: string): void => {
    setState({ tabs, activeId: tabId })
  }

  const closeTab = (tabId: string): void => {
    const index = tabs.findIndex((tab) => tab.id === tabId)
    const nextTabs = tabs.filter((tab) => tab.id !== tabId)
    const nextActive =
      tabId === activeId ? (nextTabs[index] ?? nextTabs[index - 1] ?? nextTabs[0])?.id ?? '' : activeId
    setState({ tabs: nextTabs, activeId: nextActive })
  }

  const label = (tab: BrowserTab): string => {
    const info = infos[tab.id]
    if (info?.title !== undefined && info.title.trim() !== '') return info.title
    const url = info?.currentUrl !== undefined && info.currentUrl !== '' ? info.currentUrl : tab.url
    return url === '' ? '新标签页' : hostOf(url)
  }

  return (
    <div className="browser">
      <div className="browser-bar">
        <input
          className="browser-address"
          value={address}
          placeholder="输入网址，回车打开"
          aria-label="浏览器地址"
          spellCheck={false}
          onChange={(event) => {
            setAddress(event.target.value)
            setHint(null)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') go()
          }}
        />
        <button type="button" className="btn" onClick={go}>
          前往
        </button>
        <button type="button" className="btn ghost icon" aria-label="新建标签页" title="新建标签页" onClick={addTab}>
          <Icon name="plus" size={14} />
        </button>
      </div>

      {tabs.length > 0 && (
        <div className="browser-tabs" role="tablist" aria-label="浏览器标签页">
          {tabs.map((tab) => (
            <div key={tab.id} className={`browser-tab${tab.id === activeId ? ' on' : ''}`}>
              <button
                type="button"
                className="browser-tab-main"
                role="tab"
                aria-selected={tab.id === activeId}
                title={tab.url}
                onClick={() => selectTab(tab.id)}
              >
                {label(tab)}
              </button>
              <button
                type="button"
                className="browser-tab-close"
                aria-label={`关闭标签页 ${label(tab)}`}
                title="关闭标签页"
                onClick={() => closeTab(tab.id)}
              >
                <Icon name="close" size={11} />
              </button>
            </div>
          ))}
        </div>
      )}

      {hint !== null && <div className="browser-hint">{hint}</div>}

      <div className="browser-frames">
        {tabs.length === 0 && (
          <div className="browser-empty">
            <Icon name="globe" size={40} />
            <div className="t">输入网址开始浏览</div>
            <div className="d">地址栏在上方；点「+」可以同时打开多个标签页。</div>
          </div>
        )}
        {tabs.map((tab) => {
          if (tab.url === '') {
            return tab.id === activeId ? (
              <div key={tab.id} className="browser-empty">
                <Icon name="globe" size={40} />
                <div className="t">新标签页</div>
                <div className="d">在上方输入网址，回车打开。</div>
              </div>
            ) : null
          }
          const info = infos[tab.id]
          const active = tab.id === activeId
          const frameStyle = {
            display: active ? (host === 'electron' ? 'flex' : 'block') : 'none',
          }
          const frame =
            host === 'electron'
              ? createElement('webview', {
                  key: tab.id,
                  className: 'ai-frame',
                  style: frameStyle,
                  src: tab.url,
                  partition: 'persist:ai',
                  allowpopups: '',
                  title: label(tab),
                  ref: (node: HTMLElement | null) => bindWebview(node, tab.id),
                })
              : createElement('iframe', {
                  key: tab.id,
                  className: 'ai-frame',
                  style: frameStyle,
                  src: tab.url,
                  title: label(tab),
                  referrerPolicy: 'no-referrer',
                  sandbox:
                    'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox',
                  onLoad: () => updateInfo(tab.id, { loaded: true, error: false }),
                })
          return (
            <div key={tab.id} className={`browser-frame${active ? ' on' : ''}`}>
              {frame}
              {active && info?.error === true && (
                <div className="browser-error">
                  <div className="t">页面无法访问</div>
                  <div className="d">
                    {host === 'electron'
                      ? '请检查网址与网络；部分站点会拒绝被内嵌。'
                      : '该站点不允许被内嵌，桌面版可用内置视图打开。'}
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
