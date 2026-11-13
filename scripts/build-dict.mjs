#!/usr/bin/env node
// 把 ECDICT（skywind3000/ECDICT，MIT）的完整 CSV 精简成软件内置的离线词典 resources/dict/ecdict-lite.json.gz
// 用法：node scripts/build-dict.mjs [ecdict.csv 路径]
//   不给路径时会下载到 .cache/ecdict.csv（约 63 MB，不进仓库）。
// 精简规则（规划 1.2.1）：保留带考试 tag 的词 + 柯林斯星级 ≥1 + 牛津 3000 + BNC/COCA 词频前 5 万的词；
// 只留 word / phonetic / translation / pos / tag / collins / oxford / frq / bnc / exchange 几列。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_URL = 'https://raw.githubusercontent.com/skywind3000/ECDICT/master/ecdict.csv';
const OUT = path.join(ROOT, 'resources', 'dict', 'ecdict-lite.json.gz');
export const FIELDS = ['word', 'phonetic', 'translation', 'pos', 'tag', 'collins', 'oxford', 'frq', 'bnc', 'exchange'];

/** 逐条解析 CSV（支持引号、引号里的逗号、换行和 "" 转义） */
export function* parseCsv(text) {
  let row = [];
  let field = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else q = false;
      } else field += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      yield row;
      row = [];
    } else field += ch;
  }
  if (field || row.length) {
    row.push(field);
    yield row;
  }
}

const num = (s) => {
  const n = parseInt(s, 10);
  return Number.isFinite(n) ? n : 0;
};

/** 是否保留这个词条 */
export function keep(rec) {
  if (!/^[A-Za-z][A-Za-z'\- ]*$/.test(rec.word)) return false;
  if (rec.word.split(' ').length > 3) return false;
  if (!rec.translation) return false;
  if (rec.tag) return true;
  if (num(rec.collins) >= 1 || num(rec.oxford) === 1) return true;
  const frq = num(rec.frq);
  const bnc = num(rec.bnc);
  return (frq > 0 && frq <= 50000) || (bnc > 0 && bnc <= 50000);
}

/** 释义里去掉 [网络] 行，最多留 4 行，压体积 */
export function slimTranslation(t) {
  const lines = String(t || '')
    .split(/\\n|\n/)
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith('[网络]'));
  return lines.slice(0, 4).join('\n');
}

export function build(csvText) {
  const it = parseCsv(csvText);
  const header = it.next().value;
  const idx = Object.fromEntries(header.map((h, i) => [h, i]));
  const rows = [];
  const seen = new Set();
  let total = 0;
  for (const r of it) {
    if (r.length < header.length) continue;
    total++;
    const rec = Object.fromEntries(header.map((h) => [h, r[idx[h]] || '']));
    if (!keep(rec)) continue;
    const key = rec.word.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push([
      rec.word,
      rec.phonetic,
      slimTranslation(rec.translation),
      rec.pos,
      rec.tag,
      num(rec.collins),
      num(rec.oxford),
      num(rec.frq),
      num(rec.bnc),
      rec.exchange,
    ]);
  }
  return {
    total,
    data: {
      format: 'ecdict-lite',
      version: 1,
      source: 'ECDICT (MIT) https://github.com/skywind3000/ECDICT',
      fields: FIELDS,
      rows,
    },
  };
}

async function main() {
  let src = process.argv[2];
  if (!src) {
    src = path.join(ROOT, '.cache', 'ecdict.csv');
    if (!fs.existsSync(src)) {
      fs.mkdirSync(path.dirname(src), { recursive: true });
      console.log('下载', SRC_URL);
      const res = await fetch(SRC_URL);
      if (!res.ok) throw new Error('下载失败 HTTP ' + res.status);
      fs.writeFileSync(src, Buffer.from(await res.arrayBuffer()));
    }
  }
  const { total, data } = build(fs.readFileSync(src, 'utf8'));
  const json = JSON.stringify(data);
  const gz = zlib.gzipSync(json, { level: 9 });
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, gz);
  const tags = {};
  for (const r of data.rows) for (const t of r[4].split(' ').filter(Boolean)) tags[t] = (tags[t] || 0) + 1;
  console.log(
    `ECDICT ${total} 条 → 保留 ${data.rows.length} 条；JSON ${(json.length / 1e6).toFixed(1)} MB，gzip ${(gz.length / 1e6).toFixed(1)} MB`,
  );
  console.log('各词表词数：', tags);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
