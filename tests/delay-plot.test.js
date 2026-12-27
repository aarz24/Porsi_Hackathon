import test from 'node:test';
import assert from 'node:assert/strict';
import { createAgent } from '../docs/core/agent.js';
import { sensitivity } from '../docs/core/analysis.js';
import { chart } from '../docs/delay-plot.js';
import { setLanguage } from '../docs/ui.js';

test('the delay plot links each coverage change to its first affected minute', t => {
  t.after(() => setLanguage('en'));
  const agent = createAgent({ storage: null });
  agent.cancel('first', 'raka');
  const { shift, plan } = agent.current;
  const rows = sensitivity(shift, plan, 'bimo');
  assert.deepEqual([...chart(rows).matchAll(/data-delay="(\d+)"/g)].map(m => m[1]), ['10','13']);
  setLanguage('id');
  const plot = chart(rows);
  assert.match(plot, /data-delay="10">\+10 mnt → 136 porsi/);
  assert.match(plot, /data-delay="13">\+13 mnt → 88 porsi/);
});

test('an empty shift has a flat, finite plot without phantom coverage stops', () => {
  const agent = createAgent({ storage: null });
  for (const id of ['raka','bimo','dewi','sari']) agent.cancel('cancel-' + id, id);
  const { shift, plan } = agent.current;
  const plot = chart(sensitivity(shift, plan));
  assert.doesNotMatch(plot, /NaN|undefined|Infinity|data-delay=/);
  assert.match(plot, /class="plot-matched">0</);
  assert.match(plot, /class="plot-fixed">0</);
});
