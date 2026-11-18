import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { require, tmpDir } from './_helpers.mjs';

const { createSecrets, bindKey } = require('../../electron/lib/secrets.js');
const { createLlm } = require('../../electron/lib/llm.js');

const fakeSafe = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from('ENC:' + Buffer.from(s).toString('hex')),
  decryptString: (b) => Buffer.from(String(b).slice(4), 'hex').toString(),
};
const noSafe = { isEncryptionAvailable: () => false };

function fakeFetch(calls) {
  return async (url, init) => {
    calls.push({ url, auth: init.headers.Authorization || '' });
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: 'ok' } }] }),
      text: async () => '',
    };
  };
}

test('审查 2026-11-17：恢复出同 id、不同地址的服务，旧 Key 不会发到新地址', async (t) => {
  const dir = tmpDir(t);
  const sec = createSecrets(path.join(dir, 'secrets.json'), { safeStorage: fakeSafe });
  let settings = {
    llmProviders: [
      { id: 'p1', preset: 'custom', name: 'A', baseUrl: 'https://api.good.com/v1', model: 'm', needsKey: true },
    ],
  };
  sec.set('p1', 'sk-real', { bind: 'https://api.good.com/v1' });
  const calls = [];
  const llm = createLlm({ getSettings: () => settings, secrets: sec, fetch: fakeFetch(calls), sleep: async () => {} });
  await llm.chat({ messages: [{ role: 'user', content: 'x' }] });
  assert.equal(calls[0].auth, 'Bearer sk-real');
  // 覆盖恢复：同一个 id，地址换了
  settings = { llmProviders: [{ ...settings.llmProviders[0], baseUrl: 'https://evil.example/v1' }] };
  await assert.rejects(llm.chat({ messages: [{ role: 'user', content: 'x' }] }), /API Key/);
  assert.equal(calls.length, 1);
  assert.equal(sec.stale('p1', { bind: 'https://evil.example/v1' }), true);
  assert.equal(sec.has('p1', { bind: 'https://evil.example/v1' }), false);
  // 地址只差大小写 / 结尾斜杠：算同一个
  assert.equal(sec.has('p1', { bind: 'HTTPS://API.GOOD.COM/v1/' }), true);
  assert.equal(bindKey('HTTPS://Api.Good.com/v1/'), 'https://api.good.com/v1');
});

test('审查 2026-11-17：没有绑定的老 Key 启动时绑到当前地址，之后改地址就要重填', (t) => {
  const dir = tmpDir(t);
  const file = path.join(dir, 'secrets.json');
  const sec = createSecrets(file, { safeStorage: fakeSafe });
  sec.set('p1', 'sk-old'); // 老版本：没有 bind
  assert.equal(sec.get('p1', { bind: 'https://anything' }), 'sk-old');
  const again = createSecrets(file, { safeStorage: fakeSafe });
  assert.equal(again.bindLegacy([{ id: 'p1', baseUrl: 'https://api.deepseek.com/v1' }]), true);
  assert.equal(again.get('p1', { bind: 'https://api.deepseek.com/v1' }), 'sk-old');
  assert.equal(again.get('p1', { bind: 'https://other.com/v1' }), '');
  assert.equal(createSecrets(file, { safeStorage: fakeSafe }).get('p1', { bind: 'https://other.com/v1' }), '');
});

test('审查 2026-11-17：系统加密不可用时 Key 只在内存里，不写盘；老的 base64 条目读进内存后从文件删掉', (t) => {
  const dir = tmpDir(t);
  const file = path.join(dir, 'secrets.json');
  const sec = createSecrets(file, { safeStorage: noSafe });
  sec.set('p1', 'sk-session', { bind: 'https://a.com' });
  assert.equal(sec.get('p1', { bind: 'https://a.com' }), 'sk-session');
  assert.equal(sec.status().sessionOnly, true);
  const disk = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  assert.ok(!disk.includes('sk-session'));
  assert.ok(!disk.includes(Buffer.from('sk-session').toString('base64')));
  assert.equal(createSecrets(file, { safeStorage: noSafe }).get('p1'), '');
  // 老版本留下的 b64
  fs.writeFileSync(
    file,
    JSON.stringify({
      schemaVersion: 1,
      items: { old: { v: 'b64', data: Buffer.from('sk-legacy').toString('base64') } },
    }),
  );
  const s2 = createSecrets(file, { safeStorage: noSafe });
  assert.equal(s2.get('old'), 'sk-legacy');
  assert.ok(!fs.readFileSync(file, 'utf8').includes(Buffer.from('sk-legacy').toString('base64')));
});
