/* MedSales Intelligence Hub — field companion for UK medical sales reps.
 *
 * Offline-first by design: hospitals are signal black holes, so everything the
 * rep needs before a call lives on the device. No network call is on the critical
 * path of any screen. Data is held in localStorage under one versioned key and
 * can be exported to JSON at any time.
 *
 * Two sectors are supported side by side — pharma and devices — because a rep's
 * workflow genuinely differs: formulary status and prescribing pressure on one
 * side, loan kits and theatre lists on the other. The profile sector setting
 * decides which modules appear.
 */

'use strict';

/* ------------------------------------------------------------------ storage */

const KEY = 'msih.v1';

const DEFAULTS = () => ({
  v: 1,
  profile: {
    name: '',
    company: '',
    sector: 'both',          // 'pharma' | 'devices' | 'both'
    homePostcode: '',
    aeDeadlineHours: 24,     // company SOP for onward reporting of adverse events
    hospitalityLimit: 75,    // company's own per-head subsistence limit, in £
    licence: { plan: 'trial', company: null, since: null },
  },
  accounts: [],
  contacts: [],
  calls: [],
  aes: [],
  hospitality: [],
  credentials: [],
  mileage: [],
  kits: [],
  cases: [],
  seeded: false,
});

let S = load();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULTS();
    const parsed = JSON.parse(raw);
    return Object.assign(DEFAULTS(), parsed, {
      profile: Object.assign(DEFAULTS().profile, parsed.profile || {}),
    });
  } catch (e) {
    console.warn('Could not read saved data, starting fresh.', e);
    return DEFAULTS();
  }
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(S));
  } catch (e) {
    toast('Could not save — device storage is full');
    console.error(e);
  }
}

/* -------------------------------------------------------------- small utils */

const $ = (sel, root = document) => root.querySelector(sel);
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

const today = () => new Date().toISOString().slice(0, 10);

function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso + (iso.length === 10 ? 'T00:00:00' : ''));
  if (isNaN(d)) return '—';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function fmtShort(iso) {
  if (!iso) return '—';
  const d = new Date(iso + (iso.length === 10 ? 'T00:00:00' : ''));
  if (isNaN(d)) return '—';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** Whole days from today to `iso`. Negative means it is already behind us. */
function daysUntil(iso) {
  if (!iso) return null;
  const a = new Date(today() + 'T00:00:00');
  const b = new Date(iso.slice(0, 10) + 'T00:00:00');
  if (isNaN(b)) return null;
  return Math.round((b - a) / 86400000);
}

function relDays(iso) {
  const d = daysUntil(iso);
  if (d === null) return '—';
  if (d === 0) return 'today';
  if (d === 1) return 'tomorrow';
  if (d === -1) return 'yesterday';
  if (d < 0) return `${-d} days ago`;
  return `in ${d} days`;
}

function money(n) {
  return '£' + Number(n || 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function initials(name) {
  return String(name || '?').trim().split(/\s+/).slice(0, 2)
    .map(w => w[0]).join('').toUpperCase() || '?';
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

/* ------------------------------------------------------------ data lookups */

const byId = (list, id) => list.find(x => x.id === id) || null;
const account = id => byId(S.accounts, id);
const contact = id => byId(S.contacts, id);

const sectorIs = s => S.profile.sector === s || S.profile.sector === 'both';

function contactsFor(accId) {
  return S.contacts.filter(c => c.accountId === accId);
}

function callsFor(filter) {
  return S.calls
    .filter(filter)
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}

function lastCallWith(contactId) {
  return callsFor(c => c.contactId === contactId)[0] || null;
}

function lastCallAt(accId) {
  return callsFor(c => c.accountId === accId)[0] || null;
}

/** Open follow-ups, soonest first. The spine of the Today screen. */
function openActions() {
  return S.calls
    .filter(c => c.nextAction && !c.actionDone)
    .sort((a, b) => (a.nextActionDue || '9999').localeCompare(b.nextActionDue || '9999'));
}

/** Adverse events not yet marked as reported onward. Legally the sharp end. */
function openAEs() {
  return S.aes.filter(a => !a.reportedAt)
    .sort((a, b) => (a.dueAt || '').localeCompare(b.dueAt || ''));
}

function expiringCredentials(withinDays = 60) {
  return S.credentials
    .filter(c => {
      const d = daysUntil(c.expires);
      return d !== null && d <= withinDays;
    })
    .sort((a, b) => (a.expires || '').localeCompare(b.expires || ''));
}

/** Accounts sorted by how overdue a visit is, given their call-cycle target. */
function overdueAccounts() {
  return S.accounts
    .map(a => {
      const last = lastCallAt(a.id);
      const since = last ? -daysUntil(last.date) : 999;
      return { acc: a, last, since, over: since - (a.cycleDays || 42) };
    })
    .filter(x => x.over > 0)
    .sort((a, b) => b.over - a.over);
}

function casesSoon() {
  return S.cases
    .filter(c => { const d = daysUntil(c.date); return d !== null && d >= 0 && d <= 14; })
    .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
}

function kitsDue() {
  return S.kits
    .filter(k => k.status === 'out')
    .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
}

/* HMRC approved mileage rates: 45p for the first 10,000 business miles in the
   tax year, 25p thereafter. We total the current stored year to pick the rate. */
function mileageSummary() {
  const totalMiles = S.mileage.reduce((n, m) => n + Number(m.miles || 0), 0);
  const first = Math.min(totalMiles, 10000);
  const rest = Math.max(0, totalMiles - 10000);
  return { totalMiles, value: first * 0.45 + rest * 0.25 };
}

/* ------------------------------------------------------------------ routing */

const routes = {};
let currentRoute = '';

function parseHash() {
  const raw = (location.hash || '#/today').replace(/^#/, '');
  const parts = raw.split('/').filter(Boolean);
  return { name: parts[0] || 'today', arg: parts[1] ? decodeURIComponent(parts[1]) : null, parts };
}

function go(path) { location.hash = path; }

function render() {
  const { name, arg } = parseHash();
  const view = routes[name] || routes.today;
  currentRoute = name;

  const out = view(arg) || {};
  $('#view').innerHTML = out.html || '';
  $('#screenTitle').textContent = out.title || 'MedSales Hub';
  $('#screenSub').textContent = out.sub || '';
  $('#backBtn').hidden = !out.back;
  $('#backBtn').dataset.to = out.back || '';

  document.querySelectorAll('.tabbar a').forEach(a => {
    a.classList.toggle('active', a.dataset.tab === (out.tab || name));
  });

  window.scrollTo(0, 0);
  if (out.after) out.after();
}

window.addEventListener('hashchange', render);

/* ------------------------------------------------------------------- Today */

routes.today = () => {
  const p = S.profile;
  const actions = openActions();
  const overdue = actions.filter(a => (daysUntil(a.nextActionDue) ?? 99) <= 0);
  const aes = openAEs();
  const creds = expiringCredentials(45);
  const stale = overdueAccounts();
  const cases = sectorIs('devices') ? casesSoon() : [];

  const greeting = (() => {
    const h = new Date().getHours();
    const part = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
    return p.name ? `${part}, ${p.name.split(' ')[0]}` : part;
  })();

  let html = '';

  /* Adverse events come first, always, above everything else. A missed AE is
     the one mistake in this job that is not recoverable. */
  if (aes.length) {
    html += `<div class="card" style="border-color:var(--danger)">
      <div class="card-pad">
        <div class="note danger" style="border:0;margin-bottom:10px">
          <strong>${aes.length} adverse event${aes.length > 1 ? 's' : ''} awaiting report.</strong>
          Your company deadline is ${p.aeDeadlineHours}h from awareness.
        </div>
        ${aes.map(a => {
          const c = contact(a.contactId);
          const hrs = Math.round((new Date(a.dueAt) - Date.now()) / 3600000);
          return `<a class="row" href="#/ae">
            <div class="row-main">
              <div class="row-title">${esc(a.product || 'Unspecified product')}</div>
              <div class="row-sub">${esc(c ? c.name : 'Unknown source')} · ${esc(a.description || '')}</div>
            </div>
            <div class="row-meta">${hrs <= 0
              ? '<span class="badge danger">OVERDUE</span>'
              : `<span class="badge warn">${hrs}h left</span>`}</div>
          </a>`;
        }).join('')}
      </div>
    </div>`;
  }

  html += `<div class="card"><div class="card-pad">
    <h1 style="font-size:20px;margin-bottom:2px">${esc(greeting)}</h1>
    <p style="color:var(--ink-2);font-size:14px;margin:0">
      ${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
    </p>
  </div></div>`;

  html += `<div class="stat-row" style="margin-bottom:12px">
    <div class="stat"><b>${S.calls.filter(c => c.date === today()).length}</b><span>calls today</span></div>
    <div class="stat ${overdue.length ? 'alert' : ''}"><b>${actions.length}</b><span>open actions</span></div>
    <div class="stat"><b>${stale.length}</b><span>overdue accounts</span></div>
  </div>`;

  html += `<div class="quick-grid" style="margin-bottom:14px">
    <a class="quick" href="#/log"><b>Log a call</b><span>40 seconds, in the car</span></a>
    <a class="quick" href="#/accounts"><b>Pre-call brief</b><span>before you walk in</span></a>
    ${sectorIs('devices') ? '<a class="quick" href="#/cases"><b>Theatre diary</b><span>upcoming cases</span></a>' : ''}
    <a class="quick" href="#/mileage"><b>Add mileage</b><span>${mileageSummary().totalMiles.toLocaleString('en-GB')} mi logged</span></a>
  </div>`;

  /* Follow-ups */
  html += `<div class="section-label">Follow-ups</div><div class="card">`;
  if (!actions.length) {
    html += `<div class="empty">Nothing outstanding. Rare and lovely.</div>`;
  } else {
    html += actions.slice(0, 8).map(a => {
      const c = contact(a.contactId);
      const acc = account(a.accountId);
      const d = daysUntil(a.nextActionDue);
      const badge = d === null ? '' :
        d < 0 ? `<span class="badge danger">${-d}d late</span>` :
        d === 0 ? '<span class="badge warn">today</span>' :
        `<span class="badge">${relDays(a.nextActionDue)}</span>`;
      return `<div class="row">
        <button class="avatar" data-act="doneAction" data-id="${a.id}" title="Mark done"
                style="border:0;cursor:pointer">✓</button>
        <div class="row-main">
          <div class="row-title">${esc(a.nextAction)}</div>
          <div class="row-sub">${esc(c ? c.name : '')}${acc ? ' · ' + esc(acc.name) : ''}</div>
        </div>
        <div class="row-meta">${badge}</div>
      </div>`;
    }).join('');
  }
  html += `</div>`;

  /* Devices: theatre cases in the next fortnight */
  if (cases.length) {
    html += `<div class="section-label">Theatre diary</div><div class="card">` +
      cases.slice(0, 5).map(c => {
        const acc = account(c.accountId);
        return `<a class="row" href="#/cases">
          <div class="avatar nhs">${esc((c.time || '').slice(0, 5) || '—')}</div>
          <div class="row-main">
            <div class="row-title">${esc(c.procedure || 'Case')}</div>
            <div class="row-sub">${esc(c.surgeon || '')}${acc ? ' · ' + esc(acc.name) : ''}</div>
          </div>
          <div class="row-meta">${esc(relDays(c.date))}</div>
        </a>`;
      }).join('') + `</div>`;
  }

  /* Credentials about to lapse — being turned away at the door is a wasted day */
  if (creds.length) {
    html += `<div class="section-label">Access &amp; training</div><div class="card">` +
      creds.slice(0, 5).map(c => {
        const d = daysUntil(c.expires);
        return `<a class="row" href="#/credentials">
          <div class="row-main">
            <div class="row-title">${esc(c.name)}</div>
            <div class="row-sub">${esc(c.accountId ? (account(c.accountId)?.name || '') : 'All sites')}</div>
          </div>
          <div class="row-meta">${d < 0
            ? '<span class="badge danger">expired</span>'
            : `<span class="badge ${d <= 14 ? 'warn' : ''}">${d}d</span>`}</div>
        </a>`;
      }).join('') + `</div>`;
  }

  /* Accounts going cold */
  if (stale.length) {
    html += `<div class="section-label">Not seen in a while</div><div class="card">` +
      stale.slice(0, 6).map(x => `<a class="row" href="#/account/${x.acc.id}">
        <div class="avatar nhs">${esc(initials(x.acc.name))}</div>
        <div class="row-main">
          <div class="row-title">${esc(x.acc.name)}</div>
          <div class="row-sub">${x.last ? 'Last visit ' + esc(relDays(x.last.date)) : 'No visit logged'}</div>
        </div>
        <div class="row-meta"><span class="badge ${x.over > 30 ? 'danger' : 'warn'}">${x.over}d over</span></div>
      </a>`).join('') + `</div>`;
  }

  if (!S.seeded && !S.accounts.length) {
    html += `<div class="card"><div class="card-pad">
      <h2 style="font-size:16px;margin-bottom:6px">Nothing in here yet</h2>
      <p style="font-size:14px;color:var(--ink-2)">
        Load a sample territory to see how the app works, then clear it and add your own.
      </p>
      <button class="btn primary block" data-act="seed">Load sample territory</button>
    </div></div>`;
  }

  return { html, title: 'Today', sub: p.company || 'Field companion', tab: 'today' };
};

/* ---------------------------------------------------------------- Accounts */

routes.accounts = () => {
  const q = (routes.accounts._q || '').toLowerCase();
  const list = S.accounts
    .filter(a => !q || (a.name + ' ' + (a.town || '') + ' ' + (a.type || '')).toLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name));

  const html = `
    <div class="searchbar">
      <input type="text" id="accSearch" placeholder="Search accounts" value="${esc(routes.accounts._q || '')}"
             autocomplete="off" enterkeyhint="search">
    </div>
    <div class="card">
      ${list.length ? list.map(a => {
        const last = lastCallAt(a.id);
        const n = contactsFor(a.id).length;
        return `<a class="row" href="#/account/${a.id}">
          <div class="avatar nhs">${esc(initials(a.name))}</div>
          <div class="row-main">
            <div class="row-title">${esc(a.name)}</div>
            <div class="row-sub">${esc(typeLabel(a.type))}${a.town ? ' · ' + esc(a.town) : ''} · ${n} contact${n === 1 ? '' : 's'}</div>
          </div>
          <div class="row-meta">${last ? esc(fmtShort(last.date)) : '<span class="badge">new</span>'}</div>
        </a>`;
      }).join('') : '<div class="empty">No accounts match.</div>'}
    </div>
    <button class="btn block" data-act="newAccount">Add an account</button>
  `;

  return {
    html, title: 'Accounts', sub: `${S.accounts.length} in territory`, tab: 'accounts',
    after() {
      const inp = $('#accSearch');
      inp.addEventListener('input', () => {
        routes.accounts._q = inp.value;
        const pos = inp.selectionStart;
        render();
        const again = $('#accSearch');
        if (again) { again.focus(); again.setSelectionRange(pos, pos); }
      });
    },
  };
};

function typeLabel(t) {
  return ({
    trust: 'NHS Trust', practice: 'GP Practice', pcn: 'PCN', icb: 'ICB',
    private: 'Private hospital', pharmacy: 'Pharmacy', other: 'Other',
  })[t] || 'Account';
}

/* ------------------------------------------------------- Account / pre-call */

routes.account = (id) => {
  const a = account(id);
  if (!a) return { html: '<div class="empty">Account not found.</div>', title: 'Account', back: '#/accounts' };

  const people = contactsFor(a.id);
  const recent = callsFor(c => c.accountId === a.id).slice(0, 6);
  const last = recent[0];
  const open = openActions().filter(c => c.accountId === a.id);
  const accCreds = S.credentials.filter(c => c.accountId === a.id);
  const accKits = S.kits.filter(k => k.accountId === a.id && k.status === 'out');

  let html = '';

  /* The 90-second brief: everything you need between the car and the door. */
  html += `<div class="card"><div class="card-pad">
    <h1 style="font-size:19px">${esc(a.name)}</h1>
    <div class="badge-row">
      <span class="badge info">${esc(typeLabel(a.type))}</span>
      ${a.town ? `<span class="badge">${esc(a.town)}</span>` : ''}
      ${a.cycleDays ? `<span class="badge">${a.cycleDays}-day cycle</span>` : ''}
    </div>
    ${a.address ? `<p style="font-size:13.5px;color:var(--ink-2);margin-top:10px">${esc(a.address)}</p>` : ''}
    ${a.parking ? `<div class="note" style="margin-top:8px"><strong>Access:</strong> ${esc(a.parking)}</div>` : ''}
  </div></div>`;

  html += `<div class="btn-row" style="margin-bottom:14px">
    <a class="btn primary" href="#/log?account=${a.id}">Log a call here</a>
    <button class="btn" data-act="editAccount" data-id="${a.id}">Edit</button>
  </div>`;

  if (accCreds.length) {
    const bad = accCreds.filter(c => (daysUntil(c.expires) ?? 99) < 14);
    if (bad.length) {
      html += `<div class="note warn" style="margin-bottom:12px"><strong>Check before you travel:</strong>
        ${bad.map(c => esc(c.name) + ' ' + ((daysUntil(c.expires) ?? 0) < 0 ? 'has expired' : 'expires ' + relDays(c.expires))).join('; ')}.</div>`;
    }
  }

  html += `<div class="section-label">Where we left it</div><div class="card"><div class="card-pad">`;
  if (last) {
    const c = contact(last.contactId);
    html += `<div style="font-size:13px;color:var(--ink-3);margin-bottom:4px">
      ${esc(fmtDate(last.date))} · ${esc(c ? c.name : 'Unknown')} · ${esc(last.type || 'visit')}</div>`;
    if (last.discussed) html += `<p class="timeline-note">${esc(last.discussed)}</p>`;
    if (last.objection) html += `<div class="note warn" style="margin-top:8px"><strong>Objection raised:</strong> ${esc(last.objection)}</div>`;
    if (last.nextAction) html += `<div class="note" style="margin-top:8px"><strong>You promised:</strong> ${esc(last.nextAction)}${last.nextActionDue ? ' — due ' + esc(relDays(last.nextActionDue)) : ''}</div>`;
  } else {
    html += `<p style="color:var(--ink-3);font-size:14px;margin:0">No calls logged here yet.</p>`;
  }
  html += `</div></div>`;

  if (open.length) {
    html += `<div class="section-label">Outstanding promises</div><div class="card">` +
      open.map(o => `<div class="row">
        <button class="avatar" data-act="doneAction" data-id="${o.id}" style="border:0;cursor:pointer">✓</button>
        <div class="row-main"><div class="row-title">${esc(o.nextAction)}</div>
        <div class="row-sub">${esc(contact(o.contactId)?.name || '')}</div></div>
        <div class="row-meta">${esc(relDays(o.nextActionDue))}</div>
      </div>`).join('') + `</div>`;
  }

  /* Pharma: formulary position is the single most-asked question in the car park */
  if (sectorIs('pharma') && (a.formulary || []).length) {
    html += `<div class="section-label">Formulary position</div><div class="card"><div class="card-pad">` +
      a.formulary.map(f => `<dl class="kv"><dt>${esc(f.product)}</dt>
        <dd><span class="badge ${f.status === 'Included' ? 'ok' : f.status === 'Restricted' ? 'warn' : 'danger'}">${esc(f.status)}</span></dd></dl>`).join('') +
      `</div></div>`;
  }

  /* Devices: what of ours is physically sitting in this hospital */
  if (sectorIs('devices') && accKits.length) {
    html += `<div class="section-label">Our kit on site</div><div class="card">` +
      accKits.map(k => `<a class="row" href="#/kits">
        <div class="row-main"><div class="row-title">${esc(k.name)}</div>
        <div class="row-sub">Ref ${esc(k.ref || '—')}</div></div>
        <div class="row-meta">${k.due ? esc('due ' + relDays(k.due)) : ''}</div>
      </a>`).join('') + `</div>`;
  }

  html += `<div class="section-label">Contacts</div><div class="card">`;
  html += people.length ? people.map(c => {
    const lc = lastCallWith(c.id);
    return `<a class="row" href="#/contact/${c.id}">
      <div class="avatar">${esc(initials(c.name))}</div>
      <div class="row-main"><div class="row-title">${esc(c.name)}</div>
      <div class="row-sub">${esc(c.role || '')}${c.specialty ? ' · ' + esc(c.specialty) : ''}</div></div>
      <div class="row-meta">${lc ? esc(fmtShort(lc.date)) : '—'}</div>
    </a>`;
  }).join('') : '<div class="empty">No contacts yet.</div>';
  html += `</div>
    <button class="btn block" data-act="newContact" data-account="${a.id}">Add a contact</button>`;

  if (recent.length > 1) {
    html += `<div class="section-label">Call history</div><div class="card">` +
      recent.slice(1).map(c => `<a class="row" href="#/call/${c.id}">
        <div class="row-main"><div class="row-title">${esc(contact(c.contactId)?.name || 'Call')}</div>
        <div class="row-sub">${esc(c.discussed || c.objective || '')}</div></div>
        <div class="row-meta">${esc(fmtShort(c.date))}</div>
      </a>`).join('') + `</div>`;
  }

  return { html, title: a.name, sub: typeLabel(a.type), back: '#/accounts', tab: 'accounts' };
};

/* ----------------------------------------------------------- Contact detail */

routes.contact = (id) => {
  const c = contact(id);
  if (!c) return { html: '<div class="empty">Contact not found.</div>', title: 'Contact', back: '#/accounts' };
  const acc = account(c.accountId);
  const calls = callsFor(x => x.contactId === c.id);

  let html = `<div class="card"><div class="card-pad">
    <h1 style="font-size:19px">${esc(c.name)}</h1>
    <div class="badge-row">
      ${c.role ? `<span class="badge info">${esc(c.role)}</span>` : ''}
      ${c.specialty ? `<span class="badge">${esc(c.specialty)}</span>` : ''}
      ${c.kol ? '<span class="badge ok">KOL</span>' : ''}
    </div>
    ${acc ? `<p style="margin-top:10px;font-size:14px"><a href="#/account/${acc.id}">${esc(acc.name)}</a></p>` : ''}
  </div></div>`;

  html += `<div class="btn-row" style="margin-bottom:14px">
    <a class="btn primary" href="#/log?contact=${c.id}">Log a call</a>
    ${c.phone ? `<a class="btn" href="tel:${esc(c.phone)}">Call</a>` : ''}
    ${c.email ? `<a class="btn" href="mailto:${esc(c.email)}">Email</a>` : ''}
  </div>`;

  if (c.notes) {
    html += `<div class="section-label">Notes</div>
      <div class="card"><div class="card-pad"><p class="timeline-note">${esc(c.notes)}</p></div></div>`;
  }

  html += `<div class="section-label">Every call, most recent first</div><div class="card">`;
  html += calls.length ? calls.map(x => `<a class="row" href="#/call/${x.id}">
      <div class="row-main">
        <div class="row-title">${esc(fmtDate(x.date))} · ${esc(x.type || 'visit')}</div>
        <div class="row-sub">${esc(x.discussed || x.objective || 'No note')}</div>
      </div>
      ${x.aeFlagged ? '<span class="badge danger">AE</span>' : ''}
      <span class="chev">›</span>
    </a>`).join('') : '<div class="empty">No calls logged with this contact.</div>';
  html += `</div>
    <button class="btn block" data-act="editContact" data-id="${c.id}">Edit contact</button>`;

  return { html, title: c.name, sub: acc ? acc.name : '', back: acc ? '#/account/' + acc.id : '#/accounts', tab: 'accounts' };
};

/* -------------------------------------------------------------- Call detail */

routes.call = (id) => {
  const c = byId(S.calls, id);
  if (!c) return { html: '<div class="empty">Call not found.</div>', title: 'Call', back: '#/today' };
  const p = contact(c.contactId), acc = account(c.accountId);

  const field = (label, val) => val
    ? `<div class="section-label">${esc(label)}</div>
       <div class="card"><div class="card-pad"><p class="timeline-note">${esc(val)}</p></div></div>` : '';

  let html = `<div class="card"><div class="card-pad">
    <h1 style="font-size:18px">${esc(p ? p.name : 'Call')}</h1>
    <p style="font-size:13.5px;color:var(--ink-2);margin:4px 0 0">
      ${esc(fmtDate(c.date))} · ${esc(c.type || 'visit')}${acc ? ' · ' + esc(acc.name) : ''}</p>
    ${c.aeFlagged ? '<div class="note danger" style="margin-top:10px"><strong>Adverse event flagged on this call.</strong></div>' : ''}
  </div></div>`;

  html += field('Objective', c.objective);
  html += field('What was discussed', c.discussed);
  html += field('Objection', c.objection);
  html += field('Outcome', c.outcome);

  if (c.nextAction) {
    html += `<div class="section-label">Next action</div><div class="card"><div class="card-pad">
      <p class="timeline-note">${esc(c.nextAction)}</p>
      <p style="font-size:13px;color:var(--ink-3);margin:6px 0 12px">
        Due ${esc(fmtDate(c.nextActionDue))} — ${esc(relDays(c.nextActionDue))}</p>
      ${c.actionDone
        ? '<span class="badge ok">Done</span>'
        : `<button class="btn sm" data-act="doneAction" data-id="${c.id}">Mark done</button>`}
    </div></div>`;
  }

  html += `<div class="btn-row">
    <button class="btn" data-act="editCall" data-id="${c.id}">Edit</button>
    <button class="btn danger" data-act="deleteCall" data-id="${c.id}">Delete</button>
  </div>`;

  return { html, title: 'Call record', sub: fmtDate(c.date), back: p ? '#/contact/' + p.id : '#/today', tab: 'accounts' };
};

/* ------------------------------------------------------------- Log a call */

routes.log = () => {
  /* Accept #/log?contact=x or #/log?account=y so the button on a contact page
     lands the rep in a pre-filled form. */
  const raw = location.hash;
  const qi = raw.indexOf('?');
  const params = new URLSearchParams(qi >= 0 ? raw.slice(qi + 1) : '');
  const editId = params.get('edit');
  const editing = editId ? byId(S.calls, editId) : null;

  const preContact = editing ? editing.contactId : params.get('contact');
  const preAccount = editing ? editing.accountId : (params.get('account') || (preContact ? contact(preContact)?.accountId : ''));

  if (!S.contacts.length) {
    return {
      title: 'Log a call', tab: 'log',
      html: `<div class="card"><div class="card-pad">
        <h2 style="font-size:16px;margin-bottom:6px">Add a contact first</h2>
        <p style="font-size:14px;color:var(--ink-2)">A call has to be logged against someone.
        Add an account and a contact, then come back.</p>
        <a class="btn primary block" href="#/accounts">Go to accounts</a>
      </div></div>`,
    };
  }

  const contactOptions = S.contacts
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(c => {
      const acc = account(c.accountId);
      return `<option value="${c.id}" ${c.id === preContact ? 'selected' : ''}>
        ${esc(c.name)}${acc ? ' — ' + esc(acc.name) : ''}</option>`;
    }).join('');

  const types = ['Face to face', 'Theatre', 'Phone', 'Virtual', 'Meeting', 'Event'];
  const chosenType = editing ? editing.type : 'Face to face';

  const html = `
    <form id="callForm" novalidate>
      <input type="hidden" name="editId" value="${esc(editId || '')}">

      <div class="field">
        <label for="f-contact">Who did you see?</label>
        <select id="f-contact" name="contactId" required>${contactOptions}</select>
      </div>

      <div class="field-2">
        <div class="field">
          <label for="f-date">Date</label>
          <input type="date" id="f-date" name="date" value="${esc(editing ? editing.date : today())}">
        </div>
        <div class="field">
          <label for="f-dur">Minutes</label>
          <input type="number" id="f-dur" name="minutes" min="0" step="5" inputmode="numeric"
                 value="${esc(editing ? (editing.minutes || '') : '')}" placeholder="10">
        </div>
      </div>

      <div class="field">
        <label>Type of call</label>
        <div class="chips" id="typeChips">
          ${types.map(t => `<button type="button" class="chip" data-type="${esc(t)}"
            aria-pressed="${t === chosenType}">${esc(t)}</button>`).join('')}
        </div>
        <input type="hidden" name="type" id="f-type" value="${esc(chosenType)}">
      </div>

      <div class="field">
        <label for="f-discussed">What was discussed
          <button type="button" class="mic" data-mic="f-discussed" style="float:right;margin-top:-4px">🎙 Dictate</button>
        </label>
        <textarea id="f-discussed" name="discussed"
          placeholder="Talk or type. What did they say, what did you show them?">${esc(editing ? editing.discussed || '' : '')}</textarea>
        <div class="help">Dictation needs a signal. Typing always works, hospital basement or not.</div>
      </div>

      <div class="field">
        <label for="f-objection">Objection or concern raised</label>
        <input type="text" id="f-objection" name="objection"
          value="${esc(editing ? editing.objection || '' : '')}" placeholder="Cost, evidence, guideline, access…">
      </div>

      <div class="field">
        <label for="f-outcome">Outcome</label>
        <input type="text" id="f-outcome" name="outcome"
          value="${esc(editing ? editing.outcome || '' : '')}" placeholder="Agreed to trial, referred to D&amp;T, no change…">
      </div>

      <div class="field">
        <label for="f-next">What did you promise them?</label>
        <input type="text" id="f-next" name="nextAction"
          value="${esc(editing ? editing.nextAction || '' : '')}" placeholder="Send the health economics pack">
      </div>

      <div class="field">
        <label for="f-due">Follow-up by</label>
        <input type="date" id="f-due" name="nextActionDue" value="${esc(editing ? editing.nextActionDue || '' : '')}">
      </div>

      <div class="field">
        <label class="check alert">
          <input type="checkbox" name="aeFlagged" id="f-ae" ${editing && editing.aeFlagged ? 'checked' : ''}>
          <span><b>An adverse event was mentioned</b>
          <span>Any suspected side effect, product complaint or safety concern — however casually it came up.
          Tick this and the app starts your ${S.profile.aeDeadlineHours}-hour clock.</span></span>
        </label>
      </div>

      <div id="aeBox" hidden>
        <div class="field">
          <label for="f-aeprod">Product involved</label>
          <input type="text" id="f-aeprod" name="aeProduct">
        </div>
        <div class="field">
          <label for="f-aedesc">What exactly was said</label>
          <textarea id="f-aedesc" name="aeDescription"
            placeholder="Their words, as close as you can. Do not interpret or diagnose."></textarea>
          <div class="help">This is a prompt to report, not a report. Send it through your company's
          pharmacovigilance or vigilance route as well — this app does not notify anyone for you.</div>
        </div>
      </div>

      <button type="submit" class="btn primary block" style="margin-top:6px">
        ${editing ? 'Save changes' : 'Save call'}</button>
    </form>
  `;

  return {
    html, title: editing ? 'Edit call' : 'Log a call', sub: preAccount ? account(preAccount)?.name || '' : '',
    tab: 'log', back: editing ? '#/call/' + editing.id : null,
    after() {
      const aeBox = $('#aeBox'), aeChk = $('#f-ae');
      const syncAE = () => { aeBox.hidden = !aeChk.checked; };
      aeChk.addEventListener('change', syncAE); syncAE();

      $('#typeChips').addEventListener('click', e => {
        const b = e.target.closest('.chip'); if (!b) return;
        $('#typeChips').querySelectorAll('.chip').forEach(x => x.setAttribute('aria-pressed', 'false'));
        b.setAttribute('aria-pressed', 'true');
        $('#f-type').value = b.dataset.type;
      });

      $('#callForm').addEventListener('submit', e => { e.preventDefault(); saveCall(new FormData(e.target)); });
    },
  };
};

function saveCall(fd) {
  const contactId = fd.get('contactId');
  const c = contact(contactId);
  if (!c) { toast('Pick a contact'); return; }

  const editId = fd.get('editId');
  const rec = editId ? byId(S.calls, editId) : { id: uid(), createdAt: new Date().toISOString() };

  Object.assign(rec, {
    contactId,
    accountId: c.accountId,
    date: fd.get('date') || today(),
    minutes: Number(fd.get('minutes') || 0) || null,
    type: fd.get('type') || 'Face to face',
    discussed: (fd.get('discussed') || '').trim(),
    objection: (fd.get('objection') || '').trim(),
    outcome: (fd.get('outcome') || '').trim(),
    nextAction: (fd.get('nextAction') || '').trim(),
    nextActionDue: fd.get('nextActionDue') || '',
    aeFlagged: !!fd.get('aeFlagged'),
  });

  if (!editId) S.calls.push(rec);

  /* One AE record per call, created the first time the box is ticked. The clock
     runs from now — from the moment the rep became aware. */
  if (rec.aeFlagged && !S.aes.some(a => a.callId === rec.id)) {
    const now = new Date();
    S.aes.push({
      id: uid(), callId: rec.id, contactId, accountId: c.accountId,
      date: rec.date,
      product: (fd.get('aeProduct') || '').trim(),
      description: (fd.get('aeDescription') || '').trim(),
      awareAt: now.toISOString(),
      dueAt: new Date(now.getTime() + (S.profile.aeDeadlineHours || 24) * 3600000).toISOString(),
      reportedAt: null,
    });
  }

  save();
  if (rec.aeFlagged) { toast('Call saved — adverse event clock started'); go('#/ae'); }
  else { toast('Call saved'); go('#/today'); }
}

/* -------------------------------------------------------------- Compliance */

routes.compliance = () => {
  const aes = openAEs();
  const spend = S.hospitality.slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const creds = S.credentials.slice().sort((a, b) => (a.expires || '').localeCompare(b.expires || ''));
  const limit = S.profile.hospitalityLimit;
  const overLimit = spend.filter(h => h.perHead > limit);

  const html = `
    <div class="stat-row" style="margin-bottom:14px">
      <div class="stat ${aes.length ? 'alert' : ''}"><b>${aes.length}</b><span>AEs to report</span></div>
      <div class="stat ${overLimit.length ? 'alert' : ''}"><b>${overLimit.length}</b><span>over limit</span></div>
      <div class="stat"><b>${expiringCredentials(30).length}</b><span>lapsing soon</span></div>
    </div>

    <div class="note" style="margin-bottom:14px">
      This screen is a memory aid, not a compliance system. It does not notify anyone,
      and it does not replace your company's SOPs, the ABPI Code for pharma or the ABHI
      Code for devices. Your obligations sit with your employer's process.
    </div>

    <div class="quick-grid" style="margin-bottom:14px">
      <a class="quick" href="#/ae"><b>Adverse events</b><span>${aes.length} open</span></a>
      <a class="quick" href="#/hospitality"><b>Hospitality log</b><span>${spend.length} entries</span></a>
      <a class="quick" href="#/credentials"><b>Access &amp; training</b><span>${creds.length} tracked</span></a>
      <a class="quick" href="#/mileage"><b>Mileage</b><span>${money(mileageSummary().value)}</span></a>
    </div>

    <div class="section-label">Adverse events awaiting report</div>
    <div class="card">
      ${aes.length ? aes.map(a => {
        const hrs = Math.round((new Date(a.dueAt) - Date.now()) / 3600000);
        return `<a class="row" href="#/ae">
          <div class="row-main">
            <div class="row-title">${esc(a.product || 'Unspecified')}</div>
            <div class="row-sub">${esc(contact(a.contactId)?.name || '')} · ${esc(fmtDate(a.date))}</div>
          </div>
          <div class="row-meta">${hrs <= 0 ? '<span class="badge danger">overdue</span>'
            : `<span class="badge warn">${hrs}h</span>`}</div>
        </a>`;
      }).join('') : '<div class="empty">Nothing outstanding.</div>'}
    </div>

    <div class="section-label">Recent hospitality</div>
    <div class="card">
      ${spend.length ? spend.slice(0, 6).map(h => `<div class="row">
        <div class="row-main">
          <div class="row-title">${esc(h.type || 'Hospitality')} — ${esc(account(h.accountId)?.name || '')}</div>
          <div class="row-sub">${esc(fmtDate(h.date))} · ${h.attendees} attending · ${money(h.perHead)} a head</div>
        </div>
        <div class="row-meta">${h.perHead > limit
          ? '<span class="badge danger">over</span>'
          : '<span class="badge ok">ok</span>'}</div>
      </div>`).join('') : '<div class="empty">No hospitality logged.</div>'}
    </div>
  `;

  return { html, title: 'Compliance', sub: 'Your paper trail', tab: 'compliance' };
};

/* -------------------------------------------------------- Adverse events */

routes.ae = () => {
  const all = S.aes.slice().sort((a, b) => {
    if (!!a.reportedAt !== !!b.reportedAt) return a.reportedAt ? 1 : -1;
    return (a.dueAt || '').localeCompare(b.dueAt || '');
  });

  const html = `
    <div class="note danger" style="margin-bottom:14px">
      An adverse event must be passed to your company within its stated deadline —
      commonly one business day of you becoming aware. Marking it done here records
      <em>your</em> action. It does not send anything to anyone.
    </div>

    <div class="card">
      ${all.length ? all.map(a => {
        const hrs = Math.round((new Date(a.dueAt) - Date.now()) / 3600000);
        return `<div class="row" style="align-items:flex-start">
          <div class="row-main">
            <div class="row-title">${esc(a.product || 'Unspecified product')}</div>
            <div class="row-sub" style="white-space:normal">${esc(a.description || 'No detail recorded')}</div>
            <div class="badge-row">
              <span class="badge">${esc(contact(a.contactId)?.name || 'Unknown source')}</span>
              <span class="badge">${esc(fmtDate(a.date))}</span>
              ${a.reportedAt
                ? `<span class="badge ok">Reported ${esc(fmtShort(a.reportedAt.slice(0, 10)))}</span>`
                : hrs <= 0 ? '<span class="badge danger">OVERDUE</span>'
                : `<span class="badge warn">${hrs}h left</span>`}
            </div>
            ${a.reportedAt ? '' :
              `<button class="btn sm" style="margin-top:10px" data-act="reportAE" data-id="${a.id}">
                 I have reported this</button>`}
          </div>
        </div>`;
      }).join('') : '<div class="empty">No adverse events recorded.</div>'}
    </div>
  `;

  return { html, title: 'Adverse events', sub: `${openAEs().length} open`, back: '#/compliance', tab: 'compliance' };
};

/* ------------------------------------------------------------- Hospitality */

routes.hospitality = () => {
  const limit = S.profile.hospitalityLimit;
  const list = S.hospitality.slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const total = list.reduce((n, h) => n + Number(h.total || 0), 0);

  const html = `
    <div class="note" style="margin-bottom:14px">
      Your per-head limit is set to <strong>${money(limit)}</strong> in Settings. That figure is
      your company's, not a legal constant — the codes require hospitality to be
      reasonable, subordinate to the meeting, and never more than recipients would
      normally pay for themselves.
    </div>

    <form id="hospForm" class="card"><div class="card-pad">
      <div class="field">
        <label for="h-acc">Account</label>
        <select id="h-acc" name="accountId">
          ${S.accounts.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}
        </select>
      </div>
      <div class="field-2">
        <div class="field"><label for="h-date">Date</label>
          <input type="date" id="h-date" name="date" value="${today()}"></div>
        <div class="field"><label for="h-type">Type</label>
          <select id="h-type" name="type">
            <option>Meeting refreshments</option><option>Lunch</option>
            <option>Dinner</option><option>Educational meeting</option><option>Other</option>
          </select></div>
      </div>
      <div class="field-2">
        <div class="field"><label for="h-att">Attendees</label>
          <input type="number" id="h-att" name="attendees" min="1" value="1" inputmode="numeric"></div>
        <div class="field"><label for="h-total">Total spend £</label>
          <input type="number" id="h-total" name="total" min="0" step="0.01" inputmode="decimal" placeholder="0.00"></div>
      </div>
      <div class="field">
        <label for="h-note">Purpose of the meeting</label>
        <input type="text" id="h-note" name="note" placeholder="Why this meeting justified it">
      </div>
      <div id="perHeadPreview" class="note" style="margin-bottom:12px">Per head: —</div>
      <button class="btn primary block" type="submit">Add entry</button>
    </div></form>

    <div class="section-label">Logged — ${money(total)} total</div>
    <div class="card">
      ${list.length ? list.map(h => `<div class="row">
        <div class="row-main">
          <div class="row-title">${esc(h.type)} — ${money(h.total)}</div>
          <div class="row-sub">${esc(fmtDate(h.date))} · ${esc(account(h.accountId)?.name || '')} · ${h.attendees} attending</div>
          ${h.note ? `<div class="row-sub">${esc(h.note)}</div>` : ''}
        </div>
        <div class="row-meta">
          ${h.perHead > limit ? '<span class="badge danger">over</span>' : '<span class="badge ok">ok</span>'}
          <div style="margin-top:4px">${money(h.perHead)}</div>
        </div>
      </div>`).join('') : '<div class="empty">Nothing logged.</div>'}
    </div>
  `;

  return {
    html, title: 'Hospitality', sub: 'Per-head tracking', back: '#/compliance', tab: 'compliance',
    after() {
      const form = $('#hospForm');
      const preview = () => {
        const fd = new FormData(form);
        const per = Number(fd.get('total') || 0) / Math.max(1, Number(fd.get('attendees') || 1));
        const el = $('#perHeadPreview');
        el.textContent = `Per head: ${money(per)}${per > limit ? ' — above your limit' : ''}`;
        el.className = 'note' + (per > limit ? ' danger' : '');
      };
      form.addEventListener('input', preview);
      form.addEventListener('submit', e => {
        e.preventDefault();
        const fd = new FormData(form);
        const attendees = Math.max(1, Number(fd.get('attendees') || 1));
        const totalSpend = Number(fd.get('total') || 0);
        if (!totalSpend) { toast('Enter the spend'); return; }
        S.hospitality.push({
          id: uid(), accountId: fd.get('accountId'), date: fd.get('date') || today(),
          type: fd.get('type'), attendees, total: totalSpend,
          perHead: totalSpend / attendees, note: (fd.get('note') || '').trim(),
        });
        save(); toast('Hospitality logged'); render();
      });
    },
  };
};

/* ------------------------------------------------------------- Credentials */

routes.credentials = () => {
  const list = S.credentials.slice().sort((a, b) => (a.expires || '').localeCompare(b.expires || ''));

  const html = `
    <div class="note" style="margin-bottom:14px">
      Induction, mandatory training, DBS, immunisation records, credentialing systems.
      The point of this list is never to be turned away at a door again.
    </div>

    <form id="credForm" class="card"><div class="card-pad">
      <div class="field">
        <label for="c-name">What is it?</label>
        <input type="text" id="c-name" name="name" placeholder="e.g. Trust induction, DBS, manual handling" required>
      </div>
      <div class="field-2">
        <div class="field"><label for="c-acc">Applies to</label>
          <select id="c-acc" name="accountId">
            <option value="">All sites</option>
            ${S.accounts.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}
          </select></div>
        <div class="field"><label for="c-exp">Expires</label>
          <input type="date" id="c-exp" name="expires" required></div>
      </div>
      <button class="btn primary block" type="submit">Add</button>
    </div></form>

    <div class="card">
      ${list.length ? list.map(c => {
        const d = daysUntil(c.expires);
        const badge = d === null ? '' : d < 0 ? '<span class="badge danger">expired</span>'
          : d <= 30 ? `<span class="badge warn">${d} days</span>`
          : `<span class="badge ok">${d} days</span>`;
        return `<div class="row">
          <div class="row-main">
            <div class="row-title">${esc(c.name)}</div>
            <div class="row-sub">${esc(c.accountId ? (account(c.accountId)?.name || '') : 'All sites')} · ${esc(fmtDate(c.expires))}</div>
          </div>
          <div class="row-meta">${badge}
            <div><button class="btn sm ghost" data-act="delCred" data-id="${c.id}"
              style="margin-top:4px;min-height:0;padding:2px 8px">Remove</button></div>
          </div>
        </div>`;
      }).join('') : '<div class="empty">Nothing tracked yet.</div>'}
    </div>
  `;

  return {
    html, title: 'Access & training', sub: 'Expiry tracker', back: '#/compliance', tab: 'compliance',
    after() {
      $('#credForm').addEventListener('submit', e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        if (!fd.get('name') || !fd.get('expires')) { toast('Name and expiry needed'); return; }
        S.credentials.push({
          id: uid(), name: fd.get('name').trim(),
          accountId: fd.get('accountId') || null, expires: fd.get('expires'),
        });
        save(); toast('Added'); render();
      });
    },
  };
};

/* ----------------------------------------------------------------- Mileage */

routes.mileage = () => {
  const list = S.mileage.slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const sum = mileageSummary();

  const html = `
    <div class="stat-row" style="margin-bottom:14px">
      <div class="stat"><b>${sum.totalMiles.toLocaleString('en-GB')}</b><span>miles</span></div>
      <div class="stat"><b>${money(sum.value)}</b><span>at HMRC rates</span></div>
      <div class="stat"><b>${list.length}</b><span>journeys</span></div>
    </div>

    <div class="note" style="margin-bottom:14px">
      Calculated at the HMRC approved mileage rates for cars: 45p a mile for the first
      10,000 business miles in the tax year, 25p after that. Check what your employer
      actually reimburses — if it is less, the difference may be claimable.
    </div>

    <form id="mileForm" class="card"><div class="card-pad">
      <div class="field-2">
        <div class="field"><label for="m-date">Date</label>
          <input type="date" id="m-date" name="date" value="${today()}"></div>
        <div class="field"><label for="m-miles">Miles</label>
          <input type="number" id="m-miles" name="miles" min="0" step="0.1" inputmode="decimal" placeholder="0"></div>
      </div>
      <div class="field-2">
        <div class="field"><label for="m-from">From</label>
          <input type="text" id="m-from" name="from" placeholder="Home"></div>
        <div class="field"><label for="m-to">To</label>
          <input type="text" id="m-to" name="to" placeholder="Account"></div>
      </div>
      <div class="field">
        <label for="m-purpose">Purpose</label>
        <input type="text" id="m-purpose" name="purpose" placeholder="Customer visit">
      </div>
      <button class="btn primary block" type="submit">Add journey</button>
    </div></form>

    <div class="card">
      ${list.length ? list.map(m => `<div class="row">
        <div class="row-main">
          <div class="row-title">${esc(m.from || '—')} → ${esc(m.to || '—')}</div>
          <div class="row-sub">${esc(fmtDate(m.date))}${m.purpose ? ' · ' + esc(m.purpose) : ''}</div>
        </div>
        <div class="row-meta">${Number(m.miles).toLocaleString('en-GB')} mi</div>
      </div>`).join('') : '<div class="empty">No journeys logged.</div>'}
    </div>
  `;

  return {
    html, title: 'Mileage', sub: money(sum.value) + ' claimable', back: '#/more', tab: 'more',
    after() {
      $('#mileForm').addEventListener('submit', e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const miles = Number(fd.get('miles') || 0);
        if (!miles) { toast('Enter the miles'); return; }
        S.mileage.push({
          id: uid(), date: fd.get('date') || today(), miles,
          from: (fd.get('from') || '').trim(), to: (fd.get('to') || '').trim(),
          purpose: (fd.get('purpose') || '').trim(),
        });
        save(); toast('Journey added'); render();
      });
    },
  };
};

/* ------------------------------------------------- Devices: kit & theatre */

routes.kits = () => {
  const list = S.kits.slice().sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));

  const html = `
    <form id="kitForm" class="card"><div class="card-pad">
      <div class="field">
        <label for="k-name">Kit or set</label>
        <input type="text" id="k-name" name="name" placeholder="e.g. Revision hip instrument set" required>
      </div>
      <div class="field-2">
        <div class="field"><label for="k-acc">At</label>
          <select id="k-acc" name="accountId">
            ${S.accounts.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}
          </select></div>
        <div class="field"><label for="k-ref">Reference</label>
          <input type="text" id="k-ref" name="ref" placeholder="Set no."></div>
      </div>
      <div class="field-2">
        <div class="field"><label for="k-status">Status</label>
          <select id="k-status" name="status">
            <option value="out">On loan</option>
            <option value="consigned">Consignment</option>
            <option value="returned">Returned</option>
          </select></div>
        <div class="field"><label for="k-due">Due back</label>
          <input type="date" id="k-due" name="due"></div>
      </div>
      <button class="btn primary block" type="submit">Add</button>
    </div></form>

    <div class="card">
      ${list.length ? list.map(k => {
        const d = daysUntil(k.due);
        return `<div class="row">
          <div class="row-main">
            <div class="row-title">${esc(k.name)}</div>
            <div class="row-sub">${esc(account(k.accountId)?.name || '')} · ref ${esc(k.ref || '—')}</div>
          </div>
          <div class="row-meta">
            <span class="badge ${k.status === 'returned' ? 'ok' : k.status === 'consigned' ? 'info'
              : (d !== null && d < 0) ? 'danger' : 'warn'}">${esc(k.status)}</span>
            ${k.due && k.status === 'out' ? `<div style="margin-top:4px">${esc(relDays(k.due))}</div>` : ''}
            ${k.status === 'out' ? `<div><button class="btn sm ghost" data-act="returnKit" data-id="${k.id}"
              style="margin-top:4px;min-height:0;padding:2px 8px">Returned</button></div>` : ''}
          </div>
        </div>`;
      }).join('') : '<div class="empty">No kit tracked.</div>'}
    </div>
  `;

  return {
    html, title: 'Loan kit', sub: `${kitsDue().length} out`, back: '#/more', tab: 'more',
    after() {
      $('#kitForm').addEventListener('submit', e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        if (!fd.get('name')) { toast('Name the kit'); return; }
        S.kits.push({
          id: uid(), name: fd.get('name').trim(), accountId: fd.get('accountId'),
          ref: (fd.get('ref') || '').trim(), status: fd.get('status'), due: fd.get('due') || '',
        });
        save(); toast('Kit added'); render();
      });
    },
  };
};

routes.cases = () => {
  const list = S.cases.slice().sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  const upcoming = list.filter(c => (daysUntil(c.date) ?? -1) >= 0);
  const past = list.filter(c => (daysUntil(c.date) ?? -1) < 0).reverse();

  const rows = arr => arr.length ? arr.map(c => `<div class="row">
      <div class="avatar nhs">${esc((c.time || '').slice(0, 5) || '—')}</div>
      <div class="row-main">
        <div class="row-title">${esc(c.procedure || 'Case')}</div>
        <div class="row-sub">${esc(c.surgeon || '')} · ${esc(account(c.accountId)?.name || '')}</div>
        ${c.kit ? `<div class="row-sub">Kit: ${esc(c.kit)}</div>` : ''}
      </div>
      <div class="row-meta">${esc(fmtShort(c.date))}</div>
    </div>`).join('') : '<div class="empty">Nothing here.</div>';

  const html = `
    <form id="caseForm" class="card"><div class="card-pad">
      <div class="field-2">
        <div class="field"><label for="s-date">Date</label>
          <input type="date" id="s-date" name="date" value="${today()}"></div>
        <div class="field"><label for="s-time">Time</label>
          <input type="time" id="s-time" name="time"></div>
      </div>
      <div class="field">
        <label for="s-acc">Hospital</label>
        <select id="s-acc" name="accountId">
          ${S.accounts.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}
        </select>
      </div>
      <div class="field-2">
        <div class="field"><label for="s-surgeon">Surgeon</label>
          <input type="text" id="s-surgeon" name="surgeon"></div>
        <div class="field"><label for="s-proc">Procedure</label>
          <input type="text" id="s-proc" name="procedure"></div>
      </div>
      <div class="field">
        <label for="s-kit">Kit required</label>
        <input type="text" id="s-kit" name="kit" placeholder="Sets and implants to have on site">
      </div>
      <button class="btn primary block" type="submit">Add case</button>
    </div></form>

    <div class="section-label">Upcoming</div><div class="card">${rows(upcoming)}</div>
    ${past.length ? `<div class="section-label">Past</div><div class="card">${rows(past.slice(0, 10))}</div>` : ''}
  `;

  return {
    html, title: 'Theatre diary', sub: `${upcoming.length} upcoming`, back: '#/more', tab: 'more',
    after() {
      $('#caseForm').addEventListener('submit', e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        S.cases.push({
          id: uid(), date: fd.get('date') || today(), time: fd.get('time') || '',
          accountId: fd.get('accountId'), surgeon: (fd.get('surgeon') || '').trim(),
          procedure: (fd.get('procedure') || '').trim(), kit: (fd.get('kit') || '').trim(),
        });
        save(); toast('Case added'); render();
      });
    },
  };
};

/* -------------------------------------------------------------------- More */

routes.more = () => {
  const lic = S.profile.licence;
  const html = `
    <div class="card">
      <a class="row" href="#/mileage"><div class="row-main"><div class="row-title">Mileage</div>
        <div class="row-sub">${mileageSummary().totalMiles.toLocaleString('en-GB')} miles · ${money(mileageSummary().value)}</div></div><span class="chev">›</span></a>
      ${sectorIs('devices') ? `
      <a class="row" href="#/kits"><div class="row-main"><div class="row-title">Loan kit &amp; consignment</div>
        <div class="row-sub">${kitsDue().length} sets out</div></div><span class="chev">›</span></a>
      <a class="row" href="#/cases"><div class="row-main"><div class="row-title">Theatre diary</div>
        <div class="row-sub">${casesSoon().length} in the next fortnight</div></div><span class="chev">›</span></a>` : ''}
      <a class="row" href="#/compliance"><div class="row-main"><div class="row-title">Compliance</div>
        <div class="row-sub">Adverse events, hospitality, credentials</div></div><span class="chev">›</span></a>
    </div>

    <div class="section-label">Your account</div>
    <div class="card">
      <div class="row" style="cursor:default">
        <div class="row-main">
          <div class="row-title">${lic.plan === 'company' ? 'Company licence' : lic.plan === 'pro' ? 'Individual — Pro' : 'Trial'}</div>
          <div class="row-sub">${lic.company ? esc(lic.company) : 'Not linked to a company'}</div>
        </div>
        <span class="badge ${lic.plan === 'trial' ? 'warn' : 'ok'}">${esc(lic.plan)}</span>
      </div>
      <a class="row" href="#/licence"><div class="row-main"><div class="row-title">Enter a company code</div>
        <div class="row-sub">If your employer has been given free access</div></div><span class="chev">›</span></a>
      <a class="row" href="#/settings"><div class="row-main"><div class="row-title">Settings</div>
        <div class="row-sub">Sector, limits, your details</div></div><span class="chev">›</span></a>
      <a class="row" href="#/data"><div class="row-main"><div class="row-title">Your data</div>
        <div class="row-sub">Export, import, wipe</div></div><span class="chev">›</span></a>
    </div>

    <div class="note" style="margin-top:14px">
      Everything you enter stays on this device. Nothing is uploaded, because there is
      no server yet. Export regularly — if you delete the app, the data goes with it.
    </div>
  `;
  return { html, title: 'More', sub: '', tab: 'more' };
};

/* ---------------------------------------------------------------- Settings */

routes.settings = () => {
  const p = S.profile;
  const html = `
    <form id="setForm">
      <div class="card"><div class="card-pad">
        <div class="field"><label for="p-name">Your name</label>
          <input type="text" id="p-name" name="name" value="${esc(p.name)}"></div>
        <div class="field"><label for="p-co">Company</label>
          <input type="text" id="p-co" name="company" value="${esc(p.company)}"></div>
        <div class="field">
          <label for="p-sector">Sector</label>
          <select id="p-sector" name="sector">
            <option value="pharma" ${p.sector === 'pharma' ? 'selected' : ''}>Pharmaceuticals</option>
            <option value="devices" ${p.sector === 'devices' ? 'selected' : ''}>Medical devices</option>
            <option value="both" ${p.sector === 'both' ? 'selected' : ''}>Both</option>
          </select>
          <div class="help">Devices adds the theatre diary and loan-kit tracking.
          Pharma adds formulary position on accounts.</div>
        </div>
        <div class="field"><label for="p-post">Home postcode</label>
          <input type="text" id="p-post" name="homePostcode" value="${esc(p.homePostcode)}"
            placeholder="For mileage from home"></div>
      </div></div>

      <div class="section-label">Compliance thresholds</div>
      <div class="card"><div class="card-pad">
        <div class="field">
          <label for="p-ae">Adverse event reporting deadline (hours)</label>
          <input type="number" id="p-ae" name="aeDeadlineHours" min="1" max="168" value="${esc(p.aeDeadlineHours)}">
          <div class="help">Set this to whatever your company SOP states. Commonly 24 hours,
          or one business day, from you becoming aware.</div>
        </div>
        <div class="field">
          <label for="p-hosp">Hospitality limit per head (£)</label>
          <input type="number" id="p-hosp" name="hospitalityLimit" min="0" step="1" value="${esc(p.hospitalityLimit)}">
          <div class="help">Your company's internal figure. The ABPI and ABHI codes set a
          principle of reasonableness rather than a single national number.</div>
        </div>
      </div></div>

      <button class="btn primary block" type="submit">Save settings</button>
    </form>
  `;

  return {
    html, title: 'Settings', sub: '', back: '#/more', tab: 'more',
    after() {
      $('#setForm').addEventListener('submit', e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        Object.assign(S.profile, {
          name: (fd.get('name') || '').trim(),
          company: (fd.get('company') || '').trim(),
          sector: fd.get('sector'),
          homePostcode: (fd.get('homePostcode') || '').trim(),
          aeDeadlineHours: Number(fd.get('aeDeadlineHours')) || 24,
          hospitalityLimit: Number(fd.get('hospitalityLimit')) || 0,
        });
        save(); toast('Saved'); go('#/more');
      });
    },
  };
};

/* ----------------------------------------------------------------- Licence */

routes.licence = () => {
  const html = `
    <div class="note warn" style="margin-bottom:14px">
      <strong>Not yet enforceable.</strong> Codes are checked on this device only, so
      anyone could type one in. Real licensing needs a server — see the README for what
      that involves. This screen exists so the flow is designed and ready.
    </div>

    <form id="licForm" class="card"><div class="card-pad">
      <div class="field">
        <label for="l-code">Company access code</label>
        <input type="text" id="l-code" name="code" placeholder="e.g. NORTHCARE-2026" autocapitalize="characters">
        <div class="help">Issued by MedSales Intelligence Hub to companies given free access.</div>
      </div>
      <button class="btn primary block" type="submit">Apply code</button>
    </div></form>

    ${S.profile.licence.plan !== 'trial' ? `
      <button class="btn block" data-act="clearLicence">Remove current licence</button>` : ''}
  `;

  return {
    html, title: 'Licence', sub: '', back: '#/more', tab: 'more',
    after() {
      $('#licForm').addEventListener('submit', e => {
        e.preventDefault();
        const code = (new FormData(e.target).get('code') || '').trim().toUpperCase();
        if (!code) { toast('Enter a code'); return; }
        S.profile.licence = {
          plan: 'company',
          company: code.replace(/-\d+$/, '').replace(/-/g, ' '),
          since: today(),
          code,
        };
        save(); toast('Company access applied'); go('#/more');
      });
    },
  };
};

/* -------------------------------------------------------------------- Data */

routes.data = () => {
  const counts = [
    ['Accounts', S.accounts.length], ['Contacts', S.contacts.length],
    ['Calls', S.calls.length], ['Adverse events', S.aes.length],
    ['Hospitality', S.hospitality.length], ['Credentials', S.credentials.length],
    ['Journeys', S.mileage.length], ['Kit', S.kits.length], ['Cases', S.cases.length],
  ];

  const html = `
    <div class="card"><div class="card-pad">
      ${counts.map(([k, n]) => `<dl class="kv"><dt>${k}</dt><dd>${n}</dd></dl>`).join('')}
    </div></div>

    <div class="btn-row" style="margin-bottom:12px">
      <button class="btn primary" data-act="export">Export to file</button>
      <button class="btn" data-act="importPick">Import a file</button>
    </div>
    <input type="file" id="importFile" accept="application/json" hidden>

    ${!S.accounts.length ? '<button class="btn block" data-act="seed" style="margin-bottom:12px">Load sample territory</button>' : ''}

    <div class="note" style="margin-bottom:12px">
      Export gives you a JSON file with everything in it. Keep one somewhere safe —
      clearing your browser data or deleting the app takes the lot.
    </div>

    <button class="btn danger block" data-act="wipe">Delete everything</button>
  `;

  return {
    html, title: 'Your data', sub: '', back: '#/more', tab: 'more',
    after() {
      $('#importFile').addEventListener('change', e => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const data = JSON.parse(reader.result);
            if (!data || typeof data !== 'object' || !('accounts' in data)) throw new Error('shape');
            if (!confirm('This replaces everything currently in the app. Continue?')) return;
            S = Object.assign(DEFAULTS(), data, {
              profile: Object.assign(DEFAULTS().profile, data.profile || {}),
            });
            save(); toast('Imported'); render();
          } catch (err) {
            toast('That file did not look right');
          }
        };
        reader.readAsText(file);
      });
    },
  };
};

/* ------------------------------------------------------- editors (prompts) */

/* Deliberately plain prompt()-based editors. They are unlovely, but they work
   identically on every platform and needed no extra UI to get the data model
   proven. Replacing them with proper sheets is a contained piece of work. */

function newAccount() {
  const name = prompt('Account name (trust, practice, hospital)');
  if (!name) return;
  const type = (prompt('Type: trust, practice, pcn, icb, private, pharmacy, other', 'trust') || 'trust').toLowerCase();
  const town = prompt('Town') || '';
  S.accounts.push({
    id: uid(), name: name.trim(), type, town: town.trim(),
    address: '', parking: '', cycleDays: 42, formulary: [],
  });
  save(); toast('Account added'); render();
}

function editAccount(id) {
  const a = account(id); if (!a) return;
  const name = prompt('Account name', a.name); if (name === null) return;
  a.name = name.trim() || a.name;
  a.town = prompt('Town', a.town || '') ?? a.town;
  a.address = prompt('Address', a.address || '') ?? a.address;
  a.parking = prompt('Access notes — parking, entrance, where to sign in', a.parking || '') ?? a.parking;
  const cyc = prompt('Target call cycle in days', a.cycleDays || 42);
  if (cyc !== null) a.cycleDays = Number(cyc) || a.cycleDays;
  save(); toast('Saved'); render();
}

function newContact(accountId) {
  const name = prompt('Contact name'); if (!name) return;
  S.contacts.push({
    id: uid(), accountId,
    name: name.trim(),
    role: prompt('Role — consultant, pharmacist, procurement, practice manager…') || '',
    specialty: prompt('Specialty or therapy area') || '',
    email: '', phone: '', notes: '', kol: false,
  });
  save(); toast('Contact added'); render();
}

function editContact(id) {
  const c = contact(id); if (!c) return;
  const name = prompt('Name', c.name); if (name === null) return;
  c.name = name.trim() || c.name;
  c.role = prompt('Role', c.role || '') ?? c.role;
  c.specialty = prompt('Specialty', c.specialty || '') ?? c.specialty;
  c.email = prompt('Email', c.email || '') ?? c.email;
  c.phone = prompt('Phone', c.phone || '') ?? c.phone;
  c.notes = prompt('Notes — what matters to them, how they like to be approached', c.notes || '') ?? c.notes;
  c.kol = confirm('Is this contact a key opinion leader? OK for yes.');
  save(); toast('Saved'); render();
}

/* --------------------------------------------------------- global actions */

const actions = {
  seed() { seedDemo(); toast('Sample territory loaded'); render(); },

  doneAction(id) {
    const c = byId(S.calls, id); if (!c) return;
    c.actionDone = true; c.actionDoneAt = new Date().toISOString();
    save(); toast('Ticked off'); render();
  },

  reportAE(id) {
    const a = byId(S.aes, id); if (!a) return;
    if (!confirm('Confirm you have passed this to your company through the proper route.')) return;
    a.reportedAt = new Date().toISOString();
    save(); toast('Recorded as reported'); render();
  },

  returnKit(id) {
    const k = byId(S.kits, id); if (!k) return;
    k.status = 'returned'; save(); toast('Marked returned'); render();
  },

  delCred(id) {
    S.credentials = S.credentials.filter(c => c.id !== id);
    save(); render();
  },

  deleteCall(id) {
    if (!confirm('Delete this call record?')) return;
    S.calls = S.calls.filter(c => c.id !== id);
    S.aes = S.aes.filter(a => a.callId !== id);
    save(); toast('Deleted'); go('#/today');
  },

  editCall(id) { go('#/log?edit=' + id); },
  newAccount() { newAccount(); },
  editAccount(id) { editAccount(id); },
  newContact(id, el) { newContact(el.dataset.account); },
  editContact(id) { editContact(id); },

  clearLicence() {
    S.profile.licence = { plan: 'trial', company: null, since: null };
    save(); toast('Licence removed'); go('#/more');
  },

  export() {
    const blob = new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `medsales-hub-${today()}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('Exported');
  },

  importPick() { $('#importFile').click(); },

  wipe() {
    if (!confirm('Delete every account, contact and call on this device? This cannot be undone.')) return;
    if (!confirm('Really sure? Export first if you want a copy.')) return;
    S = DEFAULTS(); save(); toast('All data deleted'); go('#/today');
  },
};

document.addEventListener('click', e => {
  const btn = e.target.closest('[data-act]');
  if (btn) {
    const fn = actions[btn.dataset.act];
    if (fn) { e.preventDefault(); fn(btn.dataset.id, btn); }
    return;
  }
  const mic = e.target.closest('[data-mic]');
  if (mic) { e.preventDefault(); dictate(mic); }
});

$('#backBtn').addEventListener('click', () => {
  const to = $('#backBtn').dataset.to;
  if (to) go(to); else history.back();
});

/* --------------------------------------------------------------- dictation */

/* Web Speech API where it exists. It is Chrome and Safari only, and it sends
   audio off-device, so it needs a signal — hence the honest label in the form. */
let recog = null;

function dictate(btn) {
  const target = $('#' + btn.dataset.mic);
  if (!target) return;

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { toast('Dictation is not supported on this browser'); return; }

  if (recog) { recog.stop(); recog = null; btn.classList.remove('live'); btn.textContent = '🎙 Dictate'; return; }
  if (!navigator.onLine) { toast('Dictation needs a signal — type instead'); return; }

  recog = new SR();
  recog.lang = 'en-GB';
  recog.continuous = true;
  recog.interimResults = false;

  const base = target.value;
  let heard = '';

  recog.onresult = ev => {
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      if (ev.results[i].isFinal) heard += ev.results[i][0].transcript;
    }
    target.value = (base ? base + ' ' : '') + heard.trim();
  };
  recog.onerror = () => { toast('Dictation stopped'); cleanup(); };
  recog.onend = cleanup;

  function cleanup() {
    recog = null;
    btn.classList.remove('live');
    btn.textContent = '🎙 Dictate';
  }

  try {
    recog.start();
    btn.classList.add('live');
    btn.textContent = '● Listening — tap to stop';
  } catch (err) { toast('Could not start dictation'); cleanup(); }
}

/* ------------------------------------------------------------- sample data */

function seedDemo() {
  const d = n => {
    const x = new Date();
    x.setDate(x.getDate() + n);
    return x.toISOString().slice(0, 10);
  };

  const a1 = uid(), a2 = uid(), a3 = uid(), a4 = uid();
  const c1 = uid(), c2 = uid(), c3 = uid(), c4 = uid(), c5 = uid();

  S.accounts = [
    { id: a1, name: 'Leeds Teaching Hospitals NHS Trust', type: 'trust', town: 'Leeds',
      address: 'Great George St, Leeds LS1 3EX', cycleDays: 28,
      parking: 'Multi-storey off Clarendon Way. Sign in at Gledhow Wing reception, badge needed for theatres.',
      formulary: [
        { product: 'Cardiolex 40mg', status: 'Included' },
        { product: 'Cardiolex XR', status: 'Restricted' },
        { product: 'Nevoprin', status: 'Not listed' },
      ] },
    { id: a2, name: 'Airedale NHS Foundation Trust', type: 'trust', town: 'Keighley',
      address: 'Skipton Rd, Steeton BD20 6TD', cycleDays: 42,
      parking: 'Visitor car park, £3. Pharmacy is level 2, ring ahead.',
      formulary: [{ product: 'Cardiolex 40mg', status: 'Restricted' }] },
    { id: a3, name: 'Kirkgate Medical Practice', type: 'practice', town: 'Wakefield',
      address: '18 Kirkgate, Wakefield WF1 1JE', cycleDays: 56, parking: 'Street parking only.', formulary: [] },
    { id: a4, name: 'West Yorkshire ICB', type: 'icb', town: 'Wakefield',
      address: 'White Rose House, Wakefield WF1 1LT', cycleDays: 90, parking: '', formulary: [] },
  ];

  S.contacts = [
    { id: c1, accountId: a1, name: 'Mr Adeyemi Okafor', role: 'Consultant cardiologist',
      specialty: 'Cardiology', kol: true, email: '', phone: '',
      notes: 'Evidence-led, wants head-to-head data not marketing. Best caught before 9am in the doctors\' mess.' },
    { id: c2, accountId: a1, name: 'Priya Raman', role: 'Lead pharmacist',
      specialty: 'Cardiovascular', kol: false, email: '', phone: '',
      notes: 'Sits on D&T. Formulary submission window closes end of the quarter.' },
    { id: c3, accountId: a2, name: 'Sister Kathryn Boyle', role: 'Theatre manager',
      specialty: 'Orthopaedics', kol: false, email: '', phone: '',
      notes: 'Runs a tight list. Never turn up unannounced on a Tuesday.' },
    { id: c4, accountId: a3, name: 'Dr Helen Whitfield', role: 'GP partner',
      specialty: 'General practice', kol: false, email: '', phone: '', notes: 'Prescribing lead for the PCN.' },
    { id: c5, accountId: a4, name: 'Marcus Bell', role: 'Head of medicines optimisation',
      specialty: '', kol: false, email: '', phone: '', notes: 'Focused on budget impact above all else.' },
  ];

  S.calls = [
    { id: uid(), contactId: c1, accountId: a1, date: d(-9), type: 'Face to face', minutes: 15,
      objective: 'Introduce the 12-month outcomes data',
      discussed: 'Walked through the 12-month outcome data. He pushed hard on the comparator arm and wants the subgroup analysis for over-75s before he will move any patients.',
      objection: 'Comparator dose was not equivalent',
      outcome: 'Will review if subgroup data stacks up',
      nextAction: 'Send over-75 subgroup analysis', nextActionDue: d(-2), actionDone: false, aeFlagged: false },
    { id: uid(), contactId: c2, accountId: a1, date: d(-16), type: 'Meeting', minutes: 30,
      objective: 'Formulary submission timing',
      discussed: 'D&T meets on the 14th. She needs the budget impact model in the trust template two weeks before, so the real deadline is the end of this month.',
      objection: 'Budget impact unclear at trust level',
      outcome: 'Slot on the agenda provisionally held',
      nextAction: 'Budget impact model in trust template', nextActionDue: d(4), actionDone: false, aeFlagged: false },
    { id: uid(), contactId: c4, accountId: a3, date: d(-34), type: 'Face to face', minutes: 10,
      objective: 'Switch protocol',
      discussed: 'Practice is under pressure on the ICB prescribing incentive. Interested but will not move ahead of the ICB position.',
      objection: 'Waiting on ICB guidance',
      outcome: 'Revisit after ICB formulary review',
      nextAction: '', nextActionDue: '', actionDone: false, aeFlagged: false },
  ];

  S.credentials = [
    { id: uid(), name: 'Trust induction', accountId: a1, expires: d(23) },
    { id: uid(), name: 'Manual handling training', accountId: null, expires: d(75) },
    { id: uid(), name: 'DBS certificate', accountId: null, expires: d(210) },
    { id: uid(), name: 'Theatre credentialing', accountId: a2, expires: d(-4) },
  ];

  S.hospitality = [
    { id: uid(), accountId: a1, date: d(-16), type: 'Meeting refreshments', attendees: 8,
      total: 96, perHead: 12, note: 'Cardiology audit meeting, sandwiches' },
    { id: uid(), accountId: a3, date: d(-40), type: 'Lunch', attendees: 4,
      total: 340, perHead: 85, note: 'Practice educational lunch' },
  ];

  S.mileage = [
    { id: uid(), date: d(-9), miles: 62, from: 'Home', to: 'Leeds Teaching Hospitals', purpose: 'Customer visit' },
    { id: uid(), date: d(-16), miles: 48, from: 'Home', to: 'Airedale', purpose: 'Customer visit' },
    { id: uid(), date: d(-34), miles: 27, from: 'Home', to: 'Kirkgate Medical Practice', purpose: 'Customer visit' },
  ];

  S.kits = [
    { id: uid(), name: 'Revision hip instrument set', accountId: a2, ref: 'SET-114', status: 'out', due: d(3) },
    { id: uid(), name: 'Trial implants, size 2–6', accountId: a1, ref: 'CON-081', status: 'consigned', due: '' },
  ];

  S.cases = [
    { id: uid(), date: d(2), time: '08:30', accountId: a2, surgeon: 'Mr Dhillon',
      procedure: 'Revision THR', kit: 'SET-114 plus trial heads' },
    { id: uid(), date: d(6), time: '13:00', accountId: a1, surgeon: 'Ms Carragher',
      procedure: 'Primary TKR', kit: 'Standard set' },
  ];

  S.profile.name = S.profile.name || 'Sam';
  S.profile.company = S.profile.company || 'Sample territory';
  S.seeded = true;
  save();
}

/* -------------------------------------------------------------- connection */

function updateNet() {
  const pill = $('#netPill');
  const on = navigator.onLine;
  pill.textContent = on ? 'online' : 'offline — all working';
  pill.classList.toggle('off', !on);
}
window.addEventListener('online', updateNet);
window.addEventListener('offline', updateNet);

/* -------------------------------------------------------------------- boot */

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(err => console.warn('SW registration failed', err));
  });
}

updateNet();
render();
