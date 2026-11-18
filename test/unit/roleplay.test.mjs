import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { require, ROOT } from './_helpers.mjs';
import { parseArticle, buildDoc } from '../../scripts/build-packs.mjs';
import {
  speakersOf,
  speakerVoices,
  voiceForSeg,
  isMyTurn,
  turnSeconds,
  plan,
  isFemale,
} from '../../src/lib/roleplay.js';

const { parseDialogue, dialogueSegments, splitPackLine } = require('../../electron/lib/dialogue.js');

const DLG = `Waiter: Good morning. What would you like?
Tom: A coffee, please.
Waiter: Small or large?
Tom: Small, please. Thank you.`;

test('对话识别：Name: 台词 格式拆出说话人，一行多句都归同一人', () => {
  const d = parseDialogue(DLG);
  assert.equal(d.length, 4);
  assert.deepEqual([...new Set(d.map((x) => x.speaker))], ['Waiter', 'Tom']);
  const segs = dialogueSegments(d);
  assert.equal(segs[0].speaker, 'Waiter');
  assert.equal(segs[0].text, 'Good morning.');
  assert.equal(segs[1].speaker, 'Waiter');
  assert.ok(!/Waiter:/.test(segs.map((s) => s.text).join(' ')));
  assert.deepEqual(speakersOf(segs), ['Waiter', 'Tom']);
  segs.forEach((s, i) => assert.equal(s.id, `s${i + 1}`));
});

test('对话识别：普通文章、冒号太少、只有一个人都不算对话', () => {
  assert.equal(parseDialogue('I get up at seven. Then I walk to school.\nWe like our teacher.'), null);
  assert.equal(parseDialogue('Note: read this.\nI like it.\nIt is good.\nWe go home.\nThe end.'), null);
  assert.equal(parseDialogue('Tom: Hi.\nTom: Hello.\nTom: Yes.\nTom: OK.'), null);
});

test('素材包源文件：英文去名字、中文去「服务员：」前缀', () => {
  assert.deepEqual(splitPackLine('Waiter: Small or large?', '服务员：小杯还是大杯？'), {
    text: 'Small or large?',
    zh: '小杯还是大杯？',
    speaker: 'Waiter',
  });
  assert.equal(splitPackLine('Just a sentence.', '一句话').speaker, '');
});

test('分角色配音：第二个人用同口音的异性音色，doc.voices 指定的优先', () => {
  const m = speakerVoices(['A', 'B', 'C'], 'en-GB-SoniaNeural');
  assert.equal(m.A, 'en-GB-SoniaNeural');
  assert.equal(m.B, 'en-GB-RyanNeural');
  assert.ok(m.C && m.C !== m.A && m.C !== m.B);
  assert.equal(speakerVoices(['A', 'B'], 'en-US-GuyNeural').B, 'en-US-AriaNeural');
  assert.ok(isFemale(speakerVoices(['A', 'B'], 'en-US-AndrewNeural').B));
  assert.equal(speakerVoices(['A', 'B'], 'en-GB-SoniaNeural', { B: 'en-AU-WilliamNeural' }).B, 'en-AU-WilliamNeural');
  const doc = { segments: [{ speaker: 'A' }, { speaker: 'B' }] };
  assert.equal(voiceForSeg(doc, doc.segments[1], 'en-GB-SoniaNeural'), 'en-GB-RyanNeural');
  assert.equal(voiceForSeg(doc, { text: 'x' }, 'en-GB-SoniaNeural'), null);
  assert.equal(voiceForSeg(doc, doc.segments[1], 'original'), null);
});

test('角色扮演：轮到我的句子录音、别人的播放；录音时长按句长 3–20 秒', () => {
  const segs = [{ speaker: 'Waiter' }, { speaker: 'Tom' }, { speaker: 'Waiter' }, { speaker: 'Tom' }];
  assert.deepEqual(plan(segs, 'Tom'), ['play', 'record', 'play', 'record']);
  assert.deepEqual(plan(segs, 'Tom', 2), ['play', 'record']);
  assert.deepEqual(plan(segs, ''), ['play', 'play', 'play', 'play']);
  assert.equal(isMyTurn({ speaker: 'Tom' }, 'Tom'), true);
  assert.equal(turnSeconds('Hi.'), 3);
  assert.equal(turnSeconds(Array(100).fill('word').join(' ')), 20);
  assert.ok(turnSeconds('I would like a small coffee with milk, please.') > 5);
});

test('场景对话包：每篇都是对话、每句都有说话人、至少 2 个角色，中文不带名字前缀', () => {
  const dir = path.join(ROOT, 'content', 'packs', 'scenes');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.md'));
  assert.ok(files.length >= 12, `只有 ${files.length} 篇`);
  for (const f of files) {
    const art = parseArticle(fs.readFileSync(path.join(dir, f), 'utf8'));
    assert.equal(art.meta.genre, 'dialogue', f);
    const doc = buildDoc('scenes', f, art);
    assert.ok(doc.segments.length >= 8 && doc.segments.length <= 20, `${f} ${doc.segments.length} 句`);
    assert.ok(
      doc.segments.every((s) => s.speaker),
      `${f} 有句子没有说话人`,
    );
    assert.ok(speakersOf(doc.segments).length >= 2, f);
    assert.ok(
      doc.segments.every((s) => !/^[^：:]{1,10}[：:]/.test(s.zh)),
      `${f} 中文带了名字前缀`,
    );
  }
});

test('Q54 场景对话包：12 个场景每个都有 A2 和 B1 各一段（原创、CC0）', () => {
  const dir = path.join(ROOT, 'content', 'packs', 'scenes');
  const by = {};
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.md'))) {
    const raw = fs.readFileSync(path.join(dir, f), 'utf8');
    const meta = Object.fromEntries([...raw.matchAll(/^(\w+):\s*(.*)$/gm)].map((m) => [m[1], m[2].trim()]));
    (by[meta.topic] = by[meta.topic] || {})[meta.level] = true;
    assert.equal(meta.license, 'CC0-1.0');
    assert.equal(meta.source, 'original');
  }
  assert.equal(Object.keys(by).length, 12);
  for (const [topic, lv] of Object.entries(by)) assert.deepEqual(Object.keys(lv).sort(), ['A2', 'B1'], topic);
});
