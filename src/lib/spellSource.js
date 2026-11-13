/**
 * 1.2.4：把「我的难词」转成单词听写题。
 * 例句优先用最近一次出错的那句（能挖空提示），没有就留空；保持热度顺序。
 */
export function myWordsToSpellItems(list) {
  const seen = new Set();
  const out = [];
  for (const w of list || []) {
    const word = String((w && w.word) || '').trim();
    if (!/^[A-Za-z][A-Za-z'-]*$/.test(word) || seen.has(word.toLowerCase())) continue;
    seen.add(word.toLowerCase());
    const c = (w.contexts || []).find((x) => x && x.text && new RegExp('\\b' + word + '\\b', 'i').test(x.text)) || {};
    out.push({ target: word, sentence: c.text || '', senZh: '', weight: w.heat || 0, segId: c.segId, inBank: false });
  }
  return out;
}
