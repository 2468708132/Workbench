import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { Settings, SettingsPatch } from '@shared/settings'
import { DOCK_WIDTH_DEFAULT, SIDEBAR_WIDTH_DEFAULT } from '@shared/settings'
import type { ModuleDescriptor } from '@shared/wapi'
import { workbench } from '../lib/bridge'
import { describeError, invoke } from '../lib/ipc'
import { applyTheme, watchSystemTheme } from '../lib/theme'
import {
  ModuleRuntime,
  type ModuleState,
  type RuntimeCard,
  type RuntimeCommand,
  type RuntimePage,
  type RuntimeSection,
  type RuntimeSnapshot,
} from '../modules/runtime'

/**
 * 外壳状态：导航、模块、设置、AI 层、提示。
 *
 * 模块部分由 `ModuleRuntime` 承载：本 Provider 负责拉清单、按启停状态
 * 触发加载/卸载，并把运行时的注册项（页面/卡片/命令/设置节）暴露给页面。
 */

export type Route = 'overview' | 'modules' | 'library' | 'settings' | `module:${string}`

interface ToastItem {
  readonly id: number
  readonly message: string
}

export interface ShellContextValue {
  readonly route: Route
  navigate(route: Route): void
  /** 模块组折叠状态。 */
  readonly modulesOpen: boolean
  toggleModulesGroup(): void
  /** 全部已发现的模块（含异常与停用）。 */
  readonly modules: readonly ModuleDescriptor[]
  /** 已启用且清单正常的模块。 */
  readonly enabledModules: readonly ModuleDescriptor[]
  /** 运行时状态（loading/active/error）。 */
  readonly moduleStates: Readonly<Record<string, ModuleState>>
  readonly modulePages: readonly RuntimePage[]
  readonly moduleCards: readonly RuntimeCard[]
  readonly moduleCommands: readonly RuntimeCommand[]
  readonly moduleSections: readonly RuntimeSection[]
  toggleModule(id: string): void
  retryModule(id: string): void
  reloadModule(id: string): void
  readonly settings: Settings | null
  updateSettings(patch: SettingsPatch): Promise<void>
  /** 左侧栏宽度：拖动过程中改本地状态，松手后落盘。 */
  readonly sidebarWidth: number
  resizeSidebar(width: number): void
  commitSidebar(width: number): void
  /** AI 停靠面板宽度：同上。 */
  readonly dockWidth: number
  resizeDock(width: number): void
  commitDock(width: number): void
  readonly aiOpen: boolean
  toggleAi(): void
  closeAi(): void
  readonly aiForm: 'dock' | 'modal'
  setAiForm(form: 'dock' | 'modal'): void
  readonly toasts: readonly ToastItem[]
  toast(message: string): void
}

const ShellContext = createContext<ShellContextValue | null>(null)

export function useShell(): ShellContextValue {
  const value = useContext(ShellContext)
  if (value === null) throw new Error('useShell 必须在 ShellProvider 内使用')
  return value
}

export function ShellProvider({ children }: { children: ReactNode }): ReactNode {
  const [route, setRoute] = useState<Route>('overview')
  const [modules, setModules] = useState<ModuleDescriptor[]>([])
  const [modulesOpen, setModulesOpen] = useState(true)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [aiOpen, setAiOpen] = useState(false)
  const [aiForm, setAiFormState] = useState<'dock' | 'modal'>('dock')
  const [sidebarWidth, setSidebarWidthState] = useState(SIDEBAR_WIDTH_DEFAULT)
  const [dockWidth, setDockWidthState] = useState(DOCK_WIDTH_DEFAULT)
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const toastSeq = useRef(0)

  // 运行时依赖通过 ref 转发，避免回调变化导致 runtime 重建
  const navigateRef = useRef<(route: Route) => void>(() => undefined)
  const toastRef = useRef<(message: string) => void>(() => undefined)
  const openAiRef = useRef<() => void>(() => undefined)

  const runtimeRef = useRef<ModuleRuntime | null>(null)
  if (runtimeRef.current === null) {
    runtimeRef.current = new ModuleRuntime({
      navigate: (next) => navigateRef.current(next as Route),
      toast: (message) => toastRef.current(message),
      openAi: () => openAiRef.current(),
    })
  }
  const runtime = runtimeRef.current
  const [snapshot, setSnapshot] = useState<RuntimeSnapshot>(() => runtime.getSnapshot())

  useEffect(() => runtime.subscribe(() => setSnapshot(runtime.getSnapshot())), [runtime])

  // 首次加载设置
  useEffect(() => {
    let cancelled = false
    void invoke('settings:get', undefined)
      .then((value) => {
        if (cancelled) return
        setSettings(value)
        setAiFormState(value.ai.presentation)
        applyTheme(value.theme)
        setAiOpen(value.ai.enabled)
      })
      .catch((error: unknown) => {
        if (!cancelled) console.error('读取设置失败', error)
      })
    return () => {
      cancelled = true
    }
  }, [])

  // 首次加载模块清单 + 订阅热重载
  useEffect(() => {
    let cancelled = false
    void invoke('modules:list', undefined)
      .then((result) => {
        if (!cancelled) setModules(result.modules)
      })
      .catch((error: unknown) => {
        if (!cancelled) console.error('读取模块列表失败', error)
      })

    const unsubscribe = workbench.onModulesChanged?.((next) => {
      setModules(next)
      void runtime.reloadAll(next)
    })

    return () => {
      cancelled = true
      unsubscribe?.()
    }
  }, [runtime])

  // 清单变化 → 运行时按启停状态加载/卸载
  useEffect(() => {
    void runtime.apply(modules)
  }, [modules, runtime])

  // 布局宽度跟随设置：首次加载、设置页调整与提交后的回写
  useEffect(() => {
    if (settings === null) return
    setSidebarWidthState(settings.layout.sidebarWidth)
    setDockWidthState(settings.ai.dockWidth)
  }, [settings])

  // 跟随系统配色
  useEffect(() => {
    if (settings === null) return undefined
    applyTheme(settings.theme)
    if (settings.theme !== 'system') return undefined
    return watchSystemTheme(() => {
      applyTheme('system')
    })
  }, [settings])

  const toast = useCallback((message: string) => {
    toastSeq.current += 1
    const id = toastSeq.current
    setToasts((previous) => [...previous, { id, message }])
    window.setTimeout(() => {
      setToasts((previous) => previous.filter((item) => item.id !== id))
    }, 2400)
  }, [])

  const navigate = useCallback((next: Route) => {
    setRoute(next)
    document.getElementById('wb-content')?.scrollTo({ top: 0 })
  }, [])

  const toggleModulesGroup = useCallback(() => setModulesOpen((open) => !open), [])

  const updateSettings = useCallback(
    async (patch: SettingsPatch) => {
      try {
        const next = await invoke('settings:update', patch)
        setSettings(next)
        applyTheme(next.theme)
        if (patch.ai?.presentation !== undefined) setAiFormState(next.ai.presentation)
      } catch (error) {
        toast(`保存失败：${describeError(error)}`)
      }
    },
    [toast],
  )

  const resizeSidebar = useCallback((width: number) => {
    setSidebarWidthState(width)
  }, [])

  const commitSidebar = useCallback(
    (width: number) => {
      setSidebarWidthState(width)
      void updateSettings({ layout: { sidebarWidth: width } })
    },
    [updateSettings],
  )

  const resizeDock = useCallback((width: number) => {
    setDockWidthState(width)
  }, [])

  const commitDock = useCallback(
    (width: number) => {
      setDockWidthState(width)
      void updateSettings({ ai: { dockWidth: width } })
    },
    [updateSettings],
  )

  const toggleAi = useCallback(() => {
    if (settings === null) return
    if (!settings.ai.enabled) {
      toast('浏览器入口已关闭，请到设置里启用')
      return
    }
    setAiOpen((open) => !open)
  }, [settings, toast])

  const openAi = useCallback(() => setAiOpen(true), [])

  const closeAi = useCallback(() => setAiOpen(false), [])

  // AI 弹窗（独立窗口）事件：用户关窗 → 收起；请求停靠 → 主窗口切回停靠形态
  useEffect(() => {
    const api = workbench
    if (api.onAiPopupEvent === undefined) return undefined
    return api.onAiPopupEvent((event) => {
      if (event === 'dock') {
        setAiFormState('dock')
        setAiOpen(true)
        void updateSettings({ ai: { presentation: 'dock' } })
      } else {
        setAiOpen(false)
      }
    })
  }, [updateSettings])

  const electronHost = workbench.meta.host === 'electron'
  const aiPopupOpen = electronHost && aiOpen && aiForm === 'modal' && settings !== null && settings.ai.enabled

  // 主窗口只同步弹窗开关，窗口生命周期由主进程管理
  useEffect(() => {
    if (!electronHost) return undefined
    void invoke('ai:popup', { open: aiPopupOpen }).catch((error: unknown) => {
      console.error('AI 弹窗状态同步失败', error)
    })
    return undefined
  }, [aiPopupOpen, electronHost])

  // 运行时回调引用（放在回调定义之后更新）
  useEffect(() => {
    navigateRef.current = navigate
    toastRef.current = toast
    openAiRef.current = openAi
  }, [navigate, openAi, toast])

  const setAiForm = useCallback(
    (form: 'dock' | 'modal') => {
      setAiFormState(form)
      setAiOpen(true)
      void updateSettings({ ai: { presentation: form } })
    },
    [updateSettings],
  )

  const refreshModules = useCallback(
    async (result: Promise<{ modules: ModuleDescriptor[] }>) => {
      const { modules: next } = await result
      setModules(next)
      return next
    },
    [],
  )

  const toggleModule = useCallback(
    (id: string) => {
      const current = modules.find((item) => item.id === id)
      if (current === undefined) return
      if (current.status !== 'ready') {
        toast('模块清单异常，修复后重试')
        return
      }
      void refreshModules(invoke('modules:set-enabled', { id, enabled: !current.enabled }))
        .then((next) => {
          const updated = next.find((item) => item.id === id)
          toast(`${current.name.zh} 已${updated?.enabled ? '启用' : '停用'}${updated?.enabled ? '' : '（数据保留）'}`)
        })
        .catch((error: unknown) => toast(`操作失败：${describeError(error)}`))
    },
    [modules, refreshModules, toast],
  )

  const reloadModule = useCallback(
    (id: string) => {
      void runtime.reload(id)
    },
    [runtime],
  )

  const retryModule = useCallback(
    (id: string) => {
      toast('正在重新加载模块…')
      void (async (): Promise<void> => {
        try {
          const next = await invoke('modules:reload', undefined)
          setModules(next.modules)
          await runtime.reloadAll(next.modules)
          const state = runtime.getSnapshot().states[id]
          if (state?.status === 'active') toast('模块已恢复')
        } catch (error) {
          toast(`重载失败：${describeError(error)}`)
        }
      })()
    },
    [runtime, toast],
  )

  const enabledModules = useMemo(
    () => modules.filter((item) => item.enabled && item.status === 'ready'),
    [modules],
  )

  const value = useMemo<ShellContextValue>(
    () => ({
      route,
      navigate,
      modulesOpen,
      toggleModulesGroup,
      modules,
      enabledModules,
      moduleStates: snapshot.states,
      modulePages: snapshot.pages,
      moduleCards: snapshot.cards,
      moduleCommands: snapshot.commands,
      moduleSections: snapshot.sections,
      toggleModule,
      retryModule,
      reloadModule,
      settings,
      updateSettings,
      sidebarWidth,
      resizeSidebar,
      commitSidebar,
      dockWidth,
      resizeDock,
      commitDock,
      aiOpen,
      toggleAi,
      closeAi,
      aiForm,
      setAiForm,
      toasts,
      toast,
    }),
    [
      route,
      navigate,
      modulesOpen,
      toggleModulesGroup,
      modules,
      enabledModules,
      snapshot,
      toggleModule,
      retryModule,
      reloadModule,
      settings,
      updateSettings,
      sidebarWidth,
      resizeSidebar,
      commitSidebar,
      dockWidth,
      resizeDock,
      commitDock,
      aiOpen,
      toggleAi,
      closeAi,
      aiForm,
      setAiForm,
      toasts,
      toast,
    ],
  )

  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>
}
