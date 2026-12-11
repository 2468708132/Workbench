import type { WorkbenchApi } from '@shared/api'

declare global {
  interface Window {
    /** Electron 宿主由预加载脚本注入；Web 宿主下为空，改用 HTTP 桥接。 */
    workbench?: WorkbenchApi
    /** Web 宿主下由服务端注入的本次运行令牌。 */
    __WB_TOKEN__?: string
  }
}

export {}
