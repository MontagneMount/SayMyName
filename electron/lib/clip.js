/**
 * 2.5.3 截取片段：时间字符串解析 + 句子按区间筛选并平移时间轴（纯函数）
 */

/** '5:30' / '05:30' / '1:02:03' / '90' / '1:02.5' → 秒；非法返回 null */
function parseClock(s) {
  const t = String(s == null ? '' : s).trim();
  if (!/^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(t)) return null;
  const parts = t.split(':');
  if (parts.slice(1).some((p) => parseFloat(p) >= 60)) return null;
  return parts.reduce((acc, p) => acc * 60 + parseFloat(p), 0);
}

/** '05:30-08:00'（也接受 ~ 、–、到）→ { start, end }；空字符串返回 null，非法抛错 */
function parseRange(s) {
  const t = String(s || '').trim();
  if (!t) return null;
  const m = t.split(/\s*(?:-|~|–|—|到)\s*/);
  if (m.length !== 2) throw new Error('时间范围格式应为 开始-结束，比如 05:30-08:00');
  const start = parseClock(m[0]);
  const end = parseClock(m[1]);
  if (start == null || end == null) throw new Error('时间写法不对：支持 5:30、05:30、1:02:03 或秒数');
  if (end - start < 1) throw new Error('结束时间要比开始时间晚至少 1 秒');
  return { start, end };
}

const fmtClock = (sec) => {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n) => String(n).padStart(2, '0');
  return (h ? `${h}:${pad(m)}` : `${m}`) + `:${pad(s % 60)}`;
};

/**
 * 取出落在 [start, end] 里的句子（句子中点在区间内即算），时间轴平移到从 0 开始，夹在 [0, end-start]；
 * 去掉每句的录音相关字段（history 之类不跟着走），保留文本、译文、配音缓存
 */
function clipSegments(segments, start, end) {
  const dur = end - start;
  const out = [];
  for (const s of segments || []) {
    if (typeof s.start !== 'number' || typeof s.end !== 'number') continue;
    const mid = (s.start + s.end) / 2;
    if (mid < start || mid > end) continue;
    const ns = Math.max(0, Math.round((s.start - start) * 1000) / 1000);
    const ne = Math.min(dur, Math.round((s.end - start) * 1000) / 1000);
    const { score: _s, lastScore: _l, attempts: _a, ...rest } = s;
    out.push({ ...rest, id: `s${out.length + 1}`, start: ns, end: Math.max(ns + 0.05, ne) });
  }
  return out;
}

/** 字幕 cues 按区间筛选并平移（链接只下一段时用） */
function clipCues(cues, start, end) {
  return (cues || [])
    .filter((c) => c.end > start && c.start < end)
    .map((c) => ({ ...c, start: Math.max(0, c.start - start), end: Math.min(end - start, c.end - start) }));
}

module.exports = { parseClock, parseRange, fmtClock, clipSegments, clipCues };
