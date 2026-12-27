import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../server/database.js';
import { createApi } from '../server/api.js';
import { openRecord } from '../docs/core/commands.js';
import { randomBytes } from 'node:crypto';

test('an online backup includes committed WAL data but drops active sessions and invitations', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'porsi-backup-'));
  t.after(() => rmSync(dir, {recursive:true,force:true}));
  const filename = join(dir, 'shifts.sqlite');
  const db = openDatabase(filename);
  try {
    const api = createApi(db);
    const path = '/api/shifts/' + db.list()[0].id;
    const before = api('POST', path, { revision:1, command:{op:'cancel',id:'first',target:'raka'} });
    const password = randomBytes(24).toString('hex');
    const owner = await db.accounts.setup('owner', password);
    db.accounts.invite(owner.token);
    execFileSync(process.execPath,[fileURLToPath(new URL('../server/backup.js',import.meta.url))],{
      env:{...process.env,PORSI_DB:filename}
    });
    api('POST',path,{revision:2,command:{op:'reset'}});
    const folder = join(dir,'backups');
    const names = readdirSync(folder);
    assert.equal(names.length,1);
    const backup = openDatabase(join(folder,names[0]));
    try {
      const loaded = createApi(backup)('GET',path);
      assert.deepEqual(loaded,before);
      assert.equal(openRecord(loaded.journal).agent.current.recovered,60);
      assert.equal(db.list()[0].revision,3);
      assert.equal(backup.accounts.user(owner.token),null);
      const fresh = await backup.accounts.login('owner',password);
      assert.equal(backup.accounts.team(fresh.token).pending,0);
      assert.equal(db.accounts.team(owner.token).pending,1);
    } finally { backup.close(); }
  } finally { db.close(); }
});
