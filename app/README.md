# MedSales Intelligence Hub — app

Market intelligence for UK medical sales reps. An offline-first progressive web
app, built to be wrapped with Capacitor and submitted to the App Store and Play
Store from one codebase.

**It is deliberately not a CRM.** Reps already have one, mandated by their
employer, and they will not type their calls up twice. A CRM records what the rep
did. This records what the market did — which is the part nobody hands them.

Every screen serves one of three questions:

| Screen | Question |
| --- | --- |
| **Targets** | Where is the headroom? |
| **Movers** | What changed, and which way? |
| **Organisation** | What do I actually say when I get in the room? |
| **Radar** | What just landed that moves my market? |

## Two areas, two different data problems

**Cardiology (pharma).** Dispensed volumes are published monthly per
organisation, so share, trend and headroom are directly measurable. Ships with
four real BNF classes — oral anticoagulants, lipid-regulating drugs,
renin-angiotensin drugs, beta blockers.

**Moving & handling (devices).** No prescribing equivalent exists. Opportunity is
inferred instead from installed base, fleet age and — the field that matters most
— when the incumbent's contract ends. A trust six to twelve months from contract
end scores highest, because that is when a specification can still be shaped.
After that you are bidding on someone else's wording.

Both reduce to the same ranked list, which is the point.

## Running it

No build step, no dependencies:

```
cd app && python3 -m http.server 8080
```

Open <http://localhost:8080>. Opening `index.html` from the filesystem will not
work — service workers and `fetch` need an HTTP origin.

## The sample data problem

**This build ships invented data.** Every screen carries a banner saying so, and
that banner is not dismissible.

This matters more than it usually would. A rep who quotes an invented percentile
to a consultant and gets challenged has damaged a relationship that took a year to
build. The structure of the sample data mirrors the real feeds exactly — same
shape, same fields, same rounding — so swapping to live data is a change to
`Intel.loadArea()` and nothing else. But until that swap happens, nothing here is
a real NHS figure.

Regenerate the sample data with the script under the session scratchpad; it is
seeded, so the numbers are identical every run.

## What the real version reads

All England-only, all free, all Open Government Licence — attribution required,
and each source's terms should be checked before commercial use.

| Source | What it gives |
| --- | --- |
| English Prescribing Dataset (via OpenPrescribing) | Monthly dispensed prescribing per GP practice, PCN and ICB |
| Secondary Care Medicines Data | Monthly medicines issued per NHS trust, from pharmacy stock control |
| NHS ODS | Every NHS organisation, code, address and parent |
| Find a Tender / Contracts Finder | Award notices, values, and contract end dates |
| NICE / MHRA | Guidance, technology appraisals, safety updates, field safety notices |

Limits worth stating in the product rather than hiding: **England only**, roughly
a **two-month lag**, and SCMD is stock *issued* rather than patient-level
dispensing — direction of travel, not a patient count. Scotland, Wales and
Northern Ireland publish separately and less granularly.

Installed base for devices is the one figure no public source holds. It has to
come from the rep, which is why it is editable rather than fetched.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | App shell — top bar, view container, tab bar |
| `app.js` | Router, settings, every screen |
| `intel.js` | The analytics — share, trend, headroom, percentile, scoring, talking points |
| `charts.js` | Inline SVG charts with hover and table views |
| `styles.css` | Design tokens and components; light and dark |
| `sw.js` | Service worker — precaches shell *and datasets* |
| `data/*.json` | Bundled sample datasets |

## Design decisions worth knowing

**Offline is the requirement, not a feature.** Hospitals are signal black holes.
The datasets are precached alongside the shell, so every screen renders from local
data with no network on the critical path.

**Talking points never extrapolate.** Each line in the "what to say" block is
derived from a figure visible on the same screen. A rep who repeats one and gets
challenged has to be on solid ground.

**Chart colours were validated, not chosen by eye.** The blue/red diverging pair
was run through a colour-vision-deficiency validator against both this app's light
and dark surfaces and passes every check in both. Direction never rests on colour
alone — every value keeps its sign.

**Settings are local only.** There is no server, so notes and starred
organisations live in `localStorage` and export to JSON.

## What this needs next

- **A backend.** The blocker for everything. National prescribing data cannot be
  crunched per user on a phone — a small server has to pre-compute each rep's
  patch nightly and serve a slice. Realistically £20–50/month at low volume.
  Accounts, sync and entitlement all follow from it.
- **Push notifications.** The movers feed is the reason this is an app rather than
  a website. A rep will open a notification that says they are losing an account.
- **Territory from a postcode.** ODS makes this straightforward and it removes the
  worst part of onboarding.
- **Company licensing.** Individual subscriptions plus company-wide free access
  needs server-side entitlement; anything client-side is decorative.

## Getting it into the App Store

The web app is the source of truth; Capacitor wraps it.

```
npm init -y
npm i @capacitor/core @capacitor/cli @capacitor/ios @capacitor/android
npx cap init "MedSales Intelligence Hub" uk.co.medsalesintelligencehub.app --web-dir=app
npx cap add ios && npx cap add android
npx cap sync
```

Then `npx cap open ios` and build from Xcode on a Mac. Outside the code you need
an Apple Developer account (£99/yr inc. VAT at the time of writing), Google Play
registration ($25 one-off), a privacy policy URL, App Privacy declarations and
screenshots.

Apple guideline 4.2 rejects thin wrappers around a website. An app with push
alerts, offline caching and real computation is not one — which is another reason
the intelligence direction is the right one.
