/**
 * 准备打包要带的外部程序：resources/bin/ffmpeg.exe、resources/bin/yt-dlp.exe
 * 用法：npm run prepare:bin          （已存在就跳过）
 *       npm run prepare:bin -- --force（强制重新下载）
 *
 * ffmpeg：优先复制 ffmpeg-static 安装时已下载的二进制；没有的话从 FFMPEG_BINARIES_URL
 *         （默认 npmmirror 镜像）下载 ffmpeg-static 同版本的构建。
 * yt-dlp：从 GitHub Releases 下载，并用官方 SHA2-256SUMS 校验。
 *         YTDLP_VERSION 指定版本（默认 latest），GH_PROXY 可设置 GitHub 加速前缀。
 * 下载不了时，也可以手动把这两个文件放进 resources/bin/。
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { download, fetchText, ghUrl, sha256File } from './_download.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN = path.join(ROOT, 'resources', 'bin');
const force = process.argv.includes('--force');
const platform = process.env.TARGET_PLATFORM || 'win32';
const exe = platform === 'win32' ? '.exe' : '';

function have(file) {
  try {
    return fs.statSync(file).size > 1024 * 1024;
  } catch (_) {
    return false;
  }
}

async function prepareFfmpeg() {
  const dest = path.join(BIN, `ffmpeg${exe}`);
  if (have(dest) && !force) {
    console.log(`[ffmpeg] 已存在，跳过：${dest}`);
    return;
  }
  let staticPath = '';
  try {
    staticPath = require('ffmpeg-static');
  } catch (_) {}
  if (platform === process.platform && staticPath && have(staticPath)) {
    fs.mkdirSync(BIN, { recursive: true });
    fs.copyFileSync(staticPath, dest);
    console.log(`[ffmpeg] 已从 ffmpeg-static 复制：${staticPath}`);
  } else {
    const pkg = require('ffmpeg-static/package.json');
    const tag = process.env.FFMPEG_BINARY_RELEASE || pkg['ffmpeg-static']['binary-release-tag'];
    const base = process.env.FFMPEG_BINARIES_URL || 'https://cdn.npmmirror.com/binaries/ffmpeg-static';
    const url = `${base.replace(/\/$/, '')}/${tag}/ffmpeg-${platform}-x64.gz`;
    console.log(`[ffmpeg] 下载 ${url}`);
    await download(ghUrl(url), dest, { transform: zlib.createGunzip(), label: 'ffmpeg' });
    try {
      fs.chmodSync(dest, 0o755);
    } catch (_) {}
  }
  console.log(`[ffmpeg] SHA256 ${await sha256File(dest)}`);
}

async function prepareYtdlp() {
  const name = platform === 'win32' ? 'yt-dlp.exe' : platform === 'darwin' ? 'yt-dlp_macos' : 'yt-dlp_linux';
  const dest = path.join(BIN, `yt-dlp${exe}`);
  if (have(dest) && !force) {
    console.log(`[yt-dlp] 已存在，跳过：${dest}`);
    return;
  }
  const ver = process.env.YTDLP_VERSION || 'latest';
  const base =
    ver === 'latest'
      ? 'https://github.com/yt-dlp/yt-dlp/releases/latest/download'
      : `https://github.com/yt-dlp/yt-dlp/releases/download/${ver}`;
  let sha = '';
  try {
    const sums = await fetchText(ghUrl(`${base}/SHA2-256SUMS`));
    const line = sums.split(/\r?\n/).find((l) => l.trim().endsWith(` ${name}`) || l.trim().endsWith(`*${name}`));
    sha = line ? line.trim().split(/\s+/)[0] : '';
  } catch (e) {
    console.log(`[yt-dlp] 拿不到 SHA2-256SUMS（${e.message}）`);
  }
  if (!sha && !process.env.ALLOW_UNVERIFIED) {
    throw new Error('[yt-dlp] 没有校验值，已停止。确认来源可信后可以设置 ALLOW_UNVERIFIED=1 再试，或手动放文件。');
  }
  console.log(`[yt-dlp] 下载 ${base}/${name}`);
  await download(ghUrl(`${base}/${name}`), dest, { sha256: sha, label: 'yt-dlp' });
  try {
    fs.chmodSync(dest, 0o755);
  } catch (_) {}
  console.log(`[yt-dlp] 校验通过 SHA256 ${sha || '(未校验)'}`);
}

let failed = false;
for (const step of [prepareFfmpeg, prepareYtdlp]) {
  try {
    await step();
  } catch (e) {
    failed = true;
    console.error(e.message);
  }
}
if (failed) {
  console.error('\n有文件没准备好。可以重试，设置 GH_PROXY 走加速，或者手动把文件放进 resources\\bin\\。');
  process.exit(1);
}
console.log('\nresources/bin 准备完成。');
