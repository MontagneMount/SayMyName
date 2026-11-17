/**
 * 一次选多个 .mspack 时按顺序逐个弹选择框（审查 2026-11-17：之前每个包都覆盖同一个 packPick，只剩最后一个）。
 * 状态：packPick 当前在选的包；packQueue 排队等着选的包。
 */
export function enqueuePick(st, pick) {
  if (!st.packPick) return { packPick: pick, packQueue: st.packQueue || [] };
  return { packPick: st.packPick, packQueue: [...(st.packQueue || []), pick] };
}

/** 当前包选完（导入或取消）后换下一个 */
export function nextPick(st) {
  const q = st.packQueue || [];
  return { packPick: q[0] || null, packQueue: q.slice(1) };
}
