import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('Vercel keeps the server and every browser module while excluding local data', t => {
  // Vercel uses gitignore syntax twice, first relative to the project and
  // then relative to the static output. Isolate the rules from .gitignore.
  const cwd = mkdtempSync(join(tmpdir(), 'porsi-upload-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (args, input) => execFileSync('git', args, { cwd, input, encoding: 'utf8' });
  git(['init', '--quiet']);
  copyFileSync(new URL('../.vercelignore', import.meta.url), join(cwd, '.gitignore'));

  const worker = readFileSync(new URL('../docs/sw.js', import.meta.url), 'utf8');
  const assets = JSON.parse(worker.match(/^const ASSETS = (\[.*\]);$/m)[1]);
  assert.ok(assets.includes('data/shift.js') && assets.includes('data/utterances.js'));
  const required = [
    'package.json', 'package-lock.json', 'vercel.json', 'scripts/cloud-build.js',
    'api/porsi.js', 'cloud/handler.js', 'cloud/auth.js', 'cloud/store.js', 'server/api.js',
    'docs/sw.js', ...assets.map(name => 'docs/' + name), ...assets,
  ];
  const excluded = [
    '.env', '.env.local', '.env.production', '.vercel/project.json', 'build/archive.zip',
    'data/porsi.sqlite', 'data/porsi.sqlite-shm', 'data/porsi.sqlite-wal',
    'data/private.json', 'data/backups/shift.json', 'backup.sqlite3', 'team.db', 'server.log',
  ];
  const input = [...required, ...excluded].join('\n') + '\n';
  const ignored = git(['-c', 'core.excludesFile=', 'check-ignore', '--stdin'], input);
  assert.deepEqual(ignored.trim().split(/\r?\n/).sort(), excluded.sort());
});
