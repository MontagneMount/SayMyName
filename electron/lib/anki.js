/**
 * 2.3.4 Anki 互通（第一步：纯文本 / TSV，零依赖）
 * 导出：Anki 2.1.55+ 能直接导入的 txt（带 #separator / #html / #notetype / #deck / #columns / #tags column 文件头），
 *       正面＝单词 + 音标 + [sound:xxx.mp3]，背面＝中文释义 + 例句 + 例句翻译；音频另存到一个文件夹，提示复制到 collection.media。
 * 导入：Anki 导出的「纯文本笔记」或任意 TSV：跳过 # 注释行，按文件头声明的分隔符（默认制表符）拆列，
 *       第一列去掉 HTML 和 [sound:…] 当作单词，第二列当作释义。
 */

const DECK = 'M-shadow 生词本';

function escHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 一个字段：转义 HTML，换行变 <br>，制表符变空格（制表符是列分隔符） */
function field(s) {
  return escHtml(s).replace(/\t/g, ' ').replace(/\r?\n/g, '<br>');
}

/** 音频文件名：只留字母数字和连字符，Anki 的 [sound:] 对空格和特殊字符不友好 */
function soundName(word) {
  const base = String(word || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `ms-${base || 'word'}.mp3`;
}

/**
 * @param {{word:string, phonetic?:string, zh?:string, sentence?:string, senZh?:string}[]} list
 * @param {{audio?:Record<string,string>, deck?:string}} opts audio: word → 音频文件名（已复制到媒体文件夹）
 */
function buildAnkiTsv(list = [], { audio = {}, deck = DECK } = {}) {
  const head = [
    '#separator:tab',
    '#html:true',
    '#notetype:Basic',
    `#deck:${deck}`,
    '#columns:Front\tBack\tTags',
    '#tags column:3',
  ];
  const lines = [];
  for (const x of list) {
    const word = String((x && x.word) || '').trim();
    if (!word) continue;
    const front = [`<b>${field(word)}</b>`];
    if (x.phonetic)
      front.push(`<span class="ms-ipa">${field(/^[/[]/.test(x.phonetic) ? x.phonetic : `/${x.phonetic}/`)}</span>`);
    if (audio[word]) front.push(`[sound:${audio[word]}]`);
    const back = [];
    if (x.zh) back.push(field(x.zh));
    if (x.sentence) back.push(`<i>${field(x.sentence)}</i>`);
    if (x.senZh) back.push(`<span class="ms-zh">${field(x.senZh)}</span>`);
    lines.push([front.join('<br>'), back.join('<br>'), 'M-shadow'].join('\t'));
  }
  return head.concat(lines).join('\n') + '\n';
}

const SEPS = { tab: '\t', comma: ',', semicolon: ';', pipe: '|', space: ' ', colon: ':' };

/** 拆一行：支持 Anki 导出时给含分隔符的字段加的双引号（"" 表示一个引号） */
function splitLine(line, sep) {
  const out = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"' && cur === '') q = true;
    else if (c === sep) {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out;
}

function stripHtml(s) {
  return String(s || '')
    .replace(/\[sound:[^\]]*\]/g, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

/** 看起来像不像 Anki 文本 / TSV（有 Anki 文件头，或者多数非空行带制表符） */
function looksLikeAnki(text) {
  const t = String(text || '').replace(/^\ufeff/, '');
  if (/^#(separator|html|notetype|deck|columns):/im.test(t)) return true;
  const lines = t.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#'));
  if (lines.length < 2) return false;
  return lines.filter((l) => l.includes('\t')).length >= lines.length * 0.6;
}

/**
 * @returns {{ words: string[], meanings: Record<string,string>, skipped: number }}
 */
function parseAnkiText(text) {
  const t = String(text || '').replace(/^\ufeff/, '');
  let sep = '\t';
  let html = true;
  const m = t.match(/^#separator:(.+)$/im);
  if (m) {
    const v = m[1].trim();
    sep = SEPS[v.toLowerCase()] || v[0] || '\t';
  }
  const h = t.match(/^#html:(.+)$/im);
  if (h) html = !/^false$/i.test(h[1].trim());
  const words = [];
  const meanings = {};
  const seen = new Set();
  let skipped = 0;
  for (const raw of t.split(/\r?\n/)) {
    if (!raw.trim() || raw.startsWith('#')) continue;
    const cols = splitLine(raw, sep);
    const clean = (s) => (html ? stripHtml(s) : String(s || ''));
    // 第一列可能是「单词<br>/音标/[sound]」：只取第一行
    const first = clean(cols[0])
      .split('\n')[0]
      .replace(/\/[^/]*\//g, ' ')
      .split(/[,;，；]/)[0]
      .replace(/\s+/g, ' ')
      .trim();
    const word = first.toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, '');
    // 单词或 4 个词以内的短语
    if (!word || !/^[a-z][a-z' -]*$/.test(word) || word.split(' ').length > 4) {
      skipped++;
      continue;
    }
    if (seen.has(word)) continue;
    seen.add(word);
    words.push(word);
    const zh = clean(cols[1] || '')
      .split('\n')[0]
      .replace(/\s+/g, ' ')
      .trim();
    if (zh) meanings[word] = zh.slice(0, 200);
  }
  return { words, meanings, skipped };
}

module.exports = { buildAnkiTsv, parseAnkiText, looksLikeAnki, soundName, splitLine, field, DECK };
