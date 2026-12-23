// 生成 src/presets/<id>.js（MAIN world 在 document_start 同步读取的引导配置）
// 用法：node tools/build-presets.mjs
import { readFileSync, writeFileSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const dataFile = path.join(root, 'src', 'presets-data.js');
const outDir = path.join(root, 'src', 'presets');

await import(pathToFileURL(dataFile).href);
const presets = globalThis.__FF_PRESETS__ || [];
if (!presets.length) throw new Error('presets-data.js 未导出 __FF_PRESETS__');

mkdirSync(outDir, { recursive: true });
// 清理旧文件
for (const f of readdirSync(outDir)) {
  if (f.endsWith('.js')) unlinkSync(path.join(outDir, f));
}

for (const p of presets) {
  const boot = {
    presetId: p.id,
    timezone: p.timezone,
    locale: p.locale,
    languages: p.languages,
    fontsMode: p.fontsMode,
    osStyle: p.osStyle
  };
  const code =
    '/* 由 tools/build-presets.mjs 自动生成，请勿手改 */\n' +
    `Object.defineProperty(globalThis, '__FF_BOOT__', { value: ${JSON.stringify(boot)}, writable: true, configurable: true, enumerable: false });\n`;
  writeFileSync(path.join(outDir, p.id + '.js'), code, 'utf8');
  console.log('preset ->', p.id + '.js');
}
console.log('done, total', presets.length);