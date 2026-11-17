#!/usr/bin/env bash
# 界面自检（Linux / 盒子版，等同 run-delete-lock.ps1）：删除素材后立刻粘贴文本，确认不会锁死、文件已清理（规划 0.5）
# 用法：bash test/ui/run-delete-lock.sh [可执行文件]
#   不给参数：用 node_modules 里的 electron 跑仓库代码（先 npm run build）
#   给打包后的程序（npm run pack:dir:linux → release-linux/linux-unpacked/m-shadow-studio）：测安装版
#   注意 Linux 包不带 onnxruntime / sharp 的 Linux 二进制，只用来做界面自检，不发布
set -u
cd "$(dirname "$0")/../.."
data=$(mktemp -d "${TMPDIR:-/tmp}/ms-e2e-XXXXXX")
mkdir -p "$data/media/d_e2etest1" "$data/recordings/d_e2etest1"
echo x >"$data/media/d_e2etest1/audio.wav"
echo x >"$data/recordings/d_e2etest1/s1-1.wav"
cat >"$data/store.json" <<'JSON'
{"settings":{"autoTranslate":false,"autoTts":false},"lastDocId":"d_e2etest1","spellingStats":{},
 "docs":[{"id":"d_e2etest1","title":"E2E delete test","sourceType":"text","createdAt":"2026-11-13T00:00:00Z","playbackPath":null,"duration":0,"hasTiming":false,
   "segments":[{"id":"s1","text":"Hello world.","start":0,"end":1.5},{"id":"s2","text":"This is a test.","start":1.5,"end":3}]}]}
JSON
unset SMOKE_SCRIPT SHOT_ONLY SHOT_DIR SMOKE_FAKE_ASR
export APP_DATA_DIR=$data SMOKE_TEST=1
SMOKE_JS=$(cat test/ui/delete-lock.js)
export SMOKE_JS
if [ $# -ge 1 ]; then cmd=("$1" --no-sandbox); else cmd=(node_modules/electron/dist/electron --no-sandbox .); fi
timeout "${LOCK_TIMEOUT:-180}" xvfb-run -a -s '-screen 0 1600x1000x24' "${cmd[@]}" >"$data/out.txt" 2>"$data/err.txt"
out=$(grep -a 'SMOKE' "$data/out.txt")
echo "$out" | cut -c1-400
media=no
[ -d "$data/media/d_e2etest1" ] && media=yes
echo "media dir exists after delete: $media"
ok=1
for k in '"confirmDialogShown":true' '"textareaFocused":true' '"reimported":true'; do
  echo "$out" | grep -q "$k" || ok=0
done
[ "$media" = no ] || ok=0
rm -rf "$data"
if [ $ok = 1 ]; then echo 'PASS 删除后粘贴不锁死，文件已清理'; else echo 'FAIL'; exit 1; fi
