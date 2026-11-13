# 更新日志

格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [SemVer](https://semver.org/lang/zh-CN/)。
本分叉从 2.0.0 起步；第 0 节（项目基础建设）全部完成后发 `2.0.0-alpha.1`，第一阶段完成后发 `2.0.0`。

## [Unreleased] - 2.0.0-dev

### 新增
- 品牌信息集中到 `electron/brand.json`（新名字待定，暂用原名占位）；关于页增加「致谢与许可」。
- 数据目录可以用环境变量 `APP_DATA_DIR` 指定，方便开发和测试。
- 应用内确认弹窗 `ConfirmDialog`，替代原生 `window.confirm()`。
- 打包资源脚本：`npm run prepare:bin`（ffmpeg / yt-dlp，带 SHA256 校验）、`npm run prepare:models`（可选内置 Whisper 模型）、
  `npm run check:res`（打包前检查）；新增 `npm run pack:dir` / `pack:zip`。
- `package.json` 的 `allowScripts`：npm 11 下安装依赖不再需要手动审批安装脚本。
- ESLint 9 + Prettier 3 + `.editorconfig`；`npm run lint`、`npm run format:check`。
- 27 条单元测试（导入、导出、生词本、删除清理），`npm test` 同时跑冒烟测试和单元测试。
- `electron/ipc/` 按模块注册 IPC 的结构（先迁出 `window:*`）。
- `THIRD_PARTY_NOTICES.md`、`CONTRIBUTING.md`、`.gitignore`、`.gitattributes`、`.npmrc`、`scripts/env.ps1`。

### 修复
- 删除素材后，粘贴文本 / 导入短暂锁死（原生 confirm 关闭后输入框拿不到焦点）。
- 删除素材时只删记录、不删文件：现在会同时清理 `media/<id>`、`recordings/<id>` 和没有被共用的配音缓存。
- 设置页有一个 `useEffect` 写在提前 `return` 之后，违反 React Hook 规则。
- 生词本页有 4 个函数被重复定义。
- 查词结果里 `pos`（词性）被后面重复的空字符串覆盖。
- 生词本 `vocab.json` 和词典缓存改为原子写，避免写到一半崩溃导致文件损坏。

### 变更
- 版本号统一为 `2.0.0-dev`，只在 `package.json` 维护；关于页从 `app.getVersion()` 读取。
- `3-打包exe.bat` 打包前自动检查 / 准备 `resources/bin`，并使用 electron-builder 二进制镜像。

## [1.2.0] - 2026-11-10（上游）

上游 01revolution/M-shadow_studio 的最后一个公开源码版本（commit 748650d），本分叉的起点。
