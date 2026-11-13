import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { require, tmpDir, fakeDirs } from './_helpers.mjs';

const { planRemoval, removeDocFiles, safeId } = require('../../electron/lib/cleanup.js');

test('删除素材：不安全的 id 不会生成任何删除目标', (t) => {
  const dirs = fakeDirs(tmpDir(t));
  for (const id of ['', '..', '../x', 'a/b', 'a\\b', null]) {
    assert.equal(safeId(id), null);
    assert.deepEqual(planRemoval(dirs, { id }), []);
  }
});

test('删除素材：清理 media / recordings 和独占的 tts，保留共用的 tts 和其它素材', async (t) => {
  const dirs = fakeDirs(tmpDir(t));
  const mk = (p) => {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, 'x');
    return p;
  };
  mk(path.join(dirs.media, 'd_a', 'audio.wav'));
  mk(path.join(dirs.rec, 'd_a', 's1-1.wav'));
  mk(path.join(dirs.media, 'd_b', 'audio.wav'));
  const own = mk(path.join(dirs.tts, 'own.mp3'));
  const shared = mk(path.join(dirs.tts, 'shared.mp3'));
  const outside = mk(path.join(dirs.base, 'outside.mp3'));

  const docA = { id: 'd_a', segments: [{ ttsFile: own }, { ttsFile: shared }, { ttsFile: outside }] };
  const docB = { id: 'd_b', segments: [{ ttsFile: shared }] };
  const removed = await removeDocFiles(dirs, docA, [docB]);

  assert.equal(fs.existsSync(path.join(dirs.media, 'd_a')), false);
  assert.equal(fs.existsSync(path.join(dirs.rec, 'd_a')), false);
  assert.equal(fs.existsSync(own), false);
  assert.equal(fs.existsSync(shared), true, '其它素材还在用的 tts 不能删');
  assert.equal(fs.existsSync(outside), true, 'tts 目录以外的文件不能删');
  assert.equal(fs.existsSync(path.join(dirs.media, 'd_b')), true);
  assert.equal(removed.length, 3);
});

test('删除素材：目录不存在时不报错', async (t) => {
  const dirs = fakeDirs(tmpDir(t));
  assert.deepEqual(await removeDocFiles(dirs, { id: 'd_none', segments: [] }, []), []);
});
