# M-shadow Studio

**把一段英语材料变成逐句精听、影子跟读打分、听写拼写、背单词的完整训练流程的 Windows 桌面软件。**

V2.0.0-alpha.4（二次开发版）· [下载安装包](https://github.com/MontagneMount/SayMyName/releases/tag/v2.0.0-alpha.4) · [在线试用网页版](https://montagnemount.github.io/SayMyName/) · 基于 [01revolution/M-shadow_studio](https://github.com/01revolution/M-shadow_studio)（MIT）· 维护者联系：wang19903387297@gmail.com

| 跟读评分（深色） | 最小对立词对（浅色） |
| --- | --- |
| ![逐句跟读：准确度 / 流利度 / 音量评分、读错的词、语速停顿和音高对比](docs/screenshots/study-score-dark.png) | ![发音练习：最小对立词对，听辨 think / sink](docs/screenshots/minimal-pairs-light.png) |
| **AI 对话陪练与纠错（深色）** | **自带 Key 的 AI 服务（浅色）** |
| ![AI 对话陪练：咖啡店场景，逐句纠错和更地道的说法](docs/screenshots/ai-chat-correct-dark.png) | ![设置 → AI 模型：DeepSeek 标「推荐 · 已验证」，其它服务标「未验证」](docs/screenshots/ai-models-deepseek-light.png) |
| **练习记录（浅色）** | **日语素材与假名注音（深色）** |
| ![练习记录：日期、类型、主题和摘要，可重新打开、删除、导出 Markdown](docs/screenshots/practice-records-light.png) | ![日语素材：断句、假名注音和跟读](docs/screenshots/japanese-furigana-dark.png) |

<details>
<summary>网页版预览（浅色）</summary>

![网页版：素材和设置只存在浏览器里，新手引导第 1 步](docs/screenshots/web-version-light.png)

</details>

> 截图来自自动化界面测试（测试数据，例如「E2E delete test」是测试用素材名），每次提交前在明暗两套主题下重新生成。

## 主要功能

- **导入几乎任何英语材料**：txt / md / pdf / docx、粘贴文本、mp3 / wav / m4a 等音频、mp4 / mkv 等视频、字幕文件、B 站 / YouTube 链接（yt-dlp）、网页文章和播客；自动断句、逐句翻译、配音。
- **本地语音识别**：Whisper（transformers.js + ONNX Runtime）在本机子进程里跑，不需要 Python、不上传录音；模型第一次使用时下载。
- **Edge 神经音色配音**：通过 Edge 的在线朗读服务生成英式、美式、澳式等音色，无需 API Key；可导出 MP3 / SRT / LRC。
- **影子跟读与评分**：每句录音后给出准确度、流利度、音量三项分，标出读错 / 漏读的词，显示语速、停顿（估算）和音高曲线对比；可选的音素级评分（实验）。
- **发音训练**：34 组最小对立词对（含 /ʊ/–/uː/、/ð/–/z/，人工核对的常用词对排前面）、连读弱读失爆等标注、美式音标。
- **听写拼写和背单词**：听写、错题复习（Mistake Review）、我的难词、生词本（My Vocabulary，FSRS 间隔重复、多种题型、Anki 导出）。
- **AI 功能（自带 API Key）**：讲解、纠错、对话陪练、雅思口语模考、复述评价、生成原创素材、大模型翻译。用你自己的 Key，费用由服务商向你收取；**DeepSeek 是主用服务，已用真实 Key 验证**（2026-11-23：连通、流式、JSON 模式、错 Key 提示），OpenAI / Claude / Gemini / Grok / Kimi / 通义千问 / 本机 Ollama 等也能用，但标「未验证」。API Key 用系统加密保存，不写进设置文件，也不进备份。
- **练习记录**：保存练习摘要（日期、类型、主题、摘要），可重新打开、删除、导出 Markdown。
- **内置素材**：A2–B2 分级短文和场景对话（原创，CC0），可导入 / 导出 `.mspack` 素材包。
- **日语（试验）**：日语素材断句、假名注音、识别和评分。
- **网页版预览**：同一套界面的纯静态网页版（`npm run build:web`，在线试用：<https://montagnemount.github.io/SayMyName/>），素材和录音只存在浏览器里；导入音视频、配音、识别和 AI 功能请用桌面版。
- 学习统计、周报 / 月报、打卡目标、徽章、迷你窗、全局快捷键、明暗 / 护眼主题、英文界面、无障碍（键盘操作、阅读障碍友好字体选项）。

## 技术栈

- **桌面端**：Electron 33、React 18、Vite 6、Zustand
- **语音**：transformers.js（Whisper ONNX，本地识别）、msedge-tts（Edge 神经音色）、ffmpeg、yt-dlp
- **语言数据**：CMUdict（音标、最小对立词对）、ECDICT（英汉词典和考试词表）、kuromoji（日语分词注音）
- **其它**：ts-fsrs（间隔重复）、fflate（素材包）、mammoth / pdf-parse（文档导入）；AI 一律走 OpenAI 兼容的 `/chat/completions`（流式 SSE 自己解析，不引入 SDK）

## 质量流程

每个功能或修复一个分支，合并前在一台真实的 Windows 电脑上跑完整门禁，全部通过才推送：

- **单元测试**：422 条（`node --test`，含假 AI 服务按 DeepSeek 接口形状回复的协议测试、队列暂停 / 取消 / 重启恢复验收）
- **界面测试**：86 个界面状态 × 明暗两套主题 = 172 张截图，逐张检查元素存在、预期状态和文字对比度
- **无障碍**：axe-core（WCAG A / AA，含对比度）扫描 + 键盘操作走查
- **代码规范**：ESLint 0 警告、Prettier 格式检查
- **其它**：网页版自检、打包（electron-builder）、删除文件后不锁死的检查；可选的真实 DeepSeek 接口测试 `npm run test:deepseek`（需要你自己的 Key，没设就跳过）

## 下载安装

到 [Releases · v2.0.0-alpha.4](https://github.com/MontagneMount/SayMyName/releases/tag/v2.0.0-alpha.4) 下载 `M-shadow-Studio-Setup-2.0.0-alpha.4.exe`（Windows 10 / 11 x64）。

> ⚠️ 安装包**没有代码签名**，Windows SmartScreen 可能提示「Windows 已保护你的电脑」：点「更多信息 → 仍要运行」。介意的话可以按下面的步骤从源码自己打包。
> 这是 alpha 版本，功能还在打磨；数据都存在本机（安装目录旁或用户数据目录），卸载前可以先在设置里备份。

## 从源码构建

需要 Node.js 20+、npm、git（Windows）。

```bash
npm install
npm run prepare:bin     # 下载 ffmpeg / yt-dlp 到 resources/bin（按官方校验和核对）
npm start               # 构建并启动
npm test                # 单元测试
npm run lint && npm run format:check
npm run dist:win        # 打 Windows 安装包，产物在 release/
```

也可以双击 `1-安装依赖.bat` / `2-启动程序.bat` / `3-打包exe.bat`。详细用法、常见问题和项目结构见 [使用指南](docs/使用指南.md)，开发约定见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 分叉说明与致谢

本项目是 [01revolution/M-shadow_studio](https://github.com/01revolution/M-shadow_studio)（原版 V1.2.0，作者 SeanZhou2933，**MIT 许可**，Copyright (c) 2026 01revolution）的二次开发版本，保留原 [LICENSE](LICENSE) 和原作者的版权声明，并在其后加上本分叉的版权行（Copyright (c) 2026 Xilun Wang (MontagneMount)），仍为 MIT 许可。原版已经有导入、断句、翻译、Edge 配音、Whisper 识别、跟读评分、听写、生词本和导出的基本流程；这个分叉在它的基础上主要做了：

- 工程基础：ESLint / Prettier、单元测试和明暗主题界面测试、在真机上跑的提交门禁、数据目录和备份 / 恢复、数据文件原子写、删除时清理媒体文件、英文界面（i18n）
- 学习功能：背单词改用 FSRS 间隔重复并加多种题型、听写错题复习、我的难词、学习统计和周报 / 月报、打卡目标和徽章、素材库和 `.mspack` 素材包、原创分级素材和场景对话
- 发音训练：最小对立词对、连读弱读标注、音素级评分（实验）、语速停顿和音高对比
- AI（自带 Key）：讲解、纠错、对话陪练、雅思模考、复述、生成素材、大模型翻译；多服务商按用途路由，DeepSeek 主用并验证
- 其它：练习记录、处理队列（暂停 / 取消 / 重启恢复）、链接导入安全检查、日语（试验）、网页版预览、无障碍改进

完整改动见 [CHANGELOG.md](CHANGELOG.md)，第三方组件和许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

## English

**M-shadow Studio** is a Windows desktop app for English listening and speaking practice: import any material (text, documents, audio, video, subtitles or a Bilibili / YouTube link), and it splits sentences, translates, adds neural voice-over, then lets you shadow sentence by sentence with scoring (accuracy, fluency, volume, missed words, pace and pitch), dictation, minimal-pair drills and spaced-repetition vocabulary.

- Local speech recognition with Whisper (transformers.js / ONNX Runtime); Edge neural voices for TTS; no API key needed for the core workflow.
- Optional AI features with **your own API key** (you pay the provider). **DeepSeek is the primary provider and was verified with a real key** on 2026-11-23; other OpenAI-compatible providers can be used but are marked untested. Keys are stored encrypted, never in the settings file or backups.
- Practice records, Japanese (experimental), a static web preview, English UI, light / dark themes.
- Quality gate before every push, run on a real Windows machine: 422 unit tests, 172 light / dark UI screenshots with contrast checks, axe-core accessibility scan, ESLint (0 warnings) and Prettier.
- Download: [v2.0.0-alpha.4 release](https://github.com/MontagneMount/SayMyName/releases/tag/v2.0.0-alpha.4) (`M-shadow-Studio-Setup-2.0.0-alpha.4.exe`, Windows x64). Try the web preview in the browser: <https://montagnemount.github.io/SayMyName/>. The installer is **not code-signed**, so SmartScreen may warn; choose "More info → Run anyway", or build from source with `npm install && npm run prepare:bin && npm run dist:win`.
- Fork of [01revolution/M-shadow_studio](https://github.com/01revolution/M-shadow_studio) (V1.2.0, MIT License, Copyright (c) 2026 01revolution); the original LICENSE and upstream copyright notice are kept, with a second line for this fork (Copyright (c) 2026 Xilun Wang (MontagneMount)), still MIT. Changes are listed in [CHANGELOG.md](CHANGELOG.md).
- Maintainer contact: **wang19903387297@gmail.com** (security issues: see [SECURITY.md](SECURITY.md)).
