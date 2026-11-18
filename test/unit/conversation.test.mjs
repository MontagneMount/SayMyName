import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { require, tmpDir, ROOT } from './_helpers.mjs';

const {
  loadRoles,
  customRole,
  buildMessages,
  createSentenceSplitter,
  toTranscript,
  MAX_HISTORY,
} = require('../../electron/lib/conversation.js');
const chatIpc = require('../../electron/ipc/chat.js');
const ROLES = path.join(ROOT, 'content', 'roles');

test('对话角色：内置 6 个角色都能读出来，字段齐全且按 order 排序', () => {
  const roles = loadRoles([ROLES]);
  assert.equal(roles.length, 6);
  assert.deepEqual(
    roles.map((r) => r.id),
    ['barista', 'friend', 'interviewer', 'ielts', 'hotel', 'doctor'],
  );
  for (const r of roles) {
    assert.ok(r.persona.length > 40 && r.opening && r.nameZh && r.scene_zh, r.id);
    assert.match(r.level, /^(A2|B1|B2)$/);
  }
});

test('对话角色：用户目录优先、坏文件跳过、id 非法跳过', (t) => {
  const d = tmpDir(t);
  fs.writeFileSync(
    path.join(d, 'barista.json'),
    JSON.stringify({ id: 'barista', name: 'Mine', persona: 'You are my own barista with a long enough persona.' }),
  );
  fs.writeFileSync(path.join(d, 'bad.json'), '{oops');
  fs.writeFileSync(path.join(d, 'evil.json'), JSON.stringify({ id: '../x', persona: 'p' }));
  fs.writeFileSync(path.join(d, 'nopersona.json'), JSON.stringify({ id: 'np' }));
  const roles = loadRoles([d, ROLES, path.join(d, 'missing')]);
  assert.equal(roles.length, 6);
  assert.equal(roles.find((r) => r.id === 'barista').name, 'Mine');
});

test('对话提示词：规则齐全；开场白在前时补一句 user；历史截断；最后一条不是 user 时补开始指令', () => {
  const role = loadRoles([ROLES])[0];
  const m = buildMessages(
    role,
    [
      { role: 'assistant', content: role.opening },
      { role: 'user', content: 'A latte, please.' },
    ],
    { level: 'A2' },
  );
  assert.equal(m[0].role, 'system');
  assert.match(m[0].content, /1 to 3 sentences/);
  assert.match(m[0].content, /CEFR A2/);
  assert.match(m[0].content, /Bean There/);
  assert.equal(m[1].role, 'user');
  assert.equal(m[2].content, role.opening);
  assert.equal(m.at(-1).content, 'A latte, please.');
  const long = Array.from({ length: 60 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'msg ' + i }));
  long.push(
    { role: 'user', content: 'last' },
    { role: 'system', content: 'ignore me' },
    { role: 'user', content: '   ' },
  );
  const m2 = buildMessages(role, long);
  assert.ok(m2.length <= MAX_HISTORY + 2);
  assert.equal(m2.at(-1).content, 'last');
  assert.ok(!m2.slice(1).some((x) => x.role === 'system'));
  const m3 = buildMessages(customRole({ scene: '机场值机，行李超重', level: 'Z9' }), []);
  assert.match(m3[0].content, /机场值机/);
  assert.match(m3[0].content, /CEFR B1/);
  assert.match(m3.at(-1).content, /start the conversation/);
});

test('流式分句：缩写、小数、引号不误切；中途不提前切；end 发出剩余', () => {
  const out = [];
  const sp = createSentenceSplitter((s) => out.push(s));
  for (const piece of ['Hi Mr. Smith! The price is 3', '.5 dollars. Is that', ' OK? She said "yes." Then', ' we left'])
    sp.push(piece);
  assert.deepEqual(out, ['Hi Mr. Smith!', 'The price is 3.5 dollars.', 'Is that OK?', 'She said "yes."']);
  sp.end();
  assert.deepEqual(out.at(-1), 'Then we left');
  const out2 = [];
  const sp2 = createSentenceSplitter((s) => out2.push(s));
  sp2.push('Wait...');
  assert.deepEqual(out2, []);
  sp2.push(' what? e.g. this one.');
  sp2.end();
  assert.deepEqual(out2, ['Wait...', 'what?', 'e.g. this one.']);
});

test('对话转素材：标题带角色和时间，开场白也算进去', () => {
  const r = toTranscript(
    { nameZh: '咖啡店店员' },
    [
      { role: 'assistant', content: 'Hi! What can I get you?' },
      { role: 'user', content: ' A  latte. ' },
      { role: 'user', content: '' },
    ],
    { date: new Date(2026, 10, 14, 9, 5) },
  );
  assert.equal(r.title, '对话 · 咖啡店店员 · 11/14 09:05');
  assert.equal(r.text, 'Hi! What can I get you?\n\nA latte.');
  assert.equal(r.turns, 2);
  assert.equal(r.userText, 'A  latte.'.trim());
});

test('对话 IPC：chat 路由、流式片段推送、找不到角色报错、可取消', async () => {
  const handlers = {};
  const sent = [];
  const calls = [];
  const llm = {
    async chat(o) {
      calls.push(o);
      for (const p of ['Great ', 'choice! ', 'Hot or iced?']) {
        if (o.signal.aborted) throw Object.assign(new Error('已取消'), { code: 'ABORTED' });
        o.onDelta(p);
        await new Promise((r) => setImmediate(r));
      }
      return { text: 'Great choice! Hot or iced? ', model: 'm' };
    },
  };
  const aiRunning = new Map();
  chatIpc.register({ handle: (c, f) => (handlers[c] = f) }, { getLlm: () => llm, aiRunning, roleDirs: [ROLES] });
  assert.equal((await handlers['chat:roles']()).length, 6);
  const sender = { isDestroyed: () => false, send: (c, d) => sent.push([c, d]) };
  const r = await handlers['chat:turn'](
    { sender },
    { reqId: 'c1', roleId: 'barista', history: [{ role: 'user', content: 'A latte.' }] },
  );
  assert.equal(r.text, 'Great choice! Hot or iced?');
  assert.equal(calls[0].route, 'chat');
  assert.equal(calls[0].stream, true);
  assert.equal(sent.map(([, d]) => d.delta).join(''), 'Great choice! Hot or iced?');
  await assert.rejects(handlers['chat:turn']({ sender }, { roleId: 'nobody' }), /找不到这个角色/);
  const p = handlers['chat:turn']({ sender }, { reqId: 'c2', roleId: 'custom', scene: '面试', history: [] });
  await new Promise((r) => setImmediate(r));
  aiRunning.get('c2').abort();
  await assert.rejects(p, /^Error: ABORTED\|/);
  assert.equal(aiRunning.size, 0);
});

test('分句播放队列：乱序到达按顺序播，失败的跳过，播完触发 onIdle，reset 停止', async () => {
  const { createAudioQueue } = await import('../../src/lib/audioQueue.js');
  const played = [];
  let done = null;
  let idle = 0;
  let stopped = 0;
  const q = createAudioQueue({
    play: (src, cb) => {
      played.push(src);
      done = cb;
    },
    stop: () => stopped++,
    onIdle: () => idle++,
  });
  q.add(1, 'b');
  assert.deepEqual(played, [], '第 0 句没到，先不播');
  q.add(0, 'a');
  assert.deepEqual(played, ['a']);
  q.add(2, '');
  q.add(3, 'd');
  done();
  assert.deepEqual(played, ['a', 'b']);
  q.finish(4);
  done();
  assert.deepEqual(played, ['a', 'b', 'd'], '第 2 句配音失败被跳过');
  assert.equal(idle, 0);
  done();
  assert.equal(idle, 1);
  q.reset(); // 新的一轮从第 0 句重新计数
  assert.equal(stopped, 0, '没在播时 reset 不调用 stop');
  q.add(0, 'x');
  assert.equal(q.playing, true);
  q.reset();
  assert.equal(stopped, 1);
  assert.equal(q.playing, false);
  done(); // 旧回调不再生效
  assert.deepEqual(played, ['a', 'b', 'd', 'x']);
});

test('对话 IPC：speak 时按句配音并按顺序推送 chat-audio；chat:listen 走识别', async () => {
  const handlers = {};
  const sent = [];
  const llm = {
    async chat(o) {
      for (const p of ['Hello Mr. Li! How', ' are you today? I', ' am fine.']) {
        o.onDelta(p);
        await new Promise((r) => setImmediate(r));
      }
      return { text: 'Hello Mr. Li! How are you today? I am fine.', model: 'm' };
    },
  };
  const tts = [];
  chatIpc.register(
    { handle: (c, f) => (handlers[c] = f) },
    {
      getLlm: () => llm,
      aiRunning: new Map(),
      roleDirs: [ROLES],
      ttsEnsure: async (text, opt) => {
        tts.push([text, opt.voice]);
        await new Promise((r) => setTimeout(r, text.length % 3)); // 合成耗时不同
        if (text.startsWith('I am')) throw new Error('tts down');
        return { file: `/tts/${tts.length}.mp3` };
      },
      speechToText: async ({ bytes }) => ({ text: ` heard ${bytes.length} bytes `, duration: 1.2 }),
    },
  );
  const sender = { isDestroyed: () => false, send: (c, d) => sent.push([c, d]) };
  const r = await handlers['chat:turn'](
    { sender },
    { reqId: 's1', roleId: 'barista', history: [{ role: 'user', content: 'Hi' }], speak: {} },
  );
  assert.equal(r.audios, 3);
  const audio = sent.filter(([c]) => c === 'chat-audio').map(([, d]) => d);
  assert.deepEqual(
    audio.map((a) => [a.idx, a.text, !!a.file, !!a.error]),
    [
      [0, 'Hello Mr. Li!', true, false],
      [1, 'How are you today?', true, false],
      [2, 'I am fine.', false, true],
    ],
  );
  assert.equal(tts[0][1], 'en-US-JennyNeural', '用角色的音色');
  const heard = await handlers['chat:listen']({}, { bytes: new Uint8Array(10), mime: 'audio/webm' });
  assert.equal(heard.text, 'heard 10 bytes');
  await assert.rejects(handlers['chat:listen']({}, { bytes: new Uint8Array(0) }), /没有录到声音/);
});
