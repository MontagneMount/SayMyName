@echo off
chcp 65001 >nul
title M-shadow Studio - 安装依赖
pushd "%~dp0"
cls
echo ============================================
echo   M-shadow Studio - 安装依赖（只需跑一次）
echo ============================================
echo 当前目录：%CD%
echo.
echo [1/4] 检查 Node.js ...
where node >nul 2>nul
if errorlevel 1 goto NONODE
for /f "tokens=*" %%i in ('node -v') do echo       已检测到 Node.js %%i
echo.
echo [2/4] 开始安装依赖（首次约 3-8 分钟，屏幕上会有滚动日志）
echo       如果这一屏长时间不动，说明正在下载 Electron 运行时，耐心等一下。
echo.
set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
set ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/
set FFMPEG_BINARIES_URL=https://cdn.npmmirror.com/binaries/ffmpeg-static
rem 需要运行安装脚本的依赖已经写在 package.json 的 allowScripts 里（npm 11 起默认拦截），不用再手动审批
powershell -NoProfile -ExecutionPolicy Bypass -Command "& { npm install --registry=https://registry.npmmirror.com 2>&1 | Tee-Object -FilePath install.log; exit $LASTEXITCODE }"
if errorlevel 1 goto FAIL
echo.
echo [3/4] 准备 ffmpeg.exe / yt-dlp.exe 到 resources\bin（已存在会跳过）
call npm run prepare:bin
if errorlevel 1 (
  echo       [提示] 外部程序没有准备齐，不影响开发启动；打包前需要补上，
  echo              可以稍后再运行 npm run prepare:bin，或手动把文件放进 resources\bin。
)
echo.
echo [4/4] 安装完成。
echo 现在双击「2-启动程序.bat」就能用了。
echo.
pause
popd
exit /b 0

:NONODE
echo.
echo [错误] 这台电脑上没有找到 Node.js。
echo        请先安装 Node.js 20 或更高版本：https://nodejs.org/zh-cn
echo        装的时候一路点「下一步」，装完重新双击本脚本。
echo.
pause
popd
exit /b 1

:FAIL
echo.
echo [失败] 依赖安装出错，完整日志在 install.log
echo        常见原因：网络中断、杀毒软件拦截、npm 源不可用。
echo        把 install.log 发给我，我帮你定位。
echo.
pause
popd
exit /b 1
