/**
 * 音素级跟读评分（规划 2.1.1 第二步，实验功能，默认关）：
 * 音素识别模型的逐帧 logits + CMUdict 目标音素 → CTC 强制对齐 + GOP（gop.js）。
 * 返回给界面的结构：{ ok, score, words:[{ word, score, known, phones:[{ phone, ipa, score, level, heard }] }], ms, model }
 */
const g2p = require('./g2p');
const { scorePronunciation } = require('./gop');

/** 只保留界面需要的字段，并给每个音素补 IPA */
function shape(r) {
  return {
    ok: r.ok,
    score: r.score,
    words: r.words.map((w) => ({
      word: w.word,
      score: w.score,
      known: w.known,
      phones: w.phones.map((p) => ({
        phone: p.phone,
        ipa: g2p.ipaOf(p.phone),
        score: p.score,
        level: p.level || 'skip',
        heard: p.heard || null,
      })),
    })),
  };
}

/**
 * @param {{logits: Float32Array, T: number, V: number, vocab: Record<string, number>}} out 模型输出
 * @param {string} text 目标句子
 */
function scoreFromLogits(out, text, opts = {}) {
  const words = g2p.sentencePhones(text).map((w) => ({ word: w.word, phones: w.phones }));
  if (!words.length) return { ok: false, score: null, words: [] };
  const blank = out.vocab['<pad>'] !== undefined ? out.vocab['<pad>'] : 0;
  return shape(scorePronunciation(out.logits, out.T, out.V, words, out.vocab, { blank, ...opts }));
}

/** 一句录音：调用音素模型（asr.phonemeLogits）再打分 */
async function scoreRecording(wavPath, text, { phonemeLogits, ...opts }) {
  const out = await phonemeLogits(wavPath, opts);
  return { ...scoreFromLogits(out, text), ms: out.ms, model: out.model };
}

/**
 * 最小对立词对的发音题（规划 1.3.2 + 2.1.1）：同一段录音分别按「目标词」和「对立词」的载体句做强制对齐，
 * 比较这个词的音素得分。目标词明显更像 → ok；对立词明显更像 → other；差不多 → unclear。
 */
function comparePair(out, { word, other, carrier = (w) => `Say ${w} again.`, margin = 5 }) {
  const a = scoreFromLogits(out, carrier(word));
  const b = scoreFromLogits(out, carrier(other));
  const pick = (r, w) => {
    if (!r.ok) return null;
    const x = r.words.find((v) => v.word.toLowerCase().replace(/[^a-z']/g, '') === w.toLowerCase());
    return x ? x.score : null;
  };
  const sa = pick(a, word);
  const sb = pick(b, other);
  let verdict = 'unclear';
  if (sa != null && sb != null)
    verdict = sa - sb >= margin ? 'ok' : sb - sa >= margin ? 'other' : sa >= 70 ? 'ok' : 'unclear';
  const target = a.ok ? a.words.find((v) => v.word.toLowerCase().replace(/[^a-z']/g, '') === word.toLowerCase()) : null;
  return { target: sa, other: sb, verdict, phones: target ? target.phones : [] };
}

module.exports = { scoreFromLogits, scoreRecording, comparePair };
