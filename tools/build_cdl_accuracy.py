"""The Cropland Data Layer's accuracy by state and crop class: data/fieldplan/cdl/accuracy.json, read by
tools/build_county_crops.py for the cautions on its Cropland Data Layer estimates (CDL_EST: a county's acres of a crop
where the Census of Agriculture withholds them).

Source: USDA NASS, the 2023 Cropland Data Layer metadata page of each state (metadata_<st>23.htm, its "Attribute
Accuracy Report": for each crop class, the producer's accuracy (the share of the validation pixels of that crop that
the layer maps as that crop: errors of omission) and the user's accuracy (the share of the layer's pixels of that crop
that are that crop on the ground: errors of commission), tested against USDA FSA Common Land Unit fields kept out of
the training; public domain). The pages link NASS's CDL metadata page,
https://www.nass.usda.gov/Research_and_Science/Cropland/metadata/meta.php, and its CDL FAQ page,
https://www.nass.usda.gov/Research_and_Science/Cropland/sarsfaqs2.php. Some states were mapped and checked together as
one classification, and their pages give the same figures; each such page says so ("... differed from the other CDLs
in that <states> were grouped and treated as one classification": in 2023 the six New England states; Delaware,
Maryland, New Jersey and Washington, D.C.; Virginia and West Virginia), kept as the state's "group".
NASS's robots.txt disallows every automated reader (User-agent: *, Disallow: /; it names no agent of its own), so the
pages are read from the Internet Archive's copies (https://web.archive.org/web/<capture>id_/<page>, captured
2024-05-18, listed by the archive's CDX index). 2023 is the last year with a metadata page per state in that index
(read 2026-12-08); a later year's state assessments could not be read from here (NASS's robots.txt, no archive copy
found). A newer year can be added the same way once archive copies of its state pages exist.

Run:  python -I tools/build_cdl_accuracy.py [--download] [--raw DIR] [--year 2023] [--out FILE]
  --raw   the folder of the archived pages (default ../fieldplan-build/cdl_meta beside the repository, kept out of it as
          the NASS bulk file is); --download fetches the pages missing there: the archive's CDX index lists the
          captures, then each page is read from its capture, 2 s apart, with an honest user agent. It first reads the
          archive's robots.txt (RFC 9309, for this tool's product token; it stops where that disallows a URL) and the
          original host's (it stops where that names an Anthropic agent, e.g. ClaudeBot, and disallows the page: a
          site that bars them by name is not read through its copies either); it stops at HTTP 403 or 429. Each page's
          sha256 goes into the output's source list.
Writes (default data/fieldplan/cdl/accuracy.json; the same pages give the same file):
  {"source": {..., "captured": the copies' capture dates}, "year": 2023,
   "states": {"CO": {"all": 79.6, "classes": {"43": [79.6, 84.7, 1088], ...}}, "ME": {..., "group": "the New
              England States (Connecticut, Maine, ...)"}, ...},
   "pages": {"CO": {"page": original URL, "copy": archive URL, "sha256": ...}}}
  "all": the state's overall accuracy over the FSA crop classes; each class: [producer's accuracy % (null where the
  validation fields hold none of the class), user's accuracy % (null where the layer maps none of the validation
  pixels as it), correctly mapped validation pixels]. A class missing from a state's table (Texas's potatoes) had no
  pixels in the state's validation fields and none of their pixels mapped as it; the layer may still map it elsewhere
  in the state (Texas's layer maps potatoes in Hartley County). Standard library only."""
import hashlib, json, os, re, sys, time, urllib.error, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(os.path.dirname(ROOT), "fieldplan-build", "cdl_meta")
OUT = os.path.join(ROOT, "data", "fieldplan", "cdl", "accuracy.json")
TOKEN = "field-plan-data-builder"  # the product token robots.txt groups are matched against (RFC 9309 2.2.1)
UA = {"User-Agent": f"{TOKEN}/1.0 (static web app; Cropland Data Layer accuracy)"}
ANTHROPIC = re.compile(r"^(claudebot|anthropic-ai|claude-.*)$", re.I)  # agents a site may bar by name
CDX = ("https://web.archive.org/cdx/search/cdx?url=nass.usda.gov/Research_and_Science/Cropland/metadata/metadata_*"
       "&collapse=urlkey&filter=statuscode:200&limit=2000")
STATES = ("AL AZ AR CA CO CT DE FL GA ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA "
          "RI SC SD TN TX UT VT VA WA WV WI WY").split()
# a class row of the report: name, code, correct pixels, producer's accuracy, omission error, kappa (n/a where the
# validation fields hold none of the class), user's accuracy, commission error, conditional kappa (n/a where the layer
# maps none of it)
ROW = re.compile(r"^(\S.*?)\s+(\d{1,3})\s+([\d,]+)\s+([\d.]+%|n/a)\s+(?:[\d.]+%|n/a)\s+(?:[\d.]+|n/a)\s+([\d.]+%|n/a)\s+(?:[\d.]+%|n/a)\s+(?:[\d.]+|n/a)\s*$")
ALL = re.compile(r"^FSA Crops\s+[\d,]+\s+([\d.]+)%")
GROUP = re.compile(r"differed from the other CDLs in that\s+(.+?)\s+were grouped and treated as one classification", re.S)
_robots = {}  # origin -> [(user-agent tokens, [(allow, pattern)])], or None where robots.txt could not be read


def get(url, tries=4):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=90) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code in (403, 429):
                sys.exit(f"stopped: HTTP {e.code} on {url}")
            raise
        except Exception:  # a refused or dropped connection: wait and try again
            if k == tries - 1:
                raise
            time.sleep(10 * (k + 1))


def robots_groups(origin):
    """The groups of origin's robots.txt (RFC 9309): [(agents, [(allow, pattern)])]; [] where it answers 4xx (no
    rules: everything allowed); None where it answers 5xx or cannot be reached (everything disallowed)."""
    if origin not in _robots:
        try:
            with urllib.request.urlopen(urllib.request.Request(origin + "/robots.txt", headers=UA), timeout=60) as r:
                text = r.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            text = "" if 400 <= e.code < 500 else None
        except Exception:
            text = None
        groups, cur, rules_seen = [], None, False
        for line in (text or "").splitlines():
            line = line.split("#", 1)[0].strip()
            if ":" not in line:
                continue
            k, v = (s.strip() for s in line.split(":", 1))
            k = k.lower()
            if k == "user-agent":
                if cur is None or rules_seen:
                    cur, rules_seen = ([], []), False
                    groups.append(cur)
                cur[0].append(v.lower())
            elif k in ("allow", "disallow") and cur is not None:
                rules_seen = True
                if v:
                    cur[1].append((k == "allow", v))
        _robots[origin] = None if text is None else groups
        time.sleep(3)
    return _robots[origin]


def robots_rule(groups, agent, path):
    """The rule of groups deciding path for agent: (allow, pattern), or None (no rule: allowed). The groups naming the
    agent, else those of "*"; the longest matching pattern wins, an Allow on a tie; * matches any run, $ the end."""
    mine = [g for g in groups if agent.lower() in g[0]]  # product tokens match case-insensitively
    if not mine:
        mine = [g for g in groups if "*" in g[0]]
    best = None
    for _, rules in mine:
        for allow, pat in rules:
            rx = "".join(".*" if ch == "*" else "$" if ch == "$" and i == len(pat) - 1 else re.escape(ch)
                         for i, ch in enumerate(pat))
            if re.match(rx, path) and (best is None or (len(pat), allow) > (len(best[1]), best[0])):
                best = (allow, pat)
    return best


def check_robots(url, original=None):
    """Stops unless url's robots.txt allows it for this tool, or (original: the page an archive copy is of) where the
    original's robots.txt names an Anthropic agent and disallows the page for it."""
    u = urllib.parse.urlsplit(url)
    path = (u.path or "/") + (f"?{u.query}" if u.query else "")
    groups = robots_groups(f"{u.scheme}://{u.netloc}")
    if groups is None:
        sys.exit(f"stopped: the robots.txt of {u.netloc} could not be read (RFC 9309: assume everything disallowed)")
    rule = robots_rule(groups, TOKEN, path)
    if rule and not rule[0]:
        sys.exit(f"stopped: {u.netloc}'s robots.txt disallows {url} (Disallow: {rule[1]})")
    if original:
        o = urllib.parse.urlsplit(original)
        og = robots_groups(f"{o.scheme}://{o.netloc}") or []
        for name in sorted({a for g in og for a in g[0] if ANTHROPIC.match(a)}):
            r = robots_rule(og, name, (o.path or "/") + (f"?{o.query}" if o.query else ""))
            if r and not r[0]:
                sys.exit(f"stopped: {o.netloc}'s robots.txt bars {name} from {original}; its copies are not read either")


def download(raw, year):
    os.makedirs(raw, exist_ok=True)
    yy = f"{year % 100:02d}"
    caps = {}
    check_robots(CDX)
    for line in get(CDX).decode("utf-8", "replace").splitlines():
        p = line.split()
        m = re.search(rf"metadata_([a-z]{{2}}){yy}\.htm$", p[2]) if len(p) > 4 else None
        if m and p[4] == "200":
            caps[m.group(1).upper()] = (p[1], p[2])
    time.sleep(2)
    for st in STATES:
        dest = os.path.join(raw, f"metadata_{st.lower()}{yy}.htm")
        if os.path.exists(dest) or st not in caps:
            continue
        ts, page = caps[st]
        copy = f"https://web.archive.org/web/{ts}id_/{page}"
        check_robots(copy, page)
        b = get(copy)
        with open(dest, "wb") as fh:
            fh.write(b)
        with open(dest + ".src", "w", encoding="utf-8") as fh:
            fh.write(json.dumps({"page": page, "copy": copy}))
        print(st, len(b), flush=True)
        time.sleep(2)


def parse(text):
    """{"all": %, "classes": {code: [producer's %, user's % or None, pixels]}, "group": the states checked with it, in
    the page's words (where it says so)} from a metadata page's report."""
    text = text.replace("&amp;", "&")
    out = {"all": None, "classes": {}}
    for line in text.splitlines():
        line = line.rstrip()
        m = ALL.match(line)
        if m and out["all"] is None:
            out["all"] = float(m.group(1))
            continue
        m = ROW.match(line)
        if m:
            code = m.group(2)
            if code in out["classes"]:
                continue
            pa, ua = (None if g == "n/a" else float(g.rstrip("%")) for g in (m.group(4), m.group(5)))
            out["classes"][code] = [pa, ua, int(m.group(3).replace(",", ""))]
    m = GROUP.search(text)
    if m:
        out["group"] = " ".join(m.group(1).split())
    return out


def main():
    args = sys.argv[1:]
    raw, out, year = RAW, OUT, 2023
    if "--raw" in args:
        i = args.index("--raw"); raw = args[i + 1]; del args[i:i + 2]
    if "--out" in args:
        i = args.index("--out"); out = args[i + 1]; del args[i:i + 2]
    if "--year" in args:
        i = args.index("--year"); year = int(args[i + 1]); del args[i:i + 2]
    if "--download" in args:
        download(raw, year)
    yy = f"{year % 100:02d}"
    states, pages = {}, {}
    for st in STATES:
        p = os.path.join(raw, f"metadata_{st.lower()}{yy}.htm")
        if not os.path.exists(p):
            print(st, "no page in", raw); continue
        b = open(p, "rb").read()
        res = parse(b.decode("utf-8", "replace"))
        if not res["classes"]:
            print(st, "no accuracy table read"); continue
        states[st] = res
        src = {}
        if os.path.exists(p + ".src"):
            src = json.load(open(p + ".src", encoding="utf-8"))
        pages[st] = {**src, "sha256": hashlib.sha256(b).hexdigest()}
    # the copies' capture dates (from their archive addresses), so the same pages give the same file on any day
    caps = sorted({f"{m[1]}-{m[2]}-{m[3]}" for v in pages.values()
                   if (m := re.search(r"/web/(\d{4})(\d{2})(\d{2})\d*id_/", v.get("copy", "")))})
    doc = {"source": {"name": f"USDA NASS {year} Cropland Data Layer metadata, Attribute Accuracy Report of each state",
                      "url": "https://www.nass.usda.gov/Research_and_Science/Cropland/metadata/meta.php",
                      "copy": "Internet Archive copies of the state pages (NASS's robots.txt disallows automated reading)",
                      "captured": caps[0] if len(caps) == 1 else f"{caps[0]} to {caps[-1]}" if caps else None,
                      "note": "classes: [producer's accuracy % (null: none in the validation fields), user's accuracy % "
                              "(null: none mapped), correctly mapped validation pixels]; all: overall accuracy over the FSA "
                              "crop classes; group: the states NASS mapped and checked as one with this one, in its "
                              "page's words (their figures are the same)"},
           "year": year, "states": states, "pages": pages}
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(doc, fh, separators=(",", ":"))
    print(f"{len(states)} states, {os.path.getsize(out):,} bytes: {out}")
    pot = {st: s["classes"].get("43") for st, s in states.items()}
    f = lambda x: "-" if x is None else f"{x:g}"  # noqa: E731
    print("potatoes (43), producer's/user's/pixels:", " ".join(f"{st} {f(v[0])}/{f(v[1])}/{v[2]}" if v else f"{st} none" for st, v in pot.items()))
    print("checked as one:", "; ".join(f"{st}: {s['group']}" for st, s in states.items() if s.get("group")))


if __name__ == "__main__":
    main()
