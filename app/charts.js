/* Charts — inline SVG, no libraries, works offline.
 *
 * Colour roles come from CSS custom properties so light and dark are one
 * definition each. The two data hues are the validated diverging pair
 * (blue / red) with a neutral grey midpoint; grid and axes stay recessive so
 * the marks carry the eye.
 *
 * Every chart ships a hover layer and a table view, because a rep reading this
 * on a phone in a car park needs the exact number as often as the shape.
 */

'use strict';

const Charts = (() => {

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let uidN = 0;
  const uid = () => 'ch' + (++uidN);

  /* ------------------------------------------------------------- line chart */

  /**
   * Share over time. One series, so no legend — the title names it. The last
   * point is directly labelled; the rest are read from the hover layer.
   *
   * points: [{ label, value, sub }]  value is a percentage 0–100
   */
  function line(points, opts = {}) {
    if (!points.length) return '<div class="empty">No history for this one.</div>';

    const id = uid();
    const W = 640, H = 220;
    const pad = { t: 18, r: 46, b: 26, l: 38 };
    const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;

    const vals = points.map(p => p.value);
    const rawMax = Math.max(...vals), rawMin = Math.min(...vals);

    // Round the axis to a step people read without thinking — 5s, 10s, 25s —
    // rather than whatever the data happens to span. Never start above zero on
    // a share chart: a truncated baseline exaggerates every slope.
    const rough = (rawMax + 4 - Math.max(0, rawMin - 4)) / 4;
    const step = [1, 2, 5, 10, 20, 25, 50].find(s => s >= rough) || 50;
    const min = Math.max(0, Math.floor(Math.max(0, rawMin - 4) / step) * step);
    const max = Math.min(100, Math.ceil((rawMax + 4) / step) * step);
    const span = Math.max(step, max - min);
    const ticks = Math.max(2, Math.min(6, Math.round(span / step)));

    const x = i => pad.l + (points.length === 1 ? iw / 2 : (i / (points.length - 1)) * iw);
    const y = v => pad.t + ih - ((v - min) / span) * ih;

    let grid = '';
    for (let i = 0; i <= ticks; i++) {
      const v = min + (span * i) / ticks;
      const yy = y(v);
      grid += `<line x1="${pad.l}" y1="${yy}" x2="${W - pad.r}" y2="${yy}" class="viz-grid"/>
        <text x="${pad.l - 8}" y="${yy + 4}" class="viz-tick" text-anchor="end">${Math.round(v)}%</text>`;
    }

    const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join('');
    const area = `M${x(0).toFixed(1)},${(pad.t + ih).toFixed(1)}` +
      points.map((p, i) => `L${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join('') +
      `L${x(points.length - 1).toFixed(1)},${(pad.t + ih).toFixed(1)}Z`;

    // x labels: first, middle, last only — a phone cannot hold 24 of them
    const marks = [0, Math.floor((points.length - 1) / 2), points.length - 1];
    const xlabels = [...new Set(marks)].map(i =>
      `<text x="${x(i)}" y="${H - 6}" class="viz-tick" text-anchor="${i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'}">${esc(points[i].label)}</text>`
    ).join('');

    const lastI = points.length - 1;
    const lastY = y(points[lastI].value);

    const rows = points.map(p =>
      `<tr><td>${esc(p.label)}</td><td>${p.value.toFixed(1)}%</td><td>${esc(p.sub || '')}</td></tr>`).join('');

    return `
    <figure class="viz" id="${id}">
      ${opts.title ? `<figcaption class="viz-title">${esc(opts.title)}</figcaption>` : ''}
      <div class="viz-plot">
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img"
             aria-label="${esc(opts.title || 'Trend')}">
          ${grid}
          <path d="${area}" class="viz-area"/>
          <path d="${d}" class="viz-line"/>
          <circle cx="${x(lastI)}" cy="${lastY}" r="4.5" class="viz-dot"/>
          <text x="${x(lastI) + 8}" y="${lastY + 4}" class="viz-last">${points[lastI].value.toFixed(0)}%</text>
          ${xlabels}
          <line class="viz-cross" x1="0" y1="${pad.t}" x2="0" y2="${pad.t + ih}" style="opacity:0"/>
          <circle class="viz-hit" r="5" cx="0" cy="0" style="opacity:0"/>
          <rect x="${pad.l}" y="${pad.t}" width="${iw}" height="${ih}" fill="transparent" class="viz-surface"/>
        </svg>
        <div class="viz-tip" hidden></div>
      </div>
      <button class="viz-toggle" data-viz-table="${id}">Show figures</button>
      <div class="viz-table" hidden>
        <table><thead><tr><th>Month</th><th>Share</th><th>Volume</th></tr></thead>
        <tbody>${rows}</tbody></table>
      </div>
    </figure>`;
  }

  /* --------------------------------------------------------- diverging bars */

  /**
   * Gains and losses around a zero line. Blue rises, red falls — plus a sign on
   * every label, so the direction never rests on colour alone.
   *
   * items: [{ label, sub, value }]  value in percentage points, may be negative
   */
  function diverging(items, opts = {}) {
    if (!items.length) return '<div class="empty">Nothing moved enough to report.</div>';

    const maxAbs = Math.max(...items.map(i => Math.abs(i.value))) || 1;

    const rows = items.map(it => {
      const pct = (Math.abs(it.value) / maxAbs) * 50;   // half-width each side
      const up = it.value >= 0;
      return `<div class="dv-row" tabindex="0"
                   aria-label="${esc(it.label)}, ${up ? 'up' : 'down'} ${Math.abs(it.value).toFixed(1)} points">
        <div class="dv-label">
          <b>${esc(it.label)}</b>
          ${it.sub ? `<span>${esc(it.sub)}</span>` : ''}
        </div>
        <div class="dv-track">
          <div class="dv-mid"></div>
          <div class="dv-bar ${up ? 'up' : 'down'}"
               style="${up ? 'left:50%' : 'right:50%'};width:${pct.toFixed(2)}%"></div>
        </div>
        <div class="dv-val ${up ? 'up' : 'down'}">${up ? '+' : '−'}${Math.abs(it.value).toFixed(1)}</div>
      </div>`;
    }).join('');

    return `<div class="dv">
      ${opts.title ? `<div class="viz-title">${esc(opts.title)}</div>` : ''}
      ${rows}
      ${opts.unit ? `<div class="dv-foot">${esc(opts.unit)}</div>` : ''}
    </div>`;
  }

  /* ---------------------------------------------------------- magnitude bar */

  /** A single recessive bar behind a list row, showing relative size. */
  function meter(value, max) {
    const pct = max > 0 ? Math.max(2, Math.min(100, (value / max) * 100)) : 0;
    return `<div class="meter"><div class="meter-fill" style="width:${pct.toFixed(1)}%"></div></div>`;
  }

  /* -------------------------------------------------------------- behaviour */

  /** Wire hover and table toggles for whatever is currently on screen. */
  function hydrate(root = document) {
    root.querySelectorAll('.viz').forEach(fig => {
      if (fig.dataset.live) return;
      fig.dataset.live = '1';

      const svg = fig.querySelector('svg');
      const tip = fig.querySelector('.viz-tip');
      const cross = fig.querySelector('.viz-cross');
      const hit = fig.querySelector('.viz-hit');
      const surface = fig.querySelector('.viz-surface');
      if (!svg || !surface) return;

      const table = fig.querySelector('.viz-table');
      const toggle = fig.querySelector('.viz-toggle');
      const rows = [...fig.querySelectorAll('.viz-table tbody tr')].map(tr => ({
        label: tr.children[0].textContent,
        value: tr.children[1].textContent,
        sub: tr.children[2].textContent,
      }));

      if (toggle && table) {
        toggle.addEventListener('click', () => {
          table.hidden = !table.hidden;
          toggle.textContent = table.hidden ? 'Show figures' : 'Hide figures';
        });
      }

      const pad = { l: 38, r: 46 };
      const W = 640;

      function at(clientX) {
        const box = svg.getBoundingClientRect();
        const rel = (clientX - box.left) / box.width * W;
        const iw = W - pad.l - pad.r;
        const f = Math.max(0, Math.min(1, (rel - pad.l) / iw));
        return Math.round(f * (rows.length - 1));
      }

      function show(ev) {
        const cx = ev.touches ? ev.touches[0].clientX : ev.clientX;
        const i = at(cx);
        const r = rows[i];
        if (!r) return;

        const iw = W - pad.l - pad.r;
        const px = pad.l + (rows.length === 1 ? iw / 2 : (i / (rows.length - 1)) * iw);
        cross.setAttribute('x1', px); cross.setAttribute('x2', px);
        cross.style.opacity = '1';

        const path = fig.querySelector('.viz-line');
        const len = path.getTotalLength();
        // walk the path for the y at this x — cheap enough at this point count
        let best = null, bestD = 1e9;
        for (let t = 0; t <= 1.0001; t += 1 / 120) {
          const p = path.getPointAtLength(len * t);
          const dd = Math.abs(p.x - px);
          if (dd < bestD) { bestD = dd; best = p; }
        }
        if (best) {
          hit.setAttribute('cx', best.x); hit.setAttribute('cy', best.y);
          hit.style.opacity = '1';
        }

        tip.hidden = false;
        tip.innerHTML = `<b>${esc(r.label)}</b><span>${esc(r.value)}${r.sub ? ' · ' + esc(r.sub) : ''}</span>`;
        const box = svg.getBoundingClientRect();
        const leftPx = (px / W) * box.width;
        tip.style.left = Math.max(4, Math.min(box.width - 4, leftPx)) + 'px';
      }

      function hide() {
        tip.hidden = true;
        cross.style.opacity = '0';
        hit.style.opacity = '0';
      }

      surface.addEventListener('mousemove', show);
      surface.addEventListener('mouseleave', hide);
      surface.addEventListener('touchstart', show, { passive: true });
      surface.addEventListener('touchmove', show, { passive: true });
      surface.addEventListener('touchend', hide);
    });
  }

  return { line, diverging, meter, hydrate };
})();
