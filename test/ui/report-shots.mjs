// 解析自检输出里的 SMOKE_SCRIPT_RESULT（和 run-theme-shots.ps1 的判定一致）：对比度 < 4.5 或有错误就失败
import fs from 'node:fs';

const lines = fs.readFileSync(process.argv[2], 'utf8').split('\n');
const line = lines.filter((l) => /SMOKE_SCRIPT_(RESULT|ERROR)/.test(l)).pop();
if (!line) {
  console.log('FAIL 没有拿到自检结果');
  process.exit(1);
}
if (/SMOKE_SCRIPT_ERROR/.test(line)) {
  console.log(line);
  process.exit(1);
}
const r = JSON.parse(line.replace(/^.*?SMOKE_SCRIPT_RESULT\s*/, ''));
console.log('shots: ' + r.shots.length);
const bad = [];
for (const t of ['light', 'dark']) {
  for (const [v, o] of Object.entries((r.contrast && r.contrast[t]) || {})) {
    if (v === 'confirmFocusRing') continue;
    for (const [k, x] of Object.entries(o || {})) if (x != null && Number(x) < 4.5) bad.push(`${t}/${v} ${k} = ${x}`);
  }
}
if (r.errors.length) console.log('ERRORS:\n' + r.errors.join('\n'));
if (bad.length) console.log('LOW CONTRAST (<4.5):\n' + bad.join('\n'));
if (r.errors.length || bad.length) process.exit(bad.length ? 2 : 1);
console.log('PASS 明暗主题截图完成，对比度都达标');
