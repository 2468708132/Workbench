import { useMemo } from 'react'
import { Icon } from './Icon'
import { useShell, type Route } from '../state/shell'

interface NavEntry {
  readonly route: Route
  readonly label: string
  readonly icon: string
  readonly moduleName: string
  readonly order: number
}

const CORE_ENTRIES: ReadonlyArray<{ route: Route; label: string; icon: Parameters<typeof Icon>[0]['name'] }> = [
  { route: 'overview', label: '概览', icon: 'home' },
  { route: 'library', label: '资料', icon: 'folder' },
]

/** 左侧栏：核心页 + 模块组（模块管理入口 + 各模块页面）+ 设置。 */
export function Sidebar(): React.ReactNode {
  const { route, navigate, modules, moduleStates, modulePages, modulesOpen, toggleModulesGroup, sidebarWidth } = useShell()

  // 模块页面来自清单声明（pages）与运行时注册（modulePages）的交集；
  // 运行失败的模块从侧栏移除，否则点进去只会看到错误页。
  const moduleEntries = useMemo<NavEntry[]>(() => {
    const entries: NavEntry[] = []
    for (const module of modules) {
      if (!module.enabled || module.status !== 'ready') continue
      if (moduleStates[module.id]?.status === 'error') continue
      const registered = new Set(
        modulePages.filter((page) => page.moduleId === module.id).map((page) => page.id),
      )
      module.pages.forEach((page, index) => {
        if (!registered.has(page.id)) return
        entries.push({
          route: `module:${module.id}:${page.id}` as Route,
          label: module.pages.length > 1 ? page.title : module.name.zh,
          icon: page.icon ?? module.icon ?? 'grid',
          moduleName: module.name.zh,
          order: page.order ?? 1000 + index,
        })
      })
    }
    return entries.sort((left, right) => left.order - right.order || left.label.localeCompare(right.label))
  }, [modules, moduleStates, modulePages])

  const activeModules = modules.filter((item) => item.enabled && item.status === 'ready')

  return (
    <aside className="sidebar" style={{ width: sidebarWidth }}>
      <div className="sidebar-scroll">
        <div className="nav-group">
          {CORE_ENTRIES.map((entry) => (
            <button
              key={entry.route}
              type="button"
              className={`nav-item ${route === entry.route ? 'active' : ''}`}
              onClick={() => navigate(entry.route)}
            >
              <span className="ico">
                <Icon name={entry.icon} size={15} />
              </span>
              <span>{entry.label}</span>
            </button>
          ))}
        </div>

        <div className="nav-group">
          <button
            type="button"
            className={`nav-caption ${modulesOpen ? '' : 'collapsed'}`}
            onClick={toggleModulesGroup}
            aria-expanded={modulesOpen}
          >
            <span className="caret">
              <Icon name="down" size={12} strokeWidth={2.4} />
            </span>
            模块
            <span className="count">{activeModules.length}</span>
          </button>

          {modulesOpen && (
            <>
              <button
                type="button"
                className={`nav-item ${route === 'modules' ? 'active' : ''}`}
                onClick={() => navigate('modules')}
              >
                <span className="ico">
                  <Icon name="grid" size={15} />
                </span>
                <span>模块管理</span>
              </button>

              {moduleEntries.map((entry) => (
                <button
                  key={entry.route}
                  type="button"
                  className={`nav-item sub ${route === entry.route ? 'active' : ''}`}
                  onClick={() => navigate(entry.route)}
                  title={`${entry.moduleName} · ${entry.label}`}
                >
                  <span className="ico">
                    <Icon name={entry.icon as Parameters<typeof Icon>[0]['name']} size={15} />
                  </span>
                  <span>{entry.label}</span>
                </button>
              ))}
            </>
          )}
        </div>
      </div>

      <div className="sidebar-foot">
        <button
          type="button"
          className={`nav-item ${route === 'settings' ? 'active' : ''}`}
          onClick={() => navigate('settings')}
        >
          <span className="ico">
            <Icon name="settings" size={15} />
          </span>
          <span>设置</span>
        </button>
      </div>
    </aside>
  )
}
