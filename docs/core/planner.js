// Both policies enumerate the same eligible trips, then maintain separate
// vehicle and receiving capacity ledgers.
const byId = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const validLeg = minutes => Number.isSafeInteger(minutes) && minutes >= 0;

function enumerate(shift) {
  const drivers = shift.drivers.filter(d => d.available);
  const departures = new Map(drivers.map(d => [d.id, Math.max(shift.start, d.readyAt ?? shift.start)]));
  const receivers = shift.receivers.filter(r => r.active);
  const donors = shift.donors.filter(d => d.active)
    .sort((a, b) => a.deadline - b.deadline || byId(a.id, b.id));
  const diagnostics = { evaluated: 0, feasible: 0, rejected: [], visited: 0, pruned: 0 };

  const options = donors.map(donor => {
    const routes = [];
    for (const driver of drivers) {
      const inbound = shift.toDonor?.[driver.id]?.[donor.id];
      for (const receiver of receivers) {
        diagnostics.evaluated++;
        const ids = { driverId: driver.id, donorId: donor.id, receiverId: receiver.id };
        if (!validLeg(inbound)) {
          diagnostics.rejected.push({ ...ids, reason: 'missing-inbound' });
          continue;
        }
        const departure = departures.get(driver.id);
        const pickup = departure + inbound;
        if (pickup > donor.deadline) {
          diagnostics.rejected.push({ ...ids, reason: 'pickup-late', pickup, deadline: donor.deadline });
          continue;
        }
        const outbound = shift.toReceiver?.[donor.id]?.[receiver.id];
        if (!validLeg(outbound)) {
          diagnostics.rejected.push({ ...ids, reason: 'missing-outbound', pickup });
          continue;
        }
        const delivery = pickup + shift.loading + outbound;
        if (delivery > receiver.deadline) {
          diagnostics.rejected.push({
            ...ids, reason: 'delivery-late', pickup, delivery, deadline: receiver.deadline,
          });
          continue;
        }
        diagnostics.feasible++;
        routes.push({
          ...ids, pickup, delivery, duration: delivery - departure,
          meals: Math.min(driver.capacity, donor.meals),
        });
      }
    }
    // Filter by actual arrival times, but rank by driving distance in minutes.
    // A driver's pre-departure wait is never part of either travel leg.
    return routes.sort((a, b) =>
      shift.toDonor[a.driverId][donor.id] - shift.toDonor[b.driverId][donor.id] ||
      byId(a.driverId, b.driverId) ||
      a.delivery - b.delivery || byId(a.receiverId, b.receiverId));
  });

  return {
    donors, options, diagnostics,
    offered: donors.reduce((sum, d) => sum + d.meals, 0),
    free: new Map(drivers.map(d => [d.id, d.capacity])),
    space: new Map(receivers.map(r => [r.id, r.capacity])),
  };
}

function summarize({ donors, offered, diagnostics }, routes) {
  const collected = new Map(routes.map(r => [r.donorId, r.meals]));
  const unmatched = donors.map(d => ({
    donorId: d.id, meals: d.meals - (collected.get(d.id) ?? 0),
  })).filter(u => u.meals > 0);
  return {
    routes, offered, unmatched, diagnostics,
    matched: routes.reduce((sum, r) => sum + r.meals, 0),
    minutes: routes.reduce((sum, r) => sum + r.duration, 0),
  };
}

export function nearestFirst(shift) {
  const network = enumerate(shift);
  const { options, free, space, diagnostics } = network;
  const routes = [];
  for (const choices of options) {
    diagnostics.visited++;
    const route = choices.find(r => free.has(r.driverId) && space.get(r.receiverId) > 0);
    if (!route) continue;
    const remaining = space.get(route.receiverId);
    const meals = Math.min(route.meals, remaining);
    routes.push({ ...route, meals });
    free.delete(route.driverId);
    space.set(route.receiverId, remaining - meals);
  }
  return summarize(network, routes);
}

// Use the ordered sequence of route IDs as a reproducible final tie-breaker.
function compareRoutes(left, right) {
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    const order = byId(left[i].donorId, right[i].donorId) ||
      byId(left[i].driverId, right[i].driverId) || byId(left[i].receiverId, right[i].receiverId);
    if (order) return order;
  }
  return left.length - right.length;
}

// Each pickup is one commitment. Changing either endpoint, removing a trip
// or adding a new one counts once. A revised ETA or load alone costs nothing.
export function assignmentChanges(previous, plan) {
  if (!previous) return 0;
  const remaining = new Map(previous.routes.map(r => [r.donorId, r]));
  let changed = 0;
  for (const route of plan.routes) {
    const prior = remaining.get(route.donorId);
    if (!prior || prior.driverId !== route.driverId || prior.receiverId !== route.receiverId) changed++;
    remaining.delete(route.donorId);
  }
  return changed + remaining.size;
}

export function optimize(shift, { strategy = 'efficient', previous } = {}) {
  if (!['efficient', 'resilient', 'stable'].includes(strategy)) {
    throw new Error('Unknown planning strategy');
  }
  const network = enumerate(shift);
  const { donors, options, free, space, diagnostics } = network;
  const deadlines = new Map(shift.receivers.map(r => [r.id, r.deadline]));
  const preserveTrips = strategy === 'stable' && previous?.routes.length > 0;
  const routes = [];
  let best = { routes: [], matched: -1, minutes: 0, penalty: 0 };

  function search(index, matched, minutes, supply, carrying, receiving, buffer, deferred = 0) {
    diagnostics.visited++;
    // Previously chosen trips can still load their deferred meals. They
    // compete with future trips for the remaining receiving space.
    const upperBound = matched + Math.min(Math.min(supply, carrying) + deferred, receiving);
    // Adding another trip cannot increase the current minimum margin.
    // Stable has a lower bound of zero changes until the full plan is known.
    const lowerBound = strategy === 'resilient' ? -buffer : 0;
    if (upperBound < best.matched || (upperBound === best.matched && (
      lowerBound > best.penalty || (lowerBound === best.penalty && minutes > best.minutes)
    ))) {
      diagnostics.pruned++;
      return;
    }
    if (index === donors.length || !carrying || !receiving) {
      let allocation = routes;
      if (deferred) {
        // All chosen trips have one slot reserved. Each extra meal can only
        // use its own receiver, so filling in pickup order maximizes coverage.
        const extra = new Map(space);
        allocation = routes.map(route => {
          const remaining = extra.get(route.receiverId);
          const bonus = Math.min(route.meals - 1, remaining);
          extra.set(route.receiverId, remaining - bonus);
          matched += bonus;
          return { ...route, meals: 1 + bonus };
        });
      }
      const penalty = strategy === 'stable' ? assignmentChanges(previous, { routes }) : lowerBound;
      if (matched > best.matched || (matched === best.matched && (
        penalty < best.penalty || (penalty === best.penalty && (
          minutes < best.minutes || (minutes === best.minutes && compareRoutes(routes, best.routes) < 0)
        ))
      ))) {
        best = { routes: allocation.slice(), matched, minutes, penalty };
      }
      return;
    }
    const nextSupply = supply - donors[index].meals;
    for (const route of options[index]) {
      const { driverId, receiverId } = route;
      const capacity = free.get(driverId);
      const remaining = space.get(receiverId);
      if (!capacity || !remaining) continue;
      // A smaller load can preserve another commitment at the same receiver.
      // For the other objectives, dropping an unnecessary trip never hurts.
      const meals = preserveTrips ? 1 : Math.min(route.meals, remaining);
      free.delete(driverId);
      space.set(receiverId, remaining - meals);
      routes.push(preserveTrips ? route : { ...route, meals });
      const nextBuffer = Math.min(buffer, donors[index].deadline - route.pickup,
        deadlines.get(receiverId) - route.delivery);
      search(index + 1, matched + meals, minutes + route.duration,
        nextSupply, carrying - capacity, receiving - meals, nextBuffer,
        preserveTrips ? deferred + route.meals - 1 : 0);
      routes.pop();
      space.set(receiverId, remaining);
      free.set(driverId, capacity);
    }
    search(index + 1, matched, minutes, nextSupply, carrying, receiving, buffer, deferred);
  }
  const total = ledger => [...ledger.values()].reduce((sum, n) => sum + n, 0);
  search(0, 0, 0, network.offered, total(free), total(space), Infinity);
  return summarize(network, best.routes);
}
