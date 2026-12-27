import { isDeepStrictEqual } from 'node:util';
import { training } from '../docs/data/utterances.js';
import { dev, heldOut, regression } from './messages.js';
import { minimumMargin, interpret, features, trainClassifier } from '../docs/core/intake.js';
import { createShift } from '../docs/data/shift.js';

// Development selects the configuration with the most correct predictions,
// using the first listed configuration on a tie. For that configuration use
// the largest margin retaining that score. Neither test split enters tuning.
const grid = [0.15, 0.25, 0.5, 0.75, 1, 1.5, 2];
const configs = [
  { size: 3, weight: 0.25 }, { size: 4, weight: 0.25 },
  { size: 3, weight: 0.1 }, { size: 4, weight: 0.1 },
  { size: 3, weight: 0.5 }, { size: 4, weight: 0.5 },
  { size: 0, weight: 0 },
];
const featureTrials = configs.map(config => {
  const classify = trainClassifier(training, config);
  const predictions = dev.map(row => ({ ...classify(row.text), expected: row.label }));
  const trials = grid.map(threshold => ({
    threshold,
    correct: predictions.filter(p => p.label === p.expected && p.margin >= threshold).length,
  }));
  const [winner] = [...trials].sort((a, b) => b.correct - a.correct || b.threshold - a.threshold);
  return { ...config, trials, winner };
});
const [best] = [...featureTrials].sort((a, b) => b.winner.correct - a.winner.correct);
const { trials, winner } = best;
if (winner.threshold !== minimumMargin || best.size !== features.size || best.weight !== features.weight) {
  throw new Error('Review the selected development configuration.');
}

function evaluate(rows) {
  const results = {};
  const languages = {};
  const failures = [];
  const confusion = {};
  const extraction = { total: 0, exact: 0, readyExact: 0, readyIncorrect: 0 };
  let ready = 0;
  let unrelated = 0;
  for (const { text, label, lang, expected } of rows) {
    const review = interpret(text, createShift());
    const { model, proposed } = review;
    const prediction = model.margin >= minimumMargin ? model.label : null;
    const outcome = prediction === label ? 'correct' : prediction ? 'wrong' : 'abstain';
    const group = results[label] ??= { correct: 0, wrong: 0, abstain: 0 };
    const language = languages[lang] ??= { correct: 0, wrong: 0, abstain: 0 };
    group[outcome]++;
    language[outcome]++;
    const matrix = confusion[label] ??= {};
    matrix[prediction ?? 'abstain'] = (matrix[prediction ?? 'abstain'] ?? 0) + 1;
    if (outcome !== 'correct') failures.push({ label, lang, prediction, text, ready: review.ready });
    if (review.ready) {
      ready++;
      if (label === 'other') unrelated++;
    }
    if (expected) {
      extraction.total++;
      const exact = isDeepStrictEqual(expected, proposed);
      if (exact) extraction.exact++;
      if (review.ready) extraction[exact ? 'readyExact' : 'readyIncorrect']++;
    }
  }
  const wrong = failures.filter(row => row.prediction).length;
  return {
    heldOut: rows.length, correct: rows.length - failures.length, wrong, abstain: failures.length - wrong,
    ready, unrelated, results, languages, confusion, failures, extraction,
  };
}

const metrics = evaluate(heldOut);
const legacy = evaluate(regression);
if (process.argv.includes('--json')) {
  console.log(JSON.stringify({
    training: training.length, development: dev.length, trials, winner, features, featureTrials,
    ...metrics, regression: legacy,
  }));
} else {
  console.log('Development comparisons on', dev.length, 'messages');
  console.table(featureTrials.map(({ size, weight, winner }) => ({ size, weight, ...winner })));
  console.log('Training examples', training.length, 'Selected model', features, 'Margin', minimumMargin);
  for (const [name, result] of [['New held-out', metrics], ['Original regression', legacy]]) {
    console.log(name, result.correct, 'correct out of', result.heldOut, 'wrong', result.wrong, 'abstained', result.abstain);
    console.table(result.results);
    console.table(result.languages);
    console.table(result.confusion);
    console.table(result.failures);
    console.log('Ready for human confirmation', result.ready, 'of which unrelated', result.unrelated);
    if (result.extraction.total) console.log('Exact structured proposals', result.extraction);
  }
}
if (metrics.unrelated || legacy.unrelated || metrics.extraction.readyIncorrect) {
  throw new Error('Review the field checks. A wrong proposal passed the review gate.');
}
