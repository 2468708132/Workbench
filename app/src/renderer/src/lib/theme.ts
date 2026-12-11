import type { Theme } from '@shared/settings'

/**
 * 主题解析与应用。
 *
 * 界面只认 `light / dark` 两种实际主题；`system` 在渲染层解析为其中之一，
 * 并在系统配色变化时重新计算。
 */

export type ResolvedTheme = 'light' | 'dark'

const DARK_QUERY = '(prefers-color-scheme: dark)'

export function resolveTheme(theme: Theme): ResolvedTheme {
  if (theme === 'system') {
    return window.matchMedia(DARK_QUERY).matches ? 'dark' : 'light'
  }
  return theme
}

export function applyTheme(theme: Theme): ResolvedTheme {
  const resolved = resolveTheme(theme)
  document.documentElement.dataset['theme'] = resolved
  return resolved
}

/** 订阅系统配色变化；返回取消订阅函数。 */
export function watchSystemTheme(onChange: () => void): () => void {
  const media = window.matchMedia(DARK_QUERY)
  media.addEventListener('change', onChange)
  return () => {
    media.removeEventListener('change', onChange)
  }
}
