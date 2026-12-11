import { ErrorBoundary } from '../shell/ErrorBoundary'
import { Icon } from '../shell/Icon'
import { useShell } from '../state/shell'

/**
 * 模块页面外壳。
 *
 * 工作台只提供页头（标题、版本、重载/停用）与错误边界；正文由模块
 * 通过 `ui.registerPage` 注册的组件渲染，工作台不读取模块内部数据。
 */
export function ModulePage({
  moduleId,
  pageId,
}: {
  readonly moduleId: string
  readonly pageId?: string | undefined
}): React.ReactNode {
  const { modules, moduleStates, modulePages, navigate, reloadModule, toggleModule, retryModule } = useShell()

  const module = modules.find((item) => item.id === moduleId)
  const state = moduleStates[moduleId]
  const declared = module?.pages.find((page) => page.id === pageId) ?? module?.pages[0]
  const registration = modulePages.find(
    (page) => page.moduleId === moduleId && (pageId === undefined ? declared === undefined || page.id === declared.id : page.id === pageId),
  )

  if (module === undefined) {
    return (
      <div className="page">
        <div className="empty">
          <Icon name="grid" size={44} />
          <div className="t">找不到该模块</div>
          <div className="d">它可能已被移除或停用。</div>
          <button type="button" className="btn primary" onClick={() => navigate('modules')}>
            回到模块管理
          </button>
        </div>
      </div>
    )
  }

  const pageTitle = declared?.title ?? registration?.title ?? '模块页面'

  return (
    <div className="page module-page">
      <div className="page-head">
        <div>
          <h1>
            {module.name.zh}
            <span className="chip">v{module.version}</span>
            {module.pages.length > 1 && <span className="chip">{pageTitle}</span>}
          </h1>
          <p>
            由模块 <code>{module.id}</code> 渲染 · 协议 {module.workbenchApiVersion}
          </p>
        </div>
        <div className="head-actions">
          <button type="button" className="btn" onClick={() => reloadModule(module.id)}>
            <Icon name="retry" size={13} />
            重载
          </button>
          <button type="button" className="btn ghost" onClick={() => toggleModule(module.id)}>
            {module.enabled ? '停用' : '启用'}
          </button>
        </div>
      </div>

      {state?.status === 'loading' && (
        <div className="placeholder">
          <div className="t">模块加载中…</div>
          <div>正在执行入口并调用 activate(api)。</div>
        </div>
      )}

      {state?.status === 'error' && (
        <div className="errorbox">
          <div className="t">模块运行失败</div>
          <div className="d">{state.error}</div>
          <button type="button" className="btn primary" onClick={() => retryModule(module.id)}>
            重试加载
          </button>
        </div>
      )}

      {state?.status === 'active' && registration !== undefined && (
        <ErrorBoundary scope={`模块 ${module.name.zh}`}>
          <registration.component />
        </ErrorBoundary>
      )}

      {state?.status === 'active' && registration === undefined && (
        <div className="placeholder">
          <div className="t">页面未注册</div>
          <div>
            清单声明了页面，但模块没有调用 <code>ui.registerPage</code> 注册组件
            {declared === undefined ? '（清单里没有 pages 声明）' : `：${declared.id}`}。
          </div>
        </div>
      )}
    </div>
  )
}
