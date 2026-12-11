import type { JSX } from 'react'

/**
 * 图标集。统一 24×24、currentColor、1.7 线宽，
 * 与宿主系统里的其它图标保持同一视觉重量。
 */

export type IconName =
  | 'home'
  | 'folder'
  | 'grid'
  | 'book'
  | 'note'
  | 'link'
  | 'file'
  | 'search'
  | 'plus'
  | 'dots'
  | 'retry'
  | 'settings'
  | 'ai'
  | 'globe'
  | 'close'
  | 'dock'
  | 'modal'
  | 'sun'
  | 'moon'
  | 'down'
  | 'lab'

const PATHS: Record<IconName, JSX.Element> = {
  home: (
    <>
      <path d="M4 10.4 12 4l8 6.4V19a1.6 1.6 0 0 1-1.6 1.6H5.6A1.6 1.6 0 0 1 4 19v-8.6Z" />
      <path d="M9.4 20.6v-6.2h5.2v6.2" />
    </>
  ),
  folder: (
    <path d="M3.6 7.2c0-1 .8-1.8 1.8-1.8h3.4l2 2.4h7.8c1 0 1.8.8 1.8 1.8v7.6c0 1-.8 1.8-1.8 1.8H5.4c-1 0-1.8-.8-1.8-1.8V7.2Z" />
  ),
  grid: (
    <>
      <rect x="3.6" y="3.6" width="7" height="7" rx="1.6" />
      <rect x="13.4" y="3.6" width="7" height="7" rx="1.6" />
      <rect x="3.6" y="13.4" width="7" height="7" rx="1.6" />
      <rect x="13.4" y="13.4" width="7" height="7" rx="1.6" />
    </>
  ),
  book: (
    <>
      <path d="M4 6c0-1.1.9-2 2-2h4.2v16H6a2 2 0 0 1-2-2V6Z" />
      <path d="M20 6c0-1.1-.9-2-2-2h-4.2v16H18a2 2 0 0 0 2-2V6Z" />
    </>
  ),
  note: (
    <>
      <path d="M6 3.6h8.2L19 8.4v12H6z" />
      <path d="M13.6 3.8v5h5" />
      <path d="M9 12.6h7M9 16.2h4.6" />
    </>
  ),
  link: (
    <>
      <path d="M10.2 13.8a3.6 3.6 0 0 0 5.1 0l2.5-2.5a3.6 3.6 0 0 0-5.1-5.1L11.4 7.5" />
      <path d="M13.8 10.2a3.6 3.6 0 0 0-5.1 0l-2.5 2.5a3.6 3.6 0 0 0 5.1 5.1l1.3-1.3" />
    </>
  ),
  file: (
    <>
      <path d="M6 3.6h8.2L19 8.4v12H6z" />
      <path d="M13.6 3.8v5h5" />
    </>
  ),
  search: (
    <>
      <circle cx="10.6" cy="10.6" r="6" />
      <path d="M15 15l4.4 4.4" />
    </>
  ),
  plus: <path d="M12 5.4v13.2M5.4 12h13.2" />,
  dots: (
    <>
      <circle cx="6" cy="12" r="1.3" />
      <circle cx="12" cy="12" r="1.3" />
      <circle cx="18" cy="12" r="1.3" />
    </>
  ),
  retry: (
    <>
      <path d="M19.6 12a7.6 7.6 0 1 1-2.4-5.5" />
      <path d="M19.8 4.4v5h-5" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3.1" />
      <path d="M19.4 13.5a7.6 7.6 0 0 0 0-3l1.7-1.3-1.9-3.3-2 .8a7.6 7.6 0 0 0-2.6-1.5L14.3 3H9.7l-.3 2.2a7.6 7.6 0 0 0-2.6 1.5l-2-.8L2.9 9.2l1.7 1.3a7.6 7.6 0 0 0 0 3l-1.7 1.3 1.9 3.3 2-.8a7.6 7.6 0 0 0 2.6 1.5l.3 2.2h4.6l.3-2.2a7.6 7.6 0 0 0 2.6-1.5l2 .8 1.9-3.3-1.7-1.3Z" />
    </>
  ),
  ai: <path d="M12 3.2 13.9 9l5.8 1.9-5.8 1.9L12 18.6l-1.9-5.8L4.3 10.9 10.1 9 12 3.2Z" />,
  globe: (
    <>
      <circle cx="12" cy="12" r="8.4" />
      <path d="M3.6 12h16.8M12 3.6c2.5 2.4 3.8 5.3 3.8 8.4s-1.3 6-3.8 8.4c-2.5-2.4-3.8-5.3-3.8-8.4s1.3-6 3.8-8.4Z" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6L6 18" />,
  dock: (
    <>
      <rect x="3.4" y="4.4" width="17.2" height="15.2" rx="2.2" />
      <path d="M14.6 4.4v15.2" />
    </>
  ),
  modal: <path d="M14.5 3.6h5.9v5.9M9.5 20.4H3.6v-5.9M20.4 3.6l-6.6 6.6M3.6 20.4l6.6-6.6" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4.2" />
      <path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6" />
    </>
  ),
  moon: <path d="M20 14.2A8.2 8.2 0 0 1 9.8 4a8.4 8.4 0 1 0 10.2 10.2Z" />,
  down: <path d="M6.6 9.4 12 14.8l5.4-5.4" />,
  lab: (
    <>
      <path d="M9.4 3.6h5.2v4.1l4 9.4A2 2 0 0 1 16.8 20H7.2a2 2 0 0 1-1.8-2.9l4-9.4V3.6Z" />
      <path d="M7.6 14.6h8.8" />
    </>
  ),
}

export interface IconProps {
  readonly name: IconName
  readonly size?: number
  readonly strokeWidth?: number
}

export function Icon({ name, size = 16, strokeWidth = 1.7 }: IconProps): JSX.Element {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  )
}
