/**
 * 给跟读评分结果补上音标和「哪个音读错了」（规划 2.1.1 第一步，不需要额外模型）：
 * - 每个词加 ipa（CMUdict 美式音标）
 * - 读偏的词（识别成了另一个词）对比两边的音素，找出替换/漏读的音，附中文发音提示
 * 词典缺失或出错时原样返回，不影响原有评分。
 */
const g2p = require('./g2p');

const strip = (p) => p.replace(/\d/, '');

/** 音素级编辑对齐（Levenshtein 回溯），返回替换/漏读/多读 */
function phoneDiff(refPhones, hypPhones) {
  const a = refPhones.map(strip);
  const b = hypPhones.map(strip);
  const n = a.length;
  const m = b.length;
  const d = Array.from({ length: n + 1 }, (_, i) =>
    Array.from({ length: m + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  const ops = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)) {
      if (a[i - 1] !== b[j - 1]) ops.push({ type: 'sub', expected: refPhones[i - 1], got: hypPhones[j - 1] });
      i--;
      j--;
    } else if (i > 0 && d[i][j] === d[i - 1][j] + 1) {
      ops.push({ type: 'del', expected: refPhones[i - 1] });
      i--;
    } else {
      ops.push({ type: 'ins', got: hypPhones[j - 1] });
      j--;
    }
  }
  return ops.reverse();
}

function describe(op) {
  const e = op.expected ? `/${g2p.ipaOf(op.expected)}/` : '';
  const g = op.got ? `/${g2p.ipaOf(op.got)}/` : '';
  if (op.type === 'sub') return `${e} 读成了 ${g}`;
  if (op.type === 'del') return `漏了 ${e}`;
  return `多了 ${g}`;
}

/**
 * @param {{words?:{type:string, ref?:string, hyp?:string}[], issues?:{substitutions?:{expected:string, heard:string}[]}}} result
 * @returns 同一个对象（就地补字段）
 */
function annotate(result) {
  if (!result || !Array.isArray(result.words)) return result;
  try {
    const tips = new Map();
    for (const w of result.words) {
      if (!w.ref) continue;
      const ref = g2p.phonesOf(w.ref);
      if (!ref) continue;
      w.ipa = g2p.toIpa(ref);
      if (w.type === 'sub' && w.hyp) {
        const hyp = g2p.phonesOf(w.hyp);
        if (!hyp) continue;
        const ops = phoneDiff(ref, hyp);
        // 差得太多说明是读成了别的词，不是某个音的问题
        if (!ops.length || ops.length > Math.max(2, Math.ceil(ref.length / 2))) continue;
        w.hypIpa = g2p.toIpa(hyp);
        w.phoneIssues = ops.map((op) => ({ ...op, text: describe(op) }));
        for (const op of ops) {
          const key = op.expected && strip(op.expected);
          if (key && g2p.PHONE_TIPS[key] && !tips.has(key))
            tips.set(key, `/${g2p.ipaOf(op.expected)}/：${g2p.PHONE_TIPS[key]}`);
        }
      }
    }
    if (result.issues && Array.isArray(result.issues.substitutions)) {
      for (const s of result.issues.substitutions) {
        const w = result.words.find((x) => x.type === 'sub' && x.ref === s.expected && x.hyp === s.heard);
        if (w && w.phoneIssues) s.phones = w.phoneIssues.map((x) => x.text).join('，');
        if (w && w.ipa) s.ipa = w.ipa;
      }
    }
    result.phoneTips = [...tips.values()].slice(0, 3);
  } catch (_) {
    // 词典坏了也不影响评分
  }
  return result;
}

module.exports = { annotate, phoneDiff, describe };
