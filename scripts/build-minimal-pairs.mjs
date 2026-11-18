// 生成最小对立词对（规划 1.3.2）：从 CMUdict 里找「只差目标那一个音」的常用词对，按 ECDICT 词频挑前几对。
// 用法：node scripts/build-minimal-pairs.mjs → content/phonics/minimal-pairs.json（生成后可以手工删改，重跑会覆盖）
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const g2p = require('../electron/lib/pron/g2p.js');

// [id, A, B, 中文标题, 提示]；B 为 null 表示「词尾有 / 没有这个辅音」
const GROUPS = [
  ['ih-iy', 'IH', 'IY', '短 /ɪ/ 和长 /iː/', '/ɪ/ 短而放松，/iː/ 嘴角拉开并拉长'],
  ['eh-ae', 'EH', 'AE', '/e/ 和 /æ/', '/æ/ 嘴张得更大，下巴往下'],
  ['ae-ah', 'AE', 'AH', '/æ/ 和 /ʌ/', '/ʌ/ 短促、嘴半开，像轻声的「阿」'],
  ['uh-uw', 'UH', 'UW', '短 /ʊ/ 和长 /uː/', '/uː/ 圆唇并拉长，/ʊ/ 短而放松'],
  ['eh-ey', 'EH', 'EY', '/e/ 和 /eɪ/', '/eɪ/ 是双元音，要从 /e/ 滑到 /ɪ/'],
  ['ih-eh', 'IH', 'EH', '/ɪ/ 和 /e/', '/e/ 嘴比 /ɪ/ 开一点'],
  ['aa-ah', 'AA', 'AH', '/ɑː/ 和 /ʌ/', '/ɑː/ 嘴张大、拉长，/ʌ/ 短促'],
  ['ao-ow', 'AO', 'OW', '/ɔː/ 和 /əʊ/', '/əʊ/ 是双元音，嘴形由开到圆'],
  ['ay-ey', 'AY', 'EY', '/aɪ/ 和 /eɪ/', '/aɪ/ 从大开口的 /a/ 开始'],
  ['aw-ow', 'AW', 'OW', '/aʊ/ 和 /əʊ/', '/aʊ/ 从大开口的 /a/ 滑到 /ʊ/'],
  ['l-r', 'L', 'R', '/l/ 和 /r/', '/l/ 舌尖抵上齿龈，/r/ 舌尖卷起不碰上颚'],
  ['n-l', 'N', 'L', '/n/ 和 /l/', '/n/ 气流从鼻子出，/l/ 从舌头两侧出'],
  ['th-s', 'TH', 'S', '/θ/ 和 /s/', '/θ/ 舌尖放在上下齿之间'],
  ['th-f', 'TH', 'F', '/θ/ 和 /f/', '/f/ 上齿咬下唇，/θ/ 是舌尖在齿间'],
  ['th-t', 'TH', 'T', '/θ/ 和 /t/', '/θ/ 持续送气，/t/ 是一下爆破'],
  ['dh-z', 'DH', 'Z', '/ð/ 和 /z/', '/ð/ 舌尖在齿间并振动声带'],
  ['dh-d', 'DH', 'D', '/ð/ 和 /d/', '/ð/ 持续摩擦，/d/ 是一下爆破'],
  ['v-w', 'V', 'W', '/v/ 和 /w/', '/v/ 上齿咬下唇，/w/ 双唇收圆、不碰牙'],
  ['v-b', 'V', 'B', '/v/ 和 /b/', '/b/ 双唇闭合再打开'],
  ['v-f', 'V', 'F', '/v/ 和 /f/', '同样咬唇，/v/ 要振动声带'],
  ['sh-s', 'SH', 'S', '/ʃ/ 和 /s/', '/ʃ/ 嘴唇向前突、舌头后缩'],
  ['ch-sh', 'CH', 'SH', '/tʃ/ 和 /ʃ/', '/tʃ/ 先堵住再放开，/ʃ/ 是持续的'],
  ['jh-y', 'JH', 'Y', '/dʒ/ 和 /j/', '/dʒ/ 舌头先贴上颚再放开'],
  ['s-z', 'S', 'Z', '/s/ 和 /z/', '/z/ 要振动声带（摸喉咙有震动）'],
  ['p-b', 'P', 'B', '/p/ 和 /b/', '/p/ 送气更强，/b/ 振动声带'],
  ['t-d', 'T', 'D', '/t/ 和 /d/', '词尾 /d/ 前面的元音读得更长'],
  ['k-g', 'K', 'G', '/k/ 和 /g/', '/g/ 振动声带'],
  ['n-ng', 'N', 'NG', '/n/ 和 /ŋ/', '/ŋ/ 舌根抵软腭，不要加 /g/'],
  ['m-n', 'M', 'N', '词尾 /m/ 和 /n/', '/m/ 要闭上嘴唇'],
  ['final-t', 'T', null, '词尾 /t/', '词尾的 /t/ 不能省，轻轻收住'],
  ['final-d', 'D', null, '词尾 /d/', '词尾的 /d/ 不能省'],
  ['final-k', 'K', null, '词尾 /k/', '词尾的 /k/ 不能省'],
  ['final-s', 'S', null, '词尾 /s/', '复数和第三人称的 /s/ 不能丢'],
  ['final-z', 'Z', null, '词尾 /z/', '词尾的 /z/ 不能丢，也不要读成 /s/'],
];
const PER_GROUP = 8;
// Q31：人工核对过的常用词对，每组先放这些（不受词频和人名过滤影响），不够再用自动挑的补。没有「至少 6 对」的门槛。
// 每项 [A 词, B 词, A 中文, B 中文]；A 词含 GROUPS 里的 A 音，B 词含 B 音，其余读音相同（词典里能查到才收）。
const MANUAL = {
  'uh-uw': [
    ['full', 'fool', '满的', '傻瓜'],
    ['pull', 'pool', '拉', '水池'],
    ['could', 'cooed', '能够', '咕咕叫'],
    ['stood', 'stewed', '站（过去式）', '炖的'],
  ],
  'dh-z': [
    ['breathe', 'breeze', '呼吸', '微风'],
    ['bathe', 'bays', '给…洗澡', '海湾'],
    ['then', 'zen', '然后', '禅'],
    ['soothe', 'sues', '安抚', '起诉（第三人称）'],
    ['clothing', 'closing', '衣服', '关闭'],
  ],
};
// 人名、缩写、生僻或不雅的词，不适合当练习词
const SKIP = new Set(
  'luke paul ruth fred raf dan joe kate rachel jess wayne vi p be ass thy thou whiz yo gee ye nuke soot nook whoa tonne seethe wreath wrath jot gel sue poll racial bout howl sex drug shall latter thus jus jen hath geranium uranium yea sow woe devout klaus john yon writhe riff'.split(
    ' ',
  ),
);

const dict = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(ROOT, 'resources/dict/ecdict-lite.json.gz'))));
const F = Object.fromEntries(dict.fields.map((f, i) => [f, i]));
const info = new Map();
for (const r of dict.rows) {
  const w = r[F.word];
  if (!/^[a-z]+$/.test(w) || w.length < 2 || SKIP.has(w)) continue;
  if (/人名|缩写|姓氏|abbr/.test(String(r[F.translation] || ''))) continue;
  const rank = r[F.frq] || r[F.bnc] || 0;
  if (!rank || rank > 20000) continue;
  const zh = String(r[F.translation] || '')
    .split(/\\n|\n/)[0]
    .replace(/^[a-z]+\.\s*/, '')
    .split(/[;；,，]/)[0]
    .trim();
  info.set(w, { rank, zh });
}
const strip = (p) => p.replace(/\d/, '');
const words = [];
for (const [w, inf] of info) {
  const ph = g2p.phonesOf(w);
  if (ph && ph.length >= 2) words.push({ w, ph: ph.map(strip), ...inf });
}
const byKey = new Map();
for (const x of words) {
  const k = x.ph.join(' ');
  if (!byKey.has(k) || byKey.get(k).rank > x.rank) byKey.set(k, x);
}

const out = [];
for (const [id, A, B, title, tip] of GROUPS) {
  const pairs = [];
  const seen = new Set();
  for (const x of words) {
    if (B) {
      x.ph.forEach((p, i) => {
        if (p !== A) return;
        const other = [...x.ph];
        other[i] = B;
        const y = byKey.get(other.join(' '));
        if (y && y.w !== x.w && !seen.has(x.w + y.w)) {
          seen.add(x.w + y.w);
          pairs.push({ a: x.w, b: y.w, zhA: x.zh, zhB: y.zh, rank: Math.max(x.rank, y.rank) });
        }
      });
    } else if (x.ph[x.ph.length - 1] === A) {
      const y = byKey.get(x.ph.slice(0, -1).join(' '));
      if (y && y.w !== x.w && y.ph.length >= 2 && !seen.has(x.w + y.w)) {
        seen.add(x.w + y.w);
        pairs.push({ a: x.w, b: y.w, zhA: x.zh, zhB: y.zh, rank: Math.max(x.rank, y.rank) });
      }
    }
  }
  pairs.sort((p, q) => p.rank - q.rank);
  const used = new Set();
  const pick = [];
  for (const [a, b, zhA, zhB] of MANUAL[id] || []) {
    used.add(a);
    used.add(b);
    pick.push({ a, b, zhA, zhB });
  }
  for (const p of pairs) {
    if (used.has(p.a) || used.has(p.b)) continue;
    used.add(p.a);
    used.add(p.b);
    pick.push({ a: p.a, b: p.b, zhA: p.zhA, zhB: p.zhB });
    if (pick.length >= PER_GROUP) break;
  }
  if (!pick.length) {
    console.log(`${id.padEnd(8)} 没有找到词对，跳过`);
    continue;
  }
  out.push({
    id,
    a: A,
    b: B,
    ipaA: `/${g2p.ipaOf(A + '1')}/`,
    ipaB: B ? `/${g2p.ipaOf(B + '1')}/` : '（省略）',
    title,
    tip,
    pairs: pick,
  });
  console.log(`${id.padEnd(8)} ${pick.length} 对  ${pick.map((p) => `${p.a}/${p.b}`).join(' ')}`);
}
const dest = path.join(ROOT, 'content/phonics/minimal-pairs.json');
fs.writeFileSync(
  dest,
  JSON.stringify(
    { version: 1, note: '由 scripts/build-minimal-pairs.mjs 从 CMUdict + ECDICT 词频生成，待人工审核', groups: out },
    null,
    2,
  ) + '\n',
);
console.log(`${out.length} 组 → ${dest}`);
