/**
 * 网页版示范素材：从桌面版的示范包（welcome）和场景对话包里挑 3 篇（A1 欢迎词、A2 点餐、B1 航班延误），
 * 去掉配音，打成一个很小的 .mspack，再转成 base64 写进 src/platform/webDemoData.js，打包时直接进网页版代码，不用再发请求。
 * 用法：node scripts/build-web-demo.mjs（素材包改了之后重新跑一次）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { importWebPack, exportWebPack } from '../src/platform/webPack.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PICK = [
  ['resources/demo/demo.mspack', ['welcome']],
  ['resources/packs/scenes.mspack', ['scenes-sc-03-ordering-food', 'scenes-sc-13-delayed-flight']],
];
const docs = [];
for (const [file, only] of PICK) {
  const r = importWebPack(new Uint8Array(fs.readFileSync(path.join(root, file))), { only });
  docs.push(...r.docs.map((d) => ({ ...d, id: d.pack.docId })));
}
const out = exportWebPack(docs, {
  meta: { id: 'ms-web-demo', title: '网页版示范', license: 'CC0-1.0', source: 'original' },
  app: { version: 'web' },
});
const b64 = Buffer.from(out.bytes).toString('base64');
const js = `// 由 scripts/build-web-demo.mjs 生成，不要手改：网页版第一次打开时导入的示范素材（.mspack，只有文字和时间轴）\nexport const WEB_DEMO_DOCS = ${docs.length};\nexport const WEB_DEMO_B64 =\n  '${b64}';\n`;
fs.writeFileSync(path.join(root, 'src', 'platform', 'webDemoData.js'), js);
console.log(`网页版示范素材：${docs.length} 篇，${out.bytes.length} 字节 → src/platform/webDemoData.js`);
