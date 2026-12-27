import test from 'node:test';
import assert from 'node:assert/strict';
import { createAgent } from '../docs/core/agent.js';
import { inbox, samples } from '../docs/inbox.js';
import { setLanguage } from '../docs/ui.js';

test('the inbox groups confirmed messages by plan and preserves replay positions across other edits', () => {
  const agent = createAgent({storage:null});
  agent.reviewBatch(samples[6].split('\n'));
  agent.confirmBatch('three');
  agent.applyBatch('strategy', [], 'resilient');
  agent.review(samples[3]);
  agent.confirm('returned');

  const html = inbox(agent.history);
  assert.deepEqual([...html.matchAll(/data-replay="(\d+)"/g)].map(m=>m[1]), ['3','1']);
  assert.equal(html.match(/class="mail-change"/g).length, 4);
  assert.match(html, /136 \/ 178 meals matched/);
  assert.match(html, /178 \/ 178 meals matched/);
  assert.match(html, /Departure time/);
  assert.ok(!html.includes(samples[0]));
});

test('an unconfirmed draft and non-message edits stay out of the localized inbox history', () => {
  const agent = createAgent({storage:null});
  agent.cancel('test', 'raka');
  agent.review(samples[3]);
  setLanguage('id');
  try {
    const empty = inbox(agent.history);
    assert.match(empty, /Belum ada pesan terkonfirmasi/);
    assert.doesNotMatch(empty, /data-replay/);
    agent.confirm('returned');
    const confirmed = inbox(agent.history);
    assert.match(confirmed, /data-replay="2"/);
    assert.match(confirmed, /porsi terjadwal/);
    assert.match(confirmed, /Buka rencana/);
    assert.doesNotMatch(confirmed, /Belum ada pesan terkonfirmasi/);
  } finally {
    setLanguage('en');
  }
});
