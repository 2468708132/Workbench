/**
 * 启动器：先找能让 Electron 开出窗口的参数组合，找不到就改用 Web 宿主。
 *
 * 背景：本机 Chromium 的默认启动路径会崩（沙箱初始化 / GPU 初始化失败），
 * 进程在加载应用代码之前就以 0x80000003 或 0xFFFF7003 退出，
 * 窗口不出现、控制台也没有任何报错。
 *
 * 策略：
 *   1. 按「从最安全到最能跑」排列的参数组合逐个探测；
 *   2. 每次探测都真实创建一次窗口（主进程 --probe 模式 + 标记文件），
 *      只看退出码不够，崩溃可能发生在建窗阶段；
 *   3. 全部失败则改用 Web 宿主（本地服务 + 浏览器），与 Electron 共用 core 层；
 *   4. 探测结论写入缓存，后续启动不再重复探测。
 *
 * 用法：
 *   node scripts/launch.mjs           启动
 *   node scripts/launch.mjs --check   只探测并打印结果
 *   node scripts/launch.mjs --recheck 忽略缓存重新探测
 *
 * 环境变量：
 *   WB_REQUIRE_SANDBOX=1     只尝试保留沙箱的组合
 *   WB_ALLOW_WEB_FALLBACK=1  Electron 不可用时自动启动 Web 宿主（默认不启动，只给出提示）
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const isWindows = process.platform === 'win32'
const electronExe = isWindows
  ? join(root, 'node_modules', 'electron', 'dist', 'electron.exe')
  : join(root, 'node_modules', '.bin', 'electron')
const electronViteBin = join(root, 'node_modules', 'electron-vite', 'bin', 'electron-vite.js')
const viteBin = join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const webEntry = join(root, 'out', 'web', 'entry.cjs')
const builtMain = join(root, 'out', 'main', 'index.js')
const marker = join(tmpdir(), 'study-workbench-probe.json')
const cacheFile = join(root, '.cache', 'launch-profile.json')

/** 从「最安全」到「最能跑」排列；命中第一个可用的就停。 */
const CANDIDATES = [
  { label: '默认（沙箱 + GPU）', flags: [] },
  { label: '关闭沙箱', flags: ['--no-sandbox'] },
  { label: '关闭沙箱 + 关闭 GPU', flags: ['--no-sandbox', '--disable-gpu'] },
  {
    label: '关闭沙箱 + 关闭 GPU + 禁用合成器',
    flags: ['--no-sandbox', '--disable-gpu', '--disable-gpu-compositing', '--disable-software-rasterizer'],
  },
  { label: '关闭沙箱 + 进程内 GPU', flags: ['--no-sandbox', '--disable-gpu', '--in-process-gpu'] },
  {
    label: '关闭沙箱 + 关闭 GPU + 旧合成路径',
    flags: ['--no-sandbox', '--disable-gpu', '--disable-features=VizDisplayCompositor'],
  },
]

const args = process.argv.slice(2)
const checkOnly = args.includes('--check')
const forceRecheck = args.includes('--recheck')
const requireSandbox = process.env['WB_REQUIRE_SANDBOX'] === '1'
const allowWebFallback = process.env['WB_ALLOW_WEB_FALLBACK'] === '1'

const print = (label, value) => console.log(`  ${label}: ${value}`)

function electronVersion() {
  try {
    return readFileSync(join(dirname(electronExe), 'version'), 'utf8').trim()
  } catch {
    return 'unknown'
  }
}

function buildEnv(flags) {
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  if (flags.includes('--no-sandbox')) env.ELECTRON_DISABLE_SANDBOX = '1'
  else delete env.ELECTRON_DISABLE_SANDBOX
  return env
}

/** 用 --probe 真实建一次窗口；只认「退出码 0 且写了标记文件」。 */
function probe(candidate) {
  rmSync(marker, { force: true })
  const result = spawnSync(electronExe, ['.', '--probe', ...candidate.flags], {
    cwd: root,
    env: buildEnv(candidate.flags),
    stdio: 'ignore',
    timeout: 40000,
  })
  if (result.error) return { ok: false, reason: result.error.message }
  if (!existsSync(marker)) return { ok: false, reason: `退出码 ${result.status ?? 'null'}，窗口未创建` }
  return { ok: true }
}

function readCache() {
  try {
    const cached = JSON.parse(readFileSync(cacheFile, 'utf8'))
    if (cached.electronVersion !== electronVersion()) return null
    if (cached.mode === 'web') return { mode: 'web' }
    const candidate = CANDIDATES.find((item) => JSON.stringify(item.flags) === JSON.stringify(cached.flags))
    return candidate === undefined ? null : { mode: 'electron', candidate }
  } catch {
    return null
  }
}

function writeCache(value) {
  try {
    mkdirSync(dirname(cacheFile), { recursive: true })
    writeFileSync(
      cacheFile,
      `${JSON.stringify({ electronVersion: electronVersion(), at: new Date().toISOString(), ...value }, null, 2)}\n`,
      'utf8',
    )
  } catch {
    // 缓存失败不影响启动
  }
}

/** 启动子进程并透传信号与退出码。 */
function runChild(scriptArgs, flags = []) {
  const child = spawn(process.execPath, scriptArgs, {
    cwd: root,
    env: buildEnv(flags),
    stdio: 'inherit',
  })

  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      child.kill(signal)
    })
  }

  child.on('exit', (code, signal) => {
    if (signal) process.exit(0)
    process.exit(code ?? 0)
  })
}

/** Web 宿主：同一套界面换个承载方式。 */
function runWebHost() {
  if (!existsSync(webEntry)) {
    console.log('构建 Web 宿主…')
    const build = spawnSync(process.execPath, [viteBin, 'build', '--config', 'vite.web.config.mts'], {
      cwd: root,
      env: buildEnv([]),
      stdio: 'inherit',
    })
    if (build.status !== 0 || !existsSync(webEntry)) {
      console.log('\nWeb 宿主构建失败，无法继续。\n')
      process.exit(1)
    }
  }
  runChild([webEntry])
}

function main() {
  console.log('\n=== 学习工作台 · 启动前检查 ===')
  print('目录', root)
  print('Electron', existsSync(electronExe) ? electronVersion() : '未安装')

  if (!existsSync(electronExe)) {
    console.log('\n找不到 Electron 运行时。请先执行 npm install，')
    console.log('若缺二进制：node node_modules/electron/install.js\n')
    process.exit(1)
  }

  // 探测需要加载已构建的主进程；首次克隆时先构建一次
  if (!existsSync(builtMain)) {
    console.log('首次运行，先构建一次…')
    const build = spawnSync(process.execPath, [electronViteBin, 'build'], {
      cwd: root,
      env: buildEnv([]),
      stdio: 'inherit',
    })
    if (build.status !== 0 || !existsSync(builtMain)) {
      console.log('\n构建失败，无法继续。\n')
      process.exit(1)
    }
  }

  const cached = forceRecheck ? null : readCache()

  if (cached !== null && cached.mode === 'web' && allowWebFallback) {
    if (checkOnly) {
      print('探测结果', '缓存：使用 Web 宿主')
      console.log('')
      process.exit(0)
    }
    console.log('上次探测结论：Electron 在本环境无法建窗，直接使用 Web 宿主。')
    console.log('（想重新探测 Electron：node scripts/launch.mjs --recheck）\n')
    runWebHost()
    return
  }

  let chosen = cached !== null && cached.mode === 'electron' ? cached.candidate : null

  if (chosen !== null) {
    print('使用缓存配置', chosen.label)
  } else {
    const pool = requireSandbox ? CANDIDATES.filter((item) => !item.flags.includes('--no-sandbox')) : CANDIDATES
    if (pool.length === 0) {
      console.log('\n✗ WB_REQUIRE_SANDBOX=1，但没有可用的沙箱组合。\n')
      process.exit(3)
    }

    console.log('\n正在探测可用的启动参数（首次启动约需十几秒，之后会缓存）…')
    for (const candidate of pool) {
      const result = probe(candidate)
      if (result.ok) {
        chosen = candidate
        console.log(`  ✓ ${candidate.label}`)
        break
      }
      console.log(`  ✗ ${candidate.label} —— ${result.reason}`)
    }
  }

  if (chosen === null) {
    if (checkOnly) {
      print('探测结果', '全部组合失败')
      console.log('')
      process.exit(2)
    }
    if (!allowWebFallback) {
      console.log('\n✗ Electron 无法在当前环境创建窗口，且已禁止回退。\n')
      process.exit(2)
    }

    console.log('\n✗ Electron 无法在当前终端创建窗口（已尝试全部启动组合）。')
    console.log('  这通常是终端自身的沙箱限制，不是应用的问题：')
    console.log('  · 桌面版请直接双击「学习工作台」快捷方式（桌面或 app 目录里都有）')
    console.log('  · 只想看网页版：npm run web')
    console.log('  · 想在这里重试探测：node scripts/launch.mjs --recheck\n')
    if (!allowWebFallback) process.exit(2)
    writeCache({ mode: 'web' })
    runWebHost()
    return
  }

  writeCache({ mode: 'electron', flags: chosen.flags, label: chosen.label })

  if (checkOnly) {
    print('选用配置', chosen.label)
    print('参数', chosen.flags.length === 0 ? '(无)' : chosen.flags.join(' '))
    console.log('')
    process.exit(0)
  }

  if (chosen.flags.includes('--no-sandbox')) {
    console.log('\n⚠ 当前配置关闭了 Chromium 渲染进程沙箱（本机默认启动路径不可用）。')
    console.log('  这只影响 Chromium 的进程隔离，不影响本应用的数据与文件边界；')
    console.log('  但它确实降低了渲染进程被攻破时的隔离强度。')
    console.log('  环境修复后可执行 node scripts/launch.mjs --recheck 重新探测。')
  }

  console.log('')

  const viteArgs = ['dev']
  if (chosen.flags.length > 0) viteArgs.push('--', ...chosen.flags)
  runChild([electronViteBin, ...viteArgs], chosen.flags)
}

main()
