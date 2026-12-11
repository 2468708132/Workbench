学习工作台
==========

启动方式
--------
- 本机（受限环境）：双击「启动学习工作台.cmd」。
  它会带 --no-sandbox 启动（未签名 Electron 在本机的沙箱限制，见 docs/打包与发布.md）。
- 如果桌面快捷方式已指向本目录，直接双击「学习工作台」快捷方式即可。

这个目录分四块，找文件时按分区看：

1. 程序文件
   StudyWorkbench.exe、resources/、*.dll、locales/、*.pak 等。
   这是 Electron 运行时与应用代码，不要手动修改或删除。

2. 启动学习工作台.cmd
   本机专用启动器，只做一件事：带 --no-sandbox 调起 StudyWorkbench.exe。

3. data/（首次启动自动创建）
   你的数据全在这里：
     settings.json     界面设置
     library/          笔记、链接、附件（library.json + attachments/）
     modules/          WAPI 模块目录（把自己写的模块文件夹放进来）
     storage/          模块的命名空间存储
     logs/             运行日志
     runtime/          Chromium 缓存、浏览器登录态、localStorage（不要手动改）
   默认就在程序旁边；也可以进 设置 → 数据 → 更改… 把数据目录指到别的盘。
   备份：关闭程序后把整个 data/ 目录复制走即可。

4. docs/
   模块开发指南、数据目录、打包发布、目录结构说明文档。
   写模块：先看 docs/模块开发指南.md，模板在 docs/模块模板/my-module/。
