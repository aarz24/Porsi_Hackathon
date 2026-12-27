import { randomUUID } from 'node:crypto';
import { execute, openRecord } from '../docs/core/commands.js';

function error(status, message) {
  return Object.assign(new Error(message), { status });
}
function check(condition) {
  if (!condition) throw error(400, 'Invalid shift update.');
}
function object(input, allowed) {
  check(input && typeof input === 'object' && !Array.isArray(input));
  check(Object.keys(input).every(key => allowed.includes(key)));
}

function change(input, message = false) {
  object(input, message ? ['type', 'target', 'fields', 'model'] : ['type', 'target', 'fields']);
  const { type, fields, model } = input;
  check(['driver', 'donor', 'receiver'].includes(type) && typeof input.target === 'string');
  const count = type === 'receiver' ? 'capacity' : 'meals';
  object(fields, type === 'driver' ? ['available', 'readyAt', ...(message ? [] : ['capacity'])]
    : ['active', 'deadline', count]);
  check(Object.keys(fields).length);
  if (message) {
    object(model, ['label', 'margin']);
    check(['offer', 'request', 'available', 'cancel', 'delay'].includes(model.label));
    if (type !== 'driver') check(fields.active === true && 'deadline' in fields && count in fields);
  }
}

const keys = {
  edit: ['id', 'change'], cancel: ['id', 'target'], message: ['id', 'changes'],
  simulate: ['id', 'changes', 'strategy'], restore: ['id', 'index'], undo: [], reset: [],
};

function validate(command) {
  check(typeof command?.op === 'string' && Object.hasOwn(keys, command.op));
  const { op, changes, strategy } = command;
  object(command, ['op', ...keys[op]]);
  check(keys[op].every(key => Object.hasOwn(command, key)));
  if (op === 'edit') change(command.change);
  if (op === 'message' || op === 'simulate') {
    check(Array.isArray(changes) && changes.length <= (op === 'message' ? 5 : 12));
    if (op === 'simulate') check(['efficient', 'resilient', 'stable'].includes(strategy));
    for (const item of changes) change(item, op === 'message');
  }
}

export function read(journal) {
  if (!journal) throw error(422, 'The saved shift is unreadable.');
  try { return openRecord(journal); }
  catch { throw error(422, 'Could not verify the saved shift. Its data was left intact.'); }
}

function apply(record, command) {
  validate(command);
  try {
    execute(record.agent, command);
  } catch {
    throw error(400, 'The change is invalid for this shift.');
  }
  const state = record.snapshot();
  // Reopen exactly the bytes that will be committed, including restore and undo.
  read(state.journal);
  return state;
}

// Both database backends accept the same commands and recompute the plan here.
export function newShiftState(body) {
  object(body, ['name', 'network']);
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  check(name && [...name].length <= 60 && !/[\u0000-\u001f\u007f]/u.test(name) && name.isWellFormed());
  const fresh = openRecord();
  if (body.network === undefined) return { name, state: fresh.snapshot() };
  object(body.network, ['changes', 'strategy']);
  const state = apply(fresh, { op: 'simulate', id: randomUUID(), ...body.network });
  return { name, state };
}

export function prepareUpdate(body) {
  object(body, ['revision', 'command']);
  check(Number.isSafeInteger(body.revision) && body.revision > 0);
  return journal => apply(read(journal), body.command);
}

export function createApi(db) {
  if (!db.list().length) db.create('Jakarta', openRecord().snapshot());

  return function handle(method, path, body, user = null) {
    if (path === '/api/shifts') {
      if (method === 'GET') return { shifts: db.list() };
      if (method === 'POST') {
        const { name, state } = newShiftState(body);
        return db.create(name, state, user?.username);
      }
    }
    const activity = /^\/api\/shifts\/([a-f0-9-]{36})\/activity$/.exec(path);
    if (activity && method === 'GET') {
      const row = db.get(activity[1]);
      return { revision: row.revision, entries: db.activity(row.id) };
    }
    const match = /^\/api\/shifts\/([a-f0-9-]{36})$/.exec(path);
    if (match) {
      const id = match[1];
      if (method === 'GET') {
        const row = db.get(id);
        read(row.journal);
        return row;
      }
      if (method === 'POST') {
        const transform = prepareUpdate(body);
        return db.update(id, body.revision, transform, body.command?.op, user?.username);
      }
    }
    throw error(404, 'Unknown database endpoint.');
  };
}
