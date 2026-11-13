resources\bin\ 放打包时一起分发的外部程序（不进 git 仓库）：
  ffmpeg.exe  - 音频处理
  yt-dlp.exe  - 视频链接导入

获取方式：npm run prepare:bin（脚本 scripts/fetch-binaries.mjs），也可以手动把这两个文件放进来。
打包前 npm run check:res 会检查它们是否齐全。
