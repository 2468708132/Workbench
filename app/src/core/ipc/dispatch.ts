import {
  IPC_ERROR_CODES,
  ipcContracts,
  type IpcChannel,
  type IpcInput,
  type IpcOutput,
  type IpcResponse,
} from '@shared/ipc'
import type { Logger } from '@core/services/logger'
import { formatIssues, toIpcError } from './errors'

/**
 * IPC 分发器。
 *
 * 这里刻意不依赖 Electron：输入校验 → 执行 → 输出校验 → 结果信封，
 * 全部是纯逻辑，因此可以在 Node 里直接单测（本机无法启动 Electron 时尤其重要）。
 * `register.ts` 只负责把它挂到 ipcMain 上。
 */

/**
 * 处理器表。通道按需实现：未实现的通道在运行时分发时返回 `unknown_channel`，
 * 这样 core 层只提供宿主无关的处理器，Electron 宿主再补上窗口相关的通道。
 */
export type IpcHandlerMap = {
  [C in IpcChannel]?: (input: IpcInput<C>) => IpcOutput<C> | Promise<IpcOutput<C>>
}

export type IpcDispatcher = (channel: string, raw: unknown) => Promise<IpcResponse<unknown>>

interface ContractEntry {
  readonly input: { safeParse(value: unknown): { success: boolean; data?: unknown; error?: unknown } }
  readonly output: { safeParse(value: unknown): { success: boolean; data?: unknown; error?: unknown } }
}

const contracts = ipcContracts as unknown as Record<string, ContractEntry | undefined>

export function createIpcDispatcher(handlers: IpcHandlerMap, logger: Logger): IpcDispatcher {
  const handlerTable = handlers as unknown as Record<string, ((input: unknown) => unknown) | undefined>

  return async (channel, raw) => {
    const contract = contracts[channel]
    const handler = handlerTable[channel]

    if (contract === undefined || handler === undefined) {
      return {
        ok: false,
        error: { code: IPC_ERROR_CODES.unknownChannel, message: `未知通道：${channel}` },
      }
    }

    const parsedInput = contract.input.safeParse(raw)
    if (!parsedInput.success) {
      return {
        ok: false,
        error: {
          code: IPC_ERROR_CODES.invalidInput,
          message: formatIssues(parsedInput.error as never),
        },
      }
    }

    let value: unknown
    try {
      value = await handler(parsedInput.data)
    } catch (error) {
      const payload = toIpcError(error)
      logger.warn('IPC 调用失败', { channel, code: payload.code, message: payload.message })
      return { ok: false, error: payload }
    }

    const parsedOutput = contract.output.safeParse(value)
    if (!parsedOutput.success) {
      logger.warn('IPC 返回值不符合契约', { channel })
      return {
        ok: false,
        error: { code: IPC_ERROR_CODES.invalidOutput, message: `通道 ${channel} 的返回值不符合契约` },
      }
    }

    return { ok: true, value: parsedOutput.data }
  }
}
