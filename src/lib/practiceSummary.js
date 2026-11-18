/**
 * Q17 / Q35：对话陪练和自由复述默认不自动保存；想留个记录时手动「保存练习摘要」（Markdown 文件，自己选位置）。
 * 摘要里 AI 评价和关键词覆盖率分开写，不混成一个分数。
 */
const pad = (n) => String(n).padStart(2, '0');
export const stamp = (d = new Date()) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** 文件名里不能有的字符换成下划线 */
export function safeName(s) {
  return String(s || '')
    .replace(/[\\/:*?"<>|\r\n]+/g, '_')
    .trim()
    .slice(0, 60);
}

/** @param {{ title, source, result, now? }} p  result 是 ai:retell 的返回值 */
export function retellSummary({ title, source, result, now = new Date() }) {
  const { local, ai } = result;
  const lines = [`# 复述练习 · ${title || ''}`.trim(), '', `- 时间：${stamp(now)}`];
  lines.push(`- 关键词覆盖（本地计算）：${local.rate}%（命中 ${local.hits.length} / ${local.keywords.length}）`);
  lines.push(
    ai && ai.total != null ? `- AI 评价：${ai.total} 分${ai.model ? `（${ai.model}）` : ''}` : '- AI 评价：无',
  );
  lines.push('', '## 关键词');
  lines.push(local.keywords.map((k) => `${local.hits.includes(k) ? '✓' : '✗'} ${k}`).join(' ') || '（无）');
  if (ai) {
    if (ai.overall) lines.push('', '## AI 总评', ai.overall);
    if (ai.points && ai.points.length) {
      lines.push('', '## 要点');
      for (const p of ai.points)
        lines.push(`- ${p.hit ? '✓' : '✗'} ${p.point}${p.evidence ? `（「${p.evidence}」）` : ''}`);
    }
    if (ai.language && ai.language.comments)
      lines.push('', `## 语言${ai.language.score != null ? `（${ai.language.score} 分）` : ''}`, ai.language.comments);
    if (ai.better && ai.better.length) {
      lines.push('', '## 更地道的说法');
      for (const b of ai.better)
        lines.push(`- ${b.yours ? `~~${b.yours}~~ → ` : ''}**${b.better}**${b.why ? `（${b.why}）` : ''}`);
    }
  }
  lines.push('', '## 原文', source || '', '', '## 我的复述', result.transcript || '（没识别到）', '');
  return lines.join('\n');
}

/** @param {{ role, level, history, report?, now? }} p  history: [{ role: 'user'|'assistant', content }] */
export function chatSummary({ role, level, history, report = null, now = new Date() }) {
  const turns = (history || []).filter((m) => m.role === 'user');
  const lines = [`# 对话练习 · ${(role && role.nameZh) || ''}`.trim(), '', `- 时间：${stamp(now)}`];
  lines.push(`- 难度：${level || ''} · 我说了 ${turns.length} 轮`);
  if (report && !report.unchanged && report.corrected) {
    lines.push('', '## 我的发言纠错', `- 原文：${report.original || ''}`, `- 改后：${report.corrected}`);
    for (const e of report.edits || []) lines.push(`  - ${e.from} → ${e.to}${e.reason ? `（${e.reason}）` : ''}`);
  }
  lines.push('', '## 对话记录');
  for (const m of history || [])
    lines.push(
      `${m.role === 'user' ? '**我**' : `**${(role && role.name) || 'AI'}**`}：${String(m.content || '').trim()}`,
      '',
    );
  return lines.join('\n');
}
