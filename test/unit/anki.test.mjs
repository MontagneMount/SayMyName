import { test } from 'node:test';
import assert from 'node:assert/strict';
import { require } from './_helpers.mjs';

const { buildAnkiTsv, parseAnkiText, looksLikeAnki, soundName, splitLine } = require('../../electron/lib/anki.js');

test('Anki 导出：文件头、三列、正面单词 + 音标 + 发音，背面释义 + 例句', () => {
  const txt = buildAnkiTsv(
    [
      {
        word: 'though',
        phonetic: 'ðəʊ',
        zh: 'conj. 虽然',
        sentence: 'Though it rained, we went out.',
        senZh: '虽然下雨，我们还是出去了。',
      },
      { word: '' },
    ],
    { audio: { though: 'ms-though.mp3' } },
  );
  const lines = txt.trim().split('\n');
  assert.equal(lines[0], '#separator:tab');
  assert.ok(lines.includes('#html:true'));
  assert.ok(lines.includes('#notetype:Basic'));
  assert.ok(lines.includes('#tags column:3'));
  const row = lines.filter((l) => !l.startsWith('#'));
  assert.equal(row.length, 1);
  const [front, back, tags] = row[0].split('\t');
  assert.equal(front, '<b>though</b><br><span class="ms-ipa">/ðəʊ/</span><br>[sound:ms-though.mp3]');
  assert.equal(
    back,
    'conj. 虽然<br><i>Though it rained, we went out.</i><br><span class="ms-zh">虽然下雨，我们还是出去了。</span>',
  );
  assert.equal(tags, 'M-shadow');
});

test('Anki 导出：制表符、换行、HTML 都被转义，不会串列', () => {
  const txt = buildAnkiTsv([{ word: 'a<b>', zh: '第一行\n第二\t列 & "引号"' }]);
  const row = txt.trim().split('\n').pop();
  const cols = row.split('\t');
  assert.equal(cols.length, 3);
  assert.equal(cols[0], '<b>a&lt;b&gt;</b>');
  assert.equal(cols[1], '第一行<br>第二 列 &amp; &quot;引号&quot;');
});

test('Anki 导入：跳过 # 注释行，去掉 HTML 和 [sound:]，第二列当释义，自己导出的能读回来', () => {
  const txt = buildAnkiTsv(
    [
      { word: 'though', phonetic: 'ðəʊ', zh: 'conj. 虽然', sentence: 'x' },
      { word: 'look forward to', zh: '期待' },
    ],
    { audio: { though: 'ms-though.mp3' } },
  );
  const r = parseAnkiText('\ufeff' + txt);
  assert.deepEqual(r.words, ['though', 'look forward to']);
  assert.equal(r.meanings.though, 'conj. 虽然');
  assert.equal(r.meanings['look forward to'], '期待');
});

test('Anki 导入：Anki 导出的纯文本（引号字段、逗号分隔、非单词行）', () => {
  const txt = [
    '#separator:comma',
    '#html:false',
    '"apple, red",苹果',
    'Banana,香蕉',
    'Banana,重复',
    '这是中文,跳过',
    'a very long phrase with many words,x',
  ].join('\n');
  const r = parseAnkiText(txt);
  assert.deepEqual(r.words, ['apple', 'banana']);
  assert.equal(r.meanings.banana, '香蕉');
  assert.equal(r.skipped, 2);
});

test('Anki 导入：识别 Anki 文本和 TSV，普通文章不算', () => {
  assert.equal(looksLikeAnki('#separator:tab\nword\tmeaning'), true);
  assert.equal(looksLikeAnki('apple\t苹果\nbanana\t香蕉\ncherry\t樱桃'), true);
  assert.equal(looksLikeAnki('This is an article.\nIt has two lines.'), false);
  assert.deepEqual(splitLine('"a""b"\tc', '\t'), ['a"b', 'c']);
  assert.equal(soundName('Look forward to!'), 'ms-look-forward-to.mp3');
  assert.equal(soundName('中文'), 'ms-word.mp3');
});
