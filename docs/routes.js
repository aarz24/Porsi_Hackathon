import { avatar, icon } from './art.js';
import { t, time, minutes, meals, names, btn } from './ui.js';

export const colors = ['#c13e22','#7652aa','#ad6510','#40589e'];
export const margin = (s,r) => {
  const {donor,receiver}=names(s,r);
  return Math.min(donor.deadline-r.pickup,receiver.deadline-r.delivery);
};
export const buffer = (s,p) => p.routes.length ? Math.min(...p.routes.map(r=>margin(s,r))) : null;

function streets() {
  // A schematic background. No coordinates, tiles or live geolocation.
  return `<defs>
    <pattern id="blocks" width="183" height="118" patternTransform="rotate(-18)" patternUnits="userSpaceOnUse">
      <rect width="183" height="118" fill="#fffbf2"/>
      <g fill="#f4e9d9">
        <rect width="78" height="49" rx="5" x="3" y="3"/><rect width="89" height="49" rx="5" x="90" y="3"/>
        <rect width="40" height="55" rx="4" x="3" y="59"/><rect width="33" height="55" rx="4" x="48" y="59"/>
        <rect width="89" height="24" rx="4" x="90" y="59"/><rect width="89" height="26" rx="4" x="90" y="88"/>
      </g>
      <path d="M12 12h33v12H12zm46 0h14v28H58zm55 0h54v32h-12V25h-42zM10 66h25v36H10z" fill="#ecdfce" opacity=".65"/>
    </pattern>
    <path id="arteries" d="M-20 76q126-17 210 3t174 77q55 28 119-3L760 38M-20 281q155 5 239-73T431 80L538-22M80-18l68 152 127 210M440 352l65-122q31-45 104-46l150-17M610-20l63 355"/>
    <g id="grove" stroke="#f0c699" stroke-width="1.5" fill="#ffdea8"><circle r="9"/><circle cx="12" cy="7" r="7"/><circle cx="-6" cy="10" r="6"/></g>
  </defs>
  <rect width="740" height="324" fill="url(#blocks)"/>
  <path d="M391-25C371 36 480 60 451 117S337 181 380 239s64 73 24 116" stroke="#d6dcee" stroke-width="23" fill="none"/>
  <use href="#arteries" stroke="#eaddc8" stroke-width="16" fill="none"/>
  <use href="#arteries" stroke="#fffdf8" stroke-width="12" fill="none"/>
  <g opacity=".85"><use href="#grove" x="45" y="68"/><use href="#grove" x="699" y="132"/><use href="#grove" x="272" y="189"/><use href="#grove" x="151" y="288"/><use href="#grove" x="506" y="38"/></g>
  <g transform="translate(328 64)" fill="#fff8e8" stroke="#b7967e" stroke-width="1.7" stroke-linejoin="round">
    <path d="M-22 14h44v5h-44zM-15 14l2-6h26l2 6zM-17 3h34l-4 5h-26zM-4 3l2-28h4L4 3zM-6-25l-1-4h14l-1 4z"/>
    <path d="M0-30q-8-3 1-13-1 5 3 8l-2 5Z" fill="#ffc74a"/>
  </g>`;
}

function mapRoute(s, r, i, n, narrow) {
  const {driver,donor,receiver}=names(s,r);
  const gap=(n===4?368:292)/n, y=16+gap*(i+.5);
  const y1=y+[6,-8,5,0][i], y2=y+[-9,6,-9,2][i];
  const x=narrow?[115,132,107,120][i]:[182,236,159,208][i];
  const end=narrow?[310,321,304,314][i]:[548,620,520,585][i];
  const start=x-(narrow?75:104);
  const mid=(x+end)/2, bend=[-16,12,-15,12][i];
  const a=`M${start} ${y1+4} Q${x-46} ${y1-12} ${x} ${y1}`;
  const b=`M${x} ${y1} C${x+56} ${y1+24} ${mid-48} ${y+bend} ${mid} ${y+bend} S${end-52} ${y2+12} ${end} ${y2}`;
  const label=`${driver.name} · ${donor.name} → ${receiver.name} · ${meals(r.meals)}`;
  const pin=(px,py,title,symbol) => `<g transform="translate(${px} ${py})">
      <circle r="17" stroke="white" stroke-width="3" fill="currentColor"/>
      <g transform="translate(-9 -9) scale(.75)" color="white">${icon(symbol).replace('<svg ', '<g ').replace('</svg>', '</g>')}</g>
      <rect y="19" x="-${title.length*3.75+10}" height="23" width="${title.length*7.5+20}" rx="7" fill="#fffdf9" stroke="#ebdbcb"/>
      <text y="35">${title}</text></g>`;
  return `<g class="map-route" style="color:${colors[i]}" role="button" aria-label="${label}" tabindex="0" data-map="${driver.id}">
    <title>${label}</title><g fill="none" stroke-linecap="round">
    <path stroke="white" stroke-width="9" d="${a} ${b}"/>
    <path stroke="currentColor" stroke-width="4" d="${a}" stroke-dasharray="4 7"/>
    <path stroke="currentColor" stroke-width="5" class="draw" d="${b}" pathLength="1"/>
    <path stroke="transparent" stroke-width="24" d="${a} ${b}"/></g>
    <g transform="translate(${mid} ${y+bend})"><rect width="54" height="25" x="-27" y="-12.5" rx="12.5" fill="currentColor" stroke="white" stroke-width="2"/>
      <text y="5" x="-6" style="fill:white">${r.meals}</text><path d="M7 0h10m-5-4 5 4-5 4" stroke="white" stroke-width="2" fill="none" stroke-linecap="round"/></g>
    <g transform="translate(${start} ${y1+4})">
      <circle r="21" fill="white" stroke="currentColor" stroke-width="2"/>
      <svg x="-18" y="-18" width="36" height="36" viewBox="0 0 36 36"><g clip-path="circle(18px at 18px 18px)">${avatar(driver.id)}</g></svg>
      <text y="-27" class="map-name">${driver.name}</text>
    </g>
    ${pin(x,y1,donor.name,'building')}${pin(end,y2,receiver.name,'house')}
  </g>`;
}

export function routeMap(s,p) {
  const narrow=globalThis.matchMedia?.('(max-width: 590px)').matches;
  const width=narrow?390:740, height=p.routes.length===4?400:324;
  return `<div class="map-viewport" style="--ratio:${width}/${height}" tabindex="0" aria-label="${t('Illustrative route map','Skema rute ilustratif')}">
    <svg class="diagram" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" role="group">
      <g transform="scale(${width/740} ${height/324})">${streets()}</g>${p.routes.map((r,i)=>mapRoute(s,r,i,p.routes.length,narrow)).join('')}
    </svg></div>
    <div class="map-controls">${['plus','minus','expand'].map((ic,i)=>btn('zoom','',ic,'plain',`data-step="${[1,-1,0][i]}" aria-label="${[t('Zoom in','Perbesar'),t('Zoom out','Perkecil'),t('Reset zoom','Atur ulang zoom')][i]}"`)).join('')}</div>
    <div class="legend"><span>${icon('building')}${t('Pickup','Jemput')}</span><span>${icon('house')}${t('Drop-off','Tujuan')}</span>
    <small>${t('Illustrative map','Skema ilustratif')}</small></div>`;
}

export function timeline(s,p) {
  const max=Math.max(...p.routes.flatMap(r=>{
    const {donor,receiver}=names(s,r);
    return [donor.deadline,receiver.deadline];
  }),s.start+30);
  const range=Math.ceil((max-s.start)/10)*10;
  const pos=m=>100*(m-s.start)/range;
  return `<div class="timeline">
    <div class="axis">${Array.from({length:6},(_,i)=>time(s.start+range*i/5)).map(v=>`<small>${v}</small>`).join('')}</div>
    ${p.routes.map(r=>{
      const {driver,donor,receiver}=names(s,r);
      const depart=driver.readyAt??s.start;
      const stages=[depart,r.pickup,r.pickup+s.loading,r.delivery];
      const parts=[t('To pickup','Menuju lokasi'),t('Loading','Memuat'),t('To receiver','Menuju penerima')];
      return `<button class="lane" data-driver="${driver.id}"><span class="space"><b>${driver.name} · ${time(depart)} → ${time(r.delivery)}</b>
        <small>${minutes(margin(s,r))} ${t('buffer','cadangan')}</small></span>
        <span class="rail">${parts.map((part,i)=>`<span class="step s${i}" title="${part} · ${minutes(stages[i+1]-stages[i])}" style="left:${pos(stages[i])}%;width:${pos(stages[i+1])-pos(stages[i])}%"></span>`).join('')}
        ${[donor,receiver].map((site,i)=>`<i class="deadline d${i}" title="${site.name} · ${time(site.deadline)}" style="left:${pos(site.deadline)}%"></i>`).join('')}</span>
        <small>${donor.name} ${time(r.pickup)} / ${time(donor.deadline)} · ${receiver.name} ${time(r.delivery)} / ${time(receiver.deadline)}</small></button>`;
    }).join('')}
    <div class="legend">${[t('Pickup','Jemput'),t('Loading','Memuat'),t('Delivery','Antar'),t('Deadlines','Batas')].map((l,i)=>`<span><i class="key s${i}"></i>${l}</span>`).join('')}</div>
  </div>`;
}

export function visualization(run, mode='map', previous=null, before=false) {
  const shown=before&&previous ? previous : run;
  return `<section class="card viz"><div class="space inner"><h2>${t('Route overview','Ringkasan rute')}</h2>
    <div class="switch">${['map','timeline'].map((item,i)=>btn(item,i?t('Timeline','Jadwal'):t('Map','Peta'),item,'',`aria-pressed="${mode===item}"`)).join('')}</div></div>
    ${previous ? `<div class="switch previous">${btn('before',t('Before','Sebelum'),'','',`aria-pressed="${before}"`)}${btn('after',t('Current','Sekarang'),'','',`aria-pressed="${!before}"`)}</div>`:''}
    <div class="scene" data-before="${before}">${!shown.plan.routes.length?`<div class="empty">${t('No feasible assignments for this shift.','Tidak ada rute yang memenuhi batasan.')}</div>`:
      mode==='map'?routeMap(shown.shift,shown.plan):timeline(shown.shift,shown.plan)}</div></section>`;
}
