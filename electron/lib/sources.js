/**
 * 2.5.1 更多导入来源（纯函数部分，方便单元测试）
 * - extractArticle(html, url) → { title, paragraphs, text }：网页正文（去掉导航、页眉页脚、广告、脚本），只取段落
 * - parseRss(xml) → { title, items: [{ title, audio, date, duration }] }：播客订阅
 * - epubChapters(bytes) → [{ index, href, title, text, words }]：按 OPF 的 spine 顺序读章节
 */
const { unzipSync, strFromU8 } = require('fflate');
const path = require('path');

const ENT = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
};
function decode(s) {
  return String(s || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => (n.toLowerCase() in ENT ? ENT[n.toLowerCase()] : m));
}
const stripTags = (s) =>
  decode(
    String(s || '')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/\s+/g, ' ')
    .trim();
const wordsOf = (s) => (String(s).match(/[A-Za-z]+(?:'[A-Za-z]+)?/g) || []).length;

function dropBlocks(html) {
  return String(html || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|template|svg|iframe|form|button|select)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(nav|header|footer|aside)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(
      /<(div|section|ul)\b[^>]*(?:class|id)="[^"]*(?:comment|share|social|related|advert|promo|newsletter|cookie|sidebar|subscribe)[^"]*"[\s\S]*?<\/\1>/gi,
      ' ',
    );
}

function paragraphsOf(html) {
  const out = [];
  const re = /<(p|h2|h3|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = re.exec(html))) {
    const inner = m[2];
    const t = stripTags(inner);
    if (!t) continue;
    const linkText = stripTags((inner.match(/<a\b[\s\S]*?<\/a>/gi) || []).join(' '));
    if (linkText.length > t.length * 0.5) continue; // 几乎全是链接：导航或推荐
    if (m[1].toLowerCase() === 'p' && (wordsOf(t) < 8 || !/[.!?"”’]$/.test(t))) continue; // 太短或不像句子（署名、图片说明）
    if (m[1].toLowerCase() !== 'p' && wordsOf(t) > 20) continue;
    out.push(t);
  }
  return out;
}

function extractArticle(html, url = '') {
  const src = String(html || '');
  const og = src.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
  const h1 = src.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  const tt = src.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  let title = stripTags((og && og[1]) || (h1 && h1[1]) || (tt && tt[1]) || '');
  title = title.replace(/\s+[|–—-]\s+[^|–—-]{2,40}$/, '').slice(0, 120);
  const clean = dropBlocks(src);
  // 有 <article> 就只看里面（取段落最多的一个），否则看 <main>，再不行看整个 body
  const arts = clean.match(/<article\b[\s\S]*?<\/article>/gi) || [];
  let paras = [];
  for (const a of arts) {
    const p = paragraphsOf(a);
    if (p.join(' ').length > paras.join(' ').length) paras = p;
  }
  if (wordsOf(paras.join(' ')) < 60) {
    const main = clean.match(/<main\b[\s\S]*?<\/main>/i);
    const p = paragraphsOf(main ? main[0] : clean);
    if (wordsOf(p.join(' ')) > wordsOf(paras.join(' '))) paras = p;
  }
  if (!title) title = url ? url.replace(/^https?:\/\//, '').slice(0, 60) : '网页文章';
  return { title, paragraphs: paras, text: paras.join('\n\n'), words: wordsOf(paras.join(' ')) };
}

/** RSS 2.0 / iTunes 播客：只要带音频 enclosure 的条目 */
function parseRss(xml) {
  const s = String(xml || '');
  const tag = (block, name) => {
    const m = block.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, 'i'));
    return m ? stripTags(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')) : '';
  };
  const channel = (s.match(/<channel\b[\s\S]*?<item\b/i) || [s])[0];
  const items = [];
  for (const it of s.match(/<item\b[\s\S]*?<\/item>/gi) || []) {
    const enc = it.match(/<enclosure\b[^>]*>/i);
    const url = enc && (enc[0].match(/\burl=["']([^"']+)["']/i) || [])[1];
    const type = enc && (enc[0].match(/\btype=["']([^"']+)["']/i) || [])[1];
    if (!url || (type && !/^audio\//i.test(type) && !/\.(mp3|m4a|aac|ogg|opus)(\?|$)/i.test(url))) continue;
    items.push({
      title: tag(it, 'title') || '未命名剧集',
      audio: decode(url),
      date: tag(it, 'pubDate'),
      duration: tag(it, 'itunes:duration'),
    });
  }
  return { title: tag(channel, 'title'), items };
}

/** epub：META-INF/container.xml → OPF → manifest + spine；章节 HTML 转文本（只取段落） */
function epubChapters(bytes) {
  const files = unzipSync(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
  const read = (n) => (files[n] ? strFromU8(files[n]) : null);
  const container = read('META-INF/container.xml');
  if (!container) throw new Error('不是有效的 epub（缺少 META-INF/container.xml）');
  const opfPath = (container.match(/full-path=["']([^"']+)["']/i) || [])[1];
  const opf = opfPath && read(opfPath);
  if (!opf) throw new Error('epub 里找不到目录文件（OPF）');
  const base = path.posix.dirname(opfPath);
  const manifest = {};
  for (const m of opf.match(/<item\b[^>]*>/gi) || []) {
    const id = (m.match(/\bid=["']([^"']+)["']/i) || [])[1];
    const href = (m.match(/\bhref=["']([^"']+)["']/i) || [])[1];
    if (id && href) manifest[id] = decodeURIComponent(href);
  }
  const out = [];
  for (const ref of opf.match(/<itemref\b[^>]*>/gi) || []) {
    const idref = (ref.match(/\bidref=["']([^"']+)["']/i) || [])[1];
    if (/linear=["']no["']/i.test(ref) || !manifest[idref]) continue;
    const href = path.posix.normalize(path.posix.join(base === '.' ? '' : base, manifest[idref]));
    const html = read(href);
    if (!html) continue;
    const body = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '');
    // 先按 <p> 取段落；没有 <p> 的书再按不含子块的 <div> 取
    const grab = (re) => {
      const list = [];
      let m;
      while ((m = re.exec(body))) {
        const t = stripTags(m[1]);
        if (t) list.push(t);
      }
      return list;
    };
    let paras = grab(/<p\b[^>]*>([\s\S]*?)<\/p>/gi);
    if (!paras.length) paras = grab(/<div\b[^>]*>((?:(?!<div\b)[\s\S])*?)<\/div>/gi);
    const text = paras.join('\n\n');
    const words = wordsOf(text);
    if (words < 20) continue; // 封面、版权页、目录页
    const h = html.match(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/i) || html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    out.push({ index: out.length, href, title: (h && stripTags(h[1])) || `第 ${out.length + 1} 章`, text, words });
  }
  return out;
}

module.exports = { extractArticle, parseRss, epubChapters, decode, stripTags };
