# 国内镜像环境变量（PowerShell）。用法：在项目根目录运行  . .\scripts\env.ps1
# 之后同一个窗口里的 npm install / npm run pack:dir 都会走 npmmirror。
$env:ELECTRON_MIRROR = 'https://npmmirror.com/mirrors/electron/'
$env:ELECTRON_BUILDER_BINARIES_MIRROR = 'https://npmmirror.com/mirrors/electron-builder-binaries/'
$env:FFMPEG_BINARIES_URL = 'https://cdn.npmmirror.com/binaries/ffmpeg-static'
# GitHub 下载（yt-dlp）不稳定时，可以设置加速前缀，例如：
# $env:GH_PROXY = 'https://<你的加速地址>/'
Write-Host 'npmmirror 镜像环境变量已设置（ELECTRON_MIRROR / ELECTRON_BUILDER_BINARIES_MIRROR / FFMPEG_BINARIES_URL）'
