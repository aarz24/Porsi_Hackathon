import { createShift } from '../data/shift.js';
import { training } from '../data/utterances.js';

const clean = text => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/['’]s\b/g, '').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const timePattern = /\b(\d{1,2})[.:](\d{2})\b/g;
const registry = createShift();
const aliases = new Map();
for (const kind of ['driver', 'donor', 'receiver']) {
  for (const item of registry[kind + 's']) {
    for (const name of [item.name, ...item.aliases]) {
      aliases.set(clean(name), { id: item.id, kind });
    }
  }
}
const names = new RegExp('\\b(' + [...aliases.keys()].sort((a, b) => b.length - a.length)
  .join('|') + ')\\b', 'g');

function tokenize(text) {
  return clean(text.replace(timePattern, ' ')).replace(names, ' ')
    .replace(/\b\d+\b/g, ' ').split(/\s+/).filter(Boolean);
}

function grams(words, size) {
  const features = [];
  for (const word of words) {
    const padded = '^' + word + '$';
    for (let i = 0; i <= padded.length - size; i++) {
      features.push(padded.slice(i, i + size));
    }
  }
  return features;
}

// Fit separate multinomial likelihoods so a large character vocabulary does
// not dilute the word evidence. Add-one smoothing, log-space scoring.
function fitChannel(rows, features) {
  const vocabulary = new Set();
  const classes = new Map();
  for (const { words, label } of rows) {
    if (!classes.has(label)) classes.set(label, { count: 0, terms: new Map() });
    const stats = classes.get(label);
    for (const term of features(words)) {
      vocabulary.add(term);
      stats.count++;
      stats.terms.set(term, (stats.terms.get(term) ?? 0) + 1);
    }
  }
  return function evidence(words) {
    const known = features(words).filter(term => vocabulary.has(term));
    const scores = new Map();
    for (const [label, stats] of classes) {
      let score = 0;
      for (const term of known) {
        score += Math.log(((stats.terms.get(term) ?? 0) + 1) / (stats.count + vocabulary.size));
      }
      scores.set(label, score);
    }
    return { scores, matches: known.length };
  };
}

export function trainClassifier(rows, { size, weight }) {
  const documents = rows.map(({ text, label }) => ({ words: tokenize(text), label }));
  const counts = new Map();
  for (const { label } of rows) counts.set(label, (counts.get(label) ?? 0) + 1);
  const wordChannel = fitChannel(documents, words => words.concat(
    words.slice(1).map((word, i) => words[i] + ' ' + word)));
  const charChannel = weight > 0 && fitChannel(documents, words => grams(words, size));

  return function classify(text) {
    const words = tokenize(text);
    const word = wordChannel(words);
    const char = charChannel && charChannel(words);
    if (!word.matches && (!char || char.matches < 3)) return { label: null, margin: 0 };
    const scores = [];
    for (const [label, count] of counts) {
      let score = Math.log(count / rows.length) + word.scores.get(label);
      if (char) score += weight * char.scores.get(label);
      scores.push({ label, score });
    }
    scores.sort((a, b) => b.score - a.score);
    return { label: scores[0].label, margin: scores[0].score - scores[1].score };
  };
}

// Selected only on development data. The gap is not a probability.
export const features = { size: 3, weight: 0.25 };
export const predict = trainClassifier(training, features);
export const minimumMargin = 0.25;
const roles = { cancel: 'driver', available: 'driver', delay: 'driver', offer: 'donor', request: 'receiver' };
const doubtful = /\b(maybe|may|might|could|probably|perhaps|if|unless|as long as|unsure|possibly|not sure|estimated|approximately|mungkin|kayaknya|kalau|jika|asal|belum|ragu|sepertinya|barangkali|kemungkinan|atau|or|kira kira|sekitar|about)\b/;
const date = /\b(besok|lusa|kemarin|minggu|senin|selasa|rabu|kamis|jumat|sabtu|tanggal|akhir pekan|tomorrow|yesterday|tonight|next|weekend|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/;
const month = /\b(januar[iy]|februar[iy]|march|maret|april|in may|mei|jun[ie]|jul[iy]|august|agustus|september|october|oktober|november|december|desember)\b/;
const negative = /\b(not|never|cannot|cant|wont|dont|isnt|didnt|doesnt|couldnt|wouldnt|shouldnt|unable|no|ga|gak|nggak|ngga|tidak|tak|gk|bukan|jangan)\b/;
const cancellation = /\b(cancel|cancelling|canceled|cancelled|unavailable|drop out|count (?:me |him |her )?out|out for today|batal|mundur|berhalangan|absen|(?:cannot|cant|wont|not able to) (?:drive|deliver|make|help|take|come|join|do|pick|be able|cover)|not available|(?:tidak|tak|ga|gak|nggak|ngga|gk) (?:bisa|bs|ikut|jadi ikut|sanggup|tersedia))\b/;
const available = /\b(available|back on duty|ready to (?:drive|deliver|help|go)|free to drive|can (?:drive|make|take|help|deliver|cover|join|pick)|siap|bersedia|bisa (?:ikut|ambil|jemput|antar|nganter|nyetir|jalan|bantu|lagi|drive|ngantar))\b/;
const food = /\b(meals?|lunch(?:es)?|portions?|boxes|food|dinners?|nasi|kotak|porsi|bungkus|makanan|paket|boks|packs?)\b/;
const otherActivity = /\b(meetings?|photos?|rapat|foto|bus|trains?|kereta|pesawat|flights?|calls?|acara panitia)\b/;
const late = /\b(delay(?:ed|s)?|late|behind|telat|terlambat|mundur)\b/;
const departure = /\b(delay(?:ed|s)?|late|behind|leav(?:es?|ing)|depart(?:s|ure|ing)?|start(?:s|ing)?|set (?:off|out)|head out|terlambat|telat|berangkat(?:nya)?|keberangkatan|jalan|mulai|mundur)\b/;
const arrival = /\b(arriv(?:e|es|al|ing)|reach|tiba|nyampe|sampainya|finish|return)\b/;
const mealAction = /\b(collect(?:ion)?|donat(?:e|ing|ion)|surplus|leftovers?|accept(?:ing)?|receiv(?:e|ing)|need(?:s)?|bring|send|pick ?up|deliver(?:y)?|tersisa|masih ada|sisa|donasi|menyumbang|diambil|dijemput|jemput|ambil|menerima|terima|tampung|butuh|minta|antar)\b/;
const relativeAmount = /\b(more|fewer|less|another|additional|increase by|reduce by|tambah(?:an)?|kurang(?:i)?|lagi)\b/;
const invalidUnit = /[+%−]|-\s*\d|\d\s*(?:kg|kilo(?:grams?)?|grams?|lit(?:er|re)s?|persen|percent)\b/i;
const invalidWindow = /\b(after|starting|not before|mulai|sesudah|setelah|wita|wit|utc|gmt|(?:from|dari|sejak) (?:jam |pukul )?\d+|\d+ [ap]m)\b/;


// Keep highlights in UTF-16 offsets into the original string, even before an
// emoji, a decomposed accent or repeated punctuation. Only offsets leave here.
function scan(input) {
  const parts = [];
  const offsets = [];
  const spans = [];
  for (const match of input.matchAll(/[\p{L}\p{M}\d]+(?:['’][\p{L}\p{M}\d]+)*/gu)) {
    const word = clean(match[0]);
    if (!word) continue;
    const origin = { start: match.index, end: match.index + match[0].length };
    if (parts.length) offsets.push(null);
    parts.push(word);
    for (let i = 0; i < word.length; i++) offsets.push(origin);
  }
  const words = parts.join(' ');
  const mark = (kind, start, end) => {
    if (!spans.some(span => start < span.end && end > span.start)) spans.push({ start, end, kind });
  };
  const markWords = (kind, match) => {
    if (!match) return;
    const start = offsets[match.index];
    const end = offsets[match.index + match[0].length - 1];
    if (start && end) mark(kind, start.start, end.end);
  };
  const times = [...input.matchAll(timePattern)];
  for (const match of times) mark('time', match.index, match.index + match[0].length);
  const delays = [...input.matchAll(/\b(\d{1,3})(?:\s*|-)(?:mnt|menit|mins?|minutes?)\b/gi)];
  for (const match of delays) mark('time', match.index, match.index + match[0].length);
  for (const match of input.matchAll(/\d+/g)) mark('quantity', match.index, match.index + match[0].length);
  const matches = new Map();
  for (const match of words.matchAll(names)) {
    const entry = aliases.get(match[0]);
    matches.set(entry.id, entry);
    markWords('name', match);
  }
  for (const pattern of [cancellation, departure, available, mealAction]) {
    for (const match of words.matchAll(new RegExp(pattern, 'g'))) markWords('status', match);
  }
  return { words, times, delays, matches, spans: spans.sort((a, b) => a.start - b.start) };
}

function getTime(match, start) {
  if (!match) return null;
  const [, h, m] = match;
  const result = Number(h) * 60 + Number(m);
  return result >= start && +h < 24 && +m < 60 ? result : null;
}

function departureTime(input, parsed, shift) {
  const { words, times, delays } = parsed;
  if (times.length + delays.length !== 1 || !departure.test(words)) return null;
  // Only an exact departure or a delay relative to the original shift start
  // has an unambiguous readyAt. A latest departure is a different constraint.
  if (/\b(from now|dari sekarang|leave now|berangkat sekarang|paling lambat|at the latest|no later than|setiap hari|every day|pagi|morning|malam|lunch break|istirahat)\b/.test(words)
      || (times.length && /\bby \d/.test(words))) return null;
  if (negative.test(words) || cancellation.test(words.replace(/\bmundur (?=\d+ (?:menit|mnt)\b)/, '')) || otherActivity.test(words) ||
      invalidUnit.test(input) || /\b(wita|wit|utc|gmt|after|setelah|sesudah|\d+ [ap]m)\b/.test(words) || arrival.test(words) ||
      /\b(early|earlier|add|another|more|tambah|lagi|lebih awal|sampai|until|before|sebelum)\b/.test(words)) return null;
  const match = times[0] ?? delays[0];
  if (/\d/.test(input.slice(0, match.index) + input.slice(match.index + match[0].length))) return null;
  if (times.length) return getTime(match, shift.start);
  if (!late.test(words)) return null;
  // Always measure relative to shift.start. Never compound repeated updates.
  const minutes = Number(match[1]);
  return minutes > 0 && shift.start + minutes < 1440 ? shift.start + minutes : null;
}

export function interpret(input, shift, threshold = minimumMargin) {
  const text = input.trim();
  const model = predict(text);
  const type = roles[model.label];
  const parsed = scan(input);
  const { words, times, matches, spans } = parsed;
  const errors = {};
  const [entity] = matches.values();
  const target = matches.size === 1 && entity.kind === type ? entity.id : null;
  if (!model.label || model.margin < threshold) errors.intent = 'Intent is unclear. Choose a manual update.';
  if (model.label === 'other') errors.intent = 'No dispatch update detected.';
  if (type && !target) errors.target = 'Choose one registered ' + type + '.';
  if (doubtful.test(words) || text.includes('?')) errors.status = 'Confirm the intended change.';
  if (date.test(words) || month.test(words) || /\d[/-]\d/.test(text)) errors.date = 'Only the current shift is supported.';

  const fields = {};
  if (model.label === 'delay') {
    const readyAt = departureTime(input, parsed, shift);
    if (readyAt === null) errors.readyAt = 'Enter one departure time for this shift or a delay in minutes.';
    else fields.readyAt = readyAt;
  } else if (type === 'driver') {
    const cancel = cancellation.test(words);
    // Consume exactly one cancellation phrase, including its own negation
    // ("cannot drive"). Leftover negatives or status changes need review.
    const rest = words.replace(cancellation, ' ');
    const conflict = negative.test(rest) || cancellation.test(rest) || (cancel && available.test(rest));
    const consistent = model.label === 'cancel' ? cancel : !cancel && available.test(words);
    if (!consistent || conflict || otherActivity.test(words) || /\d/.test(text)) {
      errors.status = 'Confirm whether the driver is available.';
    }
    fields.available = model.label === 'available';
  } else if (type) {
    const unboxed = words.replace(/\b(?:boxes|packs) of\b/g, ' ');
    if (negative.test(words) || cancellation.test(words) || !food.test(unboxed)) {
      errors.status = 'Confirm this is a meal update.';
    }
    const numbers = text.replace(timePattern, ' ').match(/[-+]?\d+/g) ?? [];
    const amount = Number(numbers[0]);
    if (numbers.length !== 1 || amount < 1 || amount > 500 || relativeAmount.test(words) || invalidUnit.test(text)) {
      errors.quantity = 'Enter the new total of 1 to 500 meals.';
    } else {
      fields[type === 'donor' ? 'meals' : 'capacity'] = amount;
    }
    const deadline = getTime(times[0], shift.start);
    if (times.length !== 1 || deadline === null || invalidWindow.test(words)) {
      errors.deadline = 'Enter one deadline from 16:00 to 23:59 WIB.';
    } else {
      fields.deadline = deadline;
    }
    fields.active = true;
  }
  const previous = target && shift[type + 's'].find(item => item.id === target);
  const proposed = type ? { type, target, fields } : null;
  return { model, proposed, previous: previous ? structuredClone(previous) : null,
    errors, spans, ready: Boolean(type) && !Object.keys(errors).length };
}
