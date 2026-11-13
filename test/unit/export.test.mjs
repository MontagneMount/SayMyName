import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { require, tmpDir, ffmpegAvailable } from './_helpers.mjs';

const { buildSrt, buildLrc, writeText, gapForText, exportMp3 } = require('../../electron/lib/export.js');
const BRAND = require('../../electron/brand.json');

const segs = [
  { start: 0, end: 1.5, text: 'Hello.' },
  { start: 61.25, end: 61.4, text: 'Short one,' },
];

test('buildSrt：序号、时间格式、过短的句子至少 0.5 秒', () => {
  const srt = buildSrt(segs);
  assert.match(srt, /^1\n00:00:00,000 --> 00:00:01,500\nHello\.\n/);
  assert.match(srt, /2\n00:01:01,250 --> 00:01:01,750\nShort one,/);
});

test('buildLrc：头部带标题和品牌名', () => {
  const lrc = buildLrc(segs, 'Demo');
  assert.ok(lrc.startsWith(`[ti:Demo]\n[by:${BRAND.name}]\n`));
  assert.match(lrc, /\[01:01\.2\d\]Short one,/);
});

test('writeText：自动建目录并返回大小', (t) => {
  const out = path.join(tmpDir(t), 'a', 'b', 'x.srt');
  const r = writeText(out, '中文 OK');
  assert.equal(r.file, out);
  assert.equal(r.size, Buffer.byteLength('中文 OK'));
  assert.equal(fs.readFileSync(out, 'utf8'), '中文 OK');
});

test('gapForText：逗号 < 分号 < 句号 <= 问号', () => {
  const comma = gapForText('a,');
  const semi = gapForText('a;');
  const dot = gapForText('a.');
  const q = gapForText('a?');
  assert.ok(comma < semi && semi < dot && dot <= q, `${comma} ${semi} ${dot} ${q}`);
  assert.equal(gapForText(''), 0.35);
});

test('exportMp3：没有可用音频时报错', async (t) => {
  const out = path.join(tmpDir(t), 'x.mp3');
  await assert.rejects(() => exportMp3(['/no/such/file.mp3'], out), /没有可导出的音频/);
});

test('exportMp3：两段静音拼成 mp3', { skip: !ffmpegAvailable() && 'ffmpeg 不可用' }, async (t) => {
  const ff = require('../../electron/lib/ffmpeg.js');
  const dir = tmpDir(t);
  const a = await ff.makeSilence(path.join(dir, 'a.wav'), 0.6);
  const b = await ff.makeSilence(path.join(dir, 'b.wav'), 0.6);
  const out = path.join(dir, 'out.mp3');
  const r = await exportMp3([a, b], out, { gap: 0.3, trim: false });
  assert.equal(r.count, 2);
  assert.ok(r.size > 0);
  const info = await ff.probe(out);
  assert.ok(info.duration > 1.0 && info.duration < 3.0, `时长 ${info.duration}`);
});
