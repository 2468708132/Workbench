import { z } from 'zod'

/**
 * WAPI v1：工作台扩展协议（清单 + 运行时 API）的共享契约。
 *
 * 这里是清单与模块描述的唯一定义：主进程扫描时用它校验磁盘上的 manifest，
 * 渲染层用 `ModuleDescriptor` 渲染列表与页面，两侧不会各写一套字段。
 */

/** 主版本号：清单的 `workbenchApiVersion` 主版本必须与它一致。 */
export const WAPI_MAJOR = 1
export const WAPI_VERSION = '1.0'

/** 模块 id 同时用作存储命名空间，规则与 storage 一致。 */
export const MODULE_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/

export const MODULE_PERMISSIONS = ['ui', 'storage', 'events', 'workbench', 'log'] as const
export type ModulePermission = (typeof MODULE_PERMISSIONS)[number]

const idSchema = z.string().regex(MODULE_ID_PATTERN, '模块 id 只允许小写字母、数字、点、下划线与连字符')
const entryPathSchema = z
  .string()
  .min(1)
  .max(200)
  .refine((value) => !value.startsWith('/') && !value.startsWith('\\'), '入口必须是相对路径')
  .refine((value) => !value.split(/[\\/]/).includes('..'), '入口不能包含 ..')

export const moduleNameSchema = z.object({
  zh: z.string().min(1).max(60),
  en: z.string().min(1).max(60).optional(),
})

export const modulePageSchema = z.object({
  id: z.string().regex(MODULE_ID_PATTERN, '页面 id 不合法'),
  title: z.string().min(1).max(60),
  icon: z.string().min(1).max(40).optional(),
  order: z.number().int().min(0).max(100000).optional(),
})

export const moduleCommandSchema = z.object({
  id: z.string().regex(MODULE_ID_PATTERN, '命令 id 不合法'),
  title: z.string().min(1).max(80),
  description: z.string().max(200).optional(),
})

/** manifest.json 的结构。 */
export const moduleManifestSchema = z.object({
  id: idSchema,
  version: z
    .string()
    .regex(/^\d+\.\d+(\.\d+)?(-[0-9A-Za-z.-]+)?$/, '版本号格式应为 1.2.3'),
  name: moduleNameSchema,
  description: z.string().max(200).optional(),
  workbenchApiVersion: z.string().min(1).max(20),
  entry: entryPathSchema.optional(),
  permissions: z.array(z.enum(MODULE_PERMISSIONS)).max(MODULE_PERMISSIONS.length).optional(),
  pages: z.array(modulePageSchema).max(50).optional(),
  commands: z.array(moduleCommandSchema).max(50).optional(),
  /** 内置图标名（来自工作台 Icon 集合），缺省用 grid。 */
  icon: z.string().min(1).max(40).optional(),
})

export type ModuleManifest = z.infer<typeof moduleManifestSchema>
export type ModuleName = z.infer<typeof moduleNameSchema>
export type ModulePageDeclaration = z.infer<typeof modulePageSchema>
export type ModuleCommandDeclaration = z.infer<typeof moduleCommandSchema>

export const MODULE_STATUSES = ['ready', 'invalid', 'incompatible'] as const
export type ModuleStatus = (typeof MODULE_STATUSES)[number]

/** 模块描述：扫描结果，也是渲染层拿到的东西。 */
export const moduleDescriptorSchema = z.object({
  id: z.string(),
  version: z.string(),
  name: moduleNameSchema,
  description: z.string().optional(),
  workbenchApiVersion: z.string(),
  entry: z.string(),
  permissions: z.array(z.enum(MODULE_PERMISSIONS)),
  pages: z.array(modulePageSchema),
  commands: z.array(moduleCommandSchema),
  icon: z.string().optional(),
  status: z.enum(MODULE_STATUSES),
  enabled: z.boolean(),
  /** 异常/不兼容原因，仅 status 非 ready 时存在。 */
  error: z.string().optional(),
  /** 模块目录名（可读排障用，不是绝对路径）。 */
  folder: z.string(),
})

export type ModuleDescriptor = z.infer<typeof moduleDescriptorSchema>

/** 兼容性判断：主版本一致即可，次版本按向后兼容处理。 */
export function isCompatibleApiVersion(declared: string, supportedMajor: number = WAPI_MAJOR): boolean {
  const major = Number.parseInt(declared.split('.')[0] ?? '', 10)
  return Number.isInteger(major) && major === supportedMajor
}

/** 从清单取默认值（entry 缺省 client.js，permissions 缺省空）。 */
export function normalizeManifest(manifest: ModuleManifest): {
  entry: string
  permissions: ModulePermission[]
  pages: ModulePageDeclaration[]
  commands: ModuleCommandDeclaration[]
  icon: string
} {
  return {
    entry: manifest.entry ?? 'client.js',
    permissions: manifest.permissions ?? [],
    pages: manifest.pages ?? [],
    commands: manifest.commands ?? [],
    icon: manifest.icon ?? 'grid',
  }
}
