import { useEffect, useState } from 'react'
import type { SystemInfo } from '@shared/ipc'
import { ErrorBoundary } from '../shell/ErrorBoundary'
import { Icon } from '../shell/Icon'
import { workbench } from '../lib/bridge'
import { describeError, invoke } from '../lib/ipc'
import { useShell } from '../state/shell'

/** 平台标识转成给人看的名字（界面统一中文，技术标识不直接露出来）。 */
function platformLabel(platform: string): string {
  if (platform === 'win32') return 'Windows'
  if (platform === 'darwin') return 'macOS'
  if (platform === 'linux') return 'Linux'
  return platform
}

/** 设置：浏览器、模块、数据、模块贡献的设置节、关于。改动即时写入 settings.json。 */
export function SettingsPage(): React.ReactNode {
  const { settings, updateSettings, toast, moduleSections } = useShell()
  const [info, setInfo] = useState<SystemInfo | null>(null)
  const canUseNative = workbench.meta.host === 'electron'

  useEffect(() => {
    let cancelled = false
    void invoke('system:info', undefined)
      .then((value) => {
        if (!cancelled) setInfo(value)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  if (settings === null) {
    return (
      <div className="page">
        <div className="page-head">
          <div>
            <h1>设置</h1>
          </div>
        </div>
        <div className="skel">
          <div className="skel-row">
            <div className="sk circle" />
            <div style={{ flex: 1 }}>
              <div className="sk" style={{ width: '40%', marginBottom: 7 }} />
              <div className="sk" style={{ width: '65%', height: 9 }} />
            </div>
          </div>
        </div>
      </div>
    )
  }

  const chooseDataDir = async (): Promise<void> => {
    try {
      const result = await invoke('app:data-dir:choose', undefined)
      if (result.path === null) return
      toast(`数据目录已设为 ${result.path}，重启后生效`)
    } catch (error) {
      toast(`设置数据目录失败：${describeError(error)}`)
    }
  }

  const resetDataDir = async (): Promise<void> => {
    try {
      const result = await invoke('app:data-dir:reset', undefined)
      toast(`已恢复默认数据目录：${result.path}，重启后生效`)
    } catch (error) {
      toast(`恢复默认失败：${describeError(error)}`)
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>设置</h1>
          <p>改动会立即写入设置文件，重启后保留。</p>
        </div>
      </div>

      <section className="setting-card">
        <h3>浏览器</h3>

        <div className="setting">
          <div className="s-main">
            <div className="s-title">启用浏览器入口</div>
            <div className="s-desc">关闭后顶栏按钮置灰，已打开的浏览器面板会收起。</div>
          </div>
          <div className="s-ctrl">
            <button
              type="button"
              className="switch"
              role="switch"
              aria-checked={settings.ai.enabled}
              aria-label="启用浏览器入口"
              onClick={() => void updateSettings({ ai: { enabled: !settings.ai.enabled } })}
            />
          </div>
        </div>

        <div className="setting">
          <div className="s-main">
            <div className="s-title">默认显示形态</div>
            <div className="s-desc">停靠贴右侧；弹窗浮在内容之上。</div>
          </div>
          <div className="s-ctrl">
            <div className="seg">
              <button
                type="button"
                className={settings.ai.presentation === 'dock' ? 'on' : ''}
                onClick={() => void updateSettings({ ai: { presentation: 'dock' } })}
              >
                停靠
              </button>
              <button
                type="button"
                className={settings.ai.presentation === 'modal' ? 'on' : ''}
                onClick={() => void updateSettings({ ai: { presentation: 'modal' } })}
              >
                弹窗
              </button>
            </div>
          </div>
        </div>

        <div className="setting">
          <div className="s-main">
            <div className="s-title">停靠宽度</div>
            <div className="s-desc">仅在停靠形态下生效；也可以直接拖动浏览器面板左侧的边框。</div>
          </div>
          <div className="s-ctrl">
            <select
              className="select"
              value={settings.ai.dockWidth}
              aria-label="停靠宽度"
              onChange={(event) => void updateSettings({ ai: { dockWidth: Number(event.target.value) } })}
            >
              <option value={360}>360 px</option>
              <option value={440}>440 px</option>
              <option value={560}>560 px</option>
              {![360, 440, 560].includes(settings.ai.dockWidth) && (
                <option value={settings.ai.dockWidth}>{settings.ai.dockWidth} px（拖动调整）</option>
              )}
            </select>
          </div>
        </div>
      </section>

      <section className="setting-card">
        <h3>模块</h3>

        <div className="setting">
          <div className="s-main">
            <div className="s-title">模块目录</div>
            <div className="s-desc">模块包放在这个目录下，工作台启动时扫描。</div>
          </div>
          <div className="s-ctrl">
            <span className="path">{info === null ? '…' : `${info.dataDir}\\modules`}</span>
          </div>
        </div>

        <div className="setting">
          <div className="s-main">
            <div className="s-title">开发者热重载</div>
            <div className="s-desc">模块目录变化时自动重新加载，不需要重启应用。</div>
          </div>
          <div className="s-ctrl">
            <button
              type="button"
              className="switch"
              role="switch"
              aria-checked={settings.modules.hotReload}
              aria-label="开发者热重载"
              onClick={() => void updateSettings({ modules: { hotReload: !settings.modules.hotReload } })}
            />
          </div>
        </div>

        <div className="setting">
          <div className="s-main">
            <div className="s-title">显示协议版本</div>
            <div className="s-desc">在模块列表与卡片上显示模块协议版本。</div>
          </div>
          <div className="s-ctrl">
            <button
              type="button"
              className="switch"
              role="switch"
              aria-checked={settings.modules.showApiVersion}
              aria-label="显示协议版本"
              onClick={() => void updateSettings({ modules: { showApiVersion: !settings.modules.showApiVersion } })}
            />
          </div>
        </div>
      </section>

      <section className="setting-card">
        <h3>数据</h3>
        <div className="setting">
          <div className="s-main">
            <div className="s-title">数据目录</div>
            <div className="s-desc">
              设置、笔记、模块与浏览器数据都放在这里；默认在程序目录的 data/ 下。
            </div>
          </div>
          <div className="s-ctrl">
            <span className="path" title={info?.dataDir}>
              {info?.dataDir ?? '…'}
            </span>
            {info?.packaged === true && canUseNative && (
              <>
                <button type="button" className="btn" onClick={() => void chooseDataDir()}>
                  更改…
                </button>
                <button type="button" className="btn ghost" onClick={() => void resetDataDir()}>
                  恢复默认
                </button>
              </>
            )}
          </div>
        </div>
        <div className="setting">
          <div className="s-main">
            <div className="s-title">日志文件</div>
            <div className="s-desc">排查问题时先看这里。</div>
          </div>
          <div className="s-ctrl">
            <span className="path" title={info?.logFile}>
              {info?.logFile ?? '…'}
            </span>
          </div>
        </div>
      </section>

      {moduleSections.length > 0 && (
        <section className="setting-card">
          <h3>模块设置</h3>
          {moduleSections.map((section) => (
            <div className="setting" key={`${section.moduleId}:${section.id}`}>
              <div className="s-main">
                <div className="s-title">{section.title}</div>
                <ErrorBoundary scope={`模块设置 ${section.title}`}>
                  <section.component />
                </ErrorBoundary>
              </div>
            </div>
          ))}
        </section>
      )}

      <section className="setting-card">
        <h3>关于</h3>
        <div className="setting">
          <div className="s-main">
            <div className="s-title">
              学习工作台 <span className="chip">v{info?.appVersion ?? '—'}</span>
            </div>
            <div className="s-desc">本地优先的桌面学习工作台。</div>
          </div>
        </div>
        <div className="setting">
          <div className="s-main">
            <div className="s-title">运行环境</div>
            <div className="s-desc">
              {info === null
                ? '…'
                : `${platformLabel(info.platform)} / ${info.arch} · Electron ${info.electron} · Node ${info.node}`}
            </div>
          </div>
          <div className="s-ctrl">
            <span className="chip brand">模块协议 1</span>
          </div>
        </div>
        <div className="setting">
          <div className="s-main">
            <div className="s-title">快捷键</div>
            <div className="s-desc">
              <code>Ctrl+Shift+A</code> 开关浏览器面板 · <code>Esc</code> 关闭弹窗形态
            </div>
          </div>
          <div className="s-ctrl">
            <Icon name="globe" size={15} />
          </div>
        </div>
      </section>
    </div>
  )
}
