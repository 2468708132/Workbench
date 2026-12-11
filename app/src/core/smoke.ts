import { IPC_ERROR_CODES, type IpcResponse, type RuntimeInfo } from '@shared/ipc'
import { buildIpcHandlers, type AppContext } from '@core/context'
import { createIpcDispatcher } from './ipc/dispatch'

/**
 * 主进程冒烟测试。
 *
 * 不创建窗口，直接走「渲染进程会走的那条 IPC 链路」：
 * 分发器 → 处理器 → 服务 → 落盘，覆盖成功路径与三类典型失败。
 * 通过 `--smoke` 触发，结果同时打印到 stdout 并写入 smoke-result.json。
 */

export interface SmokeStep {
  name: string
  ok: boolean
  detail: string
}

export interface SmokeResult {
  ok: boolean
  baseDir: string
  elapsedMs: number
  steps: SmokeStep[]
}

export async function runSmokeTest(context: AppContext, runtime: RuntimeInfo): Promise<SmokeResult> {
  const startedAt = Date.now()
  const steps: SmokeStep[] = []
  const dispatch = createIpcDispatcher(buildIpcHandlers(context, runtime), context.logger.scope('smoke'))

  const record = (name: string, ok: boolean, detail: string): void => {
    steps.push({ name, ok, detail })
  }

  const expectOk = async <T>(
    name: string,
    channel: string,
    payload?: unknown,
  ): Promise<{ ok: true; value: T } | null> => {
    const response = (await dispatch(channel, payload)) as IpcResponse<T>
    record(name, response.ok, response.ok ? '成功' : `${response.error.code}: ${response.error.message}`)
    return response.ok ? response : null
  }

  const expectFailure = async (name: string, channel: string, payload: unknown, code: string): Promise<void> => {
    const response = await dispatch(channel, payload)
    const matched = !response.ok && response.error.code === code
    record(name, matched, response.ok ? '本应失败却成功' : response.error.code)
  }

  // 1. 系统信息
  const info = await expectOk<{ appVersion: string }>('ipc:system-info', 'system:info', undefined)
  if (info !== null) {
    record('ipc:system-info-version', info.value.appVersion === runtime.appVersion, runtime.appVersion)
  }

  // 2. 设置读取与更新
  await expectOk('ipc:settings-get', 'settings:get', undefined)
  const original = context.settings.get()
  const flipped = original.theme === 'dark' ? 'light' : 'dark'
  const updated = await expectOk<{ theme: string }>('ipc:settings-update', 'settings:update', { theme: flipped })
  if (updated !== null) {
    record('ipc:settings-persisted', updated.value.theme === flipped, flipped)
  }
  await context.settings.update({ theme: original.theme })

  // 3. 存储写入与读回
  const payload = { at: new Date().toISOString(), value: 42 }
  await expectOk('ipc:storage-set', 'storage:set', { namespace: 'smoke', key: 'ping', value: payload })
  const readBack = await expectOk<{ value: unknown }>('ipc:storage-get', 'storage:get', {
    namespace: 'smoke',
    key: 'ping',
  })
  if (readBack !== null) {
    record('ipc:storage-roundtrip', JSON.stringify(readBack.value.value) === JSON.stringify(payload), '内容一致')
  }

  // 4. 失败路径
  await expectFailure('guard:invalid-theme', 'settings:update', { theme: 'neon' }, IPC_ERROR_CODES.invalidInput)
  await expectFailure(
    'guard:invalid-namespace',
    'storage:get',
    { namespace: '../escape', key: 'k' },
    IPC_ERROR_CODES.invalidInput,
  )
  await expectFailure('guard:unknown-channel', 'no:such-channel', undefined, IPC_ERROR_CODES.unknownChannel)

  const result: SmokeResult = {
    ok: steps.every((step) => step.ok),
    baseDir: context.paths.base,
    elapsedMs: Date.now() - startedAt,
    steps,
  }

  context.logger.info('冒烟测试完成', { ok: result.ok, steps: steps.length })
  return result
}
