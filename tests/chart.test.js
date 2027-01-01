import { describe, expect, test } from 'bun:test';
import { MAX_BUDGET, VERIFIED_MAX_BUDGET, VERIFIED_MAX_LV } from '../public/js/data.js';
import {
  OPT_ATK,
  OPT_ENVELOPE,
  OPT_ENV_PREF,
  OPT_EXACT_PTS,
  OPT_IS_EST,
  OPT_PREF_ATK,
  STRATEGIES,
  fmt,
  solve
} from '../public/js/solver.js';
import { PLOT_PAD, computeHeadToHead, computeNiceTicks, createChart, fmtFeedShort } from '../public/js/chart.js';

function makeMockEl(id, extra = {}) {
  const listeners = new Map();
  const classes = new Set();
  const children = [];
  return {
    id,
    value: '',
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

function makeMockCanvas(label = 'main') {
  const badCoords = [];
  const dashCalls = [];
  const outOfBounds = [];
  const texts = [];
  const arcs = [];
  let lineToCount = 0;
  let clipBox = null;
  let lastRect = null;
  let currentMode = '';
  let calls = 0;
  const check = (name, ...vals) => {
    for (const v of vals) {
      if (typeof v !== 'number' || !Number.isFinite(v)) badCoords.push({ name, vals });
    }
  };
  const checkClipY = (y) => {
    if (clipBox && (y < clipBox.top - 0.5 || y > clipBox.bottom + 0.5)) {
      outOfBounds.push({ label, mode: currentMode, y, top: clipBox.top, bottom: clipBox.bottom });
    }
  };
  const ctx = {
    setTransform: (...a) => { calls++; check('setTransform', ...a); },
    clearRect: (...a) => { calls++; check('clearRect', ...a); },
    translate: (...a) => { calls++; check('translate', ...a); },
    rotate: (a) => { calls++; check('rotate', a); },
    beginPath: () => { calls++; },
    closePath: () => { calls++; },
    moveTo: (x, y) => { calls++; check('moveTo', x, y); checkClipY(y); },
    lineTo: (x, y) => { calls++; lineToCount++; check('lineTo', x, y); checkClipY(y); },
    stroke: () => { calls++; },
    fill: () => { calls++; },
    rect: (x, y, w, h) => { calls++; check('rect', x, y, w, h); lastRect = { x, y, w, h }; },
    fillRect: (x, y, w, h) => { calls++; check('fillRect', x, y, w, h); },
    strokeRect: (x, y, w, h) => { calls++; check('strokeRect', x, y, w, h); },
    arc: (x, y, r, s, e) => { calls++; check('arc', x, y, r, s, e); arcs.push({ x, y, r }); },
    fillText: (t, x, y) => { calls++; check('fillText', x, y); texts.push(t); },
    setLineDash: (pattern) => { dashCalls.push(pattern); },
    save: () => {},
    restore: () => { clipBox = null; },
    clip: () => {
      if (lastRect) clipBox = { top: lastRect.y, bottom: lastRect.y + lastRect.h };
    }
  };
  const canvas = makeMockEl('strat-chart', {
    getContext: (type) => (type === '2d' ? ctx : null)
  });
  return {
    canvas,
    badCoords,
    dashCalls,
    outOfBounds,
    texts,
    arcs,
    setMode: (m) => { currentMode = m; },
    getCalls: () => calls,
    getLineToCount: () => lineToCount,
    resetLineToCount: () => { lineToCount = 0; }
  };
}

describe('chart helpers', () => {
  test('fmtFeedShort formats small, k-scale, and fine zoomed feed values', () => {
    expect(fmtFeedShort(0)).toBe('0');
    expect(fmtFeedShort(450)).toBe('450');
    expect(fmtFeedShort(1000)).toBe('1k');
    expect(fmtFeedShort(12500)).toBe('12.5k');
    expect(fmtFeedShort(30050)).toBe('30,050');
    expect(fmtFeedShort(30500)).toBe('30.5k');
    expect(fmtFeedShort(80000)).toBe('80k');
  });

  test('computeNiceTicks returns dynamic ascending ticks in range for linear and log modes', () => {
    const lin = computeNiceTicks(0, MAX_BUDGET, false, MAX_BUDGET);
    expect(lin.length).toBeGreaterThanOrEqual(3);
    expect(lin[0]).toBeGreaterThanOrEqual(0);
    expect(lin[lin.length - 1]).toBeLessThanOrEqual(MAX_BUDGET);

    const logWide = computeNiceTicks(0, VERIFIED_MAX_BUDGET, true, MAX_BUDGET);
    expect(logWide[0]).toBe(0);
    expect(logWide).toContain(1000);
    expect(logWide).toContain(10000);
    expect(logWide).toContain(30000);
    expect(logWide[logWide.length - 1]).toBeLessThanOrEqual(VERIFIED_MAX_BUDGET);

    const logMed = computeNiceTicks(1000, 30000, true, MAX_BUDGET);
    expect(logMed).toEqual([1000, 2000, 3000, 5000, 10000, 20000, 30000]);

    const logNear = computeNiceTicks(24605, 36907, true, MAX_BUDGET);
    expect(logNear.length).toBeGreaterThanOrEqual(5);
    expect(logNear[0]).toBeGreaterThanOrEqual(24605);
    expect(logNear[logNear.length - 1]).toBeLessThanOrEqual(36907);

    const logTight = computeNiceTicks(30000, 30400, true, MAX_BUDGET);
    expect(logTight.length).toBeGreaterThanOrEqual(4);
    const tightLabels = logTight.map(fmtFeedShort);
    expect(new Set(tightLabels).size).toBe(tightLabels.length);
  });

  test('computeHeadToHead uses inclusive ties and matches real verified vs extrapolated crossover', () => {
    const empty = computeHeadToHead([], 3);
    expect(empty.count).toBe(0);
    expect(empty.byId.size).toBe(0);

    // b=0: [10, 10, 10] -> ranks [1,1,1], lead [100,100,100]
    // b=1: [20, 20, 10] -> ranks [1,1,3], lead [100,100,0]
    // b=2: [20, 30, 10] -> ranks [2,1,3], lead [0,100,0]
    const mk = (id, vals) => {
      const prefAtk = new Float64Array(vals.length + 1);
      for (let i = 0; i < vals.length; i++) prefAtk[i + 1] = prefAtk[i] + vals[i];
      const absExactPts = vals.map((v, i) => (i > 0 && v !== vals[i - 1] ? { cost: i } : null)).filter(Boolean);
      return { id, prefAtk, ownIsEst: new Uint8Array(vals.length), absExactPts };
    };
    const syn = computeHeadToHead([mk('a', [10, 20, 20]), mk('b', [10, 20, 30]), mk('c', [10, 10, 10])], 2);
    expect([...syn.byId.get('a').rankArr]).toEqual([1, 1, 2]);
    expect([...syn.byId.get('b').rankArr]).toEqual([1, 1, 1]);
    expect([...syn.byId.get('c').rankArr]).toEqual([1, 3, 3]);
    expect(syn.byId.get('a').leadPref[3]).toBe(200);
    expect(syn.byId.get('b').leadPref[3]).toBe(300);
    expect(syn.byId.get('c').leadPref[3]).toBe(100);

    // Real default-enabled 3 strategies (hull, b5k2, even):
    // Hull leads verified 0..86,475; 5x+2 overtakes Hull over extrapolated 86,476..364,635
    const top3 = STRATEGIES.filter((s) => s.enabled);
    const real = computeHeadToHead(top3, MAX_BUDGET);
    const h = real.byId.get('hull');
    const k = real.byId.get('b5k2');
    const vCount = VERIFIED_MAX_BUDGET + 1;
    const eStart = VERIFIED_MAX_BUDGET + 1;
    const eCount = MAX_BUDGET - VERIFIED_MAX_BUDGET;

    expect(h.leadPref[vCount] / vCount).toBeGreaterThan(k.leadPref[vCount] / vCount);
    expect(h.rankPref[vCount] / vCount).toBeLessThan(k.rankPref[vCount] / vCount);
    expect((k.leadPref[MAX_BUDGET + 1] - k.leadPref[eStart]) / eCount)
      .toBeGreaterThan((h.leadPref[MAX_BUDGET + 1] - h.leadPref[eStart]) / eCount);
    expect((k.rankPref[MAX_BUDGET + 1] - k.rankPref[eStart]) / eCount)
      .toBeLessThan((h.rankPref[MAX_BUDGET + 1] - h.rankPref[eStart]) / eCount);
  });
});

describe('createChart rendering and interaction', () => {
  test('supports all 6 Y-axis transforms, Near budget, dotted est. lines, and zero NaN', () => {
    const main = makeMockCanvas('main');
    const { canvas, badCoords, dashCalls, getCalls } = main;
    const mini = makeMockCanvas('mini');
    const wrap = makeMockEl('chart-wrap');
    const minimapWrap = makeMockEl('minimap-wrap', { clientWidth: 720, clientHeight: 48 });
    const fakeDoc = { createElement: (tag) => makeMockEl(tag), createTextNode: (t) => t };
    const legend = makeMockEl('chart-legend', { ownerDocument: fakeDoc });
    const tooltip = makeMockEl('chart-tooltip');
    const titleEl = makeMockEl('chart-title');
    const rangeEl = makeMockEl('chart-range');
    const modeSelect = makeMockEl('chart-ymode', { value: 'abs' });
    const btnFocus = makeMockEl('btn-focus');
    const btnOffset = makeMockEl('btn-offset');
    const btnThick = makeMockEl('btn-thick');
    const btnNoVert = makeMockEl('btn-no-vert');
    const btnFullRange = makeMockEl('btn-full-range');
    const btnResetZoom = makeMockEl('btn-reset-zoom');
    const strategies = STRATEGIES.map((s) => ({ ...s }));

    const chart = createChart({
      canvas,
      wrap,
      minimap: mini.canvas,
      minimapWrap,
      legend,
      tooltip,
      titleEl,
      rangeEl,
      modeSelect,
      btnSmooth: makeMockEl('btn-smooth'),
      btnExact: makeMockEl('btn-exact'),
      btnLog: makeMockEl('btn-log'),
      btnOffset,
      btnThick,
      btnNoVert,
      btnFocus,
      btnFullRange,
      btnResetZoom,
      strategies,
      optAtk: OPT_ATK,
      optIsEst: OPT_IS_EST,
      optPrefAtk: OPT_PREF_ATK,
      optExactPts: OPT_EXACT_PTS,
      optEnvelope: OPT_ENVELOPE,
      optEnvPref: OPT_ENV_PREF,
      maxBudget: MAX_BUDGET,
      verifiedMaxBudget: VERIFIED_MAX_BUDGET,
      verifiedMaxLv: VERIFIED_MAX_LV,
      solve,
      fmt,
      win: { devicePixelRatio: 2, addEventListener: () => {} },
      ResizeObserverCtor: undefined
    });

    // Defaults to Absolute ATK + Exact + Log X + Offset
    expect(chart.state.yMode).toBe('abs');
    expect(chart.state.smooth).toBe(false);
    expect(chart.state.logX).toBe(true);
    expect(chart.state.offsetLines).toBe(true);
    expect(btnOffset.classList.contains('active')).toBe(true);
    expect(chart.state.thickLines).toBe(false);
    expect(chart.state.hideVerticals).toBe(false);
    expect(titleEl.textContent).toBe('Total ATK vs. Pet Feed');
    expect(legend.children.length).toBe(6);
    expect(legend.children[0].hidden).toBe(false);

    chart.setBudget(30756);

    for (const yMode of ['ceiling', 'eff', 'rel', 'abs', 'rank', 'lead']) {
      for (const smooth of [false, true]) {
        for (const logX of [false, true]) {
          for (const xMax of [VERIFIED_MAX_BUDGET, MAX_BUDGET]) {
            chart.state.yMode = yMode;
            chart.state.smooth = smooth;
            chart.state.logX = logX;
            chart.state.xMin = 0;
            chart.state.xMax = xMax;
            chart.state.hoverBudget = Math.floor(xMax / 2);
            const label = `${yMode}/${smooth ? 'smooth' : 'exact'}/${logX ? 'logX' : 'linX'}/0..${xMax}`;
            main.setMode(label);
            mini.setMode(label);
            chart.updateTooltip(chart.state.hoverBudget);
            chart.draw();
          }
        }
      }
    }

    // Check head-to-head UI details: Optimal hidden, legend badges show # / % / off, tooltip formats cleanly
    chart.state.yMode = 'rank';
    chart.state.smooth = false;
    chart.state.xMin = 0;
    chart.state.xMax = VERIFIED_MAX_BUDGET;
    chart.draw();
    expect(legend.children[0].hidden).toBe(true);
    expect(legend.children[1].children[2].textContent).toContain('#');
    expect(legend.children[4].children[2].textContent).toBe('· off');
    chart.updateTooltip(10000);
    expect(tooltip.innerHTML).toContain('#1 ·');

    chart.state.yMode = 'lead';
    chart.draw();
    expect(legend.children[0].hidden).toBe(true);
    expect(legend.children[1].children[2].textContent).toContain('%');
    expect(legend.children[4].children[2].textContent).toBe('· off');
    chart.updateTooltip(10000);
    expect(tooltip.innerHTML).toContain('% lead');

    // Also test 1-enabled strategy in rank/lead modes
    strategies[1].enabled = false;
    strategies[2].enabled = false;
    for (const yMode of ['rank', 'lead']) {
      chart.state.yMode = yMode;
      main.setMode(`oneEnabled/${yMode}`);
      mini.setMode(`oneEnabled/${yMode}`);
      chart.updateTooltip(10000);
      chart.draw();
    }
    strategies[1].enabled = true;
    strategies[2].enabled = true;

    // Also test 0-enabled strategies in rank/lead modes
    for (const s of strategies) s.enabled = false;
    for (const yMode of ['rank', 'lead']) {
      chart.state.yMode = yMode;
      main.setMode(`zeroEnabled/${yMode}`);
      mini.setMode(`zeroEnabled/${yMode}`);
      chart.updateTooltip(10000);
      chart.draw();
      expect(tooltip.innerHTML).toContain('No strategies visible.');
    }
    strategies[0].enabled = true;
    strategies[1].enabled = true;
    strategies[2].enabled = true;

    // Exact repro from screenshot: ATK/Feed + Exact + Log X + 0..20k
    chart.state.yMode = 'eff';
    chart.state.smooth = false;
    chart.state.logX = true;
    chart.state.xMin = 0;
    chart.state.xMax = 20000;
    chart.state.hoverBudget = 1000;
    main.setMode('eff/exact/logX/0..20000');
    mini.setMode('eff/exact/logX/0..20000');
    chart.updateTooltip(1000);
    chart.draw();
    expect(titleEl.textContent).toContain('log Y');

    // Also test all-disabled & zoomed < 5k in eff mode
    for (const s of strategies) s.enabled = false;
    chart.state.showOptimal = false;
    chart.state.yMode = 'eff';
    chart.state.smooth = false;
    chart.state.xMin = 0;
    chart.state.xMax = 3000;
    main.setMode('allDisabled');
    mini.setMode('allDisabled');
    chart.updateTooltip(500);
    chart.draw();
    expect(tooltip.innerHTML).toContain('No strategies visible.');

    expect(getCalls()).toBeGreaterThan(2000);
    expect(mini.getCalls()).toBeGreaterThan(500);
    expect(badCoords).toEqual([]);
    expect(mini.badCoords).toEqual([]);
    expect(main.outOfBounds).toEqual([]);
    expect(mini.outOfBounds).toEqual([]);
    expect(dashCalls.some((p) => Array.isArray(p) && p[0] === 3 && p[1] === 4)).toBe(true);

    // Verify Offset separates tied lines by lineW + 1.5px gap (3px) at b = 10,000, and toggle disables it
    chart.state.showOptimal = true;
    strategies[0].enabled = true;
    strategies[1].enabled = true;
    strategies[2].enabled = true;
    chart.state.yMode = 'abs';
    chart.state.smooth = false;
    chart.state.xMin = 8000;
    chart.state.xMax = 12000;
    chart.state.hoverBudget = 10000;
    main.arcs.length = 0;
    main.setMode('offset/on');
    mini.setMode('offset/on');
    chart.draw();
    expect(main.arcs.length).toBe(4);
    expect(main.arcs[1].y - main.arcs[0].y).toBeCloseTo(3, 5);
    expect(main.arcs[2].y - main.arcs[1].y).toBeCloseTo(3, 5);

    btnOffset.dispatch('click');
    expect(chart.state.offsetLines).toBe(false);
    expect(btnOffset.classList.contains('active')).toBe(false);
    main.arcs.length = 0;
    main.setMode('offset/off');
    mini.setMode('offset/off');
    chart.draw();
    expect(main.arcs.length).toBe(4);
    expect(main.arcs[1].y).toBeCloseTo(main.arcs[0].y, 5);
    expect(main.arcs[2].y).toBeCloseTo(main.arcs[1].y, 5);
    expect(badCoords).toEqual([]);
    expect(mini.badCoords).toEqual([]);
    expect(main.outOfBounds).toEqual([]);
    expect(mini.outOfBounds).toEqual([]);
    btnOffset.dispatch('click');
    expect(chart.state.offsetLines).toBe(true);
    expect(btnOffset.classList.contains('active')).toBe(true);

    // Verify Thick widens stroke to 3px and offset spacing to 4.5px (3px + 1.5px gap)
    btnThick.dispatch('click');
    expect(chart.state.thickLines).toBe(true);
    expect(btnThick.classList.contains('active')).toBe(true);
    main.arcs.length = 0;
    main.setMode('thick/on');
    mini.setMode('thick/on');
    chart.draw();
    expect(main.arcs.length).toBe(4);
    expect(main.arcs[1].y - main.arcs[0].y).toBeCloseTo(4.5, 5);
    expect(main.arcs[2].y - main.arcs[1].y).toBeCloseTo(4.5, 5);
    expect(badCoords).toEqual([]);
    expect(mini.badCoords).toEqual([]);
    expect(main.outOfBounds).toEqual([]);
    expect(mini.outOfBounds).toEqual([]);
    btnThick.dispatch('click');
    expect(chart.state.thickLines).toBe(false);

    // Verify No verticals skips vertical step risers in Exact mode (fewer lineTo calls)
    chart.state.yMode = 'rel';
    chart.state.smooth = false;
    chart.state.xMin = 1100;
    chart.state.xMax = 2100;
    main.resetLineToCount();
    main.setMode('vert/on');
    mini.setMode('vert/on');
    chart.draw();
    const withVert = main.getLineToCount();

    btnNoVert.dispatch('click');
    expect(chart.state.hideVerticals).toBe(true);
    expect(btnNoVert.classList.contains('active')).toBe(true);
    main.resetLineToCount();
    main.setMode('vert/off');
    mini.setMode('vert/off');
    chart.draw();
    const withoutVert = main.getLineToCount();
    expect(withoutVert).toBeLessThan(withVert);
    expect(badCoords).toEqual([]);
    expect(mini.badCoords).toEqual([]);
    expect(main.outOfBounds).toEqual([]);
    expect(mini.outOfBounds).toEqual([]);
    btnNoVert.dispatch('click');
    expect(chart.state.hideVerticals).toBe(false);

    strategies[0].enabled = false;
    chart.state.showOptimal = false;

    // Axis titles and minimap label are drawn
    expect(main.texts).toContain('Total ATK');
    expect(main.texts).toContain('% of Smooth Ceiling');
    expect(main.texts).toContain('ATK / Feed');
    expect(main.texts).toContain('% of Optimal');
    expect(main.texts).toContain('Rank (1st = best)');
    expect(main.texts).toContain('% Time in Lead');
    expect(main.texts).toContain('Total Pet Feed (log scale)');
    expect(main.texts).toContain('Total Pet Feed');
    expect(mini.texts).toContain('Range');

    // Re-enable first strategy via legend
    legend.children[1].dispatch('click');
    expect(strategies[0].enabled).toBe(true);
    expect(tooltip.innerHTML).toContain('No-respec (Hull)');

    // Mode select updates state, title, and Optimal pill visibility
    modeSelect.value = 'rel';
    modeSelect.dispatch('change');
    expect(chart.state.yMode).toBe('rel');
    expect(legend.children[0].hidden).toBe(true);
    modeSelect.value = 'eff';
    modeSelect.dispatch('change');
    expect(titleEl.textContent).toContain('Efficiency');
    expect(legend.children[0].hidden).toBe(false);

    // Near budget centers +/-20% (min +/-1,000) around currentBudget and updates toolbar state
    chart.setBudget(30756);
    btnFocus.dispatch('click');
    expect(chart.state.xMin).toBe(24605);
    expect(chart.state.xMax).toBe(36907);
    expect(rangeEl.textContent).toBe('24,605 – 36,907 feed');
    expect(btnFocus.classList.contains('active')).toBe(true);
    expect(btnResetZoom.disabled).toBe(false);

    chart.setBudget(500);
    btnFocus.dispatch('click');
    expect(chart.state.xMin).toBe(0);
    expect(chart.state.xMax).toBe(2000);

    // Minimap interactions: pan inside viewport, resize right handle, click outside, double-click reset
    chart.state.yMode = 'abs';
    chart.state.logX = false;
    chart.state.fullRange = false;
    chart.state.xMin = 20000;
    chart.state.xMax = 40000;
    const plotW = 720 - PLOT_PAD.left - PLOT_PAD.right;
    const pxOf = (b) => PLOT_PAD.left + (b / VERIFIED_MAX_BUDGET) * plotW;

    // Pan right by ~100px
    const panStart = pxOf(30000);
    mini.canvas.dispatch('pointerdown', { clientX: panStart, pointerId: 1 });
    mini.canvas.dispatch('pointermove', { clientX: panStart + 100, pointerId: 1 });
    mini.canvas.dispatch('pointerup', { clientX: panStart + 100, pointerId: 1 });
    expect(chart.state.xMin).toBeGreaterThan(20000);
    expect(chart.state.xMax).toBeGreaterThan(40000);
    expect(chart.state.xMax).toBeLessThanOrEqual(VERIFIED_MAX_BUDGET);

    // Resize right edge inward
    const prevMax = chart.state.xMax;
    const rEdge = pxOf(prevMax);
    mini.canvas.dispatch('pointerdown', { clientX: rEdge, pointerId: 1 });
    mini.canvas.dispatch('pointermove', { clientX: rEdge - 50, pointerId: 1 });
    mini.canvas.dispatch('pointerup', { clientX: rEdge - 50, pointerId: 1 });
    expect(chart.state.xMax).toBeLessThan(prevMax);
    expect(chart.state.xMin).toBeLessThan(chart.state.xMax);

    // Click outside viewport (near far right) re-centers window
    const clickX = pxOf(78000);
    mini.canvas.dispatch('pointerdown', { clientX: clickX, pointerId: 1 });
    mini.canvas.dispatch('pointerup', { clientX: clickX, pointerId: 1 });
    expect(chart.state.xMax).toBeGreaterThan(70000);

    // Double-click resets zoom to full verified range
    mini.canvas.dispatch('dblclick');
    expect(chart.state.xMin).toBe(0);
    expect(chart.state.xMax).toBe(VERIFIED_MAX_BUDGET);
    expect(btnFocus.classList.contains('active')).toBe(false);
    expect(btnResetZoom.disabled).toBe(true);
  });
});
