# 学习工作台（桌面应用）

面向个人使用、以内部扩展为核心的桌面学习工作台。阶段 1–5 已完成（工程骨架、界面外壳、
WAPI 模块协议、资料与笔记、打包发布）。

## 运行

### 桌面版（推荐）

**双击「学习工作台」快捷方式**（桌面和 app 目录各有一个）。

快捷方式等价于：

```
node_modules\electron\dist\electron.exe --no-sandbox "D:\work_dir\study_workbench\app" --user-data-dir="D:\work_dir\study_workbench\.data"
```

> 本机对未签名的 `electron.exe` 有写入限制：用默认数据目录 `%APPDATA%\StudyWorkbench` 时，
> Chromium 单实例锁与设置写入都会被拒绝（`0x5`），进程秒退、窗口不出现。
> 因此快捷方式把数据目录指到工作区内的 `.data\`；换到不受限的机器上可以去掉这个参数。

改完代码后需要重新构建一次：`npm run build`，再双击快捷方式即可看到新界面。

### 命令行

```bash
npm install       # 首次安装（Electron 运行时走镜像下载）
npm run dev       # 探测可用的 Electron 参数后启动开发模式
npm run web       # 网页版（本地服务 + 浏览器），仅在需要时使用
npm run build     # 产出 out/（main / preload / renderer）
npm run typecheck # 三份 tsconfig：主进程 / 渲染进程 / 测试
npm test          # Vitest
npm run verify    # 类型检查 + 测试 + 构建，一条命令跑完
```

### 两种宿主

渲染层与核心服务是宿主无关的，同一个界面可以由两种方式承载：

| 宿主 | 承载方式 | 适用场景 |
|---|---|---|
| Electron | 原生窗口，经预加载桥调用 IPC | 本机可正常创建 GUI 进程时（首选） |
| Web | 本地 HTTP 服务 + 浏览器（127.0.0.1） | Electron 无法建窗时（IDE 终端、远程会话、受限环境） |

`npm run dev` 会按顺序探测 6 组 Electron 启动参数，每组都**真实创建一次窗口**来判定；
全失败则自动切到 Web 宿主，并把结论缓存到 `.cache/launch-profile.json`，后续启动不再重复探测。
想重新探测 Electron：`node scripts/launch.mjs --recheck`。

没有 npm 时也可以直接调用本地二进制：`node_modules\.bin\electron-vite.cmd dev`。

最省事的方式是**从资源管理器双击 `start-app.cmd`**：它会先检查 Electron 运行时，再启动开发模式，
并且在失败时给出可读原因（见下节「运行时检查」）。

### 安装注意

- `pnpm-workspace.yaml` 里固定了 `nodeLinker: hoisted`（Electron 场景下更稳）与
  `onlyBuiltDependencies: [electron]`（pnpm 10 起默认拦截依赖安装脚本，需显式放行）。
- 若 Electron 二进制未下载，可手动执行：
  `set ELECTRON_MIRROR=https://registry.npmmirror.com/-/binary/electron/ && node node_modules/electron/install.js`
- **Electron 版本固定在 44.7.0**：本机（Windows 11 build 26300）上 Electron 45.7.0 的
  `electron.exe` 启动即崩溃（`0x80000003`），连 `--version` 都失败；44.7.0 与
  DSH Desktop 自身所用版本一致，运行正常。升级主版本前务必先跑 `node scripts/diagnose.mjs`。

## 目录结构

```
app/
├─ src/
│  ├─ shared/            两端共用：IPC 契约、设置模型、常量
│  ├─ core/              宿主无关的核心
│  │  ├─ context.ts      服务装配（设置、存储、日志）
│  │  ├─ smoke.ts        冒烟测试
│  │  ├─ ipc/            分发器、处理器、错误翻译
│  │  └─ services/       日志、原子文件、路径、设置、存储、窗口状态
│  ├─ main/              Electron 宿主：生命周期、窗口、菜单、IPC 绑定
│  ├─ web/               Web 宿主：本地 HTTP 服务（静态资源 + /api/invoke）
│  ├─ preload/           contextBridge 暴露 window.workbench
│  └─ renderer/          React 界面（通过 lib/bridge.ts 适配两种宿主）
├─ test/                 单元测试与 IPC 端到端测试
└─ out/                  构建产物（不提交）
```

> `core/` 不 import `electron`，因此 Electron 与 Web 两个宿主复用的是同一套业务代码；
> 渲染层也不感知宿主，只依赖 `WorkbenchApi`（预加载桥或 HTTP 桥）。

## 架构约定

1. **契约只有一处来源**：`src/shared/ipc.ts` 定义通道名、入参 schema、出参 schema。
   新增一个通道 = 改这一个文件 + 加一个处理器实现，主进程与渲染进程不会各写一套。
2. **服务不依赖 Electron**：`services/` 只接收路径与 logger，不 import `electron`，
   因此可以在纯 Node 下单测。Electron 相关的东西只出现在 `index.ts` / `window.ts` / `menu.ts`。
3. **IPC 先校验后执行，错误以数据返回**：分发器（`ipc/dispatch.ts`）做
   入参校验 → 处理器 → 出参校验 → `{ ok, value }` 或 `{ ok, error }`，
   不让异常跨进程边界，也不用堆栈污染渲染进程。
4. **写盘一律原子**：`atomic-file.ts` 采用「临时文件 + rename」，断电不会留下半个 JSON。
5. **坏文件不阻塞启动**：设置与存储文件损坏时留档为 `*.invalid-*` / `*.corrupt-*` 后重建默认值。

## 数据目录

打包版默认是程序目录的 `data/`，开发版默认是仓库根目录的 `.data/`；都可用环境变量
`STUDY_WORKBENCH_HOME` 覆盖（详见 [docs/数据目录.md](../docs/数据目录.md)）。

```
settings.json        用户设置
window-state.json    窗口位置与尺寸
modules\             工作台模块（阶段 3 起）
modules-state.json   模块启停状态
storage\<ns>.json    模块命名空间存储
library\library.json 资料索引（笔记摘要 / 链接 / 附件，不含正文）
library\notes\       每条笔记一个 .md（Markdown + JSON front matter）
library\attachments\ 附件本体（导入时复制进来）
logs\main.log        运行日志（超过 2 MiB 轮转）
```

## 当前阶段范围

已完成：
- 阶段 1：窗口/单实例/菜单/日志、设置服务（原子写+校验+损坏恢复）、命名空间存储、
  类型化 IPC（含错误翻译）、主窗口状态持久化。
- 阶段 2：应用外壳（顶栏、左侧栏、内容区、浏览器常驻层、提示、错误边界），
  概览 / 模块管理 / 资料 / 设置四个页面，亮暗令牌与响应式布局。
- 阶段 3：WAPI v1 模块协议与运行时（清单校验、wbmod 文件协议、动态加载与生命周期、
  权限收口、命名空间存储、错误边界、热重载），侧栏/概览/模块管理页接真实模块。
- 阶段 4：资料与笔记真实落盘（笔记增删改查、链接、附件导入/打开/删除、搜索与标签分类、
  单条笔记 Markdown 导出），重启后保留。
- 阶段 5：electron-builder 打包发布（只生成解包目录，不生成 zip），数据默认放程序目录
  `data/`（Chromium 数据在 `data/runtime/`），支持设置页自定义数据目录；
  `docs/` 与根目录说明、启动器随包分发。

未开始：（无）。
遗留：模块安装目录选择器、模块更多菜单（打开所在目录/移除）、命令面板、模块沙箱隔离。
打包、数据目录与产物结构的细节见仓库根目录的 [docs/](../docs/README.md)。

### 界面结构

```
顶栏 44px     品牌 · 主题 · 浏览器（Ctrl+Shift+A）· 设置
左侧栏        概览 / 资料 + 模块组（模块管理 + 已启用模块页面）+ 底部设置（宽度可拖拽）
内容区        单页滚动，最大宽度 1120
浏览器常驻层   停靠（宽度可拖拽）⇄ 独立弹窗（900×640，可移出主窗口）
```

关闭主窗口（点 X、Alt+F4、菜单退出）会先弹出「退出 / 取消」二次确认，默认按钮是取消；
取消后应用继续运行。界面全部使用中文（模块 id、网址、文件路径等技术标识保持原样），
项目没有做中英文切换。

阶段 3 起模块由真实运行时加载；阶段 4 起资料走真实存储。

## 模块开发（WAPI v1）

完整的模块开发指南（清单字段、全部 API、调试与热重载、常见错误、可复制模板）在
[docs/模块开发指南.md](../docs/模块开发指南.md)；下面是速览。

模块是放进数据目录 `modules/` 下的目录包，工作台启动时扫描、校验并加载；修改文件会触发热重载。

```
modules/<module-id>/
  manifest.json    清单（id、version、name、permissions、pages、commands…）
  client.js        入口（ESM），导出 activate(api)
  ...              模块自有资源（图标/样式/数据）
```

清单示例（完整字段与校验见 `src/shared/wapi.ts`）：

```json
{
  "id": "learning-cpp",
  "version": "1.0.0",
  "name": { "zh": "学习 C++", "en": "Learn C++" },
  "description": "按章节组织 C++ 学习路径。",
  "workbenchApiVersion": "1.0",
  "permissions": ["ui", "storage", "workbench", "log"],
  "icon": "book",
  "pages": [{ "id": "home", "title": "学习 C++", "order": 10 }]
}
```

入口模块：

```js
export function activate(wapi) {
  const h = wapi.react.createElement
  function Page() {
    return h('div', { className: 'card' }, '由模块渲染的页面')
  }
  wapi.ui.registerPage({ id: 'home', title: '学习 C++', component: Page })
}
```

### 权限（缺省即拒绝）

| 权限 | 允许的 API |
|---|---|
| `ui` | registerPage / registerOverviewCard / registerCommand / registerSettingsSection |
| `storage` | storage.get / set / list / delete（只能访问自己 id 的命名空间） |
| `events` | events.on / events.emit（进程内事件总线） |
| `workbench` | workbench.navigate / openAi / toast |
| `log` | log.info / warn / error（写入工作台日志，前缀 `module:<id>`） |

主进程在每次 IPC 调用时按「模块 id + 清单权限」二次校验，渲染层伪造请求会被拒绝。

### 生命周期与约束

- `activate` 超过 8 秒判失败；抛错进入错误态，页面显示原因与重试入口，其余模块不受影响；
- 停用/重载会调用 `activate` 返回的注销函数与注册函数返回的取消函数，模块数据保留；
- 清单 `workbenchApiVersion` 的主版本必须与工作台一致（当前 1.x），否则显示「协议不兼容」；
- 模块与工作台运行在同一渲染进程，**没有安全沙箱**：只加载自己写的模块，第三方模块先审阅代码。

示例模块在数据目录的 `modules/`（本机开发版：`D:\work_dir\study_workbench\.data\modules\`），
可复制的空白模板在 [`docs/模块模板/my-module/`](../docs/模块模板/my-module/)。

## 资料与笔记（阶段 4）

- 数据：`library/library.json` 只保存索引（笔记摘要 / 链接 / 附件）；
  每条笔记单独存为 `library/notes/<id>.md`（Markdown + JSON front matter），
  打开某条笔记时才读正文文件。旧版单文档会在启动时自动迁移，并留下
  `library.json.v1-backup.json`。索引上限 20 MiB，单条正文上限 200 万字符。
- 列表只读索引；搜索标题/标签在本地即时过滤，搜索正文时由服务读取笔记文件。
- 笔记：新建 / 删除；标签即分类，支持关键词搜索（标题、正文、标签）与标签筛选。
  阅读态正文放在固定高度的显示框里，超出部分用省略号截断。
  桌面版「编辑」打开独立模态编辑窗口（可拖出主窗口区域；保存后窗口保持打开并显示已保存时间），
  只有「取消 / 关闭」按钮能关窗；Web 宿主退化为页面内模态弹窗。
  「页内编辑」在详情卡片里写，正文框与阅读态同高、同样框内滚动。有未保存修改时二次确认。
- 链接：标题 + http(s) 地址 + 标签；支持编辑与复制链接地址。
- 附件：桌面版可导入（系统文件选择器，复制进数据目录）、用默认程序打开、删除；
  导入的是源文件副本，单个文件上限 50 MiB，文件名与源文件一致（重名自动加 ` (2)` 序号；
  旧版 uuid 命名的附件会在启动时自动改名）。Web 宿主没有原生文件选择，导入/打开入口会自动禁用。
- 导出：桌面版可在笔记详情里把**当前这一条笔记**导出为 Markdown（不包含链接与附件），
  路径由保存对话框选择。
- 隐私边界：资料只走 `library:*` 通道；模块 WAPI 与浏览器面板都拿不到这些数据。

## 浏览器

- 定位：内置网页浏览器，不绑定具体站点；地址直接在上方面板的地址栏输入，一个面板可以同时打开多个标签页。
- 标签页与当前地址存在 localStorage（`study-workbench.browser.v1`），停靠 ⇄ 独立窗口切换后保留。
- 桌面版用 `<webview>` 承载（独立 WebContents，可访问禁止 iframe 的站点）；Web 宿主退化为 iframe。
- 设置里只有「启用浏览器入口 / 默认显示形态 / 停靠宽度」，不再配置网页地址；
  「在浏览器打开」按钮已移除，直接用地址栏切换即可。

## 已知环境限制

- **本机必须带 `--no-sandbox` 启动**：下载的 electron.exe 未签名，而本机对未签名程序的
  沙箱子进程有限制，默认启动会以 `0x80000003` / `0xFFFF7003` 退出（连 `--version` 都失败）。
  同版本的 DSH Desktop 二进制有有效数字签名，因此不受影响。快捷方式已经固定带上该参数。
  关闭的是 Chromium 渲染进程沙箱，不影响本应用的数据与文件边界。
- **打包版同样要用启动器**：直接双击 `StudyWorkbench.exe` 会在 main 加载前崩溃；
  产物根目录的「启动学习工作台.cmd」会带 `--no-sandbox` 调起（桌面快捷方式也要加这个参数）。
  主进程里保留了 `app.isPackaged` 时追加 no-sandbox 的兜底。
- **数据默认在程序目录**：打包版数据目录 = exe 同级的 `data/`，Chromium 缓存与登录态在
  `data/runtime/`；设置页「数据 → 更改…」可指定其它目录（写程序目录的 `data-dir.json`，
  重启生效），程序目录不可写时回退 `%APPDATA%`。详见 [docs/数据目录.md](../docs/数据目录.md)。
- **浏览器面板在桌面版用 `<webview>`**：它是独立 WebContents，不受目标站点
  `X-Frame-Options` / CSP `frame-ancestors` 限制，所以通义千问这类明确禁止 iframe 的站点
  也能内嵌。网页版只能用 iframe，会被站点拒绝——这是选择桌面版的直接原因之一。
  注意 **`<webview>` 必须用 `display: flex`**：Electron 仅在 flex 容器形态下才会把 guest
  视口撑到元素高度，用 `block` 时内部视口会卡在默认 150px（表现为只显示顶部一条）。
- **浏览器弹窗是独立窗口（非模态）**：`aiForm === 'modal'` 时主进程会创建
  `BrowserWindow`（同一份渲染层，`?view=ai`），不受主窗口边界裁剪，主窗口最小化也不受影响；
  弹窗里的「停靠」会恢复并聚焦主窗口、切回停靠形态。停靠与弹窗共用 `persist:ai` 分区，
  登录状态一致。Web 宿主没有多窗口能力，退化为页面内浮层（无遮罩，可与主界面并行操作）。
- **笔记编辑窗口是独立模态子窗口**：主进程用 `note:editor:open` 创建
  `parent + modal` 的 `BrowserWindow`（`?view=note-editor&note=<id>`），编辑期间主窗口不可操作，
  但窗口本身可以拖到主窗口区域之外。保存后窗口保持打开并显示已保存时间，只有「取消 / 关闭」
  按钮能关窗；关闭后主窗口收到 `note:editor-event` 重新读取资料。
- **终端里的 `npm run dev` 可能起不了窗口**：受限终端（IDE 内置终端、沙箱化终端面板）会拦截
  GUI 子进程。这种情况直接用桌面快捷方式，不要用命令行。
- 排查启动问题：`node scripts/diagnose.mjs`（环境 + `electron --version` + 冒烟 + 引导日志），
  引导日志固定在 `%TEMP%\study-workbench-boot.log`。

## 打包与产物

```bat
cd app
npm run dist        :: 生成 dist/win-unpacked 打包目录
npm run dist:dir    :: 同上（保留的别名）
```

只生成打包目录，不生成 zip；需要压缩包分发时手动右键压缩 `dist/win-unpacked` 即可。

产物分区：程序文件（exe + resources）、`data/`（默认数据目录）、`docs/`（文档）、
`启动学习工作台.cmd`（本机启动器）、`README.txt`（分区说明）。审查时从根目录
`README.txt` 开始看；应用代码都在 `resources/app.asar` 一个文件里。

`app/dist/` 是构建输出，重新打包会清空；长期使用的副本放在仓库 `release/StudyWorkbench/`
（数据在它自己的 `data/` 下），桌面快捷方式指向它。打包细节（缓存目录、首次启动验证、
本机注意事项、发布目录约定）见 [docs/打包与发布.md](../docs/打包与发布.md)。
