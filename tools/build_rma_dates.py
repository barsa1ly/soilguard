"""Crop-insurance planting dates by county: data/fieldplan/XX/rma_dates.json, from USDA RMA's Actuarial Data Master.

Source: USDA Risk Management Agency (RMA), Actuarial Data Master (ADM), free on RMA's public file server:
  https://pubfs-rma.fpac.usda.gov/pub/References/actuarial_data_master/<year>/<year>_ADM_YTD.zip
The year is the crop (reinsurance) year; the default is the latest year folder that holds a year-to-date (YTD) file.
The YTD zip (about 2.7 GB) holds every ADM table as pipe-delimited text with a header row; the field layout is its
member A00010 AdmLayout (also ADMLayout.zip, a PDF, in the same folder). Only the members needed are read, in place,
with HTTP Range requests (about 80 MB, under a minute); --zip reads a downloaded copy instead.

Tables read
  A00200 Date                 one row per commodity, insurance plan, state, county (and sub-county), type, practice:
                              Earliest Planting Date, Final Planting Date, End of Late Planting Period Date (kept);
                              sales closing, acreage reporting and other dates (not kept)
  A00420 Commodity            commodity names            A00540 Type                type names (per commodity)
  A00490 IrrigationPractice, A00450 CroppingPractice, A00500 OrganicPractice     the parts of a practice, named
  A00510 Practice             practice names (per commodity), used only if a row lacks the parts above
  A00430 CommodityType, A00410 Class, A00470 IntendedUse   names used only to tell apart rows type and practice do not
  A00520 State                state abbreviations and codes          A00440 County       county codes (998 = All Counties)

What is kept
  Crops (app key: RMA commodity): corn 0041 Corn; sorghum 0051 Grain Sorghum; cotton 0021 Cotton (upland; Pima, 0022,
  left out); wheat and wheat_spring 0011 Wheat (below); peanut 0075 Peanuts; soybean 0081 Soybeans; rice 0018 Rice; sunflower 0078 Sunflowers;
  alfalfa 0032 Forage Seeding, alfalfa types only (offered in northern states, not Texas); potato 0084 Potatoes, all
  its types (Russets, Reds, Whites, Yellows, Seed and the others; added 2026-12-07). RMA has no planting dates
  for bermudagrass or other perennial hay (Forage Production 0033 and PRF 0088 carry none), so there is no bermuda key.
  Wheat's types are Winter 011, Spring 012, Khorasan (Spring) 017, Durum (Spring) 018 and Durum (Winter) 019. A row of a
  spring type (the name says Spring) whose final planting date falls in March to August is spring-sown wheat and goes to
  wheat_spring; every other row stays wheat, the wheat sown in fall or winter: winter types, and spring types RMA dates
  in winter (Texas's Spring type, January; New Mexico's Spring and Durum (Spring), February). In the 2027 file the
  spring-sown rows (April to June) are in CA, CO, IA, ID, ME, MN, MT, ND, NE, NV, OR, SD, UT, VT, WA, WI, WY (and AK);
  tools/build_county_crops.py builds wheat_spring for those states (SPRING_STATES). Where some rows went to
  wheat_spring, wheat's name says "(fall- and winter-sown types)". North Dakota and Minnesota have no winter type rows
  of their own in any record category: checked 2026-12-07 on the whole 2027 Date table (A00200), all of their wheat
  rows are Spring 012, Durum (Spring) 018 or (North Dakota) Khorasan (Spring) 017, category 01 only, so their winter
  wheat (NASS: 60,000-145,000 acres harvested a year in North Dakota, 2021-2025) has no RMA dates here and wheat is
  listed in their "missing"; the builder drops none of their rows. (Montana's Winter rows are in categories 01 and 05.)
  Rows: record categories 01 (county) and 03 (sub-county: part of a county drawn on RMA's actuarial map, e.g. Texas
  cotton in Briscoe, Dickens, Floyd; kept with "sub": "<code>"); not 02/04/06 (written agreements) or 05 (dates for one
  insurance option). Rows with a Deleted Date are dropped. County 998 "All Counties" rows, where a state has them, go
  to "all_counties" (they apply to a county with no row of its own).
  Plans: the individual plans' dates (Revenue Protection 02, else Yield Protection 01, RP-HPE 03, APH 90, Dollar 50
  (Forage Seeding), YDO 55, then SCO/ECO/HIP 31-33, 87-89, 37, which carry the same dates). Area plans (04-06), STAX
  (35-36), Margin Protection (16-17) and MCO (67-69) have no late planting period: their "final planting date" is the
  individual plans' end of late planting, so they are not used.
  Merging: an organic practice with the same dates as its conventional practice is dropped; then the rows of a county
  and crop with the same dates become one entry, its type and practice the names it covers ("" = all of the crop's
  2+ types, or all of that type's practices, in that county; a county's only type is named, e.g. Winter wheat, and so
  is a cropping practice all of a type's practices share, e.g. Fall peanuts). "missing" lists crops with no rows
  (wheat_spring, a part of RMA's wheat, is never listed there: a state without it sows no wheat in spring).
  Dates are written MM-DD (fall-sown crops, e.g. winter wheat, are planted in the year before the crop year: the
  note says which months; the dates run early <= final <= late and may cross New Year).

Run:  python -I tools/build_rma_dates.py [TX OK ... | ALL] [--year 2027] [--zip local.zip] [--out data/fieldplan]
Writes data/fieldplan/XX/rma_dates.json per state and prints what it read and kept. Python standard library only.

Yearly refresh: RMA replaces a year's YTD zip in place as it posts daily files (the 2027 file was last replaced on
2026-12-01, 13:58 CST; the 2027 folder opened with a daily file on 2026-04-15, so a 2028 folder with its own YTD file can
be expected in 2027). To see whether anything changed, build into another folder (--out) and compare the files.
Checked 2026-12-07, before wheat_spring: all 48 states built from the 2026-12-01 file matched data/fieldplan exactly
(2027 crop year). The same day the spring wheat split rebuilt the files from that same file (source.read 2026-12-07):
17 rma_dates.json changed (the wheat_spring rows; every earlier wheat row is in wheat or wheat_spring, except that
Montana's and South Dakota's spring-type rows now say type '' when they cover all of a county's spring types), with
19 county_crops.json (tools/build_county_crops.py: classes, wheat_spring, wheat winter only; Arizona, California and
New Mexico's wheat now take in durum, which they sow in winter). Compare against those files, not the ones before.
Potato (later on 2026-12-07, the same 2026-12-01 file, still RMA's YTD zip that day): all 48 files rebuilt; every row
of the other crops came out identical, so the change is the potato rows (in 37 states; none in AR, GA, IL, KY, LA, MS,
NH, SC, TN, UT, VT; Connecticut's under its planning region 09110, as RMA keys its counties), "Potatoes" in "crops",
potato in "missing" where it has no rows, and the note's months for potato dates in the year before (AZ, CA, FL).
"""
import argparse
import collections
import datetime
import io
import json
import re
import sys
import time
import urllib.request
import zipfile
from pathlib import Path

BASE = "https://pubfs-rma.fpac.usda.gov/pub/References/actuarial_data_master/"
OUT = Path(__file__).resolve().parent.parent / "data" / "fieldplan"

# app key: (RMA commodity code, RMA type codes kept or None for all)
CROPS = {
    "corn": ("0041", None), "sorghum": ("0051", None), "cotton": ("0021", None), "wheat": ("0011", None),
    "wheat_spring": ("0011", None),
    "peanut": ("0075", None), "soybean": ("0081", None), "rice": ("0018", None), "sunflower": ("0078", None),
    "alfalfa": ("0032", {"824", "825"}), "potato": ("0084", None),
}
# a crop key whose spring-sown rows go to a key of their own: wheat's spring types with a final planting date in March
# to August (spring_sown); its spring types dated in winter (Texas, New Mexico) and its winter types stay wheat
SPLIT = {"wheat": "wheat_spring"}


def spring_sown(type_name, final):
    """A spring type (Spring, Durum (Spring), Khorasan (Spring)) with its final planting date (YYYYMMDD) in March-August."""
    return "spring" in type_name.lower() and 3 <= int(final[4:6]) <= 8


# Plans whose final planting date is the real one (first found is used); see the docstring.
PLANS = ["02", "01", "03", "90", "50", "55", "31", "32", "33", "87", "88", "89", "37"]
NONE = "997"  # "No ... Specified" in every code table


class HttpFile(io.RawIOBase):
    """A read-only, seekable view of a remote file through HTTP Range requests (blocks of 8 MB, one kept)."""

    def __init__(self, url, block=8 << 20):
        self.url, self.pos, self.block, self.cache, self.requests, self.bytes = url, 0, block, (None, b""), 0, 0
        with urllib.request.urlopen(urllib.request.Request(url, method="HEAD"), timeout=60) as r:
            self.size = int(r.headers["Content-Length"])
            self.modified = r.headers.get("Last-Modified", "")

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, off, whence=0):
        self.pos = off if whence == 0 else self.pos + off if whence == 1 else self.size + off
        return self.pos

    def _get(self, a, b):
        for attempt in range(4):
            try:
                req = urllib.request.Request(self.url, headers={"Range": f"bytes={a}-{b - 1}"})
                with urllib.request.urlopen(req, timeout=300) as r:
                    if r.status != 206:
                        sys.exit(f"{self.url}: the server ignored the Range request (HTTP {r.status}); "
                                 "download the zip and pass it with --zip")
                    d = r.read()
                if len(d) != b - a:
                    raise IOError(f"short read {len(d)} of {b - a}")
                self.requests += 1
                self.bytes += len(d)
                return d
            except (OSError, IOError) as e:
                if attempt == 3:
                    raise
                print(f"  retry {a}-{b}: {e}", file=sys.stderr)
                time.sleep(5 * (attempt + 1))

    def read(self, n=-1):
        if n is None or n < 0:
            n = self.size - self.pos
        n = min(n, self.size - self.pos)
        if n <= 0:
            return b""
        if n >= self.block:
            out = self._get(self.pos, self.pos + n)
        else:
            parts, p, end = [], self.pos, self.pos + n
            while p < end:
                bi = p // self.block
                if self.cache[0] != bi:
                    self.cache = (bi, self._get(bi * self.block, min(self.size, (bi + 1) * self.block)))
                o = p - bi * self.block
                chunk = self.cache[1][o:o + end - p]
                parts.append(chunk)
                p += len(chunk)
            out = b"".join(parts)
        self.pos += len(out)
        return out


def listing(url):
    with urllib.request.urlopen(url, timeout=60) as r:
        return r.read().decode("utf-8", "replace")


def find_zip(year):
    """(year, zip name) of the given year, or of the latest year folder with a YTD (or full-year) file."""
    years = [int(year)] if year else sorted({int(y) for y in re.findall(r'href="\./(\d{4})/', listing(BASE))},
                                            reverse=True)
    for y in years:
        m = re.search(rf'href="\./({y}_ADM(?:_YTD)?\.zip)"', listing(f"{BASE}{y}/"), re.I)
        if m:
            return y, m.group(1)
        if year:
            sys.exit(f"no {y}_ADM_YTD.zip in {BASE}{y}/")
    sys.exit("no year folder with a YTD file")


def lines(z, table):
    """The header, then the rows (lists of fields), of a member matched by its table id (e.g. A00200), streamed."""
    name = next((n for n in z.namelist() if f"_{table}_" in n), None)
    if name is None:
        sys.exit(f"no {table} member in the zip")
    with z.open(name) as raw:
        txt = io.TextIOWrapper(raw, encoding="latin-1", newline="")
        head = next(txt).rstrip("\r\n").split("|")
        yield head
        for line in txt:
            if line.strip():
                yield line.rstrip("\r\n").split("|")


def table(z, tid, keys, name):
    """{key tuple (or single key): name} from a small code table; deleted rows left out."""
    it = lines(z, tid)
    h = next(it)
    ix = [h.index(k) for k in keys]
    ni, di = h.index(name), h.index("Deleted Date")
    out = {}
    for p in it:
        if not p[di]:
            k = tuple(p[i] for i in ix)
            out[k[0] if len(k) == 1 else k] = p[ni].strip()
    return out


def mmdd(d):
    return f"{d[4:6]}-{d[6:8]}" if d else None


def practice_label(irr, crop):
    """'Irrigated', 'Non-Irrigated (Skip Row)', 'Irrigated (Spring)', 'Sprinkler Irrigated' ..."""
    if crop and "rrigated" in crop:
        return crop
    if irr and crop:
        return f"{irr} ({crop})"
    return irr or crop or ""


def practices_label(ps, allps, comp, order):
    """Name a set of a type's practices. All of them: "", unless they share one cropping practice (a type offered only
    as Fall, or Sprinkler Irrigated, is named so). When the set is every irrigation practice of some cropping
    practices (or the reverse), name only the part that narrows it: 'Spring', 'Non-Irrigated'; else list them."""
    if ps == allps:
        C = {comp[p][1] for p in ps}
        return next(iter(C)) if len(C) == 1 and None not in C else ""
    full = ", ".join(sorted(ps, key=order.get))
    parts = [comp[p] for p in ps]
    I, C = {x[0] for x in parts}, {x[1] for x in parts}
    if set(parts) != {(i, c) for i in I for c in C}:
        return full
    allI, allC = {comp[p][0] for p in allps}, {comp[p][1] for p in allps}
    if I == allI and C != allC and None not in C:
        return ", ".join(sorted(C))
    if C == allC and I != allI and None not in I:
        return ", ".join(sorted(I))
    return full


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("states", nargs="*", default=["TX"],
                    help="state abbreviations or FIPS codes (default TX), or ALL for every state in A00520")
    ap.add_argument("--year", help="ADM crop year (default: latest with a YTD file)")
    ap.add_argument("--zip", help="a local copy of <year>_ADM_YTD.zip instead of Range reads")
    ap.add_argument("--out", default=str(OUT), help="output root (default data/fieldplan)")
    a = ap.parse_args()
    t0 = time.time()

    if a.zip:
        zname = Path(a.zip).name
        year = int(a.year or re.match(r"(\d{4})", zname).group(1))
        src, url_folder = open(a.zip, "rb"), f"{BASE}{year}/"
    else:
        year, zname = find_zip(a.year)
        url_folder = f"{BASE}{year}/"
        src = HttpFile(url_folder + zname)
        print(f"{url_folder}{zname}: {src.size / 1e9:.2f} GB, {src.modified}")
    z = zipfile.ZipFile(src)
    sy = str(year)

    # code tables
    st_abbr = table(z, "A00520", ["State Abbreviation"], "State Code")
    st_name = table(z, "A00520", ["State Code"], "State Abbreviation")
    counties = table(z, "A00440", ["State Code", "County Code"], "County Name")
    it = lines(z, "A00420")
    h = next(it)
    comm = {}
    for p in it:
        r = dict(zip(h, p))
        if not r["Deleted Date"] and (r["Commodity Code"] not in comm or r["Commodity Year"] == sy):
            comm[r["Commodity Code"]] = r["Commodity Name"].strip()
    types = table(z, "A00540", ["Commodity Code", "Type Code"], "Type Name")
    pracs = table(z, "A00510", ["Commodity Code", "Practice Code"], "Practice Name")
    irrs = table(z, "A00490", ["Irrigation Practice Code"], "Irrigation Practice Name")
    crops_p = table(z, "A00450", ["Cropping Practice Code"], "Cropping Practice Name")
    orgs = table(z, "A00500", ["Organic Practice Code"], "Organic Practice Name")
    ctypes = table(z, "A00430", ["Commodity Type Code"], "Commodity Type Name")
    classes = table(z, "A00410", ["Class Code"], "Class Name")
    uses = table(z, "A00470", ["Intended Use Code"], "Intended Use Name")

    want = {}
    if [s.upper() for s in a.states] == ["ALL"]:
        a.states = sorted(st_name)
    for s in a.states:
        s = s.upper()
        code = s.zfill(2) if s.isdigit() else st_abbr.get(s)
        if code not in st_name:
            sys.exit(f"unknown state {s}")
        want[code] = st_name[code]
    by_code = {c: k for k, (c, _) in CROPS.items() if k not in SPLIT.values()}

    # the Date table: one pass for every state asked for
    it = lines(z, "A00200")
    h = next(it)
    I = {k: i for i, k in enumerate(h)}
    iS, iC, iCat, iPlan = I["State Code"], I["Commodity Code"], I["Record Category Code"], I["Insurance Plan Code"]
    opt = lambda k: I.get(k)  # noqa: E731  (fields missing from older layouts)
    KEYF = ["County Code", "Sub County Code", "Commodity Code", "Type Code", "Practice Code", "Commodity Type Code",
            "Class Code", "Sub Class Code", "Intended Use Code", "Irrigation Practice Code", "Cropping Practice Code",
            "Organic Practice Code", "Interval Code"]
    kix = [opt(k) for k in KEYF]
    iE, iF, iL = I["Earliest Planting Date"], I["Final Planting Date"], I["End of Late Planting Period Date"]
    iDel, iRel = I["Deleted Date"], I["Released Date"]
    stats = {s: collections.Counter() for s in want}
    keep = {s: collections.defaultdict(dict) for s in want}  # state -> key -> plan -> row
    total = 0
    for p in it:
        total += 1
        s = p[iS]
        if s not in want or p[iC] not in by_code:
            continue
        c = stats[s]
        c["rows"] += 1
        tf = CROPS[by_code[p[iC]]][1]
        if tf and p[I["Type Code"]] not in tf:
            c["other types"] += 1
            continue
        if p[iCat] not in ("01", "03"):
            c[f"category {p[iCat]} skipped"] += 1
            continue
        if p[iDel]:
            c["deleted"] += 1
            continue
        if p[iPlan] not in PLANS:
            c["other plans' rows (area, STAX, MP, MCO, ...)"] += 1
            continue
        k = tuple(p[i] if i is not None else NONE for i in kix)
        old = keep[s][k].get(p[iPlan])
        if old is not None:
            c["superseded rows (same key, older release)"] += 1
        if old is None or p[iRel] > old[iRel]:
            keep[s][k][p[iPlan]] = p
    print(f"A00200 Date: {total:,} rows read; {time.time() - t0:.0f} s"
          + (f", {src.requests} range requests, {src.bytes / 1e6:.0f} MB" if not a.zip else ""))

    today = datetime.date.today().isoformat()
    for s, stname in want.items():
        c = stats[s]
        released = ""
        # 1. one row per key, from the first plan in PLANS; labels
        ent = collections.defaultdict(list)  # (county, crop) -> [dict]
        for k, plans in keep[s].items():
            plan = next(pl for pl in PLANS if pl in plans)
            if plan not in ("02", "01"):
                c[f"plan {plan} used"] += 1
            p = plans[plan]
            if not p[iF]:
                c["no final date"] += 1
                continue
            released = max(released, p[iRel])
            county, sub, cc, tc, pc, ctc, clc, scc, iuc, irc, crc, orc, ivc = k
            crop = by_code[cc]
            if crop in SPLIT and spring_sown(types.get((cc, tc), ""), p[iF]):
                crop = SPLIT[crop]
            tl = types.get((cc, tc), tc) if tc != NONE else ""
            irr = irrs.get(irc) if irc != NONE else None
            cro = crops_p.get(crc) if crc != NONE else None
            org = orgs.get(orc) if orc != NONE else None
            if opt("Irrigation Practice Code") is None or (irr is None and cro is None and org is None):
                comp = (pracs.get((cc, pc), pc), None)
            else:
                comp = (irr, cro)
            quals = [n for code, tab in ((iuc, uses), (ctc, ctypes), (clc, classes)) if code != NONE
                     for n in [tab.get(code, code)]]
            ent[(county, crop)].append(dict(sub=sub, t=tl, comp=comp, p=practice_label(*comp), org=org, q=quals,
                                            tc=tc, pc=pc, d=(mmdd(p[iE]), mmdd(p[iF]), mmdd(p[iL])),
                                            y=(p[iE], p[iF], p[iL])))
        out = {}
        before = collections.defaultdict(lambda: (set(), set()))  # crop -> (months before the crop year, in it)
        for (county, crop), es in ent.items():
            # 2. organic practices with the same dates as the conventional one add nothing
            conv = {(e["sub"], e["t"], e["p"], tuple(e["q"])): e["d"] for e in es if not e["org"]}
            kept = []
            for e in es:
                if e["org"]:
                    if conv.get((e["sub"], e["t"], e["p"], tuple(e["q"]))) == e["d"]:
                        c["organic rows dropped"] += 1
                        continue
                    irr, cro = e["comp"]
                    e["comp"] = (irr, f"{cro} {e['org']}" if cro else e["org"])
                    e["p"] = practice_label(*e["comp"])
                    c["organic rows kept (own dates)"] += 1
                kept.append(e)
            # 3. rows that type and practice do not tell apart: add the intended use / commodity type / class names
            grp = collections.defaultdict(set)
            for e in kept:
                grp[(e["sub"], e["t"], e["p"])].add(e["d"])
            for e in kept:
                if len(grp[(e["sub"], e["t"], e["p"])]) > 1:
                    for n in e["q"]:
                        if n.lower() not in e["t"].lower():
                            e["t"] = f"{e['t']} {n}".strip()
                    c["labels extended"] += 1
            for e in kept:
                if any(v and v[:4] < sy for v in e["y"]):
                    b = before[crop]
                    for v in e["y"]:
                        if v:
                            b[0 if v[:4] < sy else 1].add(int(v[4:6]))
                for n in [e["t"], e["p"]]:
                    if ", " in n:
                        c["names with a comma (ambiguous lists)"] += 1
            # 4. merge rows with the same dates: per date, the types and practices it covers (see practices_label)
            rows = []
            for sub in sorted({e["sub"] for e in kept}):
                es2 = [e for e in kept if e["sub"] == sub]
                tord, pord, comp = {}, {}, {}
                for e in sorted(es2, key=lambda e: (e["tc"], e["pc"])):
                    tord.setdefault(e["t"], len(tord))
                    pord.setdefault(e["p"], len(pord))
                    comp[e["p"]] = e["comp"]
                pairs, tp = {}, collections.defaultdict(set)
                for e in es2:
                    tp[e["t"]].add(e["p"])
                    if pairs.setdefault((e["t"], e["p"]), e["d"]) != e["d"]:
                        c["conflicting rows (kept both)"] += 1
                        rows.append((sub, e["t"], e["p"], e["d"]))
                bydate = collections.defaultdict(lambda: collections.defaultdict(set))
                for (t, pl), d in pairs.items():
                    bydate[d][t].add(pl)
                for d, tmap in bydate.items():
                    byp = collections.defaultdict(list)
                    for t, ps in tmap.items():
                        byp[practices_label(ps, tp[t], comp, pord)].append(t)
                    for plab, ts in byp.items():
                        # a county's only type is named (Winter wheat, Runners peanuts); "" = all of 2+ types
                        tlab = "" if set(ts) == set(tord) and len(tord) > 1 else ", ".join(sorted(ts, key=tord.get))
                        rows.append((sub, tlab, plab, d))
            rows.sort(key=lambda r: (r[0], r[3][1] or "", r[1], r[2]))
            lst = []
            for sub, t, pl, d in rows:
                r = {"type": t, "practice": pl, "early": d[0], "final": d[1], "late": d[2]}
                if sub:
                    r["sub"] = sub
                    c["sub-county entries"] += 1
                lst.append(r)
            key = "all_counties" if county == "998" else s + county
            if county != "998" and (s, county) not in counties:
                c["county not in A00440"] += 1
            out.setdefault(key, {})[crop] = lst
            c["entries"] += len(lst)
        allc = out.pop("all_counties", None)
        present = sorted({cr for v in out.values() for cr in v} | set(allc or {}), key=list(CROPS).index)
        note = (f"RMA crop-insurance dates for the {year} crop year (individual plans such as Revenue Protection): "
                "early = earliest planting date (where RMA sets one), final = final planting date, late = end of the "
                "late planting period; MM-DD, in order early <= final <= late")
        for name, (mb, mi) in sorted(before.items()):
            if mi and min(mb) <= max(mi):
                note += f"; {name}: some dates are in {year - 1} (months overlap, check the year)"
                c[f"{name}: prior-year months overlap"] += 1
            else:
                note += f"; {name}: dates in months {min(mb):02d}-{max(mb):02d} are in {year - 1}"
        note += ("; type \"\" = all of the crop's types in that county (a county's only type is named); practice "
                 "\"\" = all of that type's practices there (one shared cropping practice, e.g. Fall, is named); "
                 "sub = a sub-county area drawn on RMA's actuarial map; missing = crops with no rows in the state.")
        doc = {
            "source": {"name": "USDA RMA Actuarial Data Master", "year": year, "file": zname, "url": url_folder,
                       "table": "A00200 Date", "read": today,
                       "released": f"{released[:4]}-{released[4:6]}-{released[6:]}" if released else None,
                       "note": note},
            "crops": {k: {"code": CROPS[k][0], "name": comm.get(CROPS[k][0], "")
                          + (" (alfalfa types)" if k == "alfalfa" else " (fall- and winter-sown types)" if k == "wheat"
                             and "wheat_spring" in present else " (spring types sown in spring)" if k == "wheat_spring"
                             else "")} for k in present},
            "missing": [k for k in CROPS if k not in present and k not in SPLIT.values()],
            "counties": {k: out[k] for k in sorted(out)},
        }
        if allc:
            doc["all_counties"] = allc
        st = st_name[s]
        path = Path(a.out) / st / "rma_dates.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(doc, separators=(",", ":")), encoding="utf-8")
        print(f"{st}: {path} {path.stat().st_size / 1024:.0f} KB; {len(out)} counties; crops {', '.join(present)}"
              f"; missing {', '.join(doc['missing']) or '-'}; keys {len(keep[s]):,}")
        for k, v in sorted(c.items()):
            print(f"  {k}: {v:,}")
    print(f"done in {time.time() - t0:.0f} s")


if __name__ == "__main__":
    main()
