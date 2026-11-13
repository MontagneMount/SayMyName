/**
 * 2.5.2 原视频画面同步播放：决定视频怎么给界面播
 * videoPlan({ ext, videoCodec, audioCodec }) →
 *   'direct'    Chromium 能直接播（mp4 / m4v / mov / webm 里是 H.264 / VP8 / VP9 / AV1 + AAC / MP3 / Opus / Vorbis）
 *   'remux'     编码能播、只是容器不行（mkv / flv / avi 等里是 H.264 + AAC / MP3）：转封装成 mp4，很快
 *   'transcode' 编码不能播（HEVC、MPEG-4 Part 2、WMV 等）：转码成 ≤720p 的 H.264 mp4，比较慢
 *   null        没有画面
 */
const path = require('path');

const OK_VIDEO = ['h264', 'vp8', 'vp9', 'av1'];
const OK_AUDIO = ['aac', 'mp3', 'opus', 'vorbis'];
const MP4_LIKE = ['.mp4', '.m4v', '.mov'];
const WEBM = ['.webm'];

function videoPlan({ ext = '', videoCodec = '', audioCodec = '' } = {}) {
  const v = String(videoCodec || '').toLowerCase();
  const a = String(audioCodec || '').toLowerCase();
  const e = String(ext || '').toLowerCase();
  if (!v) return null;
  const vOk = OK_VIDEO.includes(v);
  const aOk = !a || OK_AUDIO.includes(a);
  if (vOk && aOk) {
    if (WEBM.includes(e) && ['vp8', 'vp9', 'av1'].includes(v)) return 'direct';
    if (MP4_LIKE.includes(e) && ['h264', 'av1'].includes(v)) return 'direct';
    if (v === 'h264' || v === 'av1') return 'remux';
  }
  return 'transcode';
}

/** ffmpeg 参数：转封装 / 转码成 mp4（faststart 方便边下边播和精确跳转） */
function mp4Args(input, output, plan) {
  const head = ['-y', '-hide_banner', '-i', input, '-map', '0:v:0', '-map', '0:a:0?'];
  const tail = ['-movflags', '+faststart', output];
  if (plan === 'remux') return [...head, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', ...tail];
  return [
    ...head,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '26',
    '-vf',
    "scale=-2:'min(720,ih)'",
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '160k',
    ...tail,
  ];
}

/** 准备好给界面播的视频文件，返回路径；失败或没有画面返回 null（不影响导入，只是没有画面） */
async function prepareVideo(file, info, { run, outDir, onProgress = () => {}, maxTranscodeSec = 3600 } = {}) {
  const plan = videoPlan({ ext: path.extname(file), videoCodec: info.videoCodec, audioCodec: info.audioCodec });
  if (!plan) return null;
  if (plan === 'direct') return file;
  if (plan === 'transcode' && info.duration && info.duration > maxTranscodeSec) return null;
  const out = path.join(outDir, 'video.mp4');
  onProgress({
    phase: 'video',
    percent: 22,
    message: plan === 'remux' ? '转封装视频（mp4）' : '转码视频（≤720p，较慢）',
  });
  try {
    await run(mp4Args(file, out, plan), { timeout: Math.max(120000, (info.duration || 60) * 4000) });
    return out;
  } catch (_) {
    return null;
  }
}

module.exports = { videoPlan, mp4Args, prepareVideo };
