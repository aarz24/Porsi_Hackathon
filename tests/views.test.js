import test from 'node:test';
import assert from 'node:assert/strict';
import { dispatch, network, compare, routeDetail, logView } from '../docs/views.js';
import { createAgent } from '../docs/core/agent.js';

test('dispatch comparison and cancellation render calculated values', () => {
  const agent = createAgent({ storage: null });
  const fresh = agent.current;
  assert.match(dispatch(fresh), /\+28 with Porsi/);
  assert.match(compare(fresh), /120 \/ 148/);
  assert.match(network(fresh.shift), /Inactive/);
  agent.cancel('first', 'raka');
  const replanned = agent.current;
  const html = dispatch(replanned);
  assert.match(html, /Was Raka/);
  assert.match(html, /Was Bimo/);
  assert.match(html, /recovered 60/);
  assert.match(routeDetail(replanned, 'bimo'), /16:11 \+ 3 min loading \+ 11 min drive = 16:25/);
  assert.match(logView(agent.history, false), /Rejected options/);
});

test('recovery projections never alter availability or create stale actions', () => {
  const agent = createAgent({ storage: null });
  agent.cancel('r', 'raka');
  agent.cancel('b', 'bimo');
  const current = agent.current;
  const view = dispatch(current);
  assert.match(view, /If Raka returns, 60 more meals/);
  assert.deepEqual(current, agent.current);
  agent.cancel('d', 'dewi');
  agent.cancel('s', 'sari');
  const empty = dispatch(agent.current);
  assert.match(empty, /No feasible assignments/);
  assert.equal(empty.includes('data-driver='), false);
});

test('raw user text cannot enter rendered logs', () => {
  const agent = createAgent({ storage: null });
  agent.review('Raka, maaf motor mogok. Aku nggak bisa ikut antar. <img data-private>');
  agent.confirm('corrected', { type: 'driver', target: 'raka', fields: { available: false } });
  assert.equal(logView(agent.history, false).includes('data-private'), false);
});
