#!/usr/bin/env bash
# 界面自检（Linux / 盒子版，等同 run-theme-shots.ps1 -Dev）：xvfb 里用 node_modules 的 electron 跑仓库代码，明暗两轮截图并检查对比度。
# 用法：npm run build && bash test/ui/run-theme-shots.sh   （SHOT_ONLY=a,b 只跑部分；SHOT_DIR 改截图目录）
set -u
cd "$(dirname "$0")/../.."
data=$(node test/ui/seed.mjs)
export SHOT_DIR=${SHOT_DIR:-$PWD/test/ui/screenshots}
mkdir -p "$SHOT_DIR"
export APP_DATA_DIR=$data SMOKE_TEST=1 SMOKE_SCRIPT=$PWD/test/ui/theme-shots.cjs SMOKE_FAKE_ASR='Can I have a large iced latte, please?'
timeout "${SHOT_TIMEOUT:-1200}" xvfb-run -a -s '-screen 0 1600x1000x24' node_modules/electron/dist/electron --no-sandbox . >"$data/out.txt" 2>"$data/err.txt"
node test/ui/report-shots.mjs "$data/out.txt"
code=$?
[ "$code" = 0 ] || tail -5 "$data/err.txt"
rm -rf "$data"
exit $code
