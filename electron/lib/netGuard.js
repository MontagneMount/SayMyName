/**
 * 审查 2026-11-17：浏览器插件（mshadow://）发来的链接不能让桌面端去请求内网。
 * 之前只看输入的主机名；现在还会解析域名（所有地址都要是公网）并手动跟随跳转、每一跳都检查。
 * 局限：真正下载交给 yt-dlp，它自己再解析和跳转，DNS 重绑定之类仍可能绕过，所以导入前一定要用户确认。
 */
const dns = require('dns');
const net = require('net');

function v4ToInt(ip) {
  return ip.split('.').reduce((a, b) => a * 256 + Number(b), 0);
}
const V4_BLOCK = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
].map(([base, bits]) => [v4ToInt(base), bits]);

/** 内网 / 本机 / 保留地址返回 true（IPv4、IPv6、IPv4 映射的 IPv6） */
function isPrivateIp(ip) {
  const s = String(ip || '')
    .replace(/^\[|\]$/g, '')
    .toLowerCase();
  if (net.isIPv4(s)) {
    const n = v4ToInt(s);
    return V4_BLOCK.some(([base, bits]) => Math.floor(n / 2 ** (32 - bits)) === Math.floor(base / 2 ** (32 - bits)));
  }
  if (net.isIPv6(s)) {
    if (s === '::' || s === '::1') return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s);
    if (mapped) return isPrivateIp(mapped[1]);
    if (/^::ffff:[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(s)) return true; // ::ffff:7f00:1 这类写法，保守拒绝
    const head = parseInt(s.split(':')[0] || '0', 16);
    if ((head & 0xfe00) === 0xfc00) return true; // fc00::/7 唯一本地
    if ((head & 0xffc0) === 0xfe80) return true; // fe80::/10 链路本地
    if ((head & 0xff00) === 0xff00) return true; // 组播
    return false;
  }
  return false;
}

/** 主机名本身就是本机 / 内网写法 */
function isPrivateHostname(host) {
  const h = String(host || '')
    .toLowerCase()
    .replace(/\.$/, '');
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  return isPrivateIp(h);
}

/** 链接检查没做完（连不上、超时、解析失败）：不是「内网地址」，可以重试 */
class LinkCheckIncomplete extends Error {
  constructor(cause) {
    const why = (cause && (cause.code || cause.message)) || String(cause || '');
    super('链接检查未完成：' + why);
    this.code = 'LINK_CHECK_INCOMPLETE';
  }
}

/** 域名解析出的所有地址都必须是公网地址 */
async function assertPublicHost(host, { lookup = dns.promises.lookup } = {}) {
  const h = String(host || '').replace(/^\[|\]$/g, '');
  if (isPrivateHostname(h)) throw new Error('不能导入本机或内网地址');
  if (net.isIP(h)) return [h];
  let addrs;
  try {
    addrs = await lookup(h, { all: true, verbatim: true });
  } catch (e) {
    throw new LinkCheckIncomplete(e);
  }
  const list = (Array.isArray(addrs) ? addrs : [addrs]).map((a) => (a && a.address) || a).filter(Boolean);
  if (!list.length) throw new LinkCheckIncomplete('没有解析到地址');
  if (list.some(isPrivateIp)) throw new Error('这个网址解析到了本机或内网地址，不能导入');
  return list;
}

/**
 * 检查链接和它的跳转链：每一跳都只能是 http(s)、公网地址；最多 maxHops 跳。返回最终地址。
 * fetchImpl 用 redirect: 'manual'，只读响应头（拿到就中止，不下载正文）。
 */
async function checkPublicUrl(url, { fetchImpl = globalThis.fetch, lookup, maxHops = 5, timeoutMs = 8000 } = {}) {
  let cur = String(url || '');
  for (let hop = 0; hop <= maxHops; hop++) {
    let u;
    try {
      u = new URL(cur);
    } catch (_) {
      throw new Error('网址格式不对');
    }
    if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw new Error('只支持 http / https 网址');
    await assertPublicHost(u.hostname, { lookup });
    if (!fetchImpl) return u.toString();
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    let r;
    try {
      r = await fetchImpl(u.toString(), { method: 'GET', redirect: 'manual', signal: ctrl.signal });
    } catch (e) {
      clearTimeout(t);
      // Q86：检查没做完就不放行（之前网络不通时静默跳过，检查走直连、下载走代理时检查会一直被跳过）。
      // 任务失败后队列里有「重试」。
      throw new LinkCheckIncomplete(e);
    }
    clearTimeout(t);
    try {
      if (r.body && r.body.cancel) r.body.cancel().catch(() => {});
    } catch (_) {}
    const loc = r.status >= 300 && r.status < 400 && r.headers && r.headers.get && r.headers.get('location');
    if (!loc) return u.toString();
    cur = new URL(loc, u).toString();
  }
  throw new Error('跳转次数太多');
}

module.exports = { LinkCheckIncomplete, isPrivateIp, isPrivateHostname, assertPublicHost, checkPublicUrl };
