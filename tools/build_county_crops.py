"""Main crops of each county: data/fieldplan/XX/county_crops.json, from the USDA NASS Quick Stats bulk file of crops.

Source: USDA National Agricultural Statistics Service, Quick Stats (public domain, no key). The datasets page
https://www.nass.usda.gov/datasets lists the bulk files; the crops file, qs.crops_YYYYMMDD.txt.gz (about 1.06 GB gzip,
tab-separated, about 24 million rows, rebuilt every day under a new name), is read from
https://www.nass.usda.gov/sites/default/files/datasets/qs.crops_YYYYMMDD.txt.gz. It is kept outside the repo (default
folder ../fieldplan-build/nass beside the repo, i.e. E:/LocalAi/fieldplan-build/nass) and streamed with gzip, never
unpacked (about 70 s). --download reads the current name from the datasets page and fetches the file (skipped if there),
but only where robots.txt allows it: it sends an honest user agent (UA, no browser name), reads robots.txt first
(robots_refusal: RFC 9309 groups, * and $, longest match; a group naming an Anthropic agent, e.g. ClaudeBot, that
disallows the URL counts too; a redirect is checked the same way) and waits 3 s between requests to a host.
www.nass.usda.gov's robots.txt (read 2026-12-08: "User-agent: *", "Disallow: /") bars all automated readers, so
--download now stops and says to save the file by hand from the datasets page into the folder above and run again
without --download (the newest file there is used), or to pass --file; an error reading the page or the file ends the
same way, and a file cut short is not kept. Quick Stats itself is never scraped.

Kept: annual values (FREQ_DESC ANNUAL, REFERENCE_PERIOD_DESC YEAR) of DOMAIN_DESC TOTAL at county, agricultural
statistics district (ASD) and state level, for twelve crops matched by their exact SHORT_DESC (see CROPS):
  corn (CORN, GRAIN), sorghum (SORGHUM, GRAIN), cotton (COTTON, UPLAND), wheat (WHEAT, WINTER), wheat_spring (WHEAT,
  SPRING, (EXCL DURUM) and WHEAT, SPRING, DURUM), peanut (PEANUTS), soybean (SOYBEANS), rice (RICE), sunflower
  (SUNFLOWER, all types), alfalfa (HAY, ALFALFA), bermuda (HAY, (EXCL ALFALFA): all hay but alfalfa, named "Hay
  (other than alfalfa)") and potato (POTATOES: Irish potatoes, all seasons; yields in CWT / ACRE; added 2026-12-07).
  A REGIONAL crop (potato) is named in the state's "crops" only where a county or the state's yields have it.
Connecticut: its nine planning regions (Census since 2022, FIPS 09110-09190: the county TIGERweb gives at a point, and
  USDA RMA's) are added beside the eight old counties NASS reports, made from them by land (PLANNING_REGIONS; the
  file's "regions" note and each region's "from" say how). A region whose old counties include one with withheld
  irrigated acres says "irrD" even where the others' irrigated acres are added up ("irr" is then a part only); the app
  leaves the regions out of the state's irrigated share (their old counties are in it).
Wheat: "wheat" is wheat sown in fall or winter and "wheat_spring" wheat sown in spring. NASS has three classes, winter,
  spring (excluding durum) and durum; a class goes to the key that fits when the state sows it, as USDA RMA's crop
  insurance final planting dates give it (the Actuarial Data Master's A00200 Date table, 2027 crop year, read with
  tools/build_rma_dates.py, which splits RMA's wheat the same way):
  - wheat_spring is built only in SPRING_STATES, where RMA insures a spring type (Spring, Durum (Spring), Khorasan
    (Spring)) with a final planting date in April to June; there it is spring wheat plus durum. In California only the
    four northeastern counties with such dates count (SPRING_COUNTIES): the Central Valley sows its spring-habit wheat
    in fall, and that small share is left out. Elsewhere spring wheat
    is a small share sown in winter (Texas: RMA's Spring type has January final planting dates; New Mexico February) or
    not insured at all, and is left out: wheat stays winter wheat alone, as before.
  - durum sown in winter (DURUM_WINTER: AZ and CA, RMA's Durum (Winter) type, final planting dates in January and
    February; NM, Durum (Spring) with a February date) is "desert durum" and goes with wheat instead.
  A key made of two classes adds them year by year (acres planted, census acres and irrigated acres; a class withheld
  that year adds nothing, and the record says "dPart": 1 where a figure it uses left one out, with no "irrPct" when
  the census figures are such a part); its yield is the
  classes' yields weighted by their acres harvested that year (one class alone that year: its yield). Such a state's
  file lists the classes of its wheat keys under "classes".
Only finished crop years count: years before the file's year (the current year's "YEAR" rows are the latest monthly
forecast until the January annual summaries).
Per county and crop:
  acres  SURVEY acres planted (harvested for the two hays; corn and sorghum planted for all purposes, silage included, as
         NASS gives no planted acres for grain alone): the mean of the latest 3 years with a number from the latest
         census year on (so an estimate NASS stopped publishing does not outrank the census); else the latest CENSUS
         (2022) acres harvested ("src" "CENSUS", "h": 1). "yrs" names the years. A crop with no number but a withheld
         "(D)" in that census (or the latest survey year) is kept as {"d": true} ("grown, acres withheld"); "(Z)" and the
         other codes count as no number; a crop with no acres is dropped. Survey hay below state level ends in 1986, so
         both hays come from the census. Potato (CENSUS_PARTS): where the census withholds a county's potato acres but
         publishes its fresh-market or processing acres (the two parts the census splits potatoes into; where all three
         are published, fresh market plus processing is the total within 1 acre, but for a few farms counted in both),
         "acres" is the sum of the published parts, a lower bound, with "dPart": 1 (2022: 48 counties, at least
         107,826 acres, e.g. Aroostook, Maine, 38,742 acres processing, total withheld).
  irr    census acres harvested under PRODN_PRACTICE IRRIGATED in the latest census, "irrPct" their share of the census
         acres harvested; "irrD" if withheld; absent if not published (often none irrigated). Potato (IRR_OLD): the
         census has published county irrigated potato acres only to 2002 (since 2007 its county potato items are acres
         harvested, fresh market and processing), so a potato record's "irr", "irrPct" and "irrD" are the 2002 Census's,
         "irrYr" 2002, with "irrOf" that census's potato acres harvested in the county (the share's base: the app
         weighs the share, not "irr", against the record's acres). Where the census withholds
         upland cotton or winter wheat but publishes all cotton or all wheat (it hides one farm's Pima or spring wheat
         that way), the census figures are for all cotton or all wheat, flagged "cAll": 1; for a wheat key only where
         the other classes (for wheat: spring and durum wheat) are under 5% of the state's census wheat acres (else the
         key stays withheld, {"d": true}: in Minnesota or the Dakotas all wheat is mostly spring wheat). Spring wheat
         takes all wheat the same way where winter wheat is under 5% (Minnesota).
  y      SURVEY county yield, mean of the latest 5 years with a number within the last 15 finished years, and only if
         there are at least 3: all practices "y" and, where published, IRRIGATED "yIrr" and NON-IRRIGATED "yNon" (NASS
         ended that split in 2018, wheat 2019); "yUnit" (BU / ACRE, LB / ACRE, TONS / ACRE) and "yYrs" ("yIrrYrs"/
         "yNonYrs" when their years differ). A crop may have acres but no yield of its own.
  est    a Cropland Data Layer estimate (CDL_EST, potatoes; added 2026-12-08), only on a withheld ("d") or part
         ("dPart") record: {"acres": the mean over the years of data/fieldplan/cdl/<ST>.json (2024 and 2025) of the
         county's acres of the crop's CDL classes (potato: 43), "by": each year's, "yrs"}, where that mean is at least
         EST_MIN (100) acres (a year may be none), and "max" where the census leaves room for it: the state's census
         acres less what it publishes for the other counties (their totals, and the parts of other withheld ones).
         The flag stays; the file's "estimates" says how, with NASS's 2023 accuracy check of the classes in the state
         (data/fieldplan/cdl/accuracy.json, tools/build_cdl_accuracy.py), the layer's state acres beside NASS's state
         survey for the same years ("state") and the census's state total ("census"). The app shows it as an estimate,
         with cautions (js/fieldplan.js estNote), and never orders or picks crops by it. Needs data/fieldplan/cdl/
         built first (build_cdl_stats.py, then build_cdl_accuracy.py); a state without its CDL file gets no estimates.
  The census files a whole farm under the county of its headquarters, the survey by where the crop grows, so census
  acres (and "irr") can differ from survey acres, even exceed them (Wharton rice 2022: 62,277 vs 43,800 planted);
  "irrPct" compares census with census.
"asdYields" and "stateYields" hold the same yields for each ASD (NASS stopped ASD totals after 2019) and the state, for
counties without their own. NASS publishes county estimates only for counties with enough reports; the rest of each
district is pooled as "OTHER (COMBINED) COUNTIES" (county code 998, no county ANSI). Those rows belong to no one county,
so they are left out (they are inside the district and state figures); such counties take acres from the census and
yields from their district or the state. ASD 98 ("OTHER DISTRICTS, ALL COUNTIES") is a pool of districts and is left out.

Run: python -I tools/build_county_crops.py [TX OK ... | ALL] [--file path.txt.gz] [--download] [--out folder]
Writes data/fieldplan/XX/county_crops.json for each state (default TX; ALL: every state with a folder there; --out: under
another folder, to compare) and prints a summary.

Yearly refresh: a new crop year can enter only from a file of the next calendar year (the rule above), and its county
rows come in NASS's county estimates: small grains (winter wheat) scheduled for 18 December 2026, the other crops in
late winter and spring 2027. Checked 2026-12-07: the file read on 2026-12-02 (qs.crops_20261202) holds county survey
rows to 2025 and none for 2026, so the data (crop years to 2025) is current; rebuild every state once the spring 2027
county estimates are out.
Potato and Connecticut's regions (2026-12-07, the same qs.crops_20261202 file): all 48 states rebuilt into another
folder and compared: every other crop's county, district and state records came out identical; added are potato
(county acres from the 2022 Census of Agriculture, acres harvested, as NASS's county survey of potatoes has no year
since; many large potato counties are withheld there, "d", e.g. Aroostook, Maine, and most of the Red River Valley;
yields where NASS's county, district or state survey has 3 of the last 15 years) and Connecticut's nine regions.
Rebuilt again the same day (same file) for potato's published parts (CENSUS_PARTS), its 2002 irrigated share (IRR_OLD)
and the regions' "irrD": compared with the files before, only potato records (742) and five Connecticut region records
(bermuda and alfalfa, "irrD" added) changed, and every state's generator in tools/fieldplan_states wrote byte-identical
files from the new data.
Cropland Data Layer estimates (CDL_EST, 2026-12-08, the same file): all 48 states rebuilt and compared with the files
before: 16 unchanged byte for byte; in the other 32 only "est" (159 withheld or part potato records) and "estimates"
were added, and every census or survey figure is as it was.
"""
import datetime as dt
import gzip
import http.client
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
OUT = ROOT / "data" / "fieldplan"
RAW = ROOT.parent / "fieldplan-build" / "nass"
PAGE = "https://www.nass.usda.gov/datasets"
BASE = "https://www.nass.usda.gov/sites/default/files/datasets/"
# honest user agent (no browser name); PRODUCT is its robots.txt product token (RFC 9309 2.2.1)
UA = "county-crops-builder/1.1 (public agricultural statistics; polite)"
PRODUCT = "county-crops-builder"
GAP = 3.0  # seconds between requests to one host (nass.usda.gov is a national host: at least 3 s)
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
    "wheat_spring": ("Spring wheat", "WHEAT, SPRING, (EXCL DURUM) - ACRES PLANTED",
                     "WHEAT, SPRING, (EXCL DURUM) - ACRES HARVESTED",
                     "WHEAT, SPRING, (EXCL DURUM), IRRIGATED - ACRES HARVESTED", "WHEAT, SPRING, (EXCL DURUM)",
                     "BU / ACRE"),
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
    "potato": ("Potatoes", "POTATOES - ACRES PLANTED", "POTATOES - ACRES HARVESTED",
               "POTATOES, IRRIGATED - ACRES HARVESTED", "POTATOES", "CWT / ACRE"),
}
# crops named in a state's "crops" only where some county (or the state's yields) has them: the app lists such a crop
# under Other crops only where the state's files carry it (crops.json "regional"), and almost every state grows a
# few acres of potatoes, so a state with none in the file does not offer them
REGIONAL = {"potato"}
# census items for the whole commodity, used when the class above is withheld (to hide one farm's Pima or spring
# wheat, the census may withhold upland cotton or winter wheat yet publish all cotton or all wheat)
CENSUS_ALL = {"cotton": ("COTTON - ACRES HARVESTED", "COTTON, IRRIGATED - ACRES HARVESTED"),
              "wheat": ("WHEAT - ACRES HARVESTED", "WHEAT, IRRIGATED - ACRES HARVESTED"),
              "wheat_spring": ("WHEAT - ACRES HARVESTED", "WHEAT, IRRIGATED - ACRES HARVESTED")}
# the census's parts of a crop, added up where it withholds the crop's own acres but publishes a part (a lower bound):
# potatoes are fresh market plus processing
CENSUS_PARTS = {"potato": ("POTATOES, FRESH MARKET - ACRES HARVESTED", "POTATOES, PROCESSING - ACRES HARVESTED")}
# crops whose county irrigated acres the latest census no longer publishes: their irrigated share is the latest census's
# that does, in the state (potato: 2002), with "irrOf", that census's acres harvested
IRR_OLD = {"potato"}
# Cropland Data Layer estimates (CDL_EST; added 2026-12-08): where the census withholds a county's acres of one of these
# crops ("d") or publishes only a part ("dPart"), the record also gets "est", the county's acres of the crop's CDL
# classes in NASS's CropScape statistics (data/fieldplan/cdl/<ST>.json, tools/build_cdl_stats.py): {"acres": the mean
# of the years held there, "by": each year's acres, "yrs", "max": the census's room for it}, where the mean is at least
# EST_MIN acres (see add_estimates). Filled for potatoes (class 43); another crop needs only its classes here and a
# rebuild.
CDL_EST = {"potato": (43,)}
# Below a mean of 100 acres a year the layer's count says little: in counties whose census publishes under 100 acres of
# potatoes it finds a median of none (1,020 counties), and in counties with no potatoes in the census it finds up to
# 1,457 acres (95% of 1,046 counties under 26 acres a year), its misread pixels
EST_MIN = 100
PRACTICES = {"y": "", "yIrr": ", IRRIGATED", "yNon": ", NON-IRRIGATED"}
# NASS's three wheat classes (their SHORT_DESC prefix). Where a county grows (or hides) a class its wheat key does not
# take, all wheat is not that key's wheat, so a withheld figure stays withheld ({"d": true}) rather than taking all
# wheat's acres (other_share)
WHEAT_CLASSES = ("WHEAT, WINTER", "WHEAT, SPRING, (EXCL DURUM)", "WHEAT, SPRING, DURUM")
SURVEY_ALL = {"wheat": "WHEAT - ACRES PLANTED"}  # the state's survey of all wheat, when the census withholds its classes
# States where RMA insures wheat sown in spring: a Spring, Durum (Spring) or Khorasan (Spring) type with a final planting
# date in April to June (2027 Actuarial Data Master, A00200; Alaska too, which this app does not cover). Only these get
# wheat_spring. Texas's Spring type (final planting dates in January) and New Mexico's (February) are sown in winter.
SPRING_STATES = set("CA CO IA ID ME MN MT ND NE NV OR SD UT VT WA WI WY".split())
# California sows spring wheat in spring only in the northeast (RMA's Spring rows, final planting dates in April and
# May: Lassen, Modoc, Shasta, Siskiyou); the Central Valley sows its spring-habit wheat in fall (RMA: Winter type,
# October to February), so its census spring wheat is not wheat_spring (and, a small share, is left out)
SPRING_COUNTIES = {"CA": {"06035", "06049", "06089", "06093"}}
# States whose durum is sown in winter (RMA: Durum (Winter) in AZ and CA, January and February; NM's Durum (Spring) has
# a February final planting date): their durum goes with wheat; everywhere else durum is spring-sown wheat_spring
DURUM_WINTER = {"AZ", "CA", "NM"}
# Connecticut's nine planning regions, its county-equivalents in Census geography since 2022: Census TIGERweb (the
# app's county at a point) and USDA RMA's 2027 dates use them (FIPS 09110-09190), while NASS still reports the eight old
# counties (09001-09015). Each region is made of whole towns, so the land of each old county in each region is known:
# the towns' current region (TIGERweb, Places_CouSub_ConCity_SubMCD layer 1, County Subdivisions, read 2026-12-07)
# joined by town code with the towns' old county and land area (Census 2020 Gazetteer county subdivisions,
# tools/raw/gazetteer/2020_Gaz_cousubs_national.txt). For each region: (name, [(old county, the share of that county's
# land in the region, the share of the region's land from that county)], the county with most of its land first).
# A region's acres are its old counties' acres, each shared out by the part of the county's land in the region (as if
# a county's crops were spread evenly over its land); its yields and survey years are those of the old county with most
# of the region's land. All of Connecticut is one NASS district (10), which the regions keep.
PLANNING_REGIONS = {"CT": {
    "09110": ("CAPITOL PLANNING REGION", [("09003", 0.8788, 0.6286), ("09013", 0.9297, 0.3714)]),
    "09120": ("GREATER BRIDGEPORT PLANNING REGION", [("09001", 0.2243, 1.0)]),
    "09130": ("LOWER CONNECTICUT RIVER VALLEY PLANNING REGION", [("09007", 1.0, 0.8708), ("09011", 0.0824, 0.1292)]),
    "09140": ("NAUGATUCK VALLEY PLANNING REGION", [("09009", 0.3923, 0.5744), ("09005", 0.1288, 0.2874),
                                                  ("09001", 0.049, 0.0742), ("09003", 0.0359, 0.064)]),
    "09150": ("NORTHEASTERN CONNECTICUT PLANNING REGION", [("09015", 0.9477, 0.8776), ("09011", 0.0586, 0.0704),
                                                          ("09013", 0.0703, 0.0521)]),
    "09160": ("NORTHWEST HILLS PLANNING REGION", [("09005", 0.7865, 0.9203), ("09003", 0.0853, 0.0797)]),
    "09170": ("SOUTH CENTRAL CONNECTICUT PLANNING REGION", [("09009", 0.6077, 1.0)]),
    "09180": ("SOUTHEASTERN CONNECTICUT PLANNING REGION", [("09011", 0.859, 0.9551), ("09015", 0.0523, 0.0449)]),
    "09190": ("WESTERN CONNECTICUT PLANNING REGION", [("09001", 0.7267, 0.8535), ("09005", 0.0847, 0.1465)]),
}}
YIELD_KEYS = ("y", "yIrr", "yNon", "yUnit", "yYrs", "yIrrYrs", "yNonYrs")


def planning_region(counties, name, parts):
    """A planning region's entry from the old counties' entries (see PLANNING_REGIONS): acres and census irrigated acres
    shared out by land, "d" (withheld) where only withheld figures fall in it, "dPart" where one of them is withheld;
    irrPct the acre-weighted share (only where every old county has one), "irrD" where an old county's irrigated acres
    are withheld (its "irr", if any, is then the others' only); yields, years and source from the county with most of
    the region's land that has the crop. "from" keeps the mapping."""
    have = [(counties[c], s) for c, s, _ in parts if c in counties]
    crops = {}
    for k in dict.fromkeys(k for c, _ in have for k in c["crops"]):
        recs = [(c["crops"][k], s) for c, s in have if k in c["crops"]]
        main = recs[0][0]
        a = sum(s * r["acres"] for r, s in recs if "acres" in r)
        withheld = any(r.get("d") or r.get("dPart") for r, _ in recs)
        if round(a) < 1:
            if not any(r.get("d") for r, _ in recs):
                continue
            rec = {"d": True, "yrs": main.get("yrs"), "src": main.get("src")}
        else:
            top = max((r for r, _ in recs if "acres" in r), key=lambda r: r["acres"])
            rec = {"acres": int(round(a)), "yrs": top["yrs"], "src": top["src"]}
            if top.get("h"):
                rec["h"] = 1
        irr = [(r, s) for r, s in recs if "irr" in r]
        if irr:
            rec.update(irr=int(round(sum(s * r["irr"] for r, s in irr))), irrYr=irr[0][0]["irrYr"])
            if all("irrOf" in r for r, _ in irr):  # an older census's share (IRR_OLD): its acres, shared out the same way
                rec["irrOf"] = int(round(sum(s * r["irrOf"] for r, s in irr)))
            wt = [(r["irrPct"], s * r["acres"]) for r, s in recs if "irrPct" in r and "acres" in r]
            if wt and len(wt) == len(recs) and sum(w for _, w in wt) > 0:
                rec["irrPct"] = min(100, int(round(sum(p * w for p, w in wt) / sum(w for _, w in wt))))
        if any(r.get("irrD") for r, _ in recs):
            # an old county's irrigated acres withheld: the region's "irr" (if any) is the others' only, so no share
            rec.pop("irrPct", None)
            rec.update(irrD=True, irrYr=rec.get("irrYr") or next(r["irrYr"] for r, _ in recs if r.get("irrD")))
        if withheld and "acres" in rec:
            rec["dPart"] = 1
        ys = next((r for r, _ in recs if "yUnit" in r), None)
        if ys:
            rec.update({f: ys[f] for f in YIELD_KEYS if f in ys})
        crops[k] = rec
    crops = dict(sorted(crops.items(), key=lambda kv: -(kv[1].get("acres") or 0)))
    asd = have[0][0]["asd"] if have else None
    return {"name": name, "asd": asd, "crops": crops,
            "from": {c: s for c, s, _ in parts}}


def classes(crop, st):
    """The NASS classes (SHORT_DESC prefixes) a crop key is made of in a state, or None where the key is not built."""
    if crop == "wheat":
        return ["WHEAT, WINTER"] + (["WHEAT, SPRING, DURUM"] if st in DURUM_WINTER else [])
    if crop == "wheat_spring":
        if st not in SPRING_STATES:
            return None
        return ["WHEAT, SPRING, (EXCL DURUM)"] + ([] if st in DURUM_WINTER else ["WHEAT, SPRING, DURUM"])
    return [CROPS[crop][4]]


def label(crop, cls):
    if crop == "wheat" and len(cls) > 1:
        return "Winter wheat and durum (both sown in winter)"
    if crop == "wheat_spring" and len(cls) > 1:
        return "Spring wheat and durum"
    return CROPS[crop][0]


def descs(crop, cls):
    """A class's (survey acres, census acres, census irrigated acres) SHORT_DESC: the crop's own for its first class."""
    c = CROPS[crop]
    if cls == c[4]:
        return c[1], c[2], c[3]
    return f"{cls} - ACRES PLANTED", f"{cls} - ACRES HARVESTED", f"{cls}, IRRIGATED - ACRES HARVESTED"


YIELD_DESC = ({f"{c[4]}{pr} - YIELD, MEASURED IN {c[5]}" for c in CROPS.values() for pr in PRACTICES.values()}
              | {f"{w}{pr} - YIELD, MEASURED IN BU / ACRE" for w in WHEAT_CLASSES for pr in PRACTICES.values()})
WANTED = (YIELD_DESC | {c[i] for c in CROPS.values() for i in (1, 2, 3)} | {d for p in CENSUS_ALL.values() for d in p}
          | set(SURVEY_ALL.values()) | {d for p in CENSUS_PARTS.values() for d in p}
          | {d for w in WHEAT_CLASSES for d in (f"{w} - ACRES PLANTED", f"{w}, IRRIGATED - ACRES HARVESTED")}
          | {f"{w}{pr} - ACRES HARVESTED" for w in WHEAT_CLASSES for pr in PRACTICES.values()})
LEVELS = {"COUNTY": "c", "AGRICULTURAL DISTRICT": "a", "STATE": "s"}
DIGITS = {"BU / ACRE": 1, "LB / ACRE": 0, "TONS / ACRE": 2, "CWT / ACRE": 0}
POOLED_ASD = {"98"}  # OTHER DISTRICTS, ALL COUNTIES
YIELD_SPAN = 15  # finished years a yield may come from
ACRE_YEARS, YIELD_YEARS = 3, 5
YIELD_MIN = 3  # fewer years than this is no yield (one or two years, e.g. 2011's drought alone, mislead)


_last = {}    # host -> time of the last request
_robots = {}  # "scheme://host" -> robots.txt text, or None (404 etc.: none), or an Exception (a refusal to read it)
_DISALLOW = {"disallow", "dissallow", "dissalow", "disalow", "diasllow", "disallaw"}  # common misspellings
_UNRESERVED = set("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")
# an Anthropic agent's name anywhere in a user-agent value (a comma list or a full user-agent string still names it)
_ANTHROPIC_NAME = re.compile(r"(?<![A-Za-z0-9_-])(?:claude|anthropic)[A-Za-z0-9_-]*", re.I)


def _wait(host):
    """At least GAP seconds since the last request to host."""
    wait = GAP - (time.time() - _last.get(host, 0.0))
    if wait > 0:
        time.sleep(wait)
    _last[host] = time.time()


class _Refused(Exception):
    pass


class _CheckedRedirect(urllib.request.HTTPRedirectHandler):
    """Follows a redirect only where robots.txt allows the new address (and waits GAP for its host)."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        why = robots_refusal(newurl)
        if why:
            raise _Refused(f"{req.full_url} redirects to {newurl}, but {why}")
        _wait(urllib.parse.urlsplit(newurl).netloc.lower())
        return super().redirect_request(req, fp, code, msg, headers, newurl)


class _RobotsRedirect(urllib.request.HTTPRedirectHandler):
    """A robots.txt's redirects are followed as they are (RFC 9309 2.3.1.2), GAP seconds apart for each host."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        new = super().redirect_request(req, fp, code, msg, headers, newurl)
        if new is not None:
            _wait(urllib.parse.urlsplit(newurl).netloc.lower())
        return new


_OPENER = urllib.request.build_opener(_CheckedRedirect)
_ROBOTS_OPENER = urllib.request.build_opener(_RobotsRedirect)


def _get(url, timeout, robots_fetch=False):
    """Open url with the honest user agent, at least GAP seconds after the last request to its host. A robots.txt
    is fetched with plain redirects (RFC 9309 2.3.1.2); any other address only through _CheckedRedirect."""
    _wait(urllib.parse.urlsplit(url).netloc.lower())
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    return (_ROBOTS_OPENER if robots_fetch else _OPENER).open(req, timeout=timeout)


def _norm(s):
    """RFC 9309 2.2.2 form of a path or of a pattern's text between its * wildcards: %XX of an unreserved character
    decoded, any other %XX in upper case, a stray % as %25; space, control and non-ASCII characters percent-encoded
    (UTF-8); a literal * or $ as %2A or %24 (so a pattern's %2A matches a * in the path)."""
    out, i = [], 0
    while i < len(s):
        c, hx = s[i], s[i + 1:i + 3]
        if c == "%" and len(hx) == 2 and all(h in "0123456789abcdefABCDEF" for h in hx):
            d = chr(int(hx, 16))
            out.append(d if d in _UNRESERVED else "%" + hx.upper())
            i += 3
            continue
        if c == "%":
            out.append("%25")
        elif ord(c) <= 0x20 or ord(c) >= 0x7F:
            out.append("".join(f"%{b:02X}" for b in c.encode("utf-8")))
        elif c in "*$":
            out.append("%2A" if c == "*" else "%24")
        else:
            out.append(c)
        i += 1
    return "".join(out)


def _pattern(value):
    """A rule's pattern in matchable form: * stays the wildcard and a final $ the end of the path; the rest as _norm
    gives it (a $ that is not last is an ordinary character). One starting with neither / nor * gets a leading /."""
    end = value.endswith("$")
    body = value[:-1] if end else value
    if not body.startswith(("/", "*")):
        body = "/" + body
    return "*".join(_norm(part) for part in body.split("*")) + ("$" if end else "")


def _groups(text):
    """robots.txt groups: [{"agents": {token or "*"}, "named": {Anthropic names}, "rules": [(allow, pattern)]}]
    (RFC 9309 2.2: a run of user-agent lines starts a group; rules before the first one are ignored; an empty
    pattern matches nothing; a pattern starting with neither / nor * gets a leading /)."""
    groups, cur, in_agents = [], None, False
    for line in re.split(r"\r\n|\r|\n", text.lstrip("\ufeff")):
        line = line.split("#", 1)[0].strip()
        if ":" not in line:
            continue
        key, value = (s.strip() for s in line.split(":", 1))
        key = key.lower()
        if key in ("user-agent", "useragent", "user agent"):
            if cur is None or not in_agents:
                cur, in_agents = {"agents": set(), "named": set(), "rules": []}, True
                groups.append(cur)
            token = "*" if value.startswith("*") else re.match(r"[A-Za-z_-]*", value).group(0).lower()
            if token:
                cur["agents"].add(token)
            cur["named"].update(n.lower() for n in _ANTHROPIC_NAME.findall(value))
        elif (key == "allow" or key in _DISALLOW) and cur is not None:
            in_agents = False
            if value:
                cur["rules"].append((key == "allow", _pattern(value)))
    return groups


def _decide(groups, path):
    """(allowed, deciding pattern): the longest matching pattern wins, Allow wins a tie; * is any run of
    characters and a final $ the end of the path."""
    best = None
    for g in groups:
        for allow, pat in g["rules"]:
            end = pat.endswith("$")
            body = pat[:-1] if end else pat
            if re.match("".join(".*" if c == "*" else re.escape(c) for c in body) + ("$" if end else ""), path,
                        re.S):
                if best is None or (len(pat), allow) > best[0]:
                    best = ((len(pat), allow), allow, pat)
    return (True, None) if best is None else (best[1], best[2])


def robots_refusal(url):
    """None if robots.txt lets this tool fetch url, else why. RFC 9309, small: the group of PRODUCT, else "*"; paths
    and patterns compared in the same percent-encoded form (_norm). A robots.txt answering 401, 403 or 429 (a
    refusal), 5xx or a network error disallows all; another 4xx (none there) allows all. A group naming an
    Anthropic agent (ClaudeBot, anthropic-ai, any name starting "claude" or "anthropic", anywhere in its
    user-agent value) that disallows url refuses it too: a site that bars Anthropic agents by name is not read."""
    p = urllib.parse.urlsplit(url)
    origin = f"{p.scheme}://{p.netloc.lower()}"
    path = _norm((p.path or "/") + ("?" + p.query if p.query else ""))
    if origin not in _robots:
        try:
            with _get(origin + "/robots.txt", 30, robots_fetch=True) as r:
                _robots[origin] = r.read(512 * 1024).decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            _robots[origin] = e if e.code in (401, 403, 429) or e.code >= 500 else None
        except Exception as e:  # DNS, refused, timeout, TLS
            _robots[origin] = e
    text = _robots[origin]
    if isinstance(text, Exception):
        return f"{origin}/robots.txt could not be read ({text}): taken as a refusal to read the site"
    if text is None or (p.path or "/") == "/robots.txt":
        return None
    groups = _groups(text)
    mine = [g for g in groups if PRODUCT in g["agents"]] or [g for g in groups if "*" in g["agents"]]
    ok, pat = _decide(mine, path)
    if not ok:
        return f"{origin}/robots.txt disallows {url} (Disallow: {pat})"
    for name in sorted({n for g in groups for n in g["named"]}):
        ok, pat = _decide([g for g in groups if name in g["named"]], path)
        if not ok:
            return f"{origin}/robots.txt bars {name}, an Anthropic agent, from {url} (Disallow: {pat})"
    return None


def _by_hand(why, folder):
    sys.exit(f"{why}.\nNot downloaded. Save the crops file by hand in a web browser: open {PAGE} (USDA NASS's Quick "
             f"Stats datasets page), download the newest qs.crops_YYYYMMDD.txt.gz into {folder}, and run again "
             f"without --download (the newest file there is used), or pass --file <path>. Quick Stats itself is not "
             f"scraped.")


def current_file(folder):
    """Reads the crops file's current name from the datasets page and downloads it into folder (if not there),
    only where robots.txt allows each address asked for and each redirect (robots_refusal); otherwise stops and
    says how to get it by hand."""
    why = robots_refusal(PAGE)
    if why:
        _by_hand(why, folder)
    try:
        with _get(PAGE, 60) as r:
            html = r.read().decode("utf-8", "replace")
    except _Refused as e:
        _by_hand(str(e), folder)
    except (OSError, http.client.HTTPException) as e:  # an HTTP error, DNS, refused, timeout, a connection cut short
        _by_hand(f"{PAGE} could not be read ({type(e).__name__}: {e})", folder)
    m = re.search(r'href="(/sites/default/files/datasets/(qs\.crops_\d{8}\.txt\.gz))"', html)
    if not m:
        sys.exit(f"no qs.crops file named on {PAGE}")
    path = folder / m.group(2)
    if not path.exists():
        folder.mkdir(parents=True, exist_ok=True)
        why = robots_refusal(BASE + m.group(2))
        if why:
            _by_hand(why, folder)
        print("downloading", BASE + m.group(2), flush=True)
        tmp = path.with_suffix(".part")
        try:
            with _get(BASE + m.group(2), 120) as r, open(tmp, "wb") as f:
                while b := r.read(1 << 22):
                    f.write(b)
                if getattr(r, "length", None):  # it ended before its Content-Length: a connection cut short
                    raise http.client.IncompleteRead(b"", r.length)
        except BaseException as e:  # nothing half-written is left behind
            tmp.unlink(missing_ok=True)
            if isinstance(e, _Refused):
                _by_hand(str(e), folder)
            if isinstance(e, (OSError, http.client.HTTPException)):
                _by_hand(f"{BASE + m.group(2)} could not be downloaded ({type(e).__name__}: {e})", folder)
            raise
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


def class_yields(vals, lvl, area, cls, pr, unit):
    """A crop's yields by year for a practice: its class's own; for two classes, their yields weighted by their acres
    harvested that year, or the one class with numbers that year (a year where a class has a withheld or missing
    number beside the other's is left out)."""
    ys = [vals.get((lvl, area, "SURVEY", f"{k}{pr} - YIELD, MEASURED IN {unit}"), {}) for k in cls]
    if len(cls) == 1:
        return ys[0]
    hs = [vals.get((lvl, area, "SURVEY", f"{k}{pr} - ACRES HARVESTED"), {}) for k in cls]
    out = {}
    for y in set().union(*ys, *hs):
        have = [(a.get(y), h.get(y)) for a, h in zip(ys, hs) if y in a or y in h]
        if len(have) == 1 and isinstance(have[0][0], float):
            out[y] = have[0][0]
        elif have and all(isinstance(a, float) and isinstance(h, float) and h > 0 for a, h in have):
            out[y] = sum(a * h for a, h in have) / sum(h for _, h in have)
    return out


def yields(vals, lvl, area, crop, cls, min_year):
    c = CROPS[crop]
    out = {}
    for fld, pr in PRACTICES.items():
        m, ys = latest(class_yields(vals, lvl, area, cls, pr, c[5]), YIELD_YEARS, min_year)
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


def add_series(series):
    """Classes' {year: value} added year by year: a number where at least one class has one (a withheld class adds
    nothing, and the year goes in the second set), "D" where every class with that year is withheld."""
    if len(series) == 1:
        return series[0], set()
    out, part = {}, set()
    for y in set().union(*series):
        vs = [s[y] for s in series if y in s]
        fl = [v for v in vs if isinstance(v, float)]
        if fl:
            out[y] = sum(fl)
            if "D" in vs:
                part.add(y)
        elif "D" in vs:
            out[y] = "D"
    return out, part


OTHER_MAX = 0.05  # the most the other classes may make of the state's census acres for all wheat to stand for the key


def other_share(vals, crop, cls, census_year):
    """The state's census acres of the wheat classes the key does not take (for wheat: spring and durum) as a share of
    all wheat; where the census withholds them, 1 - the key's own share (census, else the survey's planted acres); 0 for
    a crop without other classes (cotton); 1 when none of these is published (so all wheat does not stand for it)."""
    if crop not in ("wheat", "wheat_spring"):
        return 0.0
    st = lambda src, d: vals.get(("s", "", src, d), {}).get(census_year)  # noqa: E731
    tot = st("CENSUS", CENSUS_ALL[crop][0])
    if not isinstance(tot, float) or tot <= 0:
        return 1.0
    oth = [st("CENSUS", f"{k} - ACRES HARVESTED") for k in WHEAT_CLASSES if k not in cls]
    if not any(o == "D" for o in oth):
        return sum(o for o in oth if isinstance(o, float)) / tot
    # the other classes withheld (to hide a few farms): 1 - the key's own share, from the census, else the survey
    own = [st("CENSUS", f"{k} - ACRES HARVESTED") for k in cls]
    if "D" not in own and sum(o for o in own if isinstance(o, float)) > 0:
        return max(0.0, 1 - sum(o for o in own if isinstance(o, float)) / tot)
    sw = [st("SURVEY", f"{k} - ACRES PLANTED") for k in cls]
    sa = st("SURVEY", SURVEY_ALL["wheat"])
    if "D" not in sw and any(isinstance(o, float) for o in sw) and isinstance(sa, float) and sa > 0:
        return max(0.0, 1 - sum(o for o in sw if isinstance(o, float)) / sa)
    return 1.0


def county_crop(vals, fips, crop, cls, census_year, yield_from, irr_year=None):
    """a county's record of a crop (see the top of this file); irr_year: for an IRR_OLD crop, the latest census with
    county irrigated acres of it in the state"""
    rec, part = {}, False
    D = [descs(crop, k) for k in cls]
    get = lambda src, i: add_series([vals.get(("c", fips, src, d[i]), {}) for d in D])  # noqa: E731
    sv, spart = get("SURVEY", 0)
    cs, cpart = get("CENSUS", 1)
    irs, ipart = get("CENSUS", 2)
    cv = cs.get(census_year)
    cpart, ipart = census_year in cpart, census_year in ipart
    if (cv == "D" or cpart) and crop in CENSUS_ALL and other_share(vals, crop, cls, census_year) < OTHER_MAX:
        # withheld, not absent (no upland row beside all cotton: Pima only; the other wheat classes a small share)
        av = vals.get(("c", fips, "CENSUS", CENSUS_ALL[crop][0]), {}).get(census_year)
        if isinstance(av, float) and av > 0:
            irs, ipart = vals.get(("c", fips, "CENSUS", CENSUS_ALL[crop][1]), {}), False
            cv, cpart = av, False
            rec["cAll"] = 1
    if cv == "D" and crop in CENSUS_PARTS:
        # withheld, but a part published (potatoes: fresh market or processing): their sum, a lower bound ("dPart")
        ps = [vals.get(("c", fips, "CENSUS", d), {}).get(census_year) for d in CENSUS_PARTS[crop]]
        if sum(p for p in ps if isinstance(p, float)) > 0:
            cv, cpart = sum(p for p in ps if isinstance(p, float)), True
    m, ys = latest(sv, ACRE_YEARS, census_year)
    if m is not None:
        rec.update(acres=int(round(m)), yrs=years_label(ys), src="SURVEY")
        part = bool(spart & set(ys))
    elif isinstance(cv, float) and cv > 0:
        rec.update(acres=int(round(cv)), yrs=str(census_year), src="CENSUS", h=1)
        part = cpart
    else:
        sl = max((y for y in sv if y >= census_year), default=None)
        if sl is not None and sv[sl] == "D":
            rec.update(d=True, yrs=str(sl), src="SURVEY")
        elif cv == "D":
            rec.update(d=True, yrs=str(census_year), src="CENSUS")
        else:
            return None
    if crop in IRR_OLD and irr_year and irr_year < census_year:
        # the latest census with county irrigated acres of the crop: its irrigated acres and their share of its acres
        iv, ov = irs.get(irr_year), cs.get(irr_year)
        if isinstance(iv, float) and iv > 0:
            rec.update(irr=int(round(iv)), irrYr=irr_year)
            if isinstance(ov, float) and ov > 0:
                rec.update(irrPct=min(100, int(round(100 * iv / ov))), irrOf=int(round(ov)))
        elif iv == "D":
            rec.update(irrD=True, irrYr=irr_year)
        iv = None
    else:
        iv = irs.get(census_year)
    if isinstance(iv, float) and iv > 0:
        rec.update(irr=int(round(iv)), irrYr=census_year)
        if isinstance(cv, float) and cv > 0 and not (cpart or ipart):  # no share where a class's figure is withheld
            rec["irrPct"] = min(100, int(round(100 * iv / cv)))
        part = part or ipart or cpart
    elif iv == "D":
        rec.update(irrD=True, irrYr=census_year)
    if part:
        rec["dPart"] = 1
    rec.update(yields(vals, "c", fips, crop, cls, yield_from))
    return rec


def build(S, st, meta, last_year):
    vals = S["vals"]
    # the latest Census of Agriculture with county rows (the state-level "CENSUS" of 2023 is the Irrigation and Water
    # Management Survey, with no counties)
    census_year = max((y for (lvl, area, src, desc), s in vals.items() if lvl == "c" and src == "CENSUS" for y in s), default=None)
    if census_year is None:  # no county census rows at all (DC): nothing to build
        return None
    yield_from = last_year - YIELD_SPAN + 1
    here = {k: cl for k in CROPS if (cl := classes(k, st)) is not None}  # the crop keys built in this state, their classes
    # IRR_OLD crops: the latest census, to census_year, with any county irrigated acres of the crop in the state (potato: 2002)
    irr_year = {k: max((y for (lvl, _, src, desc), s in vals.items() if lvl == "c" and src == "CENSUS" and desc == CROPS[k][3]
                        for y in s if y <= census_year), default=None) for k in IRR_OLD if k in here}
    counties = {}
    for fips in sorted(S["cty"]):
        name, asd, _ = S["cty"][fips]
        crops = {k: rec for k, cl in here.items() if (k != "wheat_spring" or fips in SPRING_COUNTIES.get(st, [fips]))
                 and (rec := county_crop(vals, fips, k, cl, census_year, yield_from, irr_year.get(k)))}
        crops = dict(sorted(crops.items(), key=lambda kv: -(kv[1].get("acres") or 0)))
        counties[fips] = {"name": name, "asd": asd, "crops": crops}
    # Connecticut's planning regions, from its old counties (PLANNING_REGIONS); the old counties stay for the soil
    # survey's county symbols, which still name them
    for fips, (name, parts) in PLANNING_REGIONS.get(st, {}).items():
        if any(c in counties for c, _, _ in parts):
            counties[fips] = planning_region(counties, name, parts)
    used = {c["asd"] for c in counties.values()}
    asds = {a: S["asd"][a][0] for a in sorted(S["asd"]) if a in used}
    asd_y = {}
    for a in asds:
        ys = {k: y for k, cl in here.items() if (y := yields(vals, "a", a, k, cl, yield_from))}
        if ys:
            asd_y[a] = ys
    state_y = {k: y for k, cl in here.items() if (y := yields(vals, "s", "", k, cl, yield_from))}
    grown = {k for c in counties.values() for k in c["crops"]} | set(state_y)
    out = {"source": meta, "crops": {k: label(k, cl) for k, cl in here.items() if k not in REGIONAL or k in grown},
           "asds": asds, "counties": counties, "asdYields": asd_y, "stateYields": state_y}
    if st in PLANNING_REGIONS:
        out["regions"] = ("Census planning regions (FIPS 091x0, Census TIGERweb and USDA RMA since 2022) made from the "
                          "old counties NASS still reports: acres shared out by the part of each old county's land in "
                          "the region (towns: Census TIGERweb county subdivisions with the 2020 Gazetteer), yields "
                          "from the old county with most of the region's land; 'from' gives each old county's share")
    # the NASS classes of the wheat keys, where they are not winter wheat alone
    wk = {k: here[k] for k in ("wheat", "wheat_spring") if k in here}
    if wk != {"wheat": ["WHEAT, WINTER"]}:
        out["classes"] = wk
    add_estimates(out, st, vals, census_year, here)
    return out


def cdl_acres(st):
    """The acres of each CDL_EST crop's classes in the state and by county, year by year, from
    data/fieldplan/cdl/<ST>.json: ({crop: {fips: [acres, ...]}}, {crop: [state acres, ...]}, [year, ...]), the years
    with county statistics only; ({}, {}, []) where the file is missing. A county missing a year has None there."""
    p = OUT / "cdl" / f"{st}.json"
    if not p.exists():
        return {}, {}, []
    doc = json.loads(p.read_text(encoding="utf-8"))
    years = sorted(y for y, v in doc.get("years", {}).items() if v.get("counties"))
    out, whole = {}, {}
    for crop, cls in CDL_EST.items():
        per = {}
        for i, y in enumerate(years):
            for fips, rows in doc["years"][y]["counties"].items():
                per.setdefault(fips, [None] * len(years))[i] = sum(v for c, v in rows if c in cls)
        out[crop] = per
        whole[crop] = [sum(v for c, v in doc["years"][y].get("state", []) if c in cls) for y in years]
    return out, whole, years


def accuracy(st, cls):
    """The CDL's accuracy for a crop's classes in a state (data/fieldplan/cdl/accuracy.json, tools/build_cdl_accuracy.py):
    {"yr", "all", "prod", "user", "px", "group"}: prod and user the classes' producer's and user's accuracy (%),
    weighted by their validation pixels mapped right (px; equally where none was); all the state's overall accuracy over
    the FSA crops; group, where NASS mapped and checked the state with others as one (the six New England states; DE, MD,
    NJ and DC; VA and WV), its words naming them; {"yr", "all"} alone where the state's validation fields hold none of
    the classes (the report lists them with no producer's accuracy, or not at all: Texas's potatoes); None where the
    file or state is missing."""
    p = OUT / "cdl" / "accuracy.json"
    if not p.exists():
        return None
    doc = json.loads(p.read_text(encoding="utf-8"))
    s = doc.get("states", {}).get(st)
    if s is None:
        return None
    rows = [r for c in cls if (r := s["classes"].get(str(c))) and r[0] is not None]
    out = {"yr": doc["year"]}
    if s.get("all") is not None:
        out["all"] = s["all"]
    if rows:
        px = sum(r[2] for r in rows)
        w = [r[2] if px > 0 else 1 for r in rows]
        out["prod"] = round(sum(r[0] * k for r, k in zip(rows, w)) / sum(w), 1)
        us = [(r[1], k) for r, k in zip(rows, w) if r[1] is not None]
        if us:
            out["user"] = round(sum(u * k for u, k in us) / sum(k for _, k in us), 1)
        out["px"] = px
    if s.get("group"):
        out["group"] = s["group"]
    return out


def census_room(out, vals, crop, cls, census_year):
    """The census's room for a crop's withheld county acres in a state: (the state's census acres, {fips: what the
    census publishes in the county: a whole county's acres, a withheld one's published part, else 0}); None where the
    state total is withheld or not a number, or where a county record of the crop is not the census's own figure (a
    survey figure, or all cotton or all wheat standing for a class: "cAll"). Connecticut's planning regions are left out
    (their old counties are in)."""
    tot, part = add_series([vals.get(("s", "", "CENSUS", descs(crop, k)[1]), {}) for k in cls])
    tot = tot.get(census_year)
    if not isinstance(tot, float) or tot <= 0 or census_year in part:
        return None
    pub = {}
    for fips, c in out["counties"].items():
        rec = c["crops"].get(crop)
        if rec is None or "from" in c:
            continue
        if rec.get("src") != "CENSUS" or rec.get("yrs") != str(census_year) or rec.get("cAll"):
            return None
        pub[fips] = rec.get("acres") or 0
    return int(round(tot)), pub


def add_estimates(out, st, vals, census_year, here):
    """CDL_EST: a withheld ("d") or part ("dPart") county record of such a crop gets "est" from the Cropland Data Layer:
    {"acres": the mean over the CDL years of the county's acres of the crop's classes, "by": each year's, "yrs"}, where
    the mean is at least EST_MIN acres and every year has statistics for the county (a Connecticut planning region: its
    old counties' acres shared out by land, "from"), and "max", the census's room for the county: the state's census
    acres less what the census publishes for every other county (whole counties' acres and withheld ones' parts), where
    the state total is published (census_room). The census flag stays: the app shows the estimate as one, never as a
    census figure, and it does not order the crop list or pick the crop first (js/fieldplan.js). The file then says how
    under "estimates": per crop NASS's accuracy check of the classes in the state ("acc"), the layer's state acres beside
    NASS's state survey of acres planted for the same years ("state": {"yrs", "cdl", "survey"}, where the survey has
    them) and the census's state total ("census": {"yr", "acres", "pub": what it publishes by county})."""
    per, whole, years = cdl_acres(st)
    if not years:
        return
    yl = years_label([int(y) for y in years])
    used, skipped, room = {}, [], {}
    for crop in CDL_EST:
        if crop in here:
            room[crop] = census_room(out, vals, crop, here[crop], census_year)
    for fips, c in out["counties"].items():
        for crop, rec in c["crops"].items():
            if crop not in CDL_EST or not (rec.get("d") or rec.get("dPart")):
                continue
            P = per.get(crop, {})
            if "from" in c:  # a planning region: its old counties' acres by their share of land in it
                parts = [(P.get(old), s) for old, s in c["from"].items()]
                if any(v is None or None in v for v, _ in parts):
                    skipped.append(fips)
                    continue
                by = [sum(v[i] * s for v, s in parts) for i in range(len(years))]
            else:
                by = P.get(fips)
                if by is None or None in by:
                    skipped.append(fips)
                    continue
            m = sum(by) / len(by)
            if m < EST_MIN:
                continue
            rec["est"] = {"acres": int(round(m)), "by": [int(round(a)) for a in by], "yrs": yl}
            R = room.get(crop)
            if R and "from" not in c:
                tot, pub = R
                rec["est"]["max"] = max(0, tot - sum(a for f, a in pub.items() if f != fips))
            used[crop] = used.get(crop, 0) + 1
    if skipped:
        print(f"  {st}: no Cropland Data Layer estimate for {len(skipped)} withheld county record(s) missing a year's "
              f"statistics in data/fieldplan/cdl/{st}.json: {', '.join(sorted(set(skipped)))} "
              "(fetch them with python -I tools/build_cdl_stats.py <ST> --fill)")
    if not used:
        return
    crops = {}
    for k in sorted(used):
        e = {"classes": list(CDL_EST[k]), "n": used[k], "acc": accuracy(st, CDL_EST[k])}
        sv, spart = add_series([vals.get(("s", "", "SURVEY", descs(k, cl)[0]), {}) for cl in here[k]])
        pair = [(int(y), whole[k][i], int(round(sv[int(y)]))) for i, y in enumerate(years)
                if isinstance(sv.get(int(y)), float) and sv[int(y)] > 0 and int(y) not in spart]
        if pair:
            e["state"] = {"yrs": [y for y, _, _ in pair], "cdl": [a for _, a, _ in pair], "survey": [s for _, _, s in pair]}
        if room.get(k):
            tot, pub = room[k]
            e["census"] = {"yr": census_year, "acres": tot, "pub": sum(pub.values())}
        crops[k] = e
    out["estimates"] = {
        "src": "USDA NASS Cropland Data Layer: CropScape's acres by class for each county (GetCDLStat; "
               "data/fieldplan/cdl/<ST>.json, tools/build_cdl_stats.py)",
        "years": [int(y) for y in years], "min": EST_MIN, "crops": crops,
        "note": "est: where the census withholds a county's acres of the crop (d) or publishes a part only (dPart), the "
                "acres of its Cropland Data Layer classes in the county, the mean of the years (by: each year's), where "
                f"that mean is at least {EST_MIN} acres; an estimate from satellite images, not a census figure; max: the "
                "census's room for the county (its state total less what it publishes for the other counties). acc: "
                "NASS's accuracy check of the classes in the state (producer's and user's accuracy, %; px: validation "
                "pixels mapped right; all: all FSA crops; group: the states NASS mapped and checked as one). state: the "
                "layer's acres in the state (cdl) beside NASS's state survey of acres planted (survey), by year. census: "
                "the census's state acres and what it publishes by county"}


def main():
    args = sys.argv[1:]
    path = None
    if "--file" in args:
        i = args.index("--file")
        path = Path(args[i + 1])
        del args[i:i + 2]
    out = OUT
    if "--out" in args:
        i = args.index("--out")
        out = Path(args[i + 1])
        del args[i:i + 2]
    download = "--download" in args
    states = [a.upper() for a in args if a != "--download"] or ["TX"]
    if states == ["ALL"]:
        states = sorted(p.name for p in OUT.iterdir() if p.is_dir() and p.name in FIPS)
    bad = [s for s in states if s not in FIPS]
    if bad:
        sys.exit(f"unknown state codes: {bad}")
    if path is None:
        if download:
            path = current_file(RAW)
        else:
            found = sorted(RAW.glob("qs.crops_*.txt.gz"))
            if not found:
                sys.exit(f"no qs.crops_*.txt.gz in {RAW}; save the newest one there by hand from {PAGE} (its "
                         f"robots.txt bars automated downloads) or pass --file")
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
        res = build(data[st], st, meta, last_year)
        if res is None:
            print(f"{st}: no county crop data in the file; skipped")
            continue
        d = out / st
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
        if "estimates" in res:
            E = res["estimates"]
            print(f"  Cropland Data Layer estimates ({'-'.join(map(str, E['years']))}): "
                  + "; ".join(f"{k} {v['n']} counties, {sum(r[k]['est']['acres'] for c in cc for r in [c['crops']] if k in r and 'est' in r[k]):,} acres, "
                              f"{sum(r[k]['est']['acres'] > r[k]['est'].get('max', 1e12) for c in cc for r in [c['crops']] if k in r and 'est' in r[k])} above the census's room, "
                              f"accuracy {v['acc']}, state {v.get('state')}, census {v.get('census')}"
                              for k, v in E["crops"].items()))
        if "wheat_spring" in res["crops"]:
            ws = [c["crops"]["wheat_spring"] for c in cc if "wheat_spring" in c["crops"]]
            print(f"  wheat_spring ({' + '.join(res['classes']['wheat_spring'])}): {len(ws)} counties, "
                  f"{sum(r.get('acres') or 0 for r in ws):,} acres ({sum('d' in r for r in ws)} withheld, "
                  f"{sum('dPart' in r for r in ws)} with a class withheld)")


if __name__ == "__main__":
    main()
