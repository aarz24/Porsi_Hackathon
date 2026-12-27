// Shift revisions survive undo and run-history pruning. Keep attribution
// independent of the current set of accounts and retained dispatch runs.
export const activitySchema = `
  CREATE TABLE IF NOT EXISTS shift_activity (
    shift_id TEXT NOT NULL REFERENCES shifts(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL CHECK(revision > 0),
    action TEXT NOT NULL CHECK(action IN ('create','edit','cancel','message','simulate','restore','undo','reset')),
    username TEXT CHECK(length(username) BETWEEN 3 AND 32 AND username NOT GLOB '*[^a-z0-9._-]*'),
    updated_at TEXT NOT NULL,
    PRIMARY KEY (shift_id, revision)
  ) STRICT;
`;

export function createActivity(db) {
  const insert = db.prepare(`
    INSERT INTO shift_activity (shift_id, revision, action, username, updated_at)
    VALUES (?, ?, ?, ?, ?)`);
  const prune = db.prepare(`
    DELETE FROM shift_activity WHERE shift_id = ? AND revision IN (
      SELECT revision FROM shift_activity WHERE shift_id = ?
      ORDER BY revision DESC LIMIT -1 OFFSET 30
    )`);
  const reset = db.prepare('DELETE FROM shift_activity WHERE shift_id = ? AND revision < ?');
  const read = db.prepare(`
    SELECT revision, action, username, updated_at AS updatedAt
    FROM shift_activity WHERE shift_id = ? ORDER BY revision DESC LIMIT 30`);

  return {
    // The caller supplies the shift write's transaction and timestamp.
    record(shiftId, revision, action, username, updatedAt) {
      if (typeof updatedAt !== 'string' || new Date(updatedAt).toISOString() !== updatedAt) {
        throw new Error('Expected a UTC shift timestamp');
      }
      insert.run(shiftId, revision, action, username, updatedAt);
      if (action === 'reset') reset.run(shiftId, revision);
      else prune.run(shiftId, shiftId);
    },
    list(shiftId) {
      return read.all(shiftId).map(row => ({ ...row }));
    },
  };
}
