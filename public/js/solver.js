import { LEVELS, MAX_BUDGET, VERIFIED_MAX_LV } from './data.js';

export const fmt = (n) => n.toLocaleString('en-US');

// Exhaustive sweep over unordered triples (i >= j >= k) once at startup (~88k iterations at Lv. 80)
// avoids greedy heuristics trapped by the 5-level sawtooth efficiency curve and gives both
// solve() and the Breakpoints panel a single Pareto-optimal source of truth.
export function buildBreakpoints(levels = LEVELS) {
  const n = levels.length;
  const byCost = new Map();

  for (let i = 0; i < n; i++) {
    const ci = levels[i].cumCost;
    const ai = levels[i].atk;

    for (let j = 0; j <= i; j++) {
      const cij = ci + levels[j].cumCost;
      const aij = ai + levels[j].atk;

      for (let k = 0; k <= j; k++) {
        const cost = cij + levels[k].cumCost;
        const atk = aij + levels[k].atk;
        const spread = i - k;
        const cur = byCost.get(cost);

        // Strict < preserves original loop-order tie-breaking when ATK and spread match.
        if (!cur || atk > cur.atk || (atk === cur.atk && spread < cur.spread)) {
          byCost.set(cost, { atk, cost, spread, lvs: [i + 1, j + 1, k + 1] });
        }
      }
    }
  }

  const bps = [];
  let maxAtk = -1;
  const costs = [...byCost.keys()].sort((a, b) => a - b);
  for (const c of costs) {
    const r = byCost.get(c);
    if (r.atk > maxAtk) {
      bps.push(r);
      maxAtk = r.atk;
    }
  }
  return bps;
}

export function createSolver(breakpoints) {
  return function solve(budget) {
    let lo = 0;
    let hi = breakpoints.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (breakpoints[mid].cost <= budget) lo = mid;
      else hi = mid - 1;
    }
    return { best: breakpoints[lo], next: breakpoints[lo + 1] || null, idx: lo };
  };
}

export function lookupStep(steps, budget) {
  let lo = 0;
  let hi = steps.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (steps[mid].cost <= budget) lo = mid;
    else hi = mid - 1;
  }
  return steps[lo];
}

function makeStep(levels, cur) {
  return {
    cost: levels[cur[0]].cumCost + levels[cur[1]].cumCost + levels[cur[2]].cumCost,
    atk: levels[cur[0]].atk + levels[cur[1]].atk + levels[cur[2]].atk,
    lvs: [cur[0] + 1, cur[1] + 1, cur[2] + 1]
  };
}

export function buildHullData(levels = LEVELS) {
  const n = levels.length;
  const hull = [];
  for (let i = 0; i < n; i++) {
    const p = { lv: i, x: levels[i].cumCost, y: levels[i].atk };
    while (hull.length >= 2) {
      const a = hull[hull.length - 2];
      const b = hull[hull.length - 1];
      if ((b.y - a.y) * (p.x - b.x) <= (p.y - b.y) * (b.x - a.x)) hull.pop();
      else break;
    }
    hull.push(p);
  }

  const cur = [0, 0, 0];
  const steps = [makeStep(levels, cur)];
  const phases = [];

  for (let h = 1; h < hull.length; h++) {
    const prevLv = hull[h - 1].lv;
    const target = hull[h].lv;
    const startCost = steps[steps.length - 1].cost;
    const isEvenStep = target - prevLv === 1;

    for (let slot = 0; slot < 3; slot++) {
      while (cur[slot] < target) {
        cur[slot]++;
        steps.push(makeStep(levels, cur));
      }
    }

    const endStep = steps[steps.length - 1];
    if (isEvenStep && phases.length > 0 && phases[phases.length - 1].even) {
      const last = phases[phases.length - 1];
      last.endLv = target + 1;
      last.mode = 'Evenly (+1 at a time)';
      last.endCost = endStep.cost;
      last.endAtk = endStep.atk;
    } else {
      phases.push({
        startLv: prevLv + 1,
        endLv: target + 1,
        even: isEvenStep,
        mode: isEvenStep ? '+1 each' : `1 pet at a time (+${target - prevLv})`,
        startCost,
        endCost: endStep.cost,
        endAtk: endStep.atk
      });
    }
  }

  return { steps, phases };
}

export function buildBlock5k2Steps(levels = LEVELS) {
  const n = levels.length;
  const cur = [0, 0, 0];
  const steps = [makeStep(levels, cur)];
  const evenCap = Math.min(11, n - 1); // Lv. 12 is 0-indexed 11

  while (cur[2] < evenCap) {
    if (cur[2] < cur[1]) cur[2]++;
    else if (cur[1] < cur[0]) cur[1]++;
    else cur[0]++;
    steps.push(makeStep(levels, cur));
  }

  const milestones = [];
  for (let lv = 17; lv <= n; lv += 5) milestones.push(lv - 1);
  if (milestones.length === 0 || milestones[milestones.length - 1] !== n - 1) {
    milestones.push(n - 1);
  }
  for (const target of milestones) {
    for (let slot = 0; slot < 3; slot++) {
      while (cur[slot] < target) {
        cur[slot]++;
        steps.push(makeStep(levels, cur));
      }
    }
  }
  return steps;
}

export function buildEvenSteps(levels = LEVELS) {
  const n = levels.length;
  const cur = [0, 0, 0];
  const steps = [makeStep(levels, cur)];
  while (cur[0] < n - 1 || cur[1] < n - 1 || cur[2] < n - 1) {
    if (cur[2] < cur[1]) cur[2]++;
    else if (cur[1] < cur[0]) cur[1]++;
    else cur[0]++;
    steps.push(makeStep(levels, cur));
  }
  return steps;
}

// Level pets 1 & 2 evenly as high as possible, then spend leftover feed on pet 3 (p3 <= p2).
export function solveTwoFor(levels, budget) {
  let lo = 0;
  let hi = levels.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (levels[mid].cumCost * 2 <= budget) lo = mid;
    else hi = mid - 1;
  }
  let p1 = lo;
  const p2 = lo;
  if (p1 + 1 < levels.length && levels[p1 + 1].cumCost + levels[p2].cumCost <= budget) {
    p1++;
  }
  const cost12 = levels[p1].cumCost + levels[p2].cumCost;
  const rem = budget - cost12;
  lo = 0;
  hi = p2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (levels[mid].cumCost <= rem) lo = mid;
    else hi = mid - 1;
  }
  const p3 = lo;
  return {
    atk: levels[p1].atk + levels[p2].atk + levels[p3].atk,
    cost: cost12 + levels[p3].cumCost,
    lvs: [p1 + 1, p2 + 1, p3 + 1]
  };
}

// Max pet 1 first, then pet 2, then pet 3 with any remaining feed (p1 >= p2 >= p3).
export function solveSingleFor(levels, budget) {
  let lo = 0;
  let hi = levels.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (levels[mid].cumCost <= budget) lo = mid;
    else hi = mid - 1;
  }
  const p1 = lo;
  const rem1 = budget - levels[p1].cumCost;
  lo = 0;
  hi = p1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (levels[mid].cumCost <= rem1) lo = mid;
    else hi = mid - 1;
  }
  const p2 = lo;
  const rem2 = rem1 - levels[p2].cumCost;
  lo = 0;
  hi = p2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (levels[mid].cumCost <= rem2) lo = mid;
    else hi = mid - 1;
  }
  const p3 = lo;
  return {
    atk: levels[p1].atk + levels[p2].atk + levels[p3].atk,
    cost: levels[p1].cumCost + levels[p2].cumCost + levels[p3].cumCost,
    lvs: [p1 + 1, p2 + 1, p3 + 1]
  };
}

// Continuous piecewise-linear upper concave hull of Optimal (cost, atk).
// Dividing by this smooth ceiling avoids the artificial downward cliffs of ATK / OPT(b).
export function buildOptimalEnvelope(breakpoints, maxBudget) {
  const hull = [];
  for (const bp of breakpoints) {
    const p = { x: bp.cost, y: bp.atk };
    while (hull.length >= 2) {
      const a = hull[hull.length - 2];
      const b = hull[hull.length - 1];
      if ((b.y - a.y) * (p.x - b.x) <= (p.y - b.y) * (b.x - a.x)) hull.pop();
      else break;
    }
    hull.push(p);
  }

  const env = new Float64Array(maxBudget + 1);
  let h = 0;
  for (let b = 0; b <= maxBudget; b++) {
    while (h + 1 < hull.length - 1 && hull[h + 1].x <= b) h++;
    if (h + 1 >= hull.length) {
      env[b] = hull[hull.length - 1].y;
    } else {
      const a = hull[h];
      const c = hull[h + 1];
      env[b] = a.y + (c.y - a.y) * ((b - a.x) / (c.x - a.x));
    }
  }
  return env;
}

// Precompute exact per-budget optimum, prefix sums, and verified/estimated masks once
// so legend averages, smoothing, and dotted extrapolated segments run in O(1) per sample.
export function buildStrategyMetrics(
  breakpoints,
  strategies,
  maxBudget,
  verifiedMaxLv = VERIFIED_MAX_LV,
  levels = LEVELS
) {
  const optAtk = new Int32Array(maxBudget + 1);
  const optIsEst = new Uint8Array(maxBudget + 1);
  const optPrefAtk = new Float64Array(maxBudget + 2);
  let bpCursor = 0;
  for (let b = 0; b <= maxBudget; b++) {
    while (bpCursor + 1 < breakpoints.length && breakpoints[bpCursor + 1].cost <= b) bpCursor++;
    optAtk[b] = breakpoints[bpCursor].atk;
    optIsEst[b] = breakpoints[bpCursor].lvs[0] > verifiedMaxLv ? 1 : 0;
    optPrefAtk[b + 1] = optPrefAtk[b] + optAtk[b];
  }

  const optExactPts = breakpoints.map((bp) => {
    const cost = bp.cost;
    const atkAfter = bp.atk;
    const isEstAfter = optIsEst[cost] === 1;
    if (cost === 0) {
      return { cost, atkBefore: atkAfter, atkAfter, isEstBefore: isEstAfter, isEstAfter };
    }
    return {
      cost,
      atkBefore: optAtk[cost - 1],
      atkAfter,
      isEstBefore: optIsEst[cost - 1] === 1,
      isEstAfter
    };
  });

  const bpCostSet = new Set(breakpoints.map((bp) => bp.cost));
  const enriched = strategies.map((s) => {
    const pref = new Float64Array(maxBudget + 2);
    const prefAtk = new Float64Array(maxBudget + 2);
    const isEst = new Uint8Array(maxBudget + 1);
    const ownIsEst = new Uint8Array(maxBudget + 1);
    const relCostSet = new Set(bpCostSet);
    const absCostSet = new Set([0]);
    let evalAt;

    if (s.kind === 'single') {
      evalAt = (b) => solveSingleFor(levels, b);
      let p1 = 0;
      let p2 = 0;
      let p3 = 0;
      for (let b = 0; b <= maxBudget; b++) {
        if (p1 + 1 < levels.length && b >= levels[p1 + 1].cumCost) {
          p1++;
          p2 = 0;
          p3 = 0;
          relCostSet.add(b);
          absCostSet.add(b);
        }
        const rem1 = b - levels[p1].cumCost;
        while (p2 + 1 <= p1 && rem1 >= levels[p2 + 1].cumCost) {
          p2++;
          p3 = 0;
          relCostSet.add(b);
          absCostSet.add(b);
        }
        const rem2 = rem1 - levels[p2].cumCost;
        while (p3 + 1 <= p2 && rem2 >= levels[p3 + 1].cumCost) {
          p3++;
          relCostSet.add(b);
          absCostSet.add(b);
        }
        const atk = levels[p1].atk + levels[p2].atk + levels[p3].atk;
        const selfEst = p1 + 1 > verifiedMaxLv ? 1 : 0;
        pref[b + 1] = pref[b] + (atk / optAtk[b]) * 100;
        prefAtk[b + 1] = prefAtk[b] + atk;
        ownIsEst[b] = selfEst;
        isEst[b] = optIsEst[b] || selfEst;
      }
    } else if (s.kind === 'two') {
      evalAt = (b) => solveTwoFor(levels, b);
      let p1 = 0;
      let p2 = 0;
      let p3 = 0;
      for (let b = 0; b <= maxBudget; b++) {
        const nextP1 = p2 < p1 ? p1 : p1 + 1;
        const nextP2 = p2 < p1 ? p2 + 1 : p2;
        if (nextP1 < levels.length && levels[nextP1].cumCost + levels[nextP2].cumCost <= b) {
          p1 = nextP1;
          p2 = nextP2;
          p3 = 0;
          relCostSet.add(b);
          absCostSet.add(b);
        }
        const cost12 = levels[p1].cumCost + levels[p2].cumCost;
        while (p3 + 1 <= p2 && b - cost12 >= levels[p3 + 1].cumCost) {
          p3++;
          relCostSet.add(b);
          absCostSet.add(b);
        }
        const atk = levels[p1].atk + levels[p2].atk + levels[p3].atk;
        const selfEst = p1 + 1 > verifiedMaxLv ? 1 : 0;
        pref[b + 1] = pref[b] + (atk / optAtk[b]) * 100;
        prefAtk[b + 1] = prefAtk[b] + atk;
        ownIsEst[b] = selfEst;
        isEst[b] = optIsEst[b] || selfEst;
      }
    } else {
      evalAt = (b) => lookupStep(s.steps, b);
      for (const st of s.steps) {
        relCostSet.add(st.cost);
        absCostSet.add(st.cost);
      }
      let si = 0;
      for (let b = 0; b <= maxBudget; b++) {
        while (si + 1 < s.steps.length && s.steps[si + 1].cost <= b) si++;
        const st = s.steps[si];
        const selfEst = st.lvs[0] > verifiedMaxLv ? 1 : 0;
        pref[b + 1] = pref[b] + (st.atk / optAtk[b]) * 100;
        prefAtk[b + 1] = prefAtk[b] + st.atk;
        ownIsEst[b] = selfEst;
        isEst[b] = optIsEst[b] || selfEst;
      }
    }

    const avgPct = pref[maxBudget + 1] / (maxBudget + 1);
    const critCosts = [...relCostSet].sort((a, b) => a - b);
    const exactPts = critCosts.map((cost) => {
      const rAfter = evalAt(cost);
      const pctAfter = (rAfter.atk / optAtk[cost]) * 100;
      const isEstAfter = isEst[cost] === 1;
      if (cost === 0) {
        return { cost, pctBefore: pctAfter, pctAfter, isEstBefore: isEstAfter, isEstAfter };
      }
      const rBefore = evalAt(cost - 1);
      const pctBefore = (rBefore.atk / optAtk[cost - 1]) * 100;
      const isEstBefore = isEst[cost - 1] === 1;
      return { cost, pctBefore, pctAfter, isEstBefore, isEstAfter };
    });

    const absCritCosts = [...absCostSet].sort((a, b) => a - b);
    const absExactPts = absCritCosts.map((cost) => {
      const atkAfter = evalAt(cost).atk;
      const isEstAfter = ownIsEst[cost] === 1;
      if (cost === 0) {
        return { cost, atkBefore: atkAfter, atkAfter, isEstBefore: isEstAfter, isEstAfter };
      }
      return {
        cost,
        atkBefore: evalAt(cost - 1).atk,
        atkAfter,
        isEstBefore: ownIsEst[cost - 1] === 1,
        isEstAfter
      };
    });

    return { ...s, evalAt, pref, prefAtk, avgPct, isEst, ownIsEst, exactPts, absExactPts };
  });

  const optEnvelope = buildOptimalEnvelope(breakpoints, maxBudget);
  const optEnvPref = new Float64Array(maxBudget + 2);
  for (let b = 0; b <= maxBudget; b++) {
    optEnvPref[b + 1] = optEnvPref[b] + optEnvelope[b];
  }
  return { optAtk, optIsEst, optPrefAtk, optExactPts, optEnvelope, optEnvPref, strategies: enriched };
}

export const BREAKPOINTS = buildBreakpoints(LEVELS);
export const solve = createSolver(BREAKPOINTS);

export const { steps: HULL_STEPS, phases: HULL_PHASES } = buildHullData(LEVELS);
export const BLOCK5K2_STEPS = buildBlock5k2Steps(LEVELS);
export const EVEN_STEPS = buildEvenSteps(LEVELS);

export const solveEven = (budget) => lookupStep(EVEN_STEPS, budget);
export const solveTwo = (budget) => solveTwoFor(LEVELS, budget);
export const solveSingle = (budget) => solveSingleFor(LEVELS, budget);

const baseStrategies = [
  { id: 'hull', name: 'No-respec (Hull)', color: '#34d399', steps: HULL_STEPS, enabled: true },
  { id: 'b5k2', name: 'No-respec (5x+2)', color: '#38bdf8', steps: BLOCK5K2_STEPS, enabled: true },
  { id: 'even', name: 'Even split', color: '#fb923c', steps: EVEN_STEPS, enabled: true },
  { id: 'two', name: 'Two maxed', color: '#e879f9', kind: 'two', enabled: false },
  { id: 'single', name: 'Single maxed', color: '#fb7185', kind: 'single', enabled: false }
];

export const {
  optAtk: OPT_ATK,
  optIsEst: OPT_IS_EST,
  optPrefAtk: OPT_PREF_ATK,
  optExactPts: OPT_EXACT_PTS,
  optEnvelope: OPT_ENVELOPE,
  optEnvPref: OPT_ENV_PREF,
  strategies: STRATEGIES
} = buildStrategyMetrics(BREAKPOINTS, baseStrategies, MAX_BUDGET, VERIFIED_MAX_LV, LEVELS);
