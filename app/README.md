# MedSales Intelligence Hub — app

Working chassis for the MedSales Intelligence Hub mobile app: an offline-first
progressive web app, built to be wrapped with Capacitor and submitted to the App
Store and Play Store from the same codebase.

**Status: chassis, mid-pivot.** The first pass built the rep's field-admin
workflow (call logging, follow-ups, compliance). The direction has since changed
— reps already have a CRM, so the product is the *intelligence*, not another
place to type up calls. What survives that pivot is everything below the
features: the offline shell, the storage layer, the router, the design system and
the sector split. The intelligence screens get built on top of this.

## Running it

No build step, no dependencies. Serve the folder over HTTP:

```
cd app && python3 -m http.server 8080
```

Then open <http://localhost:8080>. Opening `index.html` from the filesystem
directly will not work — service workers require an HTTP origin.

On first run, tap **Load sample territory** for a populated Yorkshire patch to
click around.

## What is here

| File | Purpose |
| --- | --- |
| `index.html` | App shell — top bar, view container, tab bar |
| `app.js` | Router, storage, every screen, sample data |
| `styles.css` | Design tokens and components; light and dark |
| `sw.js` | Service worker — precaches the shell so it runs with no signal |
| `manifest.webmanifest` | Installable-app metadata, icons, shortcuts |
| `icons/` | Generated PNG icons, including a maskable variant |

## Design decisions worth knowing

**Offline is the requirement, not a feature.** Hospitals are signal black holes.
No screen has a network call on its critical path. The service worker serves the
shell cache-first, and all data lives in `localStorage` under one versioned key
(`msih.v1`).

**Two sectors, one app.** Pharma and devices reps work differently — formulary
position and prescribing pressure on one side, loan kits and theatre lists on the
other. `profile.sector` switches the modules. `sectorIs()` guards every
sector-specific block.

**Storage is local only.** There is no server, so nothing syncs and nothing is
uploaded. Export to JSON is the only backup. This is fine for a prototype and not
fine for a product — see below.

## What this is not yet

- **No backend.** No accounts, no sync, no cross-device. Clearing browser data
  loses everything. The intelligence features will force this decision, because
  crunching national prescribing data per user cannot happen on the phone.
- **Licensing is cosmetic.** The company-code screen validates nothing — codes
  are checked on-device, so anyone can type one. Real entitlement needs a server.
- **Editors are `prompt()` dialogs.** Ugly but portable; they proved the data
  model without building forms. Contained work to replace.
- **Dictation needs a signal.** The Web Speech API sends audio off-device, so it
  is unavailable in exactly the basements where it would be most welcome. The
  form says so rather than pretending.

## Getting it into the App Store

The web app is the source of truth; Capacitor wraps it.

```
npm init -y
npm i @capacitor/core @capacitor/cli @capacitor/ios @capacitor/android
npx cap init "MedSales Intelligence Hub" uk.co.medsalesintelligencehub.app --web-dir=app
npx cap add ios && npx cap add android
npx cap sync
```

Then `npx cap open ios` and build from Xcode on a Mac. Requirements outside the
code: an Apple Developer account (£99/yr inc. VAT at the time of writing) and
Google Play registration (one-off $25), plus a privacy policy URL, App Privacy
declarations, and screenshots.

Two things to expect from Apple review:

1. **Guideline 4.2 — minimum functionality.** A thin wrapper around a website
   gets rejected. An app with push alerts, offline caching and device features
   does not. The intelligence direction helps here; a webview of the Hub would
   not survive.
2. **Data handling.** If the app stores clinician details or adverse events, the
   business is a data controller under UK GDPR — privacy policy, a DPIA, and a
   considered answer to where the data lives.

## Data sources for the intelligence build

All England-only, all free, all under the Open Government Licence (attribution
required — confirm each source's terms before commercial use):

- **English Prescribing Dataset / OpenPrescribing** — monthly dispensed
  prescribing to individual GP practice, PCN and ICB level
- **Secondary Care Medicines Data (SCMD)** — monthly medicines issued, by NHS
  trust, from pharmacy stock control systems
- **NHS ODS** — every NHS organisation, its code, address and parent relationships
- **Find a Tender / Contracts Finder** — public procurement notices and awards
- **NICE** and **MHRA** — published guidance and safety updates

Both prescribing datasets run roughly two months behind. SCMD is stock issued,
not patient-level dispensing, so it shows direction of travel rather than exact
patient numbers.
