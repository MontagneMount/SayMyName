// 最小对立词对练习（规划 1.3.2）：出题和判定的纯函数
/** 出一道题：随机一对、随机读其中一个 */
export function pickQuestion(group, rng = Math.random, avoid = null) {
  const list = group.pairs.filter((p) => !avoid || p.a !== avoid.a);
  const pool = list.length ? list : group.pairs;
  const pair = pool[Math.floor(rng() * pool.length) % pool.length];
  const side = rng() < 0.5 ? 'a' : 'b';
  return { pair, side, word: pair[side], other: pair[side === 'a' ? 'b' : 'a'] };
}

const tokens = (t) =>
  String(t || '')
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .match(/[a-z']+/g) || [];

/** 载体句「Say ___ again.」里抠出中间那个词；不是这个格式就看整句 */
export function carrierWord(heard) {
  const t = tokens(heard);
  const i = t.indexOf('say');
  const j = t.lastIndexOf('again');
  if (i >= 0 && j > i + 1) return t.slice(i + 1, j);
  return t.filter((w) => w !== 'say' && w !== 'again');
}

/**
 * 判断读得对不对（基于识别结果，只作参考）
 * @returns {'ok'|'other'|'unclear'} ok=识别成目标词；other=识别成了对立词；unclear=都不是
 */
export function judgeHeard(heard, target, other) {
  const ws = carrierWord(heard);
  const t = target.toLowerCase();
  const o = other.toLowerCase();
  if (ws.includes(t)) return 'ok';
  if (ws.includes(o)) return 'other';
  return 'unclear';
}

/** 统计：每组的正确率，用于显示「最弱的音」 */
export function summarize(log) {
  const by = new Map();
  for (const x of log) {
    const s = by.get(x.group) || { group: x.group, total: 0, right: 0 };
    s.total++;
    if (x.right) s.right++;
    by.set(x.group, s);
  }
  return [...by.values()]
    .map((s) => ({ ...s, rate: Math.round((s.right / s.total) * 100) }))
    .sort((a, b) => a.rate - b.rate);
}
