import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { posix } from 'node:path';
import { Script } from 'node:vm';

const bytes = name => readFileSync('docs/' + name);
const read = name => bytes(name).toString('utf8');
const dataURL = (name, type) => 'data:' + type + ';base64,' + bytes(name).toString('base64');

// The app and its worker use a small, acyclic set of named ES module imports.
// The portable edition uses the synchronous simulation fallback instead.
const built = new Map();
const visiting = new Set();
function include(name) {
  if (built.has(name)) return built.get(name).symbol;
  if (visiting.has(name)) throw new Error('Circular import in ' + name);
  visiting.add(name);
  const source = read(name);
  const names = [...source.matchAll(/^export (?:const|(?:async )?function) (\w+)/gm)].map(m => m[1]);
  const code = source.replace(/^export /gm, '').replace(/^import (\{[^}]+\}) from '(.+?)';$/gm,
    (_, fields, from) => 'const ' + fields + ' = ' + include(posix.join(posix.dirname(name), from)) + ';');
  if (/^(import|export) /m.test(code)) throw new Error('Unexpected dependency in ' + name);
  const symbol = 'module' + built.size;
  built.set(name, { symbol, code: 'const ' + symbol + ' = (() => {\n' + code +
    '\nreturn {' + names.join(',') + '};\n})();' });
  visiting.delete(name);
  return symbol;
}

function portable() {
  include('app.js');
  // Reuse the favicon URL in the app templates so the JPEG is embedded once.
  const script = '"use strict";\nconst logoUrl = document.querySelector("link[rel=icon]").href;\n' +
    [...built.values()].map(m => m.code).join('\n').replaceAll('src="./porsi.jpg"', 'src="${logoUrl}"');
  new Script(script, { filename: 'Porsi.html' }); // Syntax only, never run the UI during build.
  const licenses = readdirSync('docs/fonts').filter(name => name.endsWith('-LICENSE.txt'))
    .sort().map(name => read('fonts/' + name)).join('\n').replaceAll('&', '&amp;').replaceAll('<', '&lt;');
  const html = read('index.html')
    .replace('<html ', '<html data-portable ')
    .replace('./porsi.jpg', dataURL('porsi.jpg', 'image/jpeg'))
    .replace(/ *<link rel="manifest" href="\.\/manifest\.webmanifest">\r?\n/, '')
    .replace(/<link rel="stylesheet" href="\.\/([\w.-]+\.css)">/g, (_, file) => {
      const css = read(file).replace(/url\(\s*['"]?(?:\.\/)?(fonts\/[\w.-]+\.woff2)['"]?\s*\)/g,
        (_, font) => 'url("' + dataURL(font, 'font/woff2') + '")');
      if (/url\(/i.test(css.replace(/url\(['"]?data:[^)]+\)/g, ''))) {
        throw new Error('External style asset in ' + file);
      }
      return '<style>' + css + '</style>';
    })
    .replace('<script type="module" src="./app.js"></script>', () =>
      '<template id="font-licenses">' + licenses + '</template>\n<script>\n' +
      script.replace(/<\/script/gi, '<\\/script') + '\n</script>')
    .replace(/(?:\.\/)(porsi|scooter)\.svg/g, (_, image) => dataURL(image + '.svg', 'image/svg+xml'));
  if (/(?:href|src)="\.\//.test(html)) throw new Error('Unbundled asset in portable demo');
  return html;
}

// Keep the service worker in sync with the hosted modules and their static assets.
// Never include a user's journal, the standalone bundle, or unrelated files.
function publicFiles(directory = '') {
  return readdirSync('docs/' + directory, { withFileTypes: true }).flatMap(entry => {
    const name = posix.join(directory, entry.name);
    if (entry.isDirectory()) return publicFiles(name);
    return entry.isFile() ? [name] : [];
  });
}

function worker() {
  const assets = publicFiles()
    .filter(name => name !== 'sw.js' && /\.(?:html|js|css|webmanifest|svg|png|jpg|woff2|txt)$/.test(name))
    .sort();
  const source = read('sw.js');
  const header = /^const VERSION = '[\w-]+';\r?\nconst ASSETS = \[.*\];$/m;
  if (!header.test(source)) throw new Error('Missing service worker build header');
  const revision = createHash('sha256').update(source.replace(header, ''));
  for (const name of assets) revision.update(name + '\0').update(bytes(name));
  const version = revision.digest('hex').slice(0, 20);
  return source.replace(header, "const VERSION = '" + version + "';\nconst ASSETS = " + JSON.stringify(assets) + ';');
}

const bundle = portable();
const serviceWorker = worker();
writeFileSync('Porsi.html', bundle);
writeFileSync('docs/sw.js', serviceWorker);
console.log('Built Porsi.html and the offline cache in docs/sw.js');
