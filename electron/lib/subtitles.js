/**
 * 2.5.1 带字幕的本地视频：优先用同名的外挂字幕（.srt / .vtt，也认 name.en.srt 这种），
 * 其次用视频里内嵌的英文字幕轨（文本字幕：subrip / ass / mov_text / webvtt），找到就跳过语音识别。
 */
const fs = require('fs');
const path = require('path');

const TEXT_SUBS = ['subrip', 'srt', 'ass', 'ssa', 'mov_text', 'webvtt', 'text'];
const EN = ['en', 'eng', 'english'];

/** 同目录下的外挂字幕：name.srt / name.vtt / name.en.srt / name.eng.vtt / name.English.srt；按英文优先 */
function findSidecar(file, list = null) {
  const dir = path.dirname(file);
  const base = path.basename(file, path.extname(file)).toLowerCase();
  let names;
  try {
    names = list || fs.readdirSync(dir);
  } catch (_) {
    return null;
  }
  const hits = names
    .filter((n) => /\.(srt|vtt)$/i.test(n))
    .map((n) => {
      const stem = n.replace(/\.(srt|vtt)$/i, '').toLowerCase();
      if (stem === base) return { n, rank: 1 };
      if (!stem.startsWith(base + '.')) return null;
      const tag = stem.slice(base.length + 1);
      if (EN.includes(tag) || /^en[-_]/.test(tag)) return { n, rank: 0 };
      return null; // 别的语言的字幕不用
    })
    .filter(Boolean)
    .sort((a, b) => a.rank - b.rank);
  return hits.length ? path.join(dir, hits[0].n) : null;
}

/** 内嵌字幕轨：英文文本字幕优先；没有标语言的只有一条时也用；图形字幕（PGS / DVB）不能用 */
function pickEmbedded(subtitles = []) {
  const text = subtitles.filter((s) => TEXT_SUBS.includes(s.codec));
  const en = text.find((s) => EN.includes(s.lang));
  if (en) return en;
  const unlabeled = text.filter((s) => !s.lang || s.lang === 'und');
  if (unlabeled.length === 1 && text.length === 1) return unlabeled[0];
  return null;
}

/** ffmpeg 参数：把第 k 条字幕轨抽成 srt */
function extractArgs(input, sub, output) {
  return ['-y', '-hide_banner', '-i', input, '-map', `0:s:${sub}`, '-f', 'srt', output];
}

module.exports = { findSidecar, pickEmbedded, extractArgs, TEXT_SUBS };
