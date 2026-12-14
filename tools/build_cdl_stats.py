"""Build the Field plan's Cropland Data Layer statistics: the acres of each CDL class in each state and county, so the
map legend's "% of area" column can give the crops' shares of the chosen states (exactly, from NASS's own counts) or of
a boundary (estimated from the counties it covers). The browser cannot ask CropScape itself: its services send no CORS
header.

Source: USDA NASS CropScape web service GetCDLStat (https://nassgeodata.gmu.edu/CropScape/; public domain), one request
per state or county FIPS and year; its answer names a JSON file of the pixel counts and acres by class, read next.
Writes (in data/fieldplan/cdl/ unless another folder is given):
  <ST>.json      {"source": ..., "years": {"2025": {"state": [[class, acres], ...], "counties": {"48027": [[class, acres], ...]}}}}
                 acres rounded to 1 (classes under 0.5 acre left out)
  classes.json   {"1": ["Corn", "#FFD400"], ...}  the class names and colours met (merged with any earlier file)
  index.json     {"48": "TX", ...}               state FIPS -> code
Run:  python -I tools/build_cdl_stats.py [TX KS ...|ALL] [--years 2024 2025] [--no-counties] [--force] [--out DIR]
      ALL = every state with data/fieldplan/<ST>/county_crops.json (the counties come from there). A state already in
      the output folder with the years asked is skipped unless --force, so an interrupted run picks up where it stopped.
      Otherwise the file is written with the years asked only: one it already holds is kept from it (not asked again,
      unless --force), the others are fetched, and a year not asked is dropped.
      --fill [ST ...]: for a state's file already built, fetches only the county-years missing from it (a request that
      failed or timed out when it was built), one request at a time, 3 s apart, and keeps everything else; the source
      gets "filled" (the date). Missing on 2026-12-08: FL 2024 (Lake, Monroe, Okeechobee, Polk), ID 2024 (Jerome,
      Latah) and WI 2024 (Fond du Lac, Langlade, Washburn): CropScape names a statistics file for each, but the file is
      empty (asked again that day with --fill: still empty), so they stay missing; and county codes CropScape does not
      know (old ones NASS still lists: MO 29193, NV 32025, SD 46131 and 46133, VA 51123). The county crops' estimates
      need every year, so a withheld county missing one gets none (Lake and Polk, FL: none in 2025 either).
Yearly refresh: CropScape's GetCDLStat answers "The year must be between 1997 and <latest>" for a year it does not have
yet (2025 was the latest on 2026-12-07; NASS released the 2025 layer on 27 February 2026). When the next year is out,
  python -I tools/build_cdl_stats.py ALL --years 2025 2026
keeps 2025 from each file, fetches 2026 (about half an hour) and drops 2024; then name the new pair of years in
js/fieldplan.js (cdl(2026), cdl(2025), and its def year) and in the docs, and rebuild the county crops
(python -I tools/build_county_crops.py ALL): their Cropland Data Layer estimates (CDL_EST, "est") are the mean of the
years in these files.
Standard library only; 3 requests at a time (--fill: one, 3 s apart), each retried twice.
Polite fetching (since 2026-12-14): an honest user agent (UA, no browser name); robots.txt is read first, once a host
(build_cdl_accuracy.py's RFC 9309 reading, for the same product token, field-plan-data-builder), and the tool stops
where it disallows a request, for that token or for an Anthropic agent it names (e.g. ClaudeBot: a site that bars them
by name is not read), or where it cannot be read; it stops at HTTP 403 or 429 too."""
import json, os, re, sys, time, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python -I leaves the script's folder off sys.path
from build_cdl_accuracy import ANTHROPIC, TOKEN, robots_groups, robots_rule  # noqa: E402  (robots.txt, read once a host)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SVC = "https://nassgeodata.gmu.edu/axis2/services/CDLService/GetCDLStat"
ROW = re.compile(r'\{value:(\d+),\s*count:(\d+),\s*category:"([^"]*)",\s*color:"(#[0-9A-Fa-f]{6})",\s*acreage:([\d.]+)\}')
UA = {"User-Agent": f"{TOKEN}/1.0 (static web app; CropScape statistics)"}


GAP = 0  # seconds between requests (--fill: 3)
_last = [0.0]


def robots_ok(url):
    """Stops unless url's robots.txt allows it for this tool's product token, and for each Anthropic agent it names."""
    u = urllib.parse.urlsplit(url)
    path = (u.path or "/") + (f"?{u.query}" if u.query else "")
    groups = robots_groups(f"{u.scheme}://{u.netloc}")
    if groups is None:
        sys.exit(f"stopped: the robots.txt of {u.netloc} could not be read (RFC 9309: assume everything disallowed)")
    for agent in [TOKEN] + sorted({a for g in groups for a in g[0] if ANTHROPIC.match(a)}):
        rule = robots_rule(groups, agent, path)
        if rule and not rule[0]:
            sys.exit(f"stopped: {u.netloc}'s robots.txt disallows {url} for {agent} (Disallow: {rule[1]})")


def get(url, tries=3):
    robots_ok(url)
    for k in range(tries):
        if GAP:
            time.sleep(max(0.0, _last[0] + GAP - time.time()))
            _last[0] = time.time()
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=90) as r:
                return r.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            if e.code in (403, 429):
                sys.exit(f"stopped: HTTP {e.code} on {url}")
            if k == tries - 1:
                raise
            time.sleep(3 * (k + 1))
        except Exception as e:  # network or server: wait and try again
            if k == tries - 1:
                raise
            time.sleep(3 * (k + 1))


def stat(year, fips):
    """[(class, name, colour, acres)] for a state or county FIPS and year, or None when CropScape has none."""
    xml = get(f"{SVC}?year={year}&fips={fips}&format=json")
    m = re.search(r"<returnURL>([^<]+)</returnURL>", xml)
    if not m:
        return None
    txt = get(m.group(1))
    return [(int(v), n, c.upper(), float(a)) for v, _, n, c, a in ROW.findall(txt)]


def fill(out, states):
    """--fill: the county-years missing from each state's built file, fetched one at a time, 3 s apart."""
    global GAP
    GAP = 3
    base = os.path.join(ROOT, "data", "fieldplan")
    cpath = os.path.join(out, "classes.json")
    classes = json.load(open(cpath, encoding="utf-8")) if os.path.exists(cpath) else {}
    for st in states:
        p = os.path.join(out, f"{st}.json")
        if not os.path.exists(p):
            print(st, "not built yet: run without --fill"); continue
        doc = json.load(open(p, encoding="utf-8"))
        fips = sorted(json.load(open(os.path.join(base, st, "county_crops.json"), encoding="utf-8"))["counties"])
        added = 0
        for y, yr in sorted(doc["years"].items()):
            if "counties" not in yr:
                continue
            for f in [f for f in fips if f not in yr["counties"]]:
                try:
                    R = stat(y, f)
                except Exception as e:
                    print(f"  {st} {y} {f}: failed ({e})"); continue
                if not R:
                    print(f"  {st} {y} {f}: no statistics (no file named, or CropScape's file for it is empty)"); continue
                for v, n, c, a in R:
                    classes.setdefault(str(v), [n, c])
                yr["counties"][f] = [[v, round(a)] for v, n, c, a in sorted(R, key=lambda r: -r[3]) if a >= 0.5]
                yr["counties"] = dict(sorted(yr["counties"].items()))
                added += 1
                print(f"  {st} {y} {f}: {len(yr['counties'][f])} classes", flush=True)
        if added:
            doc["source"]["filled"] = time.strftime("%Y-%m-%d")
            with open(p, "w", encoding="utf-8", newline="\n") as fh:
                json.dump(doc, fh, separators=(",", ":"))
            json.dump(dict(sorted(classes.items(), key=lambda kv: int(kv[0]))), open(cpath, "w", encoding="utf-8", newline="\n"), ensure_ascii=False, separators=(",", ":"))
        print(st, f"{added} county-years added")


def main():
    args = sys.argv[1:]
    years = ["2024", "2025"]
    out = os.path.join(ROOT, "data", "fieldplan", "cdl")
    if "--years" in args:
        i = args.index("--years"); years = []
        for a in args[i + 1:]:
            if not a.isdigit(): break
            years.append(a)
        del args[i:i + 1 + len(years)]
    if "--out" in args:
        i = args.index("--out"); out = args[i + 1]; del args[i:i + 2]
    counties = "--no-counties" not in args
    force = "--force" in args
    if "--fill" in args:
        return fill(out, [a.upper() for a in args if not a.startswith("--")])
    states = [a.upper() for a in args if not a.startswith("--")]
    base = os.path.join(ROOT, "data", "fieldplan")
    if not states or states == ["ALL"]:
        states = sorted(d for d in os.listdir(base) if len(d) == 2 and os.path.exists(os.path.join(base, d, "county_crops.json")))
    os.makedirs(out, exist_ok=True)
    cpath, ipath = os.path.join(out, "classes.json"), os.path.join(out, "index.json")
    classes = json.load(open(cpath, encoding="utf-8")) if os.path.exists(cpath) else {}
    index = json.load(open(ipath, encoding="utf-8")) if os.path.exists(ipath) else {}
    for st in states:
        p = os.path.join(out, f"{st}.json")
        have = {}
        if not force and os.path.exists(p):
            had = json.load(open(p, encoding="utf-8")).get("years", {})
            have = {y: had[y] for y in years if y in had and (not counties or had[y].get("counties"))}
            if len(have) == len(years):
                print(st, "already built"); continue
        cc = json.load(open(os.path.join(base, st, "county_crops.json"), encoding="utf-8"))
        fips = sorted(cc["counties"])
        sf = fips[0][:2]
        index[sf] = st
        doc = {"source": {"name": "USDA NASS Cropland Data Layer statistics (CropScape GetCDLStat)", "url": "https://nassgeodata.gmu.edu/CropScape/",
                          "built": time.strftime("%Y-%m-%d"), "note": "acres by CDL class, rounded; classes under 0.5 acre left out"}, "years": {}}
        t0 = time.time()
        for y in years:
            if y in have:
                doc["years"][y] = have[y]
                print(f"  {st} {y}: kept from the file"); continue
            def one(f):
                try:
                    return f, stat(y, f)
                except Exception as e:
                    print("  failed", y, f, e); return f, None
            S = stat(y, sf)
            if S is None:
                print(st, y, "no statistics"); continue
            yr = {"state": []}
            jobs = fips if counties else []
            with ThreadPoolExecutor(3) as ex:
                res = list(ex.map(one, jobs))
            for v, n, c, a in S:
                classes.setdefault(str(v), [n, c])
            yr["state"] = [[v, round(a)] for v, n, c, a in sorted(S, key=lambda r: -r[3]) if a >= 0.5]
            if counties:
                yr["counties"] = {}
                for f, R in res:
                    if not R: continue
                    for v, n, c, a in R:
                        classes.setdefault(str(v), [n, c])
                    yr["counties"][f] = [[v, round(a)] for v, n, c, a in sorted(R, key=lambda r: -r[3]) if a >= 0.5]
                miss = len(fips) - len(yr["counties"])
                if miss: print(f"  {st} {y}: {miss} counties without statistics")
            doc["years"][y] = yr
        with open(p, "w", encoding="utf-8", newline="\n") as fh:
            json.dump(doc, fh, separators=(",", ":"))
        json.dump(dict(sorted(classes.items(), key=lambda kv: int(kv[0]))), open(cpath, "w", encoding="utf-8", newline="\n"), ensure_ascii=False, separators=(",", ":"))
        json.dump(dict(sorted(index.items())), open(ipath, "w", encoding="utf-8", newline="\n"), separators=(",", ":"))
        print(st, f"{os.path.getsize(p):,} bytes", f"{time.time() - t0:.0f} s", flush=True)


if __name__ == "__main__":
    main()
