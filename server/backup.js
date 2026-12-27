import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { filename } from './paths.js';

// SQLite includes committed WAL pages in this consistent online snapshot.
const source = new DatabaseSync(filename, { readOnly: true });
const folder = join(dirname(filename), 'backups');
const target = join(folder, 'porsi-' + new Date().toISOString().replaceAll(':', '-') + '.sqlite');
try {
  source.prepare('SELECT revision FROM shifts LIMIT 1').get();
  mkdirSync(folder, { recursive: true });
  source.prepare('VACUUM INTO ?').run(target);
} finally {
  source.close();
}
const copy = new DatabaseSync(target);
try {
  // A restored backup keeps users but must not revive sessions or invitations.
  if (copy.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='auth_sessions'").get()) {
    copy.exec('PRAGMA secure_delete=ON; BEGIN; DELETE FROM auth_sessions; DELETE FROM auth_invites; COMMIT; VACUUM;');
  }
  if (copy.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
      copy.prepare('PRAGMA foreign_key_check').get()) throw new Error('Backup verification failed.');
  console.log('Verified SQLite backup · ' + target);
} finally {
  copy.close();
}
