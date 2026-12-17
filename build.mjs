// SPDX-License-Identifier: MIT
import { readFile, writeFile, mkdir } from 'node:fs/promises';
const here = new URL('.', import.meta.url);
const read = name => readFile(new URL(name, here), 'utf8');
const license = await read('LICENSE') + '\n' + await read('python/LICENSE-UNICODE.txt');
if (license.includes('-->')) throw new Error('Unexpected comment end in license');
const css = await read('style.css');
let html = (await read('index.html')).replace('<link rel="stylesheet" href="style.css">', () => '<style>\n' + css + '\n</style>');
for (const name of ['grid.js', 'python/variants.js', 'engine.js', 'mixed.js', 'ui.js']) {
  const code = await read(name);
  if (/<\/script/i.test(code)) throw new Error('Unexpected script end in ' + name);
  html = html.replace('<script src="' + name + '"></script>', () => '<script>\n' + code + '\n</script>');
}
html = html.replace('<meta charset="utf-8">', m => m + '\n<!--\n' + license + '-->');
html = html.replaceAll(" 'self' 'unsafe-inline'", " 'unsafe-inline'");
if (/<(?:script|link)\b[^>]+(?:src|href)\s*=/i.test(html)) throw new Error('Unbundled resource');
await mkdir(new URL('dist/', here), {recursive: true});
await writeFile(new URL('dist/mosaic-lens.html', here), html);
console.log('Built dist/mosaic-lens.html');
