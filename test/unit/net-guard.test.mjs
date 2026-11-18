import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { isPrivateIp, isPrivateHostname, assertPublicHost, checkPublicUrl } = require('../../electron/lib/netGuard.js');
const { parseProtocolUrl, buildProtocolUrl } = require('../../electron/lib/protocol.js');

test('审查：内网 / 本机 / 保留地址都认出来', () => {
  for (const ip of [
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '::1',
    'fd00::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '[::1]',
  ])
    assert.equal(isPrivateIp(ip), true, ip);
  for (const ip of ['8.8.8.8', '172.32.0.1', '1.1.1.1', '2606:4700::1111']) assert.equal(isPrivateIp(ip), false, ip);
  assert.equal(isPrivateHostname('foo.localhost'), true);
  assert.equal(isPrivateHostname('printer.local'), true);
  assert.equal(isPrivateHostname('www.youtube.com'), false);
});

test('审查：协议链接里的 IPv6 / 十进制 IP 写法也挡住', () => {
  assert.equal(parseProtocolUrl(buildProtocolUrl({ url: 'http://[::1]/x' })), null);
  assert.equal(parseProtocolUrl(buildProtocolUrl({ url: 'http://2130706433/x' })), null); // = 127.0.0.1
  assert.equal(parseProtocolUrl(buildProtocolUrl({ url: 'http://0x7f.1/x' })), null);
  assert.ok(parseProtocolUrl(buildProtocolUrl({ url: 'https://www.youtube.com/watch?v=abc' })));
});

test('审查：域名解析到内网时拒绝', async () => {
  const lookup = async (h) =>
    h === 'evil.example' ? [{ address: '192.168.0.5', family: 4 }] : [{ address: '93.184.216.34', family: 4 }];
  await assert.rejects(assertPublicHost('evil.example', { lookup }), /内网/);
  assert.deepEqual(await assertPublicHost('good.example', { lookup }), ['93.184.216.34']);
  const mixed = async () => [{ address: '93.184.216.34' }, { address: '127.0.0.1' }];
  await assert.rejects(assertPublicHost('mixed.example', { lookup: mixed }), /内网/);
});

test('审查：跳转到内网时拒绝，正常跳转返回最终地址', async () => {
  const lookup = async (h) => [{ address: h === 'intra.example' ? '10.0.0.8' : '93.184.216.34' }];
  const res = (status, loc) => ({ status, headers: { get: (k) => (k === 'location' ? loc : null) }, body: null });
  const fetchImpl = async (u) => {
    if (u.startsWith('https://short.example/')) return res(302, 'https://www.example.com/video');
    if (u.startsWith('https://www.example.com/')) return res(200);
    if (u.startsWith('https://bounce.example/')) return res(301, 'http://intra.example/admin');
    if (u.startsWith('https://loopy.example/')) return res(302, '/again');
    return res(200);
  };
  assert.equal(await checkPublicUrl('https://short.example/a', { fetchImpl, lookup }), 'https://www.example.com/video');
  await assert.rejects(checkPublicUrl('https://bounce.example/a', { fetchImpl, lookup }), /内网/);
  await assert.rejects(checkPublicUrl('https://loopy.example/a', { fetchImpl, lookup }), /跳转次数太多/);
  await assert.rejects(checkPublicUrl('http://127.0.0.1/', { fetchImpl, lookup }), /本机或内网/);
});

test('审查：main.js 对插件来的链接在下载前做检查', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../../electron/main.js', import.meta.url), 'utf8');
  assert.match(src, /protocolUrls\.add\(req\.url\)/);
  assert.match(src, /await checkPublicUrl\(urlStr\)/);
});
