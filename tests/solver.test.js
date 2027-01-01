import { describe, expect, test } from 'bun:test';
import {
  LEVELS,
  MAX_BUDGET,
  VERIFIED_LEVELS,
  VERIFIED_MAX_BUDGET,
  VERIFIED_MAX_LV,
  buildLevels
} from '../public/js/data.js';
import {
  BLOCK5K2_STEPS,
  BREAKPOINTS,
  EVEN_STEPS,
  HULL_PHASES,
  HULL_STEPS,
  OPT_ATK,
  OPT_ENVELOPE,
  OPT_PREF_ATK,
  STRATEGIES,
  buildBlock5k2Steps,
  buildBreakpoints,
  buildEvenSteps,
  buildHullData,
  buildStrategyMetrics,
  createSolver,
  solve,
  solveEven,
  solveSingle,
  solveTwo
} from '../public/js/solver.js';

function bruteForce(levels, budget) {
  const n = levels.length;
  let best = { atk: -1, cost: Infinity, spread: Infinity, lvs: [1, 1, 1] };
  for (let i = 0; i < n; i++) {
    const ci = levels[i].cumCost;
    if (ci > budget) break;
    const ai = levels[i].atk;
    for (let j = 0; j <= i; j++) {
      const cij = ci + levels[j].cumCost;
      if (cij > budget) break;
      const aij = ai + levels[j].atk;
      for (let k = 0; k <= j; k++) {
        const cost = cij + levels[k].cumCost;
        if (cost > budget) break;
        const atk = aij + levels[k].atk;
        const spread = i - k;
        if (
          atk > best.atk ||
          (atk === best.atk && (cost < best.cost || (cost === best.cost && spread < best.spread)))
        ) {
          best = { atk, cost, spread, lvs: [i + 1, j + 1, k + 1] };
        }
      }
    }
  }
  return best;
}

describe('data invariants and extrapolation', () => {
  test('VERIFIED_LEVELS covers verified Lv. 1..56 with strict 5:1 HP:ATK ratio', () => {
    expect(VERIFIED_MAX_LV).toBe(56);
    expect(VERIFIED_LEVELS.length).toBe(56);
    expect(VERIFIED_MAX_BUDGET).toBe(86475);
    expect(VERIFIED_LEVELS[0]).toEqual({
      lv: 1,
      atk: 30,
      hp: 150,
      nextCost: 1,
      cumCost: 0,
      estimated: false
    });
    expect(VERIFIED_LEVELS[55].cumCost).toBe(28825);
    for (const row of VERIFIED_LEVELS) {
      expect(row.hp).toBe(row.atk * 5);
      expect(row.estimated).toBe(false);
    }
  });

  test('LEVELS extends Lv. 57..80 cleanly and flags estimated rows', () => {
    expect(LEVELS.length).toBe(80);
    expect(MAX_BUDGET).toBe(364635);
    for (let i = 0; i < 56; i++) {
      expect(LEVELS[i].estimated).toBe(false);
      expect(LEVELS[i].atk).toBe(VERIFIED_LEVELS[i].atk);
      expect(LEVELS[i].cumCost).toBe(VERIFIED_LEVELS[i].cumCost);
    }
    for (let i = 56; i < 80; i++) {
      expect(LEVELS[i].estimated).toBe(true);
      expect(LEVELS[i].hp).toBe(LEVELS[i].atk * 5);
      expect(LEVELS[i].atk).toBeGreaterThan(LEVELS[i - 1].atk);
      expect(LEVELS[i].nextCost).toBeGreaterThan(LEVELS[i - 1].nextCost);
    }
    // Lv. 57..60 remain inside the verified Lv. 56 block (+570 ATK/lv, +110 cost/lv)
    for (let lv = 57; lv <= 60; lv++) {
      expect(LEVELS[lv - 1].atk - LEVELS[lv - 2].atk).toBe(570);
      expect(LEVELS[lv - 1].nextCost - LEVELS[lv - 2].nextCost).toBe(110);
    }
    // Exact 10-level cost slopes: +160 for 61..70, +220 for 71..80
    expect(LEVELS[60].nextCost - LEVELS[59].nextCost).toBe(160);
    expect(LEVELS[70].nextCost - LEVELS[69].nextCost).toBe(220);
  });
});

describe('breakpoints and solver', () => {
  test('verified Lv. 1..56 breakpoints match 719 strictly increasing entries (613 uneven, 106 even)', () => {
    const vBps = buildBreakpoints(VERIFIED_LEVELS);
    const vEven = buildEvenSteps(VERIFIED_LEVELS);
    const vSolve = createSolver(vBps);
    expect(vBps.length).toBe(719);
    expect(vBps[0]).toMatchObject({ cost: 0, atk: 90, lvs: [1, 1, 1] });
    expect(vBps[718]).toMatchObject({ cost: 86475, atk: 24102, lvs: [56, 56, 56] });

    let uneven = 0;
    for (let i = 0; i < vBps.length; i++) {
      const bp = vBps[i];
      if (i > 0) {
        expect(bp.cost).toBeGreaterThan(vBps[i - 1].cost);
        expect(bp.atk).toBeGreaterThan(vBps[i - 1].atk);
      }
      const ev = vEven.findLast((s) => s.cost <= bp.cost);
      const beatsEven = bp.atk > ev.atk;
      expect(bp.spread > 1).toBe(beatsEven);
      if (bp.spread > 1) uneven++;
    }
    expect(uneven).toBe(613);
    expect(vBps.length - uneven).toBe(106);

    expect(vSolve(9045).best.lvs).toEqual([33, 28, 28]);
    expect(vSolve(9044).next.lvs).toEqual([33, 28, 28]);
  });

  test('extended solve() matches brute force across verified and extrapolated budgets', () => {
    expect(BREAKPOINTS.length).toBeGreaterThan(719);
    expect(BREAKPOINTS[BREAKPOINTS.length - 1]).toMatchObject({ cost: MAX_BUDGET, lvs: [80, 80, 80] });

    const sampleBudgets = [0, 9044, 9045, 30756, 46785, 56975, 86475, 150000, 243090, MAX_BUDGET, MAX_BUDGET + 5000];
    for (const b of sampleBudgets) {
      const got = solve(b);
      const exp = bruteForce(LEVELS, b);
      expect(got.best.atk).toBe(exp.atk);
      expect(got.best.cost).toBe(exp.cost);
      expect(got.best.lvs).toEqual(exp.lvs);
      expect(got.next).toBe(BREAKPOINTS[got.idx + 1] || null);
    }
  });
});

describe('strategies and metrics', () => {
  test('step tables have expected lengths and strict monotonicity', () => {
    const cases = [
      [HULL_STEPS, 238],
      [BLOCK5K2_STEPS, 238],
      [EVEN_STEPS, 238]
    ];
    for (const [steps, expectedLen] of cases) {
      expect(steps.length).toBe(expectedLen);
      for (let i = 1; i < steps.length; i++) {
        expect(steps[i].cost).toBeGreaterThan(steps[i - 1].cost);
        expect(steps[i].atk).toBeGreaterThan(steps[i - 1].atk);
      }
    }
  });

  test('Two maxed levels pets 1 & 2 evenly and spends leftover feed on pet 3', () => {
    expect(solveTwo(0).lvs).toEqual([1, 1, 1]);
    expect(solveTwo(30756).lvs).toEqual([48, 47, 9]);
    expect(solveTwo(MAX_BUDGET).lvs).toEqual([80, 80, 80]);

    const two = STRATEGIES.find((s) => s.id === 'two');
    const samples = [0, 1, 50, 1000, 9045, 30670, 30756, 56975, 86475, 150000, 243090, MAX_BUDGET];
    for (const b of samples) {
      const r = solveTwo(b);
      expect(r.lvs[0] - r.lvs[1]).toBeGreaterThanOrEqual(0);
      expect(r.lvs[0] - r.lvs[1]).toBeLessThanOrEqual(1);
      expect(r.lvs[2]).toBeLessThanOrEqual(r.lvs[1]);
      expect(r.cost).toBeLessThanOrEqual(b);
      const prefPct = two.pref[b + 1] - two.pref[b];
      const expPct = (r.atk / solve(b).best.atk) * 100;
      expect(prefPct).toBeCloseTo(expPct, 6);
    }
  });

  test('Single maxed cascades leftover feed to pet 2 then pet 3', () => {
    expect(solveSingle(0).lvs).toEqual([1, 1, 1]);
    expect(solveSingle(28825).lvs).toEqual([56, 1, 1]);
    expect(solveSingle(30756).lvs).toEqual([56, 26, 3]);
    expect(solveSingle(30915).lvs).toEqual([57, 1, 1]);
    expect(solveSingle(MAX_BUDGET).lvs).toEqual([80, 80, 80]);

    const single = STRATEGIES.find((s) => s.id === 'single');
    const samples = [0, 1, 50, 1000, 28825, 30756, 30915, 31000, 56975, 86475, 150000, 243090, 300000, MAX_BUDGET];
    for (const b of samples) {
      const r = solveSingle(b);
      expect(r.lvs[0]).toBeGreaterThanOrEqual(r.lvs[1]);
      expect(r.lvs[1]).toBeGreaterThanOrEqual(r.lvs[2]);
      expect(r.cost).toBeLessThanOrEqual(b);
      expect(single.prefAtk[b + 1] - single.prefAtk[b]).toBe(r.atk);
      expect(single.pref[b + 1] - single.pref[b]).toBeCloseTo((r.atk / solve(b).best.atk) * 100, 6);
    }
  });

  test('STRATEGIES includes all 5 strategies with verified-range averages', () => {
    const byId = Object.fromEntries(STRATEGIES.map((s) => [s.id, s]));
    expect(STRATEGIES.map((s) => s.id)).toEqual(['hull', 'b5k2', 'even', 'two', 'single']);
    expect(byId.hull.enabled).toBe(true);
    expect(byId.b5k2.enabled).toBe(true);
    expect(byId.b5k2.name).toBe('No-respec (5x+2)');
    expect(byId.even.enabled).toBe(true);
    expect(byId.two.enabled).toBe(false);
    expect(byId.single.enabled).toBe(false);
    const verAvg = (s) => (s.pref[VERIFIED_MAX_BUDGET + 1] - s.pref[0]) / (VERIFIED_MAX_BUDGET + 1);
    expect(verAvg(byId.hull)).toBeGreaterThan(verAvg(byId.b5k2));
    expect(verAvg(byId.b5k2)).toBeGreaterThan(verAvg(byId.even));
    expect(verAvg(byId.even)).toBeGreaterThan(verAvg(byId.two));
    expect(verAvg(byId.two)).toBeGreaterThan(verAvg(byId.single));
    expect(verAvg(byId.hull)).toBeCloseTo(99.00, 1);
    expect(verAvg(byId.b5k2)).toBeCloseTo(98.93, 1);
    expect(verAvg(byId.even)).toBeCloseTo(98.63, 1);
    expect(verAvg(byId.two)).toBeGreaterThan(verAvg(byId.single));
    expect(verAvg(byId.two)).toBeLessThan(verAvg(byId.even));
    expect(verAvg(byId.single)).toBeGreaterThan(90);

    // At 55,785 feed, Even split is 50/50/50 (verified) while Optimal uses Lv. 57+ (estimated)
    expect(byId.even.ownIsEst[55785]).toBe(0);
    expect(byId.even.isEst[55785]).toBe(1);
    expect(OPT_PREF_ATK[30757] - OPT_PREF_ATK[30756]).toBe(OPT_ATK[30756]);
    expect(byId.even.prefAtk[30757] - byId.even.prefAtk[30756]).toBe(solveEven(30756).atk);

    // Smooth upper concave hull envelope always bounds OPT_ATK from above
    expect(OPT_ENVELOPE[0]).toBe(90);
    expect(OPT_ENVELOPE[MAX_BUDGET]).toBe(OPT_ATK[MAX_BUDGET]);
    for (let b = 0; b <= MAX_BUDGET; b += 17) {
      expect(OPT_ENVELOPE[b]).toBeGreaterThanOrEqual(OPT_ATK[b]);
      expect(OPT_ATK[b] / OPT_ENVELOPE[b]).toBeGreaterThanOrEqual(0.94);
    }
  });

  test('HULL_PHASES ends at Lv. 80 / MAX_BUDGET with clear phase labels', () => {
    const last = HULL_PHASES[HULL_PHASES.length - 1];
    expect(last.endLv).toBe(80);
    expect(last.endCost).toBe(MAX_BUDGET);
    expect(HULL_PHASES.find((p) => p.startLv === 1 && p.endLv === 4)?.mode).toBe('Evenly (+1 at a time)');
    expect(HULL_PHASES.find((p) => p.startLv === 22 && p.endLv === 23)?.mode).toBe('+1 each');
    expect(HULL_PHASES.find((p) => p.startLv === 12 && p.endLv === 22)?.mode).toBe('1 pet at a time (+10)');
  });

  test('pure functions operate on a synthetic 8-level curve without hardcoded caps', () => {
    const synthRaw = [
      [10, 1], [12, 2], [14, 4], [16, 6],
      [18, 9], [25, 12], [32, 16], [39, 20]
    ];
    const synthLevels = buildLevels(synthRaw, 6);
    const synthMax = synthLevels[synthLevels.length - 1].cumCost * 3;
    const synthBps = buildBreakpoints(synthLevels);
    const { steps: hullSteps, phases } = buildHullData(synthLevels);
    const b5k2Steps = buildBlock5k2Steps(synthLevels);
    const evenSteps = buildEvenSteps(synthLevels);

    expect(synthLevels[5].estimated).toBe(false);
    expect(synthLevels[6].estimated).toBe(true);
    expect(hullSteps.length).toBe(22);
    expect(b5k2Steps.length).toBe(22);
    expect(evenSteps.length).toBe(22);
    expect(phases[phases.length - 1].endLv).toBe(8);

    const { strategies } = buildStrategyMetrics(
      synthBps,
      [
        { id: 'hull', name: 'Hull', color: '#4ade80', steps: hullSteps, enabled: true },
        { id: 'two', name: 'Two', color: '#c084fc', kind: 'two', enabled: true },
        { id: 'single', name: 'Single', color: '#f87171', kind: 'single', enabled: true }
      ],
      synthMax,
      6,
      synthLevels
    );
    expect(strategies[0].avgPct).toBeGreaterThan(95);
    expect(strategies[1].avgPct).toBeGreaterThan(70);
    expect(strategies[1].isEst[synthMax]).toBe(1);
    expect(strategies[2].avgPct).toBeGreaterThan(70);
    expect(strategies[2].isEst[synthMax]).toBe(1);
  });
});
