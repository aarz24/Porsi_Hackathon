import { t, esc, entity, btn, describe, role, intentName, fieldInputs, readFields, controls } from './ui.js';
import { conflicts } from './core/state.js';
import { planReview, projectChange } from './review.js';
import { icon } from './art.js';

export const samples = [
  'Raka, maaf motor mogok. Aku nggak bisa ikut antar.',
  'Masih ada 30 nasi kotak di Aula TIM. Bisa diambil sebelum 16.30.',
  'Dapur Kita can accept 40 meal boxes until 16:50.',
  'Raka here. I can drive again.',
  'Ada 20 atau 30 kotak di aula, mungkin besok.',
  'Bimo baru bisa berangkat jam 16.10.'
];
samples.push([samples[0],samples[5],samples[1]].join('\n'));

export function composer(inline=false) {
  const captions=t(['Cancellation','Offer','Request','Return','Unclear','Delay','3 messages'],
    ['Batal','Donasi','Permintaan','Kembali','Ambigu','Terlambat','3 pesan']);
  return `<form id="message-form">
    <label for="message-text" class="pad-guide" id="pad-guide">${t('One fictional update per line. Up to 5 messages, 800 characters each.',
      'Satu pesan fiktif per baris. Maksimal 5 pesan, masing-masing 800 karakter.')}</label>
    <textarea id="message-text" aria-label="${t('Messages','Pesan')}" aria-describedby="pad-guide" rows="5" required maxlength="4004"
      placeholder="${t('Paste a volunteer update in English or Indonesian…','Tempel pesan relawan dalam bahasa Indonesia atau Inggris…')}"></textarea>
    <fieldset class="samples"><legend class="kicker">${t('Try a sample','Coba contoh')}</legend>
      ${captions.map((label,i)=>`<button type="button" data-sample="${i}">${label}</button>`).join('')}
    </fieldset>
    <p class="hint">${icon('shield')}${t('Text stays on this device. Only confirmed fields are saved.','Teks tetap di perangkat ini. Hanya data yang dikonfirmasi yang disimpan.')}</p>
    ${inline?`<div class="end"><button type="reset" class="plain">${t('Clear','Kosongkan')}</button>
      <button type="submit" class="primary">${t('Review updates','Tinjau pesan')}${icon('arrow')}</button></div>`:
      controls(t('Review updates','Tinjau pesan'))}</form>`;
}

function emptyInbox() {
  return `<div class="mail-empty">
    <svg viewBox="0 0 190 136" width="190" height="136" fill="none" stroke="var(--ink)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">
      <path d="M13 121q89-10 162-4l-9 5 12 3q-85-2-165 4l7-5Z" fill="var(--gold)" stroke="none"/>
      <g transform="rotate(-4 96 72)">
        <path d="M39 57 87 19q8-7 16 0l48 38v64H39Z" fill="var(--brand)"/>
        <path d="M56 83V20l6 4 6-4 6 4 6-4 6 4 6-4 6 4 6-4 6 4 6-4 6 4 6-4 6 4v59Z" fill="var(--stock)"/>
        <path d="M68 37h34M68 47h52M68 57h41" />
        <path d="M39 57l56 40 56-40v64H39Z" fill="var(--gold)"/>
        <path d="m39 121 48-35q8-6 16 0l48 35Z" fill="#ffda74"/>
        <circle cx="131" cy="42" r="19" stroke="var(--brand)" stroke-width="4" fill="var(--stock)"/>
        <path d="m122 43 6 6 12-15" stroke="var(--brand)" stroke-width="4"/>
      </g>
      <path stroke="var(--brand)" d="m18 46 9 6M9 61l14 2m132-43 5-9m4 17 10-6m-6 16 12-1"/>
    </svg>
    <h3>${t('No messages confirmed yet','Belum ada pesan terkonfirmasi')}</h3>
    <p>${t('Confirm a message to see the changes here and reopen the plan it created.',
      'Konfirmasi pesan untuk melihat perubahannya di sini dan membuka kembali rencana yang dihasilkan.')}</p>
  </div>`;
}

export function inbox(history) {
  let total=0;
  const rows=history.map((run,i)=>{
    const events=run.events.filter(e=>e.source==='message');
    if(!events.length) return '';
    total+=events.length;
    return `<button class="mail-run" type="button" data-replay="${i}">
      <span class="space"><span class="kicker">${t('Run','Rencana')} № ${String(i+1).padStart(2,'0')}</span>
        <span class="mail-coverage">${run.plan.matched} / ${run.plan.offered} ${t('meals matched','porsi terjadwal')}</span></span>
      ${events.map(e=>`<span class="mail-change"><b>${esc(entity(run.shift,e.type,e.target).name)}</b>
        <span>${describe(e.type,e.fields)}</span>
        <small>${t('Model prediction','Prediksi model')} · ${intentName(e.model.label)}</small></span>`).join('')}
      <span class="ticket-open">${t('Open plan','Buka rencana')}${icon('arrow')}</span>
    </button>`;
  });
  return `<div class="correspondence">
    <section class="paper-sheet paper-tear message-pad">
      <div class="space"><h2>${t('New message','Pesan baru')}</h2><span class="kicker">EN / ID</span></div>
      ${composer(true)}
    </section>
    <section class="mail-archive">
      <div class="space"><h2>${t('Confirmed updates','Perubahan terkonfirmasi')}</h2><span class="amount">${total}</span></div>
      ${total?rows.reverse().join(''):emptyInbox()}
    </section>
  </div>`;
}

export function highlight(text,spans=[]) {
  let end=0, html='';
  for(const span of [...spans].sort((a,b)=>a.start-b.start)) {
    if(span.start<end || span.end<=span.start || span.end>text.length) continue;
    html+=esc(text.slice(end,span.start))+`<mark class="${esc(span.kind)}">${esc(text.slice(span.start,span.end))}</mark>`;
    end=span.end;
  }
  return html+esc(text.slice(end));
}

function editGroup(s,review,kind) {
  const type=kind==='delay'?'driver':kind;
  const {proposed,errors}=review;
  const fields={...(proposed?.type===type ? proposed.fields : {})};
  if(errors.status) delete fields.available;
  if(errors.readyAt) delete fields.readyAt;
  return `<label>${t('Registered name','Nama terdaftar')}<select class="target" required>
    <option value="">${t('Choose a name','Pilih nama')}</option>
    ${s[type+'s'].map(x=>`<option value="${x.id}" ${x.id===proposed?.target?'selected':''}>${x.name}</option>`).join('')}</select></label>
    ${fieldInputs(type,fields,kind==='delay'?'delay':'status')}`;
}

export function reviewCards(texts,reviews,s) {
  const issues={intent:'Periksa jenis perubahan.',target:'Pilih satu nama terdaftar.',status:'Periksa maksud pesan.',
    quantity:'Isi jumlah pasti 1–500.',deadline:'Isi satu batas waktu yang valid.',date:'Hanya untuk sif ini.',readyAt:'Periksa jam berangkat.'};
  return `<form id="review-form">${reviews.map((r,i)=>{
    const {model,proposed,errors}=r;
    const kind=model.label==='delay'?'delay':proposed?.type;
    const note=Object.entries(errors).map(([key,msg])=>t(msg,issues[key]||'Periksa nilai ini.')).join(' ');
    return `<section class="review" data-index="${i}"><div class="space"><b>${i+1}. ${intentName(model.label)}</b>
      ${proposed?`<label class="inline"><input class="include" type="checkbox" checked>${t('Include','Sertakan')}</label>`:''}</div>
      <blockquote ${!i?'id="original-message"':''}>${highlight(texts[i],r.spans)}</blockquote>
      ${note?`<p class="alert">${esc(note)}</p>`:''}
      ${proposed?`<fieldset><label>${t('Update type','Jenis perubahan')}
        <select class="kind">${['driver','delay','donor','receiver'].map(k=>`<option value="${k}" ${k===kind?'selected':''}>${k==='delay'?intentName('delay'):role(k)}</option>`).join('')}</select></label>
        <div class="edit-fields">${editGroup(s,r,kind)}</div><small class="current"></small>
        ${!r.ready?`<label class="inline"><input type="checkbox" required>${t('I checked the corrected details.','Saya memeriksa data yang diperbaiki.')}</label>`:''}</fieldset>`:''}</section>`;
  }).join('')}
  <div id="preview" role="status"></div>
  ${reviews.some(r=>r.proposed)?controls(t('Confirm & replan','Konfirmasi & hitung')):`<div class="end">${btn('message',t('Try again','Ulangi'))}${btn('network',t('Edit network','Ubah jaringan'),'edit','primary')}</div>`}
  </form>`;
}

export function bindReview(form,reviews,run) {
  const preview=form.querySelector('#preview');
  const submit=form.querySelector('[type=submit]');
  const rows=[...form.querySelectorAll('.review')];
  if(!submit) return;
  function update(){
    const corrections=rows.map(row=>{
      const group=row.querySelector('fieldset');
      if(!group) return null;
      group.disabled=!row.querySelector('.include').checked;
      const kind=row.querySelector('.kind').value;
      const type=kind==='delay'?'driver':kind;
      const target=row.querySelector('.target').value;
      const item=entity(run.shift,type,target);
      row.querySelector('.current').textContent=item?t('Current · ','Saat ini · ')+describe(type,item):'';
      return group.disabled ? null : {type,target,fields:readFields(group)};
    });
    submit.disabled=true;
    if(!corrections.some(Boolean)||form.querySelector(':invalid')) {
      preview.textContent=t('Include an update and complete the required fields.','Sertakan perubahan dan lengkapi data yang diperlukan.');
    } else if(conflicts(corrections).some(a=>a.length)) {
      preview.textContent=t('Conflicting updates. Edit the values or exclude a message.','Perubahan bertentangan. Ubah nilainya atau abaikan salah satu pesan.');
    } else {
      try {
        const open=preview.querySelector('details')?.open;
        const after=projectChange(run,corrections.filter(Boolean));
        preview.innerHTML=planReview(run,after,{fold:true});
        const details=preview.querySelector('details');
        if(details&&open)details.open=true;
        submit.disabled=false;
      } catch { preview.textContent=t('Could not verify preview.','Pratinjau tidak dapat diverifikasi.'); }
    }
    return corrections;
  }
  form.addEventListener('input',event=>{
    if(event.target.matches('.kind')) {
      const row=event.target.closest('.review');
      row.querySelector('.edit-fields').innerHTML=editGroup(run.shift,reviews[row.dataset.index],event.target.value);
    }
    update();
  });
  update();
  return update;
}
