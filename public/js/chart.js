export const LOG_K = 100;
export const PLOT_PAD = { top: 20, right: 14, bottom: 42, left: 64 };
export const MINIMAP_PAD = { top: 5, right: 14, bottom: 5, left: 64 };

export function fmtFeedShort(n) {
  const r = Math.round(n);
  if (r === 0) return '0';
  if (r >= 1000) {
    if (r % 100 !== 0) return r.toLocaleString('en-US');
    const k = r / 1000;
    return `${Number.isInteger(k) ? k : k.toFixed(1).replace(/\.0$/, '')}k`;
  }
  return String(r);
}

export function computeNiceTicks(xMin, xMax, logX, maxBudget) {
  if (logX) {
    const effMin = Math.max(0, xMin);
    const effMax = Math.max(effMin, xMax);
    const decadeRatio = (effMax + LOG_K) / (effMin + LOG_K);
    if (decadeRatio > 3.5) {
      const decades = Math.log10(decadeRatio);
      const mults = decades <= 1.2
        ? [1, 1.5, 2, 3, 4, 5, 6, 8]
        : decades <= 2.2
          ? [1, 2, 3, 5]
          : [1, 3];
      const pStart = Math.max(1, Math.floor(Math.log10(Math.max(10, effMin))));
      const pEnd = Math.ceil(Math.log10(Math.max(10, effMax)));
      const out = [];
      if (xMin <= 0) out.push(0);
      for (let p = pStart; p <= pEnd; p++) {
        const base = Math.pow(10, p);
        for (const m of mults) {
          const v = Math.round(m * base);
          if (v >= xMin && v <= xMax) out.push(v);
        }
      }
      return [...new Set(out)].sort((a, b) => a - b);
    }
  }
  const span = Math.max(1, xMax - xMin);
  const rough = span / 6;
  const pow = Math.pow(10, Math.floor(Math.log10(rough)));
  const mult = rough / pow;
  const step = mult <= 1 ? pow : mult <= 2.5 ? 2 * pow : mult <= 5 ? 5 * pow : 10 * pow;
  const ticks = [];
  let v = Math.ceil(xMin / step) * step;
  while (v <= xMax) {
    ticks.push(v);
    v += step;
  }
  return ticks;
}

function niceStep(span, targetTicks = 5) {
  const rough = Math.max(1e-6, span) / targetTicks;
  const pow = Math.pow(10, Math.floor(Math.log10(rough)));
  const mult = rough / pow;
  return mult <= 1 ? pow : mult <= 2 ? 2 * pow : mult <= 5 ? 5 * pow : 10 * pow;
}

function strokeSegmented(ctx, pts, yToPx, skipVerticals = false) {
  if (pts.length === 0) return;
  let segStart = 0;
  while (segStart < pts.length - 1) {
    const est = pts[segStart + 1][2];
    let segEnd = segStart + 1;
    while (segEnd + 1 < pts.length && pts[segEnd + 1][2] === est) segEnd++;
    ctx.setLineDash(est ? [3, 4] : []);
    ctx.beginPath();
    ctx.moveTo(pts[segStart][0], yToPx(pts[segStart][1]));
    for (let i = segStart + 1; i <= segEnd; i++) {
      if (skipVerticals && Math.abs(pts[i][0] - pts[i - 1][0]) < 1e-6) {
        ctx.moveTo(pts[i][0], yToPx(pts[i][1]));
      } else {
        ctx.lineTo(pts[i][0], yToPx(pts[i][1]));
      }
    }
    ctx.stroke();
    segStart = segEnd;
  }
  ctx.setLineDash([]);
}

export function computeHeadToHead(enabledStrategies, maxBudget) {
  const len = maxBudget + 1;
  const anyEst = new Uint8Array(len);
  const count = enabledStrategies.length;
  const byId = new Map();
  if (count === 0) return { byId, anyEst, count: 0 };

  const rankArrs = enabledStrategies.map(() => new Uint8Array(len));
  const rankPrefs = enabledStrategies.map(() => new Float64Array(len + 1));
  const leadPrefs = enabledStrategies.map(() => new Float64Array(len + 1));
  const atkTmp = new Float64Array(count);

  for (let b = 0; b <= maxBudget; b++) {
    let est = 0;
    for (let i = 0; i < count; i++) {
      const s = enabledStrategies[i];
      atkTmp[i] = s.prefAtk[b + 1] - s.prefAtk[b];
      if (s.ownIsEst && s.ownIsEst[b] === 1) est = 1;
    }
    anyEst[b] = est;
    for (let i = 0; i < count; i++) {
      const ai = atkTmp[i];
      let strictlyBetter = 0;
      for (let j = 0; j < count; j++) {
        if (atkTmp[j] > ai) strictlyBetter++;
      }
      const r = 1 + strictlyBetter;
      rankArrs[i][b] = r;
      rankPrefs[i][b + 1] = rankPrefs[i][b] + r;
      leadPrefs[i][b + 1] = leadPrefs[i][b] + (r === 1 ? 100 : 0);
    }
  }

  const costSet = new Set();
  for (const s of enabledStrategies) {
    for (const pt of (s.absExactPts || [])) {
      if (pt.cost > 0 && pt.cost <= maxBudget) costSet.add(pt.cost);
    }
  }
  const costs = [...costSet].sort((a, b) => a - b);

  for (let i = 0; i < count; i++) {
    const rankArr = rankArrs[i];
    const rankExactPts = [];
    for (const c of costs) {
      if (rankArr[c] !== rankArr[c - 1] || anyEst[c] !== anyEst[c - 1]) {
        rankExactPts.push({
          cost: c,
          rankBefore: rankArr[c - 1],
          rankAfter: rankArr[c],
          isEstBefore: anyEst[c - 1] === 1,
          isEstAfter: anyEst[c] === 1
        });
      }
    }
    byId.set(enabledStrategies[i].id, {
      rankArr,
      rankPref: rankPrefs[i],
      leadPref: leadPrefs[i],
      rankExactPts
    });
  }

  return { byId, anyEst, count };
}

export function createChart({
  canvas,
  wrap,
  minimap,
  minimapWrap,
  legend,
  tooltip,
  titleEl,
  rangeEl,
  modeSelect,
  btnSmooth,
  btnExact,
  btnLog,
  btnOffset,
  btnThick,
  btnNoVert,
  btnFocus,
  btnFullRange,
  btnResetZoom,
  strategies,
  optAtk,
  optIsEst,
  optPrefAtk,
  optExactPts,
  optEnvelope,
  optEnvPref,
  maxBudget,
  verifiedMaxBudget = maxBudget,
  verifiedMaxLv = 56,
  solve,
  fmt,
  win = window,
  ResizeObserverCtor = typeof ResizeObserver !== 'undefined' ? ResizeObserver : undefined
}) {
  const baseAtk = optAtk[0];
  const state = {
    yMode: 'abs',
    smooth: false,
    logX: true,
    offsetLines: true,
    thickLines: false,
    hideVerticals: false,
    fullRange: false,
    showOptimal: true,
    xMin: 0,
    xMax: verifiedMaxBudget,
    hoverBudget: null,
    dragStartX: null,
    dragCurX: null
  };
  let currentBudget = 0;
  let optLegendBtn = null;
  const legendAvgEls = new Map();
  let h2hCacheKey = null;
  let h2hCacheVal = null;

  const TITLES = {
    ceiling: 'ATK vs. Smooth Ceiling (% of Envelope)',
    eff: 'Cumulative Efficiency ((ATK − 90) / Feed)',
    rel: 'ATK Relative to Optimal (% of Optimal vs. Pet Feed)',
    abs: 'Total ATK vs. Pet Feed',
    rank: 'Strategy Rank (Head-to-Head, Ties Inclusive)',
    lead: 'Windowed % Time in Lead (Ties Inclusive)'
  };

  const isHeadToHeadMode = (m = state.yMode) => m === 'rank' || m === 'lead';

  function getHeadToHead(enabled) {
    const key = enabled.map((s) => s.id).join(',');
    if (key !== h2hCacheKey) {
      h2hCacheKey = key;
      h2hCacheVal = computeHeadToHead(enabled, maxBudget);
    }
    return h2hCacheVal;
  }

  function evalWindowAvg(prefArr, px, halfPx, pxToX) {
    const b0 = Math.max(0, Math.min(maxBudget, Math.floor(pxToX(px - halfPx))));
    const b1 = Math.max(b0 + 1, Math.min(maxBudget + 1, Math.ceil(pxToX(px + halfPx)) + 1));
    return (prefArr[b1] - prefArr[b0]) / (b1 - b0);
  }

  function getDefaultMax() {
    return state.fullRange ? maxBudget : verifiedMaxBudget;
  }

  function transformAtk(mode, atk, b) {
    if (mode === 'ceiling') return (atk / optEnvelope[b]) * 100;
    if (mode === 'eff') return b > 0 ? (atk - baseAtk) / b : 0;
    if (mode === 'rel') return (atk / optAtk[b]) * 100;
    return atk;
  }

  function getFocusBounds() {
    const bCur = Math.max(0, Math.min(maxBudget, Math.round(currentBudget)));
    const half = Math.max(1000, Math.round(bCur * 0.2));
    const a = Math.max(0, bCur - half);
    const b = Math.min(maxBudget, Math.max(a + 2000, bCur + half));
    return [a, b];
  }

  function getPlotMetrics() {
    const pad = PLOT_PAD;
    const cssW = wrap.clientWidth || 680;
    const cssH = wrap.clientHeight || 296;
    const plotW = Math.max(1, cssW - pad.left - pad.right);
    const plotH = Math.max(1, cssH - pad.top - pad.bottom);
    const tMin = state.logX ? Math.log(state.xMin + LOG_K) : state.xMin;
    const tMax = state.logX ? Math.log(state.xMax + LOG_K) : state.xMax;
    const tSpan = Math.max(1e-6, tMax - tMin);
    const xToPx = (b) => {
      const t = state.logX ? Math.log(Math.max(0, b) + LOG_K) : b;
      return pad.left + ((t - tMin) / tSpan) * plotW;
    };
    const pxToX = (px) => {
      const frac = Math.max(0, Math.min(1, (px - pad.left) / plotW));
      const t = tMin + frac * tSpan;
      const b = state.logX ? Math.exp(t) - LOG_K : t;
      return Math.max(state.xMin, Math.min(state.xMax, b));
    };
    return { pad, cssW, cssH, plotW, plotH, xToPx, pxToX };
  }

  function syncModeUI() {
    if (titleEl) titleEl.textContent = TITLES[state.yMode] || TITLES.ceiling;
    if (modeSelect && modeSelect.value !== state.yMode) modeSelect.value = state.yMode;
    btnSmooth.classList.toggle('active', state.smooth);
    btnExact.classList.toggle('active', !state.smooth);
    btnLog.classList.toggle('active', state.logX);
    if (btnOffset) btnOffset.classList.toggle('active', state.offsetLines);
    if (btnThick) btnThick.classList.toggle('active', state.thickLines);
    if (btnNoVert) btnNoVert.classList.toggle('active', state.hideVerticals);
    if (btnFullRange) btnFullRange.classList.toggle('active', state.fullRange);
    if (btnFocus) {
      const [fa, fb] = getFocusBounds();
      btnFocus.classList.toggle('active', state.xMin === fa && state.xMax === fb);
    }
    if (btnResetZoom) {
      btnResetZoom.disabled = state.xMin === 0 && state.xMax === getDefaultMax();
    }
    if (rangeEl) {
      rangeEl.textContent = `${fmt(Math.round(state.xMin))} – ${fmt(Math.round(state.xMax))} feed`;
    }
    if (optLegendBtn) optLegendBtn.hidden = state.yMode === 'rel' || isHeadToHeadMode();
  }

  function syncLegendAverages() {
    const x0 = Math.max(0, Math.min(maxBudget, Math.floor(state.xMin)));
    const x1 = Math.max(x0, Math.min(maxBudget, Math.floor(state.xMax)));
    const count = x1 - x0 + 1;
    const h2h = isHeadToHeadMode() ? getHeadToHead(strategies.filter((s) => s.enabled)) : null;
    for (const s of strategies) {
      const el = legendAvgEls.get(s.id);
      if (!el) continue;
      if (h2h) {
        const entry = h2h.byId.get(s.id);
        if (!entry) {
          el.textContent = '· off';
        } else if (state.yMode === 'rank') {
          const avgRank = (entry.rankPref[x1 + 1] - entry.rankPref[x0]) / count;
          el.textContent = `· #${avgRank.toFixed(2)}`;
        } else {
          const avgLead = (entry.leadPref[x1 + 1] - entry.leadPref[x0]) / count;
          el.textContent = `· ${avgLead.toFixed(1)}%`;
        }
      } else {
        const avg = (s.pref[x1 + 1] - s.pref[x0]) / count;
        el.textContent = `· ${avg.toFixed(2)}%`;
      }
    }
  }

  function updateTooltip(budget) {
    const b = Math.max(0, Math.min(maxBudget, Math.round(budget)));
    const { best } = solve(b);
    const { pad, cssW, xToPx, pxToX } = getPlotMetrics();
    const enabled = strategies.filter((s) => s.enabled);
    const isH2H = isHeadToHeadMode();
    const h2h = isH2H ? getHeadToHead(enabled) : null;
    const hx = xToPx(b);

    const rowsHtml = enabled.map((s) => {
      const r = s.evalAt(b);
      const pct = ((r.atk / best.atk) * 100).toFixed(2);
      const diff = r.atk - best.atk;
      const effStr = state.yMode === 'eff' && b > 0 ? `${((r.atk - baseAtk) / b).toFixed(3)}/f · ` : '';
      const est = r.lvs[0] > verifiedMaxLv ? ' <span class="warn">est.</span>' : '';
      let prefix = '';
      let detail = `(${effStr}${pct}% · ${r.lvs.join('/')} · ${diff === 0 ? '±0' : fmt(diff)})`;
      if (isH2H) {
        const entry = h2h.byId.get(s.id);
        const rRank = entry.rankArr[b];
        if (state.yMode === 'rank') {
          prefix = `#${rRank} · `;
        } else {
          const winLead = evalWindowAvg(entry.leadPref, hx, state.smooth ? 36 : 14, pxToX);
          prefix = `${winLead.toFixed(0)}% lead · ${rRank === 1 ? 'Lead' : `#${rRank}`} · `;
        }
        detail = `(${r.lvs.join('/')} · ${diff === 0 ? '±0' : fmt(diff)})`;
      }
      return `<div class="tt-row">
        <span class="tt-name"><span class="legend-dot" style="background:${s.color}"></span>${s.name}</span>
        <span class="mono">${prefix}${fmt(r.atk)} <span class="muted">${detail}</span>${est}</span>
      </div>`;
    }).join('');

    const optEst = best.lvs[0] > verifiedMaxLv ? ' <span class="warn">est.</span>' : '';
    const optEff = state.yMode === 'eff' && b > 0 ? ` · ${((best.atk - baseAtk) / b).toFixed(3)}/f` : '';
    tooltip.innerHTML =
      `<div class="tt-head mono">${fmt(b)} feed · Opt ${best.lvs.join(' / ')} (${fmt(best.atk)} ATK${optEff})${optEst}</div>` +
      (rowsHtml || '<div class="muted">No strategies visible.</div>');
    tooltip.hidden = false;

    const tipW = tooltip.offsetWidth || 280;
    const maxLeft = Math.max(pad.left, cssW - tipW - pad.right);
    const rawLeft = hx + 14 + tipW > cssW - pad.right ? hx - tipW - 14 : hx + 14;
    tooltip.style.left = `${Math.max(pad.left, Math.min(maxLeft, rawLeft))}px`;
  }

  function buildExactPts(exactList, x0, x1, startY, endY, startEst, endEst, yBeforeKey, yAfterKey, xToPx) {
    const pts = [[xToPx(x0), startY, startEst, x0]];
    for (const pt of exactList) {
      if (pt.cost <= x0) continue;
      if (pt.cost > x1) break;
      const px = xToPx(pt.cost);
      pts.push([px, pt[yBeforeKey], pt.isEstBefore, pt.cost], [px, pt[yAfterKey], pt.isEstAfter, pt.cost]);
    }
    pts.push([xToPx(x1), endY, endEst, x1]);
    return pts;
  }

  // Samples smooth glides (1 / H(b) or 1 / b) between exact upgrade jumps so curves
  // stay accurate without aliasing while preserving sharp vertical steps at upgrades.
  function buildContinuousExactPts(absList, evalAtk, estMask, x0, x1, mode, xToPx, pxToX) {
    const startB = mode === 'eff' ? Math.max(1, x0) : x0;
    if (startB > x1) return [];
    let prevB = startB;
    let prevAtk = evalAtk(startB);
    const pts = [[xToPx(startB), transformAtk(mode, prevAtk, startB), estMask[startB] === 1, startB]];

    const emitSpan = (bStart, bEnd, atk) => {
      const pxA = xToPx(bStart);
      const pxB = xToPx(bEnd);
      const pxSpan = pxB - pxA;
      if (pxSpan > 10) {
        const steps = Math.ceil(pxSpan / 8);
        for (let k = 1; k < steps; k++) {
          const bMid = Math.max(bStart, Math.min(bEnd, Math.round(pxToX(pxA + (pxSpan * k) / steps))));
          if (bMid > bStart && bMid < bEnd) {
            pts.push([xToPx(bMid), transformAtk(mode, atk, bMid), estMask[bMid] === 1, bMid]);
          }
        }
      }
      pts.push([pxB, transformAtk(mode, atk, bEnd), estMask[bEnd] === 1, bEnd]);
    };

    for (const pt of absList) {
      if (pt.cost <= startB) continue;
      if (pt.cost > x1) break;
      emitSpan(prevB, pt.cost, prevAtk);
      pts.push([xToPx(pt.cost), transformAtk(mode, pt.atkAfter, pt.cost), estMask[pt.cost] === 1, pt.cost]);
      prevB = pt.cost;
      prevAtk = pt.atkAfter;
    }
    if (prevB < x1) emitSpan(prevB, x1, prevAtk);
    return pts;
  }

  function buildSmoothPts(prefArr, estMask, mode, pad, plotW, pxToX) {
    const pts = [];
    const pxSteps = Math.max(1, Math.floor(plotW));
    for (let i = 0; i <= pxSteps; i++) {
      const px = pad.left + i;
      const b0 = Math.max(0, Math.min(maxBudget, Math.floor(pxToX(px - 6))));
      const b1 = Math.max(b0 + 1, Math.min(maxBudget + 1, Math.ceil(pxToX(px + 6)) + 1));
      const bRaw = Math.max(0, Math.min(maxBudget, Math.round(pxToX(px))));
      const val = (prefArr[b1] - prefArr[b0]) / (b1 - b0);
      let y = val;
      if (mode === 'ceiling') {
        const avgEnv = optEnvPref
          ? (optEnvPref[b1] - optEnvPref[b0]) / (b1 - b0)
          : optEnvelope[bRaw];
        y = (val / avgEnv) * 100;
      } else if (mode === 'eff') {
        const avgB = Math.max(1, (b0 + b1 - 1) / 2);
        y = Math.max(0, (val - baseAtk) / avgB);
      }
      pts.push([px, y, estMask[bRaw] === 1, bRaw]);
    }
    return pts;
  }

  function getMinimapMetrics() {
    const pad = MINIMAP_PAD;
    const cssW = (minimapWrap && minimapWrap.clientWidth) || wrap.clientWidth || 680;
    const cssH = (minimapWrap && minimapWrap.clientHeight) || 48;
    const plotW = Math.max(1, cssW - pad.left - pad.right);
    const plotH = Math.max(1, cssH - pad.top - pad.bottom);
    const fullMax = Math.max(1, getDefaultMax());
    const toT = (b) => (state.logX ? Math.log(Math.max(0, b) + LOG_K) : b);
    const fromT = (t) => (state.logX ? Math.exp(t) - LOG_K : t);
    const tMin = toT(0);
    const tMax = toT(fullMax);
    const tSpan = Math.max(1e-6, tMax - tMin);
    const xToPx = (b) => pad.left + ((toT(Math.max(0, Math.min(fullMax, b))) - tMin) / tSpan) * plotW;
    const pxToX = (px) => {
      const frac = Math.max(0, Math.min(1, (px - pad.left) / plotW));
      return Math.max(0, Math.min(fullMax, fromT(tMin + frac * tSpan)));
    };
    return { pad, cssW, cssH, plotW, plotH, fullMax, tMin, tMax, tSpan, toT, fromT, xToPx, pxToX };
  }

  function drawMinimap() {
    if (!minimap) return;
    const ctx = minimap.getContext('2d');
    if (!ctx) return;
    const { pad, cssW, cssH, plotW, plotH, fullMax, xToPx, pxToX } = getMinimapMetrics();
    const dpr = Math.max(1, win.devicePixelRatio || 1);
    minimap.width = Math.round(cssW * dpr);
    minimap.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    // Subtle frame matching main chart horizontal plot region
    ctx.fillStyle = 'rgba(15, 17, 21, 0.55)';
    ctx.fillRect(pad.left, pad.top, plotW, plotH);
    ctx.strokeStyle = '#262b36';
    ctx.lineWidth = 1;
    ctx.strokeRect(pad.left + 0.5, pad.top + 0.5, Math.max(1, plotW - 1), Math.max(1, plotH - 1));

    ctx.font = '600 10px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
    ctx.fillStyle = '#7b8499';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText('Range', pad.left - 8, pad.top + plotH / 2);

    const mode = state.yMode;
    const isH2H = isHeadToHeadMode(mode);
    const stride = 3;
    const samplePxs = [];
    for (let i = 0; i < plotW; i += stride) samplePxs.push(pad.left + i);
    samplePxs.push(pad.left + plotW);

    const enabled = strategies.filter((s) => s.enabled);
    const h2h = isH2H ? getHeadToHead(enabled) : null;

    const buildMiniPts = (isOpt, s) => {
      if (isH2H) {
        const entry = h2h.byId.get(s.id);
        const prefArr = mode === 'rank' ? entry.rankPref : entry.leadPref;
        const halfPx = mode === 'rank' ? Math.max(2, stride / 2) : 18;
        const pts = [];
        for (const px of samplePxs) {
          const bMid = Math.max(0, Math.min(maxBudget, Math.round(pxToX(px))));
          pts.push([px, evalWindowAvg(prefArr, px, halfPx, pxToX), h2h.anyEst[bMid] === 1, bMid]);
        }
        return pts;
      }
      const prefArr = mode === 'rel' ? s.pref : isOpt ? optPrefAtk : s.prefAtk;
      const estMask = isOpt ? optIsEst : mode === 'rel' || mode === 'ceiling' ? s.isEst : s.ownIsEst;
      const pts = [];
      for (const px of samplePxs) {
        const b0 = Math.max(0, Math.min(maxBudget, Math.floor(pxToX(px - stride / 2))));
        const b1 = Math.max(b0 + 1, Math.min(maxBudget + 1, Math.ceil(pxToX(px + stride / 2)) + 1));
        const bMid = Math.max(0, Math.min(maxBudget, Math.round(pxToX(px))));
        const val = (prefArr[b1] - prefArr[b0]) / (b1 - b0);
        let y = val;
        if (mode === 'ceiling') {
          const avgEnv = optEnvPref
            ? (optEnvPref[b1] - optEnvPref[b0]) / (b1 - b0)
            : optEnvelope[bMid];
          y = (val / avgEnv) * 100;
        } else if (mode === 'eff') {
          const avgB = Math.max(1, (b0 + b1 - 1) / 2);
          y = Math.max(0, (val - baseAtk) / avgB);
        }
        pts.push([px, y, estMask[bMid] === 1, bMid]);
      }
      return pts;
    };

    const series = [];
    let minY = Infinity;
    let maxY = -Infinity;

    const track = (pts) => {
      for (const p of pts) {
        const y = p[1];
        if (!Number.isFinite(y)) continue;
        if (mode === 'eff' && y <= 0) continue;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    };

    if (mode !== 'rel' && !isH2H && state.showOptimal) {
      const pts = buildMiniPts(true, null);
      track(pts);
      series.push({ color: '#e6e8ee', alpha: 0.75, width: 1.25, fill: mode === 'abs', pts });
    }
    for (const s of enabled) {
      const pts = buildMiniPts(false, s);
      track(pts);
      series.push({ color: s.color, alpha: isH2H ? 0.55 : 0.35, width: 1, fill: false, pts });
    }

    const offsetStep = state.offsetLines ? 1.5 : 0;
    const maxOffset = offsetStep * Math.max(0, series.length - 1);
    const innerPlotH = Math.max(1, plotH - maxOffset);

    let yMin;
    let yMax;
    let miniLogY = false;
    let yToPx;
    if (mode === 'rank') {
      const yTop = 0.75;
      const yBot = Math.max(2, enabled.length) + 0.25;
      yToPx = (r) => pad.top + ((r - yTop) / (yBot - yTop)) * innerPlotH;
    } else if (mode === 'lead') {
      yMin = -6;
      yMax = 106;
      yToPx = (y) => pad.top + ((yMax - y) / (yMax - yMin)) * innerPlotH;
    } else if (mode === 'ceiling' || mode === 'rel') {
      const hi = Number.isFinite(maxY) ? Math.max(100, maxY) : 100;
      yMin = Number.isFinite(minY) ? Math.max(0, minY - 2) : 85;
      yMax = hi + Math.max(0.5, (hi - yMin) * 0.08);
    } else if (mode === 'abs') {
      yMin = 0;
      yMax = Number.isFinite(maxY) && maxY > 0 ? maxY * 1.06 : optAtk[fullMax] || 100;
    } else {
      if (!Number.isFinite(minY) || !Number.isFinite(maxY)) {
        minY = 0.2;
        maxY = 0.5;
      }
      if (maxY / Math.max(1e-4, minY) > 2.5) {
        miniLogY = true;
        yMin = Math.max(0.01, minY * 0.88);
        yMax = maxY * 1.15;
      } else {
        const span = Math.max(0.02, maxY - minY);
        yMin = Math.max(0, minY - span * 0.1);
        yMax = maxY + span * 0.1;
      }
    }
    if (!yToPx) {
      yToPx = miniLogY
        ? (y) => {
            const lMin = Math.log(yMin);
            const lMax = Math.log(yMax);
            return pad.top + ((lMax - Math.log(Math.max(yMin, y))) / Math.max(1e-9, lMax - lMin)) * innerPlotH;
          }
        : (y) => pad.top + ((yMax - y) / Math.max(1e-9, yMax - yMin)) * innerPlotH;
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(pad.left, pad.top, plotW, plotH);
    ctx.clip();

    for (let i = 0; i < series.length; i++) {
      const { color, alpha, width, fill, pts } = series[i];
      if (pts.length === 0) continue;
      const dy = i * offsetStep;
      if (fill) {
        ctx.fillStyle = 'rgba(230, 232, 238, 0.08)';
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pad.top + plotH);
        for (const p of pts) ctx.lineTo(p[0], yToPx(p[1]) + dy);
        ctx.lineTo(pts[pts.length - 1][0], pad.top + plotH);
        ctx.closePath();
        ctx.fill();
      }
      ctx.globalAlpha = state.offsetLines ? 0.9 : alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineJoin = 'round';
      strokeSegmented(ctx, pts, (y) => yToPx(y) + dy, state.hideVerticals && !state.smooth);
    }
    ctx.restore();

    // Current budget vertical marker
    if (currentBudget >= 0 && currentBudget <= fullMax) {
      const cx = xToPx(currentBudget);
      ctx.strokeStyle = 'rgba(110, 168, 254, 0.8)';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(cx, pad.top);
      ctx.lineTo(cx, pad.top + plotH);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Dimmed curtains outside active viewport + crisp handles
    const selL = xToPx(state.xMin);
    const selR = xToPx(state.xMax);
    const rightEdge = pad.left + plotW;
    ctx.fillStyle = 'rgba(15, 17, 21, 0.6)';
    if (selL > pad.left) ctx.fillRect(pad.left, pad.top, selL - pad.left, plotH);
    if (selR < rightEdge) ctx.fillRect(selR, pad.top, rightEdge - selR, plotH);

    const selW = Math.max(2, selR - selL);
    ctx.fillStyle = 'rgba(110, 168, 254, 0.14)';
    ctx.fillRect(selL, pad.top, selW, plotH);
    ctx.strokeStyle = 'rgba(110, 168, 254, 0.85)';
    ctx.lineWidth = 1;
    ctx.strokeRect(selL, pad.top + 0.5, selW, Math.max(1, plotH - 1));

    const drawHandle = (hx) => {
      const clampedX = Math.max(pad.left + 1.5, Math.min(rightEdge - 1.5, hx));
      ctx.fillStyle = '#6ea8fe';
      ctx.fillRect(clampedX - 1.5, pad.top + 6, 3, Math.max(8, plotH - 12));
    };
    drawHandle(selL);
    drawHandle(selR);
  }

  function draw() {
    syncModeUI();
    syncLegendAverages();
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { pad, cssW, cssH, plotW, plotH, xToPx, pxToX } = getPlotMetrics();
    const dpr = Math.max(1, win.devicePixelRatio || 1);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const mode = state.yMode;
    const isH2H = isHeadToHeadMode(mode);
    const x0 = Math.max(0, Math.min(maxBudget, Math.floor(state.xMin)));
    const x1 = Math.max(x0, Math.min(maxBudget, Math.floor(state.xMax)));
    const enabled = strategies.filter((s) => s.enabled);
    const h2h = isH2H ? getHeadToHead(enabled) : null;
    const seriesData = [];
    let minY = Infinity;
    let maxY = -Infinity;

    const track = (pts) => {
      for (const p of pts) {
        const y = p[1];
        if (!Number.isFinite(y)) continue;
        if (mode === 'eff' && y <= 0) continue;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    };

    const buildSeriesPts = (isOpt, s) => {
      if (mode === 'rank') {
        const h = h2h.byId.get(s.id);
        if (state.smooth) {
          const pts = [];
          const pxSteps = Math.max(1, Math.floor(plotW));
          for (let i = 0; i <= pxSteps; i++) {
            const px = pad.left + i;
            const bRaw = Math.max(0, Math.min(maxBudget, Math.round(pxToX(px))));
            pts.push([px, evalWindowAvg(h.rankPref, px, 12, pxToX), h2h.anyEst[bRaw] === 1, bRaw]);
          }
          return pts;
        }
        return buildExactPts(
          h.rankExactPts,
          x0,
          x1,
          h.rankArr[x0],
          h.rankArr[x1],
          h2h.anyEst[x0] === 1,
          h2h.anyEst[x1] === 1,
          'rankBefore',
          'rankAfter',
          xToPx
        );
      }
      if (mode === 'lead') {
        const h = h2h.byId.get(s.id);
        const halfPx = state.smooth ? 36 : 14;
        const pts = [];
        const pxSteps = Math.max(1, Math.floor(plotW));
        for (let i = 0; i <= pxSteps; i++) {
          const px = pad.left + i;
          const bRaw = Math.max(0, Math.min(maxBudget, Math.round(pxToX(px))));
          pts.push([px, evalWindowAvg(h.leadPref, px, halfPx, pxToX), h2h.anyEst[bRaw] === 1, bRaw]);
        }
        return pts;
      }
      const prefArr = mode === 'rel' ? s.pref : isOpt ? optPrefAtk : s.prefAtk;
      const estMask = isOpt ? optIsEst : mode === 'rel' || mode === 'ceiling' ? s.isEst : s.ownIsEst;
      if (state.smooth) {
        return buildSmoothPts(prefArr, estMask, mode, pad, plotW, pxToX);
      }
      if (mode === 'rel') {
        return buildExactPts(
          s.exactPts,
          x0,
          x1,
          (s.evalAt(x0).atk / optAtk[x0]) * 100,
          (s.evalAt(x1).atk / optAtk[x1]) * 100,
          estMask[x0] === 1,
          estMask[x1] === 1,
          'pctBefore',
          'pctAfter',
          xToPx
        );
      }
      if (mode === 'abs') {
        const list = isOpt ? optExactPts : s.absExactPts;
        const evalAtk = isOpt ? (b) => optAtk[b] : (b) => s.evalAt(b).atk;
        return buildExactPts(
          list,
          x0,
          x1,
          evalAtk(x0),
          evalAtk(x1),
          estMask[x0] === 1,
          estMask[x1] === 1,
          'atkBefore',
          'atkAfter',
          xToPx
        );
      }
      const list = isOpt ? optExactPts : s.absExactPts;
      const evalAtk = isOpt ? (b) => optAtk[b] : (b) => s.evalAt(b).atk;
      return buildContinuousExactPts(list, evalAtk, estMask, x0, x1, mode, xToPx, pxToX);
    };

    if (mode !== 'rel' && !isH2H && state.showOptimal) {
      const pts = buildSeriesPts(true, null);
      track(pts);
      seriesData.push({ color: '#e6e8ee', alpha: 0.75, pts });
    }

    for (const s of enabled) {
      const pts = buildSeriesPts(false, s);
      track(pts);
      seriesData.push({ color: s.color, alpha: isH2H ? 0.7 : 0.5, pts });
    }

    const lineW = state.thickLines ? (state.smooth ? 3.5 : 3) : (state.smooth ? 2 : 1.5);
    const offsetStep = state.offsetLines ? lineW + 1.5 : 0;
    const maxOffset = offsetStep * Math.max(0, seriesData.length - 1);
    const innerPlotH = Math.max(1, plotH - maxOffset);

    let yMin;
    let yMax;
    let yStep;
    let useLogY = false;
    let yToPx;
    if (mode === 'rank') {
      const K = Math.max(2, enabled.length);
      const yTop = 0.75;
      const yBot = K + 0.25;
      yToPx = (r) => pad.top + ((r - yTop) / (yBot - yTop)) * innerPlotH;
    } else if (mode === 'lead') {
      yMin = -4;
      yMax = 104;
      yStep = 25;
      yToPx = (y) => pad.top + ((yMax - y) / (yMax - yMin)) * innerPlotH;
    } else if (mode === 'ceiling' || mode === 'rel') {
      if (!Number.isFinite(minY)) minY = 90;
      const hi = Number.isFinite(maxY) ? Math.max(100, maxY) : 100;
      const rawRange = Math.max(0.5, hi - minY);
      yStep = rawRange <= 4 ? 1 : rawRange <= 10 ? 2 : rawRange <= 25 ? 5 : rawRange <= 55 ? 10 : 20;
      yMin = Math.max(0, Math.floor((minY - yStep * 0.6) / yStep) * yStep);
      yMax = hi + Math.max(0.5, (hi - yMin) * 0.05);
    } else if (mode === 'eff') {
      if (!Number.isFinite(minY) || !Number.isFinite(maxY)) {
        minY = 0.2;
        maxY = 0.5;
      }
      if (maxY / Math.max(1e-4, minY) > 2.5) {
        useLogY = true;
        yMin = Math.max(0.01, minY * 0.9);
        yMax = maxY * 1.12;
        yStep = 0.05;
      } else {
        const span = Math.max(0.02, maxY - minY);
        yStep = niceStep(span, 5);
        yMin = Math.max(0, Math.floor((minY - yStep * 0.35) / yStep) * yStep);
        yMax = Math.max(yMin + yStep, maxY + Math.max(yStep * 0.35, (maxY - yMin) * 0.06));
      }
    } else {
      if (!Number.isFinite(minY) || !Number.isFinite(maxY)) {
        minY = 0;
        maxY = optAtk[x1] || 100;
      }
      const span = Math.max(10, maxY - (x0 === 0 ? 0 : minY));
      yStep = niceStep(span, 5);
      yMin = x0 === 0 ? 0 : Math.min(minY, Math.max(0, Math.floor(minY / yStep) * yStep));
      yMax = Math.max(yMin + yStep, maxY + Math.max(yStep * 0.25, (maxY - yMin) * 0.06));
    }

    if (titleEl && mode === 'eff') {
      titleEl.textContent = useLogY ? `${TITLES.eff} · log Y` : TITLES.eff;
    }

    if (!yToPx) {
      yToPx = useLogY
        ? (y) => {
            const lMin = Math.log(yMin);
            const lMax = Math.log(yMax);
            return pad.top + ((lMax - Math.log(Math.max(yMin, y))) / Math.max(1e-9, lMax - lMin)) * innerPlotH;
          }
        : (y) => pad.top + ((yMax - y) / Math.max(1e-9, yMax - yMin)) * innerPlotH;
    }

    // Gridlines and Y labels
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const isPct = mode === 'ceiling' || mode === 'rel';
    if (mode === 'rank') {
      const ordinals = ['1st', '2nd', '3rd', '4th', '5th'];
      const K = Math.max(2, enabled.length);
      for (let r = 1; r <= K; r++) {
        const py = yToPx(r);
        ctx.strokeStyle = r === 1 ? 'rgba(230, 232, 238, 0.35)' : '#262b36';
        ctx.lineWidth = 1;
        ctx.setLineDash(r === 1 ? [4, 4] : []);
        ctx.beginPath();
        ctx.moveTo(pad.left, py);
        ctx.lineTo(pad.left + plotW, py);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = '#323846';
        ctx.beginPath();
        ctx.moveTo(pad.left - 3, py);
        ctx.lineTo(pad.left, py);
        ctx.stroke();
        ctx.fillStyle = r === 1 ? '#e6e8ee' : '#8b93a7';
        ctx.fillText(ordinals[r - 1] || `${r}th`, pad.left - 8, py);
      }
    } else if (mode === 'lead') {
      for (const y of [0, 25, 50, 75, 100]) {
        const py = yToPx(y);
        const isRef = y === 100;
        ctx.strokeStyle = isRef ? 'rgba(230, 232, 238, 0.35)' : '#262b36';
        ctx.lineWidth = 1;
        ctx.setLineDash(isRef ? [4, 4] : []);
        ctx.beginPath();
        ctx.moveTo(pad.left, py);
        ctx.lineTo(pad.left + plotW, py);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = '#323846';
        ctx.beginPath();
        ctx.moveTo(pad.left - 3, py);
        ctx.lineTo(pad.left, py);
        ctx.stroke();
        ctx.fillStyle = isRef ? '#e6e8ee' : '#8b93a7';
        ctx.fillText(`${y}%`, pad.left - 8, py);
      }
    } else if (useLogY) {
      const logCands = [0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 10];
      let lastPy = Infinity;
      for (const y of logCands) {
        if (y < yMin || y > yMax) continue;
        const py = yToPx(y);
        if (lastPy - py < 18) continue;
        ctx.strokeStyle = '#262b36';
        ctx.lineWidth = 1;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(pad.left, py);
        ctx.lineTo(pad.left + plotW, py);
        ctx.stroke();
        ctx.strokeStyle = '#323846';
        ctx.beginPath();
        ctx.moveTo(pad.left - 3, py);
        ctx.lineTo(pad.left, py);
        ctx.stroke();
        ctx.fillStyle = '#8b93a7';
        ctx.fillText(y < 1 ? y.toFixed(2).replace(/0$/, '') : String(y), pad.left - 8, py);
        lastPy = py;
      }
    } else {
      const yStart = isPct ? yMin : Math.ceil(yMin / yStep) * yStep;
      const yEnd = isPct ? 100 : yMax;
      const effDecimals = yStep < 0.05 ? 3 : 2;
      for (let y = yStart; y <= yEnd + 1e-6; y += yStep) {
        const py = yToPx(y);
        const isRef = isPct && y === 100;
        ctx.strokeStyle = isRef ? 'rgba(230, 232, 238, 0.35)' : '#262b36';
        ctx.lineWidth = 1;
        ctx.setLineDash(isRef ? [4, 4] : []);
        ctx.beginPath();
        ctx.moveTo(pad.left, py);
        ctx.lineTo(pad.left + plotW, py);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = '#323846';
        ctx.beginPath();
        ctx.moveTo(pad.left - 3, py);
        ctx.lineTo(pad.left, py);
        ctx.stroke();
        ctx.fillStyle = isRef ? '#e6e8ee' : '#8b93a7';
        const label = isPct ? `${y}%` : mode === 'eff' ? y.toFixed(effDecimals) : fmtFeedShort(y);
        ctx.fillText(label, pad.left - 8, py);
      }
    }
    ctx.setLineDash([]);

    // X labels
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#8b93a7';
    const xTicks = computeNiceTicks(state.xMin, state.xMax, state.logX, maxBudget);
    let lastLabelRight = -Infinity;
    for (const tx of xTicks) {
      const px = xToPx(tx);
      const label = fmtFeedShort(tx);
      const halfW = Math.max(16, label.length * 3.6);
      if (px - halfW < lastLabelRight + 8) continue;
      ctx.strokeStyle = 'rgba(38, 43, 54, 0.6)';
      ctx.beginPath();
      ctx.moveTo(px, pad.top);
      ctx.lineTo(px, pad.top + plotH);
      ctx.stroke();
      ctx.strokeStyle = '#323846';
      ctx.beginPath();
      ctx.moveTo(px, pad.top + plotH);
      ctx.lineTo(px, pad.top + plotH + 3);
      ctx.stroke();
      ctx.fillText(label, px, pad.top + plotH + 7);
      lastLabelRight = px + halfW;
    }

    // Crisp axis lines
    ctx.strokeStyle = '#323846';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad.left + 0.5, pad.top);
    ctx.lineTo(pad.left + 0.5, pad.top + plotH + 0.5);
    ctx.lineTo(pad.left + plotW, pad.top + plotH + 0.5);
    ctx.stroke();

    // Axis titles
    const yAxisLabels = {
      abs: 'Total ATK',
      ceiling: '% of Smooth Ceiling',
      eff: useLogY ? 'ATK / Feed (log)' : 'ATK / Feed',
      rel: '% of Optimal',
      rank: 'Rank (1st = best)',
      lead: '% Time in Lead'
    };
    ctx.font = '600 11px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
    ctx.fillStyle = '#9aa3b8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.save();
    ctx.translate(13, pad.top + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(yAxisLabels[mode] || 'Total ATK', 0, 0);
    ctx.restore();

    ctx.textBaseline = 'top';
    ctx.fillText(state.logX ? 'Total Pet Feed (log scale)' : 'Total Pet Feed', pad.left + plotW / 2, pad.top + plotH + 26);

    // Current budget vertical marker
    if (currentBudget >= state.xMin && currentBudget <= state.xMax) {
      const cx = xToPx(currentBudget);
      ctx.strokeStyle = 'rgba(110, 168, 254, 0.75)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, pad.top);
      ctx.lineTo(cx, pad.top + plotH);
      ctx.stroke();
      ctx.setLineDash([]);
      const labelX = Math.max(pad.left + 14, Math.min(pad.left + plotW - 14, cx));
      ctx.font = '600 10px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
      ctx.fillStyle = '#6ea8fe';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText('You', labelX, pad.top - 5);
    }

    // Drag zoom selection box
    if (state.dragStartX !== null && state.dragCurX !== null) {
      const a = Math.max(pad.left, Math.min(pad.left + plotW, Math.min(state.dragStartX, state.dragCurX)));
      const b = Math.max(pad.left, Math.min(pad.left + plotW, Math.max(state.dragStartX, state.dragCurX)));
      if (b - a >= 2) {
        ctx.fillStyle = 'rgba(110, 168, 254, 0.16)';
        ctx.fillRect(a, pad.top, b - a, plotH);
        ctx.strokeStyle = 'rgba(110, 168, 254, 0.6)';
        ctx.strokeRect(a, pad.top, b - a, plotH);
      }
    }

    // Strategy lines (solid for verified data, dotted when extrapolated levels are used)
    ctx.save();
    ctx.beginPath();
    ctx.rect(pad.left, pad.top, plotW, plotH);
    ctx.clip();
    for (let i = 0; i < seriesData.length; i++) {
      const { color, alpha, pts } = seriesData[i];
      if (pts.length === 0) continue;
      const dy = i * offsetStep;
      ctx.globalAlpha = state.offsetLines ? 1 : alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = lineW;
      ctx.lineJoin = 'round';
      strokeSegmented(ctx, pts, (y) => yToPx(y) + dy, state.hideVerticals && !state.smooth);
    }

    // Hover crosshair and exact dots (clipped so eff spikes above yMax don't bleed out)
    if (state.hoverBudget !== null && state.hoverBudget >= state.xMin && state.hoverBudget <= state.xMax) {
      const hx = xToPx(state.hoverBudget);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(230, 232, 238, 0.4)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, pad.top);
      ctx.lineTo(hx, pad.top + plotH);
      ctx.stroke();

      const b = Math.max(0, Math.min(maxBudget, Math.round(state.hoverBudget)));
      let dotIdx = 0;
      if (mode !== 'rel' && !isH2H && state.showOptimal) {
        ctx.fillStyle = '#e6e8ee';
        ctx.beginPath();
        ctx.arc(hx, yToPx(transformAtk(mode, optAtk[b], b)) + dotIdx * offsetStep, 3.5, 0, Math.PI * 2);
        ctx.fill();
        dotIdx++;
      }
      for (const s of enabled) {
        let yVal;
        if (mode === 'rank') {
          const h = h2h.byId.get(s.id);
          yVal = state.smooth ? evalWindowAvg(h.rankPref, hx, 12, pxToX) : h.rankArr[b];
        } else if (mode === 'lead') {
          const h = h2h.byId.get(s.id);
          yVal = evalWindowAvg(h.leadPref, hx, state.smooth ? 36 : 14, pxToX);
        } else {
          yVal = transformAtk(mode, s.evalAt(b).atk, b);
        }
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(hx, yToPx(yVal) + dotIdx * offsetStep, 3.5, 0, Math.PI * 2);
        ctx.fill();
        dotIdx++;
      }
    }
    ctx.restore();

    drawMinimap();
  }

  function renderLegend() {
    legend.innerHTML = '';
    legendAvgEls.clear();
    const doc = legend.ownerDocument || document;

    const optBtn = doc.createElement('button');
    optBtn.type = 'button';
    optBtn.className = `legend-btn${state.showOptimal ? '' : ' off'}`;
    optBtn.title = 'Click to show/hide';
    optBtn.hidden = state.yMode === 'rel';
    const optDot = doc.createElement('span');
    optDot.className = 'legend-dot';
    optDot.style.background = '#e6e8ee';
    optBtn.appendChild(optDot);
    optBtn.appendChild(doc.createTextNode ? doc.createTextNode('Optimal') : 'Optimal');
    optBtn.addEventListener('click', () => {
      state.showOptimal = !state.showOptimal;
      optBtn.classList.toggle('off', !state.showOptimal);
      draw();
    });
    legend.appendChild(optBtn);
    optLegendBtn = optBtn;

    for (const s of strategies) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = `legend-btn${s.enabled ? '' : ' off'}`;
      btn.title = 'Click to show/hide';
      const dot = doc.createElement('span');
      dot.className = 'legend-dot';
      dot.style.background = s.color;
      const avg = doc.createElement('span');
      avg.className = 'muted';
      avg.textContent = `· ${s.avgPct.toFixed(2)}%`;
      btn.appendChild(dot);
      btn.appendChild(doc.createTextNode ? doc.createTextNode(`${s.name} `) : `${s.name} `);
      btn.appendChild(avg);
      legendAvgEls.set(s.id, avg);
      btn.addEventListener('click', () => {
        s.enabled = !s.enabled;
        btn.classList.toggle('off', !s.enabled);
        if (state.hoverBudget !== null) updateTooltip(state.hoverBudget);
        draw();
      });
      legend.appendChild(btn);
    }
  }

  function resetZoom() {
    state.xMin = 0;
    state.xMax = getDefaultMax();
    draw();
  }

  function focusBudget() {
    const [a, b] = getFocusBounds();
    if (b > verifiedMaxBudget) state.fullRange = true;
    state.xMin = a;
    state.xMax = b;
    draw();
  }

  function setBudget(budget) {
    currentBudget = budget;
    if (budget > state.xMax && !state.fullRange) {
      state.fullRange = true;
      state.xMax = maxBudget;
    }
  }

  if (modeSelect) {
    modeSelect.addEventListener('change', () => {
      state.yMode = modeSelect.value;
      if (state.hoverBudget !== null) updateTooltip(state.hoverBudget);
      draw();
    });
  }
  btnSmooth.addEventListener('click', () => {
    state.smooth = true;
    draw();
  });
  btnExact.addEventListener('click', () => {
    state.smooth = false;
    draw();
  });
  btnLog.addEventListener('click', () => {
    state.logX = !state.logX;
    draw();
  });
  if (btnOffset) {
    btnOffset.addEventListener('click', () => {
      state.offsetLines = !state.offsetLines;
      draw();
    });
  }
  if (btnThick) {
    btnThick.addEventListener('click', () => {
      state.thickLines = !state.thickLines;
      draw();
    });
  }
  if (btnNoVert) {
    btnNoVert.addEventListener('click', () => {
      state.hideVerticals = !state.hideVerticals;
      draw();
    });
  }
  if (btnFocus) {
    btnFocus.addEventListener('click', focusBudget);
  }
  if (btnFullRange) {
    btnFullRange.addEventListener('click', () => {
      state.fullRange = !state.fullRange;
      state.xMin = 0;
      state.xMax = getDefaultMax();
      draw();
    });
  }
  btnResetZoom.addEventListener('click', resetZoom);
  canvas.addEventListener('dblclick', resetZoom);

  canvas.addEventListener('pointerdown', (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    state.dragStartX = x;
    state.dragCurX = x;
    if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const { pxToX } = getPlotMetrics();
    if (state.dragStartX !== null) {
      state.dragCurX = x;
    }
    const b = Math.round(pxToX(x));
    state.hoverBudget = b;
    updateTooltip(b);
    draw();
  });
  canvas.addEventListener('pointerup', () => {
    if (state.dragStartX !== null && state.dragCurX !== null) {
      const dist = Math.abs(state.dragCurX - state.dragStartX);
      if (dist >= 6) {
        const { pxToX } = getPlotMetrics();
        const a = Math.floor(pxToX(Math.min(state.dragStartX, state.dragCurX)));
        const b = Math.ceil(pxToX(Math.max(state.dragStartX, state.dragCurX)));
        if (b - a >= 50) {
          state.xMin = a;
          state.xMax = b;
        }
      }
    }
    state.dragStartX = null;
    state.dragCurX = null;
    draw();
  });
  canvas.addEventListener('pointerleave', () => {
    if (state.dragStartX === null) {
      state.hoverBudget = null;
      tooltip.hidden = true;
      draw();
    }
  });

  if (minimap) {
    const HANDLE_HIT = 8;
    const MIN_SPAN = 50;
    let miniDrag = null;

    const hitMode = (x, selL, selR) => {
      if (Math.abs(x - selL) <= HANDLE_HIT) return 'resize-left';
      if (Math.abs(x - selR) <= HANDLE_HIT) return 'resize-right';
      if (x > selL && x < selR) return 'pan';
      return 'brush';
    };

    minimap.addEventListener('pointerdown', (e) => {
      const rect = minimap.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const m = getMinimapMetrics();
      const selL = m.xToPx(state.xMin);
      const selR = m.xToPx(state.xMax);
      const mode = hitMode(x, selL, selR);
      miniDrag = {
        mode,
        startX: x,
        curX: x,
        startMin: state.xMin,
        startMax: state.xMax,
        startTMin: m.toT(state.xMin),
        startTMax: m.toT(state.xMax)
      };
      if (minimap.style) minimap.style.cursor = mode === 'pan' ? 'grabbing' : mode === 'brush' ? 'crosshair' : 'ew-resize';
      if (minimap.setPointerCapture) minimap.setPointerCapture(e.pointerId);
    });

    minimap.addEventListener('pointermove', (e) => {
      const rect = minimap.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const m = getMinimapMetrics();
      if (!miniDrag) {
        if (minimap.style) {
          const mode = hitMode(x, m.xToPx(state.xMin), m.xToPx(state.xMax));
          minimap.style.cursor = mode === 'pan' ? 'grab' : mode === 'brush' ? 'crosshair' : 'ew-resize';
        }
        return;
      }
      miniDrag.curX = x;
      if (miniDrag.mode === 'pan') {
        const dt = ((x - miniDrag.startX) / m.plotW) * m.tSpan;
        let t0 = miniDrag.startTMin + dt;
        let t1 = miniDrag.startTMax + dt;
        if (t0 < m.tMin) {
          t1 += m.tMin - t0;
          t0 = m.tMin;
        }
        if (t1 > m.tMax) {
          t0 -= t1 - m.tMax;
          t1 = m.tMax;
        }
        state.xMin = Math.max(0, Math.round(m.fromT(t0)));
        state.xMax = Math.min(m.fullMax, Math.max(state.xMin + MIN_SPAN, Math.round(m.fromT(t1))));
        draw();
      } else if (miniDrag.mode === 'resize-left') {
        const b = Math.round(m.pxToX(x));
        state.xMin = Math.max(0, Math.min(state.xMax - MIN_SPAN, b));
        draw();
      } else if (miniDrag.mode === 'resize-right') {
        const b = Math.round(m.pxToX(x));
        state.xMax = Math.min(m.fullMax, Math.max(state.xMin + MIN_SPAN, b));
        draw();
      } else if (miniDrag.mode === 'brush' && Math.abs(x - miniDrag.startX) >= 6) {
        const a = Math.floor(m.pxToX(Math.min(miniDrag.startX, x)));
        const b = Math.ceil(m.pxToX(Math.max(miniDrag.startX, x)));
        if (b - a >= MIN_SPAN) {
          state.xMin = a;
          state.xMax = b;
          draw();
        }
      }
    });

    const endMiniDrag = () => {
      if (!miniDrag) return;
      if (miniDrag.mode === 'brush' && Math.abs(miniDrag.curX - miniDrag.startX) < 6) {
        const m = getMinimapMetrics();
        const tHalf = (miniDrag.startTMax - miniDrag.startTMin) / 2;
        const tCenter = m.toT(m.pxToX(miniDrag.curX));
        let t0 = tCenter - tHalf;
        let t1 = tCenter + tHalf;
        if (t0 < m.tMin) {
          t1 += m.tMin - t0;
          t0 = m.tMin;
        }
        if (t1 > m.tMax) {
          t0 -= t1 - m.tMax;
          t1 = m.tMax;
        }
        state.xMin = Math.max(0, Math.round(m.fromT(t0)));
        state.xMax = Math.min(m.fullMax, Math.max(state.xMin + MIN_SPAN, Math.round(m.fromT(t1))));
        draw();
      }
      miniDrag = null;
      if (minimap.style) minimap.style.cursor = 'grab';
    };

    minimap.addEventListener('pointerup', endMiniDrag);
    minimap.addEventListener('pointercancel', endMiniDrag);
    minimap.addEventListener('dblclick', resetZoom);
  }

  if (ResizeObserverCtor) {
    const ro = new ResizeObserverCtor(() => draw());
    ro.observe(wrap);
    if (minimapWrap) ro.observe(minimapWrap);
  }
  win.addEventListener('resize', draw);
  renderLegend();
  syncModeUI();

  return { draw, resetZoom, focusBudget, setBudget, state, updateTooltip };
}
