// WAPI v1 模块入口（原生 ESM，没有构建步骤）。
//
// 三条硬规则：
// 1. 不能 import react，界面统一用 wapi.react；
// 2. 不支持 JSX，用 wapi.react.createElement（下面简写为 h）；
// 3. 页面 id 必须与 manifest.json 的 pages 声明一致，否则侧栏不显示。

export function activate(wapi) {
  const h = wapi.react.createElement
  const { useEffect, useState } = wapi.react

  function Page() {
    const [count, setCount] = useState(0)
    const [ready, setReady] = useState(false)

    useEffect(() => {
      let alive = true
      wapi.storage
        .get('count')
        .then((value) => {
          if (!alive) return
          if (typeof value === 'number') setCount(value)
          setReady(true)
        })
        .catch((error) => {
          wapi.log.warn(`读取计数失败：${error.message}`)
          if (alive) setReady(true)
        })
      return () => {
        alive = false
      }
    }, [])

    const bump = () => {
      const next = count + 1
      setCount(next)
      void wapi.storage.set('count', next).catch((error) => {
        wapi.workbench.toast(`保存失败：${error.message}`)
      })
      wapi.workbench.toast(`计数：${next}`)
    }

    return h(
      'div',
      { className: 'card' },
      h('div', { className: 'card-title' }, '你好，模块'),
      h(
        'p',
        { className: 'muted' },
        ready ? `这是模块自己的页面，计数 ${count}。` : '正在读取模块数据…',
      ),
      h(
        'div',
        { className: 'card-foot' },
        h('button', { className: 'btn primary', onClick: bump }, '点我 +1'),
        h('button', { className: 'btn ghost', onClick: () => wapi.workbench.navigate('library') }, '去资料页'),
      ),
      h('p', { className: 'my-module-tip' }, '这段文字用了模块自己的样式（style.css）。'),
    )
  }

  function Card() {
    const [count, setCount] = useState(0)
    useEffect(() => {
      void wapi.storage
        .get('count')
        .then((value) => {
          if (typeof value === 'number') setCount(value)
        })
        .catch(() => undefined)
    }, [])
    return h('div', { className: 'card-sub' }, `模块计数：${count}`)
  }

  function Settings() {
    const [count, setCount] = useState(0)
    useEffect(() => {
      void wapi.storage
        .get('count')
        .then((value) => {
          if (typeof value === 'number') setCount(value)
        })
        .catch(() => undefined)
    }, [])

    const reset = () => {
      setCount(0)
      void wapi.storage.set('count', 0).catch((error) => {
        wapi.workbench.toast(`清零失败：${error.message}`)
      })
    }

    return h(
      'div',
      { className: 'my-module-settings' },
      h('span', null, `当前计数：${count}`),
      h('button', { className: 'btn', onClick: reset }, '清零'),
    )
  }

  // 注册页面 / 概览卡片 / 设置页里的模块设置节。
  // 这些调用返回取消函数，工作台卸载模块时会自动执行，不需要手动保存。
  wapi.ui.registerPage({ id: 'home', title: '我的模块', icon: 'lab', order: 500, component: Page })
  wapi.ui.registerOverviewCard({ id: 'count', title: '我的模块', component: Card })
  wapi.ui.registerSettingsSection({ id: 'settings', title: '我的模块', component: Settings })

  // 自定义样式：相对 URL 由宿主按模块目录解析
  //（Electron 是 wbmod://，Web 宿主是 /modules/，两种情况都能取到 style.css）。
  const styleUrl = new URL('./style.css', import.meta.url).href
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = `${styleUrl}?v=${Date.now()}`
  document.head.appendChild(link)

  wapi.log.info('my-module 已激活（模板）')

  // activate 可以返回一个注销函数：清理模块自己加的全局资源。
  // 注册项与 events.on 由工作台自动注销，这里只需要管我们手动 add 的东西。
  return () => {
    link.remove()
    wapi.log.info('my-module 已卸载（模板）')
  }
}
