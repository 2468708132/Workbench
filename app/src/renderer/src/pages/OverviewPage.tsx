import { SAMPLE_NOTES, SAMPLE_RESUME } from '../data/samples'
import { ErrorBoundary } from '../shell/ErrorBoundary'
import { Icon } from '../shell/Icon'
import { useShell, type Route } from '../state/shell'

/** 概览：继续上次、我的模块、模块卡片、最近资料。不放学习统计。 */
export function OverviewPage(): React.ReactNode {
  const { navigate, enabledModules, moduleCards, toast } = useShell()

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>概览</h1>
          <p>继续上次的学习，或打开一个模块。这里不展示任何学习统计。</p>
        </div>
      </div>

      <section className="block">
        <div className="block-head">
          <h2>继续上次</h2>
          <span className="hint">按最近打开排序</span>
        </div>
        <div className="resume">
          {SAMPLE_RESUME.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className="resume-item"
              onClick={() => navigate(entry.route as Route)}
            >
              <span className="row-ico">
                <Icon name={entry.icon} size={15} />
              </span>
              <span>
                <span className="t">{entry.title}</span>
                <span className="d" style={{ display: 'block' }}>
                  {entry.detail}
                </span>
              </span>
              <span className="time">{entry.time}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="block">
        <div className="block-head">
          <h2>我的模块</h2>
          <button type="button" className="link-btn" onClick={() => navigate('modules')}>
            管理模块 →
          </button>
        </div>

        {enabledModules.length === 0 ? (
          <div className="empty">
            <Icon name="grid" size={44} />
            <div className="t">还没有启用的模块</div>
            <div className="d">模块是工作台的扩展，启用后会出现在左侧栏。</div>
            <button type="button" className="btn primary" onClick={() => navigate('modules')}>
              去模块管理
            </button>
          </div>
        ) : (
          <div className="grid two">
            {enabledModules.map((item) => (
              <div
                key={item.id}
                className="card clickable"
                role="button"
                tabIndex={0}
                onClick={() => navigate(`module:${item.id}`)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    navigate(`module:${item.id}`)
                  }
                }}
              >
                <div className="card-head">
                  <span className="card-ico">
                    <Icon name={(item.icon ?? 'grid') as Parameters<typeof Icon>[0]['name']} size={17} />
                  </span>
                  <div>
                    <div className="card-title">{item.name.zh}</div>
                    <div className="card-sub">
                      v{item.version} · 协议 {item.workbenchApiVersion}
                    </div>
                  </div>
                </div>
                <p className="muted" style={{ margin: 0, fontSize: 12 }}>
                  {item.description ?? '由模块自行管理与渲染。'}
                </p>
                <div className="card-foot">
                  <span className="dot ok" />
                  <span className="card-sub">已启用</span>
                  <span className="spacer" />
                  <button
                    type="button"
                    className="btn"
                    onClick={(event) => {
                      event.stopPropagation()
                      navigate(`module:${item.id}`)
                    }}
                  >
                    打开
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {moduleCards.length > 0 && (
        <section className="block">
          <div className="block-head">
            <h2>模块卡片</h2>
            <span className="hint">由模块通过 ui.registerOverviewCard 贡献</span>
          </div>
          <div className="grid two">
            {moduleCards.map((card) => (
              <div className="card" key={`${card.moduleId}:${card.id}`}>
                {card.title !== undefined && <div className="card-title">{card.title}</div>}
                <ErrorBoundary scope={`模块卡片 ${card.title ?? card.id}`}>
                  <card.component />
                </ErrorBoundary>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="block">
        <div className="block-head">
          <h2>最近资料</h2>
          <button type="button" className="link-btn" onClick={() => navigate('library')}>
            查看全部 →
          </button>
        </div>
        <div className="list">
          {SAMPLE_NOTES.slice(0, 3).map((note) => (
            <button
              key={note.id}
              type="button"
              className="row hoverable"
              style={{ width: '100%', border: 0, borderBottom: '1px solid var(--border-l1)', background: 'transparent', textAlign: 'left', color: 'inherit' }}
              onClick={() => {
                navigate('library')
                toast(`已切换到资料：${note.title}`)
              }}
            >
              <span className="row-ico">
                <Icon name="note" size={15} />
              </span>
              <div className="row-main">
                <div className="row-title">{note.title}</div>
                <div className="row-sub">
                  {note.tags.map((tag) => (
                    <span className="tag" key={tag} style={{ marginRight: 6 }}>
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
              <div className="row-tail">
                <span className="card-sub">{note.time}</span>
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}
