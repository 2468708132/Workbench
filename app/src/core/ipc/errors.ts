import { ZodError } from 'zod'
import { IPC_ERROR_CODES } from '@shared/ipc'
import { LibraryError } from '@core/services/library'
import { ModuleError } from '@core/services/modules'
import { StorageError } from '@core/services/storage'

export interface IpcErrorPayload {
  code: string
  message: string
}

/** 把 zod 的校验问题压成一行可读文本。 */
export function formatIssues(error: ZodError): string {
  const detail = error.issues
    .map((issue) => {
      const path = issue.path.join('.')
      return path === '' ? issue.message : `${path}: ${issue.message}`
    })
    .join('; ')
  return detail === '' ? '参数校验失败' : detail
}

/**
 * 把内部异常翻译成可以跨进程传输的错误载荷。
 * 永远不把堆栈或内部路径泄露给渲染进程。
 */
export function toIpcError(error: unknown): IpcErrorPayload {
  if (error instanceof ZodError) {
    return { code: IPC_ERROR_CODES.invalidInput, message: formatIssues(error) }
  }

  if (error instanceof StorageError) {
    return {
      code:
        error.code === 'invalid_namespace'
          ? IPC_ERROR_CODES.storageInvalidNamespace
          : IPC_ERROR_CODES.storageTooLarge,
      message: error.message,
    }
  }

  if (error instanceof ModuleError) {
    return {
      code: error.code === 'not_found' ? IPC_ERROR_CODES.moduleNotFound : IPC_ERROR_CODES.moduleForbidden,
      message: error.message,
    }
  }

  if (error instanceof LibraryError) {
    const code =
      error.code === 'not_found'
        ? IPC_ERROR_CODES.libraryNotFound
        : error.code === 'too_large'
          ? IPC_ERROR_CODES.libraryTooLarge
          : IPC_ERROR_CODES.libraryInvalidFile
    return { code, message: error.message }
  }

  if (error instanceof Error) {
    return { code: IPC_ERROR_CODES.internal, message: error.message }
  }

  return { code: IPC_ERROR_CODES.internal, message: String(error) }
}
