import { t, time, minutes, meals, entity, names, esc } from './ui.js';
import { icon } from './art.js';
import { changesBetween } from './core/state.js';

export function fieldLabel(key) {
  return {
    available:t('Availability','Ketersediaan'), active:t('Active','Aktif'),
    readyAt:t('Ready','Siap'), deadline:t('Deadline','Batas waktu'),
    meals:t('Offer','Donasi'), capacity:t('Capacity','Kapasitas')
  }[key];
}

export function valueLabel(key,value) {
  if(key==='available')return value?t('Available','Tersedia'):t('Unavailable','Tidak tersedia');
  if(key==='active')return value?t('Yes','Ya'):t('No','Tidak');
  return key==='readyAt'||key==='deadline'?time(value):meals(value);
}

// The delay is a separate, reversible adjustment to the edited departure times.
// The confirmation screen still receives the final absolute values in one batch.
export function pendingEdits(original,base,selected,delay) {
  const row=(id,name,label,before,after)=>{
    const remove=t('Remove change','Hapus perubahan')+' · '+name+' · '+label;
    return `<div class="draft-line">
      <span><b>${esc(name)}</b><small>${label}</small></span>
      <span class="draft-values"><span>${before}</span> → <b>${after}</b></span>
      <button type="button" class="plain" data-revert="${id}" aria-label="${esc(remove)}" title="${esc(remove)}">${icon('undo')}</button>
    </div>`;
  };
  const rows=changesBetween(original,base).flatMap(({type,target,fields})=>{
    const item=entity(original,type,target);
    return Object.entries(fields).map(([key,next])=>
      row([type,target,key].join('/'),item.name,fieldLabel(key),valueLabel(key,item[key]),valueLabel(key,next)));
  });
  if(delay){
    const driver=entity(base,'driver',selected);
    rows.push(row('delay',driver?.name??t('All available drivers','Semua pengemudi tersedia'),
      t('Extra delay','Tambahan waktu'),minutes(0),'+'+minutes(delay)));
  }
  return rows.length?`<h2 class="kicker">${t('Pending changes','Usulan perubahan')} · ${rows.length}</h2>${rows.join('')}`:'';
}

function pickupStatus(run,id,previous) {
  const donor=entity(run.shift,'donor',id);
  const prior=previous&&entity(previous.shift,'donor',id);
  const was=previous?.plan.routes.find(r=>r.donorId===id);
  const highlight=(value,changed)=>previous&&changed?`<mark>${value}</mark>`:value;
  if(!donor.active)return `<span class="muted">${highlight(t('Inactive','Nonaktif'),prior?.active)}</span>`;
  const route=run.plan.routes.find(r=>r.donorId===id);
  const matched=route?.meals??0;
  const changed=!prior?.active||prior.meals!==donor.meals||(was?.meals??0)!==matched;
  const count=`<b>${highlight(`${matched} / ${meals(donor.meals)}`,changed)}</b>`;
  if(!route)return `<span>${count}<small>${highlight(t('Unassigned','Belum terjadwal'),!!was)}</small></span>`;
  const {driver,receiver}=names(run.shift,route);
  const trip=highlight(`${esc(driver.name)} → ${esc(receiver.name)}`,
    was?.driverId!==route.driverId||was?.receiverId!==route.receiverId);
  const schedule=highlight(`${time(route.pickup)} → ${time(route.delivery)}`,
    was?.pickup!==route.pickup||was?.delivery!==route.delivery);
  return `<span>${count}<small>${trip}<br>${schedule}</small></span>`;
}

// Compare by pickup ID, including offers that enter or leave the wave. A drop
// in demand is different from a driver rescuing more of the original offer.
export function pickupComparison(run,preview,from=t('Current','Saat ini'),to=t('Preview','Pratinjau')) {
  const rows=preview.shift.donors.filter(d=>d.active||entity(run.shift,'donor',d.id).active).map(d=>{
    const remaining=preview.plan.unmatched.find(item=>item.donorId===d.id)?.meals??0;
    return {donor:d,remaining};
  }).sort((a,b)=>b.remaining-a.remaining);
  if(!rows.length)return '';
  return `<div class="journal-changes preview-pickups">
    <div class="kicker"><span>${t('Pickup','Penjemputan')}</span><span>${esc(from)}</span><span>${esc(to)}</span></div>
    ${rows.map(({donor,remaining})=>`<div><b>${esc(donor.name)}${remaining?
      `<small>${remaining} ${t('unmatched','belum terjadwal')}</small>`:''}</b>${pickupStatus(run,donor.id)}${pickupStatus(preview,donor.id,run)}</div>`).join('')}
  </div>`;
}
