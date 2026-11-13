/** 生词导入：从任意文本里提取英文单词和短语（逻辑原样从 main.js 的 vocab:import 抽出，方便测试） */

/** 从一段文本里提取词条（未去重，保持出现顺序） */
function extractWords(raw) {
  const words = [];
  // 兼容短语和用逗号 / 斜杠 / 分号 / 竖线分隔的清单
  const cleaned = String(raw || '')
    .replace(/\ufeff/g, '')
    .replace(/[，、；;|/\\\t]+/g, '\n')
    .replace(/\r/g, '');
  const lines = cleaned
    .split(/\n+/)
    .map((x) => x.trim())
    .filter(Boolean);
  const pushPhrase = (p0) => {
    const p1 = p0
      .replace(/^[^A-Za-z]+|[^A-Za-z'’\- ]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!p1) return;
    const ws = p1.split(' ').filter(Boolean);
    // 只收 1–4 个词的词条；太长的整句退回成单词
    if (ws.length <= 4) {
      const low = p1.toLowerCase();
      if (low.replace(/[^a-z]/g, '').length >= 2) words.push(low);
    } else {
      for (const w of ws) pushPhrase(w);
    }
  };
  for (const line of lines) {
    if (/^[A-Za-z][A-Za-z'’\- ]{0,60}$/.test(line)) pushPhrase(line);
    else {
      const hits = line.match(/[A-Za-z][A-Za-z'’-]{2,}/g) || [];
      hits.forEach(pushPhrase);
    }
  }
  return words;
}

/** 去重（忽略大小写和结尾的句点），保持第一次出现的顺序 */
function dedupeWords(words) {
  const uniq = [];
  const seen = new Set();
  for (const w of words) {
    const k = String(w || '')
      .toLowerCase()
      .replace(/\.+$/, '');
    if (!k || seen.has(k)) continue;
    seen.add(k);
    uniq.push(k);
  }
  return uniq;
}

/** 多个文件的文本 → 去重后的词条列表 */
function parseWordList(texts) {
  const all = [];
  for (const t of texts || []) all.push(...extractWords(t));
  return dedupeWords(all);
}

module.exports = { extractWords, dedupeWords, parseWordList };
