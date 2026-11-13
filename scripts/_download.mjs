/** 下载小工具：纯 Node（>=20）fetch，不引入依赖。支持 SHA256 校验和失败重试。 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export function sha256File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file)
      .on('data', (b) => h.update(b))
      .on('error', reject)
      .on('end', () => resolve(h.digest('hex')));
  });
}

/** GitHub 下载在国内不稳定：设置 GH_PROXY（例如 https://your-proxy/）后会拼在 github.com 链接前面 */
export function ghUrl(url) {
  const p = process.env.GH_PROXY;
  if (!p || !/^https:\/\/(github\.com|objects\.githubusercontent\.com)\//.test(url)) return url;
  return p.replace(/\/?$/, '/') + url;
}

export async function fetchText(url, { timeout = 30000 } = {}) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeout), redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return res.text();
}

/**
 * 下载到 dest（先写 .part，校验通过再改名）。
 * @param {{sha256?: string, retries?: number, transform?: import('node:stream').Transform}} opts
 */
export async function download(url, dest, { sha256 = '', retries = 2, transform = null, label = '' } = {}) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const part = dest + '.part';
  let lastErr = null;
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(15 * 60 * 1000) });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const total = Number(res.headers.get('content-length')) || 0;
      let got = 0;
      let lastPct = -10;
      const src = Readable.fromWeb(res.body);
      src.on('data', (b) => {
        got += b.length;
        if (total) {
          const pct = Math.floor((got / total) * 100);
          if (pct >= lastPct + 10) {
            lastPct = pct;
            process.stdout.write(`  ${label || path.basename(dest)} ${pct}%\n`);
          }
        }
      });
      const stages = [src];
      if (transform) stages.push(transform);
      stages.push(fs.createWriteStream(part));
      await pipeline(...stages);
      if (sha256) {
        const h = await sha256File(part);
        if (h.toLowerCase() !== sha256.toLowerCase()) throw new Error(`SHA256 不匹配：期望 ${sha256}，实际 ${h}`);
      }
      fs.renameSync(part, dest);
      return dest;
    } catch (e) {
      lastErr = e;
      try {
        fs.unlinkSync(part);
      } catch (_) {}
      if (i < retries) console.log(`  下载失败（${e.message}），重试 ${i + 1}/${retries} …`);
    }
  }
  throw new Error(`下载失败：${url}\n  ${lastErr && lastErr.message}`);
}
