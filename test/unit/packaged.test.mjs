import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const main = fs.readFileSync(new URL('../../electron/main.js', import.meta.url), 'utf8');
const pkg = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

test('打包后能启动：主进程不在运行时读 package.json 的 build 字段（打包后没有），APP_ID 和 build.appId 一致', () => {
  assert.doesNotMatch(main, /package\.json['"]\)\.build/);
  const m = main.match(/const APP_ID = '([^']+)'/);
  assert.ok(m, '缺 APP_ID');
  assert.equal(m[1], pkg.build.appId);
});
