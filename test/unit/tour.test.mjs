import test from 'node:test';
import assert from 'node:assert/strict';
import { TOUR_STEPS, placeCard, nextAvailable } from '../../src/lib/tour.js';

test('2.6.5 引导步骤：6 步，覆盖导入→播放→跟读→评分卡→听写→生词本，目标都是 data-tour 名', () => {
  assert.equal(TOUR_STEPS.length, 6);
  assert.deepEqual(
    TOUR_STEPS.map((s) => s.target),
    ['import', 'play', 'shadow', 'score', 'tab-spelling', 'tab-vocab'],
  );
  for (const s of TOUR_STEPS) assert.ok(s.title && s.body.length > 20);
});

test('2.6.5 卡片位置：下方放得下放下方，否则放上方；不超出窗口左右', () => {
  const view = { width: 1000, height: 700 };
  const card = { width: 320, height: 160 };
  assert.deepEqual(placeCard({ top: 100, bottom: 140, left: 50 }, card, view), { top: 152, left: 50, side: 'below' });
  const up = placeCard({ top: 600, bottom: 640, left: 900 }, card, view);
  assert.equal(up.side, 'above');
  assert.equal(up.top, 600 - 12 - 160);
  assert.equal(up.left, 1000 - 320 - 12);
});

test('2.6.5 跳过页面上不存在的步骤', () => {
  const has = new Set(['import', 'tab-spelling']);
  const ex = (t) => has.has(t);
  assert.equal(nextAvailable(TOUR_STEPS, 0, 1, ex), 0);
  assert.equal(nextAvailable(TOUR_STEPS, 1, 1, ex), 4);
  assert.equal(nextAvailable(TOUR_STEPS, 3, -1, ex), 0);
  assert.equal(nextAvailable(TOUR_STEPS, 5, 1, ex), -1);
});
