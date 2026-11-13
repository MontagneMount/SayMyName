/**
 * 词级 diff（规划 2.2.3 纠错高亮）：把两段英文切成单词和标点，按最长公共子序列对齐。
 * 返回 [{ op: 'eq' | 'del' | 'ins', v }]，相邻同类片段已合并，v 里已带好单词间的空格。
 * 比较时忽略大小写差异以外的一切都按原样（大小写不同算修改）。
 */
export function tokenize(s) {
  return String(s || '').match(/[A-Za-z0-9]+(?:['’][A-Za-z]+)*|[^\sA-Za-z0-9]/g) || [];
}

const NO_SPACE_BEFORE = /^[,.!?;:%)\]}'’”]$/;
const NO_SPACE_AFTER = /^[([{“$]$/;

/** 把 token 序列拼回文字，标点前不加空格 */
export function joinTokens(tokens, prev = '') {
  let out = '';
  let last = prev;
  for (const t of tokens) {
    if (last && !NO_SPACE_BEFORE.test(t) && !NO_SPACE_AFTER.test(last)) out += ' ';
    out += t;
    last = t;
  }
  return out;
}

export function wordDiff(a, b) {
  const x = tokenize(a);
  const y = tokenize(b);
  const n = x.length;
  const m = y.length;
  // LCS 表；句子级长度（几百词以内）用 O(n·m) 足够
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const raw = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) {
      raw.push(['eq', x[i]]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) raw.push(['del', x[i++]]);
    else raw.push(['ins', y[j++]]);
  }
  while (i < n) raw.push(['del', x[i++]]);
  while (j < m) raw.push(['ins', y[j++]]);
  // 同一处的删和插：先删后插，读起来更自然
  for (let k = 0; k + 1 < raw.length; k++) {
    if (raw[k][0] === 'ins' && raw[k + 1][0] === 'del') {
      const t = raw[k];
      raw[k] = raw[k + 1];
      raw[k + 1] = t;
      if (k > 0) k -= 2;
    }
  }
  // 合并相邻同类，带上空格。空格跟着「前一个可见 token」算
  const out = [];
  let lastShown = '';
  for (const [op, t] of raw) {
    const prev = out[out.length - 1];
    const sep = lastShown && !NO_SPACE_BEFORE.test(t) && !NO_SPACE_AFTER.test(lastShown) ? ' ' : '';
    if (prev && prev.op === op) prev.v += sep + t;
    else out.push({ op, v: sep + t });
    lastShown = t;
  }
  return out;
}

/** 统计改动处数（连续的删 + 插算一处） */
export function countChanges(parts) {
  let n = 0;
  for (let k = 0; k < parts.length; k++) {
    if (parts[k].op === 'eq') continue;
    n++;
    if (parts[k].op === 'del' && parts[k + 1] && parts[k + 1].op === 'ins') k++;
  }
  return n;
}
