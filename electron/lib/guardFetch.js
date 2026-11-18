/**
 * Q86：链接检查用的请求函数，和 yt-dlp 下载用同一份代理设置（settings.proxy）。
 * 之前检查用 Node 自带 fetch（不走任何代理），下载却可能走代理：直连不通的网络里检查永远失败（并被静默跳过）。
 * 这里用 Electron 的 net.request + 独立会话：设置了代理就按代理走，没设置就直连（和 yt-dlp 一样）；
 * redirect: 'manual'，拿到状态码和 Location 就中止，不下载正文。
 * 返回值的形状和 fetch 的响应够用的部分一致：{ status, headers: { get }, body: null }。
 */
function createGuardFetch({ electron, proxy = '' }) {
  const { net, session } = electron;
  const rules = String(proxy || '').trim();
  const ses = session.fromPartition('netguard-' + (rules ? Buffer.from(rules).toString('hex').slice(0, 40) : 'direct'));
  const ready = Promise.resolve(ses.setProxy(rules ? { proxyRules: rules } : { mode: 'direct' }));
  return async function guardFetch(url, { signal } = {}) {
    await ready;
    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (fn, v) => {
        if (settled) return;
        settled = true;
        try {
          req.abort();
        } catch (_) {}
        fn(v);
      };
      const req = net.request({ url, method: 'GET', session: ses, redirect: 'manual', useSessionCookies: false });
      req.on('redirect', (status, _method, redirectUrl) =>
        done(resolve, {
          status,
          headers: { get: (k) => (String(k).toLowerCase() === 'location' ? redirectUrl : null) },
          body: null,
        }),
      );
      req.on('response', (res) => {
        const h = res.headers || {};
        const get = (k) => {
          const v = h[String(k).toLowerCase()];
          return Array.isArray(v) ? v[0] : v === undefined ? null : v;
        };
        done(resolve, { status: res.statusCode, headers: { get }, body: null });
      });
      req.on('error', (e) => done(reject, e));
      if (signal) {
        if (signal.aborted) return done(reject, new Error('超时'));
        signal.addEventListener('abort', () => done(reject, new Error('超时')), { once: true });
      }
      req.end();
    });
  };
}

module.exports = { createGuardFetch };
