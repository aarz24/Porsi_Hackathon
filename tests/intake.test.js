import assert from 'node:assert/strict';
import test from 'node:test';
import { createShift } from '../docs/data/shift.js';
import { interpret, predict } from '../docs/core/intake.js';
import { training } from '../docs/data/utterances.js';
import { dev, heldOut, regression } from '../evaluation/messages.js';

const examplesFromPlan = [
  "Raka, maaf motor mogok. Aku nggak bisa ikut antar.",
  "Masih ada 30 nasi kotak di Aula TIM. Bisa diambil sebelum 16.30.",
  "Dapur Kita can accept 40 meal boxes until 16:50.",
  "Raka here. I can drive again.",
  "Ada 20 atau 30 kotak di aula, mungkin besok.",
  "Bimo baru bisa berangkat jam 16.10."
];

test('language and class balance, no evaluation duplicates or showcase leakage', () => {
  const all = [...training, ...dev, ...heldOut, ...regression, ...examplesFromPlan];
  const keys = all.map(row => (row.text ?? row).toLowerCase().replace(/[^a-z0-9]/g, ''));
  assert.equal(new Set(keys).size, keys.length);
  for (const [rows, count] of [[training, 30], [dev, 5], [heldOut, 10], [regression, 4]]) {
    const labels = ['offer', 'request', 'cancel', 'available', 'other'];
    if (rows !== regression) labels.push('delay');
    assert.equal(rows.length, count * labels.length * 2);
    for (const label of labels) {
      for (const lang of ['id', 'en']) {
        assert.equal(rows.filter(row => row.label === label && row.lang === lang).length, count);
      }
    }
  }
});

test('showcase messages are structured and preview the original values', () => {
  const shift = createShift();
  const [cancel, offer, request, available, ambiguous] = examplesFromPlan.map(msg => interpret(msg, shift));
  assert.deepEqual([cancel, offer, request, available, ambiguous].map(r => r.ready), [true, true, true, true, false]);
  assert.deepEqual(cancel.proposed, { type: 'driver', target: 'raka', fields: { available: false } });
  assert.deepEqual(offer.proposed, { type: 'donor', target: 'tim', fields: { meals: 30, deadline: 990, active: true } });
  assert.equal(offer.previous.active, false);
  assert.deepEqual(request.proposed, { type: 'receiver', target: 'dapur', fields: { capacity: 40, deadline: 1010, active: true } });
  assert.equal(request.previous.capacity, 60);
  assert.deepEqual(available.proposed.fields, { available: true });
  assert.ok(ambiguous.errors.quantity && ambiguous.errors.target && ambiguous.errors.date);
  assert.deepEqual(shift, createShift());
});

test('normalize accents and punctuation and mask names, quantities and times for classification', () => {
  const review = interpret('CIKINI CAFE has 25 meal boxes for pickup by 16.20.', createShift());
  assert.ok(review.ready);
  assert.equal(review.proposed.target, 'cikini');
  assert.equal(review.previous.meals, 60);
  assert.deepEqual(review.model, predict('Aula TIM has 120 meal boxes for pickup by 17:10!'));
  assert.deepEqual(predict('Raka xyzzy 42 16:20'), { label: null, margin: 0 });
});

test('uncertain identities, polarity, deadlines and quantities prevent confirmation', () => {
  for (const text of [
    'Raka nggak jadi batal, tapi belum tentu bisa antar.',
    'Raka is not unavailable.',
    'Raka can drive again, Bimo cannot.',
    'Raka here, can I drive again?',
    'Nina here. I can drive again.',
    'Raka, thanks for helping!',
    'Dapur Kita can donate 40 meals by 16:50.',
    'Dapur Kita can accept 40 meal boxes until 16:50 tomorrow.',
    'Dapur Kita can accept 40 meal boxes until 16:50 or 17:00.',
    'Dapur Kita can accept 0 meal boxes until 16:50.',
    'Dapur Kita can accept 501 meal boxes until 16:50.',
    'Dapur Kita can accept 25 meal boxes until 24:05.',
    'Dapur Kita can accept 25 meal boxes until 16:60.',
    'Dapur Kita can accept 25 meal boxes until 15:59.',
    'Ada 20 atau 30 nasi kotak di Aula TIM sebelum 16.30.',
    'Menteng Hall has 25 meals.',
    '<img src=x onerror=alert(1)>',
  ]) assert.equal(interpret(text, createShift()).ready, false, text);
});

test('negated cancellations, conflicting status and other commitments need manual review', () => {
  for (const text of [
    "Raka can't cancel his pickup.",
    "Raka didn't cancel his run.",
    'Raka nggak bisa batal ikut antar.',
    'Raka cannot drive but I am available.',
    'Raka can drive again unless it rains.',
    "Raka can't make the meeting.",
    'Raka siap rapat hari ini.',
    'Raka bisa bantu ambil foto acara.',
  ]) {
    const result = interpret(text, createShift());
    assert.equal(result.ready, false, text);
    assert.ok(result.errors.status, text);
  }
});

test('a negative driver statement can still give an unambiguous cancellation', () => {
  for (const text of ['Raka cannot drive.', 'Raka tidak bisa ikut antar.']) {
    const result = interpret(text, createShift());
    assert.equal(result.ready, true, text);
    assert.equal(result.proposed.fields.available, false);
  }
});

test('a quantity must be an absolute meal count and the time a deadline for this shift', () => {
  for (const [text, field] of [
    ['Dapur Kita can accept 40 more meals until 16:50.', 'quantity'],
    ['Dapur Kita can accept +40 meal boxes until 16:50.', 'quantity'],
    ['Dapur Kita can accept - 40 meal boxes until 16:50.', 'quantity'],
    ['Dapur Kita bisa terima tambahan 40 porsi sampai 16:50.', 'quantity'],
    ['Dapur Kita can take 40 kg of food until 16:50.', 'quantity'],
    ['Dapur Kita can accept 50% of our meals until 16:50.', 'quantity'],
    ['Dapur Kita can accept 40 meal boxes after 16:50.', 'deadline'],
    ['Dapur Kita can accept 40 meal boxes from 16:50.', 'deadline'],
    ['Dapur Kita bisa menerima 40 porsi mulai 16.50.', 'deadline'],
    ['Dapur Kita can accept 40 meal boxes until 16:50 WITA.', 'deadline'],
    ['Dapur Kita can accept 40 meals until 16:50 this weekend.', 'date'],
    ['Dapur Kita can accept 40 meals until 16:50 in January.', 'date'],
    ['Dapur Kita can accept 40 boxes of books by 16:50.', 'status'],
    ["Dapur Kita couldn't accept 40 meals until 16:50.", 'status'],
    ['Dapur Kita can accept 40 meals until 16:50 but delivery is canceled.', 'status'],
  ]) {
    const result = interpret(text, createShift());
    assert.equal(result.ready, false, text);
    assert.ok(result.errors[field], text);
    if (field === 'quantity') assert.equal(result.proposed.fields.capacity, undefined);
    if (field === 'deadline') assert.equal(result.proposed.fields.deadline, undefined);
  }
});

test('ordinary meal updates can mention a pickup origin, WIB and the sender', () => {
  for (const text of [
    'I am donating 25 meals at Cikini Cafe for pickup by 16:40.',
    'Please collect 25 meals from Cikini Cafe by 16:40 WIB.',
    'Dapur Kita can accept 40 boxes of meals by 16:50.',
  ]) assert.equal(interpret(text, createShift()).ready, true, text);
});

test('a close prediction still needs review even when the fields are complete', () => {
  const text = 'I am donating 25 meals at Cikini Cafe by 16:40.';
  const gap = predict(text).margin;
  const result = interpret(text, createShift(), gap + 0.01);
  assert.equal(result.ready, false);
  assert.deepEqual(Object.keys(result.errors), ['intent']);
  assert.deepEqual(result.proposed.fields, { meals: 25, deadline: 1000, active: true });
  assert.equal(interpret(text, createShift(), gap).ready, true);
});

test('relative delays use the shift start, preserve availability and never compound', () => {
  const shift = createShift();
  const bimo = shift.drivers.find(driver => driver.id === 'bimo');
  bimo.available = false;
  bimo.readyAt = 975;
  const initial = structuredClone(shift);
  for (const text of ['Bimo delayed by 10 minutes.', 'Bimo telat 10 mnt.', examplesFromPlan[5]]) {
    const result = interpret(text, shift);
    assert.ok(result.ready, text);
    assert.deepEqual(result.proposed, { type: 'driver', target: 'bimo', fields: { readyAt: 970 } });
    assert.deepEqual(result.previous, bimo);
  }
  assert.deepEqual(shift, initial);
});

test('departure times include both boundaries and support minute-precise changes', () => {
  for (const [text, expected] of [
    ['Bimo will depart at 16:00.', 960],
    ['Bimo delayed by 1 minute.', 961],
    ['Bimo will depart at 16:09.', 969],
    ['Bimo will depart at 16:10.', 970],
    ['Bimo will depart at 16:13.', 973],
    ['Bimo delayed by 479 minutes.', 1439],
    ['Bimo will depart at 23:59.', 1439],
  ]) {
    const result = interpret(text, createShift());
    assert.ok(result.ready, text);
    assert.deepEqual(result.proposed.fields, { readyAt: expected });
  }
});

test('refuse ambiguous, disallowed and unrelated departure updates', () => {
  for (const text of [
    'Bimo delayed by 480 minutes.',
    'Bimo delayed 00 minutes.',
    'Bimo will depart at 24:00.',
    'Bimo will depart at 15:59.',
    'Bimo cannot depart at 16:14.',
    'Bimo will arrive at 16:14.',
    'Bimo akan sampai jam 16:14.',
    'Bimo will depart at 16:14 or 16:25.',
    'Bimo and Dewi will depart at 16:14.',
    'Bimo is leaving 16:14 UTC.',
    'Bimo is delayed by 10 minutes until 16:14.',
    'Raka can arrive at 16:14.',
    'Bimo baru bisa berangkat jam 16.10 besok.',
    'Dewi naik bus pukul 16:14.',
    'Bimo is leaving at 16:14, but not driving today.',
  ]) assert.equal(interpret(text, createShift()).ready, false, text);
});

test('a possibility or latest departure requires manual review', () => {
  for (const text of [
    'Raka may cancel.',
    'Raka could cancel his shift.',
    'Bimo may depart at 16:14.',
    'Bimo probably delayed 10 minutes.',
    'Bimo delayed 11 min, can leave now.',
    'Bimo delayed by 10 minutes from now.',
    'Bimo departing by 16:14.',
    'Bimo berangkat paling lambat jam 16:14.',
    'Bimo baru bisa berangkat jam 16.10 pagi.',
    'Bimo telat 10 menit setiap hari.',
    'Bimo delayed 8 minutes for lunch break.',
  ]) assert.equal(interpret(text, createShift()).ready, false, text);
});

test('highlights point into the original UTF-16 string and do not overlap', () => {
  const raw = '  🍱  Cikini   Cafe\u0301 has 30 meal boxes for pickup by 16.30. ';
  const result = interpret(raw, createShift());
  assert.equal(result.proposed.target, 'cikini');
  assert.deepEqual(result.spans.map(({ start, end, kind }) => [kind, raw.slice(start, end)]), [
    ['name', 'Cikini   Cafe\u0301'], ['quantity', '30'], ['status', 'pickup'], ['time', '16.30'],
  ]);
  const delay = '🛵 Mas Bimo telat 12 menit.';
  const { spans } = interpret(delay, createShift());
  assert.deepEqual(spans.map(({ start, end, kind }) => [kind, delay.slice(start, end)]), [
    ['name', 'Mas Bimo'], ['status', 'telat'], ['time', '12 menit'],
  ]);
});

test('every actionable held-out message has an independent expected proposal', () => {
  const shift = createShift();
  const byIntent = { offer: 'donor', request: 'receiver', delay: 'driver', available: 'driver', cancel: 'driver' };
  for (const { label, expected } of heldOut) {
    if (label === 'other') {
      assert.ok(!expected);
      continue;
    }
    assert.equal(expected.type, byIntent[label]);
    assert.ok(shift[expected.type + 's'].some(item => item.id === expected.target));
    if (label === 'delay') assert.ok(Number.isInteger(expected.fields.readyAt));
    if (label === 'cancel' || label === 'available') assert.equal(expected.fields.available, label === 'available');
    if (label === 'offer' || label === 'request') {
      assert.ok(Number.isInteger(expected.fields.deadline));
      assert.ok(Number.isInteger(expected.fields[label === 'offer' ? 'meals' : 'capacity']));
    }
  }
});
