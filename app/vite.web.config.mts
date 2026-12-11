import { resolve } from 'node:path'
import { defineConfig } from 'vite'

/**
 * Web 宿主的构建配置：把 src/web/entry.ts 打成可在普通 Node 里执行的单文件。
 * 与 electron.vite.config.mts 分开，避免影响 Electron 三端构建。
 */
export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve('src/shared'),
      '@core': resolve('src/core'),
    },
  },
  build: {
    ssr: resolve('src/web/entry.ts'),
    outDir: 'out/web',
    emptyOutDir: true,
    target: 'node20',
    minify: false,
    rollupOptions: {
      output: { format: 'cjs', entryFileNames: 'entry.cjs' },
    },
  },
})
