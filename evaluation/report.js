import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const cwd = new URL('../', import.meta.url);
function run(...args) {
  return execFileSync(process.execPath, args, { cwd, encoding: 'utf8', windowsHide: true });
}

// Generate the whole report in memory. A failed reference case, unsupported
// configuration or unsafe confirmation must leave the previous report intact.
process.stdout.write(run('--test', 'tests/reference.test.js', 'tests/intake.test.js'));
const intake = JSON.parse(run('evaluation/intake.js', '--json'));
const plan = JSON.parse(run('evaluation/planner.js'));
const number = n => n.toLocaleString('en-US');
const percent = (n, total) => total ? (100 * n / total).toFixed(1) + '%' : '—';
const gap = plan.nearestUnmatched - plan.unmatched;
const { disruption: delay } = plan;
const { extraction, regression } = intake;

function table(headings, rows) {
  const line = row => '| ' + row.map(value => String(value).replaceAll('|', '\\|')).join(' | ') + ' |';
  return [line(headings), line(headings.map(() => '---')), ...rows.map(line)].join('\n');
}

function scores({ correct, wrong, abstain }) {
  const total = correct + wrong + abstain;
  return [total, correct, wrong, abstain, percent(correct, total)];
}

function confusion(result) {
  const labels = Object.keys(intake.results);
  const predictions = [...labels, 'abstain'];
  return table(['Expected ↓ / predicted →', ...predictions],
    Object.entries(result.confusion).map(([label, row]) => [label, ...predictions.map(p => row[p] ?? 0)]));
}

function errors({ failures }) {
  if (!failures.length) return 'All intent predictions were correct in this set.';
  return table(['Message', 'Expected', 'Predicted', 'Ready to confirm'],
    failures.map(({ text, label, prediction, ready }) =>
      [text, label, prediction ?? 'abstained', ready ? 'Yes' : 'No']));
}

const markdown = `# Porsi evaluation

Run \`node evaluation/report.js\` from the project root to check the reference cases, rerun the benchmarks and regenerate this report. Run \`npm run evaluate\` for console output only.

All shifts and messages are synthetic. Coverage means proposed assignments that satisfy the modeled constraints. No real deliveries or volunteer decisions were observed.

## Dispatch plans

Efficient matched **${number(gap)} more meals** than nearest-first across ${number(plan.seeds)} shifts. Both policies received the same network on each shift.

${table(['Policy', 'Offered', 'Matched', 'Unmatched'], [
  ['Efficient', number(plan.offered), number(plan.offered - plan.unmatched), number(plan.unmatched)],
  ['Nearest-first', number(plan.offered), number(plan.offered - plan.nearestUnmatched), number(plan.nearestUnmatched)],
])}

Efficient matched more meals in ${plan.wins} shifts, tied in ${plan.ties} and lost in ${plan.losses}. It matched no meals in ${plan.impossible} shifts. The [verifier](../docs/core/verify.js) independently checked the route constraints. The benchmark also checks for excess driver minutes on ties and the disruption invariants below. There were ${plan.invariantFailures} invariant failures.

The [generator](planner.js) uses Park–Miller seeds 1–${number(plan.seeds)}, fixed [travel tables](../docs/data/shift.js) and three minutes of loading. It varies each pickup's activity, meal count (10–80) and deadline (5–30 minutes from shift start). At least one pickup is active. Receiver limits range from 10 to 75 meals with deadlines 15–50 minutes after shift start. Drivers vary in availability and carry 15–70 meals. Every twentieth shift has no drivers. The showcase is excluded.

### Departure disruption

For each of the same shifts, every available driver leaves **${delay.delay} minutes late**. Fixed routes retain each assignment, counting a load only when both deadlines still hold. Replanning permits reassignment after the delay.

${table(['Assignment policy', 'On-time meals over all delayed shifts'], [
  ['Fixed Efficient', number(delay.frozenEfficient)],
  ['Fixed Resilient', number(delay.frozenResilient)],
  ['Replanned Efficient or Stable', number(delay.replanned)],
])}

Before the delay, Resilient increased the smallest deadline buffer on ${delay.improvedBufferShifts} shifts at unchanged meal coverage. After the delay, Stable changed fewer pickup assignments than Efficient on ${delay.fewerChangesShifts} shifts at the same maximum coverage. Both compare against the original Efficient assignments. A change means a driver or receiver changed at a pickup, including newly assigned and dropped pickups.

### Independent search checks

All **1,500 comparisons** passed. The [reference tests](../tests/reference.test.js) try every integer load and idle-driver option on 500 smaller networks for each of three strategies. Seeds 1–64 preserve the original cases. Seeds 65–500 delay one driver's readiness. Each strategy maximizes matched meals, then breaks ties as follows.

- Efficient minimizes travel and loading time.
- Resilient maximizes the minimum time remaining before any pickup or delivery deadline, then minimizes driver minutes.
- Stable minimizes changed pickup assignments relative to the original nearest-first routes in this test, then minimizes driver minutes.

### Optimizer timing

The median was **${plan.medianMs.toFixed(4)} ms** per call and the nearest-rank 95th percentile was **${plan.p95Ms.toFixed(4)} ms**. Node ${plan.node} ran on ${plan.system}, ${plan.cpu}.

After a warm-up pass, each seed contributes the mean of ${plan.repeats} Efficient calls measured with \`performance.now()\`. These timings exclude data generation, nearest-first, disruption analysis, verification and rendering. Machine load affects the timings. Larger networks require separate evaluation.

## Bilingual intake

The [classifier](../docs/core/intake.js) got **${intake.correct}/${intake.heldOut} correct (${percent(intake.correct, intake.heldOut)})**, counting abstentions in the denominator. The [training set](../docs/data/utterances.js), [development set and new held-out set](messages.js) contain ${intake.training}, ${intake.development} and ${intake.heldOut} messages respectively. Each balances six intents and two languages. The separate original regression set has ${regression.heldOut} messages across five intents.

### Feature selection

The [development sweep](intake.js) combines word unigrams and bigrams with an optional weighted character channel. Each channel uses multinomial Naive Bayes with add-one smoothing. Registered names, numbers and times are masked before training and prediction. Only the development split selects settings.

${table(['Character length', 'Weight', 'Selected gap', 'Correct on development'],
    intake.featureTrials.map(({ size, weight, winner }) => [size || 'Words only', weight, winner.threshold, winner.correct]))}

The sweep tested log-score gaps of ${intake.trials.map(t => t.threshold).join(', ')}. The first listed feature set with the best score wins ties. Within that set the largest gap retaining the score wins. The selected character length is ${intake.features.size} with weight ${intake.features.weight} and a gap of ${intake.winner.threshold}, scoring ${intake.winner.correct}/${intake.development}. The classifier abstains when the gap falls below that threshold or the vocabulary offers insufficient evidence. The gap is not a calibrated probability.

### Held-out intent results

${table(['Intent or group', 'Count', 'Correct', 'Wrong', 'Abstained', 'Accuracy'], [
  ...Object.entries(intake.results).map(([label, result]) => [label, ...scores(result)]),
  ['Total', ...scores(intake)],
  ['Indonesian', ...scores(intake.languages.id)],
  ['English', ...scores(intake.languages.en)],
])}

${confusion(intake)}

### Structured proposals and confirmation

The new held-out set includes ${extraction.total} actionable messages annotated with the expected entity type, registered target and complete field values. The other ${intake.heldOut - extraction.total} messages are unrelated. Exact matching checks the proposed update even if review rules require manual correction.

- **${extraction.exact}/${extraction.total}** actionable messages produced exactly the annotated proposal (${percent(extraction.exact, extraction.total)}).
- **${extraction.readyExact}/${extraction.total}** produced an exact proposal ready for human confirmation (${percent(extraction.readyExact, extraction.total)}).
- Of ${intake.ready} total messages ready for human confirmation, ${extraction.readyIncorrect} had incorrect fields and ${intake.unrelated} were unrelated.

A person must still confirm every update. The manual review rules account for ambiguous names, quantities, times and status changes. These synthetic examples cannot establish accuracy in real volunteer chats.

### Every held-out error and abstention

${errors(intake)}

### Original regression set

The original five-intent set scored **${regression.correct}/${regression.heldOut} (${percent(regression.correct, regression.heldOut)})**, with ${regression.wrong} wrong and ${regression.abstain} abstentions. ${regression.ready} reached the human confirmation step, including ${regression.unrelated} unrelated messages. This set has no departure-delay class or structured proposal annotations. Its results are separate from the new held-out evaluation.

${confusion(regression)}

${errors(regression)}
`;

writeFileSync(new URL('./RESULTS.md', import.meta.url), markdown);
console.log('Updated evaluation/RESULTS.md');
