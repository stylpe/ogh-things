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
    const cands = [0, 100, 300, 1000, 3000, 10000, 30000, 80000, maxBudget];
    return cands.filter((c) => c >= xMin && c <= xMax);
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

export function createChart({
  canvas,
  wrap,
  legend,
  tooltip,
  btnSmooth,
  btnExact,
  btnLog,
  btnResetZoom,
  strategies,
  optAtk,
  maxBudget,
  solve,
  lookupStep,
  fmt,
  win = window,
  ResizeObserverCtor = typeof ResizeObserver !== 'undefined' ? ResizeObserver : undefined
}) {
  const state = {
    smooth: true,
    logX: false,
    xMin: 0,
    xMax: maxBudget,
    hoverBudget: null,
    dragStartX: null,
    dragCurX: null
  };
  let currentBudget = 0;

  function getPlotMetrics() {
    const pad = { top: 14, right: 14, bottom: 26, left: 44 };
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

  function updateTooltip(budget) {
    const b = Math.max(0, Math.min(maxBudget, Math.round(budget)));
    const { best } = solve(b);
    const { pad, cssW, xToPx } = getPlotMetrics();
    const enabled = strategies.filter((s) => s.enabled);

    const rowsHtml = enabled.map((s) => {
      const r = lookupStep(s.steps, b);
      const pct = ((r.atk / best.atk) * 100).toFixed(2);
      const diff = r.atk - best.atk;
      return `<div class="tt-row">
        <span class="tt-name"><span class="legend-dot" style="background:${s.color}"></span>${s.name}</span>
        <span class="mono">${pct}% <span class="muted">(${r.lvs.join('/')} · ${diff === 0 ? '±0' : fmt(diff)})</span></span>
      </div>`;
    }).join('');

    tooltip.innerHTML =
      `<div class="tt-head mono">${fmt(b)} feed · Opt ${best.lvs.join(' / ')} (${fmt(best.atk)} ATK)</div>` +
      (rowsHtml || '<div class="muted">No strategies visible.</div>');
    tooltip.hidden = false;

    const hx = xToPx(b);
    const tipW = tooltip.offsetWidth || 260;
    const placeLeft = hx + 14 + tipW > cssW ? Math.max(pad.left, hx - tipW - 14) : hx + 14;
    tooltip.style.left = `${placeLeft}px`;
  }

  function draw() {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { pad, cssW, cssH, plotW, plotH, xToPx, pxToX } = getPlotMetrics();
    const dpr = Math.max(1, win.devicePixelRatio || 1);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const enabled = strategies.filter((s) => s.enabled);
    const seriesData = [];
    let minY = Infinity;

    for (const s of enabled) {
      if (state.smooth) {
        const pts = [];
        const pxSteps = Math.max(1, Math.floor(plotW));
        for (let i = 0; i <= pxSteps; i++) {
          const px = pad.left + i;
          const b0 = Math.max(0, Math.min(maxBudget, Math.floor(pxToX(px - 6))));
          const b1 = Math.max(b0 + 1, Math.min(maxBudget + 1, Math.ceil(pxToX(px + 6)) + 1));
          const y = (s.pref[b1] - s.pref[b0]) / (b1 - b0);
          if (y < minY) minY = y;
          pts.push([px, y]);
        }
        seriesData.push({ s, pts });
      } else {
        const x0 = Math.max(0, Math.min(maxBudget, Math.floor(state.xMin)));
        const x1 = Math.max(x0, Math.min(maxBudget, Math.floor(state.xMax)));
        const startY = (lookupStep(s.steps, x0).atk / optAtk[x0]) * 100;
        if (startY < minY) minY = startY;
        const pts = [[xToPx(x0), startY]];
        for (const pt of s.exactPts) {
          if (pt.cost <= x0) continue;
          if (pt.cost > x1) break;
          const px = xToPx(pt.cost);
          if (pt.pctBefore < minY) minY = pt.pctBefore;
          if (pt.pctAfter < minY) minY = pt.pctAfter;
          pts.push([px, pt.pctBefore], [px, pt.pctAfter]);
        }
        const endY = (lookupStep(s.steps, x1).atk / optAtk[x1]) * 100;
        if (endY < minY) minY = endY;
        pts.push([xToPx(x1), endY]);
        seriesData.push({ s, pts });
      }
    }

    if (!Number.isFinite(minY)) minY = 90;
    const rawRange = Math.max(0.5, 100 - minY);
    const yStep = rawRange <= 4 ? 1 : rawRange <= 10 ? 2 : rawRange <= 25 ? 5 : rawRange <= 55 ? 10 : 20;
    const yMin = Math.max(0, Math.floor((minY - yStep * 0.6) / yStep) * yStep);
    const yMax = 100.5;
    const yToPx = (y) => pad.top + ((yMax - y) / (yMax - yMin)) * plotH;

    // Gridlines and Y labels
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let y = yMin; y <= 100; y += yStep) {
      const py = yToPx(y);
      ctx.strokeStyle = y === 100 ? 'rgba(230, 232, 238, 0.35)' : '#262b36';
      ctx.lineWidth = 1;
      if (y === 100) ctx.setLineDash([4, 4]);
      else ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(pad.left, py);
      ctx.lineTo(pad.left + plotW, py);
      ctx.stroke();
      ctx.fillStyle = y === 100 ? '#e6e8ee' : '#8b93a7';
      ctx.fillText(`${y}%`, pad.left - 6, py);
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

    // Strategy lines
    ctx.save();
    ctx.beginPath();
    ctx.rect(pad.left, pad.top, plotW, plotH);
    ctx.clip();
    for (const { s, pts } of seriesData) {
      if (pts.length === 0) continue;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = state.smooth ? 2 : 1.5;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(pts[0][0], yToPx(pts[0][1]));
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i][0], yToPx(pts[i][1]));
      }
      ctx.stroke();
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
      for (const s of enabled) {
        const yPct = (lookupStep(s.steps, b).atk / curOpt) * 100;
        const hy = yToPx(yPct);
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(hx, hy, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    btnResetZoom.hidden = state.xMin === 0 && state.xMax === maxBudget;
  }

  function renderLegend() {
    legend.innerHTML = '';
    const doc = legend.ownerDocument || document;
    for (const s of strategies) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = `legend-btn${s.enabled ? '' : ' off'}`;
      btn.innerHTML = `<span class="legend-dot" style="background:${s.color}"></span>` +
        `${s.name} <span class="muted">· ${s.avgPct.toFixed(2)}%</span>`;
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
    state.xMax = maxBudget;
    draw();
  }

  function setBudget(budget) {
    currentBudget = budget;
  }

  btnSmooth.addEventListener('click', () => {
    state.smooth = true;
    btnSmooth.classList.add('active');
    btnExact.classList.remove('active');
    draw();
  });
  btnExact.addEventListener('click', () => {
    state.smooth = false;
    btnExact.classList.add('active');
    btnSmooth.classList.remove('active');
    draw();
  });
  btnLog.addEventListener('click', () => {
    state.logX = !state.logX;
    btnLog.classList.toggle('active', state.logX);
    draw();
  });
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

  return { draw, resetZoom, setBudget, state, updateTooltip };
}
