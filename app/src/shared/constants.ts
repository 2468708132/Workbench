/**
 * 全局常量。主进程、预加载与渲染进程共用。
 */

/** 应用标识，用于 Windows 任务栏分组与通知归属。 */
export const APP_ID = 'com.studyworkbench.app'

/** 应用显示名。 */
export const APP_DISPLAY_NAME = '学习工作台'

/** 设置文件的结构版本，用于后续迁移。 */
export const SETTINGS_SCHEMA_VERSION = 1

/** 环境变量：覆盖数据目录（便于便携版与测试）。 */
export const DATA_DIR_ENV = 'STUDY_WORKBENCH_HOME'

/** 仓库内约定的名称，供日志与窗口标题使用。 */
export const APP_INTERNAL_NAME = 'StudyWorkbench'
