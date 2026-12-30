import { describe, expect, test } from 'bun:test';
import { LEVELS, MAX_BUDGET, buildLevels } from '../public/js/data.js';
import {
  BLOCK5K2_STEPS,
  BREAKPOINTS,
  EVEN_STEPS,
  HULL_PHASES,
  HULL_STEPS,
  SINGLE_STEPS,
  STRATEGIES,
  buildBlock5k2Steps,
  buildBreakpoints,
  buildEvenSteps,
  buildHullData,
  buildSingleSteps,
  buildStrategyMetrics,
  createSolver,
  solve,
  solveEven,
  solveSingle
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

describe('data invariants', () => {
  test('LEVELS covers verified Lv. 1..56 with strict 5:1 HP:ATK ratio', () => {
    expect(LEVELS.length).toBe(56);
    expect(MAX_BUDGET).toBe(86475);
    expect(LEVELS[0]).toEqual({ lv: 1, atk: 30, hp: 150, nextCost: 1, cumCost: 0 });
    expect(LEVELS[55].cumCost).toBe(28825);
    for (const row of LEVELS) {
      expect(row.hp).toBe(row.atk * 5);
    }
  });
});

describe('breakpoints and solver', () => {
  test('BREAKPOINTS has 719 strictly increasing entries (613 uneven, 106 even)', () => {
    expect(BREAKPOINTS.length).toBe(719);
    expect(BREAKPOINTS[0]).toMatchObject({ cost: 0, atk: 90, lvs: [1, 1, 1] });
    expect(BREAKPOINTS[718]).toMatchObject({ cost: 86475, atk: 24102, lvs: [56, 56, 56] });

    let uneven = 0;
    for (let i = 0; i < BREAKPOINTS.length; i++) {
      const bp = BREAKPOINTS[i];
      if (i > 0) {
        expect(bp.cost).toBeGreaterThan(BREAKPOINTS[i - 1].cost);
        expect(bp.atk).toBeGreaterThan(BREAKPOINTS[i - 1].atk);
      }
      const beatsEven = bp.atk > solveEven(bp.cost).atk;
      expect(bp.spread > 1).toBe(beatsEven);
      if (bp.spread > 1) uneven++;
    }
    expect(uneven).toBe(613);
    expect(BREAKPOINTS.length - uneven).toBe(106);
  });

  test('solve() matches exhaustive brute force across all breakpoints and neighbors', () => {
    const budgets = new Set([0, 30756, MAX_BUDGET + 5000]);
    for (const bp of BREAKPOINTS) {
      budgets.add(bp.cost);
      if (bp.cost > 0) budgets.add(bp.cost - 1);
    }

    for (const b of budgets) {
      const got = solve(b);
      const exp = bruteForce(LEVELS, b);
      expect(got.best.atk).toBe(exp.atk);
      expect(got.best.cost).toBe(exp.cost);
      expect(got.best.lvs).toEqual(exp.lvs);
      expect(got.next).toBe(BREAKPOINTS[got.idx + 1] || null);
    }
  });

  test('solve() applies spread tie-break consistently for best and next at 9,045', () => {
    expect(solve(9045).best.lvs).toEqual([33, 28, 28]);
    expect(solve(9044).next.lvs).toEqual([33, 28, 28]);
  });
});

describe('zero-respec strategies and metrics', () => {
  test('step tables have expected lengths and strict monotonicity', () => {
    const cases = [
      [HULL_STEPS, 166],
      [BLOCK5K2_STEPS, 166],
      [EVEN_STEPS, 166],
      [SINGLE_STEPS, 56]
    ];
    for (const [steps, expectedLen] of cases) {
      expect(steps.length).toBe(expectedLen);
      for (let i = 1; i < steps.length; i++) {
        expect(steps[i].cost).toBeGreaterThan(steps[i - 1].cost);
        expect(steps[i].atk).toBeGreaterThan(steps[i - 1].atk);
      }
    }
  });

  test('strategy average % of optimal matches verified DP results', () => {
    const byId = Object.fromEntries(STRATEGIES.map((s) => [s.id, s]));
    expect(byId.hull.avgPct).toBeCloseTo(99.170, 2);
    expect(byId.b5k2.avgPct).toBeCloseTo(99.080, 2);
    expect(byId.even.avgPct).toBeCloseTo(98.804, 2);
    expect(byId.single.avgPct).toBeCloseTo(63.207, 2);
  });

  test('HULL_PHASES ends at Lv. 56 / 86,475 feed / 24,102 ATK', () => {
    const last = HULL_PHASES[HULL_PHASES.length - 1];
    expect(last.endLv).toBe(56);
    expect(last.endCost).toBe(86475);
    expect(last.endAtk).toBe(24102);
  });

  test('solveSingle matches direct level cap lookup', () => {
    expect(solveSingle(0).lvs).toEqual([1, 1, 1]);
    expect(solveSingle(LEVELS[55].cumCost).lvs).toEqual([56, 1, 1]);
    expect(solveSingle(MAX_BUDGET).lvs).toEqual([56, 1, 1]);
  });

  test('pure functions operate on a synthetic 8-level curve without hardcoded Lv. 56 assumptions', () => {
    const synthRaw = [
      [10, 1], [12, 2], [14, 4], [16, 6],
      [18, 9], [25, 12], [32, 16], [39, 20]
    ];
    const synthLevels = buildLevels(synthRaw);
    const synthMax = synthLevels[synthLevels.length - 1].cumCost * 3;
    const synthBps = buildBreakpoints(synthLevels);
    const synthSolve = createSolver(synthBps);
    const { steps: hullSteps, phases } = buildHullData(synthLevels);
    const b5k2Steps = buildBlock5k2Steps(synthLevels);
    const evenSteps = buildEvenSteps(synthLevels);
    const singleSteps = buildSingleSteps(synthLevels);

    expect(synthBps[0].cost).toBe(0);
    expect(synthBps[synthBps.length - 1].lvs).toEqual([8, 8, 8]);
    expect(hullSteps.length).toBe(22);
    expect(b5k2Steps.length).toBe(22);
    expect(evenSteps.length).toBe(22);
    expect(singleSteps.length).toBe(8);
    expect(phases[phases.length - 1].endLv).toBe(8);

    const { strategies } = buildStrategyMetrics(
      synthBps,
      [{ id: 'hull', name: 'Hull', color: '#4ade80', steps: hullSteps, enabled: true }],
      synthMax
    );
    expect(strategies[0].avgPct).toBeGreaterThan(95);
    expect(strategies[0].avgPct).toBeLessThanOrEqual(100);

    for (const bp of synthBps) {
      const exp = bruteForce(synthLevels, bp.cost);
      expect(synthSolve(bp.cost).best.lvs).toEqual(exp.lvs);
    }
  });
});
