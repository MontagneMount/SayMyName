# 更新日志

格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [SemVer](https://semver.org/lang/zh-CN/)。
本分叉从 2.0.0 起步；第 0 节（项目基础建设）全部完成后发 `2.0.0-alpha.1`，第一阶段完成后发 `2.0.0`。

## [Unreleased] - 2.0.0-dev

### 第二阶段（2026-11-14 起）
#### 新增
- **大模型接入层（2.2.5）**：新 `electron/lib/llm.js`，统一走 OpenAI 兼容 `/chat/completions`；预设 DeepSeek / 通义千问 / 豆包 / Kimi / 智谱 / OpenAI / Ollama（本机免费）和自定义接口。
  支持流式输出（SSE）、超时、取消、429 / 5xx / 断网自动重试（指数退避）、JSON 模式（服务不支持时自动回退并从回复里抽 JSON）、按天记录请求数和 token 用量（保留 120 天）。
- **设置页「AI 模型」卡片**：添加 / 编辑 / 删除服务、测试连通、按用途（翻译 / 讲解和纠错 / 对话陪练 / 生成素材）指定服务或关闭，显示今日和近 30 天用量。
- **AI 讲解（2.2.4）**：学习页句子菜单（⋯）新增「AI 讲解」，右侧抽屉流式显示句子结构、重点词汇和短语、语法点、文化背景（有才写）、两个仿写例句；提示词带上前后各一句和素材标题。
  同一句第二次打开读缓存（`userdata/ai-cache/<hash>.json`，hash 由服务+模型、提示词版本、句子算出）；可以停止、复制、重新生成；没配模型时引导去设置。
  Markdown 用自带的极简解析器渲染成 React 元素，不渲染 HTML（模型输出里的标签只显示成文字），没有新增依赖。
#### 安全
- API Key 用系统加密（Electron safeStorage，Windows 下是 DPAPI）存到 `userdata/secrets.json`，不写 store.json，也不会回传给界面；系统加密不可用时退回 base64 并在界面提示。
- 启动时把旧版 `settings.llm` 里的明文 Key 迁进 secrets.json，并从 store.json 删掉。
#### 变更
- 「大模型翻译」改走 llm.js（用「翻译」用途的服务）；没配服务时自动用 MyMemory。翻译卡片里原来的 Key / 地址 / 模型输入框移到「AI 模型」卡片。

### 素材库扩充（2026-11-14）
#### 新增
- **分级素材库扩到 150 篇（1.1.1）**：A2 / B1 / B2 各 50 篇原创短文（CC0，逐句中文译文），拆成三个包 `cefr-a2` / `cefr-b1` / `cefr-b2`，素材库页可按等级筛选。
  话题和课文结构参考新概念英语等主流教材的难度梯度（A2 一般现在时 / 过去时 / be going to；B1 现在完成时、过去进行时、条件句、被动语态；B2 议论、报道、职场谈判等），体裁覆盖日常、小故事、对话、科普、文化、职场、旅行七类。
  篇幅：A2 82–121 词，B1 141–176 词，B2 152–197 词。每篇都标了 `genre`，`check:packs --strict` 要求自动定级和标注一致。
#### 修复
- 自动定级：缩写（don't / can't / o'clock）、所有格、英式拼写（colourful / centre）、带重音的词（café）、数字后缀（1990s）、词元误判（number → numb）不再被算成难词；同一个词的不同变形合并计数。
#### 变更
- 定级阈值重新标定（A1/A2 1.1，A2/B1 3.0，B1/B2 4.4，B2/C1 6.2），150 篇全部落在标注等级。
- 原 `cefr-demo` 示范包拆进三个分级包（9 篇原样保留，b1-003 / b2-002 稍作扩写）。

### 第一阶段（2026-11-13 ～ 11-14）
#### 新增
- **离线词典与考试词表（1.2.1）**：内置 ECDICT 精简版（5.9 万词条，2.5 MB），查词先查本地；背单词可以选中考 / 高考 / 四六级 / 考研 / 雅思 / 托福 / GRE 词表并显示进度。
- **间隔重复 FSRS（2.3.1）**：背单词默认按「今日到期 + 新词」出题（ts-fsrs 5.x），可设每天新词上限和目标记忆保持率；拼对后可改判「太简单」，能把词移出生词本。
- **背词题型（2.3.2）**：英选中、中选英、听音选词、例句填空，以及原来的拼写和混合模式；干扰项按同词性、同词表、相近词频从本地词典里挑，不需要联网。
- **跟读历史（2.1.5）**：每句保留最近 N 次录音（默认 10，可设置），能回放、看分数曲线；播放器面板显示整篇的进步曲线。老数据自动迁移（迁移前备份 `store.json.bak-<版本>`）。
- **学习统计（2.4.1 / F2）**：新「学习统计」页：今天的学习时长、跟读、复习、听写；近 7 / 30 / 90 天的时长柱状图、跟读平均分、复习量；生词本记忆状态分布。
  活动日志写在 `userdata\activity\YYYY-MM.jsonl` + 按天汇总 `daily.json`，按本地日期分天；学习时长靠心跳计时（离开超过 2 分钟不算）；第一次启动把已有跟读历史回填进来。
- **打卡热力图（2.4.2）**：近一年日历热力图、当前 / 最长 / 累计打卡天数、「今天还差多少」；打卡标准（学习分钟 / 跟读句数 / 复习单词数，任一达标）和每月补签卡数量可以在设置里改。
- **素材包 `.mspack`（1.1.6）**：素材右键「导出为素材包」（可带原声），文件选择、拖进窗口、双击 `.mspack` 都能导入；格式规范见 `docs/mspack-spec.md`。导入时校验版本、大小和路径（防 zip slip）。
- **素材库（1.1.1 示范包）**：新「素材库」页，按 CEFR 等级浏览内置素材，按篇或整级导入。第一批 9 篇原创短文（A2 / B1 / B2 各 3 篇，CC0，带逐句译文，配音导入后自动生成）。
  自动定级 `electron/lib/leveler.js`（词汇难度 + 句长，只做参考）；`npm run build:packs` / `check:packs` 编译和检查素材源文件。
- 明暗主题界面自检：`npm run test:ui:theme`（或 `test:ui:theme:dev` 不打包直接跑），两种主题各截一遍图并计算文字对比度（WCAG AA ≥ 4.5:1），截图在 `test\ui\screenshots\`（不进仓库）。

#### 修复
- 明暗主题对比度：浅色的次要文字（素材列表的句数 / 时长、弹窗提示）只有 2.6～3.0:1；深色的主按钮（白字配亮青色）只有 1.9:1，删除菜单项 3.3:1，列表次要文字 3.7:1。全部调到 ≥ 4.5:1。
- 深色主题下句子显示模式切换和素材图标还是白底；`--brand`、`--ink-1` 两个变量没定义导致拆分标签文字看不见；补了键盘焦点框。
- 背词选择题一直停在「出题中…」（等例句接口最长 12 秒）：题目只用本地数据，例句接口限时 3 秒。
- 英选中的选项里带词性前缀，等于泄露了答案。
- SVG 图表按容器实际宽度绘制，不再因为等比放大把字拉变形。
- 打包前资源检查把十几 KB 的示范包当成「缺失」。

#### 变更
- 新依赖：`ts-fsrs`（MIT）、`fflate`（MIT）。
- 新设置项：`dictLocalFirst`、`srsNewPerDay`、`srsRetention`、`quizType`、`historyKeep`、`checkinMinutes`、`checkinAttempts`、`checkinReviews`、`streakFreezePerMonth`。
- 顶部多了「学习统计」「素材库」两个标签页；这两页和设置页一样不显示左侧素材栏。
- `electron/brand.json` 增加 `packExt`（素材包扩展名，跟着新名字走）。
- 测试：冒烟 23 条、单元 77 条；界面自检 32 张截图（明暗各 16 个界面）。

### 第 0 节（项目基础建设）
#### 新增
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

#### 修复
- 删除素材后，粘贴文本 / 导入短暂锁死（原生 confirm 关闭后输入框拿不到焦点）。
- 删除素材时只删记录、不删文件：现在会同时清理 `media/<id>`、`recordings/<id>` 和没有被共用的配音缓存。
- 设置页有一个 `useEffect` 写在提前 `return` 之后，违反 React Hook 规则。
- 生词本页有 4 个函数被重复定义。
- 查词结果里 `pos`（词性）被后面重复的空字符串覆盖。
- 生词本 `vocab.json` 和词典缓存改为原子写，避免写到一半崩溃导致文件损坏。

#### 变更
- 版本号统一为 `2.0.0-dev`，只在 `package.json` 维护；关于页从 `app.getVersion()` 读取。
- `3-打包exe.bat` 打包前自动检查 / 准备 `resources/bin`，并使用 electron-builder 二进制镜像。

## [1.2.0] - 2026-11-10（上游）

上游 01revolution/M-shadow_studio 的最后一个公开源码版本（commit 748650d），本分叉的起点。
