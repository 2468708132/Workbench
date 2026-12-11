import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve('src/shared'),
      '@main': resolve('src/main'),
      '@core': resolve('src/core'),
    },
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts', 'test/**/*.test.tsx'],
    reporters: ['default'],
    // 使用线程池而非 fork：本机受限环境下无法派生新进程
    pool: 'threads',
  },
})
