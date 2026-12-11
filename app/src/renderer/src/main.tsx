import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { AiPopup } from './shell/AiPopup'
import { NoteEditorWindow } from './shell/NoteEditorWindow'
import './styles/tokens.css'
import './styles/base.css'
import './styles/shell.css'
import './styles/pages.css'

const container = document.getElementById('root')
if (container === null) throw new Error('找不到 #root 挂载点')

// 独立窗口用 ?view= 加载同一份渲染层：AI 面板 / 笔记编辑窗口 / 主界面
const view = new URLSearchParams(window.location.search).get('view')

const root =
  view === 'ai' ? <AiPopup /> : view === 'note-editor' ? <NoteEditorWindow /> : <App />

createRoot(container).render(<StrictMode>{root}</StrictMode>)
