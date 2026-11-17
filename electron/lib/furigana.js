/**
 * 3.6 日语假名注音（Q79）：用 kuromoji（Apache-2.0，离线，自带 IPADIC 词典）给含汉字的词标平假名读音。
 * 词典第一次用到时才加载（约 0.5 s），之后常驻；纯假名 / 标点不标。
 * 送假名不重复标：晴れる / はれる → 晴(は)れる。
 */
const path = require('path');

let tokenizerP = null;
function getTokenizer() {
  if (!tokenizerP) {
    tokenizerP = new Promise((resolve, reject) => {
      const kuromoji = require('kuromoji');
      const dicPath = path.join(path.dirname(require.resolve('kuromoji')), '..', 'dict');
      kuromoji.builder({ dicPath }).build((err, t) => (err ? reject(err) : resolve(t)));
    }).catch((err) => {
      tokenizerP = null; // 失败了下次再试
      throw err;
    });
  }
  return tokenizerP;
}

const KANJI = /[\u3400-\u9fff\uf900-\ufaff々〆ヶ]/;
const toHira = (s) => String(s || '').replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

/** 一个词 + 读音 → [{t, r?}]，只有汉字部分带 r */
function rubyParts(surface, reading) {
  if (!KANJI.test(surface) || !reading || reading === '*') return [{ t: surface }];
  const r = toHira(reading);
  const s = toHira(surface);
  let a = 0;
  let b = 0;
  // 去掉首尾和读音相同的假名（送假名）
  while (a < s.length - 1 && a < r.length - 1 && !KANJI.test(surface[a]) && s[a] === r[a]) a++;
  while (
    b < s.length - a - 1 &&
    b < r.length - a - 1 &&
    !KANJI.test(surface[surface.length - 1 - b]) &&
    s[s.length - 1 - b] === r[r.length - 1 - b]
  )
    b++;
  const out = [];
  if (a) out.push({ t: surface.slice(0, a) });
  out.push({ t: surface.slice(a, surface.length - b), r: r.slice(a, r.length - b) });
  if (b) out.push({ t: surface.slice(surface.length - b) });
  return out;
}

/** 一句 → [{t, r?}]（相邻的无读音片段合并，方便渲染） */
function annotateWith(tokenizer, text) {
  const out = [];
  for (const tk of tokenizer.tokenize(String(text || ''))) {
    for (const p of rubyParts(tk.surface_form, tk.reading)) {
      const last = out[out.length - 1];
      if (!p.r && last && !last.r) last.t += p.t;
      else out.push(p);
    }
  }
  return out;
}

async function furigana(texts) {
  const t = await getTokenizer();
  return (Array.isArray(texts) ? texts : []).map((x) => annotateWith(t, x));
}

module.exports = { furigana, rubyParts, toHira, annotateWith };
