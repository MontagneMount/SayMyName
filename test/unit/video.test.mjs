import { test } from 'node:test';
import assert from 'node:assert/strict';
import { require, tmpDir } from './_helpers.mjs';
import path from 'node:path';

const { videoPlan, mp4Args, prepareVideo } = require('../../electron/lib/video.js');
const { parseStreams } = require('../../electron/lib/ffmpeg.js');

test('视频播放方式：能直接播 / 转封装 / 转码 / 没有画面', () => {
  assert.equal(videoPlan({ ext: '.mp4', videoCodec: 'h264', audioCodec: 'aac' }), 'direct');
  assert.equal(videoPlan({ ext: '.webm', videoCodec: 'vp9', audioCodec: 'opus' }), 'direct');
  assert.equal(videoPlan({ ext: '.MOV', videoCodec: 'h264', audioCodec: 'aac' }), 'direct');
  assert.equal(videoPlan({ ext: '.mkv', videoCodec: 'h264', audioCodec: 'aac' }), 'remux');
  assert.equal(videoPlan({ ext: '.flv', videoCodec: 'h264', audioCodec: 'mp3' }), 'remux');
  assert.equal(videoPlan({ ext: '.mp4', videoCodec: 'hevc', audioCodec: 'aac' }), 'transcode');
  assert.equal(videoPlan({ ext: '.avi', videoCodec: 'mpeg4', audioCodec: 'mp3' }), 'transcode');
  assert.equal(videoPlan({ ext: '.mp4', videoCodec: 'h264', audioCodec: 'ac3' }), 'transcode');
  assert.equal(videoPlan({ ext: '.webm', videoCodec: 'h264', audioCodec: 'opus' }), 'remux');
  assert.equal(videoPlan({ ext: '.mp3', videoCodec: '' }), null);
});

test('ffmpeg 参数：转封装不重编码画面，转码限制 720p 并 faststart', () => {
  const r = mp4Args('in.mkv', 'out.mp4', 'remux');
  assert.deepEqual(r.slice(r.indexOf('-c:v'), r.indexOf('-c:v') + 2), ['-c:v', 'copy']);
  assert.ok(r.includes('+faststart'));
  const t = mp4Args('in.avi', 'out.mp4', 'transcode');
  assert.ok(t.includes('libx264'));
  assert.ok(t.some((x) => x.includes('min(720,ih)')));
  assert.equal(t[t.length - 1], 'out.mp4');
});

test('读媒体信息：视频 / 音频编码和字幕轨', () => {
  const err = [
    "Input #0, matroska,webm, from 'a.mkv':",
    '  Stream #0:0(eng): Video: h264 (High), yuv420p(progressive), 1280x720',
    '  Stream #0:1(eng): Audio: aac (LC), 48000 Hz, stereo, fltp',
    '  Stream #0:2(chi): Subtitle: ass',
    '  Stream #0:3(eng): Subtitle: subrip (default)',
    '  Stream #0:4: Video: mjpeg (Baseline), yuvj420p, 600x600 (attached pic)',
  ].join('\n');
  const s = parseStreams(err);
  assert.equal(s.videoCodec, 'h264');
  assert.equal(s.audioCodec, 'aac');
  assert.deepEqual(s.subtitles, [
    { index: 2, sub: 0, lang: 'chi', codec: 'ass' },
    { index: 3, sub: 1, lang: 'eng', codec: 'subrip' },
  ]);
  assert.equal(parseStreams('  Stream #0:0: Audio: mp3, 44100 Hz').videoCodec, '');
});

test('准备视频：能直接播用原文件；需要转换时调 ffmpeg，失败不影响导入', async (t) => {
  const dir = tmpDir(t);
  const calls = [];
  const run = async (args) => calls.push(args);
  assert.equal(await prepareVideo('a.mp4', { videoCodec: 'h264', audioCodec: 'aac' }, { run, outDir: dir }), 'a.mp4');
  assert.equal(calls.length, 0);
  const out = await prepareVideo(
    'a.mkv',
    { videoCodec: 'h264', audioCodec: 'aac', duration: 10 },
    { run, outDir: dir },
  );
  assert.equal(out, path.join(dir, 'video.mp4'));
  assert.equal(calls.length, 1);
  const bad = await prepareVideo(
    'a.avi',
    { videoCodec: 'mpeg4' },
    {
      run: async () => {
        throw new Error('x');
      },
      outDir: dir,
    },
  );
  assert.equal(bad, null);
  assert.equal(await prepareVideo('a.avi', { videoCodec: 'mpeg4', duration: 99999 }, { run, outDir: dir }), null);
  assert.equal(await prepareVideo('a.mp3', { videoCodec: '' }, { run, outDir: dir }), null);
});
