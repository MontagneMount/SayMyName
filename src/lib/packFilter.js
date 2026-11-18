/** 素材包选择框（PackPicker）的搜索 + 等级筛选：标题、第一句、译文里包含关键字（不分大小写） */
export const FILTER_MIN = 6;
export const LEVEL_ORDER = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

export function filterPackDocs(docs, { q = '', level = 'all' } = {}) {
  const k = String(q).trim().toLowerCase();
  return docs.filter(
    (d) =>
      (level === 'all' || d.level === level) &&
      (!k ||
        [d.title, d.preview, d.previewZh].some((x) =>
          String(x || '')
            .toLowerCase()
            .includes(k),
        )),
  );
}

/** 包里出现的等级，按 CEFR 顺序（不认识的放最后） */
export function packLevels(docs) {
  const s = new Set(docs.map((d) => d.level).filter(Boolean));
  const rank = (x) => (LEVEL_ORDER.includes(x) ? LEVEL_ORDER.indexOf(x) : 99);
  return [...s].sort((a, b) => rank(a) - rank(b) || String(a).localeCompare(String(b)));
}
