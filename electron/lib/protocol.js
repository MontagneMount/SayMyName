/**
 * 3.3 浏览器插件 → 桌面端：自定义协议 mshadow://import?url=...&start=...&end=...
 * 网页也能构造这种链接，所以这里只做严格解析，真正导入前界面上一定要用户确认。
 */
const { isPrivateHostname } = require('./netGuard');

const PROTOCOL = 'mshadow';
const MAX_LEN = 4096;
const MAX_SEC = 24 * 3600;

function num(v) {
  if (v == null || v === '') return null;
  if (!/^\d{1,6}(\.\d{1,3})?$/.test(String(v))) return NaN;
  return Number(v);
}

/** 解析协议链接；不合法返回 null。结果 { url, start, end, range }（range 是给 2.5.3 用的「开始-结束」秒数字符串） */
function parseProtocolUrl(raw) {
  const s = String(raw || '');
  if (!s || s.length > MAX_LEN) return null;
  let u;
  try {
    u = new URL(s);
  } catch (_) {
    return null;
  }
  if (u.protocol !== PROTOCOL + ':') return null;
  // mshadow://import?… 和 mshadow:import?… 都认
  const action = (u.hostname || u.pathname.replace(/^\/+/, '')).replace(/\/+$/, '').toLowerCase();
  if (action !== 'import') return null;
  const target = u.searchParams.get('url') || '';
  let t;
  try {
    t = new URL(target);
  } catch (_) {
    return null;
  }
  if (!/^https?:$/.test(t.protocol) || !t.hostname || t.username || t.password) return null;
  // 不让网页借插件让桌面端去请求内网：这里先挡住主机名本身就是本机 / 内网的写法；
  // 域名解析和跳转在真正导入前由 netGuard.checkPublicUrl 再查一遍（审查 2026-11-17）
  if (isPrivateHostname(t.hostname)) return null;
  const start = num(u.searchParams.get('start'));
  const end = num(u.searchParams.get('end'));
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  let range = '';
  if (start != null || end != null) {
    if (start == null || end == null || end - start < 1 || end > MAX_SEC) return null;
    range = `${Math.floor(start)}-${Math.ceil(end)}`;
  }
  return { url: t.toString(), start, end, range };
}

/** 从命令行参数里找协议链接（Windows 上第二个实例启动时 URL 在 argv 里） */
function protocolArg(argv) {
  return (argv || []).find((a) => typeof a === 'string' && a.toLowerCase().startsWith(PROTOCOL + ':')) || null;
}

/** 插件端也用同一个规则拼链接（extension/background.js 里有一份同样的实现） */
function buildProtocolUrl({ url, start, end } = {}) {
  const q = new URLSearchParams({ url });
  if (start != null && end != null) {
    q.set('start', String(Math.max(0, Math.floor(start))));
    q.set('end', String(Math.ceil(end)));
  }
  return `${PROTOCOL}://import?${q.toString()}`;
}

module.exports = { PROTOCOL, parseProtocolUrl, protocolArg, buildProtocolUrl };
