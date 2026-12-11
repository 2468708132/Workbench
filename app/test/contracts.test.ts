import { describe, expect, it } from 'vitest'
import { ipcContracts } from '@shared/ipc'
import { settingsPatchSchema, settingsSchema, createDefaultSettings } from '@shared/settings'

describe('共享契约', () => {
  it('默认设置符合 schema', () => {
    expect(settingsSchema.safeParse(createDefaultSettings()).success).toBe(true)
  })

  it('拒绝未知主题与越界宽度', () => {
    expect(settingsPatchSchema.safeParse({ theme: 'neon' }).success).toBe(false)
    expect(settingsPatchSchema.safeParse({ ai: { dockWidth: 100 } }).success).toBe(false)
    expect(settingsPatchSchema.safeParse({ ai: { dockWidth: 9000 } }).success).toBe(false)
  })

  it('接受部分补丁并忽略未声明字段', () => {
    const parsed = settingsPatchSchema.safeParse({ theme: 'dark', unknownField: 1 })
    expect(parsed.success).toBe(true)
    expect(parsed.success && parsed.data.theme).toBe('dark')
    expect(parsed.success && 'unknownField' in parsed.data).toBe(false)
  })

  it('存储通道拒绝非法命名空间', () => {
    const contract = ipcContracts['storage:get']
    expect(contract.input.safeParse({ namespace: 'ok-ns', key: 'k' }).success).toBe(true)
    expect(contract.input.safeParse({ namespace: '../escape', key: 'k' }).success).toBe(false)
    expect(contract.input.safeParse({ namespace: 'Upper', key: 'k' }).success).toBe(false)
    expect(contract.input.safeParse({ namespace: 'ok', key: '' }).success).toBe(false)
  })

  it('每个通道都有入参与出参 schema', () => {
    for (const [channel, contract] of Object.entries(ipcContracts)) {
      expect(contract.input, channel).toBeDefined()
      expect(contract.output, channel).toBeDefined()
    }
  })
})
