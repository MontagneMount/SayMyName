// 2026-11-30 作品集整理：README 引用的截图都在、链接的文档都在；安装包带上 LICENSE / 第三方声明 / ffmpeg 许可
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { require } from './_helpers.mjs';

const root = path.dirname(require.resolve('../../package.json'));
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('README：截图和相对链接都存在；写明上游、MIT、维护者邮箱、未签名提示', () => {
  const s = read('README.md');
  const links = [...s.matchAll(/\]\(((?!https?:|#)[^)]+)\)/g)].map((m) => decodeURI(m[1]));
  assert.ok(links.length >= 10);
  for (const l of links) assert.ok(fs.existsSync(path.join(root, l)), l);
  const shots = links.filter((l) => l.startsWith('docs/screenshots/'));
  assert.ok(shots.length >= 6);
  for (const f of shots) assert.ok(fs.statSync(path.join(root, f)).size < 300 * 1024, f + ' 太大');
  assert.match(s, /01revolution\/M-shadow_studio/);
  assert.match(s, /MIT/);
  assert.match(s, /wang19903387297@gmail\.com/);
  assert.match(s, /没有代码签名/);
  assert.match(s, /not code-signed/);
});

test('使用指南：相对链接都存在', () => {
  const s = read('docs/使用指南.md');
  for (const m of s.matchAll(/\]\(((?!https?:|#)[^)]+)\)/g))
    assert.ok(fs.existsSync(path.join(root, 'docs', decodeURI(m[1]))), m[1]);
});

test('安装包带许可文件：LICENSE、THIRD_PARTY_NOTICES、ffmpeg GPL 许可', () => {
  const pkg = require('../../package.json');
  const extra = pkg.build.extraResources.map((e) => `${e.from}->${e.to}`);
  assert.ok(extra.includes('LICENSE->LICENSE.txt'));
  assert.ok(extra.includes('THIRD_PARTY_NOTICES.md->THIRD_PARTY_NOTICES.md'));
  assert.ok(extra.includes('node_modules/ffmpeg-static/ffmpeg.LICENSE->bin/ffmpeg.LICENSE.txt'));
  // Windows 上 ffmpeg-static 下载的是 ffmpeg.exe，许可文件叫 ffmpeg.exe.LICENSE
  assert.ok(extra.includes('node_modules/ffmpeg-static/ffmpeg.exe.LICENSE->bin/ffmpeg.LICENSE.txt'));
  assert.match(read('LICENSE'), /Copyright \(c\) 2026 01revolution/);
  // 保留上游版权行，在其后加上本分叉的版权行
  assert.match(
    read('LICENSE'),
    /Copyright \(c\) 2026 01revolution\nCopyright \(c\) 2026 Xilun Wang \(MontagneMount\)\n/,
  );
});

test('README 链到 v2.0.0-alpha.4 发布页和 GitHub Pages 网页版；Pages 工作流构建 dist-web', () => {
  const md = read('README.md');
  assert.ok(md.includes('https://github.com/MontagneMount/SayMyName/releases/tag/v2.0.0-alpha.4'));
  assert.ok(md.includes('https://montagnemount.github.io/SayMyName/'));
  const wf = read('.github/workflows/pages.yml');
  assert.match(wf, /branches: \[main\]/);
  assert.match(wf, /npm run build:web/);
  assert.match(wf, /path: dist-web/);
  assert.match(wf, /actions\/deploy-pages@v4/);
});

test('安装包文件名不带空格，和 README 写的一致（GitHub 会把空格换成点）', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.build.nsis.artifactName, 'M-shadow-Studio-Setup-${version}.exe');
  const name = pkg.build.nsis.artifactName.replace('${version}', pkg.version);
  assert.ok(!/\s/.test(name));
  assert.ok(read('README.md').includes('`' + name + '`'), 'README 里要写出实际的安装包文件名');
});
