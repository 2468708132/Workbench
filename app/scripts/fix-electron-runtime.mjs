/**
 * Electron 运行时诊断与兜底。
 *
 * 背景：本机下载版 electron.exe 启动即以 0x80000003 退出（`--version` 亦然），
 * 而 DSH Desktop 自带的同版本 Electron 正常。本脚本按顺序判断：
 *   1. 我们的运行时能否启动；
 *   2. 若不能，DSH 的运行时能否启动；
 *   3. 若 DSH 能而我们不能，说明问题出在「下载的这份二进制」，
 *      此时用 DSH 的运行时覆盖（原文件备份为 electron.exe.orig），再验证一次。
 *
 * 说明：只用「退出码」判断，不读取子进程输出，因此不依赖管道。
 * 用法：node scripts/fix-electron-runtime.mjs
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const ourExe = join(root, 'node_modules', 'electron', 'dist', 'electron.exe')
const ourDist = join(root, 'node_modules', 'electron', 'dist')
const dshDir = 'D:\\deepseek_harness'
const dshExe = join(dshDir, 'DeepSeek Harness.exe')
const backupExe = `${ourExe}.orig`

const print = (label, value) => console.log(`  ${label}: ${value}`)

function spawnEnv() {
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  return env
}

/** 只取退出码；stdio 设为 ignore，避免受限环境下的管道限制。 */
function probe(exe) {
  const result = spawnSync(exe, ['--version'], {
    stdio: 'ignore',
    timeout: 20000,
    env: spawnEnv(),
  })
  if (result.error) return { code: null, error: result.error.message }
  return { code: result.status, error: null }
}

function describe(probeResult) {
  if (probeResult.error) return `无法启动（${probeResult.error}）`
  if (probeResult.code === 0) return '正常（退出码 0）'
  return `异常退出（退出码 ${probeResult.code}）`
}

function runtimeVersion(exe) {
  try {
    return readFileSync(join(dirname(exe), 'version'), 'utf8').trim()
  } catch {
    return '未知'
  }
}

console.log('\n=== 1. 环境 ===')
print('工作目录', root)
print('平台', `${process.platform}-${process.arch}`)
print('ELECTRON_RUN_AS_NODE', process.env.ELECTRON_RUN_AS_NODE ?? '(未设置)')

console.log('\n=== 2. 我们的 Electron 运行时 ===')
if (!existsSync(ourExe)) {
  console.log('  找不到 node_modules/electron/dist/electron.exe，请先执行 npm install')
  process.exit(1)
}
print('版本文件', runtimeVersion(ourExe))
print('文件大小', `${(statSync(ourExe).size / 1024 / 1024).toFixed(1)} MB`)
const ours = probe(ourExe)
print('启动结果', describe(ours))

if (!ours.error && ours.code === 0) {
  console.log('\n结论：运行时可用，直接 npm run dev 即可。\n')
  process.exit(0)
}

console.log('\n=== 3. DSH 自带的 Electron 运行时（对照组）===')
if (!existsSync(dshExe)) {
  console.log('  找不到 DSH 运行时，无法对照。')
  console.log('\n结论：当前环境的 Electron 无法启动，且没有可用的对照组。')
  console.log('      请尝试从「资源管理器」启动一个全新的 cmd 窗口后再运行 npm run dev。\n')
  process.exit(2)
}
print('版本文件', runtimeVersion(dshExe))
print('文件大小', `${(statSync(dshExe).size / 1024 / 1024).toFixed(1)} MB`)
const dsh = probe(dshExe)
print('启动结果', describe(dsh))

if (dsh.error || dsh.code !== 0) {
  console.log('\n结论：对照组同样无法启动 —— 说明是这个「启动环境」在拦截 Electron GUI 进程，')
  console.log('      与下载的二进制无关。')
  console.log('      请改用普通 cmd / PowerShell（从开始菜单或 Win+R 打开，不要用 IDE 或带沙箱的终端）')
  console.log('      然后重新运行 npm run dev。\n')
  process.exit(3)
}

console.log('\n=== 4. 对照组可用、我们不可用：用 DSH 的运行时覆盖 ===')
if (existsSync(backupExe)) {
  console.log('  已存在备份，跳过备份步骤')
} else {
  copyFileSync(ourExe, backupExe)
  print('已备份', `${backupExe.replace(root + '\\', '')}`)
}
copyFileSync(dshExe, ourExe)
print('已用对照组覆盖', 'electron.exe')

// 补齐对照目录里我们缺失的同级依赖（例如 dxil.dll）
let copied = 0
for (const name of ['dxil.dll', 'dxcompiler.dll']) {
  const source = join(dshDir, name)
  const target = join(ourDist, name)
  if (existsSync(source) && !existsSync(target)) {
    copyFileSync(source, target)
    copied += 1
  }
}
print('补充依赖文件', `${copied} 个`)

const retry = probe(ourExe)
print('覆盖后启动结果', describe(retry))

if (!retry.error && retry.code === 0) {
  console.log('\n结论：覆盖后可用。原因是下载的这份 electron.exe 在本机被拦，')
  console.log('      当前使用的是 DSH 同版本运行时（原文件已备份为 electron.exe.orig）。')
  console.log('      这是临时方案，正式分发前需要查清拦截来源。\n')
  process.exit(0)
}

console.log('\n结论：覆盖后仍然失败，说明问题不在二进制文件本身。\n')
process.exit(4)
