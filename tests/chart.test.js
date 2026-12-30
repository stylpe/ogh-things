import { describe, expect, test } from 'bun:test';
import { MAX_BUDGET, VERIFIED_MAX_BUDGET, VERIFIED_MAX_LV } from '../public/js/data.js';
import { OPT_ATK, OPT_EXACT_PTS, OPT_IS_EST, OPT_PREF_ATK, STRATEGIES, fmt, solve } from '../public/js/solver.js';
import { computeNiceTicks, createChart, fmtFeedShort } from '../public/js/chart.js';

function makeMockEl(id, extra = {}) {
  const listeners = new Map();
  const classes = new Set();
  const children = [];
  return {
    id,
    innerHTML: '',
    textContent: '',
    hidden: false,
    className: '',
    style: {},
    clientWidth: 720,
    clientHeight: 270,
    offsetWidth: 260,
    width: 0,
    height: 0,
    children,
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      toggle: (c, f) => (f === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : f ? classes.add(c) : classes.delete(c)),
      contains: (c) => classes.has(c)
    },
    appendChild: (ch) => children.push(ch),
    addEventListener: (ev, fn) => {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(fn);
    },
    dispatch: (ev, payload = {}) => {
      for (const fn of (listeners.get(ev) || [])) fn(payload);
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 720, height: 270 }),
    ...extra
  };
}

function makeMockCanvas() {
  const badCoords = [];
  const dashCalls = [];
  let calls = 0;
  const check = (name, ...vals) => {
    for (const v of vals) {
      if (typeof v !== 'number' || !Number.isFinite(v)) badCoords.push({ name, vals });
    }
  };
  const ctx = {
    setTransform: (...a) => { calls++; check('setTransform', ...a); },
    clearRect: (...a) => { calls++; check('clearRect', ...a); },
    beginPath: () => { calls++; },
    moveTo: (x, y) => { calls++; check('moveTo', x, y); },
    lineTo: (x, y) => { calls++; check('lineTo', x, y); },
    stroke: () => { calls++; },
    fill: () => { calls++; },
    rect: (x, y, w, h) => { calls++; check('rect', x, y, w, h); },
    fillRect: (x, y, w, h) => { calls++; check('fillRect', x, y, w, h); },
    strokeRect: (x, y, w, h) => { calls++; check('strokeRect', x, y, w, h); },
    arc: (x, y, r, s, e) => { calls++; check('arc', x, y, r, s, e); },
    fillText: (_t, x, y) => { calls++; check('fillText', x, y); },
    setLineDash: (pattern) => { dashCalls.push(pattern); },
    save: () => {},
    restore: () => {},
    clip: () => {}
  };
  const canvas = makeMockEl('strat-chart', {
    getContext: (type) => (type === '2d' ? ctx : null)
  });
  return { canvas, badCoords, dashCalls, getCalls: () => calls };
}

describe('chart helpers', () => {
  test('fmtFeedShort formats small and k-scale feed values', () => {
    expect(fmtFeedShort(0)).toBe('0');
    expect(fmtFeedShort(450)).toBe('450');
    expect(fmtFeedShort(1000)).toBe('1k');
    expect(fmtFeedShort(12500)).toBe('12.5k');
    expect(fmtFeedShort(80000)).toBe('80k');
  });

  test('computeNiceTicks returns ascending ticks in range for linear and log modes', () => {
    const lin = computeNiceTicks(0, MAX_BUDGET, false, MAX_BUDGET);
    expect(lin.length).toBeGreaterThanOrEqual(3);
    expect(lin[0]).toBeGreaterThanOrEqual(0);
    expect(lin[lin.length - 1]).toBeLessThanOrEqual(MAX_BUDGET);

    const log = computeNiceTicks(1000, 30000, true, MAX_BUDGET);
    expect(log).toEqual([1000, 3000, 10000, 30000]);
  });
});

describe('createChart rendering and interaction', () => {
  test('draws without NaN/Infinity and uses dotted lines for extrapolated segments', () => {
    const { canvas, badCoords, dashCalls, getCalls } = makeMockCanvas();
    const wrap = makeMockEl('chart-wrap');
    const fakeDoc = { createElement: (tag) => makeMockEl(tag), createTextNode: (t) => t };
    const legend = makeMockEl('chart-legend', { ownerDocument: fakeDoc });
    const tooltip = makeMockEl('chart-tooltip');
    const titleEl = makeMockEl('chart-title');
    const btnAbs = makeMockEl('btn-abs');
    const btnRel = makeMockEl('btn-rel');
    const btnSmooth = makeMockEl('btn-smooth');
    const btnExact = makeMockEl('btn-exact');
    const btnFullRange = makeMockEl('btn-full-range');
    const strategies = STRATEGIES.map((s) => ({ ...s }));

    const chart = createChart({
      canvas,
      wrap,
      legend,
      tooltip,
      titleEl,
      btnAbs,
      btnRel,
      btnSmooth,
      btnExact,
      btnLog: makeMockEl('btn-log'),
      btnFullRange,
      btnResetZoom: makeMockEl('btn-reset-zoom'),
      strategies,
      optAtk: OPT_ATK,
      optIsEst: OPT_IS_EST,
      optPrefAtk: OPT_PREF_ATK,
      optExactPts: OPT_EXACT_PTS,
      maxBudget: MAX_BUDGET,
      verifiedMaxBudget: VERIFIED_MAX_BUDGET,
      verifiedMaxLv: VERIFIED_MAX_LV,
      solve,
      fmt,
      win: { devicePixelRatio: 2, addEventListener: () => {} },
      ResizeObserverCtor: undefined
    });

    // Defaults to Absolute + Exact
    expect(chart.state.relative).toBe(false);
    expect(chart.state.smooth).toBe(false);
    expect(titleEl.textContent).toBe('Total ATK vs. Pet Feed');
    // Optimal legend pill + 5 strategy legend pills
    expect(legend.children.length).toBe(6);
    expect(legend.children[0].hidden).toBe(false);

    chart.setBudget(30756);

    const combos = [
      { relative: false, smooth: false, logX: false, xMin: 0, xMax: VERIFIED_MAX_BUDGET, none: false },
      { relative: false, smooth: true, logX: false, xMin: 0, xMax: VERIFIED_MAX_BUDGET, none: false },
      { relative: false, smooth: false, logX: true, xMin: 1000, xMax: 150000, none: false },
      { relative: false, smooth: true, logX: false, xMin: 0, xMax: MAX_BUDGET, none: false },
      { relative: true, smooth: false, logX: false, xMin: 0, xMax: VERIFIED_MAX_BUDGET, none: false },
      { relative: true, smooth: true, logX: false, xMin: 0, xMax: VERIFIED_MAX_BUDGET, none: false },
      { relative: true, smooth: false, logX: true, xMin: 0, xMax: MAX_BUDGET, none: false },
      { relative: true, smooth: true, logX: false, xMin: 0, xMax: VERIFIED_MAX_BUDGET, none: true }
    ];

    for (const c of combos) {
      chart.state.relative = c.relative;
      chart.state.smooth = c.smooth;
      chart.state.logX = c.logX;
      chart.state.xMin = c.xMin;
      chart.state.xMax = c.xMax;
      chart.state.hoverBudget = Math.floor((c.xMin + c.xMax) / 2);
      for (const s of strategies) s.enabled = !c.none;
      chart.updateTooltip(chart.state.hoverBudget);
      chart.draw();
    }

    expect(getCalls()).toBeGreaterThan(1000);
    expect(badCoords).toEqual([]);
    expect(dashCalls.some((p) => Array.isArray(p) && p[0] === 3 && p[1] === 4)).toBe(true);
    expect(tooltip.innerHTML).toContain('No strategies visible.');

    // Legend toggle re-enables first strategy (index 1, after Optimal at index 0)
    legend.children[1].dispatch('click');
    expect(strategies[0].enabled).toBe(true);
    expect(tooltip.innerHTML).toContain('No-respec (Hull)');

    // Mode toggle buttons update state, title, and Optimal pill visibility
    btnRel.dispatch('click');
    expect(chart.state.relative).toBe(true);
    expect(titleEl.textContent).toContain('Relative');
    expect(legend.children[0].hidden).toBe(true);
    btnAbs.dispatch('click');
    expect(chart.state.relative).toBe(false);
    expect(titleEl.textContent).toBe('Total ATK vs. Pet Feed');
    expect(legend.children[0].hidden).toBe(false);

    // Range toggle switches between verified cap and full Lv. 80 range
    btnFullRange.dispatch('click');
    expect(chart.state.fullRange).toBe(true);
    expect(chart.state.xMax).toBe(MAX_BUDGET);
    btnFullRange.dispatch('click');
    expect(chart.state.fullRange).toBe(false);
    expect(chart.state.xMax).toBe(VERIFIED_MAX_BUDGET);
  });
});
