/** 2.5.4 队列面板：标题去掉和「种类」列重复的前缀（老版本存下的「配音 · 标题」「翻译 · 标题」） */
export function queueTitle(title) {
  return String(title || '').replace(/^(配音|翻译|识别|联网|处理)\s*·\s*/, '');
}
