import { createShift } from '../docs/data/shift.js';
import { optimize, nearestFirst, assignmentChanges } from '../docs/core/planner.js';
import { analyzeRisk, simulate } from '../docs/core/analysis.js';
import { verifyPlan } from '../docs/core/verify.js';
import { arch, cpus, platform, release } from 'node:os';

// Park-Miller generator. Keep the fixture travel matrices unchanged.
function scenario(seed) {
  let state = seed;
  function pick(min, max) {
    state = state * 48271 % 2147483647;
    return min + state % (max - min + 1);
  }
  const shift = createShift();
  for (const d of shift.donors) {
    d.active = pick(1, 5) > 1;
    d.meals = pick(10, 80);
    d.deadline = shift.start + pick(5, 30);
  }
  if (!shift.donors.some(d => d.active)) shift.donors[0].active = true;
  for (const r of shift.receivers) {
    r.capacity = pick(10, 75);
    r.deadline = shift.start + pick(15, 50);
  }
  for (const d of shift.drivers) {
    d.capacity = pick(15, 70);
    d.available = seed % 20 !== 0 && pick(1, 4) > 1;
  }
  return shift;
}

const seeds = 1000;
const repeats = 100;
const report = {
  seeds, repeats, node: process.version, cpu: cpus()[0]?.model.trim() ?? 'unknown CPU',
  system: [platform(), release(), arch()].join(' '),
  wins: 0, ties: 0, losses: 0, impossible: 0, invariantFailures: 0,
  offered: 0, unmatched: 0, nearestUnmatched: 0,
  disruption: {
    delay: 5, frozenEfficient: 0, frozenResilient: 0, replanned: 0,
    improvedBufferShifts: 0, fewerChangesShifts: 0,
  },
};
const problems = [];
const timings = [];
function stressTest(shift, plan) {
  const d = report.disruption;
  const efficient = analyzeRisk(shift, plan);
  const resilient = simulate(shift, [], { strategy: 'resilient' });
  const edits = shift.drivers.filter(driver => driver.available).map(driver => ({
    type: 'driver', target: driver.id, fields: { readyAt: shift.start + d.delay },
  }));
  const delayed = simulate(shift, edits).plan;
  const stable = simulate(shift, edits, { strategy: 'stable', previous: plan }).plan;
  const changes = assignmentChanges(plan, delayed) - assignmentChanges(plan, stable);
  if (plan.matched !== resilient.plan.matched || resilient.risk.buffer < efficient.buffer) {
    throw new Error('Resilient strategy sacrificed meals or minimum buffer');
  }
  if (stable.matched !== delayed.matched || changes < 0) {
    throw new Error('Stable strategy sacrificed meals or changed more commitments');
  }
  const onTime = (routes, risk) => routes.reduce((sum, route, i) =>
    sum + (risk.routes[i].buffer >= d.delay ? route.meals : 0), 0);
  const frozenEfficient = onTime(plan.routes, efficient);
  const frozenResilient = onTime(resilient.plan.routes, resilient.risk);
  if (delayed.matched < Math.max(frozenEfficient, frozenResilient) || delayed.matched > plan.matched) {
    throw new Error('Unexpected disruption coverage');
  }
  d.frozenEfficient += frozenEfficient;
  d.frozenResilient += frozenResilient;
  d.replanned += delayed.matched;
  if (resilient.risk.buffer > efficient.buffer) d.improvedBufferShifts++;
  if (changes > 0) d.fewerChangesShifts++;
}

// Warm up before collecting per-shift timings, including the first shift.
for (let seed = 1; seed <= seeds; seed++) optimize(scenario(seed));

for (let seed = 1; seed <= seeds; seed++) {
  const shift = scenario(seed);
  try {
    const plan = optimize(shift);
    const base = nearestFirst(shift);
    for (const [name, result] of [['optimized', plan], ['nearest', base]]) {
      const check = verifyPlan(shift, result);
      if (!check.ok) throw new Error(name + ' ' + check.errors.join(', '));
    }
    report.offered += plan.offered;
    report.unmatched += plan.offered - plan.matched;
    report.nearestUnmatched += base.offered - base.matched;
    if (!plan.matched && plan.offered) report.impossible++;
    if (plan.matched > base.matched) report.wins++;
    else if (plan.matched === base.matched) report.ties++;
    else {
      report.losses++;
      problems.push({ seed, matched: plan.matched, nearest: base.matched });
    }
    if (plan.matched === base.matched && plan.minutes > base.minutes) throw new Error('Worse travel time on a tie');
    stressTest(shift, plan);
    const start = performance.now();
    for (let i = 0; i < repeats; i++) optimize(shift);
    timings.push((performance.now() - start) / repeats);
  } catch (error) {
    report.invariantFailures++;
    problems.push({ seed, error: error.message });
  }
}
timings.sort((a, b) => a - b);
if (timings.length === seeds) {
  report.medianMs = (timings[Math.floor((seeds - 1) / 2)] + timings[Math.floor(seeds / 2)]) / 2;
  report.p95Ms = timings[Math.ceil(seeds * 0.95) - 1];
}
console.log(JSON.stringify({ ...report, problems }, null, 2));
if (problems.length) throw new Error('Planner benchmark failed. See seeds above.');
