import { createShift } from './data/shift.js';
import { changesBetween } from './core/state.js';
import { openRecord } from './core/commands.js';
import { t, esc, meals, btn, controls } from './ui.js';
import { icon } from './art.js';

export const isCloud = () => !!document.querySelector('meta[name="porsi-storage"][content="supabase"]');
export const hasDatabase = () => isCloud() || !!document.querySelector('meta[name="porsi-storage"][content="sqlite"]');
export const apiPath = route => (isCloud() ? '/api/porsi?route=' : '/api/') + route;

function failure(status) {
  const message = ({
    400: t('Check the shift name and the values you entered.', 'Periksa nama sif dan nilai yang dimasukkan.'),
    403: t('You need team access to open this shift. Contact the owner.',
      'Anda perlu akses tim untuk membuka sif ini. Hubungi pemilik.'),
    404: t('Shift not found.', 'Sif tidak ditemukan.'),
    409: t('Another session changed this shift. Your edit was not saved. Reload and review the latest plan.',
      'Sesi lain mengubah sif ini. Perubahan Anda belum tersimpan. Muat ulang dan periksa rencana terbaru.'),
    422: t('The saved shift could not be verified. Its data is intact.',
      'Sif tersimpan tidak dapat diverifikasi. Data tetap utuh.'),
  })[status] ?? t('Cannot confirm the database state. Check the Porsi server, then reload the shift.',
    'Status basis data belum dapat dipastikan. Periksa server Porsi lalu muat ulang sif.');
  return Object.assign(new Error(message), { status });
}

async function request(path, body) {
  let response;
  try {
    response = await fetch(apiPath('shifts' + path), {
      cache: 'no-store', signal: AbortSignal.timeout(15000),
      ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });
  } catch { throw failure(0); }
  if (response.status===401) location.reload();
  if (!response.ok) throw failure(response.status);
  try { return await response.json(); }
  catch { throw failure(0); }
}

export const listShifts = async () => (await request('')).shifts;
export const latestRevision = async id => isCloud()
  ? (await request('/'+id+'/revision')).revision
  : (await listShifts()).find(row=>row.id===id)?.revision;

function hydrate(row) {
  const { journal, ...info } = row;
  try {
    if (!journal) throw failure(422);
    return { agent: openRecord(journal).agent, info };
  } catch { throw failure(422); }
}

export async function loadShift(id) {
  id ??= (await listShifts())[0]?.id;
  if (!/^[0-9a-f-]{36}$/.test(id)) throw failure(404);
  return hydrate(await request('/' + id));
}

export async function saveShift({ id, revision }, command) {
  return hydrate(await request('/' + id, { revision, command }));
}

export async function newShift(name, network) {
  return hydrate(await request('', { name, network }));
}

// Pick only the network fields of a Porsi export. Rebuild registered names and
// travel times from the local fixture. Never trust imported routes or history.
export function importNetwork(value) {
  const template = createShift();
  const draft = createShift();
  const run = value?.runs?.at?.(-1);
  const invalid = () => { throw Error(t('Choose a valid Porsi JSON export.', 'Pilih berkas JSON Porsi yang valid.')); };
  if (!run?.shift || value.blocked) invalid();
  for (const [role, fields] of Object.entries({
    drivers: ['available','capacity','readyAt'], donors: ['active','meals','deadline'],
    receivers: ['active','capacity','deadline'],
  })) {
    const rows = run.shift[role];
    if (!Array.isArray(rows) || rows.length !== draft[role].length) invalid();
    for (const item of draft[role]) {
      const row = rows.find(r => r?.id === item.id);
      if (!row) invalid();
      for (const key of fields) {
        if (key === 'readyAt' && row[key] === undefined) continue;
        if (typeof row[key] !== typeof item[key]) invalid();
        item[key] = row[key];
      }
    }
  }
  const strategy = run.strategy ?? 'efficient';
  if (!['efficient','resilient','stable'].includes(strategy)) invalid();
  return { changes: changesBetween(template, draft), strategy };
}

export function databaseBadge(info) {
  const label=t('Saved shifts','Sif tersimpan');
  return btn('database',`<span id="db-name">${esc(info.name)}</span>${icon('next')}`, 'database', 'plain db-badge',
    `title="${label} · ${isCloud()?'Supabase':'SQLite'}" aria-label="${label} · ${esc(info.name)}"`);
}

export function shiftManager(rows, active) {
  const title=t('New shift','Sif baru');
  const hint=isCloud()?t('Your team shares these shifts on Supabase. Open a shift to load its latest plan.',
    'Tim Anda berbagi sif ini di Supabase. Buka sif untuk memuat rencana terbaru.'):
    t('SQLite on this computer. Open a shift to load its latest plan.',
      'SQLite di komputer ini. Buka sif untuk memuat rencana terbaru.');
  return `<p class="hint">${hint}</p>
    <div class="shifts">${rows.map(row => {
      const stamp = new Date(row.updatedAt).toLocaleString(t('en-GB','id-ID'),{
        day:'numeric', month:'short', hour:'2-digit', minute:'2-digit', timeZone:'Asia/Jakarta'
      });
      return `<button class="history-row" data-switch-shift="${esc(row.id)}" ${row.id===active?'aria-current="true"':''}>
        <span><b>${esc(row.name)}</b> ${row.id===active?icon('check'):''}
        <small>${stamp} WIB · <span style="white-space:nowrap">${t('Revision','Revisi')} ${row.revision}</span></small></span>
        <span>${row.blocked?t('Blocked','Diblokir'):row.matched+' / '+meals(row.offered)}</span>${icon('next')}</button>`;
    }).join('')}</div>
    <form id="create-shift"><h3>${icon('plus')}${title}</h3>
      <label>${t('Shift name','Nama sif')}<input id="shift-name" maxlength="60" autocomplete="off" required></label>
      <label>${t('Start with','Mulai dengan')}<select id="shift-source">
        <option value="fresh">${t('Original Jakarta network','Jaringan awal Jakarta')}</option>
        <option value="copy">${t('Current network and strategy','Jaringan dan strategi saat ini')}</option>
        <option value="file">${t('Network from a Porsi JSON export','Jaringan dari ekspor JSON Porsi')}</option>
      </select></label>
      <label hidden id="choose-export">${t('Porsi JSON file','Berkas JSON Porsi')}<input type="file" id="shift-file" accept=".json,application/json"></label>
      <small>${t('Each shift has its own history. Copies and imports recalculate routes from the latest network.',
        'Setiap sif memiliki riwayat sendiri. Salinan dan impor menghitung ulang rute dari jaringan terbaru.')}</small>
      ${controls(t('Create shift','Buat sif'))}
    </form>`;
}
