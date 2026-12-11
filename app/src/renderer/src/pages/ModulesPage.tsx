import { useMemo, useState } from 'react'
import type { ModuleDescriptor } from '@shared/wapi'
import { Icon } from '../shell/Icon'
import { useShell } from '../state/shell'

type Filter = 'all' | 'on' | 'off' | 'err'

const FILTERS: ReadonlyArray<{ value: Filter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'on', label: '已启用' },
  { value: 'off', label: '已停用' },
  { value: 'err', label: '异常' },
]

function statusLabel(module: ModuleDescriptor, runtimeError: string | undefined): string | null {
  if (module.status === 'incompatible') return '协议不兼容'
  if (module.status === 'invalid') return '清单异常'
  if (runtimeError !== undefined) return '运行失败'
  return null
}

/** 模块管理：搜索、筛选、启停、异常重试。 */
export function ModulesPage(): React.ReactNode {
  const { modules, moduleStates, toggleModule, retryModule, toast, navigate } = useShell()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [installOpen, setInstallOpen] = useState(false)

  const visible = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    return modules.filter((item) => {
      const runtimeError = moduleStates[item.id]?.status === 'error' ? moduleStates[item.id]?.error : undefined
      const failed = item.status !== 'ready' || runtimeError !== undefined
      if (keyword !== '' && !`${item.name.zh} ${item.id}`.toLowerCase().includes(keyword)) return false
      if (filter === 'on') return item.enabled && !failed
      if (filter === 'off') return !item.enabled
      if (filter === 'err') return failed
      return true
    })
  }, [filter, modules, moduleStates])

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>模块</h1>
          <p>工作台扩展，通过模块协议注册页面与能力；模块数据由模块自己管理。</p>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
        <label className="search">
          <Icon name="search" size={14} />
          <input
            value={query}
            placeholder="搜索模块名称或 id"
            onChange={(event) => setQuery(event.target.value)}
            aria-label="搜索模块"
          />
        </label>

        <div className="seg">
          {FILTERS.map((item) => (
            <button
              key={item.value}
              type="button"
              className={filter === item.value ? 'on' : ''}
              onClick={() => setFilter(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <span className="spacer" />
        <button type="button" className="btn primary" onClick={() => setInstallOpen(true)}>
          <Icon name="plus" size={14} />
          安装模块
        </button>
      </div>

      {visible.length === 0 ? (
        <div className="empty">
          <Icon name="grid" size={44} />
          <div className="t">{modules.length === 0 ? '还没有安装模块' : '没有匹配的模块'}</div>
          <div className="d">
            {modules.length === 0
              ? '把模块目录放进数据目录的 modules/ 下，工作台会自动扫描并在左侧栏出现入口。'
              : '换个关键词，或者调整筛选条件。'}
          </div>
        </div>
      ) : (
        <div className="list">
          {visible.map((item) => {
            const runtimeState = moduleStates[item.id]
            const runtimeError = runtimeState?.status === 'error' ? runtimeState.error : undefined
            const label = statusLabel(item, runtimeError)
            const failed = label !== null
            return (
              <div key={item.id} className={`row ${failed ? 'err' : ''} ${!item.enabled ? 'disabled' : ''}`}>
                <span className="row-ico" style={failed ? { color: 'var(--error)' } : undefined}>
                  <Icon name={(item.icon ?? 'grid') as Parameters<typeof Icon>[0]['name']} size={16} />
                </span>
                <div className="row-main">
                  <div className="row-title">
                    {item.name.zh}
                    <span className="chip">v{item.version}</span>
                    <span className="chip brand">协议 {item.workbenchApiVersion}</span>
                    {label !== null && <span className="chip err">{label}</span>}
                    {runtimeState?.status === 'loading' && <span className="chip">加载中</span>}
                    {!failed && !item.enabled && <span className="chip">已停用</span>}
                  </div>
                  <div className="row-sub">{item.description ?? `${item.id} · ${item.folder}`}</div>
                  {runtimeError !== undefined && <div className="err-line">运行失败：{runtimeError}</div>}
                  {item.error !== undefined && <div className="err-line">{item.error}</div>}
                  {!failed && !item.enabled && <div className="row-sub">停用不会删除该模块的数据</div>}
                </div>
                <div className="row-tail">
                  {failed ? (
                    <button type="button" className="btn" onClick={() => retryModule(item.id)}>
                      <Icon name="retry" size={12} />
                      重试
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="switch"
                      role="switch"
                      aria-checked={item.enabled}
                      aria-label={`启用 ${item.name.zh}`}
                      onClick={() => toggleModule(item.id)}
                    />
                  )}
                  <button
                    type="button"
                    className="btn ghost icon"
                    title="打开模块页面"
                    aria-label="打开模块页面"
                    onClick={() => {
                      if (item.status === 'ready' && item.enabled) {
                        navigate(`module:${item.id}`)
                      } else {
                        toast('模块未启用或清单异常，无法打开')
                      }
                    }}
                  >
                    <Icon name="dots" size={15} />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {installOpen && (
        <div className="dialog-mask" onClick={() => setInstallOpen(false)}>
          <div className="dialog" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true">
            <h3>安装模块</h3>
            <div className="d-body">
              模块是一个目录包，包含 <code>manifest.json</code>、<code>client.js</code> 与可选资源。
              把目录放进数据目录的 <code>modules/</code> 下，工作台会自动扫描、校验协议版本并加载；
              修改文件会触发热重载。
              <br />
              <br />
              目录选择器会在后续版本接入，当前可直接把模块文件夹复制进目录。
            </div>
            <div className="d-foot">
              <button type="button" className="btn" onClick={() => setInstallOpen(false)}>
                知道了
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
