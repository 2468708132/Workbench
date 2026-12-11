/**
 * 启动诊断脚本（不修改任何工程状态）。
 *
 * 用途：当 `npm run dev` 出现「窗口没出来、控制台也没有报错」时，
 * 直接驱动 Electron 跑一遍，把真实输出与引导日志打出来。
 *
 * 用法：node scripts/diagnose.mjs
 */
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = process.cwd()
const electronBin = join(root, 'node_modules', 'electron', 'dist', 'electron.exe')
const bootLog = join(tmpdir(), 'study-workbench-boot.log')
const smokeHome = join(tmpdir(), 'study-workbench-diagnose')

const print = (label, value) => console.log(`  ${label}: ${value}`)

function runElectron(args, timeoutMs = 30000, extraEnv = {}) {
  return new Promise((resolve) => {
    const env = { ...process.env, ...extraEnv }
    delete env.ELECTRON_RUN_AS_NODE
    const child = spawn(electronBin, args, { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => {
      stdout += chunk
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk
    })
    const timer = setTimeout(() => {
      child.kill()
    }, timeoutMs)
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code, stdout, stderr })
    })
    child.on('error', (error) => {
      clearTimeout(timer)
      resolve({ code: null, stdout, stderr: `${stderr}\nspawn 失败: ${error.message}` })
    })
  })
}

console.log('\n=== 1. 环境 ===')
print('node', process.version)
print('工作目录', root)
print('ELECTRON_RUN_AS_NODE', process.env.ELECTRON_RUN_AS_NODE ?? '(未设置，正常)')
print('electron 可执行文件', existsSync(electronBin) ? '存在' : '缺失')
print('主进程产物', existsSync(join(root, 'out', 'main', 'index.js')) ? '存在' : '缺失（先跑 npm run build）')

console.log('\n=== 2. Electron 自身能否启动 ===')
const version = await runElectron(['--version'])
print('退出码', String(version.code))
print('输出', (version.stdout || version.stderr || '(无输出)').trim())

console.log('\n=== 3. 主进程冒烟（不建窗口） ===')
rmSync(bootLog, { force: true })
const smoke = await runElectron(['.', '--smoke'], 60000, { STUDY_WORKBENCH_HOME: smokeHome })
print('退出码', String(smoke.code))
const smokeOut = (smoke.stdout || '').trim()
const smokeErr = (smoke.stderr || '').trim()
if (smokeOut) print('stdout', smokeOut.slice(0, 1500))
if (smokeErr) print('stderr', smokeErr.slice(0, 1500))
const resultFile = join(smokeHome, 'smoke-result.json')
if (existsSync(resultFile)) {
  print('冒烟结果', readFileSync(resultFile, 'utf8').replace(/\s+/g, ' ').slice(0, 900))
}

console.log('\n=== 4. 引导日志 ===')
if (existsSync(bootLog)) {
  console.log(readFileSync(bootLog, 'utf8').trim())
} else {
  console.log('  (未生成——主进程脚本没有被执行到)')
}

console.log('\n诊断完成。请把以上全部输出贴回给助手。\n')
