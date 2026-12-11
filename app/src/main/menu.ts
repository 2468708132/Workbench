import { app, dialog, Menu, shell, type MenuItemConstructorOptions } from 'electron'
import { APP_DISPLAY_NAME } from '@shared/constants'
import type { AppPaths } from '@core/services/paths'

/**
 * 应用菜单。
 *
 * 首版保持克制：只保留通用编辑能力、视图能力和「打开数据目录 / 日志」，
 * 业务入口全部放在应用内界面。
 */
export function installApplicationMenu(paths: AppPaths): void {
  const openPath = (target: string): void => {
    void shell.openPath(target)
  }

  const template: MenuItemConstructorOptions[] = [
    {
      label: '文件',
      submenu: [{ role: 'reload', label: '重新加载' }, { type: 'separator' }, { role: 'quit', label: '退出' }],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload', label: '重新加载' },
        { role: 'forceReload', label: '强制重新加载' },
        { role: 'toggleDevTools', label: '开发者工具' },
        { type: 'separator' },
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全屏' },
      ],
    },
    {
      label: '帮助',
      submenu: [
        { label: '打开数据目录', click: () => openPath(paths.base) },
        { label: '打开日志文件', click: () => openPath(paths.logFile) },
        { type: 'separator' },
        {
          label: `关于${APP_DISPLAY_NAME}`,
          click: () => {
            void dialog.showMessageBox({
              type: 'info',
              title: `关于${APP_DISPLAY_NAME}`,
              message: APP_DISPLAY_NAME,
              detail: `版本 ${app.getVersion()}\n桌面运行时 Electron ${process.versions.electron ?? ''}\nNode ${process.versions.node}`,
              buttons: ['好'],
            })
          },
        },
      ],
    },
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
