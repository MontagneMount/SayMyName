import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

export const require = createRequire(import.meta.url);
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const FIX = path.join(ROOT, 'test', 'fixtures');

/** 每个测试用独立临时目录，结束后删除 */
export function tmpDir(t, name = 'ms-test') {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), name + '-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
}

export function fakeDirs(base) {
  const dirs = {
    base,
    media: path.join(base, 'media'),
    rec: path.join(base, 'recordings'),
    tts: path.join(base, 'tts'),
    export: path.join(base, 'exports'),
  };
  for (const k of ['media', 'rec', 'tts', 'export']) fs.mkdirSync(dirs[k], { recursive: true });
  return dirs;
}

export const SETTINGS = { wpm: 150, gap: 0.35 };

/** ffmpeg 不可用（比如没跑 ffmpeg-static 的安装脚本）时跳过相关用例 */
export function ffmpegAvailable() {
  try {
    const ff = require('../../electron/lib/ffmpeg.js');
    const p = ff.ffmpegPath();
    return !!p && fs.existsSync(p);
  } catch (_) {
    return false;
  }
}
