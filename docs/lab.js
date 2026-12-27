import { t, time, minutes, meals, btn, entity, strategies, policy, objective, role, fieldInputs, readFields } from './ui.js';
import { simulate, recommend, sensitivity } from './core/analysis.js';
import { changesBetween } from './core/state.js';
import { assignmentChanges } from './core/planner.js';
import { avatar, icon } from './art.js';
import { routeList, recommendation } from './views.js';
import { chart, markDelay, bindPlot } from './delay-plot.js';
import { pendingEdits, pickupComparison } from './preview.js';
import { timeline } from './routes.js';

export function comparison(run, changes, strategy) {
  const plans=strategies.map(key=>simulate(run.shift,changes,{strategy:key,previous:run.plan}));
  const chosen=plans[strategies.indexOf(strategy)];
  const metrics=[
    [t('Assigned','Terjadwal'),p=>p.matched+' / '+meals(p.offered)],
    [t('Drive & load','Jalan & muat'),p=>minutes(p.minutes)],
    [t('Tightest buffer','Sisa waktu terpendek'),(_,risk)=>minutes(risk.buffer)],
    [t('Changed pickups','Perubahan jemput'),p=>assignmentChanges(run.plan,p)]
  ];
  const html=`<div class="grid3 policies" role="group" aria-label="${t('Strategies','Strategi')}">
    <div class="lab-labels" aria-hidden="true">
      <b>${t('Strategy','Strategi')}</b>${metrics.map(([label])=>`<span>${label}</span>`).join('')}
    </div>
    ${plans.map(({plan,risk},i)=>{
      const key=strategies[i];
      return `<button data-policy="${key}" aria-pressed="${key===strategy}"><span class="space"><b>${policy(key)}</b>${icon(key===strategy?'check':['bolt','shield','route'][i])}</span>
        <small>${objective(key)}</small>
        ${metrics.map(([label,read])=>`<span class="lab-stat"><span>${label}</span><b>${read(plan,risk)}</b></span>`).join('')}
      </button>`;
    }).join('')}</div>
    <p class="lab-objective" aria-hidden="true"><b>${policy(strategy)}</b> · ${objective(strategy)}</p>`;
  return {chosen,html};
}

export function delayLimit(rows,driver) {
  if(!rows[0].matched) return t('No meals can be assigned even without a delay.','Tanpa keterlambatan pun, belum ada porsi yang bisa dijadwalkan.');
  const loss=rows.find(row=>row.matched<rows[0].matched);
  if(!loss) return t('Coverage holds through the full 30-minute test.','Cakupan tetap sama selama uji 30 menit.');
  const last=loss.delay-1;
  const lost=meals(rows[0].matched-loss.matched);
  if(driver){
    const by=time(driver.readyAt+last);
    return t(`${driver.name} can leave as late as ${by} WIB. One more minute would leave ${lost} uncovered.`,
      `${driver.name} bisa berangkat hingga ${by} WIB. Satu menit kemudian, ${lost} tidak lagi terjadwal.`);
  }
  return t(`Coverage holds through +${minutes(last)}. One more minute puts ${lost} out of reach.`,
    `Cakupan tetap sama hingga +${minutes(last)}. Satu menit lagi membuat ${lost} tidak terjangkau.`);
}

export function lab(root,run,apply,snapshot) {
  const s=run.shift;
  let {base=structuredClone(s),strategy=run.strategy,selected='all',delay=0}=snapshot??{};
  let changes=[], curve=[];
  let worker, sequence=0, recommendations=[], preview;
  const q=selector=>root.querySelector(selector);
  const canDelayBimo=entity(s,'driver','bimo').available;
  root.innerHTML=`<div class="lab-draft">
    <section class="lab-examples">
      <h2>${t('Try a scenario','Coba skenario')}</h2>
      <p>${t('Each example replaces your preview and starts from the current shift.','Setiap contoh mengganti pratinjau dan dimulai dari sif saat ini.')}</p>
      <button data-demo="cancel">${avatar('raka')}${t('Raka cancels','Raka batal')}${icon('arrow')}</button>
      <button data-demo="delay" ${canDelayBimo?'':'disabled'}>${avatar('bimo')}${t('Raka cancels, Bimo is 10 min late','Raka batal, Bimo terlambat 10 menit')}${icon('arrow')}</button>
      ${canDelayBimo?'':`<small>${t('Bimo is unavailable on this shift.','Bimo tidak tersedia pada sif ini.')}</small>`}
      <button data-demo="buffer">${icon('building')}${t('Menteng pickup by 16:09','Jemput di Menteng paling lambat 16.09')}${icon('arrow')}</button>
    </section>
    <section class="lab-plot paper-sheet paper-tear" tabindex="-1">
      <div class="space kicker">
        <h2>${t('Assigned meals','Porsi terjadwal')}</h2>
        <span>${t('Preview only','Pratinjau')}</span>
      </div>
      <div class="space lab-result">
        <span id="forecast" role="img"></span><span id="lab-shortage"></span>
      </div>
      <div class="lab-controls">
        <label>${t('Affected driver','Pengemudi terdampak')}<select id="late"></select></label>
        <div>
          <div class="space"><label for="delay">${t('Departure delay','Keterlambatan')}</label><output for="delay" id="delay-value"></output></div>
          <input type="range" id="delay" min="0" max="30" value="0">
        </div>
      </div>
      <div id="sweep"></div>
      <p id="impact" aria-live="polite"></p>
      <details id="pickup-breakdown">
        <summary>${t('Compare pickups','Bandingkan penjemputan')}</summary>
        <div id="pickup-results"></div>
      </details>
    </section>
    <form id="scenario-edit">
      <h2>${t('Edit a driver or stop','Ubah pengemudi atau lokasi')}</h2>
      <p class="muted">${t('Add edits to this preview before applying them to the shift.','Tambahkan perubahan ke pratinjau sebelum menerapkannya ke sif.')}</p>
      <label>${t('Driver, pickup or receiver','Pengemudi, penjemputan, atau penerima')}<select id="subject">${['driver','donor','receiver'].map(type=>`<optgroup label="${role(type)}">${s[type+'s'].map(x=>`<option value="${type}/${x.id}">${x.name}</option>`).join('')}</optgroup>`).join('')}</select></label>
      <div id="scenario-fields"></div>
      <div class="inline">
        <button type="submit">${icon('plus')}${t('Add change','Tambahkan perubahan')}</button>
        <button type="button" class="plain" data-clear-fields hidden>${t('Reset fields','Atur ulang isian')}</button>
      </div>
      <p id="editor-hint" role="status" hidden>${t('Add this edit or reset the fields to continue.','Tambahkan perubahan ini atau atur ulang isian untuk melanjutkan.')}</p>
    </form>
    </div>
    <section class="lab-review">
      <div id="edits"></div>
      <div id="recovery"></div>
      <div class="space lab-compare"><h2>${t('Compare strategies','Bandingkan strategi')}</h2>
        <p>${t('Each strategy assigns as many meals as possible. Pick a priority for ties.','Semua strategi menjadwalkan porsi sebanyak mungkin. Pilih prioritas jika hasilnya sama.')}</p>
      </div>
      <div id="policies"></div>
      <div class="space lab-confirm"><b id="lab-selection" tabindex="-1"></b><div class="inline">${btn('discard',t('Discard','Buang'))}${btn('apply',t('Apply changes','Terapkan'),'check','primary')}</div></div>
      <button type="button" class="link" data-finish-edit hidden>${t('Finish your draft edit before applying','Selesaikan usulan perubahan sebelum menerapkan')}${icon('edit')}</button>
    </section>
    <section class="lab-routes paper-sheet">
      <h2>${t('Proposed routes','Usulan rute')}</h2>
      <div id="preview-plan"></div>
    </section>`;
  function editFields(){
    const [type,id]=q('#subject').value.split('/');
    q('#scenario-fields').innerHTML=fieldInputs(type,entity(base,type,id));
  }
  function impact(){
    if(!curve.length) return;
    const row=curve[delay];
    markDelay(root,curve,delay);
    q('#impact').textContent=t(`At +${delay} min, fixed routes cover ${row.frozen}. Replanning covers ${row.matched}.`,
      `Pada +${delay} mnt, rute tetap mencakup ${row.frozen}. Setelah dihitung ulang menjadi ${row.matched}.`);
  }
  function sweep(){
    worker?.terminate();
    const token=++sequence;
    curve=[];
    q('#sweep').textContent=t('Checking delays…','Memeriksa keterlambatan…');
    q('#impact').textContent='';
    const {plan}=simulate(base,[],{strategy,previous:run.plan});
    const done=rows=>{
      if(token!==sequence) return;
      worker?.terminate();
      curve=rows;
      q('#sweep').innerHTML=chart(rows)+`<p id="delay-limit">${delayLimit(rows,entity(base,'driver',selected))}</p>`;
      bindPlot(root,setDelay);
      impact();
    };
    const local=()=>done(sensitivity(base,plan,selected,{strategy}));
    if(location.protocol==='file:' || document.documentElement.hasAttribute('data-portable') || !globalThis.Worker) return local();
    try{
      worker=new Worker('./worker.js',{type:'module'});
      worker.onmessage=e=>done(e.data);
      worker.onerror=e=>{e.preventDefault(); if(token===sequence) local();};
      worker.postMessage({shift:base,plan,driver:selected,strategy});
    } catch { local(); }
  }
  function recalc(){
    const draft=structuredClone(base);
    for(const d of draft.drivers){
      if(d.available && (selected==='all'||selected===d.id)){
        if(d.readyAt+delay>=1440) d.available=false;
        else d.readyAt+=delay;
      }
    }
    changes=changesBetween(s,draft);
    const {chosen,html}=comparison(run,changes,strategy);
    preview=chosen;
    q('#policies').innerHTML=html;
    q('#delay-value').textContent='+'+minutes(delay);
    q('#delay').setAttribute('aria-valuetext',minutes(delay));
    q('#edits').innerHTML=pendingEdits(s,base,selected,delay);
    q('#pickup-results').innerHTML=pickupComparison(run,chosen);
    q('#pickup-breakdown').hidden=!q('#pickup-results').childElementCount;
    q('#forecast').innerHTML=`${run.plan.matched} → <span class="amount">${chosen.plan.matched}</span>`;
    q('#forecast').setAttribute('aria-label',t(`Current ${run.plan.matched}, preview ${meals(chosen.plan.matched)}`,`Saat ini ${run.plan.matched}, pratinjau ${meals(chosen.plan.matched)}`));
    const shortage=chosen.plan.offered-chosen.plan.matched;
    q('#lab-shortage').textContent=chosen.plan.offered?shortage+t(' unmatched',' belum terjadwal'):t('No active offers','Tidak ada tawaran aktif');
    q('#lab-shortage').classList.toggle('has-shortage',shortage>0);
    q('#lab-selection').textContent=policy(strategy)+' · '+chosen.plan.matched+' / '+meals(chosen.plan.offered);
    recommendations=recommend(draft,chosen.plan,{strategy});
    q('#recovery').innerHTML=recommendations.length?`<h2>${t('Recovery options','Opsi pemulihan')}</h2><p>${t('Select one to preview it. Confirm changed limits with the coordinator.','Pilih untuk pratinjau. Konfirmasikan perubahan batas dengan koordinator.')}</p>
      <div class="samples">${recommendations.map((r,i)=>`<button data-remedy="${i}">${recommendation(draft,r)}${icon('arrow')}</button>`).join('')}</div>`:'';
    q('#preview-plan').innerHTML=routeList(chosen,false)+(chosen.plan.routes.length?timeline(draft,chosen.plan).replaceAll('data-driver=', 'disabled data-static='):'');
    syncEditor();
    impact();
  }
  function refresh(reloadEditor=true){
    const drivers=base.drivers.filter(d=>d.available);
    if(!drivers.length) delay=0;
    // A driver-specific delay must never spread to everyone when that driver is removed.
    if(selected!=='all'&&!drivers.some(d=>d.id===selected)){
      selected='all';
      delay=0;
    }
    q('#late').innerHTML=`<option value="all">${t('All available drivers','Semua pengemudi tersedia')}</option>`+drivers.map(d=>`<option value="${d.id}" ${d.id===selected?'selected':''}>${d.name}</option>`).join('');
    q('#delay').value=delay;
    q('#delay').disabled=q('#late').disabled=!drivers.length;
    if(reloadEditor)editFields();
    recalc();
    sweep();
  }
  function setDelay(value){
    delay=value;
    q('#delay').value=delay;
    recalc();
  }
  function syncEditor(){
    const subject=q('#subject').value;
    const item=entity(base,...subject.split('/'));
    const fields=q('#scenario-fields');
    const dirty=!!fields.querySelector(':invalid')||
      Object.entries(readFields(fields)).some(([key,value])=>item[key]!==value);
    // Only added edits enter the projection. Never save a partial form silently.
    q('#subject').disabled=dirty;
    q('#editor-hint').hidden=q('[data-clear-fields]').hidden=q('[data-finish-edit]').hidden=!dirty;
    q('[data-action="apply"]').disabled=dirty||(!changes.length&&strategy===run.strategy);
    for(const option of root.querySelectorAll('[data-remedy]'))option.disabled=dirty;
    for(const button of root.querySelectorAll('[data-revert]')){
      button.disabled=dirty&&button.dataset.revert.startsWith(subject+'/');
    }
  }
  function revert(button){
    const key=button.dataset.revert;
    const index=[...root.querySelectorAll('[data-revert]')].indexOf(button);
    if(key==='delay')setDelay(0);
    else{
      const [type,id,field]=key.split('/');
      entity(base,type,id)[field]=entity(s,type,id)[field];
      refresh(q('#subject').value===type+'/'+id);
    }
    const left=root.querySelectorAll('[data-revert]:enabled');
    (left[Math.min(index,left.length-1)]??q('#lab-selection')).focus({preventScroll:true});
  }
  q('#scenario-edit').onsubmit=e=>{
    e.preventDefault();
    const [type,id]=q('#subject').value.split('/');
    Object.assign(entity(base,type,id),readFields(q('#scenario-fields')));
    refresh(false);
  };
  q('#scenario-fields').oninput=q('#scenario-fields').onchange=syncEditor;
  q('#subject').onchange=()=>{editFields();syncEditor();};
  q('#late').onchange=e=>{selected=e.target.value; recalc();sweep();};
  q('#delay').oninput=e=>setDelay(Number(e.target.value));
  root.onclick=e=>{
    const button=e.target.closest('button');
    if(!button||button.disabled)return;
    const {demo,policy:key,action,remedy}=button.dataset;
    if(button.hasAttribute('data-clear-fields')){
      editFields();
      syncEditor();
      q('#subject').focus({preventScroll:true});
      return;
    }
    if(button.hasAttribute('data-finish-edit'))return q('#scenario-fields [name]').focus();
    if(button.dataset.revert)return revert(button);
    if(button.dataset.delay!==undefined)return setDelay(Number(button.dataset.delay));
    if(key) {strategy=key; recalc();sweep();q('[data-policy="'+key+'"]').focus({preventScroll:true});}
    if(action==='apply') apply(changes,strategy,preview);
    if(action==='discard'||demo){
      base=structuredClone(s);delay=0;selected='all';strategy=run.strategy;
      if(demo==='buffer') entity(base,'donor','menteng').deadline=969;
      if(demo==='cancel'||demo==='delay') entity(base,'driver','raka').available=false;
      if(demo==='delay'){selected='bimo';delay=10;}
      refresh();
    }
    if(remedy!==undefined) {
      const option=recommendations[Number(remedy)];
      base=structuredClone(preview.shift);
      Object.assign(entity(base,option.type,option.target),option.fields);
      delay=0;refresh();
      q('.lab-plot').focus({preventScroll:true});
      q('.lab-plot').scrollIntoView({block:'start'});
    }
  };
  if(snapshot) q('#subject').value=snapshot.subject;
  refresh();
  if(snapshot?.inputs) for(const el of root.querySelectorAll('#scenario-fields [name]')){
    if(el.type==='checkbox') el.checked=snapshot.inputs[el.name];
    else el.value=snapshot.inputs[el.name];
  }
  syncEditor();
  return {
    snapshot(){
      const inputs={};
      for(const el of root.querySelectorAll('#scenario-fields [name]')){
        inputs[el.name]=el.type==='checkbox'?el.checked:el.value;
      }
      return {base,strategy,selected,delay,subject:q('#subject').value,inputs};
    },
    dispose(){sequence++;worker?.terminate();root.onclick=null;}
  };
}
