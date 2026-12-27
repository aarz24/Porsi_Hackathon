import { newShiftState, prepareUpdate, read } from '../server/api.js';

function fail(status = 502) {
  throw Object.assign(new Error('Cloud database request failed.'), { status });
}

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const summary = 'id,name,revision,updated_at,matched,offered,blocked';
const fields = 'id,name,revision,updated_at,journal';

function info(row) {
  return { id: row.id, name: row.name, revision: row.revision, updatedAt: row.updated_at };
}

// Reads run as the signed-in user under RLS. Only the fixed commit procedure
// receives a secret key, and no client-supplied journal reaches that call.
export function createStore({ url, key, secret, fetch: request = globalThis.fetch }) {
  async function rest(path, headers, body) {
    const response = await request(url + '/rest/v1/' + path, {
      method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body),
      redirect: 'error', signal: AbortSignal.timeout(8000), cache: 'no-store',
    });
    if (!response.ok) {
      if (body && [400,403,404,409].includes(response.status)) {
        const error = await response.json().catch(() => null);
        if (error?.code === 'PT' + response.status) fail(response.status);
      }
      if (!body && [401,403].includes(response.status)) fail(response.status);
      if (response.status === 429) fail(429);
      fail();
    }
    return response.json();
  }

  function select(session, path) {
    return rest(path, { apikey: key, Authorization: 'Bearer ' + session.accessToken });
  }

  async function member(session) {
    if (!uuid.test(session.id)) fail(401);
    const [row] = await select(session,
      'porsi_members?select=user_id,username,role&user_id=eq.' + session.id + '&limit=1');
    if (!row || row.user_id !== session.id || !['owner', 'member'].includes(row.role)) return null;
    return { id: row.user_id, username: row.username, role: row.role };
  }

  async function commit(actor, id, expected, name, state, action) {
    const { matched, offered } = state.history.at(-1).plan;
    const result = await rest('rpc/porsi_commit', {
      apikey: secret, 'Content-Type': 'application/json',
    }, {
      p_actor: actor, p_id: id, p_expected: expected, p_name: name,
      p_journal: state.journal, p_matched: matched, p_offered: offered,
      p_blocked: state.blocked, p_action: action,
    });
    const row = Array.isArray(result) ? result[0] : result;
    if (!row || !uuid.test(row.id) || (id && row.id !== id) ||
        row.revision !== expected + 1 || row.journal !== state.journal) fail();
    return { ...info(row), journal: row.journal };
  }

  async function shifts(session, method, route, body) {
    if (route === 'shifts') {
      if (method === 'GET') {
        const rows = await select(session, 'porsi_shifts?select=' + summary + '&order=created_at.asc,id.asc');
        return { shifts: rows.map(row => ({
          ...info(row), matched: row.matched, offered: row.offered, blocked: row.blocked,
        })) };
      }
      const { name, state } = newShiftState(body);
      return commit(session.id, null, 0, name, state, 'create');
    }
    const parts = route.split('/');
    const [resource, id, detail] = parts;
    if (resource !== 'shifts' || !uuid.test(id)) fail(404);
    if (parts.length === 3 && detail === 'revision' && method === 'GET') {
      const [row] = await select(session, 'porsi_shifts?select=revision&id=eq.' + id + '&limit=1');
      if (!row) fail(404);
      return { revision: row.revision };
    }
    if (parts.length === 3 && detail === 'activity' && method === 'GET') {
      const rows = await select(session, 'porsi_activity?select=revision,action,username,updated_at' +
        '&shift_id=eq.' + id + '&order=revision.desc&limit=30');
      if (!rows.length) fail(404);
      return { revision: rows[0].revision, entries: rows.map(row => ({
        revision: row.revision, username: row.username, action: row.action, updatedAt: row.updated_at,
      })) };
    }
    if (parts.length !== 2) fail(404);
    const transform = method === 'POST' ? prepareUpdate(body) : null;
    const [row] = await select(session, 'porsi_shifts?select=' + fields + '&id=eq.' + id + '&limit=1');
    if (!row) fail(404);
    if (!transform) {
      read(row.journal);
      return { ...info(row), journal: row.journal };
    }
    if (row.revision !== body.revision) fail(409);
    // The SQL function rechecks this revision under lock after computation.
    return commit(session.id, id, row.revision, null, transform(row.journal), body.command.op);
  }
  return { member, shifts };
}
