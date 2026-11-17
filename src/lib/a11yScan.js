/**
 * Q59：自动无障碍扫描（不加依赖，规则取自 axe-core 里最常见、最能自动判定的几条）。
 * 只在界面自检里用（window.__msA11yScan），不进正式界面。
 * 规则：
 *  - button-name：按钮必须有可读名称（文字、aria-label、aria-labelledby 或 title）
 *  - label：input / select / textarea 必须有名称（label、aria-label、aria-labelledby、title）
 *  - image-alt：img 必须有 alt（装饰图用 alt=""）
 *  - dialog-name：role=dialog / alertdialog 必须有 aria-label 或 aria-labelledby
 *  - tabindex：不允许 tabindex > 0（会打乱键盘顺序）
 *  - keyboard-reachable：鼠标变手型的元素必须能用键盘聚焦（原生可聚焦元素或有 tabindex）
 *  - focusable-role：role=button / tab / menuitem 的非原生元素必须能用键盘聚焦（tabindex 已设置）
 * 隐藏的元素（display:none / hidden 属性 / aria-hidden）不检查。
 */
const NATIVE_FOCUSABLE = new Set(['BUTTON', 'A', 'INPUT', 'SELECT', 'TEXTAREA', 'SUMMARY']);

const attr = (el, n) => (el.getAttribute ? el.getAttribute(n) : null);

export function accessibleName(el, doc = el.ownerDocument) {
  const aria = (attr(el, 'aria-label') || '').trim();
  if (aria) return aria;
  const by = attr(el, 'aria-labelledby');
  if (by && doc) {
    const text = by
      .split(/\s+/)
      .map((id) => {
        const n = doc.getElementById(id);
        return n ? (n.textContent || '').trim() : '';
      })
      .join(' ')
      .trim();
    if (text) return text;
  }
  const own = (el.textContent || '').trim();
  if (own && el.tagName !== 'INPUT' && el.tagName !== 'SELECT' && el.tagName !== 'TEXTAREA') return own;
  if (el.labels && el.labels.length) {
    const t = [...el.labels]
      .map((l) => (l.textContent || '').trim())
      .join(' ')
      .trim();
    if (t) return t;
  }
  const wrap = el.closest ? el.closest('label') : null;
  if (wrap && (wrap.textContent || '').trim()) return wrap.textContent.trim();
  return (attr(el, 'title') || '').trim();
}

function hidden(el, view) {
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    if (attr(n, 'aria-hidden') === 'true' || n.hidden) return true;
    const cs = view && view.getComputedStyle ? view.getComputedStyle(n) : null;
    if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return true;
  }
  return false;
}

/** @returns {{ rule: string, selector: string, html: string }[]} */
export function scanA11y(root, view = root.ownerDocument && root.ownerDocument.defaultView) {
  const doc = root.ownerDocument || root;
  const out = [];
  const describe = (el) => {
    const cls =
      typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).join('.') : '';
    return el.tagName.toLowerCase() + cls;
  };
  const add = (rule, el) => out.push({ rule, selector: describe(el), html: (el.outerHTML || '').slice(0, 120) });
  const each = (sel, fn) => root.querySelectorAll(sel).forEach((el) => !hidden(el, view) && fn(el));
  each('button, [role="button"]', (el) => {
    if (!accessibleName(el, doc)) add('button-name', el);
  });
  each('input:not([type="hidden"]):not([type="button"]):not([type="submit"]), select, textarea', (el) => {
    if (!accessibleName(el, doc)) add('label', el);
  });
  each('img', (el) => {
    if (attr(el, 'alt') === null && attr(el, 'role') !== 'presentation') add('image-alt', el);
  });
  each('[role="dialog"], [role="alertdialog"]', (el) => {
    if (!(attr(el, 'aria-label') || attr(el, 'aria-labelledby'))) add('dialog-name', el);
  });
  each('[tabindex]', (el) => {
    if (Number(attr(el, 'tabindex')) > 0) add('tabindex', el);
  });
  each('[role="button"], [role="tab"], [role="menuitem"]', (el) => {
    if (!NATIVE_FOCUSABLE.has(el.tagName) && attr(el, 'tabindex') === null) add('focusable-role', el);
  });
  // 看起来能点（鼠标变手型）、却不能用键盘到达：自己没有 tabindex、也不在原生可聚焦元素里
  if (view && view.getComputedStyle) {
    each('*', (el) => {
      if (NATIVE_FOCUSABLE.has(el.tagName) || attr(el, 'tabindex') !== null) return;
      if (el.closest('button, a, [tabindex], label, summary, select')) return;
      if (view.getComputedStyle(el).cursor !== 'pointer') return;
      if (el.parentElement && view.getComputedStyle(el.parentElement).cursor === 'pointer') return; // 只报最外层
      add('keyboard-reachable', el);
    });
  }
  return out;
}
