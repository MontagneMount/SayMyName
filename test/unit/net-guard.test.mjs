import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  isPrivateIp,
  isPrivateHostname,
  assertPublicHost,
  checkPublicUrl,
  LinkCheckIncomplete,
} = require('../../electron/lib/netGuard.js');
const { createGuardFetch } = require('../../electron/lib/guardFetch.js');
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
  assert.match(src, /await checkPublicUrl\(urlStr, \{ fetchImpl: guardFetchFor\(settingsWithCache\(\)\.proxy\) \}\)/);
});

test('Q86：连不上 / 解析失败 → 「链接检查未完成」（不再静默放行）；内网地址仍直接拒绝', async () => {
  const lookup = async () => [{ address: '93.184.216.34' }];
  const down = async () => {
    throw Object.assign(new Error('fetch failed'), { code: 'ECONNREFUSED' });
  };
  await assert.rejects(checkPublicUrl('https://down.example/a', { fetchImpl: down, lookup }), (e) => {
    assert.ok(e instanceof LinkCheckIncomplete);
    assert.equal(e.code, 'LINK_CHECK_INCOMPLETE');
    assert.match(e.message, /^链接检查未完成：ECONNREFUSED/);
    return true;
  });
  const noDns = async () => {
    throw Object.assign(new Error('x'), { code: 'ENOTFOUND' });
  };
  await assert.rejects(assertPublicHost('nodns.example', { lookup: noDns }), /链接检查未完成：ENOTFOUND/);
  // 内网：不是「未完成」，是直接拒绝
  const priv = async () => [{ address: '10.1.2.3' }];
  await assert.rejects(checkPublicUrl('https://priv.example/', { fetchImpl: down, lookup: priv }), (e) => {
    assert.ok(!(e instanceof LinkCheckIncomplete));
    assert.match(e.message, /内网/);
    return true;
  });
});

test('Q86：检查请求和下载用同一份代理设置（有代理按代理，没有就直连）', async () => {
  const mk = () => {
    const calls = { proxy: [], part: [], reqs: [] };
    const electron = {
      session: {
        fromPartition: (n) => {
          calls.part.push(n);
          return { setProxy: async (c) => calls.proxy.push(c) };
        },
      },
      net: {
        request: (o) => {
          calls.reqs.push(o);
          const h = {};
          const r = {
            on: (ev, fn) => ((h[ev] = fn), r),
            end: () => setTimeout(() => h.redirect(302, 'GET', 'https://b.example/x', {}), 0),
            abort() {},
          };
          return r;
        },
      },
    };
    return { electron, calls };
  };
  const a = mk();
  const res = await createGuardFetch({ electron: a.electron, proxy: 'socks5://127.0.0.1:1080' })('https://a.example/');
  assert.deepEqual(a.calls.proxy, [{ proxyRules: 'socks5://127.0.0.1:1080' }]);
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('Location'), 'https://b.example/x');
  assert.equal(a.calls.reqs[0].redirect, 'manual');
  const b = mk();
  await createGuardFetch({ electron: b.electron, proxy: '' })('https://a.example/');
  assert.deepEqual(b.calls.proxy, [{ mode: 'direct' }]);
  assert.notEqual(a.calls.part[0], b.calls.part[0]);
  // 超时信号 → 拒绝
  const c = mk();
  c.electron.net.request = () => {
    const r = { on: () => r, end() {}, abort() {} };
    return r;
  };
  const ctrl = new AbortController();
  const p = createGuardFetch({ electron: c.electron })('https://a.example/', { signal: ctrl.signal });
  setTimeout(() => ctrl.abort(), 5);
  await assert.rejects(p, /超时/);
});
