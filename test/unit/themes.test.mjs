import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { contrast, resolveTheme } from '../../src/lib/theme.js';

const css = fs.readFileSync(new URL('../../src/styles.css', import.meta.url), 'utf8');
function varsOf(selectorRe) {
  const out = {};
  const re = new RegExp(selectorRe + '\\s*\\{([^}]*)\\}', 'g');
  let m;
  while ((m = re.exec(css))) for (const d of m[1].matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})/g)) out[d[1]] = d[2];
  return out;
}
const light = varsOf(':root');
const dark = varsOf('html\\[data-theme="dark"\\]');

test('护眼和高对比：文字、强调色在各种背景上都达到 WCAG AA（4.5:1）', () => {
  for (const name of ['sepia', 'contrast']) {
    const v = { ...light, ...varsOf(`html\\[data-theme="${name}"\\]`) };
    for (const ink of ['ink', 'ink-2', 'ink-3', 'accent', 'red', 'green', 'amber'])
      for (const bg of ['bg', 'panel', 'panel-2'])
        assert.ok(contrast(v[ink], v[bg]) >= 4.5, `${name} ${ink} on ${bg}: ${contrast(v[ink], v[bg]).toFixed(2)}`);
    assert.ok(contrast(v['on-accent'], v.accent) >= 4.5, `${name} on-accent`);
  }
});

test('主题色（蓝 / 紫）在白天和夜晚模式下都达标', () => {
  for (const a of ['blue', 'purple']) {
    const l = { ...light, ...varsOf(`html\\[data-theme="light"\\]\\[data-accent="${a}"\\]`) };
    const d = { ...light, ...dark, ...varsOf(`html\\[data-theme="dark"\\]\\[data-accent="${a}"\\]`) };
    for (const [name, v] of [
      ['light', l],
      ['dark', d],
    ]) {
      for (const bg of ['bg', 'panel', 'panel-2'])
        assert.ok(
          contrast(v.accent, v[bg]) >= 4.5,
          `${a}/${name} accent on ${bg}: ${contrast(v.accent, v[bg]).toFixed(2)}`,
        );
      assert.ok(contrast(v['on-accent'], v.accent) >= 4.5, `${a}/${name} on-accent`);
    }
  }
});

test('resolveTheme：跟随系统只在白天 / 夜晚之间切，未知主题回落白天', () => {
  assert.equal(resolveTheme({ themeFollowSystem: true, theme: 'sepia' }, true), 'dark');
  assert.equal(resolveTheme({ themeFollowSystem: true }, false), 'light');
  assert.equal(resolveTheme({ theme: 'sepia' }), 'sepia');
  assert.equal(resolveTheme({ theme: 'weird' }), 'light');
});
