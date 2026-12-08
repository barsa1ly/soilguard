"""Build data/fieldplan/TX/n_guidance.json: Texas A&M AgriLife guidance the Field plan needs beyond the soil lab's rate
tables (nitrate credits by depth, irrigation-water nitrate, legume credits, N timing by crop, placement, tillage, zinc,
iron, lime, peanut calcium, NRCS Texas 590 rules), typed in from the documents listed in refs (each opened
2026-12-02, the potato documents 2026-12-07 as drafted in tools/fieldplan_states/potato/tx_draft.md; Kansas State items
marked nonTexas). Usage: python -I tools/build_n_guidance.py data/fieldplan/TX/n_guidance.json"""
import json, sys

B = "https://soiltesting.tamu.edu/soiltesting/wp-content/uploads/sites/13/2023/05/"
refs = {
 "swftl_idx": ["Laboratory Nutrient Recommendations (index of N, P, K tables), Soil, Water and Forage Testing Laboratory (SWFTL), Texas A&M AgriLife Extension, web page (tables updated 3-30-2012)", "https://soiltesting.tamu.edu/laboratory-nutrient-recommendations/"],
 "swftl_methods": ["Laboratory Methods, SWFTL, Texas A&M AgriLife Extension, web page dated 9/2012 (notes the 2025 boron change)", "https://soiltesting.tamu.edu/laboratory-methods/"],
 "swftl_rowN": ["Nitrogen Soil Fertility Recommendations for Texas Grain and Row Crops, with 'Additional comments which may appear on soil test reports' pages, SWFTL, updated 3-30-2012", B + "rowN.pdf"],
 "swftl_forageN": ["Nitrogen Soil Fertility Recommendations for Forage Crops, with 'Additional comments' pages, SWFTL, updated 3-30-2012", B + "forageN.pdf"],
 "swftl_oilN": ["Nitrogen Soil Fertility Recommendations for Oil Crops, with 'Additional comments' page, SWFTL, updated 3-30-2012", B + "oilN.pdf"],
 "swftl_rowP": ["Phosphorus Soil Fertility Recommendations for Texas Grain and Row Crops (Mehlich III by ICP only), SWFTL, updated 3-30-2012", B + "rowP.pdf"],
 "scs2009": ["Nitrogen Management in Cotton, SCS-2009-1 (the file name says SCS-2009-2) (Lemon, Boman, McFarland, Bean, Provin, Hons), Texas AgriLife Extension, 2009", "https://cotton.tamu.edu/wp-content/uploads/sites/27/legacy-files/Fertility/Nitrogen%20Management%20in%20Cotton%20SCS-2009-2.pdf"],
 "s16_05": ["Nitrogen Fertilization Considerations for High Plains Cotton, Crop Production Guide Series S16-6/05 (Boman, Bronson), Texas Cooperative Extension, Lubbock, June 20, 2005", "https://cotton.tamu.edu/wp-content/uploads/sites/27/legacy-files/Fertility/NitrogenFertility.pdf"],
 "hpcalc": ["High Plains Fertility Nitrogen Calculator (cotton) (Bronson), Texas A&M AgriLife Lubbock, undated web page", "https://lubbock.tamu.edu/programs/crops/cotton/fertility/high-plains-fertility-nitrogen-calculator/"],
 "wheat2023": ["Nitrogen and Texas Wheat Grain Production--Topdress N Timing is Critical: Twelve Common Grower Questions (Trostle, Mowrer), Texas A&M AgriLife Extension, February 2023", "https://legacy.research.agrilife.org/wp-content/uploads/sites/3/2023/02/TopDress-N-Tips-for-Wheat-2023-Trostle-Mowrer-Final.pdf"],
 "e619": ["Nitrates in Irrigation Water: An Asset for Crop Production, E-619 (10/12) (DeLaune, Trostle), Texas AgriLife Extension Service, 2012", "https://varietytesting.tamu.edu/wp-content/uploads/sites/17/legacy-files/wheat/docs/fertility/Nitrates%20in%20Irrigation%20Water%20TX%20AgriLife%20E-619.pdf"],
 "uscp2013": ["South & Central Texas Production Handbook (grain sorghum), Fertilization chapter pp. 68-86, United Sorghum Checkoff Program, 2013 (AgriLife authors incl. Trostle, Fromme)", "https://legacy.research.agrilife.org/wp-content/uploads/sites/8/2020/12/2013_10SouthCentralTexasGuide.pdf"],
 "b6048": ["Irrigated and Dryland Grain Sorghum Production, South and Southwest Texas, B-6048 (Stichler, McFarland, Coffman), Texas Agricultural Extension Service, c. 1997", "https://legacy.research.agrilife.org/wp-content/uploads/sites/8/2020/12/PUB_Irrigated-and-Dryland-Grain-Sorghum-Production.pdf"],
 "sorg_hp2026": ["Agronomic Management to Optimize Texas High Plains Grain Sorghum Production, SCSC-2026-09 (Bell, Trostle, Schnell, Heflin), Texas A&M AgriLife Extension, 2026", "https://agrilifeextension.tamu.edu/wp-content/uploads/2026/06/Agronomic-Management-for-Texas-High-Plains-Sorghum-SCSC-2026-09_.pdf"],
 "b6053": ["Crop Nutrient Needs in South and Southwest Texas, B-6053 (04-01) (Stichler, McFarland), Texas Agricultural Extension Service, 2001", "https://varietytesting.tamu.edu/wp-content/uploads/sites/17/legacy-files/wheat/docs/fertility/Crop%20Nutrient%20Needs%20in%20South%20and%20Southwest%20Texas.pdf"],
 "ninecons": ["Nine Considerations to Guide 2022 Fertilizer Decisions in Summer Crops (Trostle, Mowrer, Schnell), Texas Row Crops Newsletter, Texas A&M AgriLife Extension, May 3, 2022", "https://agrilife.org/texasrowcrops/?p=2274"],
 "stp1": ["Soil Testing Principles--Part 1 of 7 (Trostle), Texas Row Crops Newsletter, Texas A&M AgriLife Extension, March 2023 (read through the site's WordPress API)", "https://agrilife.org/texasrowcrops/wp-json/wp/v2/posts/2309"],
 "stp3": ["Soil Testing Principles--Part 3 (Trostle), Texas Row Crops Newsletter, Texas A&M AgriLife Extension, Aug. 15, 2023", "https://agrilife.org/texasrowcrops/2023/08/15/soil-testing-principles-part-3/"],
 "stp4": ["Soil Testing Principles--Part IV (Trostle), Texas Row Crops Newsletter, Texas A&M AgriLife Extension, Dec. 11, 2023 (read through the site's WordPress API)", "https://agrilife.org/texasrowcrops/wp-json/wp/v2/posts/2428"],
 "rice2014": ["2014 Texas Rice Production Guidelines, B-6131 (1/14), Nitrogen Management pp. 21-23 and Table 12a (Dou, Tarpley, McCauley), Texas A&M AgriLife Research and Extension, Beaumont", "https://varietytesting.tamu.edu/wp-content/uploads/sites/17/legacy-files/rice/varietyfiles/2014_Rice_Production_Guidelines.pdf"],
 "b1514": ["Texas Peanut Production Guide, B-1514 (04-01), Texas Agricultural Extension Service, 2001", "https://legacy.research.agrilife.org/wp-content/uploads/sites/3/2011/10/PeanutProdGuide2001_9.pdf"],
 "pnt2023": ["Quick Fertilizer Guide for Texas Peanuts, SCSC-2023-03 (Kimura, Whitney, DeLaune, Lewis, Cason), Texas A&M AgriLife Extension, 2023", "https://varietytesting.tamu.edu/wp-content/uploads/sites/17/2023-Peanut-fertilizer-guide.pdf"],
 "l5158": ["Producing Early-Maturity (Group IV) Soybeans on the Texas Gulf Coast, L-5158 (Klosterboer, Miller, Livingston), Texas Agricultural Extension Service, undated (c. mid-1990s)", "https://legacy.research.agrilife.org/wp-content/uploads/sites/8/2020/12/PUB_soybean_Producing-Early-Maturity-Soybeans-on-Texas-Gulf-Coast.pdf"],
 "scs1998_22": ["Quick Guide for Soybean Production in the Texas Panhandle and South Plains, SCS-1998-22 (Bean, Miller), Texas Agricultural Extension Service, 1998", "https://legacy.research.agrilife.org/wp-content/uploads/sites/3/2011/10/soybeanprodguide_5.pdf"],
 "sun_wt2025": ["West Texas Sunflower (oilseed), slide set updated June 2025 (Trostle), Texas A&M AgriLife Extension, Lubbock", "https://lubbock.tamu.edu/wp-content/uploads/sites/3/2025/06/West-Texas-Sunflower-2025-Oilseed.pdf"],
 "sun_cc2025": ["Common Concerns in West Texas Sunflower Production and Ways to Solve Them (Trostle), Texas A&M AgriLife Extension, Lubbock, updated April 2025", "https://lubbock.tamu.edu/wp-content/uploads/sites/3/2025/06/Sunflower-Common-Concerns-Texas-2025.pdf"],
 "sun_n2013": ["Essential Criteria for Conducting N Fertility Testing in Sunflower, slides (Trostle, AgriLife Lubbock; Schneekloth, Colorado State), National Sunflower Association Research Forum, Jan. 9, 2013", "https://sunflowernsa.com/uploads/20/n.testing_trostle.schneekloth_2014.pdf"],
 "mf2384": ["High Plains Sunflower Production Handbook, MF-2384 (Kansas State University with Colorado State, Nebraska, Wyoming, USDA-ARS), April 2009, p. 5 incl. Table 3. NOT a Texas source; AgriLife's sunflower guide (sun_cc2025) refers growers to it for fertility", "https://www.southeast.k-state.edu/program_areas/crop_production/sunflower/MF2384.pdf"],
 "zinc280": ["Correcting Zinc Deficiency in Grain Crops, SCSC-PU-280 (Omara, Provin), Texas A&M AgriLife Extension, October 2025, Table 1 (from Provin & Zhang 2014)", "https://mytexas.ag.tamu.edu/wp-content/uploads/2026/08/correcting-zinc-deficiency-in-grain-crops.pdf"],
 "fe2021": ["Iron (Fe) Deficiency in Texas Crops Made Worse by Wet Weather (Trostle), Texas Row Crops Newsletter, June 9, 2021 (PDF posted 2023), Table 1", "https://legacy.research.agrilife.org/wp-content/uploads/sites/3/2023/09/Iron-Deficiency-in-Texas-Crops-2023.pdf"],
 "l5155web": ["Correcting Iron Deficiencies in Grain Sorghum (L-5155), Texas A&M AgriLife Extension library page, Dec. 7, 2021 (summary only; full text not opened)", "https://agrilifeextension.tamu.edu/library/farming/correcting-iron-deficiencies-in-grain-sorghum"],
 "e536": ["Managing Crop Nutrients Through Soil, Manure and Effluent Testing, E-536 (3/12) (listed online as SCSC-PU-044) (McFarland, Provin, Feagley), Texas AgriLife Extension, 2012", "https://mytexas.ag.tamu.edu/wp-content/uploads/2026/03/managing-crop-nutrients-through-soil-manure-and-effluent-testing.pdf"],
 "scs2001_05": ["Managing Soil Acidity, SCS-2001-05 (McFarland, Haby, Redmon, Bade), Texas Cooperative Extension / Texas Agricultural Experiment Station, c. 2001, Tables 4-6", "https://forages.tamu.edu/wp-content/uploads/sites/26/legacy-files/PDF/scs2001-05.pdf"],
 "scs2013_11": ["Soil pH and Forage Production, SCS-2013-11 (Redmon, McFarland), Texas A&M AgriLife Extension, 2013, Table 1", "https://forages.tamu.edu/wp-content/uploads/sites/26/legacy-files/PDF/Soil%20pH%20and%20Forage%20Production%20(2).pdf"],
 "ff_lime2024": ["Limestone: Who, What, When, Why & How (Corriher-Olson), Forage Fax, Texas A&M AgriLife Extension, May 24, 2024", "https://foragefax.tamu.edu/limestone-who-what-when-why-how/"],
 "ff_sun2024": ["Suns Out, Fertilizer Out? (Corriher-Olson), Forage Fax, Texas A&M AgriLife Extension, March 1, 2024", "https://foragefax.tamu.edu/suns-out-fertilizer-out/"],
 "scscpu015": ["Forage Bermudagrass: Selection, Establishment and Management, SCSC-PU-015 (Stichler, Bade), Texas A&M AgriLife Extension, April 2003", "https://cdn-de.agrilife.org/extension/departments/scsc/scsc-pu-015/publications/files/forage-bermudagrass-selection-establishment-and-management-1.pdf"],
 "tx590": ["Conservation Practice Standard, Nutrient Management, Code 590, NRCS Texas, March 2021", "https://efotg.sc.egov.usda.gov/api/CPSFile/30019/590_TX_CPS_Nutrient_Management_2021"],
 "tx590app": ["Appendices to the 590 Nutrient Management Standard, TX-590-1, NRCS Texas, February 2021 (Appendix 1, 2, 5)", "https://nutrientmanagement.tamu.edu/wp-content/uploads/sites/25/legacy-files/content/tools/590_TX_GD_Nutrient_Management-Appendices_to_the_Standard_2021.pdf"],
 # potato (opened 2026-12-07)
 "swftl_vegN": ["Nitrogen Soil Fertility Recommendations for Texas Vegetable, Nut and Fruit Production, SWFTL, Texas A&M AgriLife Extension, updated 3-30-2012 (file posted 2023/05)", B + "vegN.pdf"],
 "swftl_vegP": ["Phosphorus Soil Fertility Recommendations for Texas Vegetable, Nut and Fruit Production (Mehlich III by ICP only), SWFTL, updated 3-30-2012", B + "vegP.pdf"],
 "roberts": ["Texas Potatoes (Roberts), Texas Agricultural Extension Service, web page on the AgriLife Research & Extension Center at Lubbock site (text c. 1998: it gives 1994-1996 figures and estimates for 1998; posted Oct. 13, 2011)", "https://lubbock.tamu.edu/programs/crops/vegetables/texas-potatoes/"],
 "masabni": ["Potato, crop guide (Masabni), Department of Horticulture, Texas AgriLife Extension Service, undated (file posted 2011/10)", "https://aggie-horticulture.tamu.edu/vegetable/wp-content/uploads/sites/10/2011/10/potato.pdf"],
 "eht068": ["Easy Gardening: Irish Potatoes, EHT-068 (6-14) (Masabni), Texas A&M AgriLife Extension, 2014 (home gardens; revises E-511)", "https://texaslocalproduce.tamu.edu/files/2018/07/How-to-Produce-Irish-potatoes.pdf"],
 "sanangelo2026": ["Phosphorus for Potatoes: Fertilization Strategies in West Texas (Hussain, Noland, Schwarz), Texas A&M AgriLife Research and Extension Center at San Angelo, 2026 (file posted 2026/02)", "https://sanangelo.tamu.edu/wp-content/uploads/sites/4/2026/02/PHOSPHORUS-FOR-POTATOES-Reduced-size.pdf"],
}

nitrate = {
 "ppmToLb": {"0-6": 2.0, "0-8": 2.66, "0-10": 3.33, "0-12": 4.0, "0-14": 4.66, "0-16": 5.33, "0-18": 6.0, "0-20": 6.66, "0-22": 7.33, "0-24": 8.0,
             "6-12": 2.0, "6-18": 4.0, "6-24": 6.0, "12-24": 4.0,
             "perInchOfLayer": 0.3333},
 "rule": "lb nitrate-N per acre = ppm x (thickness of the sampled layer in inches / 3). Assumes 2 million lb of soil per 6 in, the same at every depth (SCS-2009-1 Table 3, p. 6; layer values such as 6-18 in = 4 are from its worked example 3; 6-24 and 12-24 follow the same rule).",
 "credit": "Subtract all of it. Texas A&M credits 100% of the nitrate-N found to 24 in against the crop's N need (cotton, wheat, grain sorghum, and as a general rule for summer crops). For sunflower AgriLife credits all profile nitrate-N down to 36 in. The SWFTL tables assume a 0-6 in sample and take 2 lb N off per ppm.",
 "deep": {
   "creditTo24in": 1.0,
   "sunflowerCreditTo36in": 1.0,
   "howToSample": "Take a 0-6 in sample for N, P, K and the rest, plus a separate 6-24 in (or 6-12 / 6-18 in) sample for nitrate-N only, and write the depth on the form. A lab that assumes 0-6 in for a deeper sample will undercount the nitrate.",
   "swftlProfileForm": "SWFTL can give recommendations from nitrate data for any depth down to 24 in (Soil Profile N test, paired 0-6 and 6-24 in samples).",
   "src": ["scs2009", "wheat2023", "uscp2013", "ninecons", "stp4", "sun_wt2025", "sun_n2013"]
 },
 "examples": [
   {"text": "Grain sorghum, 5,000 lb/A goal, 9 ppm nitrate-N at 0-6 in: 2 x 50 - 2 x 9 = 82 lb N/A to apply.", "src": ["uscp2013"]},
   {"text": "Cotton, 6-18 in layer at 15 ppm: 15 x 4 = 60 lb N/A; with 15 ppm at 0-6 in (30 lb) the profile holds 90 lb N/A.", "src": ["scs2009"]}
 ],
 "timing": "Sample for nitrate as close to planting as possible; a soil test is a point-in-time estimate. Farmers often find 30 to 60 lb N/A in the top 24 in (2022 note); regional sampling often shows 50 lb N/A or more below 6 in (2023 note).",
 "src": ["scs2009", "wheat2023", "uscp2013", "ninecons", "stp4", "swftl_idx"],
 "where": "SCS-2009-1 pp. 3-6 and Table 3 (p. 6); wheat 2023 Question 2 (Rule 1B), p. 4-5; sorghum handbook 2013 pp. 74-76; Nine Considerations 2022, consideration 5; Soil Testing Principles Part IV; sunflower slides 2025 ('fully credit all soil profile nitrate-N down to 36 inches')."
}

irrigationWater = {
 "lbPerAcreInchPerPpm": 0.23,
 "creditShare": 1.0,
 "text": "Each 1 ppm of nitrate-N in irrigation water adds 0.23 lb N per acre with every inch applied (2.7 lb per acre-foot). Credit it 100% when the water goes on just before or during crop growth. For a pre-plant watering of 4 in or more (especially furrow), or water applied a month or more before the crop, cut the credit by half or more because the nitrate can move below shallow roots (corn, wheat, grain sorghum). Example: 10 ppm x 0.23 x 15 in = 34.5 lb N/A. If the report gives nitrate (NO3) rather than nitrate-N, multiply by 0.23 first (10 ppm NO3 = 2.3 ppm NO3-N). One test before the season is enough; levels are steady through the year. Most Texas irrigation water has 3-10 ppm nitrate-N; some has 20-50 ppm (South Plains, east of Midland-Odessa, south of San Antonio, Seymour Aquifer in the Rolling Plains).",
 "preWaterShare": 0.5,
 "preWaterNote": "E-619 says 'reduce the N credit by half or more' for pre-watering of 4 in or more or irrigation 1 month or more before cropping; 0.5 is the upper bound of that credit, not a fixed value. The High Plains cotton N calculator asks for in-season irrigation excluding pre-watering.",
 "src": ["e619", "scs2009", "wheat2023", "hpcalc"]
}

legumeCredits = [
 {"previous": "any legume (soybean, peanut, alfalfa, legume cover crop)", "lbN": None, "crops": None,
  "text": "Texas A&M AgriLife soil test recommendations do not include a previous-legume N credit (or soil type or organic matter) for any crop. Other states do. The 2013 sorghum handbook notes that 'often credits are assigned' after a legume but gives no number. NRCS Texas 590 lists legume fixation credits, cover crops and crop residues among N sources a plan must account for, but gives no values.",
  "src": ["wheat2023", "uscp2013", "tx590"]},
 {"previous": "alfalfa, stand > 80%", "lbN": [100, 140], "crops": ["sunflower"], "text": "Kansas State figure (not Texas, not a neighbouring state). AgriLife sends sunflower growers to this handbook for fertility.", "src": ["mf2384"], "nonTexas": True},
 {"previous": "alfalfa, stand 60-80%", "lbN": [60, 100], "crops": ["sunflower"], "text": "Kansas State figure (not Texas).", "src": ["mf2384"], "nonTexas": True},
 {"previous": "alfalfa, stand < 60%", "lbN": [0, 60], "crops": ["sunflower"], "text": "Kansas State figure (not Texas). Second year after alfalfa: half the first-year credit.", "src": ["mf2384"], "nonTexas": True},
 {"previous": "red clover", "lbN": [40, 80], "crops": ["sunflower"], "text": "Kansas State figure (not Texas).", "src": ["mf2384"], "nonTexas": True},
 {"previous": "sweet clover", "lbN": [80, 120], "crops": ["sunflower"], "text": "Kansas State figure (not Texas).", "src": ["mf2384"], "nonTexas": True},
 {"previous": "soybean", "lbN": [30, 60], "crops": ["sunflower"], "text": "Kansas State figure (not Texas).", "src": ["mf2384"], "nonTexas": True},
 {"previous": "peanut", "lbN": None, "crops": None, "text": "No AgriLife or Oklahoma State number could be opened.", "src": []}
]

previousCropOther = [
 {"previous": "sunflower with little or no fertilizer", "lbN": [30, 40], "sign": "add", "crops": ["irrigated cotton"],
  "text": "After an unfertilized sunflower crop, a typical irrigated cotton crop may need up to 30-40 lb N/A more than normal and up to 20 lb more P2O5; dryland cotton about 20 lb N/A more. Soil test after sunflower.", "src": ["sun_cc2025"]},
 {"previous": "high-residue crop (grain sorghum, corn) or terminated small-grain cover", "lbN": [10, 20], "sign": "add", "crops": ["rice", "cotton"],
  "text": "Residue ties up N. Rice: add 10-20 lb N/A at planting when residue has not broken down (10-15 lb when low-N residue is plowed under just before planting). Cotton: 'additional N will be required' after a terminated small-grain cover or heavy sorghum residue (no number given).", "src": ["rice2014", "scs2009"]}
]

manure = {
 "firstYearAvailability": None,
 "text": "AgriLife (E-536) gives manure and effluent nutrient contents and how to convert a lab report (manure % x 20 = lb per ton; P x 2.29 = P2O5; effluent % x 2264 = lb per acre-inch; ppm x 0.2264 = lb per acre-inch) but no first-year availability factor. Test the material before use; organic nutrients become available over a longer time. NRCS Texas 590: manure on legumes no more than SWFTL's estimated N removal; on pasture and hay land, spread at spring green-up or soon after cutting or grazing; Appendix 5 caps organic P by soil-test P and P-Index.",
 "nonTexas": "Kansas MF-2384 credits 50 lb N/A for manure applied last year and 20 lb for two years ago (sunflower).",
 "src": ["e536", "b6048", "tx590", "tx590app", "mf2384"]
}

timing = {
 "corn": [
  {"text": "When most N will go on in season, apply at least 25% of the total at planting.", "share": 0.25, "when": "at planting (minimum)", "src": ["ninecons"]},
  {"text": "Target side-dress N for about V6 (six visible leaf collars). Corn still responds to later N, but get it on by then if you can.", "share": None, "when": "V6", "src": ["ninecons"]},
  {"text": "Corn takes up little N early: for a 180 bu crop about 8% in the first 25 days, 35% from day 25 to 50, 31% from day 50 to 75 (silk), 20% in grain fill and 6% at maturity. Time N ahead of the rapid-growth period.", "share": None, "when": "days 25-75 after planting", "src": ["b6053"]}
 ],
 "sorghum": [
  {"text": "Side-dress N with knives or coulters about 20-25 days after germination (4-5 leaf), before the growing point starts forming the head (30-35 days). Later knifing prunes roots and misses that stage.", "share": None, "when": "20-25 days after germination (4-5 leaf)", "src": ["uscp2013", "b6048", "ninecons"]},
  {"text": "Under a center pivot, N can go on several times early in the season. Up to 20% may be held back until after growing point differentiation, but the last N should go on no later than boot: about 60 days after germination for full-season hybrids, 50 days for medium-maturity. About 70% of the crop's N is already in the plant at boot.", "share": 0.2, "when": "held back until after GPD; all on by boot", "src": ["uscp2013"]},
  {"text": "When most N goes on in season, put at least 25% on at planting.", "share": 0.25, "when": "at planting (minimum)", "src": ["ninecons"]},
  {"text": "Broadcast N on dry soil, ideally just before a forecast rain or a scheduled irrigation; surface N loses ammonia on moist soil, above pH 7, and in heat and wind.", "share": None, "when": None, "src": ["uscp2013", "b6048"]}
 ],
 "cotton": [
  {"text": "All N can go preplant, but splitting is generally more efficient: apply 1/3 to 1/2 preplant and side-dress the rest during squaring.", "share": [0.33, 0.5], "when": "preplant; rest at squaring", "src": ["scs2009"]},
  {"text": "Fertigation through a center pivot: about 20% of the total preplant, 50% through squaring, and the last 30% by early bloom.", "share": [0.2, 0.5, 0.3], "when": "preplant / squaring / early bloom", "src": ["scs2009"]},
  {"text": "High Plains LEPA fertigation model: 20% preplant, then about 25% near 35 days after emergence, 25% near 48 days, 15% at first white bloom (about 60 days) and 15% near 70 days; inject the total between first square and peak bloom. A 1,000-gallon tank of 32-0-0 through a 120-acre pivot gives about 30 lb N/A per dose.", "share": [0.2, 0.25, 0.25, 0.15, 0.15], "when": "preplant; ~35, ~48, ~60, ~70 days after emergence", "src": ["s16_05"]},
  {"text": "Have all N on 20 to 40 days after planting; some research puts the best time at pinhead square in drier areas. Put at least 25% on at planting when the rest is deferred.", "share": 0.25, "when": "20-40 days after planting", "src": ["ninecons"]},
  {"text": "Dryland (High Plains): about 30-50 lb N/A is usually enough. Side- or top-dress after the stand is up and finish before bloom without pruning roots; broadcast N needs rain to reach the roots.", "share": None, "when": "after stand establishment, before bloom", "src": ["s16_05"]},
  {"text": "Subsurface drip: the High Plains calculator gives a daily injection rate for mid-June to mid-August.", "share": None, "when": "mid-June to mid-August", "src": ["s16_05"]}
 ],
 "wheat": [
  {"text": "Grain only: apply 1/3 of the N preplant and the rest before jointing (SWFTL report comment, 30-100 bu yield goals).", "share": 0.33, "when": "preplant; rest before jointing", "src": ["swftl_rowN"]},
  {"text": "Dryland: the historic split is about 1/3 in fall and 2/3 at jointing; in drier areas (Rolling Plains, High Plains) putting all N on in fall is acceptable, or wait until the stand looks worth fertilizing and move the topdress earlier.", "share": 0.33, "when": "fall; rest at jointing", "src": ["wheat2023"]},
  {"text": "South Texas: about 40% preplant and 60% after January 1.", "share": 0.4, "when": "preplant; rest after Jan 1", "src": ["b6053"]},
  {"text": "All topdress N should be on and in the root zone by Feekes 5 (leaf sheaths strongly erect), before jointing. Jointing is about Mar 1 (+/- 7 days) near Lubbock, Mar 15-20 in the northwest Panhandle, late February in the northern Rolling Plains, mid-February in Central Texas, and up to a month earlier in South Texas. If unsure, topdress: early is better than late.", "share": None, "when": "by Feekes 5", "src": ["wheat2023"]},
  {"text": "Dryland: N works only after rain or snow moves it into the root zone; within about a month of normal topdress time, apply ahead of a good chance of rain or snow.", "share": None, "when": "before forecast precipitation", "src": ["wheat2023"]},
  {"text": "Irrigated: time broadcast N with the next irrigation; through a pivot, start early with needed irrigations and have the full amount on by growing point differentiation.", "share": None, "when": None, "src": ["wheat2023"]},
  {"text": "Grazing then grain: up to 2 lb N per bushel of yield goal at planting, then 0.75 lb N per bushel when cattle come off (by first jointing). Cattle must be off before jointing (about 7-10 days before).", "share": None, "when": "planting; cattle removal before jointing", "src": ["wheat2023"]},
  {"text": "Grazing and grain (SWFTL comment): topdress an extra 30 lb N/A (20-29 bu goal), 30-50 (30-39 bu), 40-60 (40-59 bu), 50-70 (60-79 bu) or 60-80 (80-100 bu) after livestock removal and before jointing.", "share": None, "when": "after livestock removal, before jointing", "src": ["swftl_rowN"]},
  {"text": "Grazing only (SWFTL comment): moderate grazing, topdress an extra 60 lb N/A in late fall and again in late winter; heavy grazing, 80 lb N/A in late fall and again in late winter.", "share": None, "when": "late fall and late winter", "src": ["swftl_forageN"]}
 ],
 "rice": [
  {"text": "March plantings: about 20-25% of the N just before planting or by the 3-leaf stage, 35-40% on dry soil just before flooding, and 40% at panicle differentiation (or earlier if plants look N-deficient).", "share": [0.225, 0.375, 0.4], "when": "preplant-3 leaf / preflood / PD", "src": ["rice2014"]},
  {"text": "April plantings: about 1/3 at each of those three times (more N early because the crop grows faster).", "share": [0.333, 0.333, 0.333], "when": "preplant-3 leaf / preflood / PD", "src": ["rice2014"]},
  {"text": "May plantings: about 2/3 just before planting and 1/3 at panicle differentiation.", "share": [0.667, 0.333], "when": "preplant / PD", "src": ["rice2014"]},
  {"text": "Put preflood N on dry soil just before the flood so the water carries it in. If the soil is too wet, flood, put half the preflood N in the floodwater and the rest 10 days later. Generally apply less than 60 lb N/A after the flood is established, to reduce the total N needed (the guide notes this may affect the number of applications).", "share": None, "when": "preflood", "src": ["rice2014"]},
  {"text": "Panicle differentiation (PD) is when 30% of main stems have panicles 2 mm or longer.", "share": None, "when": "PD", "src": ["rice2014"]},
  {"text": "Water-seeded: on dry soil before planting apply all the P and K and about 70% of the N, then the rest in the floodwater at PD.", "share": 0.7, "when": "preplant; rest at PD", "src": ["rice2014"]},
  {"text": "Soil testing is not recommended for setting rice N rates; rates come from variety trials (Table 12a, e.g. 170-220 lb N/A for listed long-grain inbreds, 120-150 for hybrids).", "share": None, "when": None, "src": ["rice2014", "swftl_rowN"]}
 ],
 "bermuda": [
  {"text": "Fertilize after green-up, once growth starts (night temperatures above 60 F for several days, soil 65 F at 4 in). Earlier N feeds ryegrass and winter weeds.", "share": None, "when": "after spring green-up", "src": ["ff_sun2024"]},
  {"text": "Hay: the soil test rate covers the first growth; then apply more N after each later cutting: about 75 lb N/A (1.5 t/A cuttings), 100 (2 t), 125 (2.5 t) or 150 (3 t), i.e. about 50 lb N per ton of hay expected.", "share": None, "when": "after each cutting except the first", "src": ["swftl_rowN", "swftl_forageN", "scscpu015"]},
  {"text": "Grazed improved bermudagrass: about 70 lb N/A more after each heavy graze-down. Example report (1 hay cutting plus grazing): broadcast at spring growth, then 60 lb N/A after each 4-6 week graze-down.", "share": None, "when": "after each graze-down", "src": ["swftl_rowN", "e536"]},
  {"text": "New stands: 40 lb N/A more once the grass reaches 75% cover.", "share": None, "when": "at 75% cover", "src": ["swftl_rowN"]},
  {"text": "Splitting fertilizer through the season improves efficiency; if the soil test calls for more than 100 lb K2O/A, split the potash too.", "share": None, "when": None, "src": ["scscpu015", "ff_sun2024"]}
 ],
 "sunflower": [
  {"text": "AgriLife gives no split schedule; it refers growers to the Kansas handbook, which says N can go preplant, side-dress, or both 'with equal results', timed so N is there for rapid growth.", "share": None, "when": "preplant and/or side-dress", "src": ["sun_cc2025", "mf2384"], "nonTexas": True},
  {"text": "No more than 10 lb N (Kansas: N plus K2O) in contact with the seed.", "share": None, "when": "at planting", "src": ["sun_wt2025", "mf2384"]}
 ],
 "peanut": [
  {"text": "Peanut seldom needs N. If the soil test is below sufficiency, apply no more than 30 lb N/A. If nodulation fails and the plants are N-deficient, apply N 40-60 days after planting.", "share": None, "when": "40-60 days after planting if nodulation failed", "src": ["pnt2023"]},
  {"text": "Starter N up to 30 lb/A should not hurt nodulation; avoid late-season N (disease, delayed maturity), especially in West Texas. Do not put large amounts of N near the seed.", "share": None, "when": "at planting only", "src": ["b1514"]},
  {"text": "Gypsum goes on at early bloom, not at land preparation or before planting (it can leach below the pegging zone); rain or irrigation must follow.", "share": None, "when": "initial flowering", "src": ["b1514", "pnt2023"]}
 ],
 "soybean": [
  {"text": "Soybean makes its own N once nodules work (2-4 weeks after emergence). SWFTL's table gives only 10 lb N/A at 0 ppm nitrate-N and none from 4 ppm. Starter fertilizer has been used on low-fertility soils.", "share": None, "when": "at planting only", "src": ["l5158", "scs1998_22", "swftl_oilN"]}
 ],
 "potato": [
  {"text": "Put all P and K and at least half the N on at or just before planting; side-dress the rest of the N, on light sandy soils especially, and use regular petiole tests to manage N.", "share": 0.5, "when": "at or just before planting (at least half)", "src": ["roberts"]},
  {"text": "80 lb N preplant, the rest side-dressed at bloom; on light soils fertigate by periodic petiole tests.", "share": None, "when": "80 lb preplant; side-dress at bloom", "src": ["masabni"]},
  # from potato.petioleNitrate below
  {"text": "Petiole tests, target nitrate in the petiole for top yield and quality (Norgold Russet M): vegetative growth (crop days 1-40) 20,000-25,000 ppm; tuber formation 18,000-20,000 ppm (its days are printed 1-40, likely a misprint); tuber growth (days 60-100) 10,000-16,000 ppm; tuber maturation (days 100-120) 4,000-6,000 ppm.", "share": None, "when": "in season (petiole tests)", "src": ["roberts"]}
 ]
}

rateRules = {
 "corn": [{"text": "1.0 lb N per bushel below 100 bu/A, 1.1 for 100-150 bu, 1.2 above 150 bu (South and Southwest Texas guide).", "src": ["b6053"]}],
 "sorghum": [{"text": "2 lb N per 100 lb of grain yield goal, minus soil nitrate (2 x ppm at 0-6 in, or all profile N to 24 in). Rule of thumb in 2026: 1.2 lb N per bushel.", "src": ["uscp2013", "b6048", "sorg_hp2026"]}],
 "cotton": [{"text": "50 lb N per bale from all sources (soil nitrate, irrigation water, fertilizer).", "src": ["scs2009"]}],
 "wheat": [{"text": "No soil test: 1.2 lb fertilizer N per bushel of yield goal. With a soil test: 1.5 lb N per bushel minus soil nitrate-N. Grazing then grain: see timing.", "src": ["wheat2023"]}],
 "sunflower": [{"text": "About 5 lb N per 100 lb of yield goal from soil plus fertilizer (some say 6); e.g. 2,000 lb goal = 100 lb N.", "src": ["sun_wt2025", "sun_cc2025"]}],
 "bermuda": [{"text": "About 50 lb N, 15 lb P and 42 lb K per ton of dry forage.", "src": ["scscpu015", "b6053"]}],
 "rice": [{"text": "By variety and soil (Table 12a); not from a soil N test.", "src": ["rice2014"]}],
 "peanut": [{"text": "Normally none; at most 30 lb N/A. SWFTL table: 20 lb N/A at 0 ppm nitrate-N, none from 8 ppm.", "src": ["pnt2023", "swftl_oilN"]}],
 "soybean": [{"text": "SWFTL table: 10 lb N/A at 0 ppm nitrate-N, none from 4 ppm.", "src": ["swftl_oilN"]}],
 "potato": [
  {"text": "SWFTL vegetable table: early varieties 160 lb N/A at 0 ppm nitrate-N, late varieties 200; 2 lb N less per ppm in the 0-6 in sample; none from 80 ppm (early) or 100 ppm (late).", "src": ["swftl_vegN"]},
  {"text": "Generalized rate 175-80-80 lb/A N-P2O5-K2O, adjusted by soil test; N needs vary with variety. P and K 80-200 lb/A each, preplant.", "src": ["masabni"]},
  {"text": "A 400 cwt/A crop's tubers and vines hold about 210 lb N, 30 lb P and 275 lb K. Where soil levels are low, about 180-250 lb N, 300-400 lb P2O5 and 300-400 lb K2O per acre are needed for good yields.", "src": ["roberts"]},
  {"text": "High Plains: soils are very high in available K (except the Tivoli sands) and most need no K for yield or quality, though some growers apply 50-100 lb K2O; 100-200 lb P2O5 has raised yields there even where the soil test was high to very high.", "src": ["roberts"]},
  {"text": "West Texas (San Angelo, 2025 trial on a pH 7.7 clay loam with 12 ppm P, Yukon Gold): yield levelled off at 53 lb P2O5/A; 35 lb gave 90% more yield than none. Soil test first to set the P rate.", "src": ["sanangelo2026"]}
 ]
}

tillage = [
 {"text": "No-till growers need to plan how N reaches the root zone. Knife or coulter rigs place N with little soil disturbance.", "src": ["ninecons"]},
 {"text": "Knifing or injecting N loses less than broadcasting, especially where there is a lot of crop residue.", "src": ["scs2009"]},
 {"text": "Surface urea or UAN loses ammonia most on high-pH soils, sandy low-CEC soils, under heavy residue, in heat, and on moist soil that dries fast. Incorporate 2 in or more, or apply right before a pivot irrigation or rain.", "src": ["scs2009", "s16_05", "uscp2013"]},
 {"text": "Residue ties up N: plant into a terminated small-grain cover or heavy sorghum residue and more N will be needed (cotton); rice may need 10-20 lb N/A more when residue has not broken down by planting.", "src": ["scs2009", "rice2014"]},
 {"text": "Rice under reduced tillage: residue keeps fertilizer off the soil, so apply N to dry soil and flush it in as soon as possible, or place it with the no-till drill or knife it in.", "src": ["rice2014"]},
 {"text": "Where P may be stratified (0-6 in test above 200 ppm), NRCS Texas sampling depths: row crops with fertilizer injected deeper than 6 in, sample 0-3, 3-6 and 0-6 in; if 0-3 in tests above 200 ppm and 3-6 in has less than half that P, inversion tillage is recommended. Continuous no-till: 0-6 in. Other systems, pastures, range: 0-6 in; extra depths may be needed where nutrients stratify or build up deep.", "src": ["tx590app"]}
]

placement = [
 {"text": "P and K are best applied and incorporated before planting. For P especially, banding is efficient for row crops and may allow less than a broadcast rate; knife rigs can place P closer to the crop's need.", "src": ["ninecons"]},
 {"text": "Banded P can be cut by up to about 20% compared with broadcast. With no soil test but a band, use a P2O5 rate of about 1/4 to 1/3 of the N rate (grain sorghum).", "src": ["uscp2013"]},
 {"text": "Band P 2-4 in below and 2-4 in to the side of the seed. Only about 30% of applied P is used the year it is applied; banding slows its tie-up in the soil.", "src": ["b6048", "uscp2013"]},
 {"text": "Starter is sound practice for sorghum even at medium soil P, especially in cool, wet early plantings (P is less available in cold soil). Corn and sorghum respond better than cotton to pop-up starter.", "src": ["uscp2013", "b6048"]},
 {"text": "Pop-up with the seed: keep to about 5 lb N/A in the furrow (up to 10 lb under irrigation or high rainfall). Avoid UAN, ATS blends, urea, MAP and DAP with the seed. High-P, low-N products (e.g. 4-29-2) are safest.", "src": ["b6048", "uscp2013"]},
 {"text": "Maximum seed-row salt (lb N + K2O + S per acre), sorghum (Table 15): pop-up with seed: loamy-clayey soils 10-15 / 8-12 / 5-8 / 6 and sandy soils 10 / 8 / 5 / 4 for 15, 20, 30 and 40 in rows; 2x2 band: loamy-clayey 80 / 60 / 40 / 30 and sandy 40 / 30 / 20 / 15.", "src": ["uscp2013"], "table": {"rowSpacingIn": [15, 20, 30, 40], "popupLoamyClayey": ["10-15", "8-12", "5-8", 6], "popupSandy": [10, 8, 5, 4], "band2x2LoamyClayey": [80, 60, 40, 30], "band2x2Sandy": [40, 30, 20, 15]}},
 {"text": "Sunflower: no more than 10 lb N (plus K2O) with the seed; much more is safe in a 2x2 band or broadcast.", "src": ["sun_wt2025", "mf2384"]},
 {"text": "Peanut: apply P and K to the previous crop or before land preparation and work them into the root zone. Avoid high K in the top 4 in (more pops and pod rot), a concern in West Texas cotton-peanut rotations where soil K is already high.", "src": ["b1514", "pnt2023"]},
 {"text": "Mehlich III (the SWFTL test) is a compromise extractant; for P on high-pH soils (Blacklands, West Texas including the High Plains) it 'may be less than optimum'. Olsen bicarbonate is more accurate for P there, but only where calibrated for the crop. In West and South Texas, crop response to P is inconsistent at 30-40 ppm Mehlich III P and not measurable above 40 ppm; SWFTL P rates may run 5-10 lb P2O5/A higher than needed there.", "src": ["stp3", "uscp2013"]},
 {"text": "SWFTL P recommendations fall to zero at 50 ppm Mehlich III P for grain and row crops (e.g. corn 150 bu: 105 lb P2O5 at 0 ppm to 0 at 50 ppm). They are valid only for Mehlich III by ICP and a 0-6 in sample.", "src": ["swftl_rowP", "swftl_idx", "swftl_methods"]},
 {"text": "Philosophy: most university labs (and, the sorghum handbook says, most likely the state labs) use the crop-nutrient-requirement approach (this year's need for the yield goal); build-and-maintain is more common at private labs and gives higher rates for the same test. NRCS Texas: when P or K tests Very High, add none in years 2-3 after the test except small banded or pop-up amounts.", "src": ["stp1", "uscp2013", "tx590app"]},
 {"text": "Most medium- to fine-textured Texas soils are high in K; K is most likely short on sandy, low-organic-matter soils in the eastern third of the state. Removing stover or hay removes much more K than grain.", "src": ["b6048", "uscp2013"]},
 # one crop's own lines ("crops"): the app shows them for that crop, before the first two general ones
 {"text": "Potato: P in split bands 2 in deep and 2 in to the side of the seed pieces (crop guide); or band fertilizer 2 in to the side and 1 in below the seed piece on both sides, though most growers no longer band (Roberts); West Texas: band all the P below the seed potatoes at planting.", "src": ["masabni", "roberts", "sanangelo2026"], "crops": ["potato"]},
 {"text": "Potato: sample the top 6 to 8 in for the P test (West Texas fact sheet; the lab tables assume 0-6 in).", "src": ["sanangelo2026", "swftl_idx"], "crops": ["potato"]}
]

micro = {
 "zinc": {
  "test": "DTPA (only method AgriLife recognizes for Zn, Fe, Mn, Cu)",
  "critical": {"cornSorghum": 0.8, "otherCrops": 0.27, "units": "mg/kg (ppm) DTPA-Zn; above this no fertilizer Zn"},
  "ratings": {"cornSorghum": {"extremelyLow": "<0.1", "veryLow": "0.1-0.31", "low": "0.31-0.60", "medium": "0.60-0.80", "high": ">0.80"},
              "otherCrops": {"extremelyLow": "<0.1", "veryLow": "0.1-0.18", "low": "0.18-0.22", "medium": "0.22-0.27", "high": ">0.27"}},
  "rate": "About 4-8 lb Zn/A corrects deficiency in grain crops when the test is low to extremely low. On soil, use chelated Zn (more effective on high-pH, calcareous soils); use zinc sulfate on high-pH soils only as a foliar spray. In-season deficiency is best fixed with a foliar spray.",
  "risk": "pH above 7, sandy or low-CEC soils, low organic matter, leveled (cut) fields, high soil P or heavy P fertilizer, cool wet springs.",
  "cropNotes": [
   {"text": "Grain sorghum handbook: with high or very high P and Zn below 1 ppm, broadcast and incorporate Zn preplant or (better) band near the seed; chelates up to 5 times more effective than inorganic Zn. Zn matters more for corn than sorghum. Foliar Zn is a salvage measure.", "src": ["uscp2013", "b6048"]},
   {"text": "Peanut: do not band Zn near the seed (stand loss); excess Zn is toxic; Zn deficiency is not common in Texas; zinc sulfate at 2-4 lb Zn/A if needed.", "src": ["b1514", "pnt2023"]},
   {"text": "Rice: Zn is commonly used as a seed treatment for early vigor.", "src": ["rice2014"]}
  ],
  "src": ["zinc280", "swftl_methods"]
 },
 "iron": {
  "critical": {"value": 4, "units": "ppm (DTPA); 'most soil tests will flag Fe < 4 ppm as deficient'"},
  "text": "Iron chlorosis is a high-pH problem (often pH above 7.8: caliche in West Texas, alkali spots in South Texas, calcareous Blacklands) made worse by waterlogging; plants often grow out of it as the soil dries. Grain sorghum and sorghum forages are by far the most affected; hybrid pearl millet is an alternative forage there. There is no economical soil-applied iron; manure or compost is the only long-term soil fix. Fields that chlorose every year are poor choices for grain sorghum.",
  "rate": "Foliar ferrous (iron) sulfate, 20% Fe: 20 lb per 100 gal (2.5% solution); 1 lb product/A in 5 gal/A over the row 10-14 days after emergence, then 2-3 lb/A in 10-15 gal/A at 10-14 day intervals. Iron chelate (10% Fe): 8 lb per 100 gal (1%), 0.4-0.5 lb/A, same timing. Add a surfactant. Peanut: about 1 lb iron sulfate in 5 gal water per acre, repeat at 10-day intervals if severe.",
  "cropNotes": [
   {"text": "Soybean: choose a variety tolerant of low iron on calcareous or high-pH soils; one foliar spray is usually enough.", "src": ["scs1998_22"]},
   {"text": "Pick sorghum hybrids that resist iron deficiency chlorosis.", "src": ["l5155web"]}
  ],
  "src": ["fe2021", "uscp2013", "b6048", "b1514"]
 },
 "sulfur": {
  "critical": None,
  "text": "No published SWFTL critical level was found. SWFTL measures S in the Mehlich III extract. Sorghum handbook: S is sufficient in most Texas soils; High Plains cotton guide: the S in ammonium sulfate is generally not needed in High Plains soils. Example SWFTL report in E-536: 3 ppm S rated LOW with the comment 'Broadcast 15 lbs of sulphur per acre' and a note that deep-rooted perennials may not respond because of S deeper in the profile (an example only, not a threshold).",
  "peanut": "Quick guide: soil-test sufficiency 20 lb S/A; recommendation 10-20 lb S/A; a gypsum application supplies 10-20 lb S/A.",
  "src": ["swftl_methods", "uscp2013", "s16_05", "e536", "pnt2023"]
 },
 "manganese": {
  "text": "Peanut quick guide: soil-test sufficiency depends on pH (6 at pH 6.0, 11 at pH 6.5, 17 at pH 7.0; lb/A as printed); fix with foliar Mn, 0.5 lb elemental Mn/A twice. Mn deficiency occurs where pH is above 6.3; documented in South Texas. In acid soils Mn can be toxic below pH 5.2.",
  "src": ["pnt2023", "b1514", "scs2001_05"]
 },
 "boron": {
  "text": "SWFTL moved B to the Mehlich III test in 2025 (hot-water B retired). B deficiency is rare in Texas. Peanut: if a deficiency is confirmed, 0.5-0.75 lb elemental B/A (2001 guide) or 0.25 lb B/A with the first two fungicide sprays (2023 guide); no repeat without a soil test; the deficiency-to-toxicity range is narrow. Check irrigation water: above 0.75 ppm B is a concern.",
  "src": ["swftl_methods", "b1514", "pnt2023"]
 },
 "copper": {"text": "Copper deficiency is not common in Texas (peanut guide).", "src": ["pnt2023", "b1514"]},
 "magnesium": {"text": "Peanut and lime tables: use dolomitic limestone if the soil test shows low Mg; where pH is above 6.4 with high Ca but low-to-medium Mg, broadcast 150 lb/A of potassium magnesium sulfate. The example SWFTL report rates 41 ppm Mg LOW and suggests 150 lb/A potassium magnesium sulfate yearly.", "src": ["b1514", "pnt2023", "e536"]},
 "general": {"text": "SWFTL tests Cu, Fe, Mn and Zn by DTPA only. Micronutrient deficiencies other than iron are hard to diagnose without experience or a tissue test; broad 'catch-all' micronutrient sprays probably do little. Unless there is a known history of S, Ca, Mn or similar problems, no correction is likely needed for sorghum.", "src": ["swftl_methods", "uscp2013"]}
}

lime = {
 "how": "SWFTL looks at soil pH and gives a limestone recommendation, where needed, as part of the routine soil test. Its methods page names no buffer method. AgriLife recommends a buffer lime-requirement test as more accurate than pH plus texture; the tables below are the fallback from pH and texture.",
 "ecce": "Lab lime rates assume 100% effective (ECCE) limestone, dry weight. Product needed = lab rate / (ECCE/100). ECCE = CCE x fineness efficiency rating / 100 (e.g. CCE 94% and fineness 64% gives 60%, so 2 t/A becomes 3.33 t/A). Typical CCE: calcitic ag lime 85-100%, dolomitic 109%, hydrated lime 136%, burnt lime 179%. Particles larger than 8 mesh do nothing.",
 "grassesTable": {"note": "Minimum suggested limestone, t/A of 100% ECCE limestone, for grasses (SCS-2001-05 Table 5)", "pH": [">6.0", "5.5-6.0", "5.0-5.4", "4.5-4.9"],
   "sandsLoamySands": [0, 1.0, 1.5, 2.0], "sandyLoams": [0, 1.0, 2.0, 2.5], "claysClayLoams": [0, 1.5, 2.5, 3.5]},
 "legumesTable": {"note": "Minimum suggested limestone, t/A of 100% ECCE limestone, for legumes (SCS-2001-05 Table 6)", "pH": [">6.5", "6.0-6.4", "5.5-5.9", "5.0-5.4", "<5.0"],
   "sandsLoamySands": [0, 0.5, 1.0, 2.0, 2.5], "sandyLoams": [0, 1.0, 1.5, 2.0, 3.0], "claysClayLoams": [0, 1.5, 2.0, 3.0, 4.0]},
 "peanutTable": {"note": "Suggested limestone, t/A, peanut (B-1514 Table 3); raise pH to 6.0-6.5, do not lime above 7.5; dolomitic if Mg is low; on very sandy soils at pH 6.0 or more use gypsum if Ca is low", "pH": ["6.0-6.4", "5.6-5.9", "<5.6"],
   "sandLoamySand": [1, 1, 2], "sandyLoamLoam": [1, 1.5, 3]},
 "peanut2023": "Quick guide: target pH 6.0-6.5; at pH 5.6-5.9 apply 1.0-1.5 t/A after harvest; full reaction can take up to 6 months.",
 "targetPh": {
   "bermudagrass": [5.5, 8.0], "bahiagrass": [5.5, 6.5], "dallisgrass": [5.5, 7.5], "kleingrass": [5.5, 7.5], "nativeGrasses": [6.0, 8.0], "oldWorldBluestems": [6.0, 8.0],
   "corn": [6.0, 7.5], "forageSorghumSudan": [6.0, 7.5], "millets": [5.5, 7.0], "crabgrass": [5.5, 7.0],
   "wheat": [6.0, 7.0], "oat": [5.5, 7.0], "rye": [5.0, 7.0], "barley": [6.0, 7.0], "triticale": [5.5, 7.0], "ryegrass": [6.0, 7.0],
   "soybean": [6.0, 7.0], "soybeanSouthTexas": [6.0, 7.8], "cowpea": [5.5, 8.0], "alfalfa": [6.5, 7.5], "crimsonClover": [6.0, 7.0], "arrowleafClover": [6.0, 7.0], "hairyVetch": [5.5, 7.0], "whiteClover": [5.5, 7.5],
   "peanut": [6.0, 6.5],
   "cotton": None, "grainSorghum": None, "rice": None, "sunflower": None,
   "potato": None,  # a soil preference only (potato.soilPh), not a liming target: below pH 5.5 the general rule
   "src": {"most": "scs2013_11", "soybeanSouthTexas": "l5158", "peanut": "b1514"}
 },
 "why": "Below pH 5.5 soluble aluminum becomes toxic to roots (above 1 ppm); below pH 5.2 manganese can become toxic. Fertilizer recovery drops with pH (N 70% at pH 7.0 vs 38% at 5.0; P 30% vs 10%). Ammonium N fertilizers acidify soil (about 1.8 lb CaCO3 per lb N for ammonia, urea, ammonium nitrate; 5.4 lb for ammonium sulfate).",
 "when": "Sample in fall (pH is lowest then) and lime several months before the crop; lime needs moisture and time and works best incorporated. On sandy soils under heavy N, test at least every other year. Do not mix P fertilizer with lime.",
 "src": ["scs2001_05", "scs2013_11", "b1514", "pnt2023", "l5158", "ff_lime2024", "swftl_methods"]
}

legumes = {
 "peanut": {
  "inoculation": "If peanuts have not been grown in the field in the past 4-5 years, inoculate at planting with a peanut-specific inoculant; in West Texas inoculate every peanut crop (sandy, dry, low-organic-matter soils do not carry rhizobia over). Keep inoculant below 90 F, put it in the seed furrow, avoid chlorinated water and old product, check compatibility with seed treatments. Check nodules 4-6 weeks after planting: active ones are pink to red inside. Caliche soils with pH above 8.0 may curtail nodulation.",
  "calcium": {
   "soilTest": "600 ppm soil calcium is adequate (2001 guide); the 2023 quick guide gives 600 lb/A Ca AND a Ca:K ratio of 3:1 in the pegging zone. West Texas soils test high in Ca.",
   "gypsum": "If Ca is below that, or irrigation water is saline, apply gypsum at early bloom: a 12-16 in band over the row of 600 lb/A (Runner) or 1,200 lb/A (Virginia, which needs more Ca); broadcast needs about twice as much (1,500 lb/A in the 2001 guide). Rain or irrigation must move it into the pegging zone. Foliar Ca does not work. Excess Ca can leach Mg from the pegging zone. High K in the pegging zone interferes with Ca uptake.",
   "src": ["b1514", "pnt2023"]
  },
  "src": ["b1514", "pnt2023"]
 },
 "soybean": {
  "inoculation": "Inoculate seed just before planting (alkaline-tolerant strains on the Gulf Coast). Many growers use a double rate where soybeans have not been grown, or not for several years. Inoculant is live: heat, drying and sunlight kill it; avoid Captan. Fixation starts 2-4 weeks after emergence; nodule bacteria use soil N first.",
  "nitrogen": "No N fertilizer is normally needed (SWFTL: 10 lb N/A at 0 ppm nitrate-N, none from 4 ppm). Starter fertilizer has been used on low-fertility soils.",
  "src": ["l5158", "scs1998_22", "swftl_oilN"]
 }
}

potato = {
 "petioleNitrate": {
  "variety": "Norgold Russet M", "unit": "ppm nitrate in the petiole",
  "rows": [{"stage": "I. Vegetative growth", "days": [1, 40], "ppm": [20000, 25000]},
           {"stage": "II. Tuber formation", "days": None, "daysPrinted": "1-40", "ppm": [18000, 20000]},
           {"stage": "III. Tuber growth", "days": [60, 100], "ppm": [10000, 16000]},
           {"stage": "IV. Tuber maturation", "days": [100, 120], "ppm": [4000, 6000]}],
  "note": "Stage II's crop days are printed 1-40, the same as stage I (likely a misprint; the gap is days 40-60). Shown on the card as the third timing.potato line.",
  "src": ["roberts"]
 },
 "nitrateCredit": "No AgriLife potato document gives a deeper nitrate credit. The lab table takes 2 lb N a ppm in the 0-6 in sample (the same line as the field crops); the app keeps the general rule (all nitrate-N to 24 in, nitrate.deep), which comes from the cotton, wheat and sorghum guides.",
 "goal": "The lab's potato rows have no yield goal, so the app asks for none. Expected yields: 250-350 cwt/A (crop guide); 300-500 sacks (cwt)/A on the High Plains with cool nights, below 250 with hot nights (Roberts).",
 "soilPh": "Soil preference in the crop guide: well-drained sandy loam, loamy sand or sandy clay loam, pH 6.0-7.8. The home-garden guide (EHT-068 p. 1) says potatoes do best in a 'slightly acid' soil. Neither is a liming rule, so lime.targetPh.potato is null: the app's lime caution starts below pH 5.5, as for the other crops with no range.",
 "src": ["masabni", "roberts", "eht068"]
}

# cautions for one crop ("crops"), shown on the fertilizer card under How and when (a revision's caution joins this list)
cautions = [
 {"text": "Potato phosphorus: the lab's line runs high next to AgriLife's newer West Texas work. At 10 ppm P the lab gives 205 lb P2O5/A; a 2025 San Angelo trial at 12 ppm P (pH 7.7 clay loam, Yukon Gold) levelled off at 53 lb P2O5/A, and 35 lb gave 90% more yield than none. Roberts (c. 1998) found that 100-200 lb P2O5 raised High Plains yields even where soil P tested high. Most High Plains soils need no K (except the Tivoli sands).", "src": ["swftl_vegP", "sanangelo2026", "roberts"], "crops": ["potato"]}
]

rules = [
 {"text": "Base fertilizer on a current soil test: 'Soil testing should be the basis for any fertility program on any crop.' Nutrient applications 'should always be balanced with a recent soil test.'", "src": ["b6053", "sorg_hp2026"]},
 {"text": "'Always follow soil test recommendations to avoid over- or underfertilizing the crop.'", "src": ["b1514"]},
 {"text": "'For specific crop recommendations contact your local County Extension Agent.' / 'Contact AgriLife Extension for a more refined version' (wheat grazing rule) / 'Visit with your Extension agronomist' (severely depleted P).", "src": ["ff_lime2024", "wheat2023", "uscp2013"]},
 {"text": "SWFTL recommendations apply only to its methods (Mehlich III by ICP for P, K and others; DTPA for Zn, Fe, Mn, Cu; KCl nitrate) and a 0-6 in sample; using them 'requires strict compliance with the methods'. Write the sampling depth on the form for deeper nitrate samples.", "src": ["swftl_idx", "swftl_methods", "scs2009", "stp4"]},
 {"text": "NRCS Texas 590: base the plan on SWFTL guidance; a soil test no older than 90 days for a new plan; soil P must be Mehlich III by ICP; plan N, P, K rates from SWFTL; lower rates are allowed if the farmer's goals are met; realistic yield goal = average of the last 6 years after dropping the highest and lowest; N and P rates should match recommendations as closely as possible.", "src": ["tx590"]},
 {"text": "NRCS Texas 590 soil-test P thresholds (Mehlich III), Appendix 5. Commercial fertilizer follows SWFTL recommendations; these limits are for manure and other organic amendments. Below 200 ppm (or below 350 ppm in counties with under 25 in of rain when the field is more than 1 mile from a named stream or lake): Nutrient Management Plan; yearly organic P up to the crop N requirement (Very Low/Low P-Index) or 2.0x / 1.5x / 1.0x the crop P requirement (Medium / High / Very High). At or above 200 ppm (350 ppm in those dry-county fields; 200 ppm in dry counties within 1 mile of a named stream): Nutrient Utilization Plan; yearly P up to crop N removal (Very Low/Low) or 1.5x / 1.0x / 0.5x crop P removal (Medium / High / Very High). At 500 ppm with a High or Very High P-Index: no more P on that field.", "src": ["tx590app"], "thresholdsPpm": {"nmpBelow": 200, "nmpBelowAridFarFromStream": 350, "nupAtOrAbove": 200, "nupAtOrAboveAridFarFromStream": 350, "noMorePAtOrAboveWithHighPIndex": 500}},
 {"text": "Pre-plant N may go on no more than 120 days before normal planting if incorporated within 48 hours, or 30 days if left on the surface. Time N as close to crop uptake as practical.", "src": ["tx590"]},
 {"text": "Do not surface-apply nutrients when there is a runoff risk: frozen or snow-covered soil, or the top 2 in saturated. No direct application to sensitive areas (lakes, ponds, streams, sinkholes, wellheads, gullies, ditches, surface inlets).", "src": ["tx590"]},
 {"text": "Manure, effluent, biosolids: keep a 100 ft vegetated buffer from a water of the state; well setbacks 500 ft (public water supply), 150 ft (private drinking well), 100 ft (irrigation well); do not surface-apply if a storm is forecast within 24 hours; not on slopes over 8% with runoff curve number above 80 or over 16% with curve number 70 or more.", "src": ["tx590"]},
 {"text": "Liquid applications (manure, fertigation, nitrate in irrigation water): do not exceed infiltration or the water held in the top 24 in, and keep nutrients within the current root zone. Fields that get N, manure or other amendments and have gravelly, sandy or loamy sand surfaces need a Nitrogen Leaching Index (TN TX-11); plan measures to cut leaching where it is above 2.", "src": ["tx590"]},
 {"text": "Soil test frequency (NRCS Texas Appendix 1): every year where manure or organic by-products are used; before planting for establishing a stand; for inorganic fertilizer at least 1 year in 5 (rainfall under 25 in) or 1 in 3 (irrigation plus rainfall over 25 in); annual testing strongly encouraged; resample and revise the plan when yield is under 75% of the goal. Hay meadows yearly, pastures every 2-3 years (Forage Fax).", "src": ["tx590app", "ff_sun2024"]}
]

out = {"about": "Texas A&M AgriLife Extension (and NRCS Texas 590) guidance for turning a soil test into a fertilizer plan, beyond the SWFTL rate tables. Compiled 2026-12-02 from documents opened that day (potato items 2026-12-07); numbers only from those documents. Items marked nonTexas come from a non-Texas land-grant source and are used only where no Texas number was found. 'share' is a fraction of the season's N; an array lists the shares of successive applications, or [min,max] for a single range where stated in the text.",
       "refs": refs, "nitrate": nitrate, "irrigationWater": irrigationWater, "legumeCredits": legumeCredits,
       "previousCropOther": previousCropOther, "manure": manure, "timing": timing, "rateRules": rateRules,
       "tillage": tillage, "placement": placement, "micro": micro, "lime": lime, "legumes": legumes, "rules": rules,
       "potato": potato, "cautions": cautions}

# check all src ids exist
missing = set()
def walk(o):
    if isinstance(o, dict):
        for k, v in o.items():
            if k == "src":
                vals = v.values() if isinstance(v, dict) else (v if isinstance(v, list) else [v])
                for s in vals:
                    if s not in refs: missing.add(s)
            else: walk(v)
    elif isinstance(o, list):
        for x in o: walk(x)
walk(out)
if missing:
    print("MISSING", missing); sys.exit(1)
with open(sys.argv[1], "w", encoding="utf-8", newline="\n") as f:
    json.dump(out, f, ensure_ascii=False, indent=1)
print("ok", len(refs), "refs")
