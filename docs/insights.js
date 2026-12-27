import { avatar, icon } from './art.js';
import { t, esc, btn, meals, minutes, names, sourceLabel, policy } from './ui.js';
import { margin } from './routes.js';

const ratio = (value, total) => total ? 100 * value / total : 0;
const percent = (value, total) => total ? Math.floor(ratio(value, total)) + '%' : '—';
const track = (value, total, style = '') => `<span class="in-track ${style}" aria-hidden="true">
  <span style="width:${ratio(value, total)}%"></span></span>`;

// The outer rim of the plate measures the share of offered meals with a ride.
function plate(matched, offered) {
  return `<div class="in-plate">
    <svg viewBox="0 0 166 114" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.3">
      <circle cx="83" cy="57" r="54"/>
      <circle cx="83" cy="57" r="47" stroke="var(--line)" stroke-width="8"/>
      <circle cx="83" cy="57" r="47" stroke="var(--brand)" stroke-width="8" pathLength="100"
        stroke-dasharray="${ratio(matched, offered)} 100" transform="rotate(-90 83 57)"/>
      <circle cx="83" cy="57" r="40" stroke-width="1.25"/>
      <g stroke-linejoin="round" stroke-linecap="round" fill="var(--gold)">
        <path d="M3 16v19q0 7 6 9L7 94q0 8 5 8t5-8l-2-50q6-2 6-9V16M9 16v17M15 16v17"/>
        <path d="M164 33c0-25-20-25-20 0q0 10 7 13l-2 48q0 8 5 8t5-8l-2-48q7-3 7-13Z"/>
      </g>
    </svg>
    <b>${percent(matched, offered)}</b>
  </div>`;
}

function overview({ plan, baseline, strategy, fallback }) {
  const { matched, offered } = plan;
  const gain = matched - baseline.matched;
  const label = fallback ? t('Fallback plan', 'Rencana cadangan') : policy(strategy);
  const comparison = fallback ? t('Using verified nearest-first routes.', 'Menggunakan rute terdekat yang terverifikasi.') :
    gain === 0 ? t('Same coverage as nearest-first.', 'Cakupan sama dengan metode terdekat.') :
    `<b>${gain > 0 ? '+' : ''}${meals(gain)}</b> ${t('vs. nearest-first', 'dibanding metode terdekat')}`;
  return `<section class="in-overview">
    <div class="space"><h2>${t('Latest coverage', 'Cakupan terakhir')}</h2><span class="in-policy kicker">${label}</span></div>
    <div class="in-score">
      ${plate(matched, offered)}
      <div><strong>${matched} <span>/ ${offered}</span></strong>
        <p>${t('Meals matched', 'Porsi teralokasi')}</p>
        <p class="${matched < offered ? 'in-full' : 'muted'}">${!offered ? t('No active offers', 'Tidak ada tawaran aktif') :
          `${offered - matched} ${t('unmatched', 'belum teralokasi')}`}</p>
      </div>
    </div>
    <div class="space in-compare">
      <p>${comparison}</p>
      ${btn('compare',t('Compare plans','Bandingkan'),'compare','link')}
    </div>
  </section>`;
}

function trend(history) {
  const baseline = t('Nearest-first', 'Terdekat');
  const replay = t('Inspect run', 'Lihat proses');
  const rows = history.map((run, index) => {
    const { plan, baseline: base } = run;
    const source = sourceLabel(run);
    const label = run.fallback ? t('Fallback', 'Cadangan') : 'Porsi';
    return `<button class="in-run" type="button" data-replay="${index}">
      <span class="space"><b><span class="kicker">№ ${String(index + 1).padStart(2, '0')}</span> ${source}</b>
        <span class="in-open">${replay}${icon('arrow')}</span></span>
      <span class="in-bar"><span>${label}</span>${track(plan.matched, plan.offered)}<b>${plan.matched} / ${plan.offered}</b></span>
      <span class="in-bar"><span>${baseline}</span>${track(base.matched, base.offered, 'in-base')}<b>${base.matched} / ${base.offered}</b></span>
    </button>`;
  }).reverse();
  return `<section class="in-trend">
    <h2>${t('Coverage by run', 'Cakupan tiap proses')}</h2>
    <p class="muted">${t('Matched / offered meals, newest first.', 'Porsi teralokasi / ditawarkan, terbaru di atas.')}</p>
    <div class="in-series">${rows.slice(0, 2).join('')}</div>
    ${rows.length > 2 ? `<details>
      <summary>${t('Earlier runs', 'Proses sebelumnya')} (${rows.length - 2})</summary>
      <div class="in-earlier">${rows.slice(2).join('')}</div>
    </details>` : ''}
    ${history.length === 1 ? `<small>${t('Confirm an update to compare runs.', 'Konfirmasi perubahan untuk membandingkan proses.')}</small>` : ''}
  </section>`;
}

function recovery(history) {
  // Summing recovered values across versions would count the same meals twice.
  const index = history.findLastIndex(r => r.surviving != null && !r.fallback);
  if (index < 0) return '';
  const { plan, surviving, recovered } = history[index];
  return `<aside class="in-recovery">
    <div><h2>${t('Latest cancellation', 'Pembatalan terakhir')}</h2>
      <p>${t('Unchanged assignments', 'Penugasan yang tersisa')} <b>${surviving}</b> → ${t('after replanning', 'setelah dijadwalkan ulang')} <b>${meals(plan.matched)}</b></p>
    </div>
    <button class="link" type="button" data-replay="${index}">#${index + 1} · ${meals(recovered)} ${t('recovered', 'dipulihkan')}${icon('arrow')}</button>
  </aside>`;
}

function capacity({ shift, plan }, drivers) {
  const group = drivers ? shift.drivers : shift.receivers;
  const enabled = item => drivers ? item.available : item.active;
  const total = group.reduce((sum, item) => sum + (enabled(item) ? item.capacity : 0), 0);
  const rows = group.map(item => {
    const routes = plan.routes.filter(r => (drivers ? r.driverId : r.receiverId) === item.id);
    const used = routes.reduce((sum, route) => sum + route.meals, 0);
    const off = drivers ? t('Unavailable', 'Tidak tersedia') : t('Inactive', 'Nonaktif');
    const detail = enabled(item) ? `${used} / ${item.capacity} · ${percent(used, item.capacity)}` : off;
    return `<button type="button" class="in-line" data-try="${drivers ? 'driver' : 'receiver'}/${esc(item.id)}"
      aria-label="${esc(item.name)} · ${detail} · ${t('Try changes in Simulation', 'Coba perubahan di Simulasi')}">
      ${drivers ? avatar(item.id) : ''}
      <span><span class="space"><b>${esc(item.name)}</b><span>${detail}</span></span>
      ${enabled(item) ? track(used, item.capacity, 'in-cap') : ''}</span>
      ${icon('arrow')}
    </button>`;
  });
  return `<section>
    <h2>${drivers ? t('Driver capacity', 'Kapasitas pengemudi') : t('Receiver capacity', 'Kapasitas penerima')}</h2>
    <p class="muted">${t('In use', 'Terpakai')} · <b>${plan.matched} / ${meals(total)}</b>.
      ${drivers ? t('Select a driver to test changes.', 'Pilih pengemudi untuk mencoba perubahan.') :
        t('Select a receiver to test changes.', 'Pilih penerima untuk mencoba perubahan.')}</p>
    ${rows.join('')}
  </section>`;
}

function delayTest(tightest) {
  // An on-time arrival exactly at the deadline is still valid. The next
  // minute tests whether replanning can keep the shift covered.
  if (!tightest || tightest.buffer >= 30) return '';
  const delay = tightest.buffer + 1;
  const name = esc(tightest.driver.name);
  return `<div class="in-test">
    <button type="button" class="link" data-try="driver/${esc(tightest.driver.id)}" data-late="${delay}">
      ${icon('flask')}${t(`Test a ${delay}-minute delay for ${name}`, `Uji jika ${name} terlambat ${delay} menit`)}${icon('arrow')}
    </button>
  </div>`;
}

function deadlines({ shift, plan }) {
  const routes = plan.routes.map(route => {
    const { driver, donor, receiver } = names(shift, route);
    const buffer = margin(shift, route);
    const stop = donor.deadline - route.pickup === buffer ? donor : receiver;
    return { driver, stop, buffer };
  }).sort((a, b) => a.buffer - b.buffer);
  const longest = Math.max(1, ...routes.map(r => r.buffer));
  return `<section>
    <h2>${t('Deadline buffers', 'Sisa waktu')}</h2>
    ${routes.length ? `<p class="muted">${t('Least time to spare on each route. Select a stop for the driver brief.',
      'Sisa waktu tersingkat per rute. Pilih lokasi untuk melihat panduan pengemudi.')}</p>` : ''}
    ${routes.map(({ driver, stop, buffer }) => `<button type="button" class="in-line" data-driver="${esc(driver.id)}">
      <span><span class="space"><b>${esc(driver.name)} · ${esc(stop.name)}</b>
        <span class="${buffer === 0 ? 'in-full' : ''}">${minutes(buffer)}</span></span>
      ${track(buffer, longest, buffer === 0 ? 'in-zero' : 'in-base')}</span>
      ${icon('arrow')}
    </button>`).join('') || `<p class="in-empty">${t('No assigned trips.', 'Belum ada rute.')}</p>`}
    ${delayTest(routes[0])}
  </section>`;
}

function shortages(history, current) {
  // Count a pickup only in runs when it was active. An inactive site is
  // neither a missed pickup nor a successful one.
  const sites = current.shift.donors.map(donor => {
    const active = history.filter(run => run.shift.donors.some(d => d.id === donor.id && d.active));
    const misses = active.filter(run => run.plan.unmatched.some(u => u.donorId === donor.id)).length;
    const remaining = current.plan.unmatched.find(u => u.donorId === donor.id)?.meals ?? 0;
    return { donor, remaining, misses, total: active.length };
  }).filter(site => site.total).sort((a, b) => b.remaining - a.remaining || b.misses - a.misses);
  const open = sites.filter(site => site.remaining > 0);
  return `<section>
    <h2>${t('Pickup shortages', 'Sisa di lokasi jemput')}</h2>
    <p class="muted">${t('Unmatched meals now · runs with a shortage / active runs.', 'Sisa porsi saat ini · proses dengan sisa porsi / proses aktif.')}</p>
    ${sites.map(({ donor, remaining, misses, total }) => `<div class="in-line"><div>
      <div class="space"><b>${esc(donor.name)}</b>
        <span class="${remaining ? 'in-full' : ''}">${donor.active ? meals(remaining) : t('Inactive', 'Nonaktif')} · ${misses} / ${total}</span></div>
      ${track(misses, total)}
    </div></div>`).join('') || `<p class="in-empty">${t('No active offers.', 'Tidak ada tawaran aktif.')}</p>`}
    ${open.length ? `<div class="in-test">
      <span>${icon('flask')}${t('Test pickup changes', 'Uji perubahan penjemputan')}</span>
      ${open.map(({ donor }) => `<button type="button" class="link" data-try="donor/${esc(donor.id)}"
        aria-label="${t('Test pickup changes', 'Uji perubahan penjemputan')} · ${esc(donor.name)}">
        ${esc(donor.name)}${icon('arrow')}
      </button>`).join('')}
    </div>` : ''}
  </section>`;
}

export function insights(history) {
  const current = history.at(-1);
  if (!current) return `<p class="paper-sheet">${t('No verified runs yet.', 'Belum ada proses terverifikasi.')}</p>`;
  return `<div class="insights">
    <div class="in-pair in-summary paper-sheet paper-tear">${overview(current)}${trend(history)}</div>
    ${recovery(history)}
    <div class="in-pair in-watch">${deadlines(current)}${shortages(history, current)}</div>
    <div class="in-pair paper-sheet paper-tear">${capacity(current, true)}${capacity(current, false)}</div>
  </div>`;
}
