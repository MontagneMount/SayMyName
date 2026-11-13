import test from 'node:test';
import assert from 'node:assert/strict';
import { readingVars, labelButton, READING_SIZES } from '../../src/lib/a11y.js';

test('2.6.3 阅读区变量：5 档字号、越界夹紧、未知值回落默认', () => {
  assert.equal(readingVars({})['--reading-size'], '15px');
  assert.equal(readingVars({ readingSize: 5 })['--reading-size'], `${READING_SIZES[4]}px`);
  assert.equal(readingVars({ readingSize: 99 })['--reading-size'], `${READING_SIZES[4]}px`);
  assert.equal(readingVars({ readingSize: -3 })['--reading-size'], `${READING_SIZES[0]}px`);
  assert.equal(readingVars({ readingLeading: 'loose' })['--reading-line'], '2.1');
  assert.equal(readingVars({ readingLeading: 'x' })['--reading-line'], '1.55');
  assert.match(readingVars({ readingFont: 'dyslexic' })['--reading-font'], /OpenDyslexic/);
  assert.equal(readingVars({ readingFont: 'nope' })['--reading-font'], 'inherit');
});

test('2.6.3 纯图标按钮补 aria-label；有文字或已有标签的不动', () => {
  const mk = (title, text, label) => {
    const attrs = { title, ...(label ? { 'aria-label': label } : {}) };
    return { textContent: text, getAttribute: (k) => attrs[k] ?? null, setAttribute: (k, v) => (attrs[k] = v), attrs };
  };
  const icon = mk('播放这一句', '');
  assert.equal(labelButton(icon), true);
  assert.equal(icon.attrs['aria-label'], '播放这一句');
  assert.equal(labelButton(mk('导入', '导入文件')), false);
  assert.equal(labelButton(mk('设置', '', '已有')), false);
  assert.equal(labelButton(mk(null, '')), false);
});
