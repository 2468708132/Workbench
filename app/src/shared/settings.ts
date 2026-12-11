import { z } from 'zod'
import { SETTINGS_SCHEMA_VERSION } from './constants'

/**
 * 设置模型。
 *
 * 这里是设置的唯一权威定义：主进程用 schema 校验落盘内容，
 * 渲染进程只引用类型（不打包 zod），因此新增字段时改动集中在本文件。
 */

export const THEMES = ['system', 'light', 'dark'] as const
export const AI_PRESENTATIONS = ['dock', 'modal'] as const
export const DOCK_WIDTH_MIN = 320
export const DOCK_WIDTH_MAX = 720
export const DOCK_WIDTH_DEFAULT = 440
export const SIDEBAR_WIDTH_MIN = 160
export const SIDEBAR_WIDTH_MAX = 420
export const SIDEBAR_WIDTH_DEFAULT = 220
/** 拖拽分栏时给中间内容区保留的最小宽度。 */
export const CONTENT_MIN_WIDTH = 480

const dockWidthSchema = z.number().int().min(DOCK_WIDTH_MIN).max(DOCK_WIDTH_MAX)
const sidebarWidthSchema = z.number().int().min(SIDEBAR_WIDTH_MIN).max(SIDEBAR_WIDTH_MAX)

const aiSettingsSchema = z.object({
  /** 是否启用浏览器入口。 */
  enabled: z.boolean(),
  /** 默认显示形态：停靠右侧或居中弹窗。 */
  presentation: z.enum(AI_PRESENTATIONS),
  /** 停靠形态下的宽度（像素）。 */
  dockWidth: dockWidthSchema,
})

const moduleSettingsSchema = z.object({
  /** 模块目录变化时自动重新加载。 */
  hotReload: z.boolean(),
  /** 在模块列表中显示协议版本徽章。 */
  showApiVersion: z.boolean(),
})

const layoutSchema = z.object({
  /** 左侧栏宽度（像素），由分栏拖拽写入。 */
  sidebarWidth: sidebarWidthSchema,
})

export const settingsSchema = z.object({
  version: z.literal(SETTINGS_SCHEMA_VERSION),
  /** 界面主题；system 跟随系统。 */
  theme: z.enum(THEMES),
  ai: aiSettingsSchema,
  modules: moduleSettingsSchema,
  /** 三栏布局尺寸；旧版设置文件缺这一项时补默认值。 */
  layout: layoutSchema.default({ sidebarWidth: SIDEBAR_WIDTH_DEFAULT }),
  /** 最后一次写入时间（ISO 8601）。 */
  updatedAt: z.string(),
})

export type Settings = z.infer<typeof settingsSchema>
export type Theme = Settings['theme']
export type AiSettings = Settings['ai']
export type ModuleSettings = Settings['modules']
export type LayoutSettings = Settings['layout']

/** 局部更新：只提交要改的字段，嵌套对象按字段合并。 */
export const settingsPatchSchema = z.object({
  theme: z.enum(THEMES).optional(),
  ai: z
    .object({
      enabled: z.boolean().optional(),
      presentation: z.enum(AI_PRESENTATIONS).optional(),
      dockWidth: dockWidthSchema.optional(),
    })
    .optional(),
  modules: z
    .object({
      hotReload: z.boolean().optional(),
      showApiVersion: z.boolean().optional(),
    })
    .optional(),
  layout: z
    .object({
      sidebarWidth: sidebarWidthSchema.optional(),
    })
    .optional(),
})

export type SettingsPatch = z.infer<typeof settingsPatchSchema>

/** 首次启动或设置文件损坏时使用的默认值。 */
export function createDefaultSettings(now: string = new Date().toISOString()): Settings {
  return {
    version: SETTINGS_SCHEMA_VERSION,
    theme: 'system',
    ai: {
      enabled: false,
      presentation: 'dock',
      dockWidth: DOCK_WIDTH_DEFAULT,
    },
    modules: {
      hotReload: true,
      showApiVersion: false,
    },
    layout: {
      sidebarWidth: SIDEBAR_WIDTH_DEFAULT,
    },
    updatedAt: now,
  }
}

/**
 * 把局部更新合并进当前设置。
 *
 * 逐字段合并而不是展开对象，避免 `exactOptionalPropertyTypes` 下
 * 「显式的 undefined」覆盖已有值。
 */
export function mergeSettings(
  current: Settings,
  patch: SettingsPatch,
  now: string = new Date().toISOString(),
): Settings {
  const ai = patch.ai ?? {}
  const modules = patch.modules ?? {}
  const layout = patch.layout ?? {}
  return {
    version: SETTINGS_SCHEMA_VERSION,
    theme: patch.theme ?? current.theme,
    ai: {
      enabled: ai.enabled ?? current.ai.enabled,
      presentation: ai.presentation ?? current.ai.presentation,
      dockWidth: ai.dockWidth ?? current.ai.dockWidth,
    },
    modules: {
      hotReload: modules.hotReload ?? current.modules.hotReload,
      showApiVersion: modules.showApiVersion ?? current.modules.showApiVersion,
    },
    layout: {
      sidebarWidth: layout.sidebarWidth ?? current.layout.sidebarWidth,
    },
    updatedAt: now,
  }
}
