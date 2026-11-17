import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { parseProtocolUrl, protocolArg, buildProtocolUrl } = require('../../electron/lib/protocol.js');

test('3.3 协议链接：正常解析整段和片段', () => {
  const u = 'https://www.bilibili.com/video/BV1xx411c7mD?p=2';
  assert.deepEqual(parseProtocolUrl(buildProtocolUrl({ url: u })), { url: u, start: null, end: null, range: '' });
  const r = parseProtocolUrl(buildProtocolUrl({ url: 'https://www.youtube.com/watch?v=abc', start: 61.7, end: 121.2 }));
  assert.equal(r.range, '61-122');
  assert.equal(r.url, 'https://www.youtube.com/watch?v=abc');
  assert.ok(parseProtocolUrl('mshadow:import?url=' + encodeURIComponent(u)));
  assert.ok(parseProtocolUrl('MSHADOW://IMPORT/?url=' + encodeURIComponent(u)));
});

test('3.3 协议链接：恶意或不合法的参数一律拒绝', () => {
  const bad = [
    '',
    'https://example.com',
    'mshadow://delete?url=https://a.com',
    'mshadow://import',
    'mshadow://import?url=javascript:alert(1)',
    'mshadow://import?url=file:///C:/Windows/win.ini',
    'mshadow://import?url=' + encodeURIComponent('http://127.0.0.1:8080/x'),
    'mshadow://import?url=' + encodeURIComponent('http://192.168.1.1/'),
    'mshadow://import?url=' + encodeURIComponent('http://localhost/'),
    'mshadow://import?url=' + encodeURIComponent('http://user:pw@a.com/'),
    'mshadow://import?url=https://a.com&start=10',
    'mshadow://import?url=https://a.com&start=10&end=10.5',
    'mshadow://import?url=https://a.com&start=-5&end=10',
    'mshadow://import?url=https://a.com&start=1e3&end=2000',
    'mshadow://import?url=https://a.com&start=0&end=999999',
    'mshadow://import?url=https://a.com&start=abc&end=10',
    'mshadow://import?url=https://a.com/' + 'x'.repeat(5000),
  ];
  for (const b of bad) assert.equal(parseProtocolUrl(b), null, b);
});

test('3.3 从命令行参数里找协议链接', () => {
  assert.equal(protocolArg(['C:/app.exe', '--flag', 'mshadow://import?url=x']), 'mshadow://import?url=x');
  assert.equal(protocolArg(['C:/app.exe', 'a.mspack']), null);
  assert.equal(protocolArg(undefined), null);
});

test('3.3 插件拼的链接桌面端能解析，片段和桌面端规则一致', () => {
  const { buildUrl } = require('../../extension/background.js');
  const u = 'https://www.youtube.com/watch?v=abc&t=30';
  assert.equal(buildUrl(u, 30.4, 90.2), buildProtocolUrl({ url: u, start: 30.4, end: 90.2 }));
  assert.equal(parseProtocolUrl(buildUrl(u, 30.4, 90.2)).range, '30-91');
  assert.equal(parseProtocolUrl(buildUrl(u)).range, '');
  const m = JSON.parse(
    require('node:fs').readFileSync(new URL('../../extension/manifest.json', import.meta.url), 'utf8'),
  );
  assert.equal(m.manifest_version, 3);
  assert.deepEqual(m.permissions.sort(), ['activeTab', 'contextMenus', 'scripting']);
});
