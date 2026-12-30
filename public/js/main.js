import { LEVELS, MAX_BUDGET } from './data.js';
import {
  BREAKPOINTS,
  HULL_PHASES,
  HULL_STEPS,
  BLOCK5K2_STEPS,
  OPT_ATK,
  STRATEGIES,
  fmt,
  lookupStep,
  solve,
  solveEven,
  solveSingle
} from './solver.js';
import { createChart } from './chart.js';

export function readPetLevel(rawValue, maxLevel = LEVELS.length) {
  const v = Math.floor(Number(rawValue));
  if (!Number.isFinite(v) || v < 1) return 1;
  if (v > maxLevel) return maxLevel;
  return v;
}

export function initApp(doc = document, storage = localStorage, win = window) {
  const hullBody = doc.getElementById('hull-body');
  doc.getElementById('hull-summary').textContent =
    `0-Respec Upgrade Path (Concave Hull, ${HULL_PHASES.length} phases)`;
  hullBody.innerHTML = HULL_PHASES.map((p) => `<tr>
    <td class="mono">Lv. ${p.startLv} → ${p.endLv}</td>
    <td class="muted">${p.mode}</td>
    <td class="mono">${p.endLv} / ${p.endLv} / ${p.endLv}</td>
    <td class="mono">${fmt(p.endCost)}</td>
    <td class="mono">${fmt(p.endAtk)}</td>
  </tr>`).join('');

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
    legend: chartLegend,
    tooltip: doc.getElementById('chart-tooltip'),
    btnSmooth: doc.getElementById('btn-smooth'),
    btnExact: doc.getElementById('btn-exact'),
    btnLog: doc.getElementById('btn-log'),
    btnResetZoom: doc.getElementById('btn-reset-zoom'),
    strategies: STRATEGIES.map((s) => ({ ...s })),
    optAtk: OPT_ATK,
    maxBudget: MAX_BUDGET,
    solve,
    lookupStep,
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
    `All Breakpoints (${fmt(BREAKPOINTS.length)}, Lv. 1–${LEVELS.length})`;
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
      return `<tr${bp.spread > 1 ? ' class="uneven-bp"' : ''}>
        <td class="mono">${fmt(bp.cost)}</td>
        <td class="mono">${bp.lvs.join(' / ')}</td>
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
    const single = solveSingle(budget);

    doc.getElementById('opt-levels').textContent = best.lvs.join(' / ');
    doc.getElementById('opt-atk').textContent = fmt(best.atk);
    doc.getElementById('opt-hp').textContent = fmt(best.atk * 5);
    doc.getElementById('opt-cost').textContent = `${fmt(best.cost)} / ${fmt(budget - best.cost)}`;

    const nextBox = doc.getElementById('next-box');
    if (next) {
      const need = next.cost - budget;
      const gain = next.atk - best.atk;
      nextBox.innerHTML =
        `Next breakpoint in <strong class="mono accent">+${fmt(need)}</strong> feed ` +
        `(${fmt(next.cost)} total) → <strong class="mono">${next.lvs.join(' / ')}</strong> ` +
        `for <strong class="mono good">+${fmt(gain)} ATK</strong> (+${fmt(gain * 5)} HP).`;
      nextBox.hidden = false;
    } else {
      nextBox.hidden = true;
    }

    const capBox = doc.getElementById('cap-box');
    if (budget > MAX_BUDGET) {
      capBox.textContent = `Budget exceeds verified Lv. ${LEVELS.length} cap (${fmt(MAX_BUDGET)} feed for ${LEVELS.length} / ${LEVELS.length} / ${LEVELS.length}). Append Lv. ${LEVELS.length + 1}+ to RAW in public/js/data.js to extend.`;
      capBox.hidden = false;
    } else {
      capBox.hidden = true;
    }

    const rows = [
      ['Optimal', best],
      ['No-respec (Hull)', hull],
      ['No-respec (5k+2)', block5k2],
      ['Even split', even],
      ['Single maxed', single]
    ];
    doc.getElementById('cmp-body').innerHTML = rows.map(([name, r]) => {
      const diff = r.atk - best.atk;
      const pct = best.atk ? ((diff / best.atk) * 100).toFixed(1) : '0.0';
      const diffCell = diff === 0
        ? '<span class="good">Best</span>'
        : `<span class="muted">${fmt(diff)} (${pct}%)</span>`;
      return `<tr>
        <td>${name}</td>
        <td class="mono">${r.lvs.join(' / ')}</td>
        <td class="mono">${fmt(r.atk)}</td>
        <td class="mono">${fmt(r.atk * 5)}</td>
        <td class="mono">${fmt(r.cost)}</td>
        <td class="mono">${diffCell}</td>
      </tr>`;
    }).join('');
    chart.draw();
  }

  doc.getElementById('ref-body').innerHTML = LEVELS.map((r, i) => {
    const eff = i === 0 ? '—' : ((r.atk - LEVELS[i - 1].atk) / LEVELS[i - 1].nextCost).toFixed(3);
    return `<tr>
      <td class="mono">${r.lv}</td>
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
  return { render, chart };
}

if (typeof document !== 'undefined') {
  initApp(document, localStorage, window);
}
