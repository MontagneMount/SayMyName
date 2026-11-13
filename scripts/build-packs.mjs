#!/usr/bin/env node
// 把 content/packs/<packId>/ 下的源文件编译成内置素材包 resources/packs/<packId>.mspack（规划 1.1.1 / 1.1.6）
// 源文件：pack.json（包信息）+ 每篇一个 Markdown，front-matter 写 title/level/topic/genre/license/source，
//         正文每行一句：`English sentence. | 中文译文。`
// 用法：node scripts/build-packs.mjs            编译全部
//       node scripts/build-packs.mjs --check    只检查（level/license/source/genre、词数符合等级、每句都有译文），不写文件
//       加 --strict：自动定级和标注不一致也算失败（npm run check:packs 用的就是这个）
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'content', 'packs');
const OUT = path.join(ROOT, 'resources', 'packs');
const { estimateTimeline, wordCount } = require('../electron/lib/text.js');
const { exportPack } = require('../electron/lib/packs.js');
const { levelText, LEVELS } = require('../electron/lib/leveler.js');
const { splitPackLine } = require('../electron/lib/dialogue.js');

export const WORDS_MIN = 70;
export const WORDS_MAX = 300;
/** 各等级的篇幅（英文词数）：A2 短小，B2 可以展开论证 */
export const WORDS_BY_LEVEL = {
  A1: [50, 110],
  A2: [70, 150],
  B1: [110, 220],
  B2: [150, 300],
  C1: [180, 300],
  C2: [180, 300],
};
/** 体裁：日常、故事、对话、科普、文化、职场、旅行 */
export const GENRES = ['daily', 'story', 'dialogue', 'science', 'culture', 'work', 'travel'];

/** 解析一篇源文件 → { meta, lines: [{ en, zh }] } */
export function parseArticle(raw) {
  const m = String(raw)
    .replace(/^\uFEFF/, '')
    .match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!m) throw new Error('缺少 front-matter（--- 包起来的头部）');
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z_]+):\s*(.*)$/);
    if (kv) meta[kv[1]] = kv[2].trim();
  }
  const lines = m[2]
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => {
      const i = l.indexOf(' | ');
      return i < 0 ? { en: l, zh: '' } : { en: l.slice(0, i).trim(), zh: l.slice(i + 3).trim() };
    });
  return { meta, lines };
}

/** 检查一篇，返回 { errors, warnings, words, suggested } */
export function checkArticle({ meta, lines }) {
  const errors = [];
  const warnings = [];
  for (const k of ['title', 'level', 'license', 'source']) if (!meta[k]) errors.push(`缺少 ${k}`);
  if (meta.level && !LEVELS.includes(meta.level)) errors.push(`level 应为 ${LEVELS.join('/')}`);
  if (meta.genre && !GENRES.includes(meta.genre)) errors.push(`genre 应为 ${GENRES.join('/')}`);
  // 对话体按去掉「Name:」前缀后的台词计算词数和等级
  const enOf = (l) => (meta.genre === 'dialogue' ? splitPackLine(l.en).text : l.en);
  const words = lines.reduce((n, l) => n + wordCount(enOf(l)), 0);
  const [lo, hi] = WORDS_BY_LEVEL[meta.level] || [WORDS_MIN, WORDS_MAX];
  if (words < lo || words > hi) errors.push(`词数 ${words} 不在 ${meta.level || ''} 的 ${lo}–${hi}`);
  lines.forEach((l, i) => {
    if (!l.zh) errors.push(`第 ${i + 1} 句没有译文`);
    if (!/[.!?]["']?$/.test(l.en)) warnings.push(`第 ${i + 1} 句没有句末标点`);
  });
  const lv = levelText(lines.map(enOf));
  if (meta.level && lv.level !== meta.level)
    warnings.push(`标注 ${meta.level}，自动定级 ${lv.level}（${lv.score}），请调整文本或人工确认`);
  return { errors, warnings, words, suggested: lv };
}

export function buildDoc(packId, file, art) {
  // 1.1.3 对话体：「Waiter: …」拆出说话人，句子里不再带名字（角色扮演和分角色配音用）
  const dialog = art.meta.genre === 'dialogue';
  const lines = art.lines.map((l) => (dialog ? splitPackLine(l.en, l.zh) : { text: l.en, zh: l.zh, speaker: '' }));
  const timeline = estimateTimeline(
    lines.map((l) => l.text),
    { wpm: 140, gap: 0.4 },
  );
  const id = `${packId}-${path.basename(file, '.md')}`.replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 64);
  return {
    id,
    title: art.meta.title,
    sourceType: 'text',
    level: art.meta.level,
    topic: art.meta.topic || '',
    genre: art.meta.genre || '',
    license: art.meta.license,
    source: art.meta.source,
    tags: art.meta.topic ? [art.meta.topic] : [],
    duration: 0,
    hasTiming: false,
    segments: timeline.map((s, i) => ({
      id: `s${i + 1}`,
      idx: i,
      text: s.text,
      zh: lines[i].zh,
      start: s.start,
      end: s.end,
      timed: false,
      ...(lines[i].speaker ? { speaker: lines[i].speaker } : {}),
    })),
  };
}

function main() {
  const check = process.argv.includes('--check');
  const strict = process.argv.includes('--strict'); // 自动定级和标注不一致也算失败
  const summary = {};
  if (!fs.existsSync(SRC)) return console.log('没有 content/packs，跳过');
  let failed = 0;
  for (const packId of fs.readdirSync(SRC).filter((d) => fs.statSync(path.join(SRC, d)).isDirectory())) {
    const dir = path.join(SRC, packId);
    const info = JSON.parse(fs.readFileSync(path.join(dir, 'pack.json'), 'utf8'));
    const docs = [];
    console.log(`\n[${packId}] ${info.title}`);
    for (const f of fs
      .readdirSync(dir)
      .filter((x) => x.endsWith('.md'))
      .sort()) {
      const art = parseArticle(fs.readFileSync(path.join(dir, f), 'utf8'));
      const r = checkArticle(art);
      const mark = r.errors.length ? 'FAIL' : 'ok  ';
      console.log(
        `  ${mark} ${f}  ${art.meta.level || '?'}（自动 ${r.suggested.level}，${r.suggested.score}）  ${r.words} 词  ${art.lines.length} 句`,
      );
      r.errors.forEach((e) => console.log(`       ✖ ${e}`));
      r.warnings.forEach((w) => console.log(`       ! ${w}`));
      const key = `${art.meta.level}→${r.suggested.level}`;
      summary[key] = (summary[key] || 0) + 1;
      if (strict && r.suggested.level !== art.meta.level) r.errors.push('自动定级不一致');
      if (r.errors.length) failed++;
      else docs.push(buildDoc(packId, f, art));
    }
    if (!check && !failed && docs.length) {
      const out = path.join(OUT, `${packId}.mspack`);
      const r = exportPack(docs, {
        out,
        withAudio: false,
        meta: { ...info, id: packId, level: [...new Set(docs.map((d) => d.level))].join(',') },
        app: { name: 'build-packs', version: '1' },
      });
      console.log(`  → ${path.relative(ROOT, out)}（${(r.bytes / 1024).toFixed(1)} KB，${r.docs} 篇）`);
    }
  }
  console.log(
    '\n定级（标注→自动）：' +
      Object.entries(summary)
        .map(([k, v]) => `${k} ${v} 篇`)
        .join('，'),
  );
  if (failed) {
    console.error(`\n${failed} 篇没通过检查`);
    process.exit(1);
  }
  console.log(check ? '\n检查通过' : '\n完成');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
