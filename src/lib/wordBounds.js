/**
 * Q39 / Q42：跟读短录音没有词级时间戳，音高图里的词边界按字母数比例估算（和停顿位置的估算方法一致）。
 * 图里用虚线画、图例写明「估算」，可能差一两个词。
 */

/** 把一句英文拆成词（去掉标点）；没有空格分词的语言（日语等）返回 [] */
export function wordsOf(text) {
  const s = String(text || '').trim();
  if (!s || !/\s/.test(s)) return [];
  return s
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu, ''))
    .filter(Boolean);
}

/**
 * 按字母数（每个词再加 1 份间隔）把 [0, n) 帧分给每个词
 * @returns {{ word: string, from: number, to: number }[]}
 */
export function estimateWordBounds(text, n) {
  const words = wordsOf(text);
  if (words.length < 2 || !(n > 1)) return [];
  const weight = words.map((w) => w.length + 1);
  const total = weight.reduce((a, b) => a + b, 0);
  let acc = 0;
  return words.map((word, i) => {
    const from = Math.round((acc / total) * n);
    acc += weight[i];
    const to = i === words.length - 1 ? n : Math.round((acc / total) * n);
    return { word, from, to };
  });
}
