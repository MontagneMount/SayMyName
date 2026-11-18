import test from 'node:test';
import assert from 'node:assert/strict';
import { scanA11y, accessibleName } from '../../src/lib/a11yScan.js';
import { labelControl } from '../../src/lib/a11y.js';

// 极简假 DOM：只实现扫描用到的那几个属性和方法
function el(tag, attrs = {}, { text = '', cls = '', children = [] } = {}) {
  const node = {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    className: cls,
    textContent: text,
    attrs: { ...attrs },
    children,
    parentElement: null,
    hidden: false,
    classList: { contains: (c) => cls.split(/\s+/).includes(c) },
    getAttribute: (k) => (k in node.attrs ? node.attrs[k] : null),
    setAttribute: (k, v) => (node.attrs[k] = String(v)),
    closest: (sel) => {
      const tags = sel.split(',').map((x) => x.trim().toUpperCase());
      for (let n = node; n; n = n.parentElement) if (tags.includes(n.tagName)) return n;
      return null;
    },
    outerHTML: `<${tag}>`,
    ownerDocument: null,
  };
  for (const c of children) c.parentElement = node;
  return node;
}
const all = (n, out = []) => {
  out.push(n);
  n.children.forEach((c) => all(c, out));
  return out;
};
function root(...kids) {
  const r = el('div', {}, { children: kids });
  const nodes = all(r);
  const doc = { getElementById: (id) => nodes.find((x) => x.attrs.id === id) || null, defaultView: null };
  nodes.forEach((n) => (n.ownerDocument = doc));
  const matches = (n, sel) =>
    sel.split(',').some((s) => {
      s = s.trim();
      const m = s.match(/^([a-z]*)(?:\[(\w+)(?:="([^"]*)")?\])?(?::not\([^)]*\))*$/);
      if (!m) return false;
      if (m[1] && n.tagName.toLowerCase() !== m[1]) return false;
      if (m[2]) {
        const v = n.getAttribute(m[2]);
        if (v === null || (m[3] !== undefined && v !== m[3])) return false;
      }
      if (/:not\(\[type="hidden"\]\)/.test(s) && n.attrs.type === 'hidden') return false;
      if (/:not\(\[type="button"\]\)/.test(s) && n.attrs.type === 'button') return false;
      return true;
    });
  r.querySelectorAll = (sel) => ({
    forEach: (fn) =>
      nodes
        .slice(1)
        .filter((n) => matches(n, sel))
        .forEach(fn),
  });
  return r;
}

test('Q59 扫描：没有名称的按钮、表单控件、图片、弹窗和 tabindex>0 都会被报出来，有名称的不报', () => {
  const r = root(
    el('button', {}, { text: '' }), // 没名称
    el('button', { title: '设置' }), // title 算名称
    el('button', {}, { text: '导入' }),
    el('input', { type: 'text' }), // 没标签
    el('input', { type: 'text', 'aria-label': '搜索' }),
    el('select', {}),
    el('img', { src: 'a.png' }), // 没 alt
    el('img', { src: 'b.png', alt: '' }), // 装饰图
    el('div', { role: 'dialog' }), // 弹窗没名称
    el('div', { role: 'dialog', 'aria-label': '关于' }),
    el('div', { tabindex: '3' }),
    el('div', { role: 'tab' }), // 不能聚焦
    el('div', { role: 'tab', tabindex: '0' }, { text: '一' }),
  );
  const rules = scanA11y(r, null)
    .map((x) => x.rule)
    .sort();
  assert.deepEqual(
    rules,
    ['button-name', 'dialog-name', 'focusable-role', 'image-alt', 'label', 'label', 'tabindex'].sort(),
  );
});

test('Q59 扫描：隐藏的元素（aria-hidden）不检查', () => {
  const hiddenBtn = el('button', {});
  const wrap = el('div', { 'aria-hidden': 'true' }, { children: [hiddenBtn] });
  assert.deepEqual(scanA11y(root(wrap), null), []);
});

test('accessibleName：aria-label > aria-labelledby > 文字 > title', () => {
  const lab = el('span', { id: 'x' }, { text: '标题' });
  const b = el('button', { 'aria-labelledby': 'x' });
  root(lab, b);
  assert.equal(accessibleName(b), '标题');
  assert.equal(accessibleName(el('button', { 'aria-label': 'A', title: 'B' }, { text: 'C' })), 'A');
  assert.equal(accessibleName(el('button', { title: 'B' })), 'B');
});

test('Q59 labelControl：用设置项标题 / 前面的小标题 / placeholder 补 aria-label；已有名称的不动', () => {
  const fieldLabel = el('div', {}, { cls: 'field-label', text: '考试日期' });
  const input = el('input', { placeholder: '如 2026-12-12' });
  const field = el('div', {}, { cls: 'field', children: [fieldLabel, input] });
  field.querySelector = (s) => (s === '.field-label' ? fieldLabel : null);
  input.closest = (s) => (s === '.field' ? field : null);
  input.previousElementSibling = null;
  assert.equal(labelControl(input), true);
  assert.equal(input.attrs['aria-label'], '考试日期（如 2026-12-12）');

  const ctrl = el('span', {}, { cls: 'ctrl-label', text: '题型' });
  const sel = el('select', {});
  sel.closest = () => null;
  sel.previousElementSibling = ctrl;
  ctrl.previousElementSibling = null;
  assert.equal(labelControl(sel), true);
  assert.equal(sel.attrs['aria-label'], '题型');

  const search = el('input', { placeholder: '搜索文章名...' });
  search.closest = () => null;
  search.previousElementSibling = null;
  assert.equal(labelControl(search), true);
  assert.equal(search.attrs['aria-label'], '搜索文章名...');

  const named = el('input', { 'aria-label': '已有' });
  assert.equal(labelControl(named), false);
  const none = el('input', {});
  none.closest = () => null;
  none.previousElementSibling = null;
  assert.equal(labelControl(none), false);
});

test('Q89：axe-core 是开发依赖（不进安装包），界面测试里有 axe-scan、同时保留键盘走查', async () => {
  const fs = await import('node:fs');
  const pkg = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.devDependencies['axe-core']);
  assert.ok(!(pkg.dependencies || {})['axe-core']);
  const views = fs.readFileSync(new URL('../../test/ui/extra-views.cjs', import.meta.url), 'utf8');
  for (const n of ['axe-scan', 'a11y-scan', 'a11y-keyboard']) assert.match(views, new RegExp(`name: '${n}'`));
  assert.match(views, /axe-core\/axe\.min\.js/);
  // 分数颜色走主题变量（原来写死的青色在浅绿底上只有 3.5:1）
  const { scoreColor } = await import('../../src/lib/utils.js');
  assert.deepEqual([95, 85, 75, 10].map(scoreColor), [
    'var(--score-90)',
    'var(--score-80)',
    'var(--score-70)',
    'var(--score-low)',
  ]);
});
