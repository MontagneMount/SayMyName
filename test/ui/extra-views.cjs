// theme-shots.cjs 追加的界面：新功能的界面截图、对比度检查和功能断言都写在这里
// go：进入界面的渲染进程 JS；wait：截图前等待毫秒；check：要算对比度的选择器；expect：功能断言（JS 表达式）
const setSelect = (sel, value) =>
  `(() => { const el = document.querySelector('${sel}'); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(el, '${value}'); el.dispatchEvent(new Event('change', { bubbles: true })); })()`;
const clickText = (sel, text) =>
  `[...document.querySelectorAll('${sel}')].find((b) => b.textContent.includes('${text}')).click()`;

module.exports = [
  // 1.2.1 考试词表：选四级 → 显示进度条 → 开始，第一个词来自词表
  {
    name: 'vocab-wordlist',
    go: `(async () => { document.querySelectorAll('.tab')[2].click(); await new Promise((r) => setTimeout(r, 400)); ${setSelect('.wordlist-select', 'cet4')}; await new Promise((r) => setTimeout(r, 500)); ${clickText('.vocab-bar .btn.primary', '开始')}; })()`,
    wait: 1500,
    check: ['.wordlist-progress', '.wordlist-progress .wl-name', '.vocab-card .spell-top'],
    expect: `!!document.querySelector('.wordlist-progress') && !!document.querySelector('.vocab-card')`,
    after: `${clickText('.vocab-bar .btn', '取消')}; ${setSelect('.wordlist-select', 'bank')}`,
  },
  // 2.3.1 FSRS：默认顺序是「今日到期 + 新词」，开始后显示“新词/复习”标签和今日待复习计数；点不认识后进入揭晓页
  {
    name: 'vocab-srs',
    go: `(async () => { document.querySelectorAll('.tab')[2].click(); await new Promise((r) => setTimeout(r, 400)); ${clickText('.vocab-bar .btn.primary', '开始')}; await new Promise((r) => setTimeout(r, 600)); document.querySelector('.known-half.unknown').click(); })()`,
    wait: 1500,
    check: ['.srs-today', '.srs-today b', '.tag-srs', '.result-banner'],
    expect: `!!document.querySelector('.srs-today') && !!document.querySelector('.tag-srs') && !!document.querySelector('.result-banner')`,
    after: `${clickText('.vocab-bar .btn', '取消')}`,
  },
];
