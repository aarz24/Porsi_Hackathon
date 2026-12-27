import { createShift } from '../docs/data/shift.js';
import { optimize, nearestFirst } from '../docs/core/planner.js';
import { verifyPlan } from '../docs/core/verify.js';

const clock = minutes => [Math.floor(minutes / 60), minutes % 60]
  .map(n => String(n).padStart(2, '0')).join(':');

function display(shift, label, plan) {
  const name = (records, id) => records.find(record => record.id === id).name;
  console.log(`\n${label} | ${plan.matched}/${plan.offered} meals | ${plan.minutes} driver minutes`);
  console.table(plan.routes.map(route => ({
    Driver: name(shift.drivers, route.driverId),
    Meals: route.meals,
    Pickup: name(shift.donors, route.donorId),
    'Pickup WIB': clock(route.pickup),
    Destination: name(shift.receivers, route.receiverId),
    'Delivery WIB': clock(route.delivery),
  })));
  for (const entry of plan.unmatched) {
    console.log(`Unmatched at ${name(shift.donors, entry.donorId)} — ${entry.meals}`);
  }
}

function pair(shift) {
  const plan = optimize(shift);
  const baseline = nearestFirst(shift);
  const check = verifyPlan(shift, plan, baseline);
  if (!check.ok) throw new Error(check.errors.join('\n'));
  return { plan, baseline };
}

const shift = createShift();
const before = pair(shift);
console.log('Porsi | Simulated shift | Verified assignments');
display(shift, 'Initial plan', before.plan);
display(shift, 'Initial nearest-first', before.baseline);
console.log(`Initial advantage over nearest-first: ${before.plan.matched - before.baseline.matched} meals.`);

const cancelled = shift.drivers.find(driver => driver.id === 'raka');
cancelled.available = false;
const surviving = before.plan.routes
  .filter(route => route.driverId !== cancelled.id)
  .reduce((sum, route) => sum + route.meals, 0);
const after = pair(shift);
console.log(`\n${cancelled.name} cancels. Unchanged routes cover ${surviving} meals.`);
display(shift, 'Replanned', after.plan);
console.log(`Recovered by replanning: ${after.plan.matched - surviving} meals.`);
