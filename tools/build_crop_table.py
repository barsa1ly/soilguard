# Usage: python -I tools/build_crop_table.py data/fieldplan/crops.json
"""Build data/fieldplan/crops.json (FAO-56 crop table for the Field Plan tab). Values typed from the sources listed in
refs (each URL opened 2026-12-02); see the notes file crop_table.md for the row choices."""
import json, re, sys

R = {
  "fao56ch5": ["FAO-56 ch. 5 (stage definitions), Allen et al. 1998", "https://www.fao.org/4/X0490E/x0490e0a.htm"],
  "fao56t11": ["FAO-56 Table 11 (stage lengths), Allen et al. 1998", "https://www.fao.org/4/X0490E/x0490e0b.htm"],
  "fao56t12": ["FAO-56 Table 12 (single Kc, max height), Allen et al. 1998", "https://www.fao.org/4/X0490E/x0490e0b.htm"],
  "fao56t22": ["FAO-56 Table 22 (max root depth, p), Allen et al. 1998", "https://www.fao.org/4/X0490E/x0490e0e.htm"],
  "fao56t24": ["FAO-56 Table 24 (seasonal Ky from FAO-33), Allen et al. 1998", "https://www.fao.org/4/X0490E/x0490e0e.htm"],
  "fao56a8": ["FAO-56 Annex 8 (initial root depth Zr min 0.15-0.20 m), Allen et al. 1998", "https://www.fao.org/4/X0490E/x0490e0p.htm"],
  "fao56ch11": ["FAO-56 ch. 11 (frozen and snow-covered periods), Allen et al. 1998", "https://www.fao.org/4/X0490E/x0490e0h.htm"],
  "pyfao56": ["pyfao56 tools/tables.py, USDA-ARS (Thorp et al.), FAO-56 Tables 11, 12, 22 as CSV; CC0", "https://raw.githubusercontent.com/kthorp/pyfao56/main/src/pyfao56/tools/tables.py"],
  "fao66": ["FAO-66 ch. 2, Yield response to water (Steduto et al. 2012), Tables 1-2 (FAO-33 Ky)", "https://www.fao.org/4/i2800e/i2800e02.pdf"],
  "neh652": ["NRCS NEH Part 652 Irrigation Guide, ch. 3 Crops, Table 3-1 (1997)", "https://mail.irrigationtoolbox.com/NEH/Part652_NationalIrrigationGuide/ch3.pdf"],
  "texasetGG": ["TexasET Network, Grower's Guide, Tables 1-3 (Texas A&M AgriLife, Fipps)", "https://texaset.tamu.edu/Resources/Documents/Grower%27s%20Guide.pdf"],
  "texasetCorn": ["TexasET, High Plains crop coefficients for corn", "https://texaset.tamu.edu/Static/CornCoef"],
  "texasetCotton": ["TexasET, High Plains crop coefficients for cotton", "https://texaset.tamu.edu/Static/CottonCoef"],
  "texasetSorghum": ["TexasET, High Plains crop coefficients for sorghum", "https://texaset.tamu.edu/Static/SorghumCoef"],
  "texasetPeanut": ["TexasET, High Plains crop coefficients for peanuts", "https://texaset.tamu.edu/Static/PeanutCoef"],
  "texasetSoybean": ["TexasET, High Plains crop coefficients for soybeans", "https://texaset.tamu.edu/Static/SoybeanCoef"],
  "texasetWheat": ["TexasET, High Plains crop coefficients for wheat", "https://texaset.tamu.edu/Static/WheatCoef"],
  "tawc": ["Texas Tech TAWC, Water supply and demand irrigation management (slides, 2017)", "https://www.depts.ttu.edu/tawc/resources/presentations/limitedwatersupplymanagement.pdf"],
  "ebn015": ["Texas A&M AgriLife EBN-015, Irrigation timing during drought: corn, cotton, sorghum (Enciso et al. 2016)", "https://texaslocalproduce.tamu.edu/files/2023/08/EBN-015.-Irrigation-Timing-During-Drought.-Corn-Cotton-and-Sorghum-Furrow-Systems.pdf"],
  "agrilife2026": ["Texas A&M AgriLife Extension newsletter, Crop water use matters (2026)", "https://agrilifeextension.tamu.edu/wp-content/uploads/2026/04/March-Newsletter.pdf"],
  "esc048": ["Texas A&M AgriLife ESC-048, Winter wheat management calendar, Rolling and High Plains (Kimura et al. 2017)", "https://varietytesting.tamu.edu/wp-content/uploads/sites/17/legacy-files/wheat/otherpublications/07-30-17WinterWheatMgmtCalendar-ESC-048.pdf"],
  "unlG1850": ["Nebraska NebGuide G1850, Irrigation management for corn (Kranz et al. 2008)", "https://extensionpubs.unl.edu/publication/g1850/2008/html/view"],
  "unlG1367": ["Nebraska NebGuide G1367, Irrigating soybean (Kranz & Specht 2012)", "https://extensionpubs.unl.edu/publication/g1367/na/html/view"],
  "ksuMF3066": ["K-State MF3066, Efficient crop water use in Kansas (2012)", "https://bookstore.ksre.ksu.edu/pubs/efficient-crop-water-use-in-kansas_MF3066.pdf"],
  "ksuMF2384": ["K-State MF2384, High Plains sunflower production handbook (2009)", "https://www.southeast.k-state.edu/program_areas/crop_production/sunflower/MF2384.pdf"],
  "ksuMF2868": ["K-State MF2868, Irrigation management for alfalfa (2009)", "https://bookstore.ksre.ksu.edu/download/irrigation-management-for-alfalfa_MF2868"],
  "osuPSS2410": ["Oklahoma State PSS-2410, Grain sorghum irrigation requirements in Oklahoma (2021)", "https://pods.okstate.edu/fact-sheets/PSS-2410pod.pdf"],
  "csu0556": ["Colorado State fact sheet 0.556, Irrigation of winter wheat (1999)", "https://waterquality.colostate.edu/documents/factsheets/00556.pdf"],
  "arkMP192": ["Arkansas MP192 Rice handbook, ch. 10 Water management, Table 10-11", "https://www.uaex.uada.edu/publications/pdf/mp192/chapter-10.pdf"],
  "uga2025": ["UGA Extension, Don't let your peanuts get dry in July (2025)", "https://site.extension.uga.edu/evansag/?p=838"],
  "txForage": ["Texas A&M AgriLife, Forage species for Texas (Corriher-Olson & Redmon)", "https://varietytesting.tamu.edu/wp-content/uploads/sites/17/legacy-files/forages/otherpublications/Forage%20Species%20for%20Texas_Final%5B2%5D.pdf"],
  "b6035": ["Texas Ag. Extension B-6035, Forage bermudagrass: selection, establishment and management (Stichler & Bade)", "https://legacy.research.agrilife.org/wp-content/uploads/sites/3/2011/10/foragebermuda_7.pdf"],
  "hiQualHay": ["Texas A&M, Managing for high quality hay (Stichler & Bade)", "https://legacy.research.agrilife.org/wp-content/uploads/sites/3/2011/10/hiqualhaymgmt_11.pdf"],
  "agrilifeToday2023": ["AgriLife Today, Texas forage producers bouncing back after drought (21 Jun 2023)", "https://agrilifetoday.tamu.edu/?p=313668"],
  "nwsWacoFreeze": ["NWS Fort Worth, Waco earliest and latest freezes (average last 11 Mar, first 21 Nov)", "https://weather.gov/fwd/w32dates"],
  "nwsWacoNormals": ["NWS Fort Worth, Waco normals 1991-2020 (monthly normal lows)", "https://www.weather.gov/fwd/act_records_normals"],
  "agrilifePotato": ["Potato, crop guide (Masabni), Texas AgriLife Extension Service, Department of Horticulture (undated, posted 2011): harvest 100-120 days after planting", "https://aggie-horticulture.tamu.edu/vegetable/wp-content/uploads/sites/10/2011/10/potato.pdf"],
  "robertsPotato": ["Texas Potatoes (Roberts), Texas Agricultural Extension Service, AgriLife Research & Extension Center at Lubbock (text c. 1998): 26.7 in of water for a crop planted in mid-March and dug in late July", "https://lubbock.tamu.edu/programs/crops/vegetables/texas-potatoes/"],
}

def tx(rows):
    """TexasET Grower's Guide rows (stage, Kc, DAP low, DAP high) -> [[mid DAP, Kc]], ["stage lo-hi"]"""
    pts, names = [], []
    for st, kc, lo, hi in rows:
        mid = (lo + hi) / 2
        pts.append([int(mid) if mid == int(mid) else mid, kc])
        names.append(f"{st} {lo}-{hi}" if hi != lo else f"{st} {lo}+")
    return pts, names

corn_tx = tx([("Seed", 0.25, 0, 5), ("Emergence", 0.35, 5, 8), ("4-leaf", 0.45, 24, 28), ("5-leaf", 0.70, 29, 34),
  ("6-leaf", 0.85, 35, 40), ("8-leaf", 1.00, 43, 46), ("10-leaf", 1.15, 51, 58), ("12-leaf", 1.20, 57, 65),
  ("14-leaf", 1.25, 65, 75), ("Tassel", 1.25, 72, 82), ("Silk", 1.30, 75, 85), ("Blister", 1.30, 85, 95),
  ("Milk", 1.30, 95, 105), ("Dough", 1.20, 100, 110), ("Dent", 1.00, 110, 120), ("1/2 maturity", 0.90, 115, 125),
  ("Black layer", 0.70, 125, 135), ("Harvest", 0.00, 140, 140)])
sorg_tx = tx([("Seeding", 0.40, 3, 4), ("Emergence", 0.40, 5, 8), ("3-leaf", 0.55, 19, 24), ("4-leaf", 0.60, 28, 33),
  ("5-leaf", 0.70, 32, 37), ("Growing point differentiation", 0.80, 35, 40), ("Flag leaf", 0.95, 52, 58),
  ("Boot", 1.10, 57, 61), ("Heading", 1.10, 60, 65), ("Flower", 1.00, 68, 75), ("Soft dough", 0.95, 85, 95),
  ("Hard dough", 0.90, 95, 100), ("Black layer", 0.85, 110, 120), ("Harvest", 0.00, 125, 140)])
cot_tx = tx([("Seeding", 0.07, 0, 10), ("First square", 0.22, 32, 40), ("First bloom", 0.44, 55, 60),
  ("Max bloom", 1.10, 70, 90), ("First open boll", 1.10, 105, 115), ("25% open", 0.83, 115, 125),
  ("50% open", 0.44, 135, 145), ("95% open", 0.44, 140, 150), ("Pick", 0.10, 140, 150)])

TXNOTE = ("TexasET North High Plains Kc on grass ETo (North Plains PET Network team); days after planting from the Grower's Guide "
          "(points at the middle of each published range); 'should vary no more than about 10%' elsewhere in Texas (Grower's Guide). "
          "No terms of use stated on the site; cite Texas A&M AgriLife.")

C = {}

C["corn"] = {
  "name": "Corn (grain)", "fao": "Maize, Field (grain) (field corn)",
  "kc": [0.3, 1.20, 0.35], "kcPub": "0.3 (cereals group) / 1.20 / 0.60-0.35",
  "kcWhy": "Kc end 0.35: grain dried in the field to about 18% moisture (Table 12 note 11; pyfao56 row 'maize field grain corn 18% moisture'); 0.60 if harvested at high grain moisture.",
  "stages": [30, 40, 50, 30], "plant": "Apr",
  "stageRow": "Maize (grain), April, Spain (spring, summer); California: 30/40/50/30, 150 d",
  "hmax": 2, "zr": [0.2, 1.0], "zrMax": [1.0, 1.7], "p": 0.55, "ky": 1.25,
  "critical": [
    {"name": "Two weeks before tassel (ear size is set)", "from": 56, "to": 70, "rank": 2,
     "why": "Derived: the last 14 days of the development stage (FAO-56: effective full cover is about the start of flowering, so tassel is about day 70 in the 150-day row). TTU/TAWC: the two weeks before tasseling set rows and kernels per row. TexasET: 12- to 14-leaf at 57-75 days; AgriLife EBN-015 waters at days 55-58, 8-10 days before tasseling (Feb planting, south Texas).",
     "src": ["fao56ch5", "tawc", "texasetGG", "ebn015"]},
    {"name": "Tasseling to silking (pollination)", "from": 70, "to": 90, "rank": 1,
     "why": "Derived: the first 20 days of the mid-season stage. TexasET: tassel 72-82, silk 75-85 days after planting. Nebraska G1850: stress at silking gives the greatest yield loss; K-State MF3066: pollination is corn's most water-sensitive stage; FAO-33 Ky 1.5 at flowering vs 0.4 vegetative.",
     "src": ["neh652", "unlG1850", "ksuMF3066", "texasetGG", "fao66"]},
    {"name": "Kernel fill to dough (blister, milk, dough)", "from": 90, "to": 110, "rank": 2,
     "why": "Derived: the rest of the mid-season to about day 110. NRCS: critical 'until kernels become firm'; TexasET: blister 85-95, milk 95-105, dough 100-110; EBN-015 waters at days 85-90 (milk to dough); FAO-33 Ky 0.5 at yield formation. After dent, NRCS allows 80% or more depletion.",
     "src": ["neh652", "texasetGG", "ebn015", "fao66"]}],
  "season": None,
  "texaset": corn_tx[0], "texasetStages": corn_tx[1],
  "texasetNote": TXNOTE + " Grower's Guide: 50% silking at 85 days in the Coastal Bend and 75 days around Uvalde. The /Static/CornCoef page lists the same Kc but no days (and repeats '4-leaf' where the guide has '5-leaf 0.70').",
  "src": ["fao56t11", "fao56t12", "fao56t22", "fao56t24", "pyfao56", "neh652", "texasetGG"]}

C["sorghum"] = {
  "name": "Sorghum (grain)", "fao": "Sorghum - grain",
  "kc": [0.3, 1.05, 0.55], "kcPub": "0.3 (cereals group) / 1.00-1.10 / 0.55",
  "kcWhy": "Kc mid 1.05 = pyfao56's middle of the published 1.00-1.10 (no FAO note says which end).",
  "stages": [20, 35, 40, 30], "plant": "May",
  "stageRow": "Sorghum, May/June, USA, Pakistan, Mediterranean: 20/35/40/30 (the stages sum to 125 d; the table prints a 130 d total)",
  "hmax": 1.5, "hmaxPub": "1-2", "zr": [0.15, 1.0], "zrMax": [1.0, 2.0], "p": 0.55, "ky": 0.9,
  "critical": [
    {"name": "Head forming to boot", "from": 35, "to": 55, "rank": 2,
     "why": "Derived: the second half of the development stage. TexasET: growing-point differentiation 35-40, flag leaf 52-58 days; TTU/TAWC: panicle initiation through boot and heading sets seeds per head; NRCS includes tillering to boot.",
     "src": ["texasetGG", "tawc", "neh652"]},
    {"name": "Boot through flowering", "from": 55, "to": 75, "rank": 1,
     "why": "Derived: the first 20 days of the mid-season stage. TexasET: boot 57-61, heading 60-65, flower 68-75 days. Oklahoma PSS-2410: peak water use starts at boot; stress is better taken after flowering than at boot. EBN-015: with two irrigations, water before planting and at boot.",
     "src": ["osuPSS2410", "texasetGG", "ebn015", "neh652"]},
    {"name": "Grain fill to soft dough", "from": 75, "to": 95, "rank": 2,
     "why": "Derived: the rest of the mid-season stage. TexasET: soft dough 85-95 days; TTU/TAWC: stress from early grain fill to dough cuts seed size; EBN-015: a fourth irrigation at soft dough.",
     "src": ["tawc", "texasetGG", "ebn015", "neh652"]}],
  "season": None,
  "texaset": sorg_tx[0], "texasetStages": sorg_tx[1],
  "texasetNote": TXNOTE + " Days are for a medium-early to medium-late variety (Grower's Guide Table 1 note).",
  "src": ["fao56t11", "fao56t12", "fao56t22", "fao56t24", "pyfao56", "neh652", "texasetGG"]}

C["cotton"] = {
  "name": "Cotton", "fao": "Cotton",
  "kc": [0.35, 1.17, 0.60], "kcPub": "0.35 (fibre crops group) / 1.15-1.20 / 0.70-0.50",
  "kcWhy": "Kc mid 1.17 and Kc end 0.60 are pyfao56's middles of the published ranges (no FAO note says which end).",
  "stages": [30, 50, 55, 45], "plant": "Apr",
  "stageRow": "Cotton, April, Texas: 30/50/55/45, 180 d (the only Texas row in Table 11)",
  "hmax": 1.35, "hmaxPub": "1.2-1.5", "zr": [0.2, 1.0], "zrMax": [1.0, 1.7], "p": 0.65, "ky": 0.85,
  "critical": [
    {"name": "First square to first bloom", "from": 35, "to": 57, "rank": 2,
     "why": "From TexasET days (first square 32-40, first bloom 55-60), not the FAO stages: cotton blooms before effective full cover. TTU/TAWC: first square to first flower sets the number of fruit; EBN-015: water before squaring and before the first white bloom. Too much early water makes rank growth (AgriLife 2026).",
     "src": ["texasetGG", "tawc", "ebn015", "agrilife2026"]},
    {"name": "First bloom to peak bloom (first 4-5 weeks of flowering)", "from": 57, "to": 90, "rank": 1,
     "why": "From TexasET days: first bloom 55-60 to the end of max bloom (70-90); this runs from mid development into the first 10 days of FAO's mid-season (day 80). TTU/TAWC: first flower through the fourth week of flowering sets boll number; NRCS: first blossom through boll maturing, and any stress stops blossom and boll set for at least 15 days; FAO-33 Ky 0.5 at flowering vs 0.2 vegetative.",
     "src": ["neh652", "tawc", "texasetGG", "fao66"]},
    {"name": "Boll fill to first open boll", "from": 90, "to": 115, "rank": 2,
     "why": "From TexasET days: end of max bloom (90) to first open boll (105-115), Kc still 1.10. NRCS: critical through the boll maturing stage; AgriLife 2026: mid- to late-season water has the larger effect on yield.",
     "src": ["neh652", "texasetGG", "agrilife2026"]}],
  "season": None,
  "texaset": cot_tx[0], "texasetStages": cot_tx[1],
  "texasetNote": TXNOTE + " Early values are low (0.07 at seeding, 0.22 at first square), well under FAO's Kc ini 0.35; the TexasET season ends at picking, 140-150 days, shorter than FAO's 180-day Texas row.",
  "src": ["fao56t11", "fao56t12", "fao56t22", "fao56t24", "pyfao56", "neh652", "texasetGG"]}

C["wheat"] = {
  "name": "Wheat (winter, grain)", "fao": "Winter Wheat - with non-frozen soils",
  "kc": [0.7, 1.15, 0.25], "kcPub": "0.4 frozen soils / 0.7 non-frozen soils; 1.15; 0.25-0.4",
  "kcWhy": "Kc ini 0.7: Table 12's row for non-frozen soils (most of Texas; the 0.4 row is for frozen soils, an option for the northern Panhandle). Kc end 0.25: machine harvest (Table 12 note 10: the higher value is for hand-harvested crops).",
  "stages": [30, 140, 40, 30], "plant": "Oct",
  "stageRow": "Winter Wheat, November, Mediterranean: 30/140/40/30, 240 d, applied to a mid-October Texas planting",
  "hmax": 1, "zr": [0.15, 1.5], "zrMax": [1.5, 1.8], "p": 0.55, "ky": 1.05,
  "critical": [
    {"name": "Jointing to boot (the head forms)", "from": 140, "to": 170, "rank": 2,
     "why": "Derived: the last 30 days of the development stage (about early March to early April from a 15 Oct planting). AgriLife ESC-048 calendars put jointing to flag leaf (Feekes 6-8) in February-March and boot (Feekes 10) in April; NRCS lists early head development. Colorado State: avoid early-spring irrigation if the profile was filled in the fall.",
     "src": ["esc048", "neh652", "csu0556"]},
    {"name": "Boot, heading and flowering", "from": 170, "to": 200, "rank": 1,
     "why": "Derived: the first 30 days of the mid-season (FAO: full cover about the start of flowering); with a 15 Oct planting, about 3 April to 3 May, matching ESC-048's boot (Feekes 10) in April and flowering (10.5.1) in late April-May. Colorado State: boot to heading is the most critical stage; NRCS: boot and bloom; FAO-33 Ky 0.6 at flowering, the highest of wheat's stages.",
     "src": ["csu0556", "neh652", "esc048", "fao66"]},
    {"name": "Grain fill (milk to soft dough)", "from": 200, "to": 225, "rank": 2,
     "why": "Derived: the last 10 days of the mid-season and the first half of the late season. NRCS: milk stage and early ripening; FAO-33 Ky 0.5 at yield formation; Colorado State: water at boot-heading pays more than at grain fill.",
     "src": ["neh652", "fao66", "csu0556"]}],
  "season": {"plant": "10-15", "harvest": "06-12", "region": "Texas (Rolling Plains, High Plains, central)",
    "why": "Proposal. AgriLife ESC-048 shows optimum planting for grain from October into early December and grain harvest in May (Rolling Plains) to June (High Plains); 15 Oct + 240 days = 12 June. FAO-56 Table 11 note 2: winter wheat stages lengthen in frozen climates with days of no growth (dormancy); fall planting can be presumed when the 10-day mean air temperature falls to 17 C or on 1 December, whichever comes first. Texas winters are mild, so the slow winter growth is kept inside FAO's long (140-day) development stage of the mild-winter Mediterranean row instead of Idaho's 160-day initial stage (a 335-day season, October planting). For a late (November-December) planting in central or south Texas, shorten the development stage; for the northern Panhandle, the frozen-soil Kc ini 0.4 and FAO-56 ch. 11 (Kc about 0.4 in frozen periods) apply.",
    "src": ["esc048", "fao56t11", "fao56ch11"]},
  "texaset": None,
  "texasetByStage": [["Seeded", 0.35], ["Emerged", 0.50], ["Tiller", 0.50], ["Tiller", 0.45], ["Tiller", 0.90], ["Tiller", 1.00],
    ["Stem elongation", 1.25], ["1st node", 1.30], ["2nd node", 1.30], ["Flag", 1.35], ["Heading", 1.35], ["Flower", 1.40],
    ["Flower", 1.30], ["Flower", 1.20], ["Grain development", 1.15], ["Milk", 1.10], ["Soft dough", 0.90], ["Hard dough", 0.70],
    ["Physiological maturity", 0.00], ["Harvest", 0.00]],
  "texasetNote": "TexasET /Static/WheatCoef lists Kc by growth stage only (no days after planting), so no curve by days is given. Peak 1.35-1.40 at flag leaf to flowering.",
  "src": ["fao56t11", "fao56t12", "fao56t22", "fao56t24", "pyfao56", "neh652", "esc048"]}

# spring wheat (added 2026-12-07; FAO-56 Tables 11, 12, 22 and 24 read that day at the fao56t11/t12/t22/t24 links, NEH
# 652 Table 3-1 at the neh652 link): wheat sown in spring, durum included where it is sown in spring (ND, MT ...)
C["wheat_spring"] = {
  "name": "Spring wheat (grain)", "fao": "Spring Wheat",
  "kc": [0.3, 1.15, 0.25], "kcPub": "0.3 (small grains group) / 1.15 / 0.25-0.4",
  "kcWhy": "Kc ini 0.3: Table 12's small grains group (pyfao56). Kc end 0.25: machine harvest (Table 12 note 10: the higher value is for hand-harvested crops), as for winter wheat.",
  "stages": [20, 25, 60, 30], "plant": "Apr",
  "stageRow": "Barley/Oats/Wheat, March/April, 35-45 degrees latitude: 20/25/60/30, 135 d (Table 11's row for spring sowing in the temperate north; the spring wheat states lie at about 42-49 degrees N and plant from April into May, so the season there can run shorter: check it against the local guide, or revise the stage lengths)",
  "hmax": 1, "zr": [0.15, 1.0], "zrMax": [1.0, 1.5], "p": 0.55, "ky": 1.15,
  "critical": [
    {"name": "Jointing to boot (the head forms)", "from": 30, "to": 45, "rank": 2,
     "why": "Derived: the last 15 days of the development stage of FAO-56's spring row (20/25/60/30). NRCS lists early head development among small grains' critical periods.",
     "src": ["fao56t11", "neh652"]},
    {"name": "Boot, heading and flowering", "from": 45, "to": 75, "rank": 1,
     "why": "Derived: the first 30 days of the mid-season, as for winter wheat. NRCS: boot and bloom; FAO-33 Ky 0.6 at flowering, the highest of wheat's stages.",
     "src": ["neh652", "fao66", "fao56t11"]},
    {"name": "Grain fill (milk to soft dough)", "from": 75, "to": 115, "rank": 2,
     "why": "Derived: the rest of the mid-season and the first third of the late season. NRCS: milk stage and early ripening; FAO-33 Ky 0.5 at yield formation.",
     "src": ["neh652", "fao66", "fao56t11"]}],
  "season": None,
  "texaset": None,
  "regional": True,
  "regionalWhy": "Listed under Other crops only in the states whose county lists, guide or windows carry it (the spring wheat states); a county that grows it or a soil the survey rates for it lists it anywhere.",
  "src": ["fao56t11", "fao56t12", "fao56t22", "fao56t24", "pyfao56", "neh652"]}

C["peanut"] = {
  "name": "Peanut", "fao": "Groundnut (Peanut)",
  "kc": [0.4, 1.15, 0.60], "kcPub": "0.4 (legumes group) / 1.15 / 0.60",
  "stages": [35, 45, 35, 25], "plant": "May",
  "stageRow": "Groundnut, May/June, Mediterranean: 35/45/35/25, 140 d (Table 11 has no US peanut row)",
  "hmax": 0.4, "zr": [0.2, 0.5], "zrMax": [0.5, 1.0], "p": 0.50, "ky": 0.70,
  "critical": [
    {"name": "Bloom and early pegging", "from": 35, "to": 55, "rank": 2,
     "why": "Derived: from the start of the development stage to day 55. UGA (2025): water demand rises through blooming and pegging, about 0.2 in/day for about 20 days, before peak use near 55 days after planting; TTU/TAWC: dry surface soil at pegging cuts pod number; FAO-33 Ky 0.8 at flowering.",
     "src": ["uga2025", "tawc", "fao66"]},
    {"name": "Pegging, pod set and pod fill", "from": 55, "to": 100, "rank": 1,
     "why": "UGA's published days (Georgia, early-mid May planting): peak water use from about 55 days, high until about 95-100 days, 'critical to proper pod fill'; this is the second half of FAO's development stage and most of its mid-season (80-115) in the row used. TTU/TAWC: stress at pod fill cuts kernel number and size. NRCS: peanuts are critical the full season; FAO-33 Ky 0.6 at yield formation.",
     "src": ["uga2025", "tawc", "neh652", "fao66"]}],
  "season": None,
  "texaset": None,
  "texasetByStage": [["Seeded", 0.07], ["Emerged", 0.22], ["Begin flower", 0.70], ["Begin pegging", 1.00], ["Begin pod", 1.10],
    ["Max node", 1.10], ["Full pod", 1.00], ["Begin seed", 0.44], ["Full seed", 0.22], ["Begin mature", 0.10], ["Harvest", 0.00]],
  "texasetNote": "TexasET /Static/PeanutCoef lists Kc by growth stage only (no days after planting), so no curve by days is given.",
  "src": ["fao56t11", "fao56t12", "fao56t22", "fao56t24", "pyfao56", "neh652", "uga2025"]}

C["soybean"] = {
  "name": "Soybean", "fao": "Soybeans",
  "kc": [0.4, 1.15, 0.50], "kcPub": "0.4 (legumes group) / 1.15 / 0.50",
  "kcWhy": "Kc ini 0.4: Table 12 gives soybeans no own Kc ini, so the legumes group value applies; pyfao56 encodes 0.5 here, which does not match the FAO text.",
  "stages": [20, 35, 60, 25], "plant": "May",
  "stageRow": "Soybeans, May, Central USA: 20/30-35/60/25, 140 d (35 used: the 140-day total)",
  "hmax": 0.75, "hmaxPub": "0.5-1.0", "zr": [0.2, 0.6], "zrMax": [0.6, 1.3], "p": 0.50, "ky": 0.85,
  "critical": [
    {"name": "Flowering (R1-R2)", "from": 55, "to": 70, "rank": 2,
     "why": "Derived: FAO-56 puts effective full cover at about the start of flowering, so R1 is about day 55; the first 15 days of mid-season. Nebraska G1367: water at flowering raises seed number but must be followed by water at seed fill; on deep soils irrigation can wait until R2-R3. FAO-33 Ky 0.8 at flowering.",
     "src": ["fao56ch5", "unlG1367", "fao66"]},
    {"name": "Pod set and seed fill (R3-R6)", "from": 70, "to": 115, "rank": 1,
     "why": "Derived: the rest of the mid-season, to the start of maturity (R7, the late stage). Nebraska G1367: the most important times are pod development (R3-R4) and seed fill (R5-R6); NRCS: flowering and fruiting; FAO-33 Ky 1.0 at yield formation, the highest.",
     "src": ["unlG1367", "neh652", "fao66"]}],
  "season": None,
  "texaset": None,
  "texasetByStage": [["Seeded", 0.38], ["Emerged", 0.55], ["V2", 0.60], ["V3", 0.68], ["V4", 0.70], ["V5", 0.80], ["V6", 0.84],
    ["V10", 0.90], ["V12", 0.95], ["R2", 1.04], ["R3", 1.11], ["R4", 1.13], ["R5", 1.16], ["R6", 1.00],
    ["Physiological maturity", 0.38], ["Harvest", 0.00]],
  "texasetNote": "TexasET /Static/SoybeanCoef lists Kc by growth stage only (no days after planting), so no curve by days is given.",
  "src": ["fao56t11", "fao56t12", "fao56t22", "fao56t24", "pyfao56", "neh652", "unlG1367"]}

C["rice"] = {
  "name": "Rice (paddy)", "fao": "Rice",
  "kc": [1.05, 1.20, 0.75], "kcPub": "1.05 / 1.20 / 0.90-0.60",
  "kcWhy": "Kc end 0.75 = pyfao56's middle of the published 0.90-0.60.",
  "stages": [30, 30, 60, 30], "plant": "May",
  "stageRow": "Rice, Dec; May, Tropics; Mediterranean: 30/30/60/30, 150 d (Table 11 has no US rice row)",
  "hmax": 1, "zr": [0.15, 0.5], "zrMax": [0.5, 1.0], "p": 0.20, "pNote": "fraction of saturation (Table 22 note 4)", "ky": None,
  "critical": [
    {"name": "Panicle initiation to grain fill: keep the field flooded", "from": 60, "to": 120, "rank": 1,
     "why": "Derived: the mid-season stage. Arkansas MP192 Table 10-11: keep a full flood from 5 days before to 7 days after panicle initiation (green ring), 'sensitive to water stress during this growth stage', and from 3 days before 50% heading to 25 days after (long grain; 35 days medium grain). No FAO-33 Ky for rice; NRCS Table 3-1 does not list rice. Water use only: the flood itself is not modelled.",
     "src": ["arkMP192"]}],
  "season": None, "texaset": None,
  "src": ["fao56t11", "fao56t12", "fao56t22", "pyfao56", "arkMP192"]}

C["sunflower"] = {
  "name": "Sunflower", "fao": "Sunflower",
  "kc": [0.35, 1.15, 0.35], "kcPub": "0.35 (oil crops group) / 1.0-1.15 / 0.35",
  "kcWhy": "Kc mid 1.15: Table 12 note 9 says the lower values are for rainfed crops with less dense stands, so the upper value fits an irrigated crop (pyfao56 encodes 1.10).",
  "stages": [25, 35, 45, 25], "plant": "Apr",
  "stageRow": "Sunflower, April/May, Mediterranean; California: 25/35/45/25, 130 d",
  "hmax": 2.0, "zr": [0.2, 0.8], "zrMax": [0.8, 1.5], "p": 0.45, "ky": 0.95,
  "critical": [
    {"name": "Bud to the end of flowering (R-3 to R-5)", "from": 45, "to": 75, "rank": 1,
     "why": "Derived: the last 15 days of the development stage and the first 15 of mid-season (FAO: full cover about the start of flowering, day 60). K-State MF2384: yield is most sensitive 'just before flowering through seed development'; irrigating R-1 to R-5 gave yields like full water, and ending irrigation by R-3 cut yield. FAO-33 Ky 1.0 at flowering vs 0.4 vegetative.",
     "src": ["ksuMF2384", "neh652", "fao66"]},
    {"name": "Seed fill (R-6 to R-7)", "from": 75, "to": 105, "rank": 2,
     "why": "Derived: the rest of the mid-season. NRCS: flowering to seed development; FAO-33 Ky 0.8 at yield formation.",
     "src": ["neh652", "fao66", "ksuMF2384"]}],
  "season": None, "texaset": None,
  "src": ["fao56t11", "fao56t12", "fao56t22", "fao56t24", "pyfao56", "neh652", "ksuMF2384"]}

# potato (added 2026-12-07; FAO-56 Tables 11, 12, 22 and 24 read that day at the fao56t11/t12/t22/t24 links and in
# pyfao56, NEH 652 Tables 3-1 and 3-3 at the neh652 link, FAO-66 Table 2 at the fao66 link): Irish potatoes
C["potato"] = {
  "name": "Potato", "fao": "Potato",
  "kc": [0.5, 1.15, 0.75], "kcPub": "0.5 (roots and tubers group) / 1.15 / 0.75 (about 0.40 for long-season potatoes with vine kill)",
  "kcWhy": "Kc ini 0.5: Table 12's roots and tubers group (pyfao56). Kc end 0.75 as printed; Table 12 note 4: about 0.40 for long-season potatoes whose vines are killed before harvest.",
  "stages": [45, 30, 70, 20], "plant": "Apr",
  "stageRow": "Potato, Apr/May, Idaho, USA: 45/30/70/20, 165 d (Table 11's only US row for spring planting; its other US row, the California desert planted in December, runs 30/35/50/25, 140 d, and early varieties are shorter: check it against the local guide, or revise the stage lengths)",
  "hmax": 0.6, "zr": [0.15, 0.4], "zrMax": [0.4, 0.6], "p": 0.35, "ky": 1.1,
  "critical": [
    {"name": "Tuber initiation (about the start of flowering)", "from": 45, "to": 75, "rank": 2,
     "why": "Derived: the development stage of FAO-56's Idaho row (45/30/70/20), when the stolon tips swell into tubers. NRCS NEH 652 Table 3-1: potatoes are critical from flowering and tuber formation to harvest, sensitive to irrigation scheduling (keep depletion to 30-35% of the available water), and low-quality tubers result from moisture stress while the tubers form and grow; Table 3-3: 35% allowed depletion through the season, 50% at the end.",
     "src": ["fao56t11", "neh652"]},
    {"name": "Tuber bulking", "from": 75, "to": 145, "rank": 1,
     "why": "Derived: the mid-season stage, when the tubers fill. NRCS NEH 652: critical to harvest; FAO-66 Table 2 (FAO-33): Ky 0.70 for a water deficit in the mid-season and 1.10 over the whole season (Table 24), 0.20 in the late season.",
     "src": ["neh652", "fao66", "fao56t24", "fao56t11"]}],
  "season": None, "texaset": None,
  "regional": True,
  "regionalWhy": "Listed under Other crops only in the states whose county lists, guide or windows carry it; a county that grows it or a soil the survey rates for it lists it anywhere.",
  # Texas (2026-12-07): the Idaho row's 165 days gave a High Plains crop about 42 in of water where AgriLife gives 26.7 in
  # (Roberts) and a harvest 100-120 days after planting (Masabni); FAO-56 Table 11's (semi-)arid row, planted Jan/Nov,
  # 25/30/30-45/30 days (115/130 d), its shorter length (115 d) within AgriLife's 100-120. The critical stages follow the
  # same rule as the Idaho row's: tuber initiation the development stage, bulking the mid-season.
  "byState": {"TX": {
    "stages": [25, 30, 30, 30], "plant": "Jan",
    "stageRow": "Potato, Jan/Nov, (semi-)arid climate: 25/30/30/30, 115 d (FAO-56 Table 11, the shorter of its 115 and 130 days; Texas A&M AgriLife: harvest 100-120 days after planting; FAO's Idaho row, 165 d, is too long for Texas)",
    "critical": [
      {"name": "Tuber initiation (about the start of flowering)", "from": 25, "to": 55, "rank": 2,
       "why": "Derived: the development stage of FAO-56's (semi-)arid row (25/30/30/30), when the stolon tips swell into tubers; Texas A&M AgriLife (Roberts): tuberization is best at night temperatures near 54 F, and fewer tubers set when days pass 90 F. NRCS NEH 652 Table 3-1: potatoes are critical from flowering and tuber formation to harvest (keep depletion to 30-35% of the available water).",
       "src": ["fao56t11", "robertsPotato", "neh652"]},
      {"name": "Tuber bulking", "from": 55, "to": 85, "rank": 1,
       "why": "Derived: the mid-season stage, when the tubers fill. Texas A&M AgriLife (Roberts): moisture stress while the tubers enlarge lowers the yield of premium-size tubers; NRCS NEH 652: critical to harvest; FAO-66 Table 2 (FAO-33): Ky 0.70 for a water deficit in the mid-season.",
       "src": ["robertsPotato", "neh652", "fao66", "fao56t11"]}],
    "src": ["fao56t11", "agrilifePotato", "robertsPotato", "fao56t12", "fao56t22", "fao56t24", "pyfao56", "neh652", "fao66"]}},
  "src": ["fao56t11", "fao56t12", "fao56t22", "fao56t24", "pyfao56", "neh652", "fao66"]}

C["alfalfa"] = {
  "name": "Alfalfa (hay)", "fao": "Alfalfa Hay - averaged cutting effects",
  "kc": [0.40, 0.95, 0.90], "kcPub": "averaged cuttings 0.40 / 0.95 / 0.90; individual cutting periods 0.40 / 1.20 / 1.15",
  "kcWhy": "Averaged cutting effects (Table 12 note 13: one Kc mid for the whole season, from first full cover to the last late period). FAO's text says the averaged full-season Kc mid for alfalfa is 1.05 while Table 12 prints 0.95 (an inconsistency in FAO-56; 0.95 used, as pyfao56). For cut-by-cut curves: 0.40 just after cutting, 1.20 at full cover, 1.15 just before cutting (note 14).",
  "kcCut": [0.40, 1.20, 1.15],
  "stages": [10, 30, 205, 10], "plant": "03-11",
  "stageRow": "Alfalfa, total season: 10/30/var./var. (last -4 C in spring to first -4 C in fall); mid and late set for central Texas",
  "hmax": 0.7, "zr": [1.0, 1.0], "zrMax": [1.0, 2.0], "p": 0.55, "ky": 1.1,
  "critical": [
    {"name": "Regrowth after each cutting", "from": None, "to": None, "afterCut": [0, 12], "rank": 1,
     "why": "Days after each cutting, not after planting. K-State MF2868: rapid regrowth depends on adequate soil water, full water use returns about 10-12 days after cutting, and the root zone should be refilled as soon after harvest as conditions allow; NRCS: just after cutting for hay; FAO-33 Ky 1.1 (any stress cuts yield). The app should mark these days after each cutting date (season.cutEvery).",
     "src": ["ksuMF2868", "neh652", "fao56t24"]},
    {"name": "Seedling stage (new stands)", "from": None, "to": None, "afterSeeding": [0, 40], "rank": 2,
     "why": "New stands only. NRCS: at seedling stage for new seedlings; K-State MF2868: the seedling stage is sensitive (small seeds, small reserves). Derived span: FAO's initial plus development stages (10 + 30 days).",
     "src": ["neh652", "ksuMF2868", "fao56t11"]}],
  "criticalWords": "Keep water up right after each cutting (the first 10-12 days of regrowth) and for new seedlings; alfalfa has no single critical stage (K-State MF2868).",
  "season": {"region": "central Texas (Waco)", "greenup": "03-11", "firstCut": "05-10", "lastCut": "10-24", "end": "11-21",
    "cutEvery": [28, 35],
    "why": "FAO-56 Table 11: alfalfa's season runs from the last -4 C in spring to the first -4 C in fall. Defaults use Waco's average last (11 Mar) and first (21 Nov) freeze (NWS), the nearer 0 C dates, so the season is slightly short; AgriLife: growth begins in March and runs until short days and cold or drought dormancy; K-State: from a 50 F mean temperature to a hard freeze. Cutting every 28-35 days with a four-week recovery period before winter (AgriLife Forage species for Texas): last cut about 4 weeks before 21 Nov. First cut derived from FAO's first cutting cycle (California, 60 days). Mid and late stages: late = 10 days (Table 11, Idaho other cutting cycles), mid = the rest of the 255 days.",
    "src": ["fao56t11", "nwsWacoFreeze", "txForage", "ksuMF2868"]},
  "texaset": None,
  "src": ["fao56t11", "fao56t12", "fao56t22", "fao56t24", "pyfao56", "neh652", "ksuMF2868", "txForage"]}

C["bermuda"] = {
  "name": "Bermudagrass hay (other hay)", "fao": "Bermuda hay - averaged cutting effects",
  "kc": [0.55, 1.00, 0.85], "kcPub": "averaged cuttings 0.55 / 1.00 / 0.85; spring crop for seed 0.35 / 0.90 / 0.65",
  "kcWhy": "Averaged cutting effects (Table 12 note 13); FAO-56 gives no per-cutting Kc for bermuda.",
  "stages": [54, 15, 151, 35], "plant": "03-11",
  "stageRow": "Bermuda for hay (several cuttings), California desert: 10/15/75/35, 135 d; dev and late kept, ini and mid set for central Texas",
  "hmax": 0.35, "zr": [1.0, 1.0], "zrMax": [1.0, 1.5], "p": 0.55, "ky": None,
  "critical": [
    {"name": "Regrowth after each cutting", "from": None, "to": None, "afterCut": [0, 14], "rank": 1,
     "why": "Days after each cutting. Derived by analogy with alfalfa (K-State MF2868, NRCS) and Texas practice of following each cutting with fertilizer and irrigation (AgriLife Today 2023); the 14 days are the first half of a 28-day regrowth cycle (a choice). Hay quality falls with age: crude protein 18.5% at 3-week and 15.4% at 5-week cuttings vs 13.3% at 6 weeks (B-6035 Table 6). No FAO-33 Ky for bermudagrass.",
     "src": ["agrilifeToday2023", "b6035", "ksuMF2868"]}],
  "criticalWords": "Water right after each cutting so the regrowth starts fast; most growth (and water use) is when nights stay above 60 F.",
  "season": {"region": "central Texas (Waco)", "greenup": "03-11", "active": "05-04", "activeEnd": "10-04", "lastCut": "10-04", "end": "11-21",
    "cutEvery": [21, 35],
    "why": "Green-up after the last average frost (B-6035: burn about a week before the last average frost, before green-up): Waco 11 Mar (NWS). Growth starts in earnest when nights stay above 60 F (AgriLife Today 2023): Waco's normal low passes 60 F about 4 May and falls below it about 4 Oct (1991-2020 monthly normal lows 54.6 F Apr, 63.3 F May, 66.7 F Sep, 56.2 F Oct, interpolated between mid-months). Dormancy at the first freeze, Waco 21 Nov (NWS). Stages: initial from green-up to 4 May (54 d, Kc 0.55), then FAO's 15-day development and 35-day late stage (late ends at the first freeze), mid-season the rest (151 d). Cut every 3-5 weeks (B-6035 Table 6, Stichler & Bade: 4-week hay has about twice the protein of 6-week); last cut when growth slows in early October (derived).",
    "src": ["b6035", "hiQualHay", "agrilifeToday2023", "nwsWacoFreeze", "nwsWacoNormals", "fao56t11"]},
  "texaset": None,
  "src": ["fao56t11", "fao56t12", "fao56t22", "pyfao56", "b6035", "agrilifeToday2023", "nwsWacoFreeze"]}

for k, c0 in C.items():
  # a crop's own rows for a state (byState) are checked as the crop itself; the app lays them over the crop's row
  for c in [c0] + [dict(c0, **o) for o in (c0.get("byState") or {}).values()]:
    s = c["stages"]
    assert len(s) == 4 and all(isinstance(x, int) for x in s), k
    for x in c["critical"]:
        for i in x["src"]: assert i in R, (k, i)
        if x["from"] is not None: assert 0 <= x["from"] < x["to"] <= sum(s), (k, x["name"])
    for i in c["src"]: assert i in R, (k, i)
    if c.get("season"):
        for i in c["season"]["src"]: assert i in R, (k, i)
    assert [x["name"] for x in c["critical"]] == [x["name"] for x in c0["critical"]], k  # a revision names a critical stage by its name
assert C["alfalfa"]["stages"] == [10, 30, 205, 10] and sum(C["alfalfa"]["stages"]) == 255
assert sum(C["bermuda"]["stages"]) == 255

out = {
  "about": "FAO-56 single crop coefficient table for the Field Plan tab (built 2026-12-02). kc = [Kc ini, Kc mid, Kc end] from FAO-56 Table 12 (sub-humid, RHmin 45%, u2 2 m/s; apply Eq. 62 to Kc mid and to Kc end when >= 0.45); stages = [initial, development, mid-season, late] days from FAO-56 Table 11 (row in stageRow); hmax m (Table 12); zr = [initial, maximum] root depth m (initial 0.15-0.20 m per FAO-56 Annex 8; maximum = the smaller Table 22 value, which FAO suggests for irrigation scheduling; zrMax = the published range, the larger value for rainfed or stress modelling); p = Table 22 depletion fraction at ETc 5 mm/d (p + 0.04(5 - ETc), 0.1-0.8); ky = seasonal yield response (FAO-56 Table 24 / FAO-66 Table 1, from FAO-33). critical: days after planting [from, to], rank 1 = most sensitive; hay windows count from each cutting (afterCut) and have from/to null. texaset: TexasET Kc by days after planting [[dap, kc]] (alternative curve), where published with days. Ranges: pyfao56's encoding unless an FAO note says which end applies (see kcWhy). regional: true = a crop listed under Other crops only where the state's files carry it (regionalWhy). byState: {ST: {...}} = a crop's own row for one state (stages, plant, stageRow, critical, src), laid over its row for a place in that state. FAO-56 is (c) FAO 1998, cited for non-commercial use.",
  "refs": R,
  "crops": C,
}

txt = json.dumps(out, indent=2, ensure_ascii=False)
# put short arrays (numbers or strings, no objects) on one line
def collapse(m):
    inner = m.group(1)
    items = [x.strip() for x in inner.split("\n") if x.strip()]
    one = "[" + " ".join(items) + "]"
    return one if len(one) <= 160 else m.group(0)
txt = re.sub(r"\[\n((?:\s*(?:-?[\d.]+|\"[^\"\n]*\"|null),?\n)+?)\s*\]", collapse, txt)
# texaset pairs: collapse arrays of [a, b] lists
txt = re.sub(r"\[\n((?:\s*\[[^\[\]\n]*\],?\n)+?)\s*\]", lambda m: "[" + " ".join(x.strip() for x in m.group(1).split("\n") if x.strip()) + "]", txt)
json.loads(txt)
open(sys.argv[1], "w", encoding="utf-8", newline="\n").write(txt + "\n")
print(len(txt), "chars")
