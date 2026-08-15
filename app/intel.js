/* Intelligence layer — the part a CRM cannot do.
 *
 * A CRM records what the rep did. This records what the market did: who is
 * prescribing or buying what, which way it is moving, and where the headroom is.
 *
 * Two very different data problems sit behind one interface:
 *
 *   Cardiology (pharma)      — monthly dispensed volumes per organisation, so
 *                              share and trend are directly measurable.
 *   Moving & handling (devices) — no prescribing equivalent exists. Opportunity
 *                              is inferred from installed base, fleet age and,
 *                              above all, when the incumbent's contract ends.
 *
 * Both reduce to the same three questions the app has to answer:
 *   where is the headroom, what is moving, and what do I say when I get there.
 */

'use strict';

const Intel = (() => {

  const cache = new Map();

  /* Datasets are bundled and precached, so this resolves offline after the
     first run. Swapping to live feeds means changing this function alone. */
  async function loadArea(id) {
    if (cache.has(id)) return cache.get(id);
    const res = await fetch(`data/${id}.json`, { cache: 'force-cache' });
    if (!res.ok) throw new Error(`Could not load ${id}`);
    const data = await res.json();
    index(data);
    cache.set(id, data);
    return data;
  }

  /** Build the lookups every screen needs, once per dataset. */
  function index(d) {
    d._org = new Map(d.orgs.map(o => [o.code, o]));

    if (d.meta.kind === 'pharma') {
      // series keyed org|class, each sorted oldest first
      d._series = new Map();
      for (const r of d.series) {
        const k = r.org + '|' + r.class;
        let arr = d._series.get(k);
        if (!arr) d._series.set(k, arr = []);
        arr.push(r);
      }
      for (const arr of d._series.values()) arr.sort((a, b) => a.month.localeCompare(b.month));
      d._months = [...new Set(d.series.map(r => r.month))].sort();
    } else {
      d._hold = new Map(d.holdings.map(h => [h.org + '|' + h.category, h]));
      d._tenders = new Map();
      for (const t of d.tenders) {
        const k = t.org + '|' + t.category;
        if (!d._tenders.has(k)) d._tenders.set(k, t);
      }
    }
  }

  const org = (d, code) => d._org.get(code) || null;
  const practices = d => d.orgs.filter(o => o.type === 'practice');
  const trusts = d => d.orgs.filter(o => o.type === 'trust');

  /** The unit of analysis a screen works on — a practice, or a trust. */
  const units = d => d.meta.kind === 'pharma' ? practices(d) : trusts(d);

  /* ------------------------------------------------------------ pharma maths */

  function series(d, orgCode, cls) {
    return d._series.get(orgCode + '|' + cls) || [];
  }

  function latest(d, orgCode, cls) {
    const s = series(d, orgCode, cls);
    const r = s[s.length - 1];
    if (!r) return null;
    return { ...r, share: r.classItems ? r.myItems / r.classItems : 0 };
  }

  /** Share change in percentage points over `back` months. */
  function deltaPP(d, orgCode, cls, back = 3) {
    const s = series(d, orgCode, cls);
    if (s.length < back + 1) return null;
    const now = s[s.length - 1], then = s[s.length - 1 - back];
    const a = now.classItems ? now.myItems / now.classItems : 0;
    const b = then.classItems ? then.myItems / then.classItems : 0;
    return {
      pp: (a - b) * 100,
      items: now.myItems - then.myItems,
      fromMonth: then.month,
      rival: now.rival,
    };
  }

  /**
   * Monthly items available if this organisation moved to the rep's target
   * share. The number that turns a data screen into a call list.
   */
  function headroom(d, orgCode, cls, targetShare) {
    const l = latest(d, orgCode, cls);
    if (!l) return 0;
    return Math.max(0, Math.round(l.classItems * targetShare - l.myItems));
  }

  /** Class volume per 1,000 patients — lets small and large lists be compared. */
  function intensity(d, orgCode, cls) {
    const l = latest(d, orgCode, cls);
    const o = org(d, orgCode);
    if (!l || !o || !o.listSize) return null;
    return l.classItems / (o.listSize / 1000);
  }

  /** Where this organisation sits against every other one, 0–100. */
  function percentile(d, orgCode, cls, fn = intensity) {
    const vals = practices(d)
      .map(o => ({ code: o.code, v: fn(d, o.code, cls) }))
      .filter(x => x.v != null)
      .sort((a, b) => a.v - b.v);
    const i = vals.findIndex(x => x.code === orgCode);
    if (i < 0 || vals.length < 2) return null;
    return Math.round((i / (vals.length - 1)) * 100);
  }

  /* ----------------------------------------------------------- device maths */

  function holding(d, orgCode, cat) {
    return d._hold.get(orgCode + '|' + cat) || null;
  }

  function tender(d, orgCode, cat) {
    return d._tenders.get(orgCode + '|' + cat) || null;
  }

  function monthsUntil(iso) {
    if (!iso) return null;
    const now = new Date();
    const then = new Date(iso);
    if (isNaN(then)) return null;
    return Math.round((then - now) / (30.44 * 86400000));
  }

  /**
   * Devices opportunity score. Units of headroom, weighted by how close the
   * incumbent's contract is to ending and how tired the existing fleet is.
   *
   * The contract weighting is the domain judgement: a trust six to twelve
   * months from contract end is in the window where a specification can still
   * be influenced. Two years out, nobody is listening. Already expired and
   * you are probably too late for this cycle.
   */
  function deviceScore(d, orgCode, cat) {
    const h = holding(d, orgCode, cat);
    if (!h) return null;
    const gap = Math.max(0, h.fleet - h.ours);
    const t = tender(d, orgCode, cat);
    const m = t ? monthsUntil(t.contractEnd) : null;

    let window = 0.35;
    if (m !== null) {
      if (m < 0) window = 0.25;            // missed this cycle
      else if (m <= 3) window = 0.7;       // late, spec likely fixed
      else if (m <= 12) window = 1.0;      // the window
      else if (m <= 20) window = 0.6;
      else window = 0.3;
    }

    const age = Math.min(1.3, 0.5 + h.avgAgeYears / 12);
    return { gap, months: m, tender: t, holding: h, score: gap * window * age };
  }

  /* -------------------------------------------------------------- rankings */

  /** Ranked opportunities across the patch. Same shape for both sectors. */
  function targets(d, key, opts = {}) {
    const targetShare = opts.targetShare ?? 0.35;
    const limit = opts.limit ?? 50;

    if (d.meta.kind === 'pharma') {
      return units(d).map(o => {
        const l = latest(d, o.code, key);
        if (!l) return null;
        const room = headroom(d, o.code, key, targetShare);
        const del = deltaPP(d, o.code, key, 3);
        return {
          org: o, share: l.share, classItems: l.classItems, myItems: l.myItems,
          value: room, delta: del, rival: l.rival,
          pct: percentile(d, o.code, key),
        };
      }).filter(x => x && x.value > 0)
        .sort((a, b) => b.value - a.value)
        .slice(0, limit);
    }

    return units(d).map(o => {
      const s = deviceScore(d, o.code, key);
      if (!s || s.gap <= 0) return null;
      return {
        org: o, value: Math.round(s.score), gap: s.gap, months: s.months,
        tender: s.tender, holding: s.holding,
        share: s.holding.fleet ? s.holding.ours / s.holding.fleet : 0,
      };
    }).filter(Boolean)
      .sort((a, b) => b.value - a.value)
      .slice(0, limit);
  }

  /** Biggest share movements — the push-notification feed. */
  function movers(d, key, back = 3, limit = 20) {
    if (d.meta.kind !== 'pharma') {
      // Devices proxy: contracts entering or leaving the influence window.
      return units(d).map(o => {
        const t = tender(d, o.code, key);
        if (!t) return null;
        const m = monthsUntil(t.contractEnd);
        if (m === null || m > 18 || m < -6) return null;
        return { org: o, months: m, tender: t, pp: -m, isDevice: true };
      }).filter(Boolean).sort((a, b) => a.months - b.months).slice(0, limit);
    }

    return units(d).map(o => {
      const del = deltaPP(d, o.code, key, back);
      const l = latest(d, o.code, key);
      if (!del || !l) return null;
      return { org: o, ...del, share: l.share, classItems: l.classItems };
    }).filter(x => x && Math.abs(x.pp) >= 1)
      .sort((a, b) => Math.abs(b.pp) - Math.abs(a.pp))
      .slice(0, limit);
  }

  /* --------------------------------------------------------- talking points */

  /**
   * The "what do I say" generator. Every line has to be defensible from the
   * data on screen — a rep who repeats one of these to a consultant and gets
   * challenged must be on solid ground, so nothing here extrapolates.
   */
  function talkingPoints(d, orgCode, key, targetShare) {
    const out = [];

    if (d.meta.kind === 'pharma') {
      const l = latest(d, orgCode, key);
      if (!l) return out;
      const del = deltaPP(d, orgCode, key, 3);
      const pct = percentile(d, orgCode, key);
      const room = headroom(d, orgCode, key, targetShare);
      const cls = d.classes.find(c => c.bnf === key);

      if (del && del.pp <= -3) {
        out.push({
          tone: 'bad',
          text: `Share here has fallen ${Math.abs(del.pp).toFixed(1)} percentage points since ${monthName(del.fromMonth)} — ${Math.abs(del.items)} fewer items a month. Something changed. Find out what before you pitch anything new.`,
        });
      } else if (del && del.pp >= 3) {
        out.push({
          tone: 'good',
          text: `Up ${del.pp.toFixed(1)} points since ${monthName(del.fromMonth)}, ${del.items} more items a month. Momentum worth protecting — ask what drove it so you can repeat it elsewhere.`,
        });
      }

      if (pct !== null && pct >= 75 && l.share < targetShare) {
        out.push({
          tone: 'opportunity',
          text: `High volume, low share. This practice is in the top ${100 - pct}% nationally for ${cls ? cls.short.toLowerCase() : 'this class'} per patient, but you hold only ${(l.share * 100).toFixed(0)}% of it. ${room} items a month sit between here and your target.`,
        });
      }

      if (pct !== null && pct >= 80) {
        out.push({
          tone: 'context',
          text: `Prescribes more ${cls ? cls.short.toLowerCase() : 'in this class'} per 1,000 patients than ${pct}% of practices — an older or sicker list than average. Lead with workload, not with product.`,
        });
      }

      if (l.rival) {
        out.push({
          tone: 'context',
          text: `${l.rival} is the main alternative in this class here. Know its access position at ICB level before you walk in.`,
        });
      }

      if (cls && cls.note) out.push({ tone: 'context', text: cls.note });

    } else {
      const s = deviceScore(d, orgCode, key);
      if (!s) return out;
      const cat = d.categories.find(c => c.id === key);
      const o = org(d, orgCode);

      if (s.months !== null && s.months >= 4 && s.months <= 12) {
        out.push({
          tone: 'opportunity',
          text: `Contract ends in ${plural(s.months, 'month')}. This is the window — specifications are usually drafted around six months out, and after that you are bidding on someone else's wording.`,
        });
      } else if (s.months !== null && s.months >= 0 && s.months < 4) {
        out.push({
          tone: 'bad',
          text: `Contract ends in ${plural(s.months, 'month')} — too late to shape the specification, which will already be written. Play for the extension, or start positioning now for the cycle after this one.`,
        });
      } else if (s.months !== null && s.months > 12) {
        out.push({
          tone: 'context',
          text: `Contract has ${plural(s.months, 'month')} to run. Too early to sell, right on time to build the relationship and understand what they dislike about the incumbent.`,
        });
      } else if (s.months !== null && s.months < 0) {
        out.push({
          tone: 'bad',
          text: `Contract ended ${plural(Math.abs(s.months), 'month')} ago. Either it rolled over quietly or a new award has landed — find out which before spending another visit here.`,
        });
      }

      if (s.holding.avgAgeYears >= 8) {
        out.push({
          tone: 'opportunity',
          text: `Average fleet age is ${s.holding.avgAgeYears} years, past the point where servicing costs usually start making replacement the cheaper argument.`,
        });
      }

      out.push({
        tone: 'context',
        text: `${s.holding.ours} of an estimated ${s.holding.fleet} units are yours. ${s.holding.incumbent} holds most of the rest.`,
      });

      if (o && o.beds) {
        out.push({
          tone: 'context',
          text: `${o.beds.toLocaleString('en-GB')} beds, ${o.trustType}. Size the business case per ward, not per trust — that is the unit the manual handling lead actually controls.`,
        });
      }

      if (cat && cat.note) out.push({ tone: 'context', text: cat.note });
    }

    return out;
  }

  function plural(n, word) {
    return `${n} ${word}${n === 1 ? '' : 's'}`;
  }

  function monthName(m) {
    if (!m) return '';
    const [y, mo] = m.split('-');
    return new Date(Number(y), Number(mo) - 1, 1)
      .toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  }

  return {
    loadArea, org, units, practices, trusts,
    series, latest, deltaPP, headroom, intensity, percentile,
    holding, tender, monthsUntil, deviceScore,
    targets, movers, talkingPoints, monthName,
  };
})();
