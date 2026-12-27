const icons = {
  database:'M3 6a9 3.5 0 1 1 18 0 9 3.5 0 1 1-18 0M3 6v12a9 3.5 0 0 0 18 0V6M3 12a9 3.5 0 0 0 18 0',
  map:"M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2z M9 3v16 M15 5v16",
  inbox:"M3 14l3-10h12l3 10v6H3z M3 14h5l2 3h4l2-3h5",
  flask:"M9 3h6 M10 3v6L4 19q-1 2 2 2h12q3 0 2-2L14 9V3 M7 14h10",
  chart:"M4 20V10 M10 20V4 M16 20v-7 M22 20V8",
  menu:"M3 6h18 M3 12h18 M3 18h18",
  pin:"M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0 M14.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0",
  plus:"M4 12h16 M12 4v16", minus:"M4 12h16",
  expand:"M9 4H4v5 M15 4h5v5 M4 15v5h5 M15 20h5v-5",
  bolt:"M14 2 4 14h7l-1 8 10-12h-7z",
  spark:"M10 3q0 9 8 9-8 0-8 9 0-9-8-9 8 0 8-9 M19 2v6 M16 5h6",
  warn:"M10 4 2 19q0 2 2 2h16q2 0 2-2L14 4q-2-3-4 0 M12 9v5 M12 17v.2",
  timeline:"M4 4v16 M8 6h7v2H8z M13 12h7v2h-7z M8 18h8",
  building:"M4 20V9h16v11H4 M2 9l2-6h16l2 6 M9 20v-7h6v7",
  house:"M3 11 12 3l9 8 M5 10v11h14V10 M10 21v-8h4v8",
  shield:"M12 2 3 6v5q0 7 9 11 9-4 9-11V6z M8 12l3 3 5-6",
  target:"M21 12a9 9 0 1 1-9-9 M17 12a5 5 0 1 1-5-5 M12 12l9-9m-1 1v4m0-4h-4",
  settings:"M4 7h8 M16 7h4 M4 17h4 M12 17h8 M16 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M12 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  route:"M8 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M8 5h9a3.5 3.5 0 0 1 0 7H7a3.5 3.5 0 0 0 0 7h9 M22 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  print:"M6 8V3h12v5 M6 17H3V8h18v9h-3 M6 14h12v7H6z",
  grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  people:'M14 20v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2 M8 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 1 0 0 7 M16 4a3.3 3.3 0 0 1 0 6.5 M17 14q5 0 5 6',
  log:'M4 5h16v16H4z M8 3v4 M16 3v4 M8 11h8 M8 15h6',
  clock:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M12 6v6l4 2',
  reset:'M4 4v6h6 M4 10a8.5 8.5 0 1 1 1 8',
  undo:'M8 4 3 9l5 5 M4 9h10a6 6 0 0 1 6 6v4',
  cancel:'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2 M8 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 1 0 0 7 M16 6l6 6 M16 12l6-6',
  message:'M21 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v16l5-4h11a2 2 0 0 0 2-2z M9 10h6 M12 7v6',
  check:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M7.5 12l3 3 6-6',
  compare:'M3 7h17l-4-4 M21 17H4l4 4',
  arrow:'M3 12h18m-6-6 6 6-6 6',
  next:'m9 5 7 7-7 7',
  close:'M6 6l12 12M6 18 18 6',
  meal:'M2 12h20q-1 9-10 9T2 12 M7 9q-2-2 0-4 M12 8q-2-2 0-5 M17 9q-2-2 0-4',
  copy:'M9 8h12v13H9zM15 5V3H3v13h3',
  save:'M12 3v12l5-5 M12 15l-5-5 M4 15v5h16v-5',
  edit:'M4 16 16 4l4 4L8 20H4zM13 7l4 4',
};
export const icon = name => '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' + icons[name] + '"/></svg>';

const portraits = {
  sari:['#fde4c7','#edaa74','#ab5140','<path d="M7 46C10 36 5 8 23 7Q40 4 42 46" fill="#954337"/><path d="M11 23Q12 4 25 8L38 20Q29 21 21 13Q16 21 11 23" fill="#422d27"/>'],
  bimo:['#ffe7af','#c7875b','#905329','<path d="M13 22Q7 18 11 13Q8 9 15 8Q17 1 23 6Q29 2 33 8Q42 8 36 22L33 15Q28 19 18 15L14 22" fill="#372b2c"/>'],
  raka:['#eee3fb','#da9965','#6c5395','<path d="M12 24Q5 6 22 6Q37 6 36 23L32 15Q24 18 16 14L13 24" fill="#312c29"/><path d="M10 14Q14 2 25 5Q36 5 37 14H10" fill="#725698"/><path d="M15 15Q29 10 42 14L39 17H16" fill="#4a336b"/>'],
  dewi:['#ffdbc5','#dc9468','#c24325','<path d="M8 40Q9 3 23 5Q40 3 40 40L24 34" fill="#422c37"/><circle cx="32" cy="8" r="7" fill="#422c37"/><path d="M11 22Q10 4 25 7Q36 6 37 22Q25 17 22 13Q18 19 11 22" fill="#422c37"/>'],
};
export function avatar(id) {
  const [background, skin, shirt, hair] = portraits[id];
  const layers = hair.split('/>');
  const back = id === 'sari' || id === 'dewi' ? layers.shift() + '/>' : '';
  return '<svg class="avatar" viewBox="0 0 48 48" aria-hidden="true"><rect width="48" height="48" fill="' + background + '"/>' + back
    + '<path d="M4 50Q7 36 24 36T44 50" fill="' + shirt + '"/>'
    + '<g fill="' + skin + '"><rect width="9" height="13" x="19.5" y="28" rx="4"/><ellipse cx="24" cy="22" rx="12" ry="14"/><circle cx="13" cy="23" r="3"/><circle cx="35" cy="23" r="3"/></g>'
    + layers.join('/>') + '<g fill="#32261f"><circle cx="19.5" cy="22" r="1.2"/><circle cx="28.5" cy="22" r="1.2"/></g>'
    + '<path d="M20.5 28q3.5 3.5 7 0" fill="none" stroke="#7b3929" stroke-width="1.5" stroke-linecap="round"/></svg>';
}
