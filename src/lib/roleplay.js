/**
 * 1.1.3 场景对话 / 角色扮演（纯函数，方便单元测试）
 * - 分角色配音：第一个说话人用当前音色，第二个用同口音的异性音色，之后依次轮换
 * - 角色扮演：轮到「我」的句子不播放，直接录音；按句子长度给一个自动结束的时间
 */
const FEMALE = new Set([
  'en-GB-SoniaNeural',
  'en-GB-LibbyNeural',
  'en-GB-MaisieNeural',
  'en-IE-EmilyNeural',
  'en-US-AriaNeural',
  'en-US-JennyNeural',
  'en-US-EmmaNeural',
  'en-US-MichelleNeural',
  'en-AU-NatashaNeural',
  'en-CA-ClaraNeural',
  'en-NZ-MollyNeural',
]);
/** 每种口音的一女一男，用来给对话配对 */
const PAIRS = {
  'en-GB': ['en-GB-SoniaNeural', 'en-GB-RyanNeural'],
  'en-US': ['en-US-AriaNeural', 'en-US-AndrewNeural'],
  'en-IE': ['en-IE-EmilyNeural', 'en-IE-ConnorNeural'],
  'en-AU': ['en-AU-NatashaNeural', 'en-AU-WilliamNeural'],
  'en-CA': ['en-CA-ClaraNeural', 'en-CA-LiamNeural'],
};
const EXTRA = ['en-US-GuyNeural', 'en-GB-LibbyNeural', 'en-US-EmmaNeural', 'en-GB-ThomasNeural'];

export function speakersOf(segments) {
  return [...new Set((segments || []).map((s) => s && s.speaker).filter(Boolean))];
}

export const isFemale = (v) => FEMALE.has(v);

/** 给说话人分配音色：doc.voices 里指定的优先，其余按 base 配对 */
export function speakerVoices(speakers, base, fixed = {}) {
  const b = base && base !== 'original' ? base : 'en-GB-SoniaNeural';
  const loc = b.split('-').slice(0, 2).join('-');
  const pair = PAIRS[loc] || PAIRS['en-GB'];
  const partner = isFemale(b) ? pair[1] : pair[0];
  const pool = [b, partner, ...EXTRA.filter((v) => v !== b && v !== partner)];
  const out = {};
  let k = 0;
  for (const sp of speakers) {
    if (fixed && fixed[sp]) out[sp] = fixed[sp];
    else out[sp] = pool[k++ % pool.length];
  }
  return out;
}

/** 这一句该用的音色；不是对话或原声模式时返回 null（用默认逻辑） */
export function voiceForSeg(doc, seg, base) {
  if (!doc || !seg || !seg.speaker || base === 'original') return null;
  if (doc.splitVoices === false) return null;
  const map = speakerVoices(speakersOf(doc.segments), base, doc.voices || {});
  return map[seg.speaker] || null;
}

export const isMyTurn = (seg, me) => !!(me && seg && seg.speaker === me);

/** 轮到我说时最多录多久（秒）：按词数估算，留出反应时间，3–20 秒 */
export function turnSeconds(text) {
  const words = String(text || '')
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.min(20, Math.max(3, Math.round(1.5 + words * 0.6)));
}

/** 预演一遍从 start 开始的流程：['play' | 'record', ...]（测试和界面提示用） */
export function plan(segments, me, start = 0) {
  return (segments || []).slice(start).map((s) => (isMyTurn(s, me) ? 'record' : 'play'));
}
