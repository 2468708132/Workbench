import { z } from 'zod'
import { settingsPatchSchema, settingsSchema } from './settings'
import { MODULE_ID_PATTERN, moduleDescriptorSchema } from './wapi'
import {
  libraryDocumentSchema,
  libraryIdSchema,
  libraryNoteSchema,
  linkAddSchema,
  linkUpdateSchema,
  noteCreateSchema,
  noteExportSchema,
  noteSearchSchema,
  noteUpdateSchema,
} from './library'

/**
 * IPC 契约：通道名、入参 schema、出参 schema 的唯一来源。
 *
 * 主进程据此注册处理器并在两侧校验，渲染进程只引用导出的类型，
 * 因此新增一个通道只需要改这一个文件（再加一个处理器实现）。
 */

/** 命名空间与模块 id 共用的安全标识规则，同时防止路径穿越。 */
export const NAMESPACE_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/

const namespaceSchema = z.string().regex(NAMESPACE_PATTERN, '命名空间只允许小写字母、数字、点、下划线与连字符')
const keySchema = z.string().min(1).max(200)

export const systemInfoSchema = z.object({
  appVersion: z.string(),
  electron: z.string(),
  chrome: z.string(),
  node: z.string(),
  platform: z.string(),
  arch: z.string(),
  dataDir: z.string(),
  logFile: z.string(),
  /** 是否运行在打包产物里（决定设置页是否提供「更改数据目录」）。 */
  packaged: z.boolean(),
})

export type SystemInfo = z.infer<typeof systemInfoSchema>

/** 由主进程注入的运行环境信息（与数据路径无关的部分）。 */
export type RuntimeInfo = Omit<SystemInfo, 'dataDir' | 'logFile'>

/** AI 弹窗（独立窗口）对主窗口发起的动作。 */
export const AI_POPUP_ACTIONS = ['dock', 'close'] as const
export type AiPopupAction = (typeof AI_POPUP_ACTIONS)[number]
/** 主进程通知渲染层的弹窗事件：`closed` 用户关窗，`dock` 请求停靠回主窗口。 */
export type AiPopupEvent = 'closed' | 'dock'
/** 笔记编辑窗口关闭后通知主窗口刷新资料数据。 */
export type NoteEditorEvent = 'closed'

export const ipcContracts = {
  'system:info': {
    input: z.undefined(),
    output: systemInfoSchema,
  },
  'settings:get': {
    input: z.undefined(),
    output: settingsSchema,
  },
  'settings:update': {
    input: settingsPatchSchema,
    output: settingsSchema,
  },
  'storage:get': {
    input: z.object({ namespace: namespaceSchema, key: keySchema }),
    output: z.object({ value: z.unknown() }),
  },
  'storage:set': {
    input: z.object({ namespace: namespaceSchema, key: keySchema, value: z.unknown() }),
    output: z.object({ ok: z.literal(true) }),
  },
  'storage:list': {
    input: z.object({ namespace: namespaceSchema }),
    output: z.object({ keys: z.array(z.string()) }),
  },
  /** 主窗口请求打开/关闭独立 AI 窗口。 */
  'ai:popup': {
    input: z.object({ open: z.boolean() }),
    output: z.object({ open: z.boolean() }),
  },
  /** 独立 AI 窗口请求停靠回主窗口或直接关闭。 */
  'ai:popup-action': {
    input: z.object({ action: z.enum(AI_POPUP_ACTIONS) }),
    output: z.object({ ok: z.literal(true) }),
  },
  'modules:list': {
    input: z.undefined(),
    output: z.object({ modules: z.array(moduleDescriptorSchema) }),
  },
  'modules:reload': {
    input: z.undefined(),
    output: z.object({ modules: z.array(moduleDescriptorSchema) }),
  },
  'modules:set-enabled': {
    input: z.object({ id: z.string().regex(MODULE_ID_PATTERN), enabled: z.boolean() }),
    output: z.object({ modules: z.array(moduleDescriptorSchema) }),
  },
  'modules:storage:get': {
    input: z.object({ id: z.string().regex(MODULE_ID_PATTERN), key: keySchema }),
    output: z.object({ value: z.unknown() }),
  },
  'modules:storage:set': {
    input: z.object({ id: z.string().regex(MODULE_ID_PATTERN), key: keySchema, value: z.unknown() }),
    output: z.object({ ok: z.literal(true) }),
  },
  'modules:storage:list': {
    input: z.object({ id: z.string().regex(MODULE_ID_PATTERN) }),
    output: z.object({ keys: z.array(z.string()) }),
  },
  'modules:storage:delete': {
    input: z.object({ id: z.string().regex(MODULE_ID_PATTERN), key: keySchema }),
    output: z.object({ removed: z.boolean() }),
  },
  'modules:log': {
    input: z.object({
      id: z.string().regex(MODULE_ID_PATTERN),
      level: z.enum(['info', 'warn', 'error']),
      message: z.string().min(1).max(4000),
    }),
    output: z.object({ ok: z.literal(true) }),
  },
  'library:get': {
    input: z.undefined(),
    output: z.object({ document: libraryDocumentSchema }),
  },
  /** 读取单条笔记正文；列表只拿索引摘要。 */
  'library:note:get': {
    input: libraryIdSchema,
    output: z.object({ note: libraryNoteSchema }),
  },
  /** 在标题 / 标签 / 正文里搜索；返回匹配的笔记 id。 */
  'library:note:search': {
    input: noteSearchSchema,
    output: z.object({ ids: z.array(z.string().uuid()) }),
  },
  'library:note:create': {
    input: noteCreateSchema,
    output: z.object({ document: libraryDocumentSchema }),
  },
  'library:note:update': {
    input: noteUpdateSchema,
    output: z.object({ document: libraryDocumentSchema }),
  },
  'library:note:delete': {
    input: libraryIdSchema,
    output: z.object({ document: libraryDocumentSchema }),
  },
  'library:link:add': {
    input: linkAddSchema,
    output: z.object({ document: libraryDocumentSchema }),
  },
  'library:link:update': {
    input: linkUpdateSchema,
    output: z.object({ document: libraryDocumentSchema }),
  },
  'library:link:delete': {
    input: libraryIdSchema,
    output: z.object({ document: libraryDocumentSchema }),
  },
  'library:attachment:delete': {
    input: libraryIdSchema,
    output: z.object({ document: libraryDocumentSchema }),
  },
  /** 仅 Electron 宿主：打开系统文件选择器并复制进附件目录。 */
  'library:attachment:import': {
    input: z.undefined(),
    output: z.object({ document: libraryDocumentSchema, imported: z.number().int().min(0) }),
  },
  /** 仅 Electron 宿主：用系统默认程序打开附件。 */
  'library:attachment:open': {
    input: libraryIdSchema,
    output: z.object({ ok: z.literal(true) }),
  },
  /** 仅 Electron 宿主：把一条笔记导出为 Markdown（保存对话框选择路径）。 */
  'library:note:export': {
    input: noteExportSchema,
    output: z.object({ path: z.string().nullable() }),
  },
  /** 仅 Electron 宿主：选择并保存自定义数据目录（重启后生效）。 */
  'app:data-dir:choose': {
    input: z.undefined(),
    output: z.object({ path: z.string().nullable() }),
  },
  /** 仅 Electron 宿主：删除自定义数据目录配置，恢复默认位置（重启后生效）。 */
  'app:data-dir:reset': {
    input: z.undefined(),
    output: z.object({ path: z.string() }),
  },
  /**
   * 仅 Electron 宿主：打开独立笔记编辑窗口（模态子窗口，可拖出主窗口区域）。
   * 窗口内直接走 library:note:update 保存。
   */
  'note:editor:open': {
    input: z.object({ noteId: z.string().uuid() }),
    output: z.object({ ok: z.literal(true) }),
  },
} as const

export type IpcContracts = typeof ipcContracts
export type IpcChannel = keyof IpcContracts
export type IpcInput<C extends IpcChannel> = z.input<IpcContracts[C]['input']>
export type IpcOutput<C extends IpcChannel> = z.output<IpcContracts[C]['output']>

/** 统一响应信封：处理器不抛异常跨越进程边界，错误以数据形式返回。 */
export type IpcResponse<T> =
  | { ok: true; value: T }
  | { ok: false; error: { code: string; message: string } }

/** 稳定的错误码，渲染进程可据此分支处理。 */
export const IPC_ERROR_CODES = {
  invalidInput: 'invalid_input',
  invalidOutput: 'invalid_output',
  storageInvalidNamespace: 'storage_invalid_namespace',
  storageTooLarge: 'storage_too_large',
  moduleNotFound: 'module_not_found',
  moduleForbidden: 'module_forbidden',
  libraryNotFound: 'library_not_found',
  libraryTooLarge: 'library_too_large',
  libraryInvalidFile: 'library_invalid_file',
  unknownChannel: 'unknown_channel',
  internal: 'internal',
} as const
