export const LOG_K = 100;

export function fmtFeedShort(n) {
  if (n === 0) return '0';
  if (n >= 1000) {
    const k = n / 1000;
    return `${Number.isInteger(k) ? k : k.toFixed(1).replace(/\.0$/, '')}k`;
  }
  return String(Math.round(n));
}

export function computeNiceTicks(xMin, xMax, logX, maxBudget) {
  if (logX) {
    const cands = [0, 100, 300, 1000, 3000, 10000, 30000, 80000, 150000, 300000, maxBudget];
    return cands.filter((c, i) => c >= xMin && c <= xMax && cands.indexOf(c) === i);
  }
  const span = Math.max(1, xMax - xMin);
  const rough = span / 6;
  const pow = Math.pow(10, Math.floor(Math.log10(rough)));
  const mult = rough / pow;
  const step = mult <= 1 ? pow : mult <= 2 ? 2 * pow : mult <= 5 ? 5 * pow : 10 * pow;
  const ticks = [];
  let v = Math.ceil(xMin / step) * step;
  while (v <= xMax) {
    ticks.push(v);
    v += step;
  }
  return ticks;
}

function niceStep(span, targetTicks = 5) {
  const rough = Math.max(1, span) / targetTicks;
  const pow = Math.pow(10, Math.floor(Math.log10(rough)));
  const mult = rough / pow;
  return mult <= 1 ? pow : mult <= 2 ? 2 * pow : mult <= 5 ? 5 * pow : 10 * pow;
}

function strokeSegmented(ctx, pts, yToPx) {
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
      ctx.lineTo(pts[i][0], yToPx(pts[i][1]));
    }
    ctx.stroke();
    segStart = segEnd;
  }
  ctx.setLineDash([]);
}

export function createChart({
  canvas,
  wrap,
  legend,
  tooltip,
  titleEl,
  btnAbs,
  btnRel,
  btnSmooth,
  btnExact,
  btnLog,
  btnFullRange,
  btnResetZoom,
  strategies,
  optAtk,
  optIsEst,
  optPrefAtk,
  optExactPts,
  maxBudget,
  verifiedMaxBudget = maxBudget,
  verifiedMaxLv = 56,
  solve,
  fmt,
  win = window,
  ResizeObserverCtor = typeof ResizeObserver !== 'undefined' ? ResizeObserver : undefined
}) {
  const state = {
    relative: false,
    smooth: false,
    logX: false,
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

  function getDefaultMax() {
    return state.fullRange ? maxBudget : verifiedMaxBudget;
  }

  function getPlotMetrics() {
    const pad = { top: 14, right: 14, bottom: 26, left: 48 };
    const cssW = wrap.clientWidth || 680;
    const cssH = wrap.clientHeight || 270;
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
    if (titleEl) {
      titleEl.textContent = state.relative
        ? 'ATK Relative to Optimal (% of Optimal vs. Pet Feed)'
        : 'Total ATK vs. Pet Feed';
    }
    if (btnAbs) btnAbs.classList.toggle('active', !state.relative);
    if (btnRel) btnRel.classList.toggle('active', state.relative);
    btnSmooth.classList.toggle('active', state.smooth);
    btnExact.classList.toggle('active', !state.smooth);
    btnLog.classList.toggle('active', state.logX);
    if (btnFullRange) btnFullRange.classList.toggle('active', state.fullRange);
    if (optLegendBtn) optLegendBtn.hidden = state.relative;
  }

  function syncLegendAverages() {
    const x0 = Math.max(0, Math.min(maxBudget, Math.floor(state.xMin)));
    const x1 = Math.max(x0, Math.min(maxBudget, Math.floor(state.xMax)));
    const count = x1 - x0 + 1;
    for (const s of strategies) {
      const el = legendAvgEls.get(s.id);
      if (!el) continue;
      const avg = (s.pref[x1 + 1] - s.pref[x0]) / count;
      el.textContent = `· ${avg.toFixed(2)}%`;
    }
  }

  function updateTooltip(budget) {
    const b = Math.max(0, Math.min(maxBudget, Math.round(budget)));
    const { best } = solve(b);
    const { pad, cssW, xToPx } = getPlotMetrics();
    const enabled = strategies.filter((s) => s.enabled);

    const rowsHtml = enabled.map((s) => {
      const r = s.evalAt(b);
      const pct = ((r.atk / best.atk) * 100).toFixed(2);
      const diff = r.atk - best.atk;
      const est = r.lvs[0] > verifiedMaxLv ? ' <span class="warn">est.</span>' : '';
      return `<div class="tt-row">
        <span class="tt-name"><span class="legend-dot" style="background:${s.color}"></span>${s.name}</span>
        <span class="mono">${fmt(r.atk)} <span class="muted">(${pct}% · ${r.lvs.join('/')} · ${diff === 0 ? '±0' : fmt(diff)})</span>${est}</span>
      </div>`;
    }).join('');

    const optEst = best.lvs[0] > verifiedMaxLv ? ' <span class="warn">est.</span>' : '';
    tooltip.innerHTML =
      `<div class="tt-head mono">${fmt(b)} feed · Opt ${best.lvs.join(' / ')} (${fmt(best.atk)} ATK)${optEst}</div>` +
      (rowsHtml || '<div class="muted">No strategies visible.</div>');
    tooltip.hidden = false;

    const hx = xToPx(b);
    const tipW = tooltip.offsetWidth || 280;
    const placeLeft = hx + 14 + tipW > cssW ? Math.max(pad.left, hx - tipW - 14) : hx + 14;
    tooltip.style.left = `${placeLeft}px`;
  }

  function buildExactPts(exactList, x0, x1, startY, endY, startEst, endEst, yBeforeKey, yAfterKey, xToPx) {
    const pts = [[xToPx(x0), startY, startEst]];
    for (const pt of exactList) {
      if (pt.cost <= x0) continue;
      if (pt.cost > x1) break;
      const px = xToPx(pt.cost);
      pts.push([px, pt[yBeforeKey], pt.isEstBefore], [px, pt[yAfterKey], pt.isEstAfter]);
    }
    pts.push([xToPx(x1), endY, endEst]);
    return pts;
  }

  function buildSmoothPts(prefArr, estMask, pad, plotW, pxToX) {
    const pts = [];
    const pxSteps = Math.max(1, Math.floor(plotW));
    for (let i = 0; i <= pxSteps; i++) {
      const px = pad.left + i;
      const b0 = Math.max(0, Math.min(maxBudget, Math.floor(pxToX(px - 6))));
      const b1 = Math.max(b0 + 1, Math.min(maxBudget + 1, Math.ceil(pxToX(px + 6)) + 1));
      const bMid = Math.max(0, Math.min(maxBudget, Math.round(pxToX(px))));
      pts.push([px, (prefArr[b1] - prefArr[b0]) / (b1 - b0), estMask[bMid] === 1]);
    }
    return pts;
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

    const x0 = Math.max(0, Math.min(maxBudget, Math.floor(state.xMin)));
    const x1 = Math.max(x0, Math.min(maxBudget, Math.floor(state.xMax)));
    const enabled = strategies.filter((s) => s.enabled);
    const seriesData = [];
    let minY = Infinity;
    let maxY = -Infinity;

    const track = (pts) => {
      for (const p of pts) {
        if (p[1] < minY) minY = p[1];
        if (p[1] > maxY) maxY = p[1];
      }
    };

    if (!state.relative && state.showOptimal) {
      const pts = state.smooth
        ? buildSmoothPts(optPrefAtk, optIsEst, pad, plotW, pxToX)
        : buildExactPts(
            optExactPts,
            x0,
            x1,
            optAtk[x0],
            optAtk[x1],
            optIsEst[x0] === 1,
            optIsEst[x1] === 1,
            'atkBefore',
            'atkAfter',
            xToPx
          );
      track(pts);
      seriesData.push({ color: '#e6e8ee', alpha: 0.75, pts });
    }

    for (const s of enabled) {
      let pts;
      if (state.relative) {
        pts = state.smooth
          ? buildSmoothPts(s.pref, s.isEst, pad, plotW, pxToX)
          : buildExactPts(
              s.exactPts,
              x0,
              x1,
              (s.evalAt(x0).atk / optAtk[x0]) * 100,
              (s.evalAt(x1).atk / optAtk[x1]) * 100,
              s.isEst[x0] === 1,
              s.isEst[x1] === 1,
              'pctBefore',
              'pctAfter',
              xToPx
            );
      } else {
        pts = state.smooth
          ? buildSmoothPts(s.prefAtk, s.ownIsEst, pad, plotW, pxToX)
          : buildExactPts(
              s.absExactPts,
              x0,
              x1,
              s.evalAt(x0).atk,
              s.evalAt(x1).atk,
              s.ownIsEst[x0] === 1,
              s.ownIsEst[x1] === 1,
              'atkBefore',
              'atkAfter',
              xToPx
            );
      }
      track(pts);
      seriesData.push({ color: s.color, alpha: 0.5, pts });
    }

    let yMin;
    let yMax;
    let yStep;
    if (state.relative) {
      if (!Number.isFinite(minY)) minY = 90;
      const rawRange = Math.max(0.5, 100 - minY);
      yStep = rawRange <= 4 ? 1 : rawRange <= 10 ? 2 : rawRange <= 25 ? 5 : rawRange <= 55 ? 10 : 20;
      yMin = Math.max(0, Math.floor((minY - yStep * 0.6) / yStep) * yStep);
      yMax = 100.5;
    } else {
      if (!Number.isFinite(minY) || !Number.isFinite(maxY)) {
        minY = 0;
        maxY = optAtk[x1] || 100;
      }
      const span = Math.max(10, maxY - (x0 === 0 ? 0 : minY));
      yStep = niceStep(span, 5);
      yMin = x0 === 0 ? 0 : Math.max(0, Math.floor(minY / yStep) * yStep);
      yMax = Math.max(yMin + yStep, maxY + yStep * 0.25);
    }
    const yToPx = (y) => pad.top + ((yMax - y) / (yMax - yMin)) * plotH;

    // Gridlines and Y labels
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const yStart = state.relative ? yMin : Math.ceil(yMin / yStep) * yStep;
    const yEnd = state.relative ? 100 : yMax;
    for (let y = yStart; y <= yEnd + 1e-6; y += yStep) {
      const py = yToPx(y);
      const isOptRef = state.relative && y === 100;
      ctx.strokeStyle = isOptRef ? 'rgba(230, 232, 238, 0.35)' : '#262b36';
      ctx.lineWidth = 1;
      ctx.setLineDash(isOptRef ? [4, 4] : []);
      ctx.beginPath();
      ctx.moveTo(pad.left, py);
      ctx.lineTo(pad.left + plotW, py);
      ctx.stroke();
      ctx.fillStyle = isOptRef ? '#e6e8ee' : '#8b93a7';
      ctx.fillText(state.relative ? `${y}%` : fmtFeedShort(y), pad.left - 6, py);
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
      if (px < lastLabelRight + 8) continue;
      ctx.strokeStyle = 'rgba(38, 43, 54, 0.6)';
      ctx.beginPath();
      ctx.moveTo(px, pad.top);
      ctx.lineTo(px, pad.top + plotH);
      ctx.stroke();
      ctx.fillText(fmtFeedShort(tx), px, pad.top + plotH + 7);
      lastLabelRight = px + 22;
    }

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
    for (const { color, alpha, pts } of seriesData) {
      if (pts.length === 0) continue;
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = state.smooth ? 2 : 1.5;
      ctx.lineJoin = 'round';
      strokeSegmented(ctx, pts, yToPx);
    }
    ctx.restore();

    // Hover crosshair and exact dots
    if (state.hoverBudget !== null && state.hoverBudget >= state.xMin && state.hoverBudget <= state.xMax) {
      const hx = xToPx(state.hoverBudget);
      ctx.strokeStyle = 'rgba(230, 232, 238, 0.4)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, pad.top);
      ctx.lineTo(hx, pad.top + plotH);
      ctx.stroke();

      const b = Math.max(0, Math.min(maxBudget, Math.round(state.hoverBudget)));
      const curOpt = optAtk[b];
      if (!state.relative && state.showOptimal) {
        ctx.fillStyle = '#e6e8ee';
        ctx.beginPath();
        ctx.arc(hx, yToPx(curOpt), 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const s of enabled) {
        const atk = s.evalAt(b).atk;
        const yVal = state.relative ? (atk / curOpt) * 100 : atk;
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(hx, yToPx(yVal), 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    btnResetZoom.hidden = state.xMin === 0 && state.xMax === getDefaultMax();
  }

  function renderLegend() {
    legend.innerHTML = '';
    legendAvgEls.clear();
    const doc = legend.ownerDocument || document;

    const optBtn = doc.createElement('button');
    optBtn.type = 'button';
    optBtn.className = `legend-btn${state.showOptimal ? '' : ' off'}`;
    optBtn.hidden = state.relative;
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

  function setBudget(budget) {
    currentBudget = budget;
    if (budget > state.xMax && !state.fullRange) {
      state.fullRange = true;
      state.xMax = maxBudget;
    }
  }

  if (btnAbs) {
    btnAbs.addEventListener('click', () => {
      state.relative = false;
      draw();
    });
  }
  if (btnRel) {
    btnRel.addEventListener('click', () => {
      state.relative = true;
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

  if (ResizeObserverCtor) {
    new ResizeObserverCtor(() => draw()).observe(wrap);
  }
  win.addEventListener('resize', draw);
  renderLegend();
  syncModeUI();

  return { draw, resetZoom, setBudget, state, updateTooltip };
}
