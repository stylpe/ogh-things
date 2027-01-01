import { LEVELS, MAX_BUDGET, VERIFIED_MAX_BUDGET, VERIFIED_MAX_LV } from './data.js';
import {
  BREAKPOINTS,
  HULL_PHASES,
  HULL_STEPS,
  BLOCK5K2_STEPS,
  OPT_ATK,
  OPT_ENVELOPE,
  OPT_ENV_PREF,
  OPT_EXACT_PTS,
  OPT_IS_EST,
  OPT_PREF_ATK,
  STRATEGIES,
  fmt,
  lookupStep,
  solve,
  solveEven,
  solveTwo,
  solveSingle
} from './solver.js';
import { createChart } from './chart.js';

export function readPetLevel(rawValue, maxLevel = LEVELS.length) {
  const v = Math.floor(Number(rawValue));
  if (!Number.isFinite(v) || v < 1) return 1;
  if (v > maxLevel) return maxLevel;
  return v;
}

const estTag = (isEst) => (isEst ? '<span class="est-tag">est.</span>' : '');

export function initApp(doc = document, storage = localStorage, win = window) {
  const hullBody = doc.getElementById('hull-body');
  doc.getElementById('hull-summary').textContent =
    `0-Respec Upgrade Path (Concave Hull, ${HULL_PHASES.length} phases)`;
  hullBody.innerHTML = HULL_PHASES.map((p) => {
    const est = p.endLv > VERIFIED_MAX_LV;
    return `<tr>
      <td class="mono">Lv. ${p.startLv} → ${p.endLv}${estTag(est)}</td>
      <td class="muted">${p.mode}</td>
      <td class="mono">${p.endLv} / ${p.endLv} / ${p.endLv}</td>
      <td class="mono">${fmt(p.endCost)}</td>
      <td class="mono">${fmt(p.endAtk)}</td>
    </tr>`;
  }).join('');

  let activeHullIdx = -1;
  function syncActiveHullPhase(budget) {
    let idx = HULL_PHASES.findIndex((p) => budget < p.endCost);
    if (idx === -1) idx = HULL_PHASES.length - 1;
    if (idx === activeHullIdx) return;
    if (activeHullIdx >= 0 && hullBody.children[activeHullIdx]) {
      hullBody.children[activeHullIdx].classList.remove('active-bp');
    }
    if (hullBody.children[idx]) {
      hullBody.children[idx].classList.add('active-bp');
    }
    activeHullIdx = idx;
  }

  const chartLegend = doc.getElementById('chart-legend');
  if (!chartLegend.ownerDocument) chartLegend.ownerDocument = doc;
  const chart = createChart({
    canvas: doc.getElementById('strat-chart'),
    wrap: doc.getElementById('chart-wrap'),
    minimap: doc.getElementById('strat-minimap'),
    minimapWrap: doc.getElementById('minimap-wrap'),
    legend: chartLegend,
    tooltip: doc.getElementById('chart-tooltip'),
    titleEl: doc.getElementById('chart-title'),
    rangeEl: doc.getElementById('chart-range'),
    modeSelect: doc.getElementById('chart-ymode'),
    btnSmooth: doc.getElementById('btn-smooth'),
    btnExact: doc.getElementById('btn-exact'),
    btnLog: doc.getElementById('btn-log'),
    btnOffset: doc.getElementById('btn-offset'),
    btnThick: doc.getElementById('btn-thick'),
    btnNoVert: doc.getElementById('btn-no-vert'),
    btnFocus: doc.getElementById('btn-focus'),
    btnFullRange: doc.getElementById('btn-full-range'),
    btnResetZoom: doc.getElementById('btn-reset-zoom'),
    strategies: STRATEGIES.map((s) => ({ ...s })),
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
    win
  });

  const input = doc.getElementById('feed');
  const petInputs = ['pet1', 'pet2', 'pet3'].map((id) => {
    const el = doc.getElementById(id);
    el.max = String(LEVELS.length);
    return el;
  });
  const totalFeedEl = doc.getElementById('total-feed');

  const savedFeed = storage.getItem('ogh_pet_feed');
  const savedLvs = storage.getItem('ogh_pet_levels');
  if (savedLvs !== null && /^\d+,\d+,\d+$/.test(savedLvs)) {
    savedLvs.split(',').forEach((val, i) => {
      const clamped = Math.max(1, Math.min(LEVELS.length, Number(val)));
      petInputs[i].value = String(clamped);
    });
    input.value = savedFeed !== null && /^\d+$/.test(savedFeed) ? savedFeed : '0';
  } else if (savedFeed !== null && /^\d+$/.test(savedFeed)) {
    // Legacy save only stored a total budget; keep pets at Lv. 1 so the total stays identical.
    petInputs.forEach((el) => { el.value = '1'; });
    input.value = savedFeed;
  }

  const bpDetails = doc.getElementById('bp-details');
  const bpScroll = doc.getElementById('bp-scroll');
  const bpBody = doc.getElementById('bp-body');
  const bpJump = doc.getElementById('bp-jump');
  doc.getElementById('bp-summary').textContent =
    `All Breakpoints (${fmt(BREAKPOINTS.length)}, Lv. 1–${VERIFIED_MAX_LV} verified, ${VERIFIED_MAX_LV + 1}–${LEVELS.length} est.)`;
  const unevenCount = BREAKPOINTS.filter((bp) => bp.spread > 1).length;
  doc.getElementById('bp-legend').innerHTML =
    `Pet feed order · <span class="legend-swatch"></span>Non-even split (${fmt(unevenCount)} / ${fmt(BREAKPOINTS.length)})`;

  let bpRendered = false;
  let currentBpIdx = 0;
  let renderedActiveIdx = -1;

  function syncActiveBreakpoint() {
    if (!bpRendered) return;
    if (renderedActiveIdx >= 0 && bpBody.children[renderedActiveIdx]) {
      bpBody.children[renderedActiveIdx].classList.remove('active-bp');
    }
    if (bpBody.children[currentBpIdx]) {
      bpBody.children[currentBpIdx].classList.add('active-bp');
    }
    renderedActiveIdx = currentBpIdx;
  }

  function renderBreakpointsTable() {
    bpBody.innerHTML = BREAKPOINTS.map((bp, i) => {
      const prev = BREAKPOINTS[i - 1];
      const dFeed = i === 0 ? '—' : `+${fmt(bp.cost - prev.cost)}`;
      const dAtk = i === 0 ? '—' : `+${fmt(bp.atk - prev.atk)}`;
      const est = bp.lvs[0] > VERIFIED_MAX_LV;
      return `<tr${bp.spread > 1 ? ' class="uneven-bp"' : ''}>
        <td class="mono">${fmt(bp.cost)}</td>
        <td class="mono">${bp.lvs.join(' / ')}${estTag(est)}</td>
        <td class="mono">${fmt(bp.atk)}</td>
        <td class="mono">${fmt(bp.atk * 5)}</td>
        <td class="mono muted">${dFeed}</td>
        <td class="mono ${i === 0 ? 'muted' : 'good'}">${dAtk}</td>
      </tr>`;
    }).join('');
    bpRendered = true;
    syncActiveBreakpoint();
  }

  bpDetails.addEventListener('toggle', () => {
    if (bpDetails.open && !bpRendered) renderBreakpointsTable();
  });

  bpJump.addEventListener('click', () => {
    if (!bpRendered) renderBreakpointsTable();
    const row = bpBody.children[currentBpIdx];
    if (!row) return;
    bpScroll.scrollTo({
      top: Math.max(0, row.offsetTop - bpScroll.clientHeight / 2 + row.offsetHeight / 2),
      behavior: 'smooth'
    });
  });

  function render() {
    const unspent = Math.max(0, Math.floor(Number(input.value) || 0));
    const petLvs = petInputs.map((el) => readPetLevel(el.value));
    const petFeed = petLvs.reduce((sum, lv) => sum + LEVELS[lv - 1].cumCost, 0);
    const budget = unspent + petFeed;
    storage.setItem('ogh_pet_feed', String(unspent));
    storage.setItem('ogh_pet_levels', petLvs.join(','));
    totalFeedEl.textContent = fmt(budget);
    chart.setBudget(budget);

    const { best, next, idx } = solve(budget);
    currentBpIdx = idx;
    syncActiveBreakpoint();
    syncActiveHullPhase(budget);
    const hull = lookupStep(HULL_STEPS, budget);
    const block5k2 = lookupStep(BLOCK5K2_STEPS, budget);
    const even = solveEven(budget);
    const two = solveTwo(budget);
    const single = solveSingle(budget);

    doc.getElementById('opt-levels').textContent = best.lvs.join(' / ');
    doc.getElementById('opt-atk').textContent = fmt(best.atk);
    doc.getElementById('opt-hp').textContent = fmt(best.atk * 5);
    doc.getElementById('opt-cost').textContent = `${fmt(best.cost)} / ${fmt(budget - best.cost)}`;

    const nextBox = doc.getElementById('next-box');
    if (next) {
      const need = next.cost - budget;
      const gain = next.atk - best.atk;
      const nextEst = next.lvs[0] > VERIFIED_MAX_LV;
      nextBox.innerHTML =
        `Next breakpoint in <strong class="mono accent">+${fmt(need)}</strong> feed ` +
        `(${fmt(next.cost)} total) → <strong class="mono">${next.lvs.join(' / ')}</strong>${estTag(nextEst)} ` +
        `for <strong class="mono good">+${fmt(gain)} ATK</strong> (+${fmt(gain * 5)} HP).`;
      nextBox.hidden = false;
    } else {
      nextBox.hidden = true;
    }

    const colorById = new Map(STRATEGIES.map((s) => [s.id, s.color]));
    const rows = [
      ['Optimal', best, '#e6e8ee'],
      ['No-respec (Hull)', hull, colorById.get('hull')],
      ['No-respec (5x+2)', block5k2, colorById.get('b5k2')],
      ['Even split', even, colorById.get('even')],
      ['Two maxed', two, colorById.get('two')],
      ['Single maxed', single, colorById.get('single')]
    ];

    const anyEst =
      best.lvs[0] > VERIFIED_MAX_LV ||
      (next !== null && next.lvs[0] > VERIFIED_MAX_LV) ||
      rows.some(([, r]) => r.lvs[0] > VERIFIED_MAX_LV) ||
      petLvs.some((lv) => lv > VERIFIED_MAX_LV);

    const estBox = doc.getElementById('est-box');
    if (anyEst) {
      estBox.textContent =
        `Estimated data in use: Lv. ${VERIFIED_MAX_LV + 1}–${LEVELS.length} are extrapolated from the verified Lv. 1–${VERIFIED_MAX_LV} curve (exact cost slope; ATK jump efficiency decayed from Lv. 16–56). Treat values tagged "est." and dotted plot segments as approximations until verified in-game.`;
      estBox.hidden = false;
    } else {
      estBox.hidden = true;
    }

    const capBox = doc.getElementById('cap-box');
    if (budget > MAX_BUDGET) {
      capBox.textContent = `Budget exceeds extrapolated Lv. ${LEVELS.length} cap (${fmt(MAX_BUDGET)} feed for ${LEVELS.length} / ${LEVELS.length} / ${LEVELS.length}).`;
      capBox.hidden = false;
    } else {
      capBox.hidden = true;
    }

    doc.getElementById('cmp-body').innerHTML = rows.map(([name, r, color]) => {
      const diff = r.atk - best.atk;
      const pct = best.atk ? ((diff / best.atk) * 100).toFixed(1) : '0.0';
      const diffCell = diff === 0
        ? '<span class="good">Best</span>'
        : `<span class="muted">${fmt(diff)} (${pct}%)</span>`;
      const est = r.lvs[0] > VERIFIED_MAX_LV;
      const dot = `<span class="legend-dot" style="background:${color}"></span>`;
      return `<tr${diff === 0 ? ' class="best-row"' : ''}>
        <td><span class="strat-name">${dot}${name}${estTag(est)}</span></td>
        <td class="mono">${r.lvs.join(' / ')}</td>
        <td class="mono">${fmt(r.atk)}</td>
        <td class="mono">${fmt(r.atk * 5)}</td>
        <td class="mono">${fmt(r.cost)}</td>
        <td class="mono">${diffCell}</td>
      </tr>`;
    }).join('');
    chart.draw();
  }

  doc.getElementById('ref-summary').textContent =
    `Full Stat & Cost Table (Lv. 1–${VERIFIED_MAX_LV} verified, ${VERIFIED_MAX_LV + 1}–${LEVELS.length} est.)`;
  doc.getElementById('ref-body').innerHTML = LEVELS.map((r, i) => {
    const eff = i === 0 ? '—' : ((r.atk - LEVELS[i - 1].atk) / LEVELS[i - 1].nextCost).toFixed(3);
    return `<tr>
      <td class="mono">${r.lv}${estTag(r.estimated)}</td>
      <td class="mono">${fmt(r.atk)}</td>
      <td class="mono">${fmt(r.hp)}</td>
      <td class="mono">${fmt(r.nextCost)}</td>
      <td class="mono">${fmt(r.cumCost)}</td>
      <td class="mono">${eff}</td>
    </tr>`;
  }).join('');

  input.addEventListener('input', render);
  petInputs.forEach((el) => {
    el.addEventListener('input', render);
    el.addEventListener('change', () => {
      el.value = String(readPetLevel(el.value));
      render();
    });
  });

  render();
  chart.focusBudget();
  return { render, chart };
}

if (typeof document !== 'undefined') {
  initApp(document, localStorage, window);
}
