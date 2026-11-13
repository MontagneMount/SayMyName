# 第三方组件声明

本软件随安装包分发以下独立可执行程序。它们作为单独的进程被调用，不与本软件的代码链接。

## FFmpeg

- 文件：`resources/bin/ffmpeg.exe`（打包后位于 `resources\bin\ffmpeg.exe`）
- 来源：ffmpeg-static `b6.1.1` 发布的 Windows 构建，即 gyan.dev 的 FFmpeg 6.1.1 essentials build
- 许可：GNU General Public License v3（GPL-3.0）
- 源码：<https://github.com/FFmpeg/FFmpeg/commit/e38092ef93>，构建说明：<https://www.gyan.dev/ffmpeg/builds/>
- 许可证全文：`node_modules/ffmpeg-static/ffmpeg.LICENSE`（发布安装包时需要一并附上）

## yt-dlp

- 文件：`resources/bin/yt-dlp.exe`
- 来源：<https://github.com/yt-dlp/yt-dlp/releases>（`scripts/fetch-binaries.mjs` 下载时按官方 SHA2-256SUMS 校验）
- 许可：The Unlicense（公有领域）

## Whisper 模型（可选内置）

- 文件：`resources/models/Xenova/whisper-small.en/`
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

## 内置示范素材

- 文件：`resources/packs/cefr-demo.mspack`，源文件在 `content/packs/cefr-demo/`
- 来源：原创（AI 起草，待人工审核），9 篇 A2–B2 短文及中文译文
- 许可：CC0-1.0（公有领域贡献），可以自由使用、修改和再分发

## npm 依赖

运行时依赖里新加的：`ts-fsrs`（MIT，间隔重复算法）、`fflate`（MIT，素材包 zip 读写）。
其余依赖的许可证见各自的 `node_modules/<包名>/LICENSE`。
