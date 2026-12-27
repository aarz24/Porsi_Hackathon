import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApi } from '../server/api.js';
import { openDatabase } from '../server/database.js';
import { openRecord } from '../docs/core/commands.js';
import { importNetwork } from '../docs/database.js';

function setup(t) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const api = createApi(db);
  const current = () => api('GET','/api/shifts').shifts[0];
  const path = '/api/shifts/' + current().id;
  const load = () => api('GET',path);
  const command = (command,revision=current().revision) => api('POST',path,{revision,command});
  return { api, current, load, command, path, db };
}
const agent = row => openRecord(row.journal).agent;
const cancelled = {op:'cancel',id:'first',target:'raka'};
const status = code => err => err.status===code;

test('API seeds once, recomputes routes, detects conflicts and keeps reset revisions monotone', t => {
  const { api, load, command, current, db } = setup(t);
  createApi(db);
  assert.equal(api('GET','/api/shifts').shifts.length,1);
  assert.equal(current().revision,1);
  const after=command(cancelled);
  assert.equal(agent(after).current.recovered,60);
  assert.throws(()=>command({op:'reset'},1),status(409));
  assert.throws(()=>command({...cancelled,target:'bimo'}),status(400));
  assert.equal(load().journal,after.journal);
  const next=command({op:'cancel',id:'second',target:'bimo'});
  assert.equal(agent(next).current.plan.matched,88);
  assert.equal(agent(command({op:'undo'})).current.plan.matched,148);
  const reset=command({op:'reset'});
  assert.equal(reset.revision,5);
  assert.equal(agent(reset).canUndo,false);
  assert.throws(()=>command({op:'undo'}),status(400));
});

test('API accepts structured reviewed messages and rejects raw text and forged plans', t => {
  const {command, load, api, path}=setup(t);
  const browser=agent(load());
  const message='Raka, maaf motor mogok. Aku nggak bisa ikut antar.';
  browser.reviewBatch([message,'Bimo baru bisa berangkat jam 16.10.']);
  const changes=browser.prepareBatch();
  assert.equal(browser.canUndo,false);
  assert.ok(!JSON.stringify(changes).includes('mogok'));
  const proposal={op:'message',id:'confirmed',changes};
  for (const unexpected of [{text:message},{plan:{}},{history:[]},{journal:'{}'}]){
    assert.throws(()=>command({...proposal,...unexpected}),status(400));
  }
  assert.throws(()=>command({...proposal,changes:[{...changes[0],raw:message}]}),status(400));
  assert.throws(()=>command({...proposal,changes:[...changes,...changes,...changes]}),status(400));
  assert.throws(()=>command({...proposal,changes:[{...changes[0],fields:{capacity:400}}]}),status(400));
  assert.throws(()=>command({...proposal,changes:[changes[0],{...changes[0],fields:{available:true}}]}),status(400));
  assert.throws(()=>api('POST',path,{command:proposal}),status(400));
  const confirmed=command(proposal,1);
  assert.equal(agent(confirmed).current.plan.matched,136);
  assert.equal(agent(confirmed).current.events.length,2);
  assert.ok(!confirmed.journal.includes('mogok'));
});

test('edits, changes of strategy, restoration and copied networks are checked independently', t => {
  const {api, command, load}=setup(t);
  command({op:'edit',id:'edit',change:{type:'donor',target:'menteng',fields:{deadline:969}}});
  command({op:'simulate',id:'resilient',strategy:'resilient',changes:[]});
  command({op:'simulate',id:'stable',strategy:'stable',changes:[]});
  command({op:'simulate',id:'efficient',strategy:'efficient',changes:[]});
  assert.equal(agent(load()).current.plan.minutes,56);
  const restored=command({op:'restore',index:3,id:'restore'});
  assert.equal(agent(restored).current.plan.minutes,63);
  const runs=agent(restored).history;
  runs.at(-1).plan.matched=999;
  runs.at(-1).shift.drivers.reverse();
  runs.at(-1).shift.drivers[0].name='Untrusted nickname';
  const network=importNetwork({runs});
  const second=api('POST','/api/shifts',{name:'Evening',network});
  assert.equal(agent(second).current.strategy,'stable');
  assert.equal(agent(second).current.plan.matched,148);
  assert.equal(agent(second).current.shift.donors[0].deadline,969);
  assert.ok(!second.journal.includes('Untrusted nickname'));
  assert.deepEqual(load(),restored);
  assert.throws(()=>importNetwork({runs:[]}));
  assert.throws(()=>importNetwork({blocked:true,runs}));
  assert.throws(()=>api('POST','/api/shifts',{name:'bad',network:{...network,plan:{}}}),status(400));
  assert.equal(api('GET','/api/shifts').shifts.length,2);
});

test('invalid API edits and unknown requests never change saved data', t => {
  const {api, command, load}=setup(t);
  const original=load();
  const edit={op:'edit',id:'a',change:{type:'driver',target:'sari',fields:{capacity:0}}};
  for (const cmd of [null,{},[],edit,{op:'restore',index:12,id:'a'},{op:'__proto__'},
    {op:'simulate',changes:[],strategy:'mystery',id:'x'},{...edit,change:{...edit.change,target:'jane'}}]){
    assert.throws(()=>command(cmd),status(400));
  }
  assert.throws(()=>api('GET','/api/elsewhere'),status(404));
  assert.throws(()=>api('POST','/api/shifts',{name:''}),status(400));
  assert.deepEqual(load(),original);
});

test('a damaged database journal blocks read and update without invoking browser recovery', t => {
  const {db, api}=setup(t);
  const row=db.create('Bad snapshot',{...openRecord().snapshot(),journal:'{}'});
  const path='/api/shifts/'+row.id;
  assert.throws(()=>api('GET',path),status(422));
  assert.throws(()=>api('POST',path,{revision:1,command:{op:'reset'}}),status(422));
  assert.deepEqual(db.get(row.id),row);
});
