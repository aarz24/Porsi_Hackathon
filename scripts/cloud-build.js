import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

// Only publish browser assets. Never read environment variables or copy the
// server, the SQLite database, the offline worker or local configuration.
const worker = readFileSync('docs/sw.js', 'utf8');
const files = new Set(JSON.parse(worker.match(/^const ASSETS = (\[.*\]);$/m)[1]));
if (!files.has('index.html') || !files.has('app.js')) throw Error('Run npm run build first.');
mkdirSync('dist', { recursive: true });
for (const name of readdirSync('dist', { recursive: true, withFileTypes: true })) {
  const path = (name.parentPath + '/' + name.name).replaceAll('\\', '/').slice(5);
  if (name.isSymbolicLink() || (!name.isDirectory() && !files.has(path))) {
    throw Error('Unexpected file in dist. Build in a clean checkout.');
  }
}
for (const name of files) {
  if (!/^(?:(?:core|data|icons|fonts)\/)?[\w-]+\.(?:html|js|css|webmanifest|svg|png|jpg|woff2|txt)$/.test(name)
      || name === 'sw.js') throw Error('Unexpected asset in the offline manifest');
  const dest = 'dist/' + name;
  mkdirSync(dirname(dest), { recursive: true });
  if (name === 'index.html') {
    const source = readFileSync('docs/index.html', 'utf8');
    const html = source.replace('<head>', '<head>\n  <meta name="porsi-storage" content="supabase">')
      .replace('A bilingual, local dispatch simulator', 'A bilingual team dispatch simulator');
    if (!html.includes('name="porsi-storage" content="supabase"')) throw Error('Cloud mode missing');
    writeFileSync(dest, html);
  } else copyFileSync('docs/' + name, dest);
}
console.log('Built', files.size, 'cloud assets in dist/. Vercel serves /api/porsi separately.');
