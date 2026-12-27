// Authored evaluation data. Only dev may be used for tuning.
function examples(label, id, en) {
  return [
    ...id.map(text => ({ lang: 'id', label, text })),
    ...en.map(text => ({ lang: 'en', label, text })),
  ];
}

export const dev = [
  ...examples('offer', [
    'Senen Market ada sisa 18 bungkus, ambil paling lambat 16.22 ya.',
    'Dari Menteng Hall, kami mau donasi 45 porsi. Tolong jemput sebelum 16:15.',
  ], [
    'Cikini Café has 27 spare lunches for pickup by 16:28.',
    'We have 12 portions left at Aula TIM. Collect by 16:40 please.',
  ]),
  ...examples('request', [
    'Rumah Melati bisa menampung 19 porsi sampai 16.39.',
    'Untuk Pos Pelita kami butuh 35 nasi kotak, antar sebelum 16:48.',
  ], [
    'Bale Harapan has room for 21 meals until 16:54.',
    'We need 15 packed lunches at Dapur Kita by 16:42.',
  ]),
  ...examples('cancel', [
    'Dewi izin batal antar, lagi demam.',
    'Ini Bimo, aku ga bisa nyetir sore ini.',
  ], [
    'Sari here, sorry I have to cancel my run.',
    'Raka cannot drive today, his bike is in the shop.',
  ]),
  ...examples('available', [
    'Bimo siap jemput.',
    'Aku Sari, sekarang udah bisa ikut antar lagi.',
  ], [
    'Dewi is available for pickups.',
    'Raka checking in. I can take a route now.',
  ]),
  ...examples('other', [
    'Kunci gudangnya dititip ke siapa ya?',
    'Ada rapat di Aula TIM jam 16.20.',
  ], [
    'Thanks for sending the photos!',
    'Is the side gate at Dapur Kita open?',
  ]),
  ...examples('offer', [
    'Ada 19 porsi surplus di Kafe Cikini. Ambil sampai 16.45.',
    'Aula Menteng siapkan 45 kotak buat didonasikan, mohon angkut sblm 16.55.',
    'Kami masih punya 24 bungkus di Aula TIM untuk dijemput, batasnya 16:49.',
  ], [
    'Donating 36 spare lunch packs at Cikini Café until 17:14.',
    'Food left over at Aula TIM for collection before 16:23, 32 boxes.',
    'Senen Market can give 10 lunch boxes to the group. Please collect by 17:09.',
  ]),
  ...examples('request', [
    'Boleh kirim 30 nasi kotak ke Bale Harapan? Batas antar 16.40 ya.',
    'Dapur Kita bs menerima 24 nasi bungkus sampai pukul 17.18.',
    'Pos Pelita menampung maksimal 38 paket sebelum 16.58.',
  ], [
    'We can take 53 meals for Dapur Kita today, please drop off by 17:04.',
    'Bring 16 lunches to Rumah Melati by 16:25.',
    'Is delivery of 37 portions to Pos Pelita before 16.51 possible?',
  ]),
  ...examples('cancel', [
    'Ini Dewi, gak bisa bantu karena harus lembur.',
    'Bimo izin absen antar makan, bannya bocor.',
    'Tolong lepas Sari dari tugas, ada urusan mendadak.',
  ], [
    'Raka cannot take his route today, really sorry.',
    'Sari is off the roster for today.',
    'Bimo needs to cancel because of a puncture.',
  ]),
  ...examples('available', [
    'Raka, kembali bertugas setelah servis motor.',
    'Sari bisa bantu jemput lagi kalau perlu.',
    'Aku Dewi, siap jadi relawan pengantar.',
  ], [
    'Put Bimo back on the roster for this run.',
    'I have a working scooter. Can drive again, Dewi speaking.',
    'My name is Sari, available to pick up.',
  ]),
  ...examples('other', [
    'Ada acara apa sore ini di Senen Market?',
    'Foto bersama jadi jam 16:34 di Aula TIM.',
    'Permisi, ini grup siapa?',
  ], [
    'Is anyone going to the meeting tomorrow?',
    'The team chat is quiet this morning.',
    'Please remember to bring your badge today.',
  ]),
  ...examples('delay', [
    'Raka agak macet, berangkat pukul 16:26.',
    'Maaf Bimo telat 12 menit dari waktu awal ya.',
    'Dewi baru bisa jalan jam 16.33, antri isi bensin.',
    'Ini Sari, saya terlambat 5 mnt.',
    'Tolong catat jam keberangkatan Bimo mundur ke 16.24.',
  ], [
    'Dewi speaking, delayed departure at 16:21.',
    'Bimo will be 7 minutes late for his run.',
    'Sari is stuck at home, can leave at 16:13.',
    'Start time for Raka moved to 16.02.',
    'Schedule a 14 minute delay for Dewi.',
  ]),
];

export const regression = [
  ...examples('offer', [
    'Ada 24 nasi kotak lebih di Cikini Cafe, bisa dijemput sebelum 16.25?',
    'Panitia Aula TIM nyumbang 32 porsi. Batas ambil 16:31.',
    'Senen Market masih punya 16 bungkus buat dibagikan, jemput maks 16.17.',
    'Menteng Hall ada sisa 38 porsi, tlg ambil sblm 16:19.',
  ], [
    'We can donate 22 boxes from Senen Market. Pick up by 16:20.',
    'Cikini Café has 41 portions left over, ready for collection until 16:35.',
    'Aula TIM, 17 extra meals. Pickup by 16:29.',
    'Please collect our 36 spare lunch boxes at Menteng Hall before 16:18.',
  ]),
  ...examples('request', [
    'Bale Harapan siap terima 26 porsi sampai jam 16.52.',
    'Di Rumah Melati kami perlu 33 bungkus, mohon dikirim sebelum 16:38.',
    'Dapur Kita muat 52 kotak aja ya, paling lambat 16.46.',
    'Pos Pelita bs nampung 29 porsi sampai 16:41.',
  ], [
    'Please bring 25 meals to Pos Pelita by 16:36.',
    'Our limit at Dapur Kita is 42 portions. Deliver by 16:49.',
    'We can take in 31 lunch boxes at Rumah Melati until 16:44.',
    'Bale Harapan can recieve 28 meals before 16:53.',
  ]),
  ...examples('cancel', [
    'Sari batal ya.',
    'Ban bocor nih, Bimo nggak bisa jemput pesanan.',
    'Raka izin mundur dari jadwal antar sore ini.',
    'Dewi di sini, aku gk bs nganter hari ini.',
  ], [
    'Count me out today, this is Bimo.',
    'Raka has to drop out of the delivery shift.',
    "Dewi here. Can't make the pickup.",
    "Sorry, Sari won't be able to drive this afternoon.",
  ]),
  ...examples('available', [
    'Raka siap jalan!',
    'Aku Dewi, motornya beres. Bisa antar lagi kok.',
    'Bimo udh bisa ambil tugas jemput sekarang.',
    'Sari bersedia jadi pengemudi sore ini.',
  ], [
    'Bimo back on duty.',
    'My car is fixed. I can deliver again, Sari here.',
    'Dewi can cover a pickup after all.',
    'Raka is free to drive this shift.',
  ]),
  ...examples('other', [
    'Sip makasih.',
    'Bimo, foto acaranya udah diunggah belum?',
    'Rapat panitia pindah ke Menteng Hall jam 16.10 ya.',
    'Ada 14 kursi rusak di Aula TIM, tolong dicatat sebelum 16:30.',
  ], [
    'Which gate should I use at Senen Market?',
    'Sari left a blue helmet here.',
    'Team photo at 16:15 outside Rumah Melati.',
    'Please print 20 name badges for Pos Pelita by 16:45.',
  ]),
];

// V2 evaluation fixture. Each expected action is independently annotated.
// Offers and requests use absolute meal totals and whole minutes from midnight.
function annotated(label, lang, rows) {
  return rows.map(([text, target, count, deadline]) => {
    let expected = null;
    if (label === 'offer') expected = { type: 'donor', target, fields: { meals: count, deadline, active: true } };
    if (label === 'request') expected = { type: 'receiver', target, fields: { capacity: count, deadline, active: true } };
    if (label === 'delay') expected = { type: 'driver', target, fields: { readyAt: count } };
    if (label === 'available' || label === 'cancel') {
      expected = { type: 'driver', target, fields: { available: label === 'available' } };
    }
    return { label, lang, text, expected };
  });
}

// Frozen separately from feature selection. Keep this fixture out of the browser bundle.
export const heldOut = [
  ...annotated('offer', 'id', [
    ['Sisa lokakarya di Aula TIM masih 29 kotak makan. Bisa dijemput sampai 16:47.', 'tim', 29, 1007],
    ['Kafe Cikini menyisihkan 38 bungkus, tolong ambil maksimal 16.26.', 'cikini', 38, 986],
    ['Ada donasi 46 porsi di Pasar Senen, batas jemput pukul 16:32.', 'senen', 46, 992],
    ['Menteng Hall punya stok berlebih 21 nasi boks utk diambil sebelum 17.04.', 'menteng', 21, 1024],
    ['Tersedia 17 kotak makan di Aula TIM buat dibagikan, jemput sblm 16.34 ya.', 'tim', 17, 994],
    ['Senen Market mau kasih 43 nasi kotak, terakhir ambil 16:21.', 'senen', 43, 981],
    ['Tolong pickup 11 paket makanan dari Cikini Cafe sebelum 16.57.', 'cikini', 11, 1017],
    ['Surplus di Aula Menteng, 32 porsi siap jemput hingga 16.41.', 'menteng', 32, 1001],
    ['Kami sisakan 54 boks buat relawan di Cikini, ambil paling lambat 17:01 WIB.', 'cikini', 54, 1021],
    ['Aula TIM ada donsi 27 bungkus nasi, siap diangkut sampai 16.59.', 'tim', 27, 1019],
  ]),
  ...annotated('offer', 'en', [
    ['Our seminar left 39 meals at Menteng Hall. Collect them by 16:31.', 'menteng', 39, 991],
    ['Here at Senen Market we can donate 56 portions, pickup ends 16.53.', 'senen', 56, 1013],
    ['Ready for pickup at Aula TIM until 16:32, 26 spare boxed lunches.', 'tim', 26, 992],
    ['We set aside 12 rice boxes at Cikini Café. Please collect by 16:38.', 'cikini', 12, 998],
    ['Could spare 28 portions at Aula Menteng for pickup by 16:27.', 'menteng', 28, 987],
    ['Leftovers from Senen Market, 62 lunch packs. Pick them up by 16:18.', 'senen', 62, 978],
    ['Aula TIM has 15 spare meals for the team, collection until 17:12.', 'tim', 15, 1032],
    ['Have a donation of 44 nasi kotak at Menteng Hall, please collect by 16.18.', 'menteng', 44, 978],
    ['Cikini Cafe has 31 extra boxes for pickp until 16:55.', 'cikini', 31, 1015],
    ['Food to give away at Senen Market. Pickup by 17:08, 36 meals total.', 'senen', 36, 1028],
  ]),
  ...annotated('request', 'id', [
    ['Teman di Bale Harapan perlu 28 bungkus, bisa dikirim sebelum 16.52.', 'bale', 28, 1012],
    ['Rumah Melati bisa nerima 12 boks. Tolong tiba sblm 16:44.', 'melati', 12, 1004],
    ['Batas penerimaan di Pos Pelita 41 porsi paling lambat 16.39.', 'pelita', 41, 999],
    ['Titip antar 19 nasi kotak ke Dapur Kita sebelum 17.19.', 'dapur', 19, 1039],
    ['Kapasitas penerima Bale Harapan jadi 37 porsi sampai 16:58.', 'bale', 37, 1018],
    ['Pos Pelita membutuhkan 22 paket makan sebelum 16:33 ya.', 'pelita', 22, 993],
    ['Dapur Kita muat sampai 47 kotak nasi, batas antar 17.02 WIB.', 'dapur', 47, 1022],
    ['Tolong delivery 29 bungkus ke Rumah Melati sebelum 17:09.', 'melati', 29, 1029],
    ['Kami perlu kiriman 55 porsi di Dapur Kita maksimal pukul 16:48.', 'dapur', 55, 1008],
    ['Kita siap trima 16 boks di Pos Pelita sampai 16.56.', 'pelita', 16, 1016],
  ]),
  ...annotated('request', 'en', [
    ['Pos Pelita still has space for 18 boxed meals until 17:13.', 'pelita', 18, 1033],
    ['We can accept a total of 23 lunch boxes at Rumah Melati by 16:47.', 'melati', 23, 1007],
    ['Deliver 57 rice boxes to Dapur Kita by 17.27 please.', 'dapur', 57, 1047],
    ['Please bring us 21 meal packs at Bale Harapan no later than 16:51.', 'bale', 21, 1011],
    ['Our kitchen at Dapur Kita needs 43 portions. Delivery by 16:57.', 'dapur', 43, 1017],
    ['Room for 35 meals at Pos Pelita, drop them off before 17:11.', 'pelita', 35, 1031],
    ['Rumah Melati can now receive 31 lunch packs before 16:38 WIB.', 'melati', 31, 998],
    ['Could use 49 porsi at Dapur Kita, deliver by 17:21.', 'dapur', 49, 1041],
    ['Requesting 19 dinners at Bale Harapan by 16:49.', 'bale', 19, 1009],
    ['Pos Pelita can acept 24 meals right up to 16.33.', 'pelita', 24, 993],
  ]),
  ...annotated('cancel', 'id', [
    ['Sari berhalangan antar, ada urusan rumah.', 'sari'],
    ['Motor Bimo habis bensin. Ga bisa bantu jemput sore ini.', 'bimo'],
    ['Dewi terpaksa batal karena sakit kepala.', 'dewi'],
    ['Raka izin absen dari shift sekarang.', 'raka'],
    ['Ban belakang pecah, ini Bimo. Gak bisa jalan.', 'bimo'],
    ['Sari nggak sanggup ikut ngantar kali ini.', 'sari'],
    ['Maaf ya, Dewi mundur dari tugas driver.', 'dewi'],
    ['Mas Raka gak bs nyetir, kunci hilang.', 'raka'],
    ['Bimo cancel dulu, motor masuk bengkel.', 'bimo'],
    ['Aku Dewi, hari ini tidak tersedia jadi pengemudi.', 'dewi'],
  ]),
  ...annotated('cancel', 'en', [
    ['Please cancel my run, this is Dewi. My car stalled.', 'dewi'],
    ["Sari can't cover her route this afternoon.", 'sari'],
    ['Raka here, I have to drop out at short notice.', 'raka'],
    ['Bimo here, unavailable due to a flat tyre.', 'bimo'],
    ["Bike won't start so Sari can't help with the route.", 'sari'],
    ['Count Dewi out for this pickup.', 'dewi'],
    ["Raka won't be able to join the team today.", 'raka'],
    ['Unfortunately Bimo cannot deliver the lunches.', 'bimo'],
    ['Raka cancelling, urgent call at home.', 'raka'],
    ["Sorry, Sari here, can't drive after all.", 'sari'],
  ]),
  ...annotated('available', 'id', [
    ['Motor sudah dibetulkan, Dewi siap ambil rute.', 'dewi'],
    ['Sekarang Raka bisa bantu mengantar kotak makan.', 'raka'],
    ['Aku Bimo, bisa jemput lagi seperti biasa.', 'bimo'],
    ['Sari siap bantu shift ini, aku bawa mobil.', 'sari'],
    ['Jadwal kosong lagi, Dewi bisa nyetir.', 'dewi'],
    ['Sari bersedia ambil giliran hari ini.', 'sari'],
    ['Mas Raka siap balik bertugas sekarang.', 'raka'],
    ['Saya Bimo, available buat jalan sore ini.', 'bimo'],
    ['Kabar baik, Dewi udah bisa ikut jemput.', 'dewi'],
    ['Sari bisa antar kok, ban udah diganti.', 'sari'],
  ]),
  ...annotated('available', 'en', [
    ['I can cover that delivery now. Dewi here.', 'dewi'],
    ['Bimo is ready to drive for the afternoon wave.', 'bimo'],
    ['Sari can take the run again, keys found.', 'sari'],
    ['Count Raka in for the pickups.', 'raka'],
    ['Dewi has the car now and is available for a route.', 'dewi'],
    ['Back on duty for deliveries, this is Sari.', 'sari'],
    ["Bimo's scooter works again. He can drive.", 'bimo'],
    ['I am free to drive the route now, Raka speaking.', 'raka'],
    ['Dewi can join in today, sorted out my ride.', 'dewi'],
    ['Raka available for delivery after all.', 'raka'],
  ]),
  ...annotated('delay', 'id', [
    ['Bimo terlambat 8 menit karena macet di simpang.', 'bimo', 968],
    ['Dewi baru dapat berangkat pukul 16.07 WIB.', 'dewi', 967],
    ['Aku Sari, telat 13 mnt dari jadwal awal.', 'sari', 973],
    ['Raka start jam 16:24, masih di bengkel.', 'raka', 984],
    ['Bimo agak telat, baru jalan jam 16.11.', 'bimo', 971],
    ['Sari berangkatnya mundur 6 menit.', 'sari', 966],
    ['Ada macet, Dewi delay 17 menit.', 'dewi', 977],
    ['Raka berangkat jam 16:05, ada antrean bensin.', 'raka', 965],
    ['Mas Bimo telat 4 menit ya.', 'bimo', 964],
    ['Aku Dewi, baru bisa berangkat 16.19.', 'dewi', 979],
  ]),
  ...annotated('delay', 'en', [
    ['Traffic is heavy. Sari will set off at 16:17.', 'sari', 977],
    ['Raka is delayed by 14 minutes on departure.', 'raka', 974],
    ['Earliest I can leave is 16:23. This is Bimo.', 'bimo', 983],
    ['A puncture repair means Dewi is 9 minutes late.', 'dewi', 969],
    ['Sari here. My departure time is now 16:04.', 'sari', 964],
    ['Raka is running 7 mins behind schedule.', 'raka', 967],
    ['Dewi leaving at 16.18 instead, bike needed fuel.', 'dewi', 978],
    ['Bimo here, departure delayed 11 min by rain.', 'bimo', 971],
    ['Sari can only depart at 16:13 today.', 'sari', 973],
    ['Sorry, Raka will start 3 minutes late.', 'raka', 963],
  ]),
  ...annotated('other', 'id', [
    ['Dewi, jaket relawan warna apa ya?'],
    ['Pintu samping Aula TIM masih dikunci.'],
    ['Jam 16.10 Bimo ada rapat kecil di lobi.'],
    ['Sari baru unggah foto di grup tadi.'],
    ['Boleh nitip helm di Menteng Hall?'],
    ['Tolong cek 23 gelas yang ketinggalan di Cikini.'],
    ['Hujannya sudah reda, terima kasih doanya.'],
    ['Raka, aku terlambat 10 menit ke rapat panitia.'],
    ['Jangan lupa bawa tanda pengenal ke Dapur Kita.'],
    ['Semangat semuanya, sampai jumpa di pos!'],
  ]),
  ...annotated('other', 'en', [
    ['Where can we park near Dapur Kita?'],
    ['Anyone picking up the name tags?'],
    ['Dewi lost a helmet near Menteng Hall.'],
    ['The picture with the volunteers looks great!'],
    ['Bimo, our staff meeting starts at 16:20.'],
    ['Please bring 20 chairs to Bale Harapan by 16:33.'],
    ['Sari, are the photos on the shared drive?'],
    ['The group chat has a new administrator.'],
    ['The bus is running 12 minutes late, Raka.'],
    ['Thanks for all your help with the handover!'],
  ]),
];
