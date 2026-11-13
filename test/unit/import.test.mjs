import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { require, FIX, tmpDir, fakeDirs, SETTINGS } from './_helpers.mjs';

const { importText, importFile, parseLrc, parseSubtitle, extractUrl } = require('../../electron/lib/import.js');

test('importText：切句并生成文本素材', async (t) => {
  const dirs = fakeDirs(tmpDir(t));
  const doc = await importText('Hello there. How are you today? I am fine, thank you.', { settings: SETTINGS, dirs });
  assert.equal(doc.sourceType, 'text');
  assert.equal(doc.pasted, true);
  assert.ok(doc.segments.length >= 3, `句子数 ${doc.segments.length}`);
  assert.ok(fs.existsSync(path.join(dirs.media, doc.id)), '应创建 media/<id> 目录');
});

test('importText：内容太短会报错', async (t) => {
  const dirs = fakeDirs(tmpDir(t));
  await assert.rejects(() => importText('hi', { settings: SETTINGS, dirs }), /太短/);
});

test('importText：没有标题时取开头 40 个字符并加省略号', async (t) => {
  const dirs = fakeDirs(tmpDir(t));
  const long = 'This is a fairly long opening sentence for testing titles. And another one follows here.';
  const doc = await importText(long, { settings: SETTINGS, dirs });
  assert.ok(doc.title.endsWith('…'));
  assert.ok(doc.title.length <= 41);
  const named = await importText(long, { settings: SETTINGS, dirs, title: 'My Title' });
  assert.equal(named.title, 'My Title');
});

test('importFile：txt', async (t) => {
  const dirs = fakeDirs(tmpDir(t));
  const doc = await importFile(path.join(FIX, 'sample.txt'), { settings: SETTINGS, dirs });
  assert.equal(doc.sourceType, 'text');
  assert.equal(doc.title, 'sample');
  assert.ok(doc.segments.length >= 4);
  assert.ok(doc.segments.every((s) => typeof s.start === 'number' && s.end > s.start));
});

test('importFile：srt 带时间轴', async (t) => {
  const dirs = fakeDirs(tmpDir(t));
  const doc = await importFile(path.join(FIX, 'sample.srt'), { settings: SETTINGS, dirs });
  assert.equal(doc.sourceType, 'subtitle');
  assert.equal(doc.hasTiming, true);
  assert.equal(doc.duration, 10);
  assert.ok(doc.segments.some((s) => /habits/.test(s.text)));
});

test('importFile：lrc 带时间轴', async (t) => {
  const dirs = fakeDirs(tmpDir(t));
  const doc = await importFile(path.join(FIX, 'sample.lrc'), { settings: SETTINGS, dirs });
  assert.equal(doc.sourceType, 'subtitle');
  assert.ok(doc.segments.length >= 3);
  assert.ok(doc.segments[0].start >= 1);
});

test('importFile：docx', async (t) => {
  const dirs = fakeDirs(tmpDir(t));
  const doc = await importFile(path.join(FIX, 'sample.docx'), { settings: SETTINGS, dirs });
  assert.equal(doc.sourceType, 'docx');
  assert.ok(doc.segments.some((s) => /confidence/.test(s.text)));
});

test('importFile：不支持的类型和不存在的文件', async (t) => {
  const base = tmpDir(t);
  const dirs = fakeDirs(base);
  const odd = path.join(base, 'x.xyz');
  fs.writeFileSync(odd, 'data');
  await assert.rejects(() => importFile(odd, { settings: SETTINGS, dirs }), /暂不支持/);
  await assert.rejects(() => importFile(path.join(base, 'nope.txt'), { settings: SETTINGS, dirs }), /不存在/);
});

test('parseLrc：时间换算、跳过标签行、末句默认 3 秒', () => {
  const cues = parseLrc(fs.readFileSync(path.join(FIX, 'sample.lrc'), 'utf8'));
  assert.equal(cues.length, 3);
  assert.equal(cues[0].start, 1);
  assert.equal(cues[0].end, 4);
  assert.equal(cues[2].end, 11);
});

test('parseSubtitle：毫秒时间戳', () => {
  const cues = parseSubtitle(fs.readFileSync(path.join(FIX, 'sample.srt'), 'utf8'));
  assert.equal(cues.length, 3);
  assert.equal(cues[1].start, 4);
  assert.equal(cues[1].end, 7.25);
});

test('extractUrl：从分享文案里取出链接并去掉中文标点尾巴', () => {
  assert.equal(
    extractUrl('【好视频】https://www.bilibili.com/video/BV1EvWV6FEwW/?p=1）快来看'),
    'https://www.bilibili.com/video/BV1EvWV6FEwW/?p=1',
  );
  assert.equal(extractUrl('没有链接'), '');
});
