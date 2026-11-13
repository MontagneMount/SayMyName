import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { parseClock, parseRange, fmtClock, clipSegments, clipCues } = require('../../electron/lib/clip.js');

test('parseClock：5:30、05:30、1:02:03、秒数、小数', () => {
  assert.equal(parseClock('5:30'), 330);
  assert.equal(parseClock('05:30'), 330);
  assert.equal(parseClock('1:02:03'), 3723);
  assert.equal(parseClock('90'), 90);
  assert.equal(parseClock('1:02.5'), 62.5);
  assert.equal(parseClock('1:75'), null);
  assert.equal(parseClock('abc'), null);
  assert.equal(parseClock(''), null);
});

test('parseRange：各种分隔符，空返回 null，非法抛错', () => {
  assert.deepEqual(parseRange('05:30-08:00'), { start: 330, end: 480 });
  assert.deepEqual(parseRange('5:30 ~ 8:00'), { start: 330, end: 480 });
  assert.deepEqual(parseRange('1:00到1:30'), { start: 60, end: 90 });
  assert.equal(parseRange('  '), null);
  assert.throws(() => parseRange('8:00-5:30'));
  assert.throws(() => parseRange('5:30'));
  assert.throws(() => parseRange('x-y'));
  assert.equal(fmtClock(3723), '1:02:03');
  assert.equal(fmtClock(330), '5:30');
});

test('clipSegments：按句子中点筛选、时间平移、重新编号、去掉评分字段', () => {
  const segs = [
    { id: 'a', text: 'One.', start: 0, end: 2 },
    { id: 'b', text: 'Two.', start: 2, end: 4.5, zh: '二', score: 80 },
    { id: 'c', text: 'Three.', start: 4.5, end: 7 },
    { id: 'd', text: 'Four.', start: 7, end: 9.8 },
    { id: 'e', text: 'No timing.' },
  ];
  const r = clipSegments(segs, 2.5, 9);
  assert.deepEqual(
    r.map((x) => x.text),
    ['Two.', 'Three.', 'Four.'],
  );
  assert.deepEqual(
    r.map((x) => x.id),
    ['s1', 's2', 's3'],
  );
  assert.equal(r[0].start, 0);
  assert.equal(r[0].end, 2);
  assert.equal(r[1].start, 2);
  assert.equal(r[2].end, 6.5, '夹在片段时长内');
  assert.equal(r[0].zh, '二');
  assert.equal(r[0].score, undefined);
});

test('clipCues：重叠的字幕保留并平移', () => {
  const r = clipCues(
    [
      { start: 0, end: 3, text: 'a' },
      { start: 3, end: 6, text: 'b' },
      { start: 10, end: 12, text: 'c' },
    ],
    4,
    9,
  );
  assert.deepEqual(r, [{ start: 0, end: 2, text: 'b' }]);
});
