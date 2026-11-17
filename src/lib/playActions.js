/** 播放动作：句子朗读（TTS）/ 原声片段 */
import { useStore } from '../store.js';
import * as player from './player.js';
import { voiceForSeg } from './roleplay.js';
import { getPlatform, platformName } from '../platform/index.js';
import * as webSpeech from './webSpeech.js';
import { voiceForDoc } from './learnLang.js';

const api = getPlatform();

/** 统一入口：按当前音色设置决定播 TTS 还是素材原声 */
export function playSeg(index, opts = {}) {
  const st = useStore.getState();
  const s = st.settings || {};
  const voice = opts.voice || (st.doc && st.doc.lang ? voiceForDoc(st.doc, s) : s.voice);
  if (voice === 'original' && st.doc && st.doc.playbackPath) return playSegOriginal(index, opts);
  return playSegTts(index, opts);
}

export async function playSegTts(index, opts = {}) {
  const st = useStore.getState();
  const doc = st.doc;
  if (!doc || !doc.segments[index]) return;
  const seg = doc.segments[index];
  const rate = opts.rate || st.settings.rate;
  // 3.2 网页版：用浏览器自带的语音合成朗读（不生成音频文件）
  if (platformName() === 'web') {
    player.stop();
    const lang = doc.lang || 'en';
    const voice = opts.voice || (st.settings || {})[webSpeech.webVoiceKey(lang)] || '';
    webSpeech.speak(seg.text, { lang, rate, voice, onEnd: opts.onEnd || null });
    return;
  }
  // 3.6：日语等素材用该语言的音色（jaVoice），英语素材不变
  const base = doc.lang ? voiceForDoc(doc, st.settings) : st.settings.voice === 'original' ? st.settings.lastVoice : st.settings.voice;
  // 1.1.3 对话素材按说话人分配音色（手动试听某个音色时 opts.voice 优先）
  const voice = opts.voice || voiceForSeg(doc, seg, base) || base;
  if (voice === 'original') return playSegOriginal(index, opts);
  try {
    const r = await st.ensureSegTts(seg, { rate, voice });
    // 已经切到别的页面就别再响了，避免「切到背生词却播着跟读篇」
    if (useStore.getState().view !== 'study') return;
    if (r && r.original) return playSegOriginal(index, opts);
    player.play({
      src: api.mediaUrl(r.file),
      start: 0,
      rate: 1, // 语速已经烘焙进音频
      onEnd: opts.onEnd || null,
      onError: () => st.notify('音频播放失败，请重试', 'error'),
    });
  } catch (e) {
    st.notify(e.message || '配音生成失败（检查网络）', 'error');
    if (opts.onEnd) opts.onEnd();
  }
}

export function playSegOriginal(index, opts = {}) {
  const st = useStore.getState();
  const doc = st.doc;
  if (!doc || !doc.playbackPath) {
    st.notify('这个素材是纯文本，没有原声音频', 'error');
    if (opts.onEnd) opts.onEnd();
    return;
  }
  const seg = doc.segments[index];
  if (!seg) return;
  // 2.5.2 学习页挂着原视频时用视频元素播（画面和声音一起），否则播抽出来的音轨
  const vsrc = doc.videoPath ? api.mediaUrl(doc.videoPath) : '';
  player.play({
    src: vsrc && player.hasVideo(vsrc) ? vsrc : api.mediaUrl(doc.playbackPath),
    start: seg.start,
    end: seg.end,
    rate: opts.rate || st.playbackRate || 1,
    onEnd: opts.onEnd || null,
  });
}

/** 2.1.4 叠加播放用：这一句原声（或配音）的地址和起止时间 */
export async function refSource(index) {
  const st = useStore.getState();
  const doc = st.doc;
  const seg = doc && doc.segments[index];
  if (!seg) throw new Error('没有这一句');
  const s = st.settings || {};
  const voice = doc.lang ? voiceForDoc(doc, s) : s.voice === 'original' ? 'original' : s.voice;
  if (voice === 'original' && doc.playbackPath) {
    return { src: api.mediaUrl(doc.playbackPath), start: seg.start, end: seg.end, rate: st.playbackRate || 1 };
  }
  const r = await st.ensureSegTts(seg, { rate: s.rate, voice: voice === 'original' ? s.lastVoice : voice });
  if (r && r.original && doc.playbackPath) return { src: api.mediaUrl(doc.playbackPath), start: seg.start, end: seg.end, rate: 1 };
  return { src: api.mediaUrl(r.file), start: 0, end: null, rate: 1 };
}

export function stopAll() {
  webSpeech.cancel();
  player.stop();
}

export function pauseAll() {
  webSpeech.cancel();
  player.pause();
}

export function isPlaying() {
  return player.isPlaying();
}
