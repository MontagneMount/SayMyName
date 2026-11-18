// npm run test:web：先 build:web，再用 Electron 打开网页版检查（见 load.cjs）
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const electron = require('electron');
const here = path.dirname(fileURLToPath(import.meta.url));
const args = [path.join(here, 'load.cjs')];
if (process.platform === 'linux') args.unshift('--no-sandbox');
const r = spawnSync(electron, args, { encoding: 'utf8', timeout: 60000 });
const line = (r.stdout || '').split('\n').find((l) => l.startsWith('WEB_RESULT '));
if (!line) {
  console.log('FAIL 没有拿到网页版自检结果');
  console.log((r.stderr || '').slice(-2000));
  process.exit(1);
}
const res = JSON.parse(line.slice('WEB_RESULT '.length));
console.log(JSON.stringify(res, null, 1));
const ok =
  !res.hasApi &&
  res.rendered &&
  res.tabs > 0 &&
  res.banner &&
  res.errors.length === 0 &&
  res.paste.items === 1 &&
  res.paste.afterReload === 1 &&
  res.practice.spoke === 'I like tea.' &&
  res.practice.recBytes > 2000 &&
  res.practice.recAfterReload === true &&
  res.practice.voiceOpts[0] === '浏览器默认语音' &&
  res.manage.items.includes('改名') &&
  res.manage.items.includes('导出素材（只含文字）') &&
  !res.manage.items.includes('导出素材（含原声）') &&
  res.manage.titleAfterReload === 'My tea dialogue' &&
  res.manage.confirm.includes('从这个浏览器里删除') &&
  res.manage.itemsAfterDelete === 0 &&
  res.manage.recsAfterDelete === 0 &&
  res.fileImport.accept.includes('.srt') &&
  res.fileImport.items === 1 &&
  res.fileImport.title === 'movie' &&
  res.fileImport.rows.join('|') === 'I like tea, but I love coffee.|Do you?' &&
  /00:01/.test(res.fileImport.times[0]) &&
  /00:04/.test(res.fileImport.times[1]) &&
  res.trim.hidden.length === 0 &&
  res.trim.modes.join() === '英文,模糊' &&
  res.trim.note &&
  res.ja.title === '粘贴日语文本' &&
  res.ja.rows.join('|') === '「明日は晴れるかな？」と友達が言いました。|毎日少しずつ練習するのが大切です。' &&
  res.ja.modes.join() === '原文,模糊' &&
  res.ja.spokeLang === 'ja' &&
  res.ja.furi === false &&
  /素材 2 篇 · 录音 1 条/.test(res.storage.before) &&
  /素材 2 篇 · 录音 0 条（0 MB）/.test(res.storage.after) &&
  res.storage.h3.includes('浏览器存储') &&
  res.storage.h3.includes('学习语言') &&
  !res.storage.h3.some((h) => /翻译通道|语音识别|视频链接导入|AI 模型/.test(h)) &&
  res.storage.labels.length === 0 &&
  /^素材备份_\d{4}-\d\d-\d\d\.mspack$/.test(res.pack.name) &&
  res.pack.dl === res.pack.name &&
  res.pack.size > 200 &&
  /已下载素材包.*2 篇/.test(res.pack.toast) &&
  res.pack.accept.includes('.mspack') &&
  /^导入素材包：素材备份/.test(res.pack.pickTitle) &&
  /来源：未注明/.test(res.pack.pickSource) &&
  res.pack.pickItems.length === 2 &&
  res.pack.pickChecked === 2 &&
  res.pack.pickGo === '导入所选（2 篇）' &&
  res.pack.itemsWhilePicking === res.pack.before &&
  res.pack.goText === '导入所选（1 篇）' &&
  res.pack.modalGone &&
  res.pack.after === res.pack.before + 1 &&
  /已导入 1 个素材/.test(res.pack.toast2) &&
  /^来自「素材备份 \d{4}-\d\d-\d\d」/.test(res.pack.docPack) &&
  /^来自「素材备份 [\d-]+」 · 来源：未注明 · 许可证：未注明\n右键可改名/.test(res.pack.tip) &&
  res.pack.menu.includes('导出素材（只含文字）') &&
  res.demo.titles.length === 3 &&
  res.demo.titles.includes('Welcome to Shadowing') &&
  res.demo.titles.includes('A Delayed Flight') &&
  res.demo.rows >= 5 &&
  res.demo.afterReload === 3;
console.log(ok ? 'PASS 网页版能打开，走网页版实现，没有报错' : 'FAIL 网页版自检没通过');
process.exit(ok ? 0 : 1);
