// 把 CMUdict（BSD-2，https://github.com/cmusphinx/cmudict）压成 resources/dict/cmudict.tsv.gz（规划 2.1.1）
// 用法：node scripts/build-cmudict.mjs <cmudict.dict 路径>
// 每行「单词\t读音1|读音2」，读音是带重音数字的 ARPAbet（如 TH IH1 NG K），每个词最多保留 3 个读音。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const src = process.argv[2];
if (!src || !fs.existsSync(src)) {
  console.error('用法：node scripts/build-cmudict.mjs <cmudict.dict>');
  process.exit(1);
}
const map = new Map();
for (const raw of fs.readFileSync(src, 'utf8').split('\n')) {
  const line = raw.replace(/#.*$/, '').trim();
  if (!line) continue;
  const [head, ...phones] = line.split(/\s+/);
  const word = head.replace(/\(\d+\)$/, '').toLowerCase();
  if (!/^[a-z][a-z'.-]*$/.test(word)) continue;
  const list = map.get(word) || [];
  if (list.length < 3) list.push(phones.join(' '));
  map.set(word, list);
}
const out = [...map.entries()]
  .sort((a, b) => (a[0] < b[0] ? -1 : 1))
  .map(([w, l]) => `${w}\t${l.join('|')}`)
  .join('\n');
const dest = path.join(
  path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')),
  '..',
  'resources',
  'dict',
  'cmudict.tsv.gz',
);
fs.writeFileSync(dest, zlib.gzipSync(Buffer.from(out + '\n'), { level: 9 }));
console.log(`${map.size} 个词 → ${dest} (${Math.round(fs.statSync(dest).size / 1024)} KB)`);
