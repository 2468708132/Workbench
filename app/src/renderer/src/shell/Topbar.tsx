import { Icon } from './Icon'
import { useShell } from '../state/shell'

/** 顶栏：品牌、主题、AI、设置。 */
export function Topbar(): React.ReactNode {
  const { settings, updateSettings, aiOpen, toggleAi, navigate } = useShell()

  const theme = settings?.theme ?? 'system'
  const nextTheme = theme === 'dark' ? 'light' : 'dark'

  return (
    <header className="topbar">
      <div className="brand">
        <Icon name="book" size={17} strokeWidth={1.9} />
        <span>学习工作台</span>
      </div>
      <span className="spacer" />
      <div className="topbar-right">
        <button
          type="button"
          className="btn ghost icon"
          title={`切换到${nextTheme === 'dark' ? '暗色' : '亮色'}`}
          aria-label="切换主题"
          onClick={() => void updateSettings({ theme: nextTheme })}
        >
          <Icon name={nextTheme === 'dark' ? 'moon' : 'sun'} size={15} />
        </button>
        <button
          type="button"
          className={`btn ${aiOpen ? 'primary' : ''}`}
          title="浏览器（Ctrl+Shift+A）"
          aria-pressed={aiOpen}
          disabled={settings !== null && !settings.ai.enabled}
          onClick={toggleAi}
        >
          <Icon name="globe" size={14} />
          浏览器
        </button>
        <button
          type="button"
          className="btn ghost icon"
          title="设置"
          aria-label="打开设置"
          onClick={() => navigate('settings')}
        >
          <Icon name="settings" size={15} />
        </button>
      </div>
    </header>
  )
}
