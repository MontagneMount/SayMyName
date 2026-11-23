# 开发说明

## 环境

- Windows 10/11，Node.js 20 或更高（Electron 33 内置 Node 20），npm 11，git。
- 国内网络：项目根目录的 `.npmrc` 已经把 registry 指到 npmmirror；PowerShell 里先运行 `. .\scripts\env.ps1`
  设置 Electron / electron-builder / ffmpeg-static 的镜像。

## 第一次运行

```powershell
. .\scripts\env.ps1
npm install            # allowScripts 里已批准需要的安装脚本
npm run prepare:bin    # ffmpeg.exe / yt-dlp.exe → resources\bin（已存在会跳过）
npm run dev            # 热更新开发；或 npm start（先构建再启动）
```

开发模式下数据默认写在仓库根目录的 `userdata\`（已被 git 忽略）。想放到别处：`$env:APP_DATA_DIR = 'D:\tmp\ms-data'`。

## 常用命令

| 命令 | 作用 |
| --- | --- |
| `npm test` | 冒烟测试（`test/smoke.mjs`）+ 单元测试（`test/unit/*.test.mjs`，`node --test`） |
| `npm run test:ui` | 界面自检（Windows）：先 `npm run pack:dir`，自动删除一篇素材后立刻粘贴导入，确认不锁死、文件已清理 |
| `npm run lint` | ESLint，提交前保证 0 error |
| `npm run format:check` | Prettier 检查（目前只覆盖新增文件，见下文） |
| `npm run pack:dir` | 构建并打出免安装目录 `release\win-unpacked` |
| `npm run pack:zip` / `npm run dist:win` | 绿色版 zip / NSIS 安装包 |
| `npm run check:res` | 检查打包资源是否齐全（打包命令会自动先跑） |
| `npm run prepare:models` | 可选：把 Whisper 模型内置到 `resources\models` |

## Git 工作流

- `upstream` = <https://github.com/01revolution/M-shadow_studio>，**只拉取、不推送**（push 地址已设为 `DISABLED`）。
- `origin` = 我们自己的仓库，**托管方式待定**，定下来之前只在本地。
- 分支：`main` 只放可发布版本；`dev` 是日常集成分支；功能分支从 `dev` 拉：
  `feat/<编号>-<短名>`、`fix/<短名>`、`chore/<短名>`、`docs/<短名>`、`content/<短名>`。
- 同步上游：在 `sync/upstream-YYYYMMDD` 分支上 `git fetch upstream` + `git merge upstream/main`，跑完测试再合进 `dev`。
- 提交信息用 Conventional Commits（`feat(vocab): …`、`fix(sidebar): …`），正文用中文，写上对应的规划编号。

## 版本号

- SemVer，只在 `package.json` 里改；界面通过 `window.api.info().version` 读取。
- 打 tag 用 `vX.Y.Z`，每次发布前更新 `CHANGELOG.md`。

## 代码约定

- 主进程能力放 `electron/lib/<模块>.js`（CommonJS）；新 IPC 放 `electron/ipc/<模块>.js`，导出 `register(ipcMain, ctx)`，
  在 `electron/ipc/index.js` 里登记，命名 `模块:动作`。
- 新页面放 `src/components/<Name>View.jsx`，全局状态在 `src/store.js`（zustand）。
- 样式沿用 `src/styles.css` 的 CSS 变量，不引入 UI 框架。
- 新的持久化文件统一用 `electron/lib/jsonfile.js` 的 `writeJsonAtomic`，带 `schemaVersion`。
- 不要用 `window.confirm()` / `alert()`（在 Electron/Windows 上会导致输入框失焦），用 `ConfirmDialog`。
- 品牌相关的字符串只从 `electron/brand.json` 读取（`src/brand.js` / `electron/brand.js`）。
- 新依赖先确认许可证（MIT / BSD / Apache-2.0 优先，GPL 类单独评估），会运行安装脚本的依赖要
  `npm approve-scripts <包名>` 后把 `package.json` 一起提交。

## 关于格式化

现有的上游代码还没有整体跑过 Prettier：全量格式化会让以后合并上游（比如 1.3.0 放出源码时）冲突变多。
计划在合并完上游 1.3.0 之后，单独做一次 `style: 全量格式化` 提交，并把它登记到 `.git-blame-ignore-revs`。
在那之前，`format` / `format:check` 只覆盖我们新增的文件。

## 联系维护者

问题反馈、建议和安全问题请发邮件到 **wang19903387297@gmail.com**（附上截图和版本号更容易定位）。安全问题见 [SECURITY.md](SECURITY.md)。
