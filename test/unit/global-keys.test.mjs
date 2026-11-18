import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { normalizeAccel, resolveGlobal, registerAll, DEFAULT_GLOBAL } = require('../../electron/lib/globalKeys.js');

test('normalizeAccel：大小写、别名、修饰键排序；单键和只有修饰键的拒绝', () => {
  assert.equal(normalizeAccel('ctrl + alt + space'), 'Ctrl+Alt+Space');
  assert.equal(normalizeAccel('Alt+Ctrl+→'), 'Ctrl+Alt+Right');
  assert.equal(normalizeAccel('ctrl+shift+f5'), 'Ctrl+Shift+F5');
  assert.equal(normalizeAccel('ctrl+r'), 'Ctrl+R');
  assert.equal(normalizeAccel('R'), null);
  assert.equal(normalizeAccel('Ctrl+Alt'), null);
  assert.equal(normalizeAccel('Ctrl+Banana'), null);
  assert.equal(normalizeAccel(''), null);
});

test('resolveGlobal：默认值、用户覆盖、非法和重复的丢掉', () => {
  assert.equal(Object.keys(resolveGlobal({})).length, Object.keys(DEFAULT_GLOBAL).length);
  const r = resolveGlobal({ play: 'ctrl+alt+p', next: 'Ctrl+Alt+P', prev: 'x' });
  assert.equal(r.play, 'Ctrl+Alt+P');
  assert.equal(r.next, undefined, '和 play 重复');
  assert.equal(r.prev, undefined, '非法');
  assert.equal(r.record, 'Ctrl+Alt+R');
});

test('registerAll：报告注册失败（被占用）的组合，触发时回调对应动作', () => {
  const handlers = {};
  const gs = {
    unregisterAll() {},
    register(a, fn) {
      if (a === 'Ctrl+Alt+R') return false;
      handlers[a] = fn;
      return true;
    },
  };
  const hit = [];
  const r = registerAll(gs, resolveGlobal({}), (a) => hit.push(a));
  assert.deepEqual(
    r.failed.map((x) => x.action),
    ['record'],
  );
  handlers['Ctrl+Alt+Space']();
  assert.deepEqual(hit, ['play']);
});
