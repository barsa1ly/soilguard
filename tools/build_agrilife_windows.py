"""Build data/fieldplan/TX/agrilife_windows.json: Texas A&M AgriLife planting windows by USDA NASS Agricultural
Statistics District (and county lists where a guide names only some counties), typed in from the guides listed in
refs below (each opened 2026-12-02; the potato guides 2026-12-07, drafted in
tools/fieldplan_states/potato/tx_draft.md; El Paso County's planting calendar, the Trans-Pecos potato window, 2026-12-08;
notes: which values were derived, gaps). Usage:
    python -I tools/build_agrilife_windows.py <county_list.txt> data/fieldplan/TX/agrilife_windows.json
county_list.txt: NASS county list,
https://www.nass.usda.gov/sites/default/files/Data_and_Statistics/County_Data_Files/Frequently_Asked_Questions/county_list.txt
"""
import json, re, sys

county_list, out_path = sys.argv[1], sys.argv[2]

# ---- NASS county list: Texas ASD names and county FIPS ----
asd_names, county_fips, county_asd = {}, {}, {}
for line in open(county_list, encoding='latin1'):
    m = re.match(r'^48\s+(\d\d)\s+(\d{3})\s+(.+?)\s+([12])\s*$', line.rstrip('\r\n'))
    if not m:
        continue
    d, c, name, flag = m.groups()
    name = name.strip()
    if c == '999' and d not in ('98', '99'):
        asd_names[d] = re.sub(r'^D\d\d\s+', '', name)
    elif c not in ('000', '888', '999') and flag == '1':
        county_fips[name.lower()] = '48' + c
        county_asd[name.lower()] = d

def F(*names):
    out = []
    for n in names:
        k = n.lower()
        if k not in county_fips:
            raise SystemExit('unknown county: ' + n)
        out.append(county_fips[k])
    return out

def W(**kw):
    e = {'asds': kw.pop('asds'), 'from': kw.pop('frm', None), 'to': kw.pop('to', None),
         'optimum': kw.pop('optimum', None), 'latest': kw.pop('latest', None),
         'soilTemp': kw.pop('soilTemp', None), 'note': kw.pop('note'),
         'src': kw.pop('src'), 'where': kw.pop('where')}
    cn = kw.pop('counties', None)
    if cn:
        e['counties'] = F(*cn)
        e['countyNames'] = cn
        # every county must sit in one of the listed ASDs
        for n in cn:
            a = county_asd[n.lower()]
            if a not in e['asds']:
                raise SystemExit(f'{n} is in ASD {a}, not in {e["asds"]}')
    e.update(kw)  # region, variant, asdFallback, srcSoil, srcLatest, srcAlso, derived
    return e

COTTON_SOIL = ('65 °F at seeding depth at 8 a.m. for 3 consecutive days with a favorable 5-day forecast; '
               '60 °F is acceptable with a favorable forecast; soils below 55 °F cause poor vigor and seedling '
               'disease; delay planting if the 5-day forecast gives fewer than 25 DD60s')
SORG_SOIL_S = ('Plant no earlier than 2 weeks after the last average spring freeze, and wait until the 5-day '
               'average soil temperature at 2 in reaches at least 60 °F (about 65 °F is ideal; about 55 °F is '
               'the minimum for germination, with slow growth)')
NW = ['Parmer', 'Castro', 'Bailey', 'Lamb', 'Cochran']
CEN = ['Swisher', 'Briscoe', 'Lamb', 'Hale', 'Floyd', 'Hockley', 'Lubbock', 'Crosby', 'Yoakum', 'Terry']
LOW = ['Lynn', 'Garza', 'Gaines', 'Dawson', 'Borden', 'Scurry', 'Andrews', 'Martin', 'Howard', 'Mitchell']

refs = {
 'cot_ch1': ['Cotton Production in Texas, Chapter 1, Texas Cotton Production guide, Texas A&M AgriLife Extension (undated legacy file)',
             'https://cotton.tamu.edu/wp-content/uploads/sites/27/legacy-files/General%20Production/texascottonproduction/pdf/chapter1.pdf'],
 'cot_ch4': ['Planting and Stand Establishment, Chapter 4, Texas Cotton Production guide, Texas A&M AgriLife Extension (undated legacy file)',
             'https://cotton.tamu.edu/wp-content/uploads/sites/27/legacy-files/General%20Production/texascottonproduction/pdf/chapter4.pdf'],
 'hail2026': ['2026 Alternative Crop Options after Failed Cotton and Late-Season Crop Planting for the Texas South Plains, 24th ed., SCSC-2026-XX (Trostle, Lege, Keys), AgriLife Extension Lubbock, 2026',
              'https://lubbock.tamu.edu/wp-content/uploads/sites/3/2026/06/Hailout-Replant-LatePlant-Guide-TX-South-Plains-Trostle-Lege-Keys-2026.pdf'],
 'sorg_hp2026': ['Agronomic Management to Optimize Texas High Plains Grain Sorghum Production, SCSC-2026-09 (Bell, Trostle, Schnell, Heflin), 2026',
                 'https://agrilifeextension.tamu.edu/wp-content/uploads/2026/06/Agronomic-Management-for-Texas-High-Plains-Sorghum-SCSC-2026-09_.pdf'],
 'sorg_lrp': ['Recommended Last Planting Date for Grain Sorghum in the Texas Low Rolling Plains (Barber, Trostle, Warrick), AgriLife San Angelo web page, undated ("updated each year by March 1")',
              'https://sanangelo.tamu.edu/agronomy/agronomy-publications/grain-sorghum-production-in-west-central-texas/recommended-last-planting-date-for-grain-sorghum-in-the-texas-low-rolling-plains/'],
 'uscp_sc2013': ['South & Central Texas Production Handbook (grain sorghum), United Sorghum Checkoff Program, 2013; AgriLife authors incl. Trostle and Fromme; tables are "Texas AgriLife suggested planting dates"',
                 'https://legacy.research.agrilife.org/wp-content/uploads/sites/8/2020/12/2013_10SouthCentralTexasGuide.pdf'],
 'b6048': ['Irrigated and Dryland Grain Sorghum Production, South and Southwest Texas, B-6048 (Stichler, McFarland, Coffman), Texas Agricultural Extension Service, c. 1997',
           'https://legacy.research.agrilife.org/wp-content/uploads/sites/8/2020/12/PUB_Irrigated-and-Dryland-Grain-Sorghum-Production.pdf'],
 'rice2014': ['2014 Texas Rice Production Guidelines, B-6131 (1/14), Texas A&M AgriLife Research Center at Beaumont with AgriLife Extension',
              'https://varietytesting.tamu.edu/wp-content/uploads/sites/17/legacy-files/rice/varietyfiles/2014_Rice_Production_Guidelines.pdf'],
 'b1514': ['Texas Peanut Production Guide, B-1514 (04-01), Texas Agricultural Extension Service, 2001',
           'https://legacy.research.agrilife.org/wp-content/uploads/sites/3/2011/10/PeanutProdGuide2001_9.pdf'],
 'kimura2024': ['Peanut Pointers, March 2024 (Texas section by Emi Kimura, AgriLife Extension state peanut specialist), Peanut Grower magazine',
                'https://peanutgrower.com/peanut-pointers/peanut-pointers-march-2024/'],
 'l5158': ['Producing Early-Maturity (Group IV) Soybeans on the Texas Gulf Coast, L-5158 (Klosterboer, Miller, Livingston), Texas Agricultural Extension Service, undated (c. mid-1990s)',
           'https://legacy.research.agrilife.org/wp-content/uploads/sites/8/2020/12/PUB_soybean_Producing-Early-Maturity-Soybeans-on-Texas-Gulf-Coast.pdf'],
 'soy_mg2016': ['Soybean Yield Response: Planting Date and Maturity Groups in Texas and Louisiana (Salmeron, Purcell, Neely, Loften, Levy), Mid-South Soybean Board, 2016',
                'https://varietytesting.tamu.edu/wp-content/uploads/sites/17/legacy-files/soybeans/files/2016/Soybean%20Maturity%20Guide%20-%20Final.pdf'],
 'scs1998_22': ['Quick Guide for Soybean Production in the Texas Panhandle and South Plains, SCS-1998-22 (Bean, Miller), Texas Agricultural Extension Service, 1998',
                'https://legacy.research.agrilife.org/wp-content/uploads/sites/3/2011/10/soybeanprodguide_5.pdf'],
 'soytips1998': ['Tips for Soybean Production in Panhandle, S. Plains (Bean), Texas Agricultural Extension Service, Texas Seed Trade Assn. Newsletter, May 1998',
                 'https://legacy.research.agrilife.org/wp-content/uploads/sites/3/2011/10/soybeanplainstips_3.pdf'],
 'sun_lrpd2025': ['Sunflower Last Recommended Planting Date Guidelines for the Southern High Plains (Trostle), AgriLife Extension Lubbock, 2025',
                  'https://lubbock.tamu.edu/wp-content/uploads/sites/3/2025/06/Last-Rec-Sunflower-Planting-Date-Southern-High-Plains-2025.pdf'],
 'sun_wt2025': ['West Texas Sunflower (oilseed), slide set updated June 2025 (Trostle), AgriLife Extension Lubbock',
                'https://lubbock.tamu.edu/wp-content/uploads/sites/3/2025/06/West-Texas-Sunflower-2025-Oilseed.pdf'],
 'sun_cne2013': ['Sunflower in Central & Northeast Texas, slide set Dec. 18-19, 2013 (Trostle), AgriLife Extension',
                 'https://lubbock.tamu.edu/wp-content/uploads/sites/3/2014/01/Central-Northeast-Texas-Sunflower-Dec2013.pdf'],
 'esc048': ['Winter Wheat Management Calendar for the Rolling Plains and High Plains of Texas, ESC-048 (7/17) (Kimura, Bell, Trostle, Neely), 2017',
            'https://varietytesting.tamu.edu/wp-content/uploads/sites/17/legacy-files/wheat/otherpublications/07-30-17WinterWheatMgmtCalendar-ESC-048.pdf'],
 'trostle2019': ['A Checklist for the 2019-2020 Texas Wheat Crop (Trostle), Texas Row Crops Newsletter (AgriLife), Dec. 5, 2019',
                 'https://agrilife.org/texasrowcrops/2019/12/05/a-checklist-for-the-2019-2020-texas-wheat-crop/'],
 'agt2015_wheat': ['Wet spring, fall prompts wheat planting issues in some areas of Texas (Ledbetter; quotes Neely, AgriLife small grains specialist), AgriLife Today, Nov. 23, 2015',
                   'https://agrilifetoday.tamu.edu/2015/11/23/wet-spring-fall-prompts-wheat-planting-issues-in-some-areas-of-texas/'],
 'scs1999_23': ['Stand Establishment of Small Grains and Annual Grasses for Grain and Winter Pastures, SCS-1999-23 (Miller), Texas Agricultural Extension Service, 1999',
                'https://legacy.research.agrilife.org/wp-content/uploads/sites/8/2020/12/Stand-Establishment-of-Small-Grains-Miller-1999.pdf'],
 'l5238': ['Managing Annual Winter Grasses in South and Southwest Texas, L-5238 (12-98) (Stichler, Livingston), Texas Agricultural Extension Service, 1998',
           'https://legacy.research.agrilife.org/wp-content/uploads/sites/8/2020/12/PUB_wheat_Managing-Annual-Winter-Grasses.pdf'],
 'agt2016_corn': ['Texas crop, weather for Feb. 2, 2016 (AgriLife Today; quotes Schnell, AgriLife state cropping systems specialist); original agrilifetoday URL now 404, read on the TSCRA republication',
                  'https://tscra.org/?p=88371'],
 'agt2015_corn': ['AgriLife Research scientist: Delay corn planting in stressful years (Ledbetter; Xue, Bushland), AgriLife Today, Nov. 4, 2015',
                  'https://agrilifetoday.tamu.edu/2015/11/04/agrilife-research-scientist-delay-corn-planting-in-stressful-years/'],
 'scscpu015': ['Forage Bermudagrass: Selection, Establishment and Management, SCSC-PU-015 (Stichler, Bade), AgriLife Extension, April 2003',
               'https://cdn-de.agrilife.org/extension/departments/scsc/scsc-pu-015/publications/files/forage-bermudagrass-selection-establishment-and-management-1.pdf'],
 'foragefax_bermuda': ['Establishing Bermudagrass (Corriher-Olson), ForageFax, AgriLife Extension, Mar. 20, 2026',
                       'https://foragefax.tamu.edu/establishing-bermudagrass/'],
 'alf_wt2023': ['West Texas Alfalfa Production, slide set April 2023 (Trostle), AgriLife Extension Lubbock',
                'https://lubbock.tamu.edu/wp-content/uploads/sites/3/2023/04/Alfalfa-West-Texas-2023.pdf'],
 'nass_counties': ['Listing of Counties and Districts used by USDA-NASS, updated 08-15-2007 (ASD codes, names and member counties)',
                   'https://www.nass.usda.gov/sites/default/files/Data_and_Statistics/County_Data_Files/Frequently_Asked_Questions/county_list.txt'],
 # potato (opened 2026-12-07)
 'roberts': ['Texas Potatoes (Roberts), Texas Agricultural Extension Service, web page on the AgriLife Research & Extension Center at Lubbock site (text c. 1998: it gives 1994-1996 figures and estimates for 1998; posted Oct. 13, 2011)',
             'https://lubbock.tamu.edu/programs/crops/vegetables/texas-potatoes/'],
 'rgv2022': ['RGV Homeowner Vegetable Guide, revised 3/7/2022 (Herrera, Lamas; reviewed by Anciso), Texas A&M AgriLife Extension (home gardens, Lower Rio Grande Valley)',
             'https://agrilifeextension.tamu.edu/wp-content/uploads/2025/08/RGV-Homeowner-Vegetable-Guide-2022.pdf'],
 'eht068': ['Easy Gardening: Irish Potatoes, EHT-068 (6-14) (Masabni), Texas A&M AgriLife Extension, 2014 (home gardens; revises E-511)',
            'https://texaslocalproduce.tamu.edu/files/2018/07/How-to-Produce-Irish-potatoes.pdf'],
 'masabni': ['Potato, crop guide (Masabni), Department of Horticulture, Texas AgriLife Extension Service, undated (file posted 2011/10)',
             'https://aggie-horticulture.tamu.edu/vegetable/wp-content/uploads/sites/10/2011/10/potato.pdf'],
 # opened 2026-12-08: the original file (https://elp.tamu.edu/files/2010/10/TX-AgriLife-EPC-Planting-Calendar-Dec-2012.pdf)
 # now answers 404, and the copy El Paso County's horticulture page links sits on a host whose robots.txt disallows every
 # agent, so the Internet Archive's copy of the original was read (E:\LocalAi\FieldResearch\raw\TX\pot3)
 'epc2012': ['Home Vegetable Gardening Planting Calendar for El Paso County (White, county Extension agent, horticulture; from USDA Home and Garden Bulletin 202 and frost-free dates April 1 to Nov. 10), Texas A&M AgriLife Extension, El Paso County, Dec. 2012 (home gardens; it notes that crops usually do best planted in the earlier part of each period); the Internet Archive\'s copy of Aug. 3, 2023 of the original at elp.tamu.edu, which is gone',
             'https://web.archive.org/web/20230803043308/https://elp.tamu.edu/files/2010/10/TX-AgriLife-EPC-Planting-Calendar-Dec-2012.pdf'],
}

regions = {
 'High Plains': {'asds': ['11', '12'], 'mapping': 'Texas Panhandle (ASD 11) plus South Plains (ASD 12). Several AgriLife county lists also reach into ASD 21 and 22 (e.g., Garza, Borden, Scurry, Mitchell). My mapping.'},
 'Texas Panhandle': {'asds': ['11'], 'mapping': 'Northern High Plains ASD 11. My mapping.'},
 'South Plains': {'asds': ['12', '11'], 'mapping': 'Mostly ASD 12; the AgriLife South Plains county groups also include Parmer, Castro, Swisher, Briscoe, Hale, Floyd (ASD 11), Garza, Borden (21) and Scurry, Mitchell (22). Entries list the counties. My mapping.'},
 'Rolling Plains': {'asds': ['21', '22'], 'mapping': 'Northern and Southern Low Plains (ASD 21, 22). Some Rolling Plains counties in AgriLife usage sit in ASD 30 (e.g., Callahan) or 12 (Howard). My mapping.'},
 'Low Rolling Plains (sorghum page)': {'asds': ['22', '21', '12', '30'], 'mapping': 'Counties named on the San Angelo page: Borden (21), Howard (12), Callahan (30), Scurry, Jones, Fisher, Mitchell, Nolan, Taylor (22); also "counties north of the line from Schleicher to McCulloch" (parts of ASD 70/22), not listed. My mapping.'},
 'Trans-Pecos': {'asds': ['60'], 'mapping': 'AgriLife "Trans-Pecos Valley"/Far West = ASD 60. My mapping.'},
 'Central Blacklands': {'asds': ['40'], 'mapping': 'Blacklands ASD 40 ("Austin to north and east of Dallas"). My mapping.'},
 'Central Texas': {'asds': ['40'], 'mapping': 'Used for ASD 40 (Blacklands, Waco–Temple). AgriLife Central Texas also touches ASD 30, 52, 70, 81; not assigned. My mapping.'},
 'Lower Blacklands (Georgetown to Waco)': {'asds': ['40'], 'mapping': 'Williamson, Bell, Milam, Falls, McLennan (ASD 40). My mapping.'},
 'Central Blacklands (Waco to Dallas)': {'asds': ['40'], 'mapping': 'Hill, Ellis, Navarro, Johnson, Dallas, Kaufman, Limestone, Bosque, Tarrant (ASD 40). My mapping.'},
 'Northern Blacklands (Dallas to Red River)': {'asds': ['40'], 'mapping': 'Collin, Denton, Rockwall, Hunt, Grayson, Fannin, Lamar, Delta, Cooke (ASD 40). My mapping.'},
 'Central & Northeast Texas (sunflower)': {'asds': ['40'], 'mapping': 'Counties named: Lamar, Fannin, Delta, Hunt, Grayson, Ellis, Milam, all in ASD 40. My mapping.'},
 'Northeast Texas': {'asds': ['51'], 'mapping': 'East Texas North ASD 51 (seeded bermudagrass statement). My mapping.'},
 'Upper Gulf Coast': {'asds': ['90'], 'mapping': 'Upper Coast ASD 90. My mapping.'},
 'Coastal Bend': {'asds': ['82', '81', '96', '90'], 'mapping': 'Core is ASD 82 (Nueces, San Patricio, Kleberg, Refugio, Aransas); AgriLife Coastal Bend also covers Bee, Goliad (81), Jim Wells, Live Oak (96) and Victoria, Calhoun (90). ASD-only lookups use 82. My mapping.'},
 'Lower Rio Grande Valley': {'asds': ['97'], 'mapping': 'Lower Valley ASD 97 (Cameron, Hidalgo, Starr, Willacy). My mapping.'},
 'Winter Garden': {'asds': ['96', '70', '81'], 'mapping': '"Just west and south of San Antonio": Zavala, Dimmit, Frio, La Salle, Atascosa, Maverick (96), Uvalde (70), Medina (81). My mapping.'},
 'San Antonio region (Gonzales to Uvalde)': {'asds': ['81', '96', '70'], 'mapping': 'Gonzales, Guadalupe, Wilson, Bexar, Medina (81), Atascosa, Frio (96), Uvalde (70). My mapping.'},
 'Western rice belt': {'asds': ['90', '81'], 'mapping': 'Rice counties west of Houston (Eagle Lake station area): Colorado, Lavaca, Austin (81) and Wharton, Matagorda, Jackson, Calhoun, Victoria, Brazoria, Fort Bend (90); Waller (52). My mapping.'},
 'Eastern rice belt': {'asds': ['90', '52'], 'mapping': 'Beaumont station area: Jefferson, Chambers, Liberty, Orange, Harris, Galveston (90), Hardin (52). My mapping.'},
 'Texas Gulf Coast (Group IV soybean)': {'asds': ['90', '82', '81'], 'mapping': 'Counties on the L-5158 map: Wharton, Matagorda, Jackson, Victoria, Calhoun (90), Refugio, Aransas (82), De Witt, Goliad, Karnes (81).'},
 'North and east of Houston (soybean)': {'asds': ['90', '52'], 'mapping': 'Chambers, Liberty, Jefferson, Orange (90), Hardin (52). L-5158 names no counties; my mapping.'},
 'Brazos Bottom (College Station)': {'asds': ['52', '81'], 'mapping': 'Research site at College Station: Brazos, Robertson (52), Burleson (81). My mapping.'},
 'West Texas (peanut)': {'asds': ['12', '11', '21', '22'], 'mapping': 'B-1514 "west Texas region" (center-pivot peanuts, Gaines, Yoakum, Terry, Dawson ...). Mostly ASD 12. My mapping.'},
 'South & Central Texas (peanut)': {'asds': ['96', '81', '30'], 'mapping': 'B-1514 south and central regions: Frio, Atascosa (96), Wilson, Gonzales (81), Comanche, Erath, Eastland (30). My mapping.'},
 'South & Southwest Texas': {'asds': ['96', '97'], 'mapping': 'L-5238 region; ASD 96 and 97. Southwest parts of ASD 70 and 81 (Uvalde, Medina) also fit but are not assigned. My mapping.'},
 'Wheat belt (statewide statement)': {'asds': ['11', '12', '21', '22', '30', '40'], 'mapping': 'SCS-1999-23 speaks of "much of Texas"; applied to the main wheat ASDs. My mapping.'},
 'Bermudagrass hay regions': {'asds': ['30', '40', '51', '52', '81', '82', '90', '96', '97'], 'mapping': 'Statewide ForageFax statement applied to the humid and subhumid ASDs where hybrid bermudagrass hay is grown. My mapping.'},
 'Edwards Plateau': {'asds': ['70'], 'mapping': 'ASD 70. No AgriLife window found for it as a region.'},
 'Cross Timbers': {'asds': ['30'], 'mapping': 'ASD 30. No AgriLife window found for it as a region (only peanut and statewide statements).'},
 'East Texas': {'asds': ['51', '52'], 'mapping': 'ASD 51 and 52. Only bermudagrass, rice and soybean entries reach it.'},
 # potato (Roberts's production areas; EHT-068's statewide statement)
 'Rolling Plains (Munday potatoes)': {'asds': ['22'], 'mapping': 'Munday, Knox County (ASD 22), the Rolling Plains potato area named by Roberts. My mapping.'},
 'Southern High Plains (Seminole)': {'asds': ['12'], 'mapping': 'Seminole, Gaines County (ASD 12). My mapping.'},
 'South Plains potato farms (Farwell to Plainview)': {'asds': ['11', '12'], 'mapping': 'Towns named by Roberts: Farwell (Parmer, ASD 11), Springlake and Olton (Lamb, 12), Hart (Castro, 11), Plainview (Hale, 11). Muleshoe (Bailey) and Dimmitt (Castro) appear only in the harvest list. My mapping.'},
 'Northwest Panhandle (Hereford, Dalhart)': {'asds': ['11'], 'mapping': 'Hereford (Deaf Smith) and Dalhart (on the Dallam-Hartley line), ASD 11. My mapping.'},
 'Texas (potato home-garden statement)': {'asds': ['21', '22', '30', '40', '51', '52', '70', '81', '82', '90'], 'mapping': "EHT-068 says 'In most areas of Texas'; applied to the districts with no commercial potato window (ASD 22, 70, 81 only where no county entry applies: asdFallback). Not applied to the High Plains (11, 12), the Trans-Pecos (60) or the south (96, 97), which have their own entries (the Trans-Pecos since 2026-12-08: El Paso County\'s calendar). My mapping."},
 'El Paso County (potato calendar)': {'asds': ['60'], 'mapping': "El Paso County (ASD 60), whose AgriLife office published the planting calendar (a spring and a fall entry); the default for the other Trans-Pecos counties (asdFallback), which have no AgriLife potato dates of their own, the higher Davis Mountains and Big Bend counties included (the date card names El Paso County on the row). My mapping."},
}

windows = {}
windows['cotton'] = [
 W(asds=['97'], region='Lower Rio Grande Valley', frm='02-01', to='03-31', soilTemp=COTTON_SOIL, srcSoil='cot_ch4',
   note='Earliest cotton in the Cotton Belt; planted in February and March.', src='cot_ch1', where='Ch. 1, p. 2; soil rule ch. 4, p. 34-35'),
 W(asds=['82'], region='Coastal Bend', frm='02-21', to='03-31', soilTemp=COTTON_SOIL, srcSoil='cot_ch4',
   note='Short-season system: planted in late February and March, harvested in August.', src='cot_ch1', where='Ch. 1, p. 2'),
 W(asds=['90'], region='Upper Gulf Coast', frm='03-15', to='04-15', soilTemp=COTTON_SOIL, srcSoil='cot_ch4',
   note='Planted from mid-March to mid-April; wetter than the Coastal Bend.', src='cot_ch1', where='Ch. 1, p. 3'),
 W(asds=['40'], region='Central Blacklands', frm='03-21', to='04-30', soilTemp=COTTON_SOIL, srcSoil='cot_ch4',
   note='Planted from late March through April; late planting is named as a yield limit.', src='cot_ch1', where='Ch. 1, p. 3'),
 W(asds=['96', '70', '81'], region='Winter Garden', frm='03-01', to='03-31', soilTemp=COTTON_SOIL, srcSoil='cot_ch4',
   counties=['Zavala', 'Dimmit', 'Frio', 'La Salle', 'Atascosa', 'Maverick', 'Uvalde', 'Medina'],
   note='Planted during March; late planting limits yield. County list is my reading of "west and south of San Antonio".', src='cot_ch1', where='Ch. 1, p. 3'),
 W(asds=['60'], region='Trans-Pecos', frm='04-15', to='05-15', soilTemp=COTTON_SOIL, srcSoil='cot_ch4',
   note='Mostly irrigated; planted April 15 to May 15.', src='cot_ch1', where='Ch. 1, p. 3'),
 W(asds=['21', '22'], region='Rolling Plains', frm='05-01', to='06-15', latest='06-20', srcLatest='cot_ch4',
   soilTemp='Exception to the soil-temperature rule: Rolling Plains growers plant later, into warmer soils, to use spring and late-summer rains.',
   note='Delayed, uniform planting (latest in the state), May 1 to June 15; yields fall sharply if planted after June 20, even in the southern Rolling Plains.',
   src='cot_ch1', where='Ch. 1, p. 3; ch. 4, p. 35 and 37'),
 W(asds=['11', '12'], region='High Plains', frm='05-01', to='05-31', latest='06-01', srcLatest='cot_ch4', soilTemp=COTTON_SOIL, srcSoil='cot_ch4',
   note='Planted in May. Lubbock irrigated trial (1960-66): May 15 = 100% lint yield, June 1 = 93%, June 10 = 76%, June 20 = 51%; consider short-season varieties as June 20 nears.',
   derived='latest = last tested date keeping over 90% of the May 15 yield (my threshold)',
   src='cot_ch1', where='Ch. 1, p. 3-4; ch. 4, Table 4.10, p. 37'),
]

windows['corn'] = [
 W(asds=['90'], region='Upper Gulf Coast', frm='02-15', soilTemp='Soil temperature above 50 °F, or near the average final freeze date',
   note='Planting usually begins along the upper Gulf Coast in the third week of February. No end date given.', src='agt2016_corn', where='Schnell quotes'),
 W(asds=['40'], region='Central Texas', frm='02-22', soilTemp='Soil temperature above 50 °F, or near the average final freeze date',
   note='Central Texas starts a little later than the coast: last week of February to the first of March. No end date given.', src='agt2016_corn', where='Schnell quotes'),
 W(asds=['11'], region='Texas Panhandle', frm='04-21', to='05-10', srcSoil='sun_wt2025',
   soilTemp='Average daily minimum soil temperature about 50 °F (stated in the AgriLife sunflower slides as the same as corn)',
   note='Traditional planting is late April or early May (Bushland). AgriLife research there found later (mid-June) plantings escaped hail; do not rush early planting; avoid 120-day hybrids if planting late.',
   src='agt2015_corn', where='article text; soil rule: sun_wt2025 "TX High Plains Plant Dates" slide'),
 W(asds=['11', '12'], region='South Plains', counties=NW, latest='06-10', variant='~115-day relative maturity',
   note='Last recommended planting (maturity-focused, at some cost to yield): 115-day 6/10, 105-day 6/20, 95-day 6/30. Corn leafhopper (2025) discourages late corn.',
   src='hail2026', where='Table 1, p. 10; corn section p. 30-31'),
 W(asds=['11', '12'], region='South Plains', counties=CEN, latest='06-15', variant='~115-day relative maturity',
   note='Last recommended planting: 115-day 6/15, 105-day 6/25, 95-day 7/5.', src='hail2026', where='Table 1, p. 10'),
 W(asds=['12', '21', '22'], region='South Plains', counties=LOW,
   note='Late (replant) corn is marked "X" (not suggested) for the lower South Plains counties.', src='hail2026', where='Table 1, p. 10'),
]

windows['sorghum'] = [
 W(asds=['97'], region='Lower Rio Grande Valley', frm='01-21', to='02-15', optimum=['01-31', '02-10'], latest='02-20', soilTemp=SORG_SOIL_S,
   note='Suggested early limit 1/21-1/30, preferred 1/31-2/10, final 2/15-2/20. Early planting avoids sorghum midge, heat at flowering and storms.',
   src='uscp_sc2013', where='Table 8, p. 52; soil rules p. 43-44'),
 W(asds=['82', '81', '96'], region='Coastal Bend', frm='02-15', to='03-15', optimum=['02-22', '03-05'], latest='03-20', soilTemp=SORG_SOIL_S,
   counties=['Nueces', 'San Patricio', 'Kleberg', 'Refugio', 'Aransas', 'Bee', 'Goliad', 'Jim Wells', 'Live Oak'], asdFallback=['82'],
   note='Suggested early limit 2/15-2/21, preferred 2/22-3/5, final 3/15-3/20. Only a 2-3 week practical window between cool soils and midge risk.',
   src='uscp_sc2013', where='Table 8, p. 52; Table 6, p. 48'),
 W(asds=['90'], region='Upper Gulf Coast', frm='02-25', to='03-25', optimum=['03-05', '03-15'], latest='03-30', soilTemp=SORG_SOIL_S,
   note='Suggested early limit 2/25-3/4, preferred 3/5-3/15, final 3/25-3/30.', src='uscp_sc2013', where='Table 8, p. 52'),
 W(asds=['81', '96', '70'], region='San Antonio region (Gonzales to Uvalde)', frm='03-05', to='03-20', optimum=['03-10', '03-20'], latest='03-25', soilTemp=SORG_SOIL_S,
   counties=['Gonzales', 'Guadalupe', 'Wilson', 'Bexar', 'Medina', 'Atascosa', 'Frio', 'Uvalde'], asdFallback=['81'],
   note='Suggested early limit 3/5-3/10, preferred 3/10-3/20, final 3/20-3/25. Narrow window: late freeze and cool soils versus midge; use 7-10 day forecasts.',
   src='uscp_sc2013', where='Table 8, p. 52'),
 W(asds=['40'], region='Lower Blacklands (Georgetown to Waco)', frm='03-10', to='03-31', optimum=['03-15', '03-25'], latest='04-05', soilTemp=SORG_SOIL_S,
   counties=['Williamson', 'Bell', 'Milam', 'Falls', 'McLennan'],
   note='Suggested early limit 3/10-3/15, preferred 3/15-3/25, final 3/31-4/5 (primary crop).', src='uscp_sc2013', where='Table 9, p. 53'),
 W(asds=['40'], region='Central Blacklands (Waco to Dallas)', frm='03-15', to='04-15', optimum=['03-26', '04-05'], latest='04-20', soilTemp=SORG_SOIL_S,
   counties=['Hill', 'Ellis', 'Navarro', 'Johnson', 'Dallas', 'Kaufman', 'Limestone', 'Bosque', 'Tarrant'], asdFallback=['40'],
   note='Suggested early limit 3/15-3/25, preferred 3/26-4/5, final 4/15-4/20.', src='uscp_sc2013', where='Table 9, p. 53'),
 W(asds=['40'], region='Northern Blacklands (Dallas to Red River)', frm='03-25', to='04-21', optimum=['04-05', '04-15'], latest='04-25', soilTemp=SORG_SOIL_S,
   counties=['Collin', 'Denton', 'Rockwall', 'Hunt', 'Grayson', 'Fannin', 'Lamar', 'Delta', 'Cooke'],
   note='Suggested early limit 3/25-4/4, preferred 4/5-4/15, final 4/21-4/25.', src='uscp_sc2013', where='Table 9, p. 53'),
 W(asds=['22', '21', '12', '30'], region='Low Rolling Plains (sorghum page)', frm='04-21', to='06-30', latest='07-15',
   counties=['Borden', 'Scurry', 'Jones', 'Fisher', 'Howard', 'Mitchell', 'Nolan', 'Taylor', 'Callahan'], asdFallback=['22'],
   note='Plantings range from late April to mid-July. Last recommended: medium maturity June 30, early maturity July 15; in the northern Rolling Plains use the earlier end.',
   src='sorg_lrp', where='web page text and table'),
 W(asds=['11', '12'], region='High Plains', frm='05-01', to='06-15', optimum=['05-21', '06-15'],
   note='No yield advantage to early planting; moving planting from early May to late May or early-mid June (slightly later in the South Plains) shifts flowering out of July heat. Match hybrid maturity to frost date and water.',
   src='sorg_hp2026', where='section 2, p. 2'),
 W(asds=['11', '12'], region='South Plains', counties=NW, optimum=['06-11', '06-30'], latest='06-30', variant='dryland, medium-early hybrid',
   note='Mid- to late June preferred for dryland medium/medium-early hybrids. Last dates: long 6/10, medium-long 6/18, medium 6/25, medium-early 6/30, early 7/5 (early hybrids yielded 18% less).',
   src='hail2026', where='Table 2 and text, p. 11-12'),
 W(asds=['11', '12'], region='South Plains', counties=CEN, optimum=['06-11', '06-30'], latest='07-05', variant='dryland, medium-early hybrid',
   note='Last dates: long 6/15, medium-long 6/23, medium 6/30, medium-early 7/5, early 7/10.', src='hail2026', where='Table 2, p. 12'),
 W(asds=['12', '21', '22'], region='South Plains', counties=LOW, optimum=['06-11', '06-30'], latest='07-10', variant='dryland, medium-early hybrid',
   note='Last dates: long 6/20, medium-long 6/28, medium 7/5, medium-early 7/10, early 7/15.', src='hail2026', where='Table 2, p. 12'),
]

windows['wheat'] = [
 W(asds=['11', '12'], region='High Plains', frm='10-01', to='10-31', srcAlso='esc048',
   note='Grain wheat: optimum planting is the month of October; wheat drilled into early December yields about 75% of optimum.',
   src='trostle2019', where='article text; ESC-048 calendar p. 3-4 shows "optimum planting for grain" starting in October'),
 W(asds=['21', '22', '40'], region='Rolling Plains and Blacklands', frm='10-15', to='11-15',
   note='Most grain-only wheat is planted mid-October to mid-November. Raise seeding rate 30-60% after Dec. 1; plant by early January so it vernalizes.',
   src='agt2015_wheat', where='Neely quotes'),
]
windows['wheat_grazing'] = [
 W(asds=['11', '12', '21', '22', '30', '40'], region='Wheat belt (statewide statement)', frm='08-21', to='09-15', srcAlso='esc048',
   note='Forage and dual-purpose wheat goes in late August to mid-September, when rain is most likely; plant shallow into good moisture. ESC-048: about six weeks earlier than grain-only wheat.',
   src='scs1999_23', where='p. 3 (planting depth section); ESC-048 p. 5'),
 W(asds=['96', '97'], region='South & Southwest Texas', frm='10-01',
   note='Winter pasture small grains: for early grazing begin planting in early October to graze by mid-November. No end date given.',
   src='l5238', where='p. 1, Planting considerations'),
]

windows['peanut'] = [
 W(asds=['12', '11', '21', '22'], region='West Texas (peanut)', frm='05-01', to='05-15', latest='06-01', srcFrom='kimura2024', asdFallback=['12'],
   soilTemp='Top 4 in at least 68 °F for 3 consecutive days with no cold front forecast (Kimura 2024); B-1514: minimum average 65 °F at 4 in with a favorable forecast',
   note='Runner and Virginia types by May 15, Spanish by June 1. At Seminole the 68 °F mark is usually reached after May 1. Late (replant) Spanish: by 5/20-5/30 by county group (hail2026).',
   src='b1514', where='B-1514 p. 10 (Variety Selection) and p. 17 (germination); Kimura text'),
 W(asds=['96', '81', '30'], region='South & Central Texas (peanut)', frm='05-20', to='06-19',
   soilTemp='Minimum average 65 °F at 4 in with a favorable forecast',
   note='Planting May 20 to June 19 gave less tomato spotted wilt and higher yields than earlier or later planting (1990s surveys); early peanuts in cool soils are more exposed.',
   src='b1514', where='Thrips/Spotted Wilt section, p. 67'),
]

windows['soybean'] = [
 W(asds=['90', '82', '81'], region='Texas Gulf Coast (Group IV soybean)', frm='03-21', to='04-20', asdFallback=['90', '82'],
   counties=['Wharton', 'Matagorda', 'Jackson', 'Victoria', 'Calhoun', 'Refugio', 'Aransas', 'De Witt', 'Goliad', 'Karnes'],
   note='Group IV and very early Group V soybeans are planted in late March and as late as April 20; harvest before the wet late summer.',
   src='l5158', where='p. 1, Selection: Adaption and Maturity; Figure 1 counties'),
 W(asds=['90', '52'], region='North and east of Houston (soybean)', frm='05-01', to='05-31', variant='Group VII-VIII',
   counties=['Chambers', 'Liberty', 'Jefferson', 'Orange', 'Hardin'],
   note='North and east of Houston, Group VII and VIII soybeans are planted in May (rice season and August rain rule out Group IV).',
   src='l5158', where='p. 2, left column'),
 W(asds=['52', '81'], region='Brazos Bottom (College Station)', frm='03-21', to='04-30', variant='MG 4 (irrigated research)',
   counties=['Brazos', 'Robertson', 'Burleson'],
   note='College Station trial 2012-14: MG 4 optimum late March to late April; MG 5 late March to April 1; MG 3 early April to mid-May. Yield fell about 1.1-1.5% per day after the optimum.',
   src='soy_mg2016', where='p. 4-5, Table 1 and text'),
 W(asds=['11', '12'], region='High Plains', frm='05-15', to='07-01', latest='06-20', srcLatest='soytips1998',
   soilTemp='60 °F optimum; germinates at 52-53 °F but slowly',
   note='Planting runs May 15 to July 1 depending on variety; yield drops about 1 bu/acre per day after about June 20. 2026 hailout guide last date: June 30.',
   src='scs1998_22', where='Planting section, p. 1; soytips1998 text; hail2026 Table 1'),
]

windows['rice'] = [
 W(asds=['90', '81'], region='Western rice belt', frm='03-15', to='04-21', latest='04-21', asdFallback=['90', '81'],
   counties=['Colorado', 'Lavaca', 'Austin', 'Wharton', 'Matagorda', 'Jackson', 'Calhoun', 'Victoria', 'Brazoria', 'Fort Bend'],
   soilTemp='Do not plant when the 4-inch daily minimum soil temperature is below 65 °F',
   note='Optimum March 15 to April 21. After April 15 ratoon (second) crop potential drops; about 5% main-crop loss per week after April 21. Before March 15: good yields possible but more N, water and herbicide.',
   src='rice2014', where='Planting Dates, p. 9-10'),
 W(asds=['90', '52'], region='Eastern rice belt', frm='03-21', to='04-21', latest='04-21', asdFallback=['52'],
   counties=['Jefferson', 'Chambers', 'Liberty', 'Orange', 'Harris', 'Galveston', 'Hardin'],
   soilTemp='Do not plant when the 4-inch daily minimum soil temperature is below 65 °F',
   note='Optimum March 21 to April 21; same ratoon and late-planting notes as the western area.',
   src='rice2014', where='Planting Dates, p. 9-10'),
]

SUN_SOIL_HP = 'Average daily minimum soil temperature of 50 °F (like corn); do not plant more than 1 week before the average last spring freeze'
windows['sunflower'] = [
 W(asds=['11'], region='Texas Panhandle', frm='04-15', to='07-01', latest='07-07', soilTemp=SUN_SOIL_HP, srcFrom='sun_wt2025',
   counties=['Dallam', 'Hartley'],
   note='Starts mid-April near Lubbock, a little later to the north. Tier 1 last date July 1, Tier 2 (some risk) July 7. Yield and oil fall from April-May to June to July plantings.',
   src='sun_lrpd2025', where='Two-tiered guidelines, p. 1'),
 W(asds=['11', '12'], region='High Plains', frm='04-15', to='07-05', latest='07-12', soilTemp=SUN_SOIL_HP, srcFrom='sun_wt2025', asdFallback=['11'],
   counties=['Sherman', 'Hansford', 'Ochiltree', 'Lipscomb', 'Moore', 'Hutchinson', 'Roberts', 'Oldham', 'Potter', 'Carson', 'Deaf Smith', 'Randall', 'Parmer', 'Castro', 'Bailey', 'Cochran'],
   note='Tier 1 July 5, Tier 2 July 12. (The 2025 slide set lists Lipscomb under July 10.)', src='sun_lrpd2025', where='p. 1'),
 W(asds=['11', '12', '21'], region='High Plains', frm='04-15', to='07-10', latest='07-17', soilTemp=SUN_SOIL_HP, srcFrom='sun_wt2025', asdFallback=['12'],
   counties=['Hemphill', 'Gray', 'Wheeler', 'Armstrong', 'Donley', 'Swisher', 'Briscoe', 'Lamb', 'Hale', 'Floyd', 'Hockley', 'Lubbock', 'Crosby', 'Yoakum', 'Terry'],
   note='Tier 1 July 10, Tier 2 July 17. Dryland from Lubbock south may avoid May 10-June 20 plantings so flowering misses early July to mid-August heat.',
   src='sun_lrpd2025', where='p. 1; sun_wt2025 "Avoid Summer Heat at Flowering?" slide'),
 W(asds=['12', '21', '22'], region='High Plains', frm='04-15', to='07-15', latest='07-22', soilTemp=SUN_SOIL_HP, srcFrom='sun_wt2025', asdFallback=['21'],
   counties=['Collingsworth', 'Hall', 'Childress', 'Motley', 'Dickens', 'Lynn', 'Garza', 'Gaines', 'Dawson', 'Borden', 'Scurry', 'Fisher', 'Andrews', 'Martin', 'Howard', 'Mitchell', 'Nolan'],
   note='Tier 1 July 15, Tier 2 July 22.', src='sun_lrpd2025', where='p. 1'),
 W(asds=['21', '22'], region='Rolling Plains', frm='03-21', to='07-20', asdFallback=['22'],
   note='Early sunflowers possibly by late March; other Rolling Plains counties last date July 20, but earlier is preferred.',
   src='sun_wt2025', where='"Oilseed Planting" and "Last Recommended Planting Dates, TX High Plains (Tier 1)" slides'),
 W(asds=['40'], region='Central & Northeast Texas (sunflower)', frm='03-15', to='05-15',
   soilTemp='Average daily minimum soil temperature of 50 °F (like corn); do not plant more than 2 weeks before the average last spring freeze',
   note='Earliest about mid- to late March; practical cut-off early to mid-May; growers report the best crops from the early part of the early March-early May window.',
   src='sun_cne2013', where='"Planting--Northeast Texas" and "Planting Dates" slides'),
]

windows['alfalfa'] = [
 W(asds=['11'], region='Texas Panhandle', frm='08-25', to='09-15',
   note='Late-summer/early-fall seeding (Amarillo region Aug. 25-Sept. 15); seed at least 6 weeks before the first average 32 °F freeze. Spring seeding has problems.',
   src='alf_wt2023', where='"Planting Times" slide'),
 W(asds=['12'], region='South Plains', frm='09-01', to='09-21',
   note='Lubbock region Sept. 1-21; seed at least 6 weeks before the first average 32 °F freeze.', src='alf_wt2023', where='"Planting Times" slide'),
]

windows['bermuda'] = [
 W(asds=['30', '40', '51', '52', '81', '82', '90', '96', '97'], region='Bermudagrass hay regions', frm='03-01', to='08-31', variant='hybrid, sprigs', srcAlso='scscpu015',
   note='Sprig from March, once heavy-freeze danger is past, until August. Earlier planting gives more time to establish and better winter survival; later risks drought. SCSC-PU-015: rhizome sprigs late winter-early spring; tops late April-September.',
   src='foragefax_bermuda', where='ForageFax text; SCSC-PU-015 p. 1-2'),
 W(asds=['51'], region='Northeast Texas', frm='05-01', to='05-31', latest='06-15', variant='seeded varieties',
   soilTemp='Seed germinates best once daily low (air) temperatures reach 60 °F',
   note='Seeded bermudagrass: plant about May in northeast Texas; planting after mid-June is discouraged (hot, dry).',
   src='foragefax_bermuda', where='ForageFax text'),
]

POT_SOIL = ('Plant early potatoes only when the soil at 6 in has warmed to 50 °F, usually 3 to 4 weeks before the '
            'frost-free date; planting too early or too deep raises seed-piece decay and blackleg')
POT_HOW = 'Areas of Production; Harvest Chronology'
windows['potato'] = [
 W(asds=['97'], region='Lower Rio Grande Valley', frm='12-15', to='01-31', optimum=['12-15', '12-31'], variant='home garden (Valley guide)',
   soilTemp=POT_SOIL, srcSoil='roberts', srcAlso='roberts',
   note='Valley home-garden guide: mid-December through late January (mid = 15, late = to the 31st); December is best (read as 12-15 to 12-31, inside the window), but seed potatoes are often hard to get then, and plants sprouting in January can be hurt by a late frost (mulch protects them). Commercial planting in the Valley begins in late December; harvest begins in April (Roberts). The window crosses the new year.',
   src='rgv2022', where='p. 2, Potato row; Roberts: Areas of Production, Harvest Chronology'),
 W(asds=['96', '70', '81'], region='Winter Garden', frm='01-15', soilTemp=POT_SOIL, srcSoil='roberts', asdFallback=['96'],
   counties=['Zavala', 'Dimmit', 'Frio', 'La Salle', 'Atascosa', 'Maverick', 'Uvalde', 'Medina'],
   note='Commercial planting begins in the Winter Garden by mid-January (read as 01-15; mid = 15) (mainly Frio County); no end date given. Harvest late April to mid-May. County list is the app\'s Winter Garden region.',
   src='roberts', where=POT_HOW),
 W(asds=['22'], region='Rolling Plains (Munday potatoes)', frm='02-15', to='03-15', soilTemp=POT_SOIL, srcSoil='roberts', counties=['Knox'],
   note='Rolling Plains (Munday): planting begins in mid-February and continues through mid-March (mid = 15); digging begins in early June.',
   src='roberts', where=POT_HOW),
 W(asds=['12'], region='Southern High Plains (Seminole)', frm='02-21', soilTemp=POT_SOIL, srcSoil='roberts', counties=['Gaines'],
   note='Near Seminole planting starts in late February (late = from the 21st); no end date given. Harvest starts by mid to late June.',
   src='roberts', where=POT_HOW),
 W(asds=['11', '12'], region='South Plains potato farms (Farwell to Plainview)', frm='03-01', to='03-31', soilTemp=POT_SOIL, srcSoil='roberts',
   counties=['Parmer', 'Lamb', 'Castro', 'Hale'], asdFallback=['12'],
   note='Planting continues through March on the Farwell, Springlake, Hart, Olton and Plainview farms; harvest is in full swing by early to mid-July. Default for other ASD 12 counties.',
   derived="from = 03-01: 'Planting continues through March' follows the late-February start at Seminole",
   src='roberts', where=POT_HOW),
 W(asds=['11'], region='Northwest Panhandle (Hereford, Dalhart)', frm='04-01', to='04-10', soilTemp=POT_SOIL, srcSoil='roberts',
   counties=['Deaf Smith', 'Dallam', 'Hartley'], asdFallback=['11'],
   note='Last to plant, in early April (early = to 04-10), are Hereford and Dalhart; Dalhart acreage is mostly for September-October harvest. Default for other ASD 11 counties.',
   src='roberts', where=POT_HOW),
 W(asds=['21', '30', '40', '51', '52', '82', '90'], region='Texas (potato home-garden statement)', frm='02-01', to='03-10',
   variant='home garden (statewide guide)', asdFallback=['22', '70', '81'],
   soilTemp='Soil at 4 in about 50 °F, or about 3 weeks before the last spring frost (home-garden guide)', srcSoil='eht068', srcAlso='masabni',
   note="'In most areas of Texas' plant in February or early March (early = to 03-10); if planted too early the tops can be frozen off. Fall crop: about 110 days before the first expected frost, mid-August in most areas. A home-garden guide; no commercial window was found for these districts. AgriLife's potato crop guide gives '2 weeks after last freeze date (soil temp > 50°F)' instead of three weeks before.",
   src='eht068', where='p. 3, Planting; crop guide p. 1, Establishment Methods'),
 # added 2026-12-08: the Trans-Pecos (ASD 60), from El Paso County's calendar (bars, not printed dates: their ends were
 # read from the PDF's drawing against the month columns: the spring bar spans the March column exactly; the fall bar
 # starts a quarter into July and ends half way through August). The fall crop is an entry of its own (changed after
 # review the same day: the app shows no notes), after the spring one, so spring stays the default
 W(asds=['60'], region='El Paso County (potato calendar)', frm='03-01', to='03-31', variant='home garden, spring',
   counties=['El Paso'], asdFallback=['60'],
   soilTemp='Soil at 4 in about 50 °F, or about 3 weeks before the last spring frost (home-garden guide)', srcSoil='eht068',
   note="El Paso County's home-garden planting calendar puts potatoes with the very early crops: plant in March (read as 03-01 to 03-31: the bar fills the month), and again for a fall crop (the next entry). Crops usually do best when planted in the earlier part of each period. The calendar follows USDA's Growing Vegetables bulletin and El Paso's frost-free season, April 1 to November 10. A garden calendar; no commercial window was found for the Trans-Pecos. Default for the other Trans-Pecos counties.",
   derived='03-01 to 03-31, read from the spring bar against the month columns (no dates are printed)',
   src='epc2012', where='p. 1, Very Early table, Potato row'),
 W(asds=['60'], region='El Paso County (potato calendar)', frm='07-08', to='08-15', variant='home garden, fall crop',
   counties=['El Paso'], asdFallback=['60'],
   note="El Paso County's home-garden planting calendar: potatoes again for a fall crop from about July 8 to about August 15 (read from where the fall bar starts and ends). Crops usually do best when planted in the earlier part of each period. A garden calendar. Default for the other Trans-Pecos counties.",
   derived='about 07-08 to 08-15: the fall bar starts a quarter into the July column and ends half way through the August column (no dates are printed)',
   src='epc2012', where='p. 1, Very Early table, Potato row'),
]

for crop, lst in windows.items():
    for e in lst:
        for k in ('src', 'srcSoil', 'srcLatest', 'srcAlso', 'srcFrom'):
            if k in e and e[k] not in refs:
                raise SystemExit(f'{crop}: unknown ref {e[k]}')
        for a in e['asds']:
            if a not in asd_names:
                raise SystemExit(f'{crop}: bad asd {a}')
        if e['region'] not in regions and e['region'] not in ('Rolling Plains and Blacklands',):
            raise SystemExit(f'{crop}: region not defined: {e["region"]}')

regions['Rolling Plains and Blacklands'] = {'asds': ['21', '22', '40'], 'mapping': 'Rolling Plains (21, 22) plus Blacklands (40), as one statement in the source. My mapping.'}

out = {
 'about': {
   'title': 'Texas A&M AgriLife planting windows by NASS Agricultural Statistics District',
   'built': '2026-12-02',
   'dates': 'MM-DD. Vague phrases were turned into dates this way: early = 01-10, mid = 15, late = 21-end of month, a month alone = whole month, "third week of February" = 02-15, "last week of February" = 02-22.',
   'fields': {
     'from/to': 'recommended or typical planting window; null when the source gives no start or end',
     'optimum': 'preferred sub-window when the source names one',
     'latest': 'latest date the source gives for good yields or a safe crop (see note for what kind)',
     'counties': 'optional 5-digit FIPS list; when present the entry applies only to those counties',
     'asdFallback': 'optional: ASDs for which this county-specific entry is the default when the county is not listed elsewhere',
     'variant': 'optional: hybrid maturity, seed vs sprig, maturity group, etc.',
     'srcSoil/srcLatest/srcFrom/srcAlso': 'optional ref ids when that part comes from a second source',
     'derived': 'optional: what was computed rather than read'
   },
   'caution': 'Agronomic guidance, not crop-insurance dates. Sources range from 1997 to 2026; several are slide sets or news items quoting AgriLife specialists (see md note).'
 },
 'refs': refs,
 'asds': asd_names,
 'regions': regions,
 'windows': windows,
}
json.dump(out, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('ok', {k: len(v) for k, v in windows.items()}, len(refs), 'refs', len(asd_names), 'asds')
