import type { IconName } from '../shell/Icon'

/**
 * 阶段 2 的示例数据。
 *
 * 阶段 3 起会由模块运行时提供真实数据；这里集中定义，
 * 页面组件只依赖类型，替换数据源时不必改页面结构。
 */

export interface SampleModule {
  readonly id: string
  readonly name: string
  readonly version: string
  readonly description: string
  readonly icon: IconName
  readonly status: 'ok' | 'error'
  readonly error?: string | undefined
}

export interface SampleNote {
  readonly id: string
  readonly title: string
  readonly tags: readonly string[]
  readonly time: string
  readonly body: string
}

export interface SampleLink {
  readonly id: string
  readonly title: string
  readonly domain: string
  readonly tags: readonly string[]
  readonly time: string
}

export interface SampleAttachment {
  readonly id: string
  readonly name: string
  readonly size: string
  readonly kind: string
  readonly time: string
}

export const SAMPLE_MODULES: readonly SampleModule[] = [
  {
    id: 'learning-cpp',
    name: '学习 C++',
    version: '0.1.0',
    description: '按章节组织 C++ 学习路径，练习与笔记归模块自己管理。',
    icon: 'book',
    status: 'ok',
  },
  {
    id: 'algo',
    name: '算法练习',
    version: '0.2.1',
    description: '题库式算法训练，按主题分组，记录留在模块内。',
    icon: 'grid',
    status: 'ok',
  },
  {
    id: 'notes-export',
    name: '笔记导出',
    version: '0.0.3',
    description: '把工作台笔记导出为一个 Markdown 文件。',
    icon: 'down',
    status: 'ok',
  },
  {
    id: 'broken-lab',
    name: '实验模块',
    version: '0.0.1',
    description: '用于验证异常隔离的示例模块。',
    icon: 'lab',
    status: 'error',
    error: '清单缺少 entry 字段，已跳过加载',
  },
]

export const SAMPLE_NOTES: readonly SampleNote[] = [
  {
    id: 'n1',
    title: 'C++ 指针小结',
    tags: ['C++'],
    time: '今天 09:14',
    body: '指针本身是一个变量，里面存的是地址。\n\n取地址用 &，解引用用 *。\n\n空指针统一用 nullptr，不要用 NULL 或 0。\n\n指针与引用最大的区别：引用必须绑定，且不能改绑。\n\n写链表时先画图再写代码，比直接敲快很多。',
  },
  {
    id: 'n2',
    title: '二分查找的边界处理',
    tags: ['算法'],
    time: '昨天 21:03',
    body: '循环不变量决定边界怎么写。\n\n统一使用左闭右开区间，mid = left + ((right - left) >> 1) 避免溢出。\n\nlower_bound 与 upper_bound 的差别只在判断条件是否取等。',
  },
  {
    id: 'n3',
    title: '读《代码大全》第 7 章',
    tags: ['读书'],
    time: '12 月 8 日',
    body: '高质量的子程序有几条硬指标：名字描述清楚做了什么、参数不超过七个、避免把输出参数和输入参数混在一起。\n\n本章最有用的一句：如果一段注释用来解释子程序名，那应该改名字而不是加注释。',
  },
  {
    id: 'n4',
    title: 'Windows 下配置 MinGW 的坑',
    tags: ['环境'],
    time: '12 月 5 日',
    body: 'PATH 里不要同时放多个编译器的 bin 目录，否则 gcc 版本对不上，链接阶段会报奇怪的符号错误。\n\n排查顺序：gcc -v 看版本 → where gcc 看命中顺序 → 清理重复项。',
  },
]

export const SAMPLE_LINKS: readonly SampleLink[] = [
  { id: 'l1', title: 'cppreference 中文', domain: 'zh.cppreference.com', tags: ['工具'], time: '12 月 7 日' },
  { id: 'l2', title: 'CS 61A 课程主页', domain: 'cs61a.org', tags: ['课程'], time: '12 月 4 日' },
  { id: 'l3', title: 'VisuAlgo 算法可视化', domain: 'visualgo.net', tags: ['算法'], time: '12 月 2 日' },
]

export const SAMPLE_ATTACHMENTS: readonly SampleAttachment[] = [
  { id: 'a1', name: 'C++ Primer 第 5 版.pdf', size: '12.4 MB', kind: 'PDF', time: '12 月 3 日' },
  { id: 'a2', name: '指针示意图.png', size: '184 KB', kind: '图片', time: '12 月 6 日' },
  { id: 'a3', name: '第 3 章练习.cpp', size: '3.1 KB', kind: '代码', time: '12 月 7 日' },
]

/** 概览页「继续上次」条目。 */
export interface ResumeEntry {
  readonly id: string
  readonly title: string
  readonly detail: string
  readonly time: string
  readonly icon: IconName
  readonly route: string
}

export const SAMPLE_RESUME: readonly ResumeEntry[] = [
  { id: 'r1', title: '学习 C++', detail: '第 3 章 · 运算符与表达式', time: '今天 09:14', icon: 'book', route: 'module:learning-cpp' },
  { id: 'r2', title: '笔记：C++ 指针小结', detail: '资料 · 笔记', time: '今天 09:14', icon: 'note', route: 'library' },
  { id: 'r3', title: '算法练习', detail: '二分查找 · 上次停在第 4 题', time: '昨天 21:03', icon: 'grid', route: 'module:algo' },
]
