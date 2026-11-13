import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { require, ROOT } from './_helpers.mjs';
import path from 'node:path';
import { parseCsv, keep, slimTranslation, build } from '../../scripts/build-dict.mjs';

const ecdict = require('../../electron/lib/ecdict.js');
const dict = require('../../electron/lib/dict.js');
const wl = require('../../electron/ipc/wordlist.js');
const DICT = path.join(ROOT, 'resources', 'dict', 'ecdict-lite.json.gz');

test('build-dict：CSV 解析支持引号里的逗号、换行和 "" 转义', () => {
  const rows = [...parseCsv('a,b,c\n"x, y","line1\nline2","say ""hi"""\n')];
  assert.deepEqual(rows[1], ['x, y', 'line1\nline2', 'say "hi"']);
});

test('build-dict：精简规则保留考试词和高频词，去掉 [网络] 释义', () => {
  assert.equal(keep({ word: 'abandon', translation: 'v. 放弃', tag: 'cet4' }), true);
  assert.equal(
    keep({ word: 'zzyzx', translation: 'n. 地名', tag: '', collins: '', oxford: '', frq: '0', bnc: '0' }),
    false,
  );
  assert.equal(keep({ word: "'s Gravenhage", translation: '海牙', tag: 'gk' }), false);
  assert.equal(slimTranslation('n. 苹果\\n[网络] 苹果公司'), 'n. 苹果');
  const { data } = build(
    'word,phonetic,definition,translation,pos,collins,oxford,tag,bnc,frq,exchange,detail,audio\napple,æpl,,n. 苹果,,5,1,zk gk,100,90,s:apples,,\n',
  );
  assert.equal(data.rows.length, 1);
  assert.equal(data.rows[0][0], 'apple');
});

test(
  'ecdict：离线词典文件存在且能查到 abandon 的音标和中文',
  { skip: !fs.existsSync(DICT) && '没有生成离线词典' },
  () => {
    ecdict._reset();
    const d = ecdict.lookup('abandon');
    assert.ok(d, '查不到 abandon');
    assert.match(d.phonetic, /ə/);
    assert.match(d.zh, /放弃/);
    assert.equal(d.source, 'ecdict');
    assert.ok(d.tags.includes('cet4'));
  },
);

test('ecdict：变形词回落到原形，forms 能列出全部变形', { skip: !fs.existsSync(DICT) && '没有生成离线词典' }, () => {
  assert.equal(ecdict.lemma('went'), 'go');
  assert.equal(ecdict.lemma('studies'), 'study');
  const f = ecdict.forms('study');
  for (const x of ['study', 'studies', 'studied', 'studying']) assert.ok(f.includes(x), x);
});

test('ecdict：考试词表大小在合理范围（四级三四千词）', { skip: !fs.existsSync(DICT) && '没有生成离线词典' }, () => {
  const n = ecdict.listByTag('cet4').length;
  assert.ok(n > 3000 && n < 5000, 'cet4 = ' + n);
  const lists = ecdict.wordlists();
  assert.equal(lists.length, 8);
  assert.ok(lists.every((x) => x.count > 1000));
});

test('ecdict：干扰项不含目标词及其变形、不重复、词性一致', { skip: !fs.existsSync(DICT) && '没有生成离线词典' }, () => {
  for (let i = 0; i < 5; i++) {
    const ds = ecdict.similarWords('abandon', { n: 3 });
    assert.equal(ds.length, 3);
    assert.equal(new Set(ds).size, 3);
    assert.ok(!ds.includes('abandon') && !ds.includes('abandoned'));
    for (const w of ds) assert.equal(ecdict.get(w).posList[0], 'v', w);
  }
});

test('dict.lookup：本地优先，禁止联网时也能查到', { skip: !fs.existsSync(DICT) && '没有生成离线词典' }, async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = () => Promise.reject(new Error('offline'));
  try {
    const d = await dict.lookup('benefit', {}, path.join(ROOT, 'test', 'no-such-cache.json'));
    assert.equal(d.source, 'ecdict');
    assert.ok(d.zh);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test(
  '词表进度：统计已进生词本 / 已掌握的词数；fresh 只给还没学过的词',
  { skip: !fs.existsSync(DICT) && '没有生成离线词典' },
  () => {
    const list = ecdict.listByTag('zk');
    const bank = { [list[0]]: { correct: 2, wrong: 0 }, [list[1]]: { correct: 0, wrong: 1 } };
    const p = wl.progressOf('zk', bank, wl.defaultMastered);
    assert.equal(p.mastered, 1);
    assert.equal(p.learning, 1);
    const fresh = wl.freshWords('zk', bank, 5);
    assert.equal(fresh.length, 5);
    assert.ok(!fresh.includes(list[0]) && !fresh.includes(list[1]));
  },
);
