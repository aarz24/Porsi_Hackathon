import test from 'node:test';
import assert from 'node:assert/strict';
import { createAgent } from '../docs/core/agent.js';
import { sensitivity } from '../docs/core/analysis.js';
import { comparison, delayLimit } from '../docs/lab.js';
import { setLanguage } from '../docs/ui.js';

test('strategy tickets show the selected plan’s verified time and buffer in both languages', () => {
  const agent = createAgent({storage:null});
  const edits = [{type:'donor',target:'menteng',fields:{deadline:969}}];
  for (const [lang, label, unit] of [['en','Resilient','min'], ['id','Tangguh','mnt']]) {
    setLanguage(lang);
    try {
      const {html, chosen} = comparison(agent.current, edits, 'resilient');
      const selected = html.match(/<button data-policy="resilient" aria-pressed="true">.*?<\/button>/s)[0];
      assert.equal(html.match(/aria-pressed="true"/g).length, 1);
      assert.ok(selected.includes(label));
      assert.ok(selected.includes(chosen.plan.minutes + ' ' + unit));
      assert.ok(selected.includes(chosen.risk.buffer + ' ' + unit));
    } finally {
      setLanguage('en');
    }
  }
  assert.equal(agent.history.length, 1);
});

test('an empty delay chart never describes zero assigned meals as holding coverage', () => {
  const run = createAgent({storage:null}).current;
  const edits = run.shift.drivers.map(({id}) => ({type:'driver',target:id,fields:{available:false}}));
  const {chosen, html} = comparison(run, edits, 'efficient');
  const rows = sensitivity(chosen.shift, chosen.plan);
  assert.equal(chosen.risk.buffer, null);
  assert.doesNotMatch(html, /NaN|undefined|Infinity/);
  assert.match(delayLimit(rows), /No meals can be assigned/);
  setLanguage('id');
  try {
    assert.match(delayLimit(rows), /belum ada porsi/);
  } finally {
    setLanguage('en');
  }
});
