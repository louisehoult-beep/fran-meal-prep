/* MedSales Intelligence Hub — market intelligence for UK medical sales reps.
 *
 * Not a CRM. Reps already have one, mandated by their employer, and they are
 * not going to type their calls up twice. Their CRM tells them what they did.
 * This tells them what the market did — which is the thing nobody hands them.
 *
 * Three questions, every screen in service of one of them:
 *   Targets — where is the headroom?
 *   Movers  — what changed, and which way?
 *   Org     — what do I actually say when I get in the room?
 *
 * Offline-first throughout. Hospitals are signal black holes, so the datasets
 * are precached and every screen renders from local data.
 */

'use strict';

/* ------------------------------------------------------------------ storage */

const KEY = 'msih.v2';

const AREAS = [
  { id: 'cardiology', name: 'Cardiology', kind: 'pharma' },
  { id: 'moving-handling', name: 'Moving & handling', kind: 'devices' },
];

const DEFAULTS = () => ({
  v: 2,
  area: 'cardiology',
  rep: { name: '', company: '' },
  cardiology: { key: '2.8.2', product: 'Your product', targetShare: 0.35 },
  'moving-handling': { key: 'hoists', product: 'Your range', targetShare: 0.35 },
  starred: [],
  notes: {},
});

let S = load();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULTS();
    const p = JSON.parse(raw);
    const d = DEFAULTS();
    return {
      ...d, ...p,
      rep: { ...d.rep, ...(p.rep || {}) },
      cardiology: { ...d.cardiology, ...(p.cardiology || {}) },
      'moving-handling': { ...d['moving-handling'], ...(p['moving-handling'] || {}) },
      starred: Array.isArray(p.starred) ? p.starred : [],
      notes: p.notes && typeof p.notes === 'object' ? p.notes : {},
    };
  } catch (e) {
    console.warn('Could not read saved settings, starting fresh.', e);
    return DEFAULTS();
  }
}

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); }
  catch (e) { toast('Could not save settings'); console.error(e); }
}

const prefs = () => S[S.area];
const areaMeta = () => AREAS.find(a => a.id === S.area) || AREAS[0];
const isPharma = () => areaMeta().kind === 'pharma';

/* -------------------------------------------------------------- small utils */

const $ = (sel, root = document) => root.querySelector(sel);

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const pct = n => (n * 100).toFixed(0) + '%';
const num = n => Number(n || 0).toLocaleString('en-GB');

function money(n) {
  const v = Number(n || 0);
  return v >= 1000 ? '£' + Math.round(v / 1000) + 'k' : '£' + v;
}

function fmtMonth(m) {
  if (!m) return '';
  const [y, mo] = m.split('-');
  return new Date(Number(y), Number(mo) - 1, 1)
    .toLocaleDateString('en-GB', { month: 'short', year: '2-digit' });
}

function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return isNaN(d) ? '—' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

/** The banner that stops anyone quoting invented figures to a consultant. */
function sampleFlag(d) {
  if (!d.meta.sample) return '';
  return `<div class="sample-flag">
    Sample data — every figure on this screen is invented. The structure matches
    the real feeds, but do not quote any of it. <a href="#/sources">Where the real data comes from</a>.
  </div>`;
}

function keyName(d, key) {
  if (d.meta.kind === 'pharma') {
    const c = d.classes.find(x => x.bnf === key);
    return c ? c.name : key;
  }
  const c = d.categories.find(x => x.id === key);
  return c ? c.name : key;
}

function keyShort(d, key) {
  if (d.meta.kind === 'pharma') {
    const c = d.classes.find(x => x.bnf === key);
    return c ? c.short : key;
  }
  return keyName(d, key);
}

/** The class or category picker, shared by every list screen. */
function keyPicker(d, key) {
  const opts = d.meta.kind === 'pharma'
    ? d.classes.map(c => ({ v: c.bnf, l: c.short }))
    : d.categories.map(c => ({ v: c.id, l: c.name }));
  return `<div class="field" style="margin-bottom:12px">
    <select id="keyPick" aria-label="Class or category">
      ${opts.map(o => `<option value="${esc(o.v)}" ${o.v === key ? 'selected' : ''}>${esc(o.l)}</option>`).join('')}
    </select>
  </div>`;
}

function wireKeyPicker() {
  const el = $('#keyPick');
  if (!el) return;
  el.addEventListener('change', () => { prefs().key = el.value; save(); render(); });
}

function areaSwitch() {
  return `<div class="seg" id="areaSeg">
    ${AREAS.map(a => `<button data-area="${a.id}" aria-pressed="${a.id === S.area}">${esc(a.name)}</button>`).join('')}
  </div>`;
}

function wireAreaSwitch() {
  const seg = $('#areaSeg');
  if (!seg) return;
  seg.addEventListener('click', e => {
    const b = e.target.closest('[data-area]');
    if (!b) return;
    S.area = b.dataset.area; save(); render();
  });
}

/* ------------------------------------------------------------------ routing */

const routes = {};

function parseHash() {
  const raw = (location.hash || '#/brief').replace(/^#\/?/, '');
  const [name, ...rest] = raw.split('/');
  return { name: name || 'brief', arg: rest[0] ? decodeURIComponent(rest[0]) : null };
}

const go = path => { location.hash = path; };

async function render() {
  const { name, arg } = parseHash();
  const view = routes[name] || routes.brief;

  $('#view').innerHTML = '<div class="empty">Loading…</div>';

  let out;
  try {
    out = await view(arg) || {};
  } catch (err) {
    console.error(err);
    out = {
      title: 'Problem',
      html: `<div class="card"><div class="card-pad">
        <h2 style="font-size:16px;margin-bottom:6px">Could not load that</h2>
        <p style="font-size:14px;color:var(--ink-2)">${esc(err.message || String(err))}</p>
        <p style="font-size:13px;color:var(--ink-3)">If this is the first run, the app needs to be
        served over HTTP rather than opened as a file.</p>
      </div></div>`,
    };
  }

  $('#view').innerHTML = out.html || '';
  $('#screenTitle').textContent = out.title || 'MedSales Hub';
  $('#screenSub').textContent = out.sub || '';
  $('#backBtn').hidden = !out.back;
  $('#backBtn').dataset.to = out.back || '';

  document.querySelectorAll('.tabbar a').forEach(a =>
    a.classList.toggle('active', a.dataset.tab === (out.tab || name)));

  wireAreaSwitch();
  wireKeyPicker();
  Charts.hydrate($('#view'));

  window.scrollTo(0, 0);
  if (out.after) out.after();
}

window.addEventListener('hashchange', render);

/* -------------------------------------------------------------------- Brief */

routes.brief = async () => {
  const d = await Intel.loadArea(S.area);
  const p = prefs();
  const key = p.key;

  const tg = Intel.targets(d, key, { targetShare: p.targetShare, limit: 3 });
  const mv = Intel.movers(d, key, 3, 3);
  const radar = await loadRadar();
  const news = radar.filter(r => r.area === S.area).slice(0, 2);

  // Patch-level position: everything we hold against everything prescribed.
  let headline = '';
  if (isPharma()) {
    let mine = 0, all = 0, mineBefore = 0, allBefore = 0;
    for (const o of Intel.units(d)) {
      const s = Intel.series(d, o.code, key);
      if (!s.length) continue;
      const now = s[s.length - 1], before = s[Math.max(0, s.length - 4)];
      mine += now.myItems; all += now.classItems;
      mineBefore += before.myItems; allBefore += before.classItems;
    }
    const share = all ? mine / all : 0;
    const was = allBefore ? mineBefore / allBefore : 0;
    const dpp = (share - was) * 100;
    headline = `<div class="card"><div class="card-pad">
      <div class="hero">
        <b>${pct(share)}</b>
        <span>your share of ${esc(keyShort(d, key).toLowerCase())} across the patch</span>
        <div class="delta ${dpp >= 0 ? 'up' : 'down'}" style="margin-top:6px">
          ${dpp >= 0 ? '+' : '−'}${Math.abs(dpp).toFixed(1)} points in 3 months
        </div>
      </div>
      <div class="stat-row" style="margin-top:14px">
        <div class="stat"><b>${num(mine)}</b><span>items a month</span></div>
        <div class="stat"><b>${num(all - mine)}</b><span>going elsewhere</span></div>
        <div class="stat"><b>${Intel.units(d).length}</b><span>organisations</span></div>
      </div>
    </div></div>`;
  } else {
    let ours = 0, fleet = 0, window = 0;
    for (const o of Intel.units(d)) {
      const h = Intel.holding(d, o.code, key);
      if (h) { ours += h.ours; fleet += h.fleet; }
      const t = Intel.tender(d, o.code, key);
      const m = t ? Intel.monthsUntil(t.contractEnd) : null;
      if (m !== null && m >= 0 && m <= 12) window++;
    }
    headline = `<div class="card"><div class="card-pad">
      <div class="hero">
        <b>${fleet ? pct(ours / fleet) : '—'}</b>
        <span>of the installed base in ${esc(keyShort(d, key).toLowerCase())}</span>
        <div class="delta ${window ? 'up' : ''}" style="margin-top:6px">
          ${window} contract${window === 1 ? '' : 's'} inside the 12-month window
        </div>
      </div>
      <div class="stat-row" style="margin-top:14px">
        <div class="stat"><b>${num(ours)}</b><span>units yours</span></div>
        <div class="stat"><b>${num(fleet - ours)}</b><span>units theirs</span></div>
        <div class="stat"><b>${Intel.units(d).length}</b><span>trusts</span></div>
      </div>
    </div></div>`;
  }

  const html = `
    ${sampleFlag(d)}
    ${areaSwitch()}
    ${keyPicker(d, key)}
    ${headline}

    <div class="section-label">Go here first</div>
    <div class="card">
      ${tg.length ? tg.map(t => targetRow(d, t, tg[0].value)).join('')
        : '<div class="empty">No headroom in this class.</div>'}
      <a class="row" href="#/targets"><div class="row-main">
        <div class="row-title" style="color:var(--navy)">See the full list</div></div>
        <span class="chev">›</span></a>
    </div>

    <div class="section-label">${isPharma() ? 'Biggest movements' : 'Contracts closing in'}</div>
    <div class="card"><div class="card-pad">
      ${isPharma()
        ? Charts.diverging(mv.map(m => ({
            label: m.org.name, sub: `${num(m.classItems)} items a month`, value: m.pp,
          })), { unit: 'Change in your share, percentage points over 3 months' })
        : (mv.length ? mv.map(m => `<a class="row" href="#/org/${m.org.code}" style="padding-left:0;padding-right:0">
            <div class="row-main"><div class="row-title">${esc(m.org.name)}</div>
            <div class="row-sub">${esc(m.tender.incumbent)} · ${esc(m.tender.route)}</div></div>
            <div class="row-meta"><span class="badge ${m.months <= 6 ? 'warn' : ''}">${m.months < 0 ? 'expired' : m.months + ' mo'}</span></div>
          </a>`).join('') : '<div class="empty">Nothing in the window.</div>')}
    </div></div>
    ${isPharma() ? '<a class="btn block" href="#/movers">All movements</a>' : ''}

    ${news.length ? `<div class="section-label">Worth knowing</div><div class="card">
      ${news.map(r => radarRow(r)).join('')}
    </div>` : ''}
  `;

  return { html, title: 'Brief', sub: areaMeta().name, tab: 'brief' };
};

/* ------------------------------------------------------------------ Targets */

function targetRow(d, t, maxValue) {
  const sub = isPharma()
    ? `${pct(t.share)} share · ${num(t.classItems)} items a month${t.pct !== null ? ` · ${t.pct}th pctile volume` : ''}`
    : `${t.holding.ours}/${t.holding.fleet} units · ${esc(t.holding.incumbent)}${t.months !== null ? ` · contract ${t.months < 0 ? 'ended' : 'ends in ' + t.months + ' mo'}` : ''}`;

  const value = isPharma() ? `+${num(t.value)}` : num(t.gap);
  const unit = isPharma() ? 'items/mo' : 'units';

  return `<a class="row" href="#/org/${t.org.code}">
    <div class="row-main">
      <div class="row-title">${esc(t.org.name)}</div>
      <div class="row-sub">${sub}</div>
      ${Charts.meter(t.value, maxValue)}
    </div>
    <div class="row-meta">
      <div style="font-size:15px;font-weight:700;color:var(--ink)">${value}</div>
      <div>${unit}</div>
    </div>
  </a>`;
}

routes.targets = async () => {
  const d = await Intel.loadArea(S.area);
  const p = prefs();
  const list = Intel.targets(d, p.key, { targetShare: p.targetShare, limit: 40 });
  const max = list.length ? list[0].value : 1;

  const html = `
    ${sampleFlag(d)}
    ${areaSwitch()}
    ${keyPicker(d, p.key)}

    <div class="note" style="margin-bottom:12px">
      ${isPharma()
        ? `Ranked by headroom — how many items a month sit between where you are now and
           your target share of <strong>${pct(p.targetShare)}</strong>. High volume and low
           share floats to the top, which is exactly the call you want to make.`
        : `Ranked by units of headroom, weighted by how close the incumbent's contract is
           to ending and how old the existing fleet is. A trust six to twelve months from
           contract end scores highest — that is when a specification can still be shaped.`}
    </div>

    <div class="card">
      ${list.length ? list.map(t => targetRow(d, t, max)).join('')
        : '<div class="empty">Nothing with headroom here.</div>'}
    </div>
  `;

  return { html, title: 'Targets', sub: `${list.length} with headroom`, tab: 'targets' };
};

/* ------------------------------------------------------------------- Movers */

routes.movers = async () => {
  const d = await Intel.loadArea(S.area);
  const p = prefs();
  const list = Intel.movers(d, p.key, 3, 25);

  let body;
  if (isPharma()) {
    const down = list.filter(m => m.pp < 0);
    const up = list.filter(m => m.pp >= 0);
    body = `
      <div class="note" style="margin-bottom:12px">
        Change in your share of ${esc(keyShort(d, p.key).toLowerCase())} over three months.
        A fall of more than a couple of points usually means a formulary decision or a
        competitor visit you did not know about.
      </div>
      ${down.length ? `<div class="section-label">Losing ground</div>
        <div class="card"><div class="card-pad">
        ${Charts.diverging(down.map(m => ({
          label: m.org.name, sub: `now ${pct(m.share)} · ${m.rival} is the alternative`, value: m.pp,
        })), { unit: 'Percentage points, last 3 months' })}
      </div></div>` : ''}
      ${up.length ? `<div class="section-label">Gaining</div>
        <div class="card"><div class="card-pad">
        ${Charts.diverging(up.map(m => ({
          label: m.org.name, sub: `now ${pct(m.share)} · ${num(m.classItems)} items a month`, value: m.pp,
        })), { unit: 'Percentage points, last 3 months' })}
      </div></div>` : ''}
      <div class="card">
        ${list.map(m => `<a class="row" href="#/org/${m.org.code}">
          <div class="row-main"><div class="row-title">${esc(m.org.name)}</div>
          <div class="row-sub">${pct(m.share)} share · ${m.items >= 0 ? '+' : '−'}${Math.abs(m.items)} items a month</div></div>
          <span class="chev">›</span>
        </a>`).join('')}
      </div>`;
  } else {
    body = `
      <div class="note" style="margin-bottom:12px">
        Contracts by how close they are to ending. Six to twelve months out is the window
        where specifications get drafted — after that you are bidding on someone else's wording.
      </div>
      <div class="card">
        ${list.length ? list.map(m => `<a class="row" href="#/org/${m.org.code}">
          <div class="row-main">
            <div class="row-title">${esc(m.org.name)}</div>
            <div class="row-sub">${esc(m.tender.title)}</div>
            <div class="row-sub">${esc(m.tender.incumbent)} · ${money(m.tender.value)} · ${esc(m.tender.route)}</div>
          </div>
          <div class="row-meta">
            <span class="badge ${m.months < 0 ? 'danger' : m.months <= 12 ? 'warn' : ''}">
              ${m.months < 0 ? Math.abs(m.months) + ' mo ago' : m.months + ' mo'}</span>
            <div style="margin-top:4px">${esc(fmtDate(m.tender.contractEnd))}</div>
          </div>
        </a>`).join('') : '<div class="empty">Nothing in range.</div>'}
      </div>`;
  }

  const html = `${sampleFlag(d)}${areaSwitch()}${keyPicker(d, prefs().key)}${body}`;
  return { html, title: isPharma() ? 'Movers' : 'Contracts', sub: `${list.length} tracked`, tab: 'movers' };
};

/* --------------------------------------------------- Organisation / the card */

routes.org = async (code) => {
  const d = await Intel.loadArea(S.area);
  const p = prefs();
  const key = p.key;
  const o = Intel.org(d, code);
  if (!o) return { html: '<div class="empty">Not found.</div>', title: 'Organisation', back: '#/targets' };

  const points = Intel.talkingPoints(d, code, key, p.targetShare);
  const starred = S.starred.includes(code);
  const note = S.notes[code] || '';

  let body = '';

  if (isPharma()) {
    const s = Intel.series(d, code, key);
    const l = Intel.latest(d, code, key);
    const del = Intel.deltaPP(d, code, key, 3);
    const pc = Intel.percentile(d, code, key);
    const room = Intel.headroom(d, code, key, p.targetShare);

    body = `
      <div class="card"><div class="card-pad">
        <div class="hero">
          <b>${l ? pct(l.share) : '—'}</b>
          <span>your share of ${esc(keyShort(d, key).toLowerCase())} here</span>
          ${del ? `<div class="delta ${del.pp >= 0 ? 'up' : 'down'}" style="margin-top:6px">
            ${del.pp >= 0 ? '+' : '−'}${Math.abs(del.pp).toFixed(1)} points since ${esc(fmtMonth(del.fromMonth))}
          </div>` : ''}
        </div>
      </div></div>

      <div class="card"><div class="card-pad">
        ${Charts.line(s.map(r => ({
          label: fmtMonth(r.month),
          value: r.classItems ? (r.myItems / r.classItems) * 100 : 0,
          sub: `${num(r.classItems)} items`,
        })), { title: `Your share of ${keyShort(d, key).toLowerCase()}, 24 months` })}
      </div></div>

      <div class="card"><div class="card-pad">
        <dl class="kv"><dt>Items in class, latest month</dt><dd>${l ? num(l.classItems) : '—'}</dd></dl>
        <dl class="kv"><dt>Yours</dt><dd>${l ? num(l.myItems) : '—'}</dd></dl>
        <dl class="kv"><dt>Headroom to ${pct(p.targetShare)}</dt><dd>${room > 0 ? '+' + num(room) + ' a month' : 'at or above target'}</dd></dl>
        <dl class="kv"><dt>Main alternative</dt><dd>${l ? esc(l.rival) : '—'}</dd></dl>
        ${pc !== null ? `<dl class="kv"><dt>Volume per 1,000 patients</dt><dd>${pc}th percentile</dd></dl>` : ''}
        ${o.listSize ? `<dl class="kv"><dt>List size</dt><dd>${num(o.listSize)}</dd></dl>` : ''}
      </div></div>`;
  } else {
    const sc = Intel.deviceScore(d, code, key);
    const t = sc ? sc.tender : null;
    const allT = d.tenders.filter(x => x.org === code);

    body = `
      <div class="card"><div class="card-pad">
        <div class="hero">
          <b>${sc && sc.holding.fleet ? pct(sc.holding.ours / sc.holding.fleet) : '—'}</b>
          <span>of the ${esc(keyShort(d, key).toLowerCase())} fleet here is yours</span>
          ${sc && sc.months !== null ? `<div class="delta ${sc.months >= 0 && sc.months <= 12 ? 'up' : ''}" style="margin-top:6px">
            ${sc.months < 0
              ? `contract ended ${Math.abs(sc.months)} month${Math.abs(sc.months) === 1 ? '' : 's'} ago`
              : `contract ends in ${sc.months} month${sc.months === 1 ? '' : 's'}`}
          </div>` : ''}
        </div>
      </div></div>

      <div class="card"><div class="card-pad">
        <dl class="kv"><dt>Estimated fleet</dt><dd>${sc ? num(sc.holding.fleet) : '—'} units</dd></dl>
        <dl class="kv"><dt>Yours</dt><dd>${sc ? num(sc.holding.ours) : '—'} units</dd></dl>
        <dl class="kv"><dt>Headroom</dt><dd>${sc ? num(sc.gap) : '—'} units</dd></dl>
        <dl class="kv"><dt>Incumbent</dt><dd>${sc ? esc(sc.holding.incumbent) : '—'}</dd></dl>
        <dl class="kv"><dt>Average fleet age</dt><dd>${sc ? sc.holding.avgAgeYears + ' years' : '—'}</dd></dl>
        <dl class="kv"><dt>Beds</dt><dd>${num(o.beds)} · ${esc(o.trustType)}</dd></dl>
      </div></div>

      ${allT.length ? `<div class="section-label">Contracts on record</div><div class="card">
        ${allT.map(x => {
          const m = Intel.monthsUntil(x.contractEnd);
          return `<div class="row">
            <div class="row-main">
              <div class="row-title">${esc(x.title)}</div>
              <div class="row-sub">${esc(x.incumbent)} · ${money(x.value)} · ${esc(x.route)}</div>
            </div>
            <div class="row-meta">
              <span class="badge ${m < 0 ? 'danger' : m <= 12 ? 'warn' : ''}">${m < 0 ? 'ended' : m + ' mo'}</span>
              <div style="margin-top:4px">${esc(fmtDate(x.contractEnd))}</div>
            </div>
          </div>`;
        }).join('')}
      </div>` : ''}`;
  }

  const html = `
    ${sampleFlag(d)}
    <div class="card"><div class="card-pad">
      <h1 style="font-size:19px">${esc(o.name)}</h1>
      <div class="badge-row">
        <span class="badge info">${esc(o.type === 'practice' ? 'GP practice' : o.type === 'trust' ? 'NHS trust' : o.type.toUpperCase())}</span>
        ${o.region ? `<span class="badge">${esc(o.region)}</span>` : ''}
      </div>
    </div></div>

    <div class="btn-row" style="margin-bottom:14px">
      <button class="btn ${starred ? 'primary' : ''}" data-act="star" data-id="${code}">
        ${starred ? '★ On your list' : '☆ Add to list'}</button>
      <button class="btn" data-act="copyBrief" data-id="${code}">Copy brief</button>
    </div>

    ${body}

    <div class="section-label">What to say</div>
    <div class="card"><div class="card-pad">
      ${points.length ? points.map(t => `<div class="tp">
        <span class="tp-dot ${esc(t.tone)}"></span><p>${esc(t.text)}</p>
      </div>`).join('') : '<div class="empty">Nothing notable in the data.</div>'}
    </div></div>

    <div class="section-label">Your notes</div>
    <div class="card"><div class="card-pad">
      <textarea id="orgNote" placeholder="What you know that the data does not.">${esc(note)}</textarea>
      <button class="btn sm" data-act="saveNote" data-id="${code}" style="margin-top:8px">Save note</button>
    </div></div>
  `;

  return {
    html, title: o.name, sub: keyShort(d, key), back: '#/targets', tab: 'targets',
  };
};

/* -------------------------------------------------------------------- Radar */

let _radar = null;
async function loadRadar() {
  if (_radar) return _radar;
  const res = await fetch('data/radar.json', { cache: 'force-cache' });
  const j = await res.json();
  _radar = j.items;
  return _radar;
}

function radarRow(r) {
  return `<div class="row" style="align-items:flex-start">
    <div class="row-main">
      <div class="row-title" style="white-space:normal">${esc(r.title)}</div>
      <div class="badge-row" style="margin-top:4px">
        <span class="badge info">${esc(r.body)}</span>
        <span class="badge">${esc(r.kind)}</span>
        <span class="badge">${esc(fmtDate(r.date))}</span>
      </div>
      <p style="font-size:13.5px;color:var(--ink-2);margin:8px 0 0">${esc(r.why)}</p>
    </div>
  </div>`;
}

routes.radar = async () => {
  const items = await loadRadar();
  const mine = items.filter(r => r.area === S.area);
  const other = items.filter(r => r.area !== S.area);

  const html = `
    <div class="sample-flag">
      Sample items. The real version watches NICE, the MHRA and procurement notices
      and filters them to your therapy area. <a href="#/sources">How</a>.
    </div>
    ${areaSwitch()}
    <div class="note" style="margin-bottom:12px">
      Guidance, safety notices and procurement changes that move your market —
      filtered to ${esc(areaMeta().name.toLowerCase())} only, so it stays readable.
    </div>
    <div class="card">${mine.length ? mine.map(radarRow).join('') : '<div class="empty">Nothing new.</div>'}</div>
    ${other.length ? `<div class="section-label">Your other area</div>
      <div class="card">${other.map(radarRow).join('')}</div>` : ''}
  `;

  return { html, title: 'Radar', sub: `${mine.length} items`, tab: 'radar' };
};

/* --------------------------------------------------------------------- More */

routes.more = async () => {
  const d = await Intel.loadArea(S.area);
  const p = prefs();

  const starred = S.starred.map(c => Intel.org(d, c)).filter(Boolean);

  const html = `
    ${areaSwitch()}

    ${starred.length ? `<div class="section-label">Your list</div><div class="card">
      ${starred.map(o => `<a class="row" href="#/org/${o.code}">
        <div class="row-main"><div class="row-title">${esc(o.name)}</div></div>
        <span class="chev">›</span></a>`).join('')}
    </div>` : ''}

    <div class="section-label">Set up</div>
    <form id="setForm" class="card"><div class="card-pad">
      <div class="field">
        <label for="s-product">What you sell in ${esc(areaMeta().name.toLowerCase())}</label>
        <input type="text" id="s-product" name="product" value="${esc(p.product)}">
      </div>
      <div class="field">
        <label for="s-target">Target share — ${pct(p.targetShare)}</label>
        <input type="range" id="s-target" name="targetShare" min="5" max="80" step="5"
               value="${Math.round(p.targetShare * 100)}" style="min-height:auto">
        <div class="help">${isPharma()
          ? 'Headroom on the Targets screen is measured against this. Set it to something you could actually defend in a business review.'
          : 'Used to size the prize when you talk about the whole fleet rather than one ward.'}</div>
      </div>
      <div class="field">
        <label for="s-name">Your name</label>
        <input type="text" id="s-name" name="name" value="${esc(S.rep.name)}">
      </div>
      <button class="btn primary block" type="submit">Save</button>
    </div></form>

    <div class="card">
      <a class="row" href="#/sources"><div class="row-main">
        <div class="row-title">Where the data comes from</div>
        <div class="row-sub">Sources, freshness and limits</div></div><span class="chev">›</span></a>
      <button class="row" data-act="export"><div class="row-main">
        <div class="row-title">Export your settings and notes</div>
        <div class="row-sub">JSON file</div></div><span class="chev">›</span></button>
      <button class="row" data-act="wipe"><div class="row-main">
        <div class="row-title" style="color:var(--danger)">Reset everything</div>
        <div class="row-sub">Clears notes, list and settings</div></div><span class="chev">›</span></button>
    </div>
  `;

  return {
    html, title: 'More', sub: '', tab: 'more',
    after() {
      const range = $('#s-target');
      const label = document.querySelector('label[for="s-target"]');
      range.addEventListener('input', () => {
        label.textContent = `Target share — ${range.value}%`;
      });
      $('#setForm').addEventListener('submit', e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        p.product = (fd.get('product') || '').trim();
        p.targetShare = Number(fd.get('targetShare')) / 100;
        S.rep.name = (fd.get('name') || '').trim();
        save(); toast('Saved'); render();
      });
    },
  };
};

/* ------------------------------------------------------------------ Sources */

routes.sources = async () => {
  const d = await Intel.loadArea(S.area);

  const html = `
    <div class="sample-flag">
      This build ships invented sample data so the app can be used before the
      backend exists. Nothing on any screen is a real NHS figure.
    </div>

    <div class="section-label">Cardiology — what the real version reads</div>
    <div class="card"><div class="card-pad">
      <p style="font-size:14px"><strong>English Prescribing Dataset, via OpenPrescribing.</strong>
      Every prescription dispensed in English primary care, monthly, down to the individual
      GP practice, and rolled up to PCN and ICB. This is what makes share, trend and
      headroom measurable rather than guessed.</p>
      <p style="font-size:14px"><strong>Secondary Care Medicines Data.</strong>
      Medicines issued in hospitals, by individual NHS trust, monthly, drawn from pharmacy
      stock control systems across acute, teaching, specialist, mental health and community
      trusts. It shows stock issued rather than patient-level dispensing, so read it as
      direction of travel, not as a patient count.</p>
      <p style="font-size:14px"><strong>NHS ODS.</strong> Every organisation, its code,
      address and parent — so a rep types a postcode and gets a territory.</p>
    </div></div>

    <div class="section-label">Moving &amp; handling — what the real version reads</div>
    <div class="card"><div class="card-pad">
      <p style="font-size:14px">There is no prescribing equivalent for devices, so the
      intelligence is assembled differently: <strong>Find a Tender</strong> and
      <strong>Contracts Finder</strong> for award notices, values and — the field that
      matters most — contract end dates. <strong>MHRA field safety notices</strong> for
      the safety events that create a legitimate reason to be in front of a manual
      handling lead. NHS trust bed and activity statistics to size each account.</p>
      <p style="font-size:14px">Installed base is the one figure no public source holds.
      It has to come from the rep's own knowledge, which is why it is editable rather
      than fetched.</p>
    </div></div>

    <div class="section-label">Limits worth stating out loud</div>
    <div class="card"><div class="card-pad">
      <dl class="kv"><dt>Coverage</dt><dd>England only</dd></dl>
      <dl class="kv"><dt>Lag</dt><dd>About two months</dd></dl>
      <dl class="kv"><dt>Licence</dt><dd>Open Government Licence</dd></dl>
      <dl class="kv"><dt>This dataset</dt><dd>${esc(d.meta.snapshot)} · sample</dd></dl>
      <p style="font-size:13.5px;color:var(--ink-2);margin-top:12px">
        Scotland, Wales and Northern Ireland publish separately and less granularly —
        an English-only product should say so rather than quietly return nothing.
        Attribution is required, and commercial use should be checked against each
        source's terms before launch.</p>
    </div></div>
  `;

  return { html, title: 'Data sources', sub: '', back: '#/more', tab: 'more' };
};

/* ------------------------------------------------------------------ actions */

const actions = {
  star(code) {
    const i = S.starred.indexOf(code);
    if (i >= 0) { S.starred.splice(i, 1); toast('Removed from your list'); }
    else { S.starred.push(code); toast('Added to your list'); }
    save(); render();
  },

  saveNote(code) {
    const el = $('#orgNote');
    if (!el) return;
    const v = el.value.trim();
    if (v) S.notes[code] = v; else delete S.notes[code];
    save(); toast('Note saved');
  },

  async copyBrief(code) {
    const d = await Intel.loadArea(S.area);
    const p = prefs();
    const o = Intel.org(d, code);
    const pts = Intel.talkingPoints(d, code, p.key, p.targetShare);

    let head;
    if (isPharma()) {
      const l = Intel.latest(d, code, p.key);
      head = l ? `Share ${pct(l.share)} of ${keyShort(d, p.key)} · ${num(l.classItems)} items a month · main alternative ${l.rival}` : '';
    } else {
      const sc = Intel.deviceScore(d, code, p.key);
      head = sc ? `${sc.holding.ours}/${sc.holding.fleet} units · incumbent ${sc.holding.incumbent} · contract ${sc.months < 0 ? 'ended' : sc.months + ' months out'}` : '';
    }

    const text = [
      o.name, head, '',
      ...pts.map(t => '• ' + t.text),
      '', S.notes[code] ? 'My notes: ' + S.notes[code] : '',
      '', '(Sample data — not real NHS figures)',
    ].filter(x => x !== null).join('\n');

    try {
      await navigator.clipboard.writeText(text);
      toast('Brief copied');
    } catch (e) {
      toast('Could not copy on this browser');
    }
  },

  export() {
    const blob = new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `medsales-hub-settings-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('Exported');
  },

  wipe() {
    if (!confirm('Reset settings, notes and your list?')) return;
    S = DEFAULTS(); save(); toast('Reset'); go('#/brief');
  },
};

document.addEventListener('click', e => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const fn = actions[btn.dataset.act];
  if (!fn) return;
  e.preventDefault();
  fn(btn.dataset.id, btn);
});

$('#backBtn').addEventListener('click', () => {
  const to = $('#backBtn').dataset.to;
  if (to) go(to); else history.back();
});

/* --------------------------------------------------------------- connection */

function updateNet() {
  const pill = $('#netPill');
  pill.textContent = navigator.onLine ? 'online' : 'offline — all working';
  pill.classList.toggle('off', !navigator.onLine);
}
window.addEventListener('online', updateNet);
window.addEventListener('offline', updateNet);

/* ---------------------------------------------------------------------- boot */

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(err => console.warn('SW registration failed', err));
  });
}

updateNet();
render();
