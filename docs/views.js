import { avatar, icon } from './art.js';
import { t, esc, time, minutes, meals, names, entity, btn, chip, policy, describe, role, intentName, sourceLabel, find } from './ui.js';
import { visualization, buffer, margin, colors } from './routes.js';
import { recommend, shortageLimits } from './core/analysis.js';

function shiftHead({shift:s,plan:p},options) {
  const missing=p.offered-p.matched;
  let title, detail;
  if(!p.offered){
    title=t('No active pickups.','Belum ada penjemputan.');
    detail=t('Activate an offer in Network to start the shift.','Aktifkan tawaran di Jaringan untuk memulai sif.');
  }else if(!missing){
    const count=`<span id="matched">${p.matched}</span>`;
    title=t(p.matched===1?`${count} meal has a ride.`:`All ${count} meals have a ride.`,
      `${count} porsi sudah terjadwal.`);
    const first=p.routes.reduce((a,b)=>a.pickup<=b.pickup?a:b);
    const pickup=entity(s,'donor',first.donorId).name;
    const last=time(Math.max(...p.routes.map(r=>r.delivery)));
    detail=t(`First pickup at ${pickup}, ${time(first.pickup)}. Last drop-off at ${last} WIB.`,
      `Jemput pertama di ${pickup} pukul ${time(first.pickup)}. Tiba terakhir pukul ${last} WIB.`);
  }else{
    const count=`<span id="unmatched">${missing}</span>`;
    // Only attribute the shortage to a driver when a verified return covers it.
    const returns=options.filter(o=>o.kind==='return'&&o.gain===missing)
      .map(o=>entity(s,'driver',o.target).name);
    const open=p.unmatched.map(u=>entity(s,'donor',u.donorId)).sort((a,b)=>a.deadline-b.deadline)[0];
    const by=time(open.deadline);
    if(returns.length){
      title=t(`${count} ${missing===1?'meal needs':'meals need'} a driver.`,`${count} porsi perlu pengemudi.`);
      const drivers=returns.join(t(' or ',' atau '));
      detail=t(`${drivers} could cover the gap. ${open.name} needs pickup by ${by} WIB.`,
        `${drivers} bisa membantu. Batas jemput di ${open.name} pukul ${by} WIB.`);
    }else{
      title=t(`${count} ${missing===1?'meal is':'meals are'} unassigned.`,`${count} porsi belum terjadwal.`);
      detail=t(`Check the pickup at ${open.name}. The deadline is ${by} WIB.`,
        `Periksa penjemputan di ${open.name}. Batas jemput pukul ${by} WIB.`);
    }
  }
  return `<div class="shift-head"><h2 class="big">${title}</h2><p>${detail}</p></div>`;
}

function changeNote(run,route) {
  const change=run.changes?.find(x=>x.to?.donorId===route.donorId);
  if(!change)return '';
  const was=change.from&&find(run.shift.drivers,change.from.driverId);
  if(!was)return t('Added','Baru');
  return was.id===route.driverId?t('Updated','Diubah'):t('Was ','Sebelumnya ')+was.name;
}

function tickets(run) {
  const {shift:s,plan:p}=run;
  const pair=(label,value)=>`<span class="pair">${label}<b>${value}</b></span>`;
  const pickups=s.donors.filter(d=>d.active).map(donor=>{
    const route=p.routes.find(r=>r.donorId===donor.id);
    const missing=donor.meals-(route?.meals??0);
    return {donor,route,missing};
  });
  // A partially filled offer stays together on a single ticket.
  const priority=({route,missing})=>!route?0:missing?1:2;
  const when=({route,donor})=>route?.pickup??donor.deadline;
  pickups.sort((a,b)=>priority(a)-priority(b)||when(a)-when(b));
  if(!pickups.length)return '';
  return `<div class="slips assignments">${pickups.map(({donor,route,missing},index)=>{
    const tag=route?'button':'section';
    const status=route?entity(s,'driver',route.driverId).name:t('Unassigned','Belum ditugaskan');
    const note=route?changeNote(run,route):'';
    const partial=route&&missing>0;
    const amount=partial?`${route.meals} / ${meals(donor.meals)}`:meals(donor.meals);
    const pickup=route?time(route.pickup):t('By ','Batas ')+time(donor.deadline);
    const to=route?entity(s,'receiver',route.receiverId).name:t('Unassigned','Belum ada');
    const arrival=route?time(route.delivery):t('No route yet','Belum ada rute');
    return `<${tag} class="order ${route?'route':'unassigned'}${partial?' partial':''}${note?' changed':''}"${route?` type="button" data-driver="${route.driverId}"`:''}>
      <span class="paperhead"><span>№ ${String(index+1).padStart(2,'0')}</span><span>${status}</span></span>
      <span class="pickup-name">${donor.name}</span>
      <span class="amount">${amount}</span>
      ${partial?`<span class="ticket-note">${meals(missing)} ${t('unassigned','belum terjadwal')}</span>`:''}
      ${note?`<span class="ticket-note">${note}</span>`:''}
      ${pair(t('Pickup','Jemput'),pickup)}
      ${pair(t('Handoff','Tujuan'),to)}
      ${pair(t('Arrival','Tiba'),arrival)}
      ${route?`<span class="ticket-open">${t('Driver brief','Instruksi pengemudi')}${icon('arrow')}</span>`:''}
    </${tag}>`;
  }).join('')}</div>`;
}

export function summary(run) {
  const {shift:s,plan:p,baseline:b}=run;
  const standby=s.drivers.filter(d=>d.available).length-p.routes.length;
  const gain=p.matched-b.matched;
  const covered=p.offered>0&&p.matched===p.offered;
  const coverage=covered?t('100% assigned','100% terjadwal')
    : `<b id="matched">${p.matched}</b>`+(p.offered
      ? t(` of ${meals(p.offered)} assigned`,` dari ${meals(p.offered)} terjadwal`)
      : t(' meals assigned',' porsi terjadwal'));
  return `<div class="shift-strip">
    <div class="shift-totals">
      <span>${coverage}</span>
      <span>${t(`${p.routes.length} ${p.routes.length===1?'driver':'drivers'} · ${standby} on standby`,`${p.routes.length} pengemudi · ${standby} cadangan`)}</span>
      ${p.routes.length?`<span>${t('Tightest buffer','Sisa waktu minimum')} ${minutes(buffer(s,p))}</span>`:''}
      ${gain>0&&!run.fallback?`<span>+${gain} ${t('with Porsi','dengan Porsi')}</span>`:''}
    </div>
    <div class="inline">${btn('compare',t('Compare plans','Bandingkan'),'compare','link')}
      ${btn('csv','','save','plain',`aria-label="${t('Download CSV','Unduh CSV')}"`)}</div>
  </div>`;
}

export function recommendation(s,item) {
  const name=entity(s,item.type,item.target).name;
  if(item.kind==='return') return t(`If ${name} returns, ${item.gain} more meals could be matched.`,`Jika ${name} kembali, ${item.gain} porsi tambahan bisa terjadwal.`);
  const value=item.fields.capacity?meals(item.fields.capacity):time(item.fields.readyAt??item.fields.deadline);
  return name+' · '+({earlier:t('Leave at ','Berangkat pukul '),capacity:t('Capacity of ','Kapasitas '),deadline:t('Deadline of ','Batas pukul ')})[item.kind]+value+` (+${item.gain})`;
}

function shortages(run) {
  const {shift:s,plan:p}=run;
  if(!p.unmatched.length||run.fallback)return '';
  const {carrying,receiving,pickups}=shortageLimits(s,p);
  const reason={
    drivers:t('No available driver.','Tidak ada pengemudi yang tersedia.'),
    receivers:t('No active receiver.','Tidak ada penerima aktif.'),
    pickup:t('No driver can reach the pickup by its deadline.','Tidak ada pengemudi yang bisa tiba sebelum batas jemput.'),
    delivery:t('An on-time pickup is possible, but no delivery meets the deadline.','Penjemputan bisa tepat waktu, tetapi pengantaran melewati batas waktu.'),
    shared:t('The full pickup fits on its own. Other pickups compete for the same drivers or receiving space.','Seluruh donasi bisa diangkut jika dijemput sendiri. Lokasi lain memerlukan pengemudi atau kapasitas penerima yang sama.'),
    load:t('Even with every available driver free, a single trip cannot carry the full offer within both deadlines.','Meski semua pengemudi yang tersedia bebas tugas, satu perjalanan tidak cukup untuk seluruh donasi dalam batas waktu.')
  };
  return `<details class="card pad shortages"><summary>${t('Why are meals unmatched?','Mengapa ada porsi yang belum terjadwal?')}</summary>
    <p>${t('Total carrying capacity','Total kapasitas angkut')} · <b>${meals(carrying)}</b>
      · ${t('Receiving capacity','Kapasitas penerima')} · <b>${meals(receiving)}</b></p>
    <p class="hint">${t('Each estimate tests one pickup on its own, with all current deadlines and capacities. These alternatives share resources.','Setiap perkiraan menguji satu penjemputan saja dengan batas waktu dan kapasitas saat ini. Opsi ini menggunakan sumber daya yang sama.')}</p>
    ${pickups.map(({donorId,assigned,available,limit,best})=>{
      const site=entity(s,'donor',donorId);
      const alone=best?names(s,best):null;
      return `<div class="leg"><b>${site.name} · ${assigned} / ${meals(site.meals)}</b>
        <p>${reason[limit]}</p>
        ${alone?`<p>${t('Best single trip','Perjalanan tunggal terbaik')} · ${alone.driver.name} → ${alone.receiver.name} · ${meals(available)}</p>`:''}</div>`;
    }).join('')}</details>`;
}

function findings(run,options) {
  const {shift:s, plan:p}=run;
  const least=p.routes.slice().sort((a,b)=>margin(s,a)-margin(s,b))[0];
  const spare=s.drivers.filter(d=>d.available&&!p.routes.some(r=>r.driverId===d.id));
  const line=(ic,label,detail,style='')=>`<div class="finding"><span class="tile ${style}">${icon(ic)}</span><div><b>${label}</b><p>${detail}</p></div></div>`;
  let advice='';
  if (p.unmatched.length) {
    const lost=p.unmatched.map(u=>entity(s,'donor',u.donorId).name+' ('+u.meals+')').join(', ');
    advice+=line('warn',meals(p.offered-p.matched)+t(' unmatched',' belum terjadwal'),lost,'amber');
    advice+=options.map((option,i)=>line('bolt',t('Possible recovery','Opsi pemulihan'),
      recommendation(s,option)+`<button class="link" data-recovery="${i}">${t('Preview change','Pratinjau perubahan')}${icon('arrow')}</button>`)).join('');
  } else if(p.offered) {
    advice+=line('shield',t('All routes verified','Semua rute terverifikasi'),t('Loads and arrival times meet every limit.','Muatan dan waktu tiba memenuhi semua batas.'));
  } else advice+=line('inbox',t('No active pickups','Tidak ada penjemputan'),t('Activate an offer in Network.','Aktifkan tawaran di Jaringan.'));
  if(least && !p.unmatched.length){
    const {driver,donor,receiver}=names(s,least);
    const site=donor.deadline-least.pickup<=receiver.deadline-least.delivery?donor:receiver;
    advice+=line('clock',t('Watch the clock','Perhatikan waktu'),t(
      `${driver.name} has ${minutes(margin(s,least))} to spare at ${site.name}.`,
      `${driver.name} punya sisa ${minutes(margin(s,least))} di ${site.name}.`),'amber');
  }
  if(spare.length&&!p.unmatched.length) advice+=line('people',t('Standby capacity','Kapasitas cadangan'),
    spare.map(d=>d.name+' · '+meals(d.capacity)).join(', '),'lavender');
  else if(least&&!p.unmatched.length) advice+=line('people',t('No standby driver','Tanpa pengemudi cadangan'),t('Every available driver has a route.','Semua pengemudi tersedia mendapat rute.'),'lavender');
  return `<aside class="card findings"><h2>${t('Shift notes','Catatan sif')}</h2>${advice}
    ${btn('simulation',t('Run simulation','Coba simulasi')+icon('arrow'),'flask','tinted')}</aside>`;
}

export function routeList(run, interactive=true) {
  const {shift:s, plan:p}=run;
  const label=(site,at)=>`<span class="stop">${site.name}<small>${time(at)} · ${t('by ','batas ')}${time(site.deadline)}</small></span>`;
  const tag=interactive?'button':'div';
  return `<div class="routes">
    <div class="tablehead">${[t('Driver','Pengemudi'),t('Meals','Porsi'),t('Pickup','Jemput'),'',t('Drop-off','Tujuan'),t('Status','Status')].map(h=>`<span>${h}</span>`).join('')}</div>
    ${p.routes.map((r,i)=>{
      const {driver,donor,receiver}=names(s,r);
      const note=changeNote(run,r);
      return `<${tag} class="route ${note?'changed':''}" ${interactive?'data-driver="'+driver.id+'"':''}>
        <span class="who"><span class="portrait" style="--route:${colors[i]}">${avatar(driver.id)}</span>
        <span>${driver.name}<small>${note||time(driver.readyAt??s.start)+' WIB'}</small></span></span>
        <span class="load">${r.meals}<small> ${t('meals','porsi')}</small></span>
        ${label(donor,r.pickup)}<span class="arrow">${icon('arrow')}</span>${label(receiver,r.delivery)}
        ${chip(t('On time','Tepat waktu'))}${interactive?icon('next'):''}</${tag}>`;
    }).join('')||`<p class="empty">${t('No feasible assignments for this shift.','Tidak ada penugasan yang memungkinkan.')}</p>`}
  </div>`;
}

// Follow a replacement driver back to the pickup they vacated. Mention a
// load constraint only when it really rules out a direct substitution.
export function explainReassignment(run) {
  if(run.surviving==null || run.recovered<=0 || run.fallback) return '';
  const {shift:s,changes}=run;
  for(const change of changes){
    if(!change.from || !change.to || entity(s,'driver',change.from.driverId).available) continue;
    const {driver,donor}=names(s,change.to);
    const prior=changes.find(c=>c.from?.driverId===driver.id && c.to);
    if(!prior) continue;
    const {driver:replacement,donor:other}=names(s,prior.to);
    if(replacement.capacity>=change.to.meals) continue;
    return t(
      `${replacement.name} can carry ${meals(replacement.capacity)}. ${driver.name} takes ${meals(change.to.meals)} from ${donor.name}, and ${replacement.name} takes ${prior.to.meals} from ${other.name}.`,
      `${replacement.name} mampu membawa ${meals(replacement.capacity)}. ${driver.name} mengambil ${meals(change.to.meals)} di ${donor.name} dan ${replacement.name} mengambil ${meals(prior.to.meals)} di ${other.name}.`);
  }
  return '';
}

export function dispatch(run,mode='map',previous=null,before=false) {
  const {plan:p, surviving, recovered}=run;
  const options=!p.unmatched.length||run.fallback?[]:recommend(run.shift,p,{strategy:run.strategy}).slice(0,2);
  const explanation=explainReassignment(run);
  const updates=surviving!=null?`<div class="info"><b>${t(`Without replanning, the remaining routes cover ${meals(surviving)}.`,`Tanpa perubahan, rute tersisa mencakup ${meals(surviving)}.`)}
    ${recovered>0&&!run.fallback?t(`Replanning recovered ${meals(recovered)}.`,`Perencanaan ulang memulihkan ${meals(recovered)}.`):''}</b>
    ${explanation?`<p>${explanation}</p>`:''}</div>`:'';
  return `${run.fallback?`<div class="alert">${t('Fallback plan · Verified nearest-first assignments only.','Rencana cadangan · Hanya rute terdekat terverifikasi.')}</div>`:''}
    ${shiftHead(run,options)}${tickets(run)}${summary(run)}${updates}
    <div class="overview">${visualization(run,mode,previous,before)}${findings(run,options)}</div>
    ${shortages(run)}`;
}

function roster(s,plan,type) {
  const items=s[type+'s'];
  const drivers=type==='driver';
  const active=item=>drivers?item.available:item.active;
  const count=items.filter(active).length;
  const status=drivers?t('available','tersedia'):t('active','aktif');
  return `<section class="paper-sheet paper-tear roster">
    <header><h2>${role(type)}</h2><span class="kicker">${count} ${status}</span></header>
    ${items.map(item=>{
      const ready=drivers?t('Ready ','Siap ')+time(item.readyAt??s.start):t('By ','Batas ')+time(item.deadline);
      const standby=drivers&&active(item)&&plan&&!plan.routes.some(r=>r.driverId===item.id);
      const off=drivers?t('Unavailable','Tidak tersedia'):t('Inactive','Nonaktif');
      const note=active(item)?ready+(standby?' · '+t('Standby','Siaga'):''):off;
      const qty=meals(item.capacity??item.meals);
      return `<button type="button" class="roster-row${active(item)?'':' roster-off'}" data-edit="${type}" data-id="${item.id}"
          aria-label="${t('Edit ','Ubah ')}${item.name} · ${note} · ${qty}">
        ${drivers?avatar(item.id):''}
        <span class="roster-name"><b>${item.name}</b><small>${note}</small></span>
        <span class="roster-qty">${qty}</span>${icon('edit')}
      </button>`;
    }).join('')}
  </section>`;
}

function travelTable(s,routes,first) {
  const [rows,cols,matrix,origin,destination,label]=first?
    [s.drivers,s.donors,s.toDonor,'driverId','donorId',t('Driver → Pickup','Pengemudi → Jemput')]:
    [s.donors,s.receivers,s.toReceiver,'donorId','receiverId',t('Pickup → Handoff','Jemput → Serah terima')];
  const cell=(row,col)=>{
    const value=matrix[row.id]?.[col.id];
    if(value==null)return '—';
    const route=routes.find(r=>r[origin]===row.id&&r[destination]===col.id);
    if(!route)return value;
    const driver=entity(s,'driver',route.driverId);
    const brief=t('Driver brief','Instruksi pengemudi')+' · '+driver.name;
    return `<button type="button" class="trip-time" data-driver="${driver.id}" title="${brief}"
      aria-label="${minutes(value)} · ${row.name} → ${col.name} · ${brief}">${value}</button>`;
  };
  return `<table class="travel-times">
    <caption>${label}</caption>
    <thead><tr><th scope="col">${t('Minutes','Menit')}</th>${cols.map(c=>`<th scope="col">${c.name}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(r=>`<tr><th scope="row">${r.name}</th>${cols.map(c=>`<td>${cell(r,c)}</td>`).join('')}</tr>`).join('')}</tbody>
  </table>`;
}

export function network(s,plan=null) {
  const routes=plan?.routes??[];
  return `<div class="rosters">${['driver','donor','receiver'].map(type=>roster(s,plan,type)).join('')}</div>
    <section class="travel">
      <header><h2>${t('Travel times','Waktu perjalanan')}</h2>
        <p>${t(`Estimates exclude ${minutes(s.loading)} for loading.`,`Estimasi belum termasuk ${minutes(s.loading)} waktu muat.`)}</p>
        ${routes.length?`<p class="travel-key">${t('Select a marked time for the driver brief.','Pilih waktu yang ditandai untuk melihat instruksi pengemudi.')}</p>`:''}
      </header>
      <div class="travel-pair">${travelTable(s,routes,true)}${travelTable(s,routes,false)}</div>
    </section>`;
}

function comparisonCell(shift,donor,route) {
  const assigned=route?.meals??0;
  const remaining=donor.meals-assigned;
  let detail='';
  if(route){
    const {driver,receiver}=names(shift,route);
    detail=`<span>${esc(driver.name)} → ${esc(receiver.name)}</span>
      <small>${time(route.pickup)} → ${time(route.delivery)}</small>`;
  }
  return `<td><b>${meals(assigned)}</b>${detail}
    ${remaining?`<span class="compare-missing">${remaining} ${t('unmatched','belum terjadwal')}</span>`:''}</td>`;
}

export function compare(run) {
  const {shift,plan,baseline,fallback,surviving}=run;
  const gain=plan.matched-baseline.matched;
  const nearest=t('Nearest-first','Terdekat dahulu');
  const headline=fallback?t('Verified fallback','Cadangan terverifikasi'):
    !plan.offered?t('No active offers','Tidak ada tawaran aktif'):
    !gain?t('Same meal count','Jumlah porsi sama'):
      `<span>${gain>0?'+':''}${meals(gain)}</span> ${t('with Porsi','dengan Porsi')}`;
  const note=fallback?t('Both columns show the verified nearest-first plan.','Kedua kolom menampilkan rencana terdekat yang terverifikasi.'):
    t('Nearest-first handles the earliest pickup deadline first, using the closest available driver and receiver that meet both deadlines.',
      'Metode terdekat memprioritaskan batas jemput paling awal, lalu memilih pengemudi dan penerima terdekat yang memenuhi kedua batas waktu.');
  const total=(label,p)=>`<th scope="col"><span>${label}</span>
    <strong>${p.matched} / ${meals(p.offered)}</strong><small>${minutes(p.minutes)}</small></th>`;
  const pickups=shift.donors.filter(d=>d.active).sort((a,b)=>a.deadline-b.deadline);
  const rows=pickups.map(donor=>{
    const route=plan.routes.find(r=>r.donorId===donor.id);
    const other=baseline.routes.find(r=>r.donorId===donor.id);
    const delta=(route?.meals??0)-(other?.meals??0);
    return `<tr class="compare-pickup">
      <th scope="row">${esc(donor.name)}
        <small>${meals(donor.meals)} · ${t('by','batas')} ${time(donor.deadline)}</small>
        ${delta?`<span class="compare-delta">Porsi ${delta>0?'+':''}${meals(delta)}</span>`:''}</th>
      ${comparisonCell(shift,donor,route)}${comparisonCell(shift,donor,other)}
    </tr>`;
  });
  return `<section class="compare-plans">
    <div class="compare-intro"><h3 class="compare-headline">${headline}</h3><p>${note}</p></div>
    <table aria-label="${t('Assignments by pickup','Penugasan per lokasi jemput')}">
      <thead><tr>
        <th scope="col">${t('Matched / offered','Terjadwal / ditawarkan')}
          <small>${t('Drive & load','Jalan & muat')} · ${minutes(shift.loading)} ${t('loading per trip','muat per rute')}</small></th>
        ${total(fallback?t('Fallback plan','Rencana cadangan'):'Porsi · '+policy(run.strategy),plan)}
        ${total(nearest,baseline)}
      </tr></thead>
      <tbody>${rows.join('')}</tbody>
    </table>
    ${surviving!=null?`<p class="compare-recovery">${t('Without replanning','Tanpa perencanaan ulang')} · ${meals(surviving)}
      → ${t('after replanning','setelah dihitung ulang')} · <b>${meals(plan.matched)}</b></p>`:''}
  </section>`;
}

export function routeDetail(run,id,historical=false) {
  const s=run.shift;
  const r=run.plan.routes.find(r=>r.driverId===id);
  const {driver,donor,receiver}=names(s,r);
  return `<div class="who">${avatar(id)} <b>${driver.name} · ${meals(r.meals)} · ${minutes(r.duration)}</b></div>
    <div class="info"><b>${donor.name} · ${t('by ','batas ')}${time(donor.deadline)}</b>
      <p>${time(driver.readyAt??s.start)} + ${minutes(s.toDonor[id][donor.id])} = ${time(r.pickup)}</p>
      <b>${receiver.name} · ${t('by ','batas ')}${time(receiver.deadline)}</b>
      <p>${time(r.pickup)} + ${minutes(s.loading)} ${t('loading','muat')} + ${minutes(s.toReceiver[donor.id][receiver.id])} ${t('drive','perjalanan')} = ${time(r.delivery)}</p></div>
    ${historical?t('Previous assignment','Penugasan sebelumnya'):`<label>${t('Driver brief','Instruksi pengemudi')}<textarea id="brief" rows="6"></textarea></label>
    <small>${t('Edits affect this copy only.','Perubahan hanya untuk salinan ini.')}</small>
    <div class="end"><span role="status" id="copied"></span>${btn('print',t('Print','Cetak'),'print') + btn('copy',t('Copy brief','Salin instruksi'),'copy','primary')}</div>`}`;
}

function changedRoutes({shift:s,changes}) {
  if(!changes.length)return '';
  const leg=route=>{
    if(!route)return `<span class="muted">${t('Unassigned','Tanpa tugas')}</span>`;
    const {driver,receiver}=names(s,route);
    return `<span>${driver.name} → ${receiver.name}<small>${meals(route.meals)} · ${time(route.pickup)} → ${time(route.delivery)}</small></span>`;
  };
  return `<div class="journal-changes">
    <div class="kicker"><span>${t('Pickup','Penjemputan')}</span><span>${t('Before','Sebelum')}</span><span>${t('After','Sesudah')}</span></div>
    ${changes.map(c=>`<div><b>${entity(s,'donor',c.donorId).name}</b>${leg(c.from)}${leg(c.to)}</div>`).join('')}
  </div>`;
}

function checks({shift:s,plan:p}) {
  const d=p.diagnostics;
  return `<details class="journal-checks"><summary>${t('Rejected options','Opsi ditolak')} (${d.rejected.length})</summary>
    <p>${d.feasible} / ${d.evaluated} ${t('trips within deadlines','rute tepat waktu')} · ${d.visited??'—'} ${t('visited','dikunjungi')} · ${d.pruned??'—'} ${t('pruned','dipangkas')}</p>
    <ul>${d.rejected.map(r=>{
      const {driver,donor,receiver}=names(s,r);
      const reason=r.reason==='pickup-late'?t('Pickup ','Jemput ')+time(r.pickup)+' > '+time(r.deadline):
        r.reason==='delivery-late'?t('Delivery ','Antar ')+time(r.delivery)+' > '+time(r.deadline):t('Missing travel time','Waktu tidak diketahui');
      return `<li>${driver.name} · ${donor.name} → ${receiver.name} · ${reason}</li>`;
    }).join('')}</ul></details>`;
}

function journalEntry(run,i,previous,current) {
  const {shift:s,plan:p}=run;
  const events=run.events??[run.event].filter(Boolean);
  const change=previous?p.matched-previous.plan.matched:null;
  const explanation=explainReassignment(run);
  const status=current?t('Current','Sekarang'):t('Historical','Riwayat');
  const delta=change===null?'':change===0?t('Same number matched','Porsi terjadwal tetap'):
    (change>0?'+':'')+meals(change)+t(' vs. #',' dari #')+i;
  return `<article class="journal-entry paper-sheet paper-tear${current?' is-current':''}">
    <div class="journal-stub">
      <div class="kicker">#${i+1} <span>${status}</span></div>
      <div class="journal-total"><strong>${p.matched}</strong> / ${meals(p.offered)}</div>
      ${delta?`<p class="journal-delta">${delta}</p>`:''}
      <small>${t('Nearest-first','Terdekat dahulu')} · ${meals(run.baseline.matched)}</small>
    </div>
    <div class="journal-body">
      <header><h3>${sourceLabel(run)}</h3><span class="kicker">${policy(run.strategy)} · ${minutes(p.minutes)}</span></header>
      ${events.map(e=>`<p><b>${entity(s,e.type,e.target).name}</b> · ${describe(e.type,e.fields)}</p>
        ${e.model?`<small>${intentName(e.model.label)} · ${t('log-score gap','selisih skor log')} ${e.model.margin.toFixed(2)}</small>`:''}`).join('')}
      ${explanation?`<p class="journal-why">${explanation}</p>`:''}
      ${changedRoutes(run)}
      <p class="journal-verified">${icon('shield')}${run.fallback?t('Verified fallback','Cadangan terverifikasi'):t('Verified loads, times, totals and unique assignments.','Muatan, waktu, total, dan keunikan tugas terverifikasi.')}</p>
      <div class="journal-footer">${checks(run)}
        <button type="button" data-replay="${i}">${t('Inspect run','Periksa rencana')} #${i+1}${icon('arrow')}</button>
      </div>
    </div>
  </article>`;
}

export function logView(history,blocked) {
  return `<div class="journal-head"><h2>${t('Run history','Riwayat')} · ${history.length}</h2>
    <div class="journal-actions">${btn('json',t('Save JSON','Simpan JSON'),'save')}</div></div>
    ${history.map((run,i)=>journalEntry(run,i,history[i-1],i===history.length-1&&!blocked)).reverse().join('')||
    `<p class="empty">${t('No verified runs yet.','Belum ada rencana terverifikasi.')}</p>`}`;
}
