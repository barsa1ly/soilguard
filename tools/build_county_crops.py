"""Main crops of each county: data/fieldplan/XX/county_crops.json, from the USDA NASS Quick Stats bulk file of crops.

Source: USDA National Agricultural Statistics Service, Quick Stats (public domain, no key). The datasets page
https://www.nass.usda.gov/datasets lists the bulk files; the crops file, qs.crops_YYYYMMDD.txt.gz (about 1.06 GB gzip,
tab-separated, about 24 million rows, rebuilt every day under a new name), is read from
https://www.nass.usda.gov/sites/default/files/datasets/qs.crops_YYYYMMDD.txt.gz. It is kept outside the repo (default
folder ../fieldplan-build/nass beside the repo, i.e. E:/LocalAi/fieldplan-build/nass) and streamed with gzip, never
unpacked (about 70 s). --download reads the current name from the datasets page and fetches the file (skipped if there).

Kept: annual values (FREQ_DESC ANNUAL, REFERENCE_PERIOD_DESC YEAR) of DOMAIN_DESC TOTAL at county, agricultural
statistics district (ASD) and state level, for ten crops matched by their exact SHORT_DESC (see CROPS):
  corn (CORN, GRAIN), sorghum (SORGHUM, GRAIN), cotton (COTTON, UPLAND), wheat (WHEAT, WINTER), peanut (PEANUTS),
  soybean (SOYBEANS), rice (RICE), sunflower (SUNFLOWER, all types), alfalfa (HAY, ALFALFA) and
  bermuda (HAY, (EXCL ALFALFA): all hay but alfalfa, named "Hay (other than alfalfa)").
Only finished crop years count: years before the file's year (the current year's "YEAR" rows are the latest monthly
forecast until the January annual summaries).
Per county and crop:
  acres  SURVEY acres planted (harvested for the two hays; corn and sorghum planted for all purposes, silage included, as
         NASS gives no planted acres for grain alone): the mean of the latest 3 years with a number from the latest
         census year on (so an estimate NASS stopped publishing does not outrank the census); else the latest CENSUS
         (2022) acres harvested ("src" "CENSUS", "h": 1). "yrs" names the years. A crop with no number but a withheld
         "(D)" in that census (or the latest survey year) is kept as {"d": true} ("grown, acres withheld"); "(Z)" and the
         other codes count as no number; a crop with no acres is dropped. Survey hay below state level ends in 1986, so
         both hays come from the census.
  irr    census acres harvested under PRODN_PRACTICE IRRIGATED in the latest census, "irrPct" their share of the census
         acres harvested; "irrD" if withheld; absent if not published (often none irrigated). Where the census withholds
         upland cotton or winter wheat but publishes all cotton or all wheat (it hides one farm's Pima or spring wheat
         that way), the census figures are for all cotton or all wheat, flagged "cAll": 1; for wheat only where spring and
         durum wheat are under 5% of the state's census wheat acres (else the winter wheat stays withheld, {"d": true}:
         in Minnesota or the Dakotas all wheat is mostly spring wheat).
  y      SURVEY county yield, mean of the latest 5 years with a number within the last 15 finished years, and only if
         there are at least 3: all practices "y" and, where published, IRRIGATED "yIrr" and NON-IRRIGATED "yNon" (NASS
         ended that split in 2018, wheat 2019); "yUnit" (BU / ACRE, LB / ACRE, TONS / ACRE) and "yYrs" ("yIrrYrs"/
         "yNonYrs" when their years differ). A crop may have acres but no yield of its own.
  The census files a whole farm under the county of its headquarters, the survey by where the crop grows, so census
  acres (and "irr") can differ from survey acres, even exceed them (Wharton rice 2022: 62,277 vs 43,800 planted);
  "irrPct" compares census with census.
"asdYields" and "stateYields" hold the same yields for each ASD (NASS stopped ASD totals after 2019) and the state, for
counties without their own. NASS publishes county estimates only for counties with enough reports; the rest of each
district is pooled as "OTHER (COMBINED) COUNTIES" (county code 998, no county ANSI). Those rows belong to no one county,
so they are left out (they are inside the district and state figures); such counties take acres from the census and
yields from their district or the state. ASD 98 ("OTHER DISTRICTS, ALL COUNTIES") is a pool of districts and is left out.

Run: python -I tools/build_county_crops.py [TX OK ...] [--file path.txt.gz] [--download]
Writes data/fieldplan/XX/county_crops.json for each state (default TX) and prints a summary.
"""
import datetime as dt
import gzip
import json
import re
import sys
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
OUT = ROOT / "data" / "fieldplan"
RAW = ROOT.parent / "fieldplan-build" / "nass"
PAGE = "https://www.nass.usda.gov/datasets"
BASE = "https://www.nass.usda.gov/sites/default/files/datasets/"
UA = "Mozilla/5.0 (compatible; county-crops-builder)"
# state FIPS codes (as in build_states.STATES, which needs requests; this script uses the standard library only)
FIPS = dict(zip(
    "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA "
    "RI SC SD TN TX UT VT VA WA WV WI WY".split(),
    "01 02 04 05 06 08 09 10 11 12 13 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31 32 33 34 35 36 37 38 39 40 41 42 "
    "44 45 46 47 48 49 50 51 53 54 55 56".split()))

# key: (label, survey acres, census acres, census irrigated acres, yield SHORT_DESC prefix, yield unit)
CROPS = {
    "corn": ("Corn (grain)", "CORN - ACRES PLANTED", "CORN, GRAIN - ACRES HARVESTED",
             "CORN, GRAIN, IRRIGATED - ACRES HARVESTED", "CORN, GRAIN", "BU / ACRE"),
    "sorghum": ("Sorghum (grain)", "SORGHUM - ACRES PLANTED", "SORGHUM, GRAIN - ACRES HARVESTED",
                "SORGHUM, GRAIN, IRRIGATED - ACRES HARVESTED", "SORGHUM, GRAIN", "BU / ACRE"),
    "cotton": ("Cotton (upland)", "COTTON, UPLAND - ACRES PLANTED", "COTTON, UPLAND - ACRES HARVESTED",
               "COTTON, UPLAND, IRRIGATED - ACRES HARVESTED", "COTTON, UPLAND", "LB / ACRE"),
    "wheat": ("Winter wheat", "WHEAT, WINTER - ACRES PLANTED", "WHEAT, WINTER - ACRES HARVESTED",
              "WHEAT, WINTER, IRRIGATED - ACRES HARVESTED", "WHEAT, WINTER", "BU / ACRE"),
    "peanut": ("Peanuts", "PEANUTS - ACRES PLANTED", "PEANUTS - ACRES HARVESTED",
               "PEANUTS, IRRIGATED - ACRES HARVESTED", "PEANUTS", "LB / ACRE"),
    "soybean": ("Soybeans", "SOYBEANS - ACRES PLANTED", "SOYBEANS - ACRES HARVESTED",
                "SOYBEANS, IRRIGATED - ACRES HARVESTED", "SOYBEANS", "BU / ACRE"),
    "rice": ("Rice", "RICE - ACRES PLANTED", "RICE - ACRES HARVESTED",
             "RICE, IRRIGATED - ACRES HARVESTED", "RICE", "LB / ACRE"),
    "sunflower": ("Sunflower", "SUNFLOWER - ACRES PLANTED", "SUNFLOWER - ACRES HARVESTED",
                  "SUNFLOWER, IRRIGATED - ACRES HARVESTED", "SUNFLOWER", "LB / ACRE"),
    "alfalfa": ("Alfalfa hay", "HAY, ALFALFA - ACRES HARVESTED", "HAY, ALFALFA - ACRES HARVESTED",
                "HAY, ALFALFA, IRRIGATED - ACRES HARVESTED", "HAY, ALFALFA", "TONS / ACRE"),
    "bermuda": ("Hay (other than alfalfa)", "HAY, (EXCL ALFALFA) - ACRES HARVESTED",
                "HAY, (EXCL ALFALFA) - ACRES HARVESTED", "HAY, (EXCL ALFALFA), IRRIGATED - ACRES HARVESTED",
                "HAY, (EXCL ALFALFA)", "TONS / ACRE"),
}
# census items for the whole commodity, used when the class above is withheld (to hide one farm's Pima or spring
# wheat, the census may withhold upland cotton or winter wheat yet publish all cotton or all wheat)
CENSUS_ALL = {"cotton": ("COTTON - ACRES HARVESTED", "COTTON, IRRIGATED - ACRES HARVESTED"),
              "wheat": ("WHEAT - ACRES HARVESTED", "WHEAT, IRRIGATED - ACRES HARVESTED")}
PRACTICES = {"y": "", "yIrr": ", IRRIGATED", "yNon": ", NON-IRRIGATED"}
YIELD_DESC = {f"{c[4]}{pr} - YIELD, MEASURED IN {c[5]}" for c in CROPS.values() for pr in PRACTICES.values()}
# the other classes in the census's all-wheat figure: where a county grows any (or hides them), all wheat is not winter
# wheat, so a withheld winter wheat figure stays withheld ({"d": true}) rather than taking all wheat's acres
CENSUS_OTHER = {"wheat": ("WHEAT, SPRING, (EXCL DURUM) - ACRES HARVESTED", "WHEAT, SPRING, DURUM - ACRES HARVESTED")}
SURVEY_ALL = {"wheat": "WHEAT - ACRES PLANTED"}  # the state's survey of all wheat, when the census withholds its classes
WANTED = (YIELD_DESC | {c[i] for c in CROPS.values() for i in (1, 2, 3)} | {d for p in CENSUS_ALL.values() for d in p}
          | {d for p in CENSUS_OTHER.values() for d in p} | set(SURVEY_ALL.values()))
LEVELS = {"COUNTY": "c", "AGRICULTURAL DISTRICT": "a", "STATE": "s"}
DIGITS = {"BU / ACRE": 1, "LB / ACRE": 0, "TONS / ACRE": 2}
POOLED_ASD = {"98"}  # OTHER DISTRICTS, ALL COUNTIES
YIELD_SPAN = 15  # finished years a yield may come from
ACRE_YEARS, YIELD_YEARS = 3, 5
YIELD_MIN = 3  # fewer years than this is no yield (one or two years, e.g. 2011's drought alone, mislead)


def current_file(folder):
    """Reads the crops file's current name from the datasets page and downloads it into folder (if not there)."""
    req = urllib.request.Request(PAGE, headers={"User-Agent": UA})
    html = urllib.request.urlopen(req, timeout=60).read().decode("utf-8", "replace")
    m = re.search(r'href="(/sites/default/files/datasets/(qs\.crops_\d{8}\.txt\.gz))"', html)
    if not m:
        sys.exit(f"no qs.crops file named on {PAGE}")
    path = folder / m.group(2)
    if not path.exists():
        folder.mkdir(parents=True, exist_ok=True)
        print("downloading", BASE + m.group(2), flush=True)
        tmp = path.with_suffix(".part")
        req = urllib.request.Request(BASE + m.group(2), headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=120) as r, open(tmp, "wb") as f:
            while b := r.read(1 << 22):
                f.write(b)
        tmp.replace(path)
    return path


def num(v):
    """A VALUE as a float, "D" if withheld, None for anything else ((Z), (NA), (X), (S), blank)."""
    v = v.strip().replace(",", "")
    if v == "(D)":
        return "D"
    try:
        return float(v)
    except ValueError:
        return None


def read(path, states, last_year):
    """Streams the gzip file once. Per state: vals {(level, area, source, SHORT_DESC): {year: value}}, counties
    {fips: (name, asd, year)}, ASD names {code: (name, year)} and the count of pooled county-998 rows."""
    fips = {FIPS[s]: s for s in states}
    out = {s: {"vals": {}, "cty": {}, "asd": {}, "pooled": 0} for s in states}
    rows = kept = 0
    with gzip.open(path, "rt", encoding="utf-8", errors="replace", newline="") as f:
        hdr = f.readline().rstrip("\r\n").split("\t")
        ix = {h: i for i, h in enumerate(hdr)}
        need = ["SOURCE_DESC", "SHORT_DESC", "DOMAIN_DESC", "AGG_LEVEL_DESC", "STATE_FIPS_CODE", "ASD_CODE", "ASD_DESC",
                "COUNTY_ANSI", "COUNTY_CODE", "COUNTY_NAME", "YEAR", "FREQ_DESC", "REFERENCE_PERIOD_DESC", "VALUE"]
        miss = [h for h in need if h not in ix]
        if miss:
            sys.exit(f"columns missing from {path.name}: {miss}")
        (iSrc, iDesc, iDom, iAgg, iSt, iAsd, iAsdN, iAnsi, iCode, iName, iYr, iFreq, iRef, iVal) = (ix[h] for h in need)
        tags = [f"\t{s}\t" for s in states]  # STATE_ALPHA: a quick test before splitting the line
        for line in f:
            rows += 1
            if not any(t in line for t in tags):
                continue
            r = line.split("\t")
            if len(r) != len(hdr):
                continue
            st = fips.get(r[iSt])
            lvl = LEVELS.get(r[iAgg])
            if st is None or lvl is None:
                continue
            S = out[st]
            year = int(r[iYr])
            pooled = lvl == "c" and (r[iCode] == "998" or not r[iAnsi])
            if lvl == "c" and not pooled:
                key = r[iSt] + r[iAnsi]
                prev = S["cty"].get(key)
                if prev is None or year >= prev[2]:
                    S["cty"][key] = (r[iName], r[iAsd], year)
            if lvl in "ca" and r[iAsd] and r[iAsdN] and r[iAsd] not in POOLED_ASD:
                prev = S["asd"].get(r[iAsd])
                if prev is None or year >= prev[1]:
                    S["asd"][r[iAsd]] = (r[iAsdN], year)
            desc = r[iDesc]
            if (desc not in WANTED or r[iDom] != "TOTAL" or r[iFreq] != "ANNUAL" or r[iRef] != "YEAR"
                    or year > last_year):
                continue
            if pooled:
                S["pooled"] += 1
                continue
            v = num(r[iVal])
            if v is None:
                continue
            area = r[iSt] + r[iAnsi] if lvl == "c" else r[iAsd] if lvl == "a" else ""
            S["vals"].setdefault((lvl, area, r[iSrc], desc), {})[year] = v
            kept += 1
    return out, rows, kept


def years_label(ys):
    ys = sorted(ys)
    if ys == list(range(ys[0], ys[-1] + 1)):
        return str(ys[0]) if len(ys) == 1 else f"{ys[0]}-{ys[-1]}"
    return ",".join(map(str, ys))


def latest(series, n, min_year):
    """The latest n years with a number (> 0) from min_year on: (mean, [years]) or (None, [])."""
    ys = sorted((y for y, v in series.items() if isinstance(v, float) and v > 0 and y >= min_year), reverse=True)[:n]
    if not ys:
        return None, []
    return sum(series[y] for y in ys) / len(ys), ys


def yields(vals, lvl, area, crop, min_year):
    c = CROPS[crop]
    out = {}
    for fld, pr in PRACTICES.items():
        m, ys = latest(vals.get((lvl, area, "SURVEY", f"{c[4]}{pr} - YIELD, MEASURED IN {c[5]}"), {}), YIELD_YEARS, min_year)
        if len(ys) < YIELD_MIN:
            continue
        d = DIGITS[c[5]]
        out[fld] = round(m, d) if d else int(round(m))
        out[fld + "Yrs"] = years_label(ys)
    if not out:
        return {}
    out["yUnit"] = c[5]
    for k in ("yIrrYrs", "yNonYrs"):
        if k in out and out[k] == out.get("yYrs"):
            del out[k]
    return out


OTHER_MAX = 0.05  # the most the other classes may make of the state's census acres for all wheat to stand for winter


def other_share(vals, crop, census_year):
    """The state's census acres of the other classes (spring, durum wheat) as a share of all of the crop; where the census
    withholds them, 1 - the state's winter share (census, else the survey's planted acres); 0 for a crop without other
    classes; 1 when none of these is published (so all wheat does not stand for winter)."""
    if crop not in CENSUS_OTHER:
        return 0.0
    tot = vals.get(("s", "", "CENSUS", CENSUS_ALL[crop][0]), {}).get(census_year)
    if not isinstance(tot, float) or tot <= 0:
        return 1.0
    oth = [vals.get(("s", "", "CENSUS", d), {}).get(census_year) for d in CENSUS_OTHER[crop]]
    if not any(o == "D" for o in oth):
        return sum(o for o in oth if isinstance(o, float)) / tot
    # the other classes withheld (to hide a few farms): 1 - the state's winter share, from the census, else the survey
    win = vals.get(("s", "", "CENSUS", CROPS[crop][2]), {}).get(census_year)
    if isinstance(win, float) and win > 0:
        return max(0.0, 1 - win / tot)
    sw = vals.get(("s", "", "SURVEY", CROPS[crop][1]), {}).get(census_year)
    sa = vals.get(("s", "", "SURVEY", SURVEY_ALL[crop]), {}).get(census_year)
    if isinstance(sw, float) and isinstance(sa, float) and sa > 0:
        return max(0.0, 1 - sw / sa)
    return 1.0


def county_crop(vals, fips, crop, census_year, yield_from):
    c = CROPS[crop]
    rec = {}
    sv = vals.get(("c", fips, "SURVEY", c[1]), {})
    tot, irr = c[2], c[3]
    cv = vals.get(("c", fips, "CENSUS", tot), {}).get(census_year)
    if cv == "D" and crop in CENSUS_ALL and other_share(vals, crop, census_year) < OTHER_MAX:
        # withheld, not absent (no upland row beside all cotton: Pima only; spring and durum wheat a small share)
        av = vals.get(("c", fips, "CENSUS", CENSUS_ALL[crop][0]), {}).get(census_year)
        if isinstance(av, float) and av > 0:
            tot, irr = CENSUS_ALL[crop]
            cv = av
            rec["cAll"] = 1
    m, ys = latest(sv, ACRE_YEARS, census_year)
    if m is not None:
        rec.update(acres=int(round(m)), yrs=years_label(ys), src="SURVEY")
    elif isinstance(cv, float) and cv > 0:
        rec.update(acres=int(round(cv)), yrs=str(census_year), src="CENSUS", h=1)
    else:
        sl = max((y for y in sv if y >= census_year), default=None)
        if sl is not None and sv[sl] == "D":
            rec.update(d=True, yrs=str(sl), src="SURVEY")
        elif cv == "D":
            rec.update(d=True, yrs=str(census_year), src="CENSUS")
        else:
            return None
    iv = vals.get(("c", fips, "CENSUS", irr), {}).get(census_year)
    if isinstance(iv, float) and iv > 0:
        rec.update(irr=int(round(iv)), irrYr=census_year)
        if isinstance(cv, float) and cv > 0:
            rec["irrPct"] = min(100, int(round(100 * iv / cv)))
    elif iv == "D":
        rec.update(irrD=True, irrYr=census_year)
    rec.update(yields(vals, "c", fips, crop, yield_from))
    return rec


def build(S, meta, last_year):
    vals = S["vals"]
    # the latest Census of Agriculture with county rows (the state-level "CENSUS" of 2023 is the Irrigation and Water
    # Management Survey, with no counties)
    census_year = max((y for (lvl, area, src, desc), s in vals.items() if lvl == "c" and src == "CENSUS" for y in s), default=None)
    if census_year is None:  # no county census rows at all (DC): nothing to build
        return None
    yield_from = last_year - YIELD_SPAN + 1
    counties = {}
    for fips in sorted(S["cty"]):
        name, asd, _ = S["cty"][fips]
        crops = {k: rec for k in CROPS if (rec := county_crop(vals, fips, k, census_year, yield_from))}
        crops = dict(sorted(crops.items(), key=lambda kv: -(kv[1].get("acres") or 0)))
        counties[fips] = {"name": name, "asd": asd, "crops": crops}
    used = {c["asd"] for c in counties.values()}
    asds = {a: S["asd"][a][0] for a in sorted(S["asd"]) if a in used}
    asd_y = {}
    for a in asds:
        ys = {k: y for k in CROPS if (y := yields(vals, "a", a, k, yield_from))}
        if ys:
            asd_y[a] = ys
    state_y = {k: y for k in CROPS if (y := yields(vals, "s", "", k, yield_from))}
    return {"source": meta, "crops": {k: c[0] for k, c in CROPS.items()}, "asds": asds, "counties": counties,
            "asdYields": asd_y, "stateYields": state_y}


def main():
    args = sys.argv[1:]
    path = None
    if "--file" in args:
        i = args.index("--file")
        path = Path(args[i + 1])
        del args[i:i + 2]
    download = "--download" in args
    states = [a.upper() for a in args if a != "--download"] or ["TX"]
    bad = [s for s in states if s not in FIPS]
    if bad:
        sys.exit(f"unknown state codes: {bad}")
    if path is None:
        if download:
            path = current_file(RAW)
        else:
            found = sorted(RAW.glob("qs.crops_*.txt.gz"))
            if not found:
                sys.exit(f"no qs.crops_*.txt.gz in {RAW}; run with --download or --file")
            path = found[-1]
    m = re.search(r"_(\d{4})(\d{2})(\d{2})\.txt\.gz$", path.name)
    made = dt.date(*map(int, m.groups())) if m else dt.date.fromtimestamp(path.stat().st_mtime)
    last_year = made.year - 1
    print("reading", path, "crop years to", last_year, flush=True)
    data, rows, kept = read(path, states, last_year)
    print(f"{rows:,} rows read, {kept:,} kept")
    meta = {
        "name": "USDA NASS Quick Stats",
        "file": path.name,
        "url": BASE + path.name,
        "page": PAGE,
        "read": dt.date.fromtimestamp(path.stat().st_mtime).isoformat(),
        "note": f"Crop years to {last_year}. acres: mean of the latest 3 survey years (planted; hay harvested) since the "
                "census, else the census (acres harvested, h:1); d: withheld; irr: census irrigated acres harvested; "
                f"yields: mean of the latest 5 survey years since {last_year - YIELD_SPAN + 1} (at least 3).",
    }
    for st in states:
        res = build(data[st], meta, last_year)
        if res is None:
            print(f"{st}: no county crop data in the file; skipped")
            continue
        d = OUT / st
        d.mkdir(parents=True, exist_ok=True)
        p = d / "county_crops.json"
        p.write_text(json.dumps(res, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
        cc = res["counties"].values()
        recs = [r for c in cc for r in c["crops"].values()]
        print(f"{st}: {p} {p.stat().st_size:,} bytes; {len(res['counties'])} counties "
              f"({sum(1 for c in cc if not c['crops'])} with none of the crops), {len(recs)} county crops "
              f"(survey {sum(r.get('src') == 'SURVEY' and 'acres' in r for r in recs)}, "
              f"census {sum(r.get('src') == 'CENSUS' and 'acres' in r for r in recs)}, withheld {sum('d' in r for r in recs)}, "
              f"own yields {sum('yUnit' in r for r in recs)}); {len(res['asds'])} districts; "
              f"{data[st]['pooled']:,} pooled county-998 rows left out")


if __name__ == "__main__":
    main()
