// Deliberately independent of route generation, sorting and planner totals.
const isMinute = n => Number.isInteger(n) && n >= 0 && n < 1440;
const isLoad = n => Number.isInteger(n) && n >= 1 && n <= 500;

function index(entries, role, start, errors) {
  const result = new Map();
  if (!Array.isArray(entries)) {
    errors.push(`Missing ${role} list.`);
    return result;
  }
  for (const entry of entries) {
    const id = entry?.id;
    if (typeof id !== 'string' || !id || result.has(id)) {
      errors.push(`Missing or duplicate ${role} ID.`);
      continue;
    }
    const enabled = role === 'driver' ? entry.available : entry.active;
    const limit = role === 'donor' ? entry.meals : entry.capacity;
    if (!isLoad(limit) || typeof enabled !== 'boolean') {
      errors.push(`Invalid ${role} limit or availability for ${id}.`);
    }
    if (role !== 'driver' && (!isMinute(entry.deadline) || entry.deadline < start)) {
      errors.push(`Invalid deadline for ${id}.`);
    }
    if (role === 'driver' && entry.readyAt !== undefined &&
        (!isMinute(entry.readyAt) || entry.readyAt < start)) {
      errors.push(`Invalid ready time for ${id}.`);
    }
    result.set(id, enabled ? entry : null);
  }
  return result;
}

export function verifyPlan(shift, plan, baseline = null, { strategy = 'efficient', previous } = {}) {
  const errors = [];
  if (!['efficient', 'resilient', 'stable'].includes(strategy)) errors.push('Unknown planning strategy.');
  if (strategy === 'stable' && previous && !Array.isArray(previous.routes)) {
    errors.push('Missing previous assignments.');
  }
  if (!isMinute(shift?.start) || !isMinute(shift?.loading)) {
    return { ok: false, errors: ['Invalid start or loading time.'] };
  }
  const drivers = index(shift.drivers, 'driver', shift.start, errors);
  const donors = index(shift.donors, 'donor', shift.start, errors);
  const receivers = index(shift.receivers, 'receiver', shift.start, errors);
  if (errors.length) return { ok: false, errors };

  function check(candidate, label) {
    const fail = message => errors.push(`${label} — ${message}`);
    if (!Array.isArray(candidate?.routes) || !Array.isArray(candidate.unmatched)) {
      fail('Expected routes and unmatched lists.');
      return;
    }

    const driversUsed = new Set();
    const collected = new Map();
    const delivered = new Map();
    let matched = 0;
    let minutes = 0;
    let margin = Infinity;
    for (const route of candidate.routes) {
      const { driverId, donorId, receiverId, meals } = route ?? {};
      const driver = drivers.get(driverId);
      const donor = donors.get(donorId);
      const receiver = receivers.get(receiverId);
      if (!driver || !donor || !receiver) {
        if (!driver) fail(`Unknown or unavailable route driver ${driverId}.`);
        if (!donor) fail(`Unknown or inactive route donor ${donorId}.`);
        if (!receiver) fail(`Unknown or inactive route receiver ${receiverId}.`);
        continue;
      }
      if (driversUsed.has(driverId)) fail(`Duplicate driver ${driverId}.`);
      if (collected.has(donorId)) fail(`Duplicate donor ${donorId}.`);
      if (!isLoad(meals)) {
        fail(`Invalid meals for ${driverId}.`);
        continue;
      }

      driversUsed.add(driverId);
      collected.set(donorId, meals);
      const total = (delivered.get(receiverId) ?? 0) + meals;
      delivered.set(receiverId, total);
      matched += meals;
      if (meals > driver.capacity) fail(`Driver capacity exceeded for ${driverId}.`);
      if (meals > donor.meals) fail(`Donor offer exceeded for ${donorId}.`);
      if (total > receiver.capacity) fail(`Receiver capacity exceeded for ${receiverId}.`);

      const inbound = shift.toDonor?.[driverId]?.[donorId];
      const outbound = shift.toReceiver?.[donorId]?.[receiverId];
      if (!isMinute(inbound) || !isMinute(outbound)) {
        fail(`Missing or invalid travel time for ${driverId} at ${donorId} to ${receiverId}.`);
        continue;
      }
      const pickup = (driver.readyAt ?? shift.start) + inbound;
      const delivery = pickup + shift.loading + outbound;
      const duration = inbound + shift.loading + outbound;
      minutes += duration;
      margin = Math.min(margin, donor.deadline - pickup, receiver.deadline - delivery);
      if (route.pickup !== pickup) fail(`Wrong pickup time for ${driverId}.`);
      if (route.delivery !== delivery) fail(`Wrong delivery time for ${driverId}.`);
      if (route.duration !== duration) fail(`Wrong duration for ${driverId}.`);
      if (pickup > donor.deadline) fail(`Missed pickup deadline at ${donorId}.`);
      if (delivery > receiver.deadline) fail(`Missed delivery deadline at ${receiverId}.`);
    }

    const leftovers = new Map();
    for (const entry of candidate.unmatched) {
      const { donorId, meals } = entry ?? {};
      if (!donors.get(donorId) || leftovers.has(donorId) || !isLoad(meals)) {
        fail(`Invalid or duplicate unmatched entry for ${donorId}.`);
        continue;
      }
      leftovers.set(donorId, meals);
    }
    let offered = 0;
    for (const [id, donor] of donors) {
      if (!donor) continue;
      offered += donor.meals;
      if ((collected.get(id) ?? 0) + (leftovers.get(id) ?? 0) !== donor.meals) {
        fail(`Unmatched meals do not balance the offer at ${id}.`);
      }
    }
    if (candidate.offered !== offered) fail(`Expected ${offered} offered meals.`);
    if (candidate.matched !== matched) fail(`Expected ${matched} matched meals.`);
    if (candidate.minutes !== minutes) fail(`Expected ${minutes} driver minutes.`);
    return margin;
  }

  // Compute the secondary objective independently from the raw commitments.
  // A new or removed pickup counts once; a changed load alone does not.
  function changes(candidate) {
    if (!previous) return 0;
    const disappeared = previous.routes.filter(old =>
      !candidate.routes.some(r => r.donorId === old.donorId)).length;
    const revised = candidate.routes.filter(r => !previous.routes.some(old =>
      old.donorId === r.donorId && old.driverId === r.driverId && old.receiverId === r.receiverId)).length;
    return disappeared + revised;
  }

  const margin = check(plan, 'Plan');
  if (baseline !== null) {
    const baselineMargin = check(baseline, 'Baseline');
    if (!errors.length) {
      let secondary = 0;
      if (strategy === 'resilient' && margin !== baselineMargin) secondary = margin - baselineMargin;
      if (strategy === 'stable') secondary = changes(baseline) - changes(plan);
      if (plan.matched < baseline.matched || (plan.matched === baseline.matched &&
          (secondary < 0 || (secondary === 0 && plan.minutes > baseline.minutes)))) {
        errors.push('Plan scores below the baseline.');
      }
    }
  }
  return { ok: errors.length === 0, errors };
}
