"""Generate the bundled sample datasets.

Deterministic — a fixed seed means the same numbers every run, so the app's
screenshots and the tests agree. The shape mirrors what the real feeds return
so swapping in live data is a loader change, not a rewrite.

Organisations are invented. The BNF classes, molecule names and dataset
structure are real, because the app has to prove it can handle the real shape.
"""

import json, random, math, datetime

random.seed(20260815)

MONTHS = 24
END = datetime.date(2026, 6, 1)          # feeds run ~2 months behind


def months_back(n):
    out = []
    y, m = END.year, END.month
    for _ in range(n):
        out.append(f"{y:04d}-{m:02d}")
        m -= 1
        if m == 0:
            y, m = y - 1, 12
    return list(reversed(out))


MONTH_LIST = months_back(MONTHS)


# --------------------------------------------------------------- cardiology

# Real BNF classifications. A cardiology rep lives in chapter 2.
CARDIO_CLASSES = [
    {
        "bnf": "2.8.2",
        "name": "Oral anticoagulants",
        "short": "DOACs",
        "note": "The most contested class in cardiology. Four molecules, heavy switching, ICB-level formulary preference decides most of it.",
        "molecules": ["Apixaban", "Rivaroxaban", "Edoxaban", "Dabigatran", "Warfarin"],
    },
    {
        "bnf": "2.12",
        "name": "Lipid-regulating drugs",
        "short": "Lipids",
        "note": "Statins are commodity. The money is in the add-on tier where NICE positioning drives uptake.",
        "molecules": ["Atorvastatin", "Rosuvastatin", "Ezetimibe", "Inclisiran", "Bempedoic acid"],
    },
    {
        "bnf": "2.5.5",
        "name": "Renin-angiotensin system drugs",
        "short": "ACE / ARB",
        "note": "High volume, low margin, but a reliable read on where hypertension and heart failure workload sits.",
        "molecules": ["Ramipril", "Losartan", "Candesartan", "Lisinopril", "Sacubitril valsartan"],
    },
    {
        "bnf": "2.4",
        "name": "Beta-adrenoceptor blocking drugs",
        "short": "Beta blockers",
        "note": "Mature class. Useful mostly as a denominator for cardiology activity in a practice.",
        "molecules": ["Bisoprolol", "Atenolol", "Carvedilol", "Propranolol", "Nebivolol"],
    },
]

ICBS = [
    {"code": "QWO", "name": "West Yorkshire ICB", "region": "North East and Yorkshire"},
    {"code": "QHM", "name": "North East and North Cumbria ICB", "region": "North East and Yorkshire"},
]

PCN_NAMES = [
    "Kirkgate & Eastmoor PCN", "Airedale Valley PCN", "Calder Health PCN",
    "Wharfedale North PCN", "Pennine Edge PCN", "Riverside City PCN",
]

PRACTICE_NAMES = [
    "Kirkgate Medical Practice", "Eastmoor Surgery", "Stanley Road Health Centre",
    "Airedale Valley Surgery", "Steeton Family Practice", "Silsden Medical Group",
    "Calder Vale Practice", "Hebden Bridge Surgery", "Brighouse Health Centre",
    "Wharfedale North Surgery", "Otley Road Practice", "Guiseley Medical Centre",
    "Pennine Edge Surgery", "Moorside Health Centre", "Blackstone Lane Practice",
    "Riverside City Surgery", "Cathedral Gate Practice", "Marsh Lane Health Centre",
]


def build_cardiology():
    orgs, series = [], []

    for i, icb in enumerate(ICBS):
        orgs.append({
            "code": icb["code"], "name": icb["name"], "type": "icb",
            "parent": None, "region": icb["region"],
        })

    # three PCNs per ICB, three practices per PCN
    p_idx = 0
    for i, icb in enumerate(ICBS):
        for j in range(3):
            pcn_code = f"U{icb['code'][:1]}{i}{j}"
            pcn_name = PCN_NAMES[i * 3 + j]
            orgs.append({
                "code": pcn_code, "name": pcn_name, "type": "pcn",
                "parent": icb["code"], "region": icb["region"],
            })
            for k in range(3):
                name = PRACTICE_NAMES[p_idx % len(PRACTICE_NAMES)]
                p_idx += 1
                list_size = random.randint(4200, 16800)
                orgs.append({
                    "code": f"{chr(65+i)}{80000+p_idx}",
                    "name": name, "type": "practice", "parent": pcn_code,
                    "region": icb["region"], "listSize": list_size,
                })

    practices = [o for o in orgs if o["type"] == "practice"]

    for cls in CARDIO_CLASSES:
        for org in practices:
            # class volume scales with list size, with a practice-level factor
            # for demographics — an older list prescribes far more cardiology
            demo = random.uniform(0.62, 1.55)
            base = org["listSize"] / 1000 * random.uniform(9, 22) * demo

            # each practice has a settled preference; some are moving
            share = random.betavariate(2.2, 4.0)          # our share, 0..1
            drift = random.gauss(0, 0.010)                 # monthly drift
            # a handful of practices get a decisive switch event
            switch_at = random.randint(6, MONTHS - 3) if random.random() < 0.22 else None
            switch_size = random.choice([-0.22, -0.16, 0.18, 0.26]) if switch_at else 0

            rival = random.choice([m for m in cls["molecules"][1:]])

            for mi, month in enumerate(MONTH_LIST):
                seasonal = 1 + 0.06 * math.sin((mi / 12) * 2 * math.pi)
                growth = 1 + 0.004 * mi
                class_items = max(1, int(base * seasonal * growth * random.uniform(0.94, 1.06)))

                share = share + drift + random.gauss(0, 0.008)
                if switch_at is not None and mi == switch_at:
                    share += switch_size
                share = min(0.92, max(0.01, share))

                my_items = int(class_items * share)
                series.append({
                    "org": org["code"], "class": cls["bnf"], "month": month,
                    "classItems": class_items, "myItems": my_items,
                    "rival": rival,
                    "rivalItems": int((class_items - my_items) * random.uniform(0.35, 0.7)),
                })

    return {
        "meta": {
            "id": "cardiology",
            "name": "Cardiology",
            "kind": "pharma",
            "snapshot": MONTH_LIST[-1],
            "generated": "2026-08-15",
            "sample": True,
            "source": "Shape mirrors the English Prescribing Dataset via OpenPrescribing. Figures are invented.",
            "unit": "items",
        },
        "classes": CARDIO_CLASSES,
        "orgs": orgs,
        "series": series,
    }


# --------------------------------------------------- moving & handling (devices)

MH_CATEGORIES = [
    {"id": "hoists", "name": "Mobile and ceiling hoists",
     "note": "Capital purchase, long replacement cycle, framework-driven. Contract end dates are the whole game."},
    {"id": "slings", "name": "Slings and slide sheets",
     "note": "Consumable and repeat. Low value per unit, high stickiness once a ward is trained on a system."},
    {"id": "beds", "name": "Profiling beds and mattresses",
     "note": "Often bundled into wider ward refurbishment tenders rather than bought standalone."},
    {"id": "transfer", "name": "Transfer boards, turntables and standing aids",
     "note": "Fragmented, frequently bought locally by therapy teams rather than through procurement."},
]

TRUSTS = [
    ("RXY", "Northgate Teaching Hospitals NHS Trust", 1180, "acute teaching"),
    ("RTM", "Airedale Valley NHS Foundation Trust", 420, "acute"),
    ("RCF", "Calder & Pennine NHS Foundation Trust", 760, "acute"),
    ("RWY", "Wharfedale Community Health NHS Trust", 310, "community"),
    ("RXF", "Riverside City Hospitals NHS Trust", 940, "acute"),
    ("RGT", "Moorside Rehabilitation NHS Trust", 220, "community"),
    ("RJL", "Stanley Park Mental Health NHS Trust", 380, "mental health"),
    ("RAE", "Blackstone Bay NHS Foundation Trust", 610, "acute"),
]

COMPETITORS = ["Arjo", "Invacare", "Etac", "Handicare", "Joerns", "Prism Medical"]


def build_moving_handling():
    orgs, holdings, tenders, notices = [], [], [], []

    for code, name, beds, kind in TRUSTS:
        orgs.append({
            "code": code, "name": name, "type": "trust", "beds": beds,
            "trustType": kind, "region": "North East and Yorkshire",
        })

        for cat in MH_CATEGORIES:
            # installed base scales with beds; our share of it varies hugely
            fleet = int(beds * random.uniform(0.10, 0.42))
            ours = int(fleet * random.betavariate(1.6, 3.4))
            age = round(random.uniform(1.5, 11.0), 1)
            holdings.append({
                "org": code, "category": cat["id"],
                "fleet": fleet, "ours": ours,
                "incumbent": random.choice(COMPETITORS),
                "avgAgeYears": age,
            })

        # contract expiry — the single most actionable field for a devices rep
        for cat in random.sample(MH_CATEGORIES, k=random.randint(2, 4)):
            end = END + datetime.timedelta(days=random.randint(-120, 640))
            value = random.choice([48000, 96000, 145000, 220000, 380000, 610000])
            # the contract holder is whoever holds the fleet — these are the same
            # fact seen from two angles, and disagreeing would read as a bug
            held = next(h for h in holdings
                        if h["org"] == code and h["category"] == cat["id"])
            tenders.append({
                "org": code, "category": cat["id"],
                "title": f"{cat['name']} — supply and maintenance",
                "status": "awarded" if end > END else "expired",
                "incumbent": held["incumbent"],
                "contractEnd": end.isoformat(),
                "value": value,
                "route": random.choice([
                    "NHS Supply Chain framework", "Direct award", "Open tender",
                    "Regional collaborative", "Crown Commercial Service",
                ]),
            })

    # Safety notices — MHRA field safety notices are a real and recurring feature
    # of this category, and a legitimate reason for a rep to get a meeting.
    templates = [
        ("Sling attachment clip wear", "slings", "Inspection interval reduced; affected batches to be withdrawn."),
        ("Ceiling track anchor inspection", "hoists", "Annual load testing requirement clarified for older installations."),
        ("Bed side-rail entrapment gap", "beds", "Dimensional check required against current entrapment guidance."),
        ("Standing aid brake assembly", "transfer", "Servicing bulletin issued for units above a stated age."),
        ("Hoist battery charger recall", "hoists", "Specific charger serial ranges to be quarantined."),
    ]
    for i, (title, cat, detail) in enumerate(templates):
        d = END - datetime.timedelta(days=random.randint(10, 400))
        notices.append({
            "id": f"FSN-SAMPLE-{i+1:03d}", "title": title, "category": cat,
            "date": d.isoformat(), "detail": detail,
            "type": "Field safety notice",
        })

    return {
        "meta": {
            "id": "moving-handling",
            "name": "Moving & handling",
            "kind": "devices",
            "snapshot": END.isoformat()[:7],
            "generated": "2026-08-15",
            "sample": True,
            "source": "Shape mirrors Find a Tender / Contracts Finder award notices, NHS ODS and MHRA field safety notices. Figures are invented.",
            "unit": "units",
        },
        "categories": MH_CATEGORIES,
        "orgs": orgs,
        "holdings": holdings,
        "tenders": tenders,
        "notices": notices,
    }


# --------------------------------------------------------------------- radar

def build_radar():
    """Guidance and safety items. Real bodies, invented items, clearly flagged."""
    items = [
        ("NICE", "Technology appraisal", "cardiology", -18,
         "Lipid-lowering add-on therapy after inadequate response to statins",
         "Positions the add-on tier for secondary prevention. Read the eligible population definition closely — it is narrower than the headline."),
        ("NICE", "Guideline update", "cardiology", -46,
         "Atrial fibrillation: anticoagulation review",
         "Reinforces annual review of anticoagulation choice. A legitimate reason to ask practices to run a search."),
        ("MHRA", "Drug safety update", "cardiology", -73,
         "Interaction warning for a widely used lipid-regulating combination",
         "Expect pharmacist-led searches. Have the interaction data to hand before you are asked."),
        ("NICE", "Quality standard", "cardiology", -120,
         "Cardiac rehabilitation uptake",
         "Indirect, but it moves what cardiology teams are measured on this year."),
        ("MHRA", "Field safety notice", "moving-handling", -22,
         "Sling attachment components — inspection interval reduced",
         "Every trust with the affected system must act. A reason to be in front of the manual handling lead this month."),
        ("NHS England", "Procurement", "moving-handling", -9,
         "Framework refresh for patient handling equipment",
         "Framework refreshes reset who can bid. Know the timetable before the trust does."),
        ("HSE", "Guidance", "moving-handling", -155,
         "Manual handling in health and social care",
         "The backbone reference for any moving and handling business case. Quote it, do not paraphrase it."),
    ]
    out = []
    for i, (body, kind, area, days, title, why) in enumerate(items):
        out.append({
            "id": f"R{i+1:03d}", "body": body, "kind": kind, "area": area,
            "date": (END + datetime.timedelta(days=days)).isoformat(),
            "title": title, "why": why,
        })
    return sorted(out, key=lambda x: x["date"], reverse=True)


base = "/home/user/fran-meal-prep/app/data/"
import os
os.makedirs(base, exist_ok=True)

for fn, obj in [
    ("cardiology.json", build_cardiology()),
    ("moving-handling.json", build_moving_handling()),
    ("radar.json", {"meta": {"sample": True}, "items": build_radar()}),
]:
    with open(base + fn, "w") as f:
        json.dump(obj, f, separators=(",", ":"))
    print(fn, os.path.getsize(base + fn), "bytes")
