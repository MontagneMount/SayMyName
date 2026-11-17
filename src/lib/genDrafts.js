/** Q55：AI 生成素材先预览、重试由用户触发；每次生成的草稿都留着（最多 MAX 版），可以翻回上一版再导入 */
export const MAX_DRAFTS = 5;

/** 新草稿放到末尾，超过 MAX 丢最旧的；返回 { list, index }（index 指向新草稿） */
export function addDraft(list, draft, max = MAX_DRAFTS) {
  const next = [...(list || []), draft].slice(-max);
  return { list: next, index: next.length - 1 };
}

/** 翻页：dir = -1 上一版，1 下一版；越界时停在边上 */
export function stepDraft(index, dir, len) {
  if (!len) return 0;
  return Math.min(len - 1, Math.max(0, index + dir));
}
