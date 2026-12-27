import { icon } from './art.js';

let lang = 'en';
export const language = () => lang;
export const setLanguage = value => { lang = value === 'id' ? 'id' : 'en'; };
export const t = (english, indonesian) => lang === 'id' ? indonesian : english;
export const esc = value => String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
export const find = (items, id) => items.find(item => item.id === id);
export const time = n => [Math.floor(n/60), n%60].map(v => String(v).padStart(2,'0')).join(':');
export const minutes = n => n == null ? '—' : n + t(' min',' mnt');
export const meals = n => n + t(n === 1 ? ' meal' : ' meals',' porsi');
export const tabNames = () => ({
  dispatch:t('Dispatch','Pengantaran'), inbox:t('Inbox','Pesan'), simulation:t('Simulation','Simulasi'),
  network:t('Network','Jaringan'), insights:t('Insights','Analisis'), log:t('Agent log','Log agen')
});
export const role = type => ({
  driver:t('Drivers','Pengemudi'), donor:t('Pickups','Penjemputan'), receiver:t('Receivers','Penerima')
})[type];
export const strategies = ['efficient','resilient','stable'];
export const policy = strategy => ({
  efficient:t('Efficient','Efisien'), resilient:t('Resilient','Tangguh'), stable:t('Stable','Stabil')
})[strategy || 'efficient'];
export const objective = strategy => ({
  efficient:t('Least driving and loading time','Waktu berkendara dan muat tersingkat'),
  resilient:t('Largest minimum time buffer','Sisa waktu minimum terbesar'),
  stable:t('Fewest pickup reassignments','Paling sedikit perubahan penugasan')
})[strategy];
export const intentName = name => ({
  cancel:t('Driver cancellation','Pengemudi batal'), available:t('Driver available','Pengemudi tersedia'),
  delay:t('Departure time','Jam berangkat'), offer:t('Donation offer','Tawaran donasi'),
  request:t('Receiving request','Permintaan penerima'), other:t('Unrelated message','Pesan lain')
})[name] ?? t('Unclear intent','Maksud tidak jelas');
export const btn = (action,label,symbol='',style='',extra='') =>
  `<button type="button" data-action="${action}" class="${style}" ${extra}>${symbol ? icon(symbol) : ''}${label}</button>`;
export const chip = (label,symbol='check',style='') =>
  `<span class="chip ${style}">${icon(symbol)}${label}</span>`;
export const controls = label => `<div class="end">${btn('close',t('Cancel','Batal'))}<button type="submit" class="primary">${label}</button></div>`;
export const names = (s,r) => ({
  driver:find(s.drivers,r.driverId), donor:find(s.donors,r.donorId), receiver:find(s.receivers,r.receiverId)
});
export const entity = (s,type,id) => find(s[type+'s'],id);
export function describe(type, x) {
  const parts=[];
  if ('available' in x) parts.push(x.available ? t('Available','Tersedia') : t('Unavailable','Tidak tersedia'));
  if ('active' in x) parts.push(x.active ? t('Active','Aktif') : t('Inactive','Nonaktif'));
  if ('capacity' in x || 'meals' in x) parts.push(meals(x.capacity ?? x.meals));
  if ('deadline' in x) parts.push(t('by ','batas ')+time(x.deadline));
  if ('readyAt' in x) parts.push(t('leaves ','berangkat ')+time(x.readyAt));
  return parts.join(' · ');
}

export function fieldInputs(type, fields, mode='all') {
  const options=(values,v) => values.map(([k,label]) => `<option value="${k}" ${v === k ? 'selected':''}>${label}</option>`).join('');
  const clock=(label,key) => `<label>${label} (WIB)<input type="time" name="${key}" required min="16:00" max="23:59" value="${fields[key] ? time(fields[key]) : ''}"></label>`;
  const count=type==='donor'?'meals':'capacity';
  const qty=`<label>${type==='donor'?t('Meals offered','Jumlah porsi'):t('Capacity in meals','Kapasitas porsi')}<input name="${count}" type="number" required min="1" max="500" step="1" value="${fields[count]??''}"></label>`;
  if (type==='driver') {
    const status=`<label>${t('Availability','Ketersediaan')}<select name="available" required>
      <option value="">${t('Choose status','Pilih status')}</option>${options([[true,t('Available','Tersedia')],[false,t('Unavailable','Tidak tersedia')]], fields.available)}</select></label>`;
    const ready=clock(t('Earliest departure','Berangkat paling awal'),'readyAt');
    return mode==='delay'?ready:mode==='status'?status:status+qty+ready;
  }
  return qty+clock(type==='donor'?t('Pick up by','Batas jemput'):t('Deliver by','Batas antar'),'deadline')+
    (mode==='all'?`<label class="inline"><input type="checkbox" name="active" ${fields.active?'checked':''}>${t('Active this shift','Aktif pada sif ini')}</label>`:
    `<small>${t('Activates this site and replaces its current quantity and deadline.','Mengaktifkan lokasi dan mengganti jumlah serta batas waktu.')}</small>`);
}

export function readFields(root) {
  const fields={};
  for (const input of root.querySelectorAll('[name]')) {
    const {name,value}=input;
    if (name==='available') fields.available=value==='true';
    else if (name==='active') fields.active=input.checked;
    else if (name==='capacity'||name==='meals') fields[name]=Number(value);
    else if (name==='readyAt'||name==='deadline') {
      const [h,m]=value.split(':').map(Number);
      fields[name]=h*60+m;
    }
  }
  if ('deadline' in fields && !('active' in fields)) fields.active=true;
  return fields;
}

export function sourceLabel(run) {
  return ({ test:t('Test cancellation','Uji pembatalan'), network:t('Network edit','Perubahan jaringan'),
    message:t('Message','Pesan'), simulation:t('Simulation','Simulasi'), restore:t('Restored shift','Sif dipulihkan'),
    strategy:t('Strategy changed','Strategi diubah') })[run.source ?? run.event?.source] ?? t('Initial shift','Sif awal');
}
