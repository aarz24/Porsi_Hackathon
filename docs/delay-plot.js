import { t, minutes, meals } from './ui.js';

// Each horizontal step lasts until the first minute with a different result.
const left=56, step=15, last=30;
const plotX=delay=>left+delay*step;
const plotY=(rows,value)=>122-value*104/Math.max(1,rows[0].matched);

export function chart(rows) {
  const line=key=>rows.map((row,i)=>`${i?'H':'M'}${plotX(row.delay)}${i?'V':' '}${plotY(rows,row[key])}`).join('');
  const stops=rows.filter((row,i)=>i&&row.matched!==rows[i-1].matched);
  const peak=rows[0].matched;
  const levels=peak>2?[peak,Math.round(peak/2),0]:peak?[peak,0]:[0];
  return `<div class="lab-key">
    <b>${t('Replanned','Hitung ulang')} <strong class="plot-matched">${peak}</strong></b>
    <span>${t('Fixed routes','Rute tetap')} <strong class="plot-fixed">${rows[0].frozen}</strong></span>
    <small>${t('Choose a delay (min) on the chart','Pilih keterlambatan (mnt) di grafik')}</small>
   </div>
   <svg class="curve" viewBox="0 0 526 164" role="img" aria-label="${t('Meals on time at each extra minute of delay','Porsi tepat waktu untuk setiap menit keterlambatan')}">
   ${levels.map(n=>`<g transform="translate(0 ${plotY(rows,n)})"><path d="M56 0H506" stroke="var(--line)"/><text x="44" y="6" text-anchor="end">${n}</text></g>`).join('')}
   <path d="${line('matched')}V122H56Z" fill="var(--gold)" fill-opacity=".25"/>
   <path d="${line('matched')}" stroke="var(--brand)" fill="none" stroke-width="4"/>
   <path d="${line('frozen')}" stroke="var(--ink)" fill="none" stroke-width="2.5" stroke-dasharray="6 5"/>
   ${[0,5,10,15,20,25,30].map(m=>`<text class="plot-tick" x="${plotX(m)}" text-anchor="middle" y="152">${m}</text>`).join('')}
   <g id="cursor" transform="translate(${plotX(0)} 0)">
     <path d="M0 6V136" stroke="var(--brand)" stroke-width="1.5"/>
     <rect class="plot-square" x="-8" y="${plotY(rows,rows[0].frozen)-8}" width="16" height="16" fill="var(--ink)" stroke="var(--stock)" stroke-width="2"/>
     <circle r="6" cy="${plotY(rows,peak)}" fill="var(--brand)" stroke="var(--stock)" stroke-width="2"/>
     <rect x="-20" y="132" width="40" height="30" fill="var(--gold)"/>
     <text y="152" text-anchor="middle" fill="var(--ink)" font-weight="700">+0</text>
   </g></svg>
   ${stops.length?`<div class="lab-stops"><span class="kicker">${t('Coverage changes','Perubahan cakupan')}</span>
     ${stops.map(r=>`<button type="button" data-delay="${r.delay}">+${minutes(r.delay)} → ${meals(r.matched)}</button>`).join('')}</div>`:''}`;
}

export function markDelay(root,rows,delay) {
  const {matched,frozen}=rows[delay];
  const cursor=root.querySelector('#cursor');
  cursor.setAttribute('transform',`translate(${plotX(delay)} 0)`);
  cursor.querySelector('circle').setAttribute('cy',plotY(rows,matched));
  cursor.querySelector('.plot-square').setAttribute('y',plotY(rows,frozen)-8);
  cursor.querySelector('text').textContent='+'+delay;
  root.querySelector('.plot-matched').textContent=matched;
  root.querySelector('.plot-fixed').textContent=frozen;
  for(const tick of root.querySelectorAll('.plot-tick')){
    tick.setAttribute('visibility',Math.abs(Number(tick.textContent)-delay)<=2?'hidden':'visible');
  }
  for(const button of root.querySelectorAll('[data-delay]')){
    button.setAttribute('aria-pressed',Number(button.dataset.delay)===delay);
  }
}

// The native range remains the keyboard control. Convert taps to the SVG's
// own coordinates so zoom, scrolling and responsive widths share one scale.
export function bindPlot(root,onDelay) {
  const svg=root.querySelector('#sweep .curve');
  const slider=root.querySelector('#delay');
  if(slider.disabled){
    root.querySelector('.lab-key small').hidden=true;
    return;
  }
  svg.classList.add('plot-enabled');
  svg.addEventListener('click',event=>{
    const matrix=svg.getScreenCTM();
    if(slider.disabled||!matrix)return;
    const {x}=new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
    const minute=Math.max(0,Math.min(last,Math.round((x-left)/step)));
    if(minute!==Number(slider.value))onDelay(minute);
  });
}
