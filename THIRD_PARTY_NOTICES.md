# 第三方组件声明

本软件本身以 MIT 许可发布（见 `LICENSE`，保留上游 01revolution/M-shadow_studio 的版权声明；安装包里是 `resources\LICENSE.txt`）。

安装包还分发以下独立可执行程序，它们作为单独的进程被调用，不与本软件的代码链接。

## FFmpeg

- 文件：`resources/bin/ffmpeg.exe`（打包后位于 `resources\bin\ffmpeg.exe`）
- 来源：ffmpeg-static `b6.1.1` 发布的 Windows 构建，即 gyan.dev 的 FFmpeg 6.1.1 essentials build
- 许可：GNU General Public License v3（GPL-3.0）
- 源码：<https://github.com/FFmpeg/FFmpeg/commit/e38092ef93>，构建说明：<https://www.gyan.dev/ffmpeg/builds/>
- 许可证全文：`node_modules/ffmpeg-static/ffmpeg.LICENSE`（Windows 上叫 `ffmpeg.exe.LICENSE`），打包时复制到安装包的 `resources\bin\ffmpeg.LICENSE.txt`
- 对应源码：按 GPL-3.0 第 6 条，可从上面的 FFmpeg 源码链接（对应提交）获取；如果链接失效，可以发邮件给维护者索取

## yt-dlp

- 文件：`resources/bin/yt-dlp.exe`
- 来源：<https://github.com/yt-dlp/yt-dlp/releases>（`scripts/fetch-binaries.mjs` 下载时按官方 SHA2-256SUMS 校验）
- 许可：The Unlicense（公有领域）

## Whisper 模型（可选内置）

- 文件：`resources/models/Xenova/whisper-small.en/`（目前的安装包不内置，第一次识别时从模型下载源下载）
- 来源：<https://huggingface.co/Xenova/whisper-small.en>（OpenAI Whisper 的 ONNX 转换版）
- 许可：Apache-2.0（OpenAI Whisper 原始权重为 MIT）

## ECDICT 英汉词典（精简版）

- 文件：`resources/dict/ecdict-lite.json.gz`（打包后位于 `resources\dict\`），由 `scripts/build-dict.mjs` 从 ECDICT 生成
- 来源：<https://github.com/skywind3000/ECDICT>（skywind3000）
- 许可：MIT License，Copyright (c) 2017 Linwei
- 精简方式：只保留带考试词表 tag、柯林斯星级 ≥1、牛津 3000 或 BNC/COCA 词频前 5 万的词条（约 5.9 万条），去掉 [网络] 释义
- 说明：中考、高考、四六级、考研、雅思、托福、GRE 词表来自 ECDICT 作者的整理，和官方大纲不完全一致

## CMU Pronouncing Dictionary（CMUdict）

- 文件：`resources/dict/cmudict.tsv.gz`（打包后位于 `resources\dict\`），由 `scripts/build-cmudict.mjs` 从 cmudict.dict 生成
- 来源：<https://github.com/cmusphinx/cmudict>（Carnegie Mellon University）
- 许可：BSD 2-Clause 风格许可，Copyright (C) 1993-2015 Carnegie Mellon University. All rights reserved.
  允许以源代码或二进制形式再分发（需保留版权声明和免责声明），软件按「原样」提供，不提供任何担保。
- 许可全文：`resources/dict/CMUDICT-LICENSE.txt`（随安装包一起分发）
- 处理方式：只保留纯字母单词，每个词最多 3 种读音，去掉注释

## 内置素材

- 文件：`resources/packs/cefr-a2.mspack`、`cefr-b1.mspack`、`cefr-b2.mspack`、`scenes.mspack`，源文件在 `content/packs/`
- 来源：原创（AI 起草），A2–B2 分级短文、中文译文和场景对话；已人工抽查 30 篇并修订，其余仍在抽查
- 许可：CC0-1.0（公有领域贡献），可以自由使用、修改和再分发
- 文件：`resources/demo/demo.mspack`（首次启动导入的示范「Welcome to Shadowing」）：文字为原创 CC0；6 段示范音频由开源 [Piper TTS](https://github.com/OHF-Voice/piper1-gpl) 在本地合成（见下文「示范配音：Piper」），可以随软件再分发

## 示范配音：Piper

- 工具：Piper TTS（`piper-tts` 1.8.0，GPL-3.0-or-later），只在开发时用 `scripts/build-demo.mjs` 生成示范音频，不随软件分发
- 音色：`en_US-ljspeech-high`（[rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices/tree/main/en/en_US/ljspeech/high)），模型说明里写明从零训练，训练数据为 [LJ Speech](https://keithito.com/LJ-Speech-Dataset/)，许可：公有领域（public domain）
- 生成的 6 段音频随示范素材按 CC0-1.0 提供；素材包署名里也注明了音色和来源

## 语音合成：msedge-tts / 微软 Edge 神经音色

- 依赖：`msedge-tts`（MIT），调用微软 Edge 浏览器「大声朗读」使用的在线语音服务；这不是微软公开提供 SLA 的付费 API
- 软件运行时为用户自己导入的素材在线生成配音，音频保存在用户本机；本仓库和安装包里不内置任何 Edge 神经音色生成的音频

## 日语分词注音：kuromoji

- 依赖：`kuromoji`（Apache-2.0），自带 IPADIC 词典；许可和 NOTICE 见 `node_modules/kuromoji/LICENSE-2.0.txt`、`NOTICE.md`（随安装包里的 node_modules 一起分发）

## 字体

- 不打包字体文件。阅读障碍友好字体选项使用系统里已安装的 OpenDyslexic / Lexend，没装就用系统字体

## npm 依赖

运行时依赖：`@huggingface/transformers`（Apache-2.0）、`ts-fsrs`（MIT）、`fflate`（MIT）、`mammoth`（BSD-2-Clause）、`pdf-parse`（Apache-2.0）、`msedge-tts`（MIT）、`kuromoji`（Apache-2.0）、`ffmpeg-static`（GPL-3.0，见上）。开发依赖（不进安装包）里的 `axe-core` 是 MPL-2.0。
其余依赖的许可证见各自的 `node_modules/<包名>/LICENSE`。
