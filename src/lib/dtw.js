/**
 * 2.1.2 第一步：DTW 动态时间规整，对齐原声和你的录音的特征序列（能量包络或音高）。
 * 带 Sakoe-Chiba 窗（默认序列长度的 25%，至少覆盖长度差），返回最优路径和平均代价。
 */
export function dtw(a, b, { dist = (x, y) => Math.abs(x - y), window = null } = {}) {
  const n = a.length;
  const m = b.length;
  if (!n || !m) return { path: [], cost: Infinity };
  const w = Math.max(window != null ? window : Math.ceil(Math.max(n, m) * 0.25), Math.abs(n - m));
  const INF = Infinity;
  const D = new Float64Array((n + 1) * (m + 1)).fill(INF);
  const at = (i, j) => i * (m + 1) + j;
  D[at(0, 0)] = 0;
  for (let i = 1; i <= n; i++) {
    const jc = Math.round((i * m) / n);
    const j0 = Math.max(1, jc - w);
    const j1 = Math.min(m, jc + w);
    for (let j = j0; j <= j1; j++) {
      const c = dist(a[i - 1], b[j - 1]);
      D[at(i, j)] = c + Math.min(D[at(i - 1, j)], D[at(i, j - 1)], D[at(i - 1, j - 1)]);
    }
  }
  if (!Number.isFinite(D[at(n, m)])) return { path: [], cost: Infinity };
  const path = [];
  let i = n;
  let j = m;
  while (i > 0 && j > 0) {
    path.push([i - 1, j - 1]);
    const diag = D[at(i - 1, j - 1)];
    const up = D[at(i - 1, j)];
    const left = D[at(i, j - 1)];
    if (diag <= up && diag <= left) {
      i--;
      j--;
    } else if (up < left) i--;
    else j--;
  }
  path.reverse();
  return { path, cost: D[at(n, m)] / path.length };
}

/** 按路径把 b 映射到 a 的时间轴：返回和 a 一样长的数组（同一个 i 对多个 j 时取平均，null 跳过） */
export function warpTo(path, b, n) {
  const sum = new Array(n).fill(0);
  const cnt = new Array(n).fill(0);
  for (const [i, j] of path) {
    if (b[j] == null) continue;
    sum[i] += b[j];
    cnt[i]++;
  }
  return sum.map((s, i) => (cnt[i] ? s / cnt[i] : null));
}
