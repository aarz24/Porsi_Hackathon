// Fictional Jakarta shift. All times are whole minutes, with clocks in WIB.
// Each call creates independent records for one simulation.
export function createShift() {
  return {
    start: 16 * 60,
    loading: 3,
    drivers: [
      { id: 'sari', name: 'Sari', aliases: ['Mbak Sari'], capacity: 40, available: true, readyAt: 960 },
      { id: 'raka', name: 'Raka', aliases: ['Mas Raka'], capacity: 60, available: true, readyAt: 960 },
      { id: 'bimo', name: 'Bimo', aliases: ['Mas Bimo'], capacity: 60, available: true, readyAt: 960 },
      { id: 'dewi', name: 'Dewi', aliases: ['Mbak Dewi'], capacity: 48, available: true, readyAt: 960 },
    ],
    donors: [
      { id: 'menteng', name: 'Menteng Hall', aliases: ['Menteng', 'Aula Menteng'], meals: 40, deadline: 971, active: true },
      { id: 'cikini', name: 'Cikini Café', aliases: ['Cikini', 'Kafe Cikini'], meals: 60, deadline: 980, active: true },
      { id: 'senen', name: 'Senen Market', aliases: ['Senen', 'Pasar Senen'], meals: 48, deadline: 975, active: true },
      { id: 'tim', name: 'Aula TIM', aliases: ['TIM Hall', 'Aula Taman Ismail Marzuki'], meals: 30, deadline: 990, active: false },
    ],
    receivers: [
      { id: 'melati', name: 'Rumah Melati', aliases: ['Melati', 'Melati House'], capacity: 40, deadline: 994, active: true },
      { id: 'dapur', name: 'Dapur Kita', aliases: ['Dapur Kita Kitchen'], capacity: 60, deadline: 1005, active: true },
      { id: 'pelita', name: 'Pos Pelita', aliases: ['Pelita', 'Pelita Post'], capacity: 48, deadline: 995, active: true },
      { id: 'bale', name: 'Bale Harapan', aliases: ['Balai Harapan', 'Harapan'], capacity: 32, deadline: 999, active: true },
    ],
    toDonor: {
      sari: { menteng: 6, cikini: 22, senen: 27, tim: 22 },
      raka: { menteng: 4, cikini: 9, senen: 18, tim: 17 },
      bimo: { menteng: 24, cikini: 11, senen: 3, tim: 19 },
      dewi: { menteng: 26, cikini: 14, senen: 10, tim: 17 },
    },
    toReceiver: {
      menteng: { melati: 9, dapur: 23, pelita: 27, bale: 20 },
      cikini: { melati: 18, dapur: 11, pelita: 19, bale: 7 },
      senen: { melati: 31, dapur: 22, pelita: 9, bale: 13 },
      tim: { melati: 15, dapur: 2, pelita: 22, bale: 10 },
    },
  };
}
