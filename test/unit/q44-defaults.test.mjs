import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { DEFAULT_SETTINGS } = require('../../electron/lib/store.js');

test('Q44：提醒和全局快捷键默认关，20:30 只是示例时间', () => {
  assert.equal(DEFAULT_SETTINGS.reminderEnabled, false);
  assert.equal(DEFAULT_SETTINGS.globalHotkeysEnabled, false);
  assert.deepEqual(DEFAULT_SETTINGS.reminderTimes, ['20:30']);
});

test('Q44：关闭主窗口就是退出（没有托盘常驻、没有拦截 close 隐藏窗口）', () => {
  const src = fs.readFileSync(new URL('../../electron/main.js', import.meta.url), 'utf8');
  assert.match(
    src,
    /app\.on\('window-all-closed', \(\) => \{\n\s+if \(process\.platform !== 'darwin'\) app\.quit\(\);/,
  );
  assert.doesNotMatch(src, /new Tray\(/);
  assert.doesNotMatch(src, /win\.on\('close',[^]*?preventDefault/);
});
