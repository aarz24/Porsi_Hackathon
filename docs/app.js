import { openAgent } from './core/agent.js';
import { execute } from './core/commands.js';
import { hasDatabase, isCloud, listShifts, latestRevision, loadShift, saveShift, newShift, importNetwork, databaseBadge, shiftManager } from './database.js';
import { icon } from './art.js';
import { language, setLanguage, t, esc, time, meals, btn, controls, entity, fieldInputs, readFields, tabNames, policy, sourceLabel } from './ui.js';
import { dispatch, network, routeDetail, logView, compare, routeList, recommendation } from './views.js';
import { visualization } from './routes.js';
import { recommend, simulate } from './core/analysis.js';
import { projectChange, networkChange, projectRestore, cancellationReview, planReview, runComparison } from './review.js';
import { inbox, composer, samples, reviewCards, bindReview } from './inbox.js';
import { lab, comparison } from './lab.js';
import { insights } from './insights.js';
import { enableUpdates } from './pwa.js';
import { authenticate, openTeam, showActivity, logout } from './team.js';

const $=selector=>document.querySelector(selector);
const uid=()=>globalThis.crypto?.randomUUID?.()??Date.now()+'-'+Math.floor(Math.random()*1e8);
const panel=$('#panel'), detail=$('#route-dialog'), content=$('#content');
const symbols=['grid','inbox','flask','people','chart','log'];
let agent,tab,mode='map',before=false,simulation,readReview,confirm,updateApp,zoom=1;
let mobileOpen=false,db=null,busy=false;
const mobile=matchMedia('(max-width: 760px)');
const narrowMap=matchMedia('(max-width: 590px)');
try {setLanguage(localStorage.getItem('porsi.lang'));} catch {}
function remember(key,value){
  try{localStorage.setItem('porsi.'+key,value);}catch{}
}
function currentTab(){
  const page=location.hash.slice(1);
  return Object.hasOwn(tabNames(),page)?page:'dispatch';
}
function acceptShift({agent:next,info}){
  const url=new URL(location.href);
  url.searchParams.set('shift',info.id);
  history.replaceState(null,'',url);
  agent=next;
  db=info;
  $('#db-alert').hidden=true;
  $('#db-alert').replaceChildren();
  content.inert=false;
  $('#heading').inert=false;
}
function databaseAlert(error){
  panel.close();detail.close();
  if(mobileOpen){mobileOpen=false;top();}
  const alert=$('#db-alert');
  alert.innerHTML=`<span></span>${btn('reload-shift',t('Reload shift','Muat ulang sif'),'reset','primary')}`;
  alert.querySelector('span').textContent=error.message;
  alert.hidden=false;
  content.inert=true;
  $('#heading').inert=true;
  alert.querySelector('button').focus();
  alert.scrollIntoView({block:'nearest'});
}
// Warn on a newer revision without interrupting a draft or silently replacing
// a review in progress. The server always checks the revision again at write.
async function checkRevision(){
  const current=db;
  const idle=()=>!document.hidden && !busy && !mobileOpen && !panel.open && !detail.open
    && $('#db-alert').hidden && tab!=='simulation' && tab!=='inbox';
  if(!idle())return;
  try{
    const revision=await latestRevision(current.id);
    if(db!==current||!idle())return;
    if(revision!==current.revision){
      databaseAlert(Error(t('This plan has changed in another session. Reload before using assignments.',
        'Rencana berubah di sesi lain. Muat ulang sebelum menggunakan penugasan.')));
    }
  }catch(error){
    if(db===current&&idle())databaseAlert(error);
  }
}
async function runRequest(fn){
  busy=true;
  document.body.classList.add('busy');
  const saving=$('#db-saving');
  saving.textContent=isCloud()?t('Connecting to Supabase…','Menghubungkan ke Supabase…'):t('Connecting to SQLite…','Menghubungkan ke SQLite…');
  saving.hidden=false;
  try{return await fn();}
  catch(error){
    if(error.status===400)report(error);
    else databaseAlert(error);
    return null;
  }finally{
    saving.hidden=true;
    document.body.classList.remove('busy');
    busy=false;
  }
}
async function applyCommand(command,note){
  if(db){
    if(!$('#db-alert').hidden)return;
    const form=panel.querySelector('form');
    let saved;
    if(form){
      form.inert=true;
      panel.setAttribute('aria-busy','true');
      panel.querySelector('.save-state').textContent=t('Saving shift…','Menyimpan sif…');
    }
    try{saved=await runRequest(()=>saveShift(db,command));}
    finally{
      if(form){
        form.inert=false;
        panel.removeAttribute('aria-busy');
        const status=panel.querySelector('.save-state');
        if(status)status.textContent='';
      }
    }
    if(!saved)return;
    acceptShift(saved);
  }else execute(agent,command);
  navigate('dispatch',agent.current?note:'');
}
async function switchShift(id){
  const loaded=await runRequest(()=>loadShift(id));
  if(!loaded)return;
  acceptShift(loaded);
  navigate('dispatch',isCloud()?t('Team shift loaded.','Sif tim dimuat.'):t('Loaded from SQLite.','Dimuat dari SQLite.'));
}
async function createShiftFromForm(){
  const name=$('#shift-name').value.trim();
  const source=$('#shift-source').value;
  if(!name)throw Error(t('Enter a name.','Isi nama sif.'));
  let network;
  if(source==='copy')network=importNetwork({runs:agent.history,blocked:!agent.current});
  if(source==='file'){
    const file=$('#shift-file').files[0];
    if(!file||file.size>4000000)throw Error(t('Choose a JSON file up to 4 MB.','Pilih berkas JSON hingga 4 MB.'));
    let value;
    try{value=JSON.parse(await file.text());}
    catch{throw Error(t('Could not read the JSON file.','Berkas JSON tidak terbaca.'));}
    network=importNetwork(value);
  }
  const created=await runRequest(()=>newShift(name,network));
  if(!created)return;
  acceptShift(created);
  navigate('dispatch',isCloud()?t('Team shift created.','Sif tim dibuat.'):t('Shift created in SQLite.','Sif dibuat di SQLite.'));
}
function top(){
  const current=agent.current;
  const tabs=tabNames();
  document.documentElement.lang=language();
  document.title=tabs[tab]+' · Porsi';
  document.body.classList.toggle('open-menu',mobileOpen);
  $('#workspace').inert=mobileOpen;
  $('.skip').inert=mobileOpen;
  $('.skip').textContent=t('Skip to workspace','Ke ruang kerja');
  const logo = `<img class="wordmark" src="./porsi.jpg" alt="Porsi" width="128" height="68">`;
  const langs=`<div class="switch languages">${['en','id'].map(k=>btn('lang',k.toUpperCase(),'','',`data-lang="${k}" aria-pressed="${language()===k}"`)).join('')}</div>`;
  const nav=Object.keys(tabs).map((key,i)=>`<button data-tab="${key}" title="${tabs[key]}" aria-label="${tabs[key]}" ${key===tab?'aria-current="page"':''}>${icon(symbols[i])}<span>${tabs[key]}</span></button>`).join('');
  const settings=t('Settings','Pengaturan');
  $('#shell').innerHTML=`<button class="shade" data-action="menu" aria-label="${t('Close menu','Tutup menu')}"></button>
    <div id="sidebar" class="sidebar">
      <div class="brand">${logo}${btn('menu','','close','plain mobile-only',`aria-label="${t('Close menu','Tutup menu')}"`)}</div>
      <nav aria-label="${t('Workspace','Ruang kerja')}">${nav}</nav>
      <div class="side-end">${mobile.matches?'':langs}
      ${btn('settings','<span>'+settings+'</span>','settings','plain',`aria-label="${settings}" title="${settings}"`)}</div>
    </div>`;
  const tools=`<div class="inline tools">
    ${btn('undo','<span>'+t('Undo','Urungkan')+'</span>','undo','plain',`aria-label="${t('Undo','Urungkan')}" title="${t('Undo','Urungkan')}" ${agent.canUndo?'':'disabled'}`)}
    ${btn('reset','<span>'+t('Reset','Atur ulang')+'</span>','reset','plain',`aria-label="${t('Reset','Atur ulang')}" title="${t('Reset','Atur ulang')}"`)}
    </div>`;
  $('#toolbar').innerHTML=`${mobile.matches?`<div class="mobile-head">
    ${btn('menu','','menu','plain',`aria-label="${t('Open menu','Buka menu')}" aria-controls="sidebar" aria-expanded="${mobileOpen}"`)}
    ${logo}${tools}${langs}</div>`:''}
    <div class="shift-meta">
      ${db?databaseBadge(db):`<span class="inline city">${icon('pin')}Jakarta</span>`}<span class="clock">16:00 WIB</span>
      <span class="sim">${t('Simulated shift','Sif simulasi')}</span>
      ${updateApp?btn('update',t('Update','Perbarui'),'bolt','tinted'):''}
    </div>
    ${mobile.matches?'':tools}
    <div class="actions">${btn('cancel',t('Test cancellation','Uji pembatalan'),'cancel','',current?.plan.routes.length?'':'disabled')}
    ${btn('message',t('New message','Pesan baru'),'message','primary',current?'':'disabled')}</div>`;
  $('#heading').classList.toggle('visually-hidden',tab==='dispatch'&&!!current);
  const hint={
    inbox:t('Review volunteer messages before they change the plan.','Periksa pesan relawan sebelum mengubah rencana.'),
    simulation:t('Test a change before you apply it to this shift.','Uji perubahan sebelum menerapkannya pada sif ini.'),
    network:t('Choose a driver or site to edit availability, quantities or times.','Pilih pengemudi atau lokasi untuk mengubah ketersediaan, jumlah, atau waktu.'),
    insights:t('Check meal coverage, spare capacity and tight deadlines.','Periksa cakupan porsi, sisa kapasitas, dan tenggat terdekat.'),
    log:t('Inspect a run to compare plans or restore a previous shift.','Periksa rencana untuk membandingkan hasil atau memulihkan sif sebelumnya.')
  }[tab];
  $('#heading').innerHTML=`<h1 id="title">${tabs[tab]}</h1>${hint&&(current||tab==='log')?`<p>${hint}</p>`:''}`;
  $('#foot').textContent=t('Simulated shift · Estimated travel times. Porsi cannot verify food safety or delivery.',
    'Simulasi sif · Waktu perjalanan adalah perkiraan. Porsi tidak memverifikasi keamanan pangan atau pengiriman.');
}
function paint(notice='',draft){
  simulation?.dispose();simulation=null;zoom=1;
  top();
  const run=agent.current, history=agent.history;
  $('#notice').textContent=notice;
  $('#warning').textContent=agent.getWarning(language());
  if(tab==='log'){
    content.innerHTML=logView(history,!run);
    if(db)content.querySelector('.journal-actions').insertAdjacentHTML('beforeend',btn('activity',t('Shift activity','Aktivitas sif'),'clock','tinted'));
  }
  else if(!run) content.innerHTML=`<div class="empty">${t('No verified assignments. Undo or reset.','Tidak ada penugasan terverifikasi. Urungkan atau atur ulang.')}</div>`;
  else if(tab==='inbox') content.innerHTML=inbox(history);
  else if(tab==='network') content.innerHTML=network(run.shift,run.plan);
  else if(tab==='insights') content.innerHTML=insights(history);
  else if(tab==='simulation') simulation=lab(content,run,confirmScenario,draft);
  else content.innerHTML=dispatch(run,mode,history.at(-2),before);
  agent.flush().then(()=>{$('#warning').textContent=agent.getWarning(language());});
}
function navigate(next,notice='',push=true,draft){
  panel.close();detail.close();mobileOpen=false;before=false;
  if(push&&currentTab()!==next) history.pushState(null,'','#'+next);
  tab=next;
  paint(notice,draft);
  $('#main').focus({preventScroll:true});
  window.scrollTo(0,0);
}
function modal(title,html,wide=false,dialog=panel){
  const id=dialog===panel?'dialog-title':'route-title';
  dialog.className=wide?'wide':'';
  dialog.innerHTML=`<div class="space dialog-head"><h2 id="${id}" tabindex="-1">${title}</h2>
    ${btn('close','','close','plain',`aria-label="${t('Close','Tutup')}"`)}</div>${html}<div class="save-state" role="status"></div><div class="form-error" role="alert"></div>`;
  if(!dialog.open) dialog.showModal();
  const focus=dialog.querySelector('#confirm,.compare-plans')?dialog.querySelector('.dialog-head h2'):
    dialog.querySelector('textarea,select,input:not([type=checkbox]),.primary');
  focus?.focus({preventScroll:true});
  dialog.scrollTop=0;
}
function report(error){
  const area=$('dialog[open] .form-error')??$('#warning');
  area.textContent=error.message||t('Cannot apply update.','Perubahan tidak dapat diterapkan.');
  area.scrollIntoView({block:'nearest'});
}
function confirmed(title,body,label,fn){
  confirm=fn;
  modal(title,`<form id="confirm">${body}${controls(label)}</form>`,true);
}
function confirmScenario(changes,strategy,preview){
  const needsCheck=changes.some(e=>'deadline' in e.fields||'capacity' in e.fields);
  confirmed(t('Review scenario','Tinjau simulasi'),
    planReview(agent.current,{...preview,strategy})+
    (needsCheck?`<label class="inline limit-check"><input type="checkbox" required>${t('I confirmed the new limits with the coordinator.','Saya telah mengonfirmasi batas baru dengan koordinator.')}</label>`:''),
    t('Apply & replan','Terapkan dan hitung'),()=>({op:'simulate',id:uid(),changes,strategy}));
}
function reviewRestore(i){
  const current=agent.current;
  const target=agent.replay(i);
  const next=projectRestore(target);
  const compared=$('#versus').value;
  const note=t('This saves a new run using the selected network and strategy.','Rencana baru disimpan dengan jaringan dan strategi yang dipilih.');
  confirm=()=>({op:'restore',id:uid(),index:i});
  modal(t('Restore run','Pulihkan rencana')+' #'+(i+1),`<form id="confirm">
    <p class="restore-note">${note}</p>
    ${target.fallback?`<p>${t('The saved run used a fallback. This preview recalculates its routes.','Rencana ini memakai rute cadangan. Pratinjau menghitung ulang rutenya.')}</p>`:''}
    ${planReview(current,next,{to:t('After restore','Setelah dipulihkan')})}
    <div class="end"><button type="button" data-replay="${i}" data-compared="${compared}">${t('Back to run','Kembali ke rencana')}</button>
      <button type="submit" class="primary">${t('Restore','Pulihkan')}</button></div>
    </form>`,true);
}

function inspect(i,other){
  const history=agent.history;
  const run=history[i];
  const latest=history.length-1;
  const compared=other??(i===latest?Math.max(i-1,0):latest);
  const choices=recommend(run.shift,run.plan,{strategy:run.strategy});
  const reference=run.source==='restore'
    ?history.slice(0,i).find(r=>(r.id??'initial')===run.restoredFrom)?.plan
    :history[i-1]?.plan;
  const alternatives=comparison({...run,plan:reference??run.plan},[],run.strategy);
  const runLabel=(r,k)=>`#${k+1} · ${sourceLabel(r)} · ${r.fallback?t('Fallback','Cadangan'):policy(r.strategy)} · ${meals(r.plan.matched)}`;
  modal(t('Inspect run','Periksa rencana')+' #'+(i+1),`<section class="run-review">
    ${history.length===1?`<p><b>${runLabel(run,i)}</b></p>
      <p class="muted">${t('Save a second run to compare plans.','Simpan rencana kedua untuk membandingkan hasil.')}</p>
      ${routeList(run,false)}`:`<div class="review-selector">
      <p>${runLabel(run,i)}</p>
      <label>${t('Compare with','Bandingkan dengan')}<select id="versus" data-index="${i}">${history.map((r,k)=>`<option value="${k}" ${k===compared?'selected':''}>${runLabel(r,k)}</option>`).join('')}</select></label>
    </div>
    <div id="run-comparison">${runComparison(run,history[compared],i,compared)}</div>`}
    <details><summary>${t('Recalculate strategy options','Hitung ulang opsi strategi')} · #${i+1}</summary>
    ${alternatives.html.replaceAll('data-policy=', 'disabled data-option=')}</details>
    ${choices.map(r=>`<p>${recommendation(run.shift,r)}</p>`).join('')}
    ${agent.current&&i<latest?`<div class="end"><button class="primary" data-restore="${i}">${icon('undo')}${t('Restore as new run','Pulihkan sebagai rencana baru')} · #${i+1}</button></div>`:''}
    </section>`,true);
}

function previewEdit(form,run){
  const output=form.querySelector('#edit-preview');
  const save=form.querySelector('[type=submit]');
  save.disabled=true;
  if(form.querySelector(':invalid')){
    output.textContent=t('Complete the required fields to preview the plan.','Lengkapi data untuk melihat pratinjau.');
    return;
  }
  try{
    const change=networkChange(run,form.dataset.type,form.dataset.id,readFields(form));
    if(!change){
      output.textContent=t('Change a value to preview the new plan.','Ubah nilai untuk melihat pratinjau rencana baru.');
      return;
    }
    output.innerHTML=planReview(run,projectChange(run,[change]));
    save.disabled=false;
    return change;
  }catch{
    output.textContent=t('Could not verify preview.','Pratinjau tidak dapat diverifikasi.');
  }
}

function previewCancel(form,run){
  const output=form.querySelector('#cancel-preview');
  const save=form.querySelector('[type=submit]');
  save.disabled=true;
  try{
    const id=form.querySelector('#cancel-driver').value;
    output.innerHTML=cancellationReview(run,id);
    save.disabled=false;
    return id;
  }catch{
    output.textContent=t('Could not verify preview.','Pratinjau tidak dapat diverifikasi.');
  }
}
function download(kind){
  const rows=[['driver','pickup','destination','meals','pickup_wib','delivery_wib','departure_wib']];
  const run=agent.current;
  if(kind==='csv'){
    if(!run) return;
    for(const r of run.plan.routes)rows.push([r.driverId,r.donorId,r.receiverId,r.meals,time(r.pickup),time(r.delivery),time(entity(run.shift,'driver',r.driverId).readyAt)]);
  }
  const csv=kind==='csv';
  const blob=new Blob([csv?rows.map(row=>row.join(',')).join('\r\n'):JSON.stringify({blocked:!run,runs:agent.history},null,2)],{type:csv?'text/csv':'application/json'});
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);a.download=csv?'porsi-plan.csv':'porsi-runs.json';a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),3000);
}

async function handleSubmit(event){
  event.preventDefault();
  if(busy)return;
  const form=event.target;
  let note=t('Shift updated.','Sif diperbarui.');
  let command;
  switch(form.id){
    case 'create-shift':return createShiftFromForm();
    case 'message-form': {
      const texts=form.querySelector('textarea').value.split(/\r?\n/).map(v=>v.trim()).filter(Boolean);
      if(texts.length>5||!texts.length||texts.some(v=>v.length>800)) throw Error(t('Use 1–5 lines of up to 800 characters each.','Gunakan 1–5 baris dengan maksimal 800 karakter per baris.'));
      const run=agent.current, reviews=agent.reviewBatch(texts);
      modal(t('Review updates','Tinjau pesan'),reviewCards(texts,reviews,run.shift),true);
      readReview=bindReview($('#review-form'),reviews,run);
      return;
    }
    case 'cancel-form': {
      const id=previewCancel(form,agent.current);
      if(!id)return;
      note=entity(agent.current.shift,'driver',id).name+t(' marked unavailable.',' tidak tersedia.');
      command={op:'cancel',id:uid(),target:id};
      break;
    }
    case 'review-form': {
      if(!readReview)return;
      const changes=readReview();
      if(!form.querySelector('[type=submit]:enabled'))return;
      const change=changes.filter(Boolean)[0];
      if(changes.length===1&&change.type==='driver'&&change.fields.available===false)
        note=entity(agent.current.shift,'driver',change.target).name+t(' marked unavailable.',' tidak tersedia.');
      command={op:'message',id:uid(),changes:agent.prepareBatch(changes)};
      break;
    }
    case 'edit-form': {
      const change=previewEdit(form,agent.current);
      if(!change)return;
      command={op:'edit',id:uid(),change};
      break;
    }
    case 'confirm': command=confirm();break;
    default:return;
  }
  return applyCommand(command,note);
}

function route(id,isOld){
  const run=isOld?agent.history.at(-2):agent.current;
  modal(t('Route details','Detail rute'),routeDetail(run,id,isOld),false,detail);
  if(!isOld)$('#brief').value=agent.brief(id,language());
}
async function actionClick(event){
  const button=event.target.closest('button,[data-map]');
  if(!button||button.disabled||busy)return;
  const {action,tab:next,driver,map,edit,id,sample,replay,restore}=button.dataset;
  if(db && button.dataset.switchShift)return switchShift(button.dataset.switchShift);
  if(db && action==='reload-shift')return switchShift(db.id);
  if(db && action==='team')return openTeam(panel,modal);
  if(db && action==='activity')return showActivity(panel,modal,db);
  if(db && action==='database'){
    const rows=await runRequest(listShifts);
    if(rows)modal(t('Saved shifts','Sif tersimpan'),shiftManager(rows,db.id));
    return;
  }
  if(next||action==='network'||action==='simulation')return navigate(next??action);
  if(map||driver)return route(map??driver,!!button.closest('[data-before="true"]'));
  if(replay!==undefined)return inspect(Number(replay),button.dataset.compared===undefined?undefined:Number(button.dataset.compared));
  if(restore!==undefined)return reviewRestore(Number(restore));
  if(sample!==undefined){
    const input=button.closest('form').querySelector('textarea');
    input.value=samples[Number(sample)];input.focus();return;
  }
  const run=agent.current;
  if(run&&button.dataset.try){
    const subject=button.dataset.try;
    const [type,id]=subject.split('/');
    const delay=Number(button.dataset.late??0);
    navigate('simulation','',true,{subject,selected:type==='driver'?id:'all',delay});
    const section=delay?$('.lab-plot'):$('#scenario-edit');
    section.scrollIntoView({block:'start'});
    (delay?$('#delay'):$('#subject')).focus({preventScroll:true});
    return;
  }
  if(button.dataset.recovery!==undefined){
    const option=recommend(run.shift,run.plan,{strategy:run.strategy})[Number(button.dataset.recovery)];
    const {shift:base}=simulate(run.shift,[option],{strategy:run.strategy,previous:run.plan});
    return navigate('simulation',recommendation(run.shift,option),true,{base,subject:option.type+'/'+option.target});
  }
  if(edit){
    const item=entity(run.shift,edit,id);
    modal(t('Edit ','Ubah ')+item.name,`<form id="edit-form" data-type="${edit}" data-id="${id}">
      <div class="review-inputs">${fieldInputs(edit,item)}</div>
      <div id="edit-preview" role="status"></div>${controls(t('Save & replan','Simpan dan hitung'))}</form>`,true);
    const form=$('#edit-form');
    form.oninput=()=>previewEdit(form,run);
    return previewEdit(form,run);
  }
  switch(action){
    case 'message':{
      const retry=[...panel.querySelectorAll('.review blockquote')].map(el=>el.textContent).join('\n');
      if(tab==='inbox'){
        panel.close();
        return $('#message-text').focus();
      }
      modal(t('New message','Pesan baru'),composer());
      if(retry) $('#message-text').value=retry;
      return;
    }
    case 'close':return button.closest('dialog')?.close();
    case 'cancel':{
      modal(t('Test cancellation','Uji pembatalan'),`<form id="cancel-form">
      <p>${t('Remove a driver from this shift and replan the remaining pickups.','Nonaktifkan pengemudi dan hitung kembali rute penjemputan.')}</p>
      <label>${t('Driver','Pengemudi')}<select id="cancel-driver">
      ${[...run.plan.routes].sort((a,b)=>b.meals-a.meals).map(r=>`<option value="${r.driverId}">${entity(run.shift,'driver',r.driverId).name} · ${meals(r.meals)} · ${entity(run.shift,'donor',r.donorId).name}</option>`).join('')}
      </select></label>
      <div id="cancel-preview" role="status"></div>
      <div class="end">${btn('close',t('Keep driver','Pertahankan pengemudi'))}
        <button type="submit" class="primary">${t('Cancel driver & replan','Batalkan dan hitung')}</button></div></form>`,true);
      const form=$('#cancel-form');
      form.oninput=()=>previewCancel(form,run);
      return previewCancel(form,run);
    }
    case 'compare':return modal(t('Compare plans','Bandingkan rencana'),compare(run)+`<div class="end">${btn('simulation',t('Compare strategies','Bandingkan strategi'),'flask','primary')}</div>`,true);
    case 'reset':
      if(db)return confirmed(t('Reset this shift?','Atur ulang sif ini?'),
        t('All saved runs in this shift will be replaced by the original network. Other shifts will stay intact.',
          'Semua rencana pada sif ini akan diganti dengan jaringan awal. Sif lainnya tetap tersimpan.'),
        t('Reset shift','Atur ulang sif'),()=>({op:'reset'}));
      return applyCommand({op:'reset'},t('Original shift restored.','Sif awal dipulihkan.'));
    case 'undo':return applyCommand({op:'undo'},t('Previous shift restored.','Sif sebelumnya dipulihkan.'));
    case 'menu':
      mobileOpen=!mobileOpen;
      top();
      $(mobileOpen?'.sidebar [aria-current]':'#toolbar [data-action=menu]').focus();
      return;
    case 'lang':{
      const message=content.querySelector('#message-text')?.value;
      const draft=simulation?.snapshot();
      setLanguage(button.dataset.lang);remember('lang',language());
      paint('',draft);
      if(message) $('#message-text').value=message;
      $('[data-lang="'+language()+'"]').focus({preventScroll:true});
      return;
    }
    case 'settings':
      if(mobileOpen){mobileOpen=false;top();}
      return modal(t('Settings','Pengaturan'),`<h3>${isCloud()?t('Team storage','Penyimpanan tim'):t('Local storage','Penyimpanan lokal')}</h3>
      <p>${isCloud()?'PostgreSQL':agent.storageMode} · ${agent.history.length} / 30 ${t('saved runs','rencana tersimpan')}</p>
      <p>${isCloud()?t('Confirmed updates are shared with your team. Raw messages stay on this device.','Perubahan terkonfirmasi dibagikan ke tim Anda. Pesan asli tetap di perangkat ini.'):
        db?t('Confirmed updates are stored on this computer. Open the shift menu to switch shifts or reload the latest plan.','Perubahan terkonfirmasi disimpan di komputer ini. Buka menu sif untuk beralih atau memuat rencana terbaru.'):t('One coordinator, one tab. Messages stay on this device. Reset clears shift history.','Satu koordinator, satu tab. Pesan tetap di perangkat ini. Atur ulang untuk menghapus riwayat.')}</p>
      <div class="info">${db?(isCloud()?'Supabase':'SQLite')+' · '+t('Revision ','Revisi ')+db.revision:location.protocol==='file:'||document.documentElement.hasAttribute('data-portable')?t('Standalone edition','Edisi mandiri'):navigator.serviceWorker?.controller?t('Offline cache active','Cache luring aktif'):t('Online edition','Edisi daring')}</div>
      ${db?`<div class="account-tools">${btn('team',t('Team access','Akses tim'),'people','tinted')}${btn('database',t('Saved shifts','Sif tersimpan'),'database')}</div>`:''}
      <div class="end">${btn('json',t('Save JSON','Simpan JSON'),'save')}${btn('close',t('Done','Selesai'),'','primary')}</div>`);
    case 'map':case 'timeline':case 'before':case 'after':
      if(['map','timeline'].includes(action))mode=action;else before=action==='before';
      zoom=1;
      $('.viz').outerHTML=visualization(run,mode,agent.history.at(-2),before);
      $('[data-action="'+action+'"]').focus({preventScroll:true});
      return;
    case 'zoom':{
      const node=$('.map-viewport'),step=Number(button.dataset.step);
      zoom=step?Math.min(3,Math.max(1,zoom+step*.5)):1;
      node.classList.toggle('zoomed',zoom>1);
      $('.diagram').style.width=(zoom*100)+'%';
      node.scrollLeft=(node.scrollWidth-node.clientWidth)/2;
      node.scrollTop=(node.scrollHeight-node.clientHeight)/2;
      return;
    }
    case 'update':return agent.flush().then(()=>updateApp?.()).catch(report);
    case 'copy':
      return navigator.clipboard?.writeText($('#brief').value).then(()=>$('#copied').textContent=t('Copied','Disalin')).catch(selectBrief)??selectBrief();
    case 'print':{
      const sheet=document.createElement('pre');
      sheet.className='sheet';sheet.textContent=$('#brief').value;
      document.body.append(sheet);
      try{window.print();}finally{sheet.remove();}
      return;
    }
    case 'json':case 'csv':return download(action);
  }
}
function selectBrief(){
  if($('#brief')){$('#brief').select();$('#copied').textContent=t('Selected. Copy with your device.','Teks dipilih. Salin dari perangkat.');}
}
// Touch and trackpad scrolling are native. Capture the mouse only after
// movement so a simple click still opens the selected driver's assignment.
function enableMapDrag(){
  let drag;
  content.addEventListener('pointerdown',e=>{
    const view=e.target.closest('.map-viewport.zoomed');
    if(!view||e.button!==0||e.pointerType!=='mouse')return;
    drag={view,id:e.pointerId,x:e.clientX,y:e.clientY,left:view.scrollLeft,top:view.scrollTop};
  });
  window.addEventListener('pointermove',e=>{
    if(drag?.id!==e.pointerId)return;
    const {view,x,y,left,top}=drag;
    if(!view.isConnected||!e.buttons){end(e);return;}
    const dx=e.clientX-x,dy=e.clientY-y;
    if(!view.hasPointerCapture(e.pointerId)){
      if(Math.hypot(dx,dy)<5)return;
      view.setPointerCapture(e.pointerId);
      view.classList.add('dragging');
    }
    view.scrollTo(left-dx,top-dy);
  });
  function end(e){
    if(drag?.id!==e.pointerId)return;
    drag.view.classList.remove('dragging');
    drag=null;
  }
  window.addEventListener('pointerup',end);
  window.addEventListener('pointercancel',end);
}
function start(){
  tab=currentTab();
  enableMapDrag();
  $('.skip').onclick=e=>{
    e.preventDefault();
    $('#main').focus();
  };
  mobile.addEventListener('change',()=>{
    mobileOpen=false;
    top();
  });
  narrowMap.addEventListener('change',()=>{
    if(tab==='dispatch'&&mode==='map'&&$('.viz')){
      zoom=1;
      $('.viz').outerHTML=visualization(agent.current,mode,agent.history.at(-2),before);
    }
  });
  document.addEventListener('click',e=>actionClick(e).catch(report));
  document.addEventListener('submit',e=>handleSubmit(e).catch(report));
  document.addEventListener('keydown',e=>{
    if(e.target.matches('[data-map]')&&['Enter',' '].includes(e.key)){e.preventDefault();actionClick(e).catch(report);}
    if(e.key==='Escape'&&mobileOpen&&!$('dialog[open]')){mobileOpen=false;top();$('#toolbar button').focus();}
  });
  panel.addEventListener('cancel',e=>{
    if(panel.hasAttribute('aria-busy'))e.preventDefault();
  });
  panel.addEventListener('change',e=>{
    if(e.target.id==='shift-source'){
      const file=e.target.value==='file';
      $('#choose-export').hidden=!file;
      $('#shift-file').required=file;
    }
    if(e.target.id!=='versus')return;
    const i=Number(e.target.dataset.index),j=Number(e.target.value);
    $('#run-comparison').innerHTML=runComparison(agent.replay(i),agent.replay(j),i,j);
  });
  for(const dialog of [panel,detail])dialog.onclose=()=>{
    if(dialog.open)return;
    if(dialog===panel){agent.discard();readReview=null;confirm=null;}
    dialog.replaceChildren();
  };
  function followLocation(){
    if(db && location.hash==='#team'){
      history.replaceState(null,'','#'+tab);
      openTeam(panel,modal).catch(report);
    }else navigate(currentTab(),'',false);
  }
  window.addEventListener('hashchange',followLocation);
  paint();
  if(db && location.hash==='#team')followLocation();
  if(!db)enableUpdates(apply=>{updateApp=apply;top();});
  else{
    // History entries for different shifts must not reuse this in-memory plan.
    window.addEventListener('popstate',()=>{
      if(new URL(location.href).searchParams.get('shift')!==db.id)location.reload();
    });
    window.addEventListener('focus',checkRevision);
    window.addEventListener('pageshow',e=>{if(e.persisted)checkRevision();});
    window.setInterval(checkRevision,isCloud()?60000:15000);
  }
}
function firstShift(){
  document.documentElement.lang=language();
  document.body.classList.add('starting-shift');
  $('#notice').textContent='';
  content.innerHTML=`<section class="card pad access-card">
    <div class="brand"><img class="wordmark" src="./porsi.jpg" width="128" height="68" alt="Porsi"></div>
    <h1>${t('Your first team shift','Sif tim pertama Anda')}</h1>
    <p>${t('Start with the fictional Jakarta network. Everyone on your team can review and update the plan.',
      'Mulai dengan jaringan fiktif Jakarta. Semua anggota tim bisa memeriksa dan memperbarui rencana.')}</p>
    <p role="alert"></p>
    <div class="account-tools"><button id="start-cloud" class="primary">${t('Create Jakarta shift','Buat sif Jakarta')}</button>
    <button id="exit-cloud" class="plain">${t('Sign out','Keluar')}</button></div>
  </section><div class="access-art"><img alt="" src="./scooter.svg"></div>`;
  async function attempt(fn){
    const buttons=content.querySelectorAll('button');
    buttons.forEach(b=>b.disabled=true);
    try{await fn();}
    catch(error){
      content.querySelector('[role="alert"]').textContent=error.message;
      buttons.forEach(b=>b.disabled=false);
    }
  }
  $('#exit-cloud').onclick=()=>attempt(logout);
  $('#start-cloud').onclick=()=>attempt(async()=>{
    // Another teammate might already have started the shift while we waited.
    const [existing]=await listShifts();
    acceptShift(existing?await loadShift(existing.id):await newShift('Jakarta'));
    document.body.classList.remove('starting-shift');
    start();
  });
}
async function boot(){
  if(hasDatabase()){
    $('#notice').textContent=isCloud()?t('Opening team workspace…','Membuka ruang kerja tim…'):t('Opening SQLite…','Membuka SQLite…');
    if(!await authenticate())return;
    let id=new URL(location.href).searchParams.get('shift');
    if(isCloud() && id===null){
      id=(await listShifts())[0]?.id;
      if(!id)return firstShift();
    }
    acceptShift(await loadShift(id));
  }else agent=await openAgent();
  start();
}
boot().catch(error=>{
  $('#notice').textContent='';
  report(error);
  content.innerHTML=`<div class="card pad"><button class="primary">${t('Try the default shift','Coba sif utama')}</button></div>`;
  content.querySelector('button').onclick=()=>location.assign(location.pathname);
});
