import type { IpcChannel, IpcInput, IpcOutput, IpcResponse } from '@shared/ipc'
import { workbench } from './bridge'

/**
 * 渲染进程侧的 IPC 客户端。
 *
 * 通道与载荷的类型来自共享契约，调用方无法写错通道名或参数形状；
 * 失败时抛出带稳定错误码的 `IpcError`，方便界面按类型处理。
 * 底层桥接由 `bridge.ts` 决定走 Electron 预加载还是本地 HTTP。
 */

export class IpcError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'IpcError'
    this.code = code
  }
}

export async function invoke<C extends IpcChannel>(
  channel: C,
  input: IpcInput<C>,
): Promise<IpcOutput<C>> {
  const response = (await workbench.invoke(channel, input)) as IpcResponse<IpcOutput<C>>
  if (!response.ok) throw new IpcError(response.error.code, response.error.message)
  return response.value
}

/** 把未知异常折叠成可展示的一句话。 */
export function describeError(error: unknown): string {
  if (error instanceof IpcError) return `${error.message}（${error.code}）`
  if (error instanceof Error) return error.message
  return String(error)
}
