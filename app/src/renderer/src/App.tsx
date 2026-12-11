import { useEffect, useState } from 'react'
import {
  CONTENT_MIN_WIDTH,
  DOCK_WIDTH_DEFAULT,
  DOCK_WIDTH_MAX,
  DOCK_WIDTH_MIN,
  SIDEBAR_WIDTH_DEFAULT,
  SIDEBAR_WIDTH_MAX,
  SIDEBAR_WIDTH_MIN,
} from '@shared/settings'
import { ModulePage } from './pages/ModulePage'
import { ModulesPage } from './pages/ModulesPage'
import { LibraryPage } from './pages/LibraryPage'
import { OverviewPage } from './pages/OverviewPage'
import { SettingsPage } from './pages/SettingsPage'
import { AiLayer } from './shell/AiLayer'
import { ErrorBoundary } from './shell/ErrorBoundary'
import { Sidebar } from './shell/Sidebar'
import { Splitter } from './shell/Splitter'
import { Toasts } from './shell/Toasts'
import { Topbar } from './shell/Topbar'
import { ShellProvider, useShell } from './state/shell'

const SCOPE_LABEL: Record<string, string> = {
  overview: '概览',
  modules: '模块',
  library: '资料',
  settings: '设置',
}

function CurrentPage(): React.ReactNode {
  const { route } = useShell()

  if (route.startsWith('module:')) {
    const [moduleId = '', pageId] = route.slice('module:'.length).split(':')
    return <ModulePage moduleId={moduleId} pageId={pageId} />
  }
  if (route === 'modules') return <ModulesPage />
  if (route === 'library') return <LibraryPage />
  if (route === 'settings') return <SettingsPage />
  return <OverviewPage />
}

/** 分栏拖拽条占用的宽度，算上限时要扣掉。 */
const SPLITTER_TOTAL = 6

/** 窗口宽度：拖拽上限与窗口变化联动。 */
function useWindowWidth(): number {
  const [width, setWidth] = useState(() => window.innerWidth)
  useEffect(() => {
    const onResize = (): void => setWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return width
}

function Shell(): React.ReactNode {
  const {
    route,
    settings,
    aiOpen,
    aiForm,
    sidebarWidth,
    dockWidth,
    resizeSidebar,
    commitSidebar,
    resizeDock,
    commitDock,
  } = useShell()
  const scope = route.startsWith('module:') ? '模块页面' : (SCOPE_LABEL[route] ?? '界面')

  const windowWidth = useWindowWidth()
  const aiAvailable = settings?.ai.enabled ?? false
  const aiDocked = aiOpen && aiForm === 'dock' && aiAvailable
  // 上限都按「给内容区留够 CONTENT_MIN_WIDTH」来算
  const sidebarMax = Math.max(
    SIDEBAR_WIDTH_MIN,
    Math.min(
      SIDEBAR_WIDTH_MAX,
      windowWidth - CONTENT_MIN_WIDTH - (aiDocked ? dockWidth + SPLITTER_TOTAL : 0) - SPLITTER_TOTAL,
    ),
  )
  const dockMax = Math.max(
    DOCK_WIDTH_MIN,
    Math.min(DOCK_WIDTH_MAX, windowWidth - CONTENT_MIN_WIDTH - sidebarWidth - SPLITTER_TOTAL * 2),
  )

  return (
    <>
      <Topbar />
      <div className="body">
        <Sidebar />
        <Splitter
          side="left"
          value={sidebarWidth}
          min={SIDEBAR_WIDTH_MIN}
          max={sidebarMax}
          label="调整左侧栏宽度"
          onResize={resizeSidebar}
          onCommit={commitSidebar}
          onReset={() => commitSidebar(SIDEBAR_WIDTH_DEFAULT)}
        />
        <main className="content" id="wb-content">
          <ErrorBoundary key={route} scope={scope}>
            <CurrentPage />
          </ErrorBoundary>
        </main>
        {aiDocked && (
          <Splitter
            side="right"
            value={dockWidth}
            min={DOCK_WIDTH_MIN}
            max={dockMax}
            label="调整浏览器面板宽度"
            onResize={resizeDock}
            onCommit={commitDock}
            onReset={() => commitDock(DOCK_WIDTH_DEFAULT)}
          />
        )}
        <AiLayer />
      </div>
      <Toasts />
    </>
  )
}

export function App(): React.ReactNode {
  return (
    <ShellProvider>
      <div className="app">
        <Shell />
      </div>
    </ShellProvider>
  )
}
