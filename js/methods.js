/* Methods sheet: where each value came from for the current site, the data-source catalog, and every equation the app uses. */
WG.methods = (function () {
  const { $, $$, esc } = WG.util;
  const A = (href, text) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
  const SIX = window.WG_STATES || {}, N_AIRPORTS = SIX.airports || 0, TOWER_Y = SIX.towerYears || [], N_TOWERS = TOWER_Y.length; // from tools/build_states.py
  const N_USABLE = TOWER_Y.filter(y => y <= WG.wind.yearsFor(WG.wind.TOWER_YEARS).start).length; // with the 5 complete years a tower trains on
  const WTM_STATE = WG.wind.wtmEnabled ? "It is used here with the mesonet's permission"
    : `Its data policy forbids public use without the mesonet's permission, so it is off on this site${WG.wind.wtmTrial ? " (switched on for this local test)" : ""}`;
  const WTM = A("https://www.mesonet.ttu.edu/", "West Texas Mesonet");
  const USED = '<span class="badge used">used</span>', CHECK = '<span class="badge check">cross-check</span>',
    REF = '<span class="badge ref">reference only</span>', FALLBACK = '<span class="badge ref">fallback</span>';

  /* [data, producer, how the app reads it, resolution · period, if it fails] */
  const SOURCES = [
    ["Hourly 10 m wind speed and direction (default)", "NASA GMAO MERRA-2 reanalysis",
      `<b>Direct:</b> ${A("https://power.larc.nasa.gov/docs/services/api/temporal/hourly/", "NASA POWER")} hourly data service (about 1–3 s for 10–20 years)`,
      "0.5° × 0.625° (~50 km) hourly, 2001 on", "ECMWF via Open-Meteo, if NASA POWER errors or has not answered within 20 s"],
    ["Hourly 10 m wind speed and direction (backup, or when chosen)", "ECMWF: IFS operational analysis; ERA5 reanalysis by Copernicus C3S",
      `${A("https://open-meteo.com/en/docs/historical-weather-api", "Open-Meteo")} archive, a re-hosted copy. Copernicus's own data store needs each user's personal key and a queued job that takes minutes.`,
      "9 km hourly (2017 on); 0.25° (~28 km) hourly (before 2017)", "NASA MERRA-2"],
    ["Daily maximum gust (model)", "ECMWF IFS / ERA5 only", "Open-Meteo, with the ECMWF hourly wind", "as above",
      "MERRA-2 has no gust variable: calibration maps its daily max wind to airport gusts"],
    ["Airport wind observations (ASOS/AWOS)", `NWS/FAA stations, archived by NOAA NCEI in ${A("https://www.ncei.noaa.gov/products/global-historical-climatology-network-hourly", "GHCNh")} (successor to ISD, which stopped in Aug 2025)`,
      `<b>Direct:</b> ${A("https://www.ncei.noaa.gov/access/services/data/v1", "NCEI Access Data Service")}, wind columns only, one request per year`, "station, routine hourly METAR, decades",
      `${A("https://mesonet.agron.iastate.edu/request/download.phtml", "Iowa Environmental Mesonet")} ASOS archive (NWS METAR feed)`],
    ...(WG.wind.wtmOn ? [[`Mesonet tower wind (${WG.wind.wtmEnabled ? "used with the mesonet's permission" : "local test"})`, `${WTM}, Texas Tech University: 10 m towers, relayed hourly by NWS Lubbock as SHEF reports`,
      `${A("https://mesonet.agron.iastate.edu/request/dcp/fe.phtml", "Iowa Environmental Mesonet")} DCP archive, one request per year, one at a time (about 11 s each)`,
      `tower, hourly value at :00 in whole mph, Dec 2010 on; the latest ${WG.wind.TOWER_YEARS} complete years`, "the airport calibration stays"]] : []),
    ["Daily precipitation, grass reference ET₀, max/min temperature", `${A("https://www.climatologylab.org/gridmet.html", "gridMET")}, University of Idaho (Abatzoglou 2013): PRISM-based precipitation, NLDAS-2 meteorology, ASCE Penman–Monteith ET₀`,
      `<b>Direct:</b> gridMET's data server (${A("https://thredds.northwestknowledge.net/thredds/reacch_climate_MET_aggregated_catalog.html", "THREDDS")}), just the point's cell, scale and offset read from the file; when it does not answer, gridMET's yearly data files on the University's file server, reading only the parts that hold the cell (about 50 MB a year for all nine variables), when this page can read them (since mid-November 2026 the file server sends no CORS header: the page asks it once a visit, 8 bytes, and when that fails leaves it alone for a day)`, "4 km (1/24°) daily, 1979 on", "NASA POWER daily, direct (Penman–Monteith ET₀ computed in the app), then ECMWF daily via Open-Meteo"],
    ["Daily weather for model files", "gridMET (default), PRISM or NASA POWER; or your own daily file",
      `<b>Direct:</b> gridMET's data server, 9 variables for the chosen dates; ${A("https://power.larc.nasa.gov/docs/services/api/temporal/daily/", "NASA POWER")} daily data service; your CSV, text or Excel file read in the browser`,
      "gridMET 4 km, 1979 on (about 2 days behind); PRISM 4 km, 1981 on, through ACIS (rain and temperature; the rest from gridMET); POWER 0.5°, 1981 on (solar 1984)", "NASA POWER; gaps in your file can be filled from gridMET"],
    ["Atmospheric CO₂ (APSIM files)", "NOAA Global Monitoring Laboratory, Mauna Loa", `Annual means 1979–2025 built into the app (${A("https://gml.noaa.gov/ccgg/trends/", "NOAA GML")})`, "yearly", "+2.5 ppm a year after 2025"],
    ["Soil profile, WEG, I, T, MLRA, climatic factor C", "USDA-NRCS Soil Survey Geographic Database (SSURGO)",
      `<b>Direct:</b> ${A("https://sdmdataaccess.nrcs.usda.gov/", "Soil Data Access")}, asked for the soil at the point`, "map units, 1:12,000–1:24,000", "the backup copy of SSURGO FY2027 on this site's GitHub Pages (barsa1ly.github.io/soildata: 30 m map units), read when Soil Data Access does not answer; else enter a soil test on the Soil tab"],
    ["Elevation, slope, aspect", "USGS 3D Elevation Program (3DEP)", `<b>Direct:</b> ${A("https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer", "3DEP elevation image service")} (getSamples: the Elevation Point Query Service's values), 5 points in one request`, "1 m lidar where flown, else 1/9″ or 1/3″ (about 3 or 10 m); the source line names which", "Copernicus GLO-90 via Open-Meteo"],
    ["Land cover", "USGS / MRLC National Land Cover Database 2021", `<b>Direct:</b> ${A("https://www.mrlc.gov/", "MRLC")} map server, asked for the class at the point (MRLC currently refuses browser requests)`, "30 m",
      `Sentinel-2 10 m land cover, latest year (${A("https://livingatlas.arcgis.com/landcover/", "Impact Observatory, Microsoft, Esri")}), direct`],
    ["Land cover shares (% and km² of the states or your boundary; Soil maps › Soil)", "USGS / MRLC National Land Cover Database 2021", `<b>Direct:</b> ${A("https://www.mrlc.gov/", "MRLC")} data server, the land cover grid itself: counted inside your boundary live, and in advance for each state (data/states/landcover.json)`, "30 m (states 30–270 m samples; large boundaries coarser)", "the state's shares"],
    ["Soil polygons inside a drawn or uploaded area", "USDA-NRCS SSURGO", `<b>Direct:</b> ${A("https://sdmdataaccess.nrcs.usda.gov/", "Soil Data Access")}, asked for the map units inside the boundary: their polygons cut to it, with component WEG, I and %`, "map units, 1:12,000–1:24,000", "none"],
    ["Building footprints (area tool; map clicks refused)", "FEMA / Oak Ridge National Laboratory USA Structures", `<b>Direct:</b> ${A("https://services2.arcgis.com/FiaPA4ga0iQKduv3/arcgis/rest/services/USA_Structures_View/FeatureServer/0", "USA Structures")} map service`, "footprint polygons", "buildings not removed (the panel says so)"],
    ["Roads (area tool; map clicks refused)", "U.S. Census Bureau TIGER/Line", `<b>Direct:</b> ${A("https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Transportation/MapServer", "TIGERweb")} primary, secondary and local roads, widened by road class`, "road centrelines", "roads not removed (the panel says so)"],
    ["Water bodies (area tool; map clicks refused)", "USGS National Hydrography Dataset (NHD): lakes and ponds, reservoirs, swamps and marshes, estuaries (playas stay in)", `<b>Direct:</b> ${A("https://hydro.nationalmap.gov/arcgis/rest/services/nhd/MapServer", "NHD map service")}; SSURGO “Water” map units are always left out too`, "1:24,000 water-body polygons", `Esri's copy of NHD (${A("https://services.arcgis.com/P3ePLMYs2RVChkJx/arcgis/rest/services/USA_Detailed_Water_Bodies/FeatureServer/0", "USA Detailed Water Bodies")}): taken if NHD has not answered within 5 s (3 s for a click)`],
    ["Boundary files", "Your shapefile, KML/KMZ or GeoJSON", "Read in the browser with the open-source shpjs (with .prj reprojection), togeojson and JSZip libraries; nothing is uploaded to a server", "as drawn", "—"],
    ["Statewide susceptibility and WEG maps", "SSURGO, gridded by UC Davis SoilWeb (800 m WEI, WEG) × county or survey-area C (NRCS; estimated where SSURGO gives a county no usable value)",
      "Pre-built 1 km map images (tools/build_layers.py)", "1 km", "direct alternative: gNATSGO grids (several GB)"],
    ["Statewide windy-season map; C where SSURGO gives a county no usable value", "NASA MERRA-2 climatology", "Pre-built from NASA POWER (tools/fetch_power_grid.py)", "0.5° × 0.625°, 2001–2025", "—"],
    ["Station list and NOAA station ids", "IEM station networks; NOAA ISD history and GHCNh station list; West Texas Mesonet site list", "Pre-built in each state's file, data/states/XX.json (tools/build_states.py)",
      `${N_AIRPORTS} airports in the 48 contiguous states and DC; a state's file holds those within about 150 km of it; ${N_TOWERS} West Texas Mesonet towers, ${N_USABLE} with 5 complete years (used only when the mesonet is switched on)`, "—"],
    ["Live radar (Drought & weather map: Rain)", "NOAA MRMS reflectivity mosaic", `<b>Direct:</b> ${A("https://nowcoast.noaa.gov/", "NOAA nowCOAST")} map server, the radar mosaic of the lower 48 states, asked again every 5 min while shown; the legend is the server's own`, "1 km, every ~4 min; the latest frame", "the map shows the last frame loaded"],
    ["Observed rain, 24 h to year to date (Drought & weather map: Rain)", "NWS River Forecast Centers multi-sensor QPE (radar corrected with gauges and satellite)", `<b>Direct:</b> ${A("https://www.weather.gov/gis/IDP-GISRestMetadata", "NWS map services")}, the River Forecast Centers' rain maps: 24 h, 3 days, 7 days, 30 days and year to date`, "~4 km, hourly; the latest only", "—"],
    ["Forecast rain (Drought & weather map: Rain)", "NWS Weather Prediction Center QPF", `<b>Direct:</b> NWS map services, the Weather Prediction Center's forecast rain maps: day 1, 72 h and 7 days`, "issued 06 and 18 UTC", "—"],
    ["Forecast highs and lows (Drought & weather map: Temperature)", "NWS National Digital Forecast Database (NDFD)", `<b>Direct:</b> NWS map services, the forecast maps of highs (days 1–3) and lows (nights 1–2); the scale is read from the service's own legend. NOAA serves no map service of the current temperature analysis (RTMA)`, "2.5 km, every 30 min", "—"],
    ["U.S. Drought Monitor (Drought & weather map and Overview)", "National Drought Mitigation Center (UNL), USDA, NOAA, NASA", `<b>Direct:</b> ${A("https://droughtmonitor.unl.edu/DmData/GISData.aspx", "NDMC")} map server: this week's map, and the dated maps of the same week 1 and 5 years before or of any week chosen on the map since 4 January 2000; the map server is asked for this week's class at the point (on the dated map named in its list of maps), and is the fallback for the week-by-week history; map images read by their colours for the area grid's dm_* columns (dated maps kept in the browser for 15 days). Free with credit (${A("https://droughtmonitor.unl.edu/About/Permission.aspx", "terms")})`, "weekly maps (Tuesday's), 2000 on", "the Drought tab says it could not be read"],
    ["Drought Monitor week by week at the point (History tab, data sheet)", `${A("https://services9.arcgis.com/RHVPKKiFTONKtxq3/arcgis/rest/services/US_Drought_Intensity_v1/FeatureServer", "Esri Living Atlas")}, U.S. Drought Intensity (US_Drought_Intensity_v1), a copy of the Drought Monitor's weekly maps`,
      "<b>Direct:</b> asked for the weeks at the point, in date order, 260 at a time; weeks it lacks, or all weeks if it fails, from NDMC's dated maps (4 at a time). Weeks read are kept in this browser under the point rounded to 0.0001° (last 60 locations)", "weekly, 4 January 2000 on", "NDMC's map server, asked for the class on each week's map"],
    ["Drought outlooks (Drought & weather map and Overview)", "NOAA Climate Prediction Center", `<b>Direct:</b> NWS map services: maps of the monthly and seasonal outlooks; at the point, the service is asked for both outlooks there`, "monthly; seasonal (third Thursday)", "—"],
    ["Daily rain, highs and lows at the point over a chosen period (Rain and Temperature tabs; the Overview's last 30 days of rain)", "PRISM Climate Group, Oregon State University (the default); or gridMET, University of Idaho, chosen on the Period card (its rain, highs and lows from THREDDS, else its file server when this page can read it; the normal stays PRISM's)", `<b>Direct:</b> ${A("https://www.rcc-acis.org/ACISWSdoc.html", "ACIS")} gridded data service, PRISM's daily grid, one calendar year a request (about 0.7 s), four at a time, kept for the location: the period's years, the compared years and the average's years; normals from the same grid's monthly totals and means, ${"1991–2020"}`, "4 km daily, 1981 to about 3 days ago; the last six months provisional", "each part is drawn when its years are in; the tab names any year or normal that could not be read"],
    ["Rain, highs or lows on a past date (Drought & weather map: Rain, Temperature)", "PRISM Climate Group, Oregon State University", `<b>Direct:</b> ACIS gridded data service, PRISM's daily grid, a box around the state (several states: a few tiles over them) on one PRISM date, summed (rain) or averaged (temperature) over the frame's days by ACIS; drawn in the browser, cell by cell`, "4 km; any day, 7 days, month, year or period, 1981 to about 3 days ago; about 0.5–1 s a frame (4 s for 10 years)", "the date bar says the frame could not be read"],
    ["7-day forecast at the point (Forecast tab; the Overview's next seven days)", "National Weather Service", `<b>Direct:</b> ${A("https://www.weather.gov/documentation/services-web-api", "api.weather.gov")}: the point's forecast in words (12-hour periods) and its forecast grid (forecast rain in mm, max/min °C, chance of rain %). Open data, free for any use`, "2.5 km cell, about 7.7 days", "the tab says why"],
    ["6–10 and 8–14 day outlooks (Forecast tab)", "NOAA Climate Prediction Center", `<b>Direct:</b> NWS map services: the 6–10 and 8–14 day outlooks, asked for the temperature and precipitation outlooks at the point`, "daily", "“no outlook here”"],
    ["Drought indices since 1980 (Overview and History tabs)", `${A("https://www.climatologylab.org/gridmet.html", "gridMET Drought")}, University of Idaho (Abatzoglou 2013)`, `<b>Direct:</b> gridMET's data server, just the point's cell from the SPI, SPEI and PDSI files; scale and offset read from the file`, "4 km, every 5 days, 1980 on, about a week behind", `when the data server has not answered (its check: 2.5 s, or 15 s while the file server cannot be read): the same data files on the University of Idaho's ${A("https://www.northwestknowledge.net/metdata/data/", "file server")} (6–7.5 GB each), reading only the parts that hold the cell (a series about 6–7 MB, PDSI 20 MB; this week's values about 1 MB), when this page can read them (since mid-November 2026 the file server sends no CORS header); else the tab says why, with a reload button that asks the data server again`],
    ["Soil maps: pH, CEC (pH 7), organic matter", "USDA Forest Service gNATSGO 2022 (the soil survey rasterized), CC0", "<b>Direct:</b> imagery.geoplatform.gov image services: a map image for the view, and the image server asked for the value at the point; 0–5, 5–25, 25–50, 50–100 cm", "30 m", "the layer or value is left blank"],
    ["Soil maps: salinity EC (0–25 cm), sodicity SAR (profile maximum)", "UC Davis SoilWeb grids from SSURGO (Walkinshaw, O'Geen and Beaudette; citation requested)", "Pre-built per-state map images, data/states/XX/layer_soil_ec.png and layer_soil_sar.png (tools/build_soilmaps.py)", "800 m", "—"],
    ["Soil maps: total P, K, Ca, Mg, S, Zn, Fe, Mn, Cu, Na", `USGS ${A("https://doi.org/10.3133/ds801", "DS-801")} (Smith et al. 2013), public domain: total, not plant-available`, "<b>Direct:</b> USGS mrdata map server for the map (classes in data/soilchem_legend.json); the 3 nearest sites, found and read from USGS's site records; top 5 cm, A and C horizons", "about one site per 1,600 km²", "the tab says it could not be read"],
    ["Soil maps: total nitrogen", `ISRIC ${A("https://soilgrids.org/", "SoilGrids 2.0")} (Poggio et al. 2021), model, CC BY 4.0`, "<b>Direct:</b> ISRIC's map server for the map; ISRIC asked for the values at the point (mean and 5–95% range, 6 depths to 200 cm), kept in the browser for 15 days as ISRIC's fair use asks; an empty answer is not kept", "250 m", "SoilGrids gives no value at this point (built-up land, water, or gaps); the tab says so"],
    ["Soil tab: chemistry by depth and horizon", "USDA-NRCS SSURGO, public domain", `<b>Direct:</b> ${A("https://sdmdataaccess.nrcs.usda.gov/", "Soil Data Access")}: pH, EC, SAR, ESP, CEC, base saturation, OM, CaCO₃ and gypsum of the major components`, "map units", "the tab says it could not be read"],
    ["Soil tab: nearby lab pedons", "USDA-NRCS Kellogg Soil Survey Laboratory (KSSL), public domain", "<b>Direct:</b> Soil Data Access lab tables: the 8 nearest pedons' surface layer (NH₄OAc K, Ca, Mg, Na; Bray-1, Olsen and Mehlich-3 P; total N and S); each pedon's name shows it on the map", "points, often old", "—"],
    ["Soil maps: watershed boundaries and streams", "USGS Watershed Boundary Dataset; USGS NHDPlus High Resolution; public domain", `<b>Direct:</b> ${A("https://hydro.nationalmap.gov/arcgis/rest/services/wbd/MapServer", "WBD")} and ${A("https://hydro.nationalmap.gov/arcgis/rest/services/NHDPlus_HR/MapServer", "NHDPlus HR")} map images, tile by tile, drawn by the USGS servers with the app's own symbols`, "HU8 to HU12; 1:24,000 flowlines from zoom 12", "the two layers stay empty while The National Map's server is down (the Basin tab reads copies)"],
    ["Basin tab: basin and mean annual runoff", "NHDPlus HR, EROM step A (McCabe-Wolock water balance, 1971–2000): a model; NHDPlus V2's when HR does not answer", `<b>Direct:</b> the HU12 at the point (WBD); its flowlines and sinks inside it; their catchments (500 a request); the whole upstream basin from ${A("https://api.water.usgs.gov/nldi/", "USGS NLDI")}`, "HR catchments; HU12 40–250 km²", `When The National Map's server has not answered in 12 s (the watershed) or 15 s (the streams): the watershed from ${A("https://livingatlas.arcgis.com/", "Esri's Living Atlas")} copy of WBD, or else ${A("https://api.water.usgs.gov/fabric/pygeoapi/", "the USGS water data server")}'s (January 2025); the streams and catchments from NHDPlus V2 (1:100,000) on the USGS water data server. Remembered for 3 hours, so the next place goes straight to the copies; the card names the source used, and says so if all fail`],
    ["Basin tab: design-storm runoff", "NOAA Atlas 14 Vols. 1, 2, 6, 8–12 (every state but OR and WA); MRLC NLCD 2021; SSURGO hydrologic groups", "Pre-built data/states/XX/atlas14.json (tools/build_basins.py); MRLC's land cover grid counted in the HU12; Soil Data Access map units inside the HU12", "0.05° cells; 30 m; map units", "a typed 24-hour depth in OR and WA, which no Atlas 14 volume covers (link to NOAA PFDS); the HU12's soil groups from the backup copy of SSURGO FY2027 (map units counted on its 30 m grid) when Soil Data Access does not answer"],
    ["Basin tab: soil loss estimation (RUSLE method)", "USGS RF7100 R (Wieczorek &amp; LaMotte 2010); SSURGO K, slope, slope length, T; NLCD 2021; P from AH 537 and Foster &amp; Highfill (1983)", "Pre-built data/states/XX/rfactor.json (tools/build_basins.py), the point's COMID from USGS NLDI; DC from the MD and VA files", "NHDPlus V2 catchment; R kept to 1%", "where the point's catchment has none (a sink's, as on playas): the nearest catchment's R, found on the USGS water data server; else a typed R. The HU12's soils (K, slope, slope length, T) from the backup copy of SSURGO FY2027 (map units counted on its 30 m grid, so small map units can be missed) when Soil Data Access does not answer"],
    ["Overview and Basin tab: soil loss (EPA EnviroAtlas)", "U.S. EPA EnviroAtlas: RUSLE for every 30 m cell (2011 land cover; C from MODIS greenness calibrated to NRCS's 2015 NRI; P = 1), summed by HUC12",
      `<b>Direct:</b> ${A("https://www.epa.gov/enviroatlas", "EPA EnviroAtlas")} on EPA's ArcGIS Online: its HUC12 at the point, then that HUC12's soil loss`, "HUC12; 30 m model", "the Basin tab's Soil loss estimation (RUSLE method)"],
    ["Soil maps: soil moisture maps", "NASA SMAP L4 (GMAO); NOAA National Water Model 3.0; NASA SPoRT-LIS and GRACE-DA: models and satellite analyses", `<b>Direct:</b> ${A("https://gibs.earthdata.nasa.gov/", "NASA GIBS")} map tiles (any day since 31 March 2015); NOAA map services (latest hour); NOAA NIDIS drought.gov tiles (latest day or week)`, "9 km daily; 1 km hourly; 3 km daily; 0.125° weekly", "—"],
    ["Soil moisture tab: soil moisture by depth at the point", "ERA5-Land, ECMWF IFS (models); SMAP L4 (satellite + model); National Water Model (model)", `${A("https://open-meteo.com/", "Open-Meteo")} archive and forecast, a re-hosted copy (CC BY 4.0; Copernicus's and ECMWF's own services need a personal key), one retry; <b>Direct:</b> USDA NASS Crop-CASMA data service; National Water Model files on AWS, reading only the parts that hold the point, on request`, "0.1° (since 1950); 9 km (last 92 days); 9 km (since 2015); 1 km", "the card names a source that did not answer"],
    ["Soil moisture tab: soil moisture stations", "USDA NRCS SCAN and SNOTEL; NOAA USCRN: measured, public domain", "Station list pre-built (tools/build_moisture.py); readings from the NRCS AWDB data service and NCEI USCRN daily and hourly files", "sensors 2–40 in or 5–100 cm, hourly; the 3 nearest within 400 km", "the station's block says it could not be read"],
    ["Base maps, names, roads, rivers", "Esri World Imagery (Satellite, the default map) and World Transportation (roads and street names, off at first); USGS The National Map (Topographic; rivers, streams and lakes); the place and county names drawn by the app (U.S. Census Bureau, below)", "Map tiles, direct", "to ~0.5 m", "—"],
    ["Crops grown in each county (Field plan)", "USDA NASS Quick Stats: acres planted (harvested for hay) and yields by county, from the annual county estimates and the 2022 Census of Agriculture; public domain. The census's irrigated acres, as a share of the crop's acres in the county (else over Texas's counties), are shown beside the Field plan's Water choice for information only; the water starts at dryland (rain only) for every crop and place, your own choice counting for that crop at that place during this visit only (rice: flooded). Potatoes (2026-12-07): the 2022 Census's acres harvested by county (NASS's county potato survey has no later year; where the census withholds a county's total but publishes its fresh-market or processing acres, their sum as a lower bound), the 2002 Census's irrigated share (the last with county irrigated potato acres), yields in cwt/acre. Where the census withholds a county's potato acres, the crop card also gives the county's potato acres in USDA NASS's Cropland Data Layer (class 43, CropScape statistics, the mean of 2024 and 2025, where that mean is at least 100 acres), labelled as an estimate from satellite images, with a caution (take the estimate as rough) where NASS's 2023 accuracy check of the layer is low (it had no potato test fields in Texas), where a year has none or the two years differ more than threefold, where the estimate is more than the census leaves for the county, or where the layer's acres in the state differ by more than 10% from NASS's state survey of acres planted (in Texas about 26% low); it does not order the list or pick the crop first", "Pre-built per state from NASS's bulk file and the CropScape statistics (data/fieldplan/XX/county_crops.json, tools/build_county_crops.py; data/fieldplan/cdl/accuracy.json, tools/build_cdl_accuracy.py)", "county; the latest 3 survey years, else the 2022 Census", "the crop table's full list"],
    ["Crop insurance planting dates (Field plan)", "USDA Risk Management Agency, Actuarial Data Master, table A00200: earliest and final planting dates and the end of late planting; public domain; potatoes, commodity 0084, every type (2026-12-07)", "Pre-built per state (data/fieldplan/XX/rma_dates.json, tools/build_rma_dates.py)", "county, crop, irrigated or not", "not shown"],
    ["Recommended planting windows (Field plan)", "Texas A&amp;M AgriLife Extension guides, each window cited where it is shown (potatoes: AgriLife's Texas Potatoes, c. 1998, by production area, its Valley and statewide home-garden guides, and El Paso County's home-garden planting calendar, 2012)", "Typed in from the guides (data/fieldplan/TX/agrilife_windows.json), by USDA NASS crop district", "region of the state", "the crop insurance dates"],
    ["Crop coefficients, stage lengths, roots and depletion (Field plan)", `FAO Irrigation and Drainage Paper 56 (Allen et al. 1998; © FAO, used with acknowledgement, non-commercial); machine-readable from USDA-ARS ${A("https://github.com/kthorp/pyfao56", "pyfao56")} (CC0); critical stages: NRCS NEH 652 Table 3-1 and extension guides; potato (2026-12-07): FAO-56 Table 11's (semi-)arid row, 115 days, with Texas A&amp;M AgriLife's 100–120 days to harvest and Roberts's 26.7 in of water, NEH 652 Tables 3-1 and 3-3, FAO-66 Table 2`, "data/fieldplan/crops.json, with each crop's sources", "per crop", "—"],
    ["Weather for the field plan's water balance", "gridMET (University of Idaho): daily rain, grass reference ET₀, low temperature, minimum humidity and wind", "<b>Direct:</b> THREDDS OPeNDAP, five series at the point over the last 30 seasons (about 10 s, once per point)", "4 km, daily", "NASA POWER daily (0.5°; ET₀ worked out here) when gridMET's THREDDS server does not answer (its check waits up to 15 s while the file server cannot be read; no wait for 6 hours after it failed)"],
    ["County at the point (Field plan)", "U.S. Census TIGERweb", "<b>Direct:</b> a point query of its counties layer", "county", "the soil survey's county for the map unit"],
    ["Irrigation system efficiency (Field plan)", "Texas A&amp;M AgriLife B-6113 (2011, Table 1); NRCS NEH 652 ch. 6 (Table 6-4); TWDB Agricultural BMP 5.5; TexasET grower's guide; NRCS NEH 623 Table 2-51", "data/fieldplan/params.json (with the plan's other set values, each with its source): a planning value for each system and the range across the sources, both shown", "per system", "—"],
    ["Liquid fertilizers' weight a gallon (Field plan, Fertilizer to buy)", "Illinois Agronomy Handbook ch. 9 (University of Illinois Extension, 2021) p. 17: UAN 32 11.05 lb, UAN 28 10.7 lb; Wisconsin A2809 (UW-Extension, 2012) p. 87, as California's FREP sunflower guide (CDFA, UC Davis): 10-34-0 11.6 lb (Mississippi State P2647, Georgia SB 62, the Mid-Atlantic Nutrient Management Handbook and SDSU S-0005-13 print 11.4 to 11.7)", "data/fieldplan/params.json products (lbPerGal, each with its source): a liquid's gallons an acre beside its pounds; your own liquid's weight as you type it", "per product", "a grade revised: no gallons"],
    ["Crops grown map (Field plan)", "USDA NASS Cropland Data Layer 2025 and 2024; public domain", "<b>Direct:</b> NASS CropScape map service (WMS in latitude and longitude, drawn on the map) and its legend image; off until turned on in Layers", "field by field", "the map stays empty"],
    ["Crops grown map, % of area (Field plan legend)", "USDA NASS CropScape statistics (GetCDLStat): acres by class, Texas and each county, 2024 and 2025; public domain", "Pre-built (data/fieldplan/cdl/TX.json, tools/build_cdl_stats.py), as CropScape sends no CORS header; a boundary's counties from Census TIGERweb, direct", "Texas exact; a boundary estimated from its counties", "the % column says it could not be measured"],
    ["Fertilizer from a soil test (Field plan, Texas)", "Texas A&amp;M AgriLife Soil, Water and Forage Testing Laboratory: its nutrient recommendation tables (2012; potatoes from its vegetable tables) and Soil Fertility Recommendation Calculator (2023); AgriLife's Cotton N Calculator", "Pre-built (data/fieldplan/TX/swftl.json, tools/build_swftl.py) from the lab's PDFs and the calculators' formulas", "per crop and yield goal (potatoes: early or late variety, no yield goal)", "not shown outside Texas"],
    ["Nitrogen credits, timing, lime and micronutrients (Field plan, Texas)", "Texas A&amp;M AgriLife Extension publications, each statement cited where shown", "data/fieldplan/TX/n_guidance.json (tools/build_n_guidance.py)", "Texas", "—"],
    ["Crop stages by growing degree days (Field plan)", `Land-grant Extension guides' GDD to each stage: Ohio State AGF-0101 (2023) and Purdue AY-312-W (2003) for corn, with K-State C-560 (2007) and ${A("https://ndawn.ndsu.nodak.edu/help-corn-growing-degree-days.html", "NDAWN")} (NDSU) on the 86/50 method, Texas AgriLife's South &amp; Central Texas sorghum handbook (2013), UT PB 1830 (2015) and LSU 3661 (2018) for cotton, University of Idaho BUL 827 (2004) for winter wheat's fall stages, ${A("https://www.uaex.uada.edu/publications/pdf/mp192/mp192.pdf", "Arkansas MP192")} (2018) for rice, NDSU A1995 (2020) for sunflower, NC State AG-331 (2026), Clemson (2026) and Virginia (2025) peanut guides, the Illinois Agronomy Handbook (2026) on soybean and day length, PNW708 (2024) and Penn State (2026) for alfalfa's base; this season's daily highs and lows (PRISM or gridMET) and PRISM's 1991–2020 normals`, "data/fieldplan/gdd_stages.json (typed in, each value with its source and page; each crop's maturity stage as its own guide names it, for the Expected crop maturity line, in view above the part's fold, where the choices and the stage table wait until opened); the days read directly: one request for the place (the last 400 days, the Rain and Temperature tabs' Data choice) and the normals the Rain and Temperature tabs use; never stored", "point; this season, then normal days", "dates from the normals alone, or stages after the last day left undated, said in the part"],
    ["Fertigation, N through the water (Field plan, Texas)", "Texas A&amp;M AgriLife guides (the Amarillo corn N guide, 2008, its Internet Archive copy; SCS-2009-1, S16-6/05 and, for subsurface drip (since 2026-12-22), the High Plains drip and nutrient guides and N calculator for cotton; the South &amp; Central Texas sorghum handbook, 2013, and B-6048; Texas Row Crops, 2022; the soil lab's N table comments; the 2023 wheat topdress guide; the 2001 chemigation slides), 16 TAC 76.107 (TDLR) and NRCS Texas 590 (since 2026-12-22 also its rule on frozen, snow-covered or saturated soil); for corn on subsurface drip a marked line on Kansas State's practice; stage timing from Ohio State AGF-0101, Purdue's Grain Fill Stages and Mississippi P3951; UAN gallons: UAN 32 from Texas's S16-6/05 p. 2, UAN 28 from the Illinois Agronomy Handbook (another state's guide, marked so where cited; Illinois' 3.5 and WSU EM022E's worked-out 3.55 shown beside UAN 32)", "data/fieldplan/TX/fertigation.json (typed in 2026-12-21, subsurface drip 2026-12-22, each step with its source, page and research rows); the stage dates as the crop stages', from the same weather and normals; the season's N from the Fertilizer tab; never stored", "Texas; irrigated fields", "a line that the guides give no fertigation split for the crop or, since 2026-12-22, for the irrigation system chosen (with their lines for that system), with the Texas rules (since 2026-12-21) and the UAN figures (since 2026-12-22)"],
    // revised values: how many are approved, and a fold with those for Texas (fillRev, below)
    ["Revised values (Field plan)", "Values suggested by Extension, faculty and research staff, growers and crop advisers, each citing a published source (or, for staff, given as their own expert judgement), and approved on the Reviewer page by the app's moderators; names shown with their consent", "the review service's approved values (read when the Field plan opens), data/fieldplan/revisions.json (the crop table and the plan's own values) and data/fieldplan/TX/revisions.json (Texas's own files), laid over the guide's files when the Field plan is drawn, the guide's value shown beside each; your own revised values stay in your browser", '<span data-m-rev>reading…</span>', "the guide's values"],
    ["Visitor counts", "Cloudflare Web Analytics, free", "js/stats.js loads Cloudflare's beacon on the published site only (spa off); Cloudflare does not log query strings, so no location is kept", "—", "—"],
    ["Soil map-unit lines", "USDA-NRCS SSURGO", "Soil Data Access map server, direct (zoom 13+)", "—", "—"],
    ["Land cover by year (time slider on the land cover map)", "USGS Annual NLCD, Collection 1", "<b>Direct:</b> USGS EROS map server, one year a frame", "30 m, yearly, 1985 on", "NLCD 2021 stays on the map"],
    ["Animated GIF of a time slider's range", "The map's frames as the browser draws them", "Encoded in the browser by gifenc 1.0.3 (MIT), loaded from jsDelivr the first time; never uploaded", "at most 120 frames, 640 px wide", "—"],
    ["Place suggestions while typing; the names on the map", "U.S. Census Bureau 2020 Gazetteer; 2024 city and town population estimates", "Pre-built lists, data/places.txt (tools/build_places.py) and data/names (tools/build_names.py)", "—", "—"],
    ["ZIP codes while typing", "U.S. Census Bureau 2020 ZIP Code Tabulation Areas", "Pre-built list, data/zips (tools/build_zips.py): no server asked", "—", "a ZIP code not in the list is looked up on OpenStreetMap (Nominatim) on Enter"],
    ["Streets, addresses and other place searches", "OpenStreetMap contributors", "<b>Direct:</b> Photon (komoot) for streets and addresses while typing; Nominatim on Enter and to find a house number on a street, at most one request a second, each answer kept for the session", "—", "Photon not answering: Enter still searches with Nominatim"],
    ["Practice recommendations", "Texas: NRCS Texas FOTG standards, Texas A&M AgriLife, TxDOT, WAFWA, published trials. Other states: the state's NRCS FOTG standards and guidance (Kansas and a few western states also extension and other official public pages)", "Texas encoded in js/practices.js from docs/RESEARCH.md; other states in data/practices/XX.json (tools/fetch_efotg.py, tools/build_practices.py)", "48 contiguous states and DC; every statement cited", "—"],
  ];

  /* [quantity, equation, terms and units, where the app uses it, source, status] */
  const EROD = [
    ["Bare-field potential soil loss (WEQ step E3)", "E = I × K × C / 100,&nbsp; K = 1",
      "E: t/ac/yr; I: soil erodibility index (t/ac/yr); K: ridge-roughness factor (1 = smooth); C: climatic factor (%). Wide, bare, unsheltered field.",
      "Overview risk card; statewide susceptibility map", "Woodruff &amp; Siddoway 1965; NRCS National Agronomy Manual Part 502", USED],
    ["Climatic factor", "C = 34.483 · v³ / PE²",
      "v: mean annual wind speed at 30 ft (mph); PE: Thornthwaite index. Garden City, KS = 100.",
      "Site C is NRCS's published value for the map unit. A county SSURGO gives no usable value (none, 0, or Michigan's Upper Peninsula 100) takes this equation with NASA POWER, times 1.64 (the median ratio of official to formula C over the 1,518 rated counties), on the map and at its points; it runs low in the mountain West", "Chepil, Siddoway &amp; Armbrust 1962", USED],
    ["Thornthwaite precipitation-effectiveness index", "PE = Σ<sub>12 months</sub> 115 [ P / (T − 10) ]<sup>10/9</sup>",
      "P: monthly precipitation (in, minimum 0.5); T: monthly mean temperature (°F, minimum 28.4).", "C where SSURGO gives a county no usable value", "Thornthwaite 1931; NAM Part 502", USED],
    ["Erodibility index (highly erodible land, wind)", "EI = C · I / T&nbsp; (C as a fraction)",
      "T: tolerable soil loss from SSURGO (t/ac/yr). EI ≥ 8 meets the wind criterion for highly erodible land.", "Overview risk card", "7 CFR 12.21; NRCS NFSAM", USED],
    ["Wind Erodibility Group and I from the surface layer", "WEG = f(texture, CaCO₃, coarse fragments) → I",
      "Texture guide: WEG 1 sands (I 160–310) · 2 loamy sands (134) · 3 sandy loams (86) · 4 clays (86) · 4L calcareous loams (86) · 5 noncalcareous loams (56) · 6 noncalcareous clayey loams (48) · 7 noncalcareous silts (38) · 8 rock-covered or wet (0); full definitions under Classes and scales. Not applied: iron-rich mineralogy, andic material, wetness, Folists. Calcareous = CaCO₃ ≥ 5% (app proxy for strong effervescence). Coarse fragments (% by volume: SSURGO's fragment volume, else its sieve weight % converted with the bulk density, at least the class of a modifier such as STV) 15–35% → one group less erodible (the next lower I, 86 → 56), 35–60% → two, > 60% → I = 0; sands and loamy sands move less.",
      "Soil tab, when an edit to the surface layer changes what these rules give (otherwise SSURGO's own WEG and I are kept)", "NRCS National Soil Survey Handbook, Part 618, §618.93 (2024)", USED],
    ["Texture class", "USDA texture triangle (sand, silt, clay %)", "Sand-size modifier (e.g. fine sandy loam) kept from the survey when the family is unchanged.",
      "Soil tab", "Soil Survey Manual (USDA Handbook 18, 2017)", USED],
    ["Risk classes", "E &lt; 10 Low · 10–40 Moderate · 40–80 High · 80–150 Very high · ≥ 150 Extreme",
      "t/ac/yr; roughly 2, 8, 16 and 30 times T = 5. The exact E is classed, in every display unit; where rounding to whole numbers would carry it across an edge it is shown with one decimal (39.6, Moderate, not 40).", "Overview risk card; area analysis; Practices", "App convention, not NRCS classes", USED],
    ["Area share of a WEG or risk class", "share<sub>k</sub> = Σ<sub>points</sub> Σ<sub>components</sub> (pct / 100) · [class = k] &nbsp;/&nbsp; Σ<sub>points</sub> Σ<sub>components</sub> (pct / 100)",
      "About 20,000 stratified random points inside the boundary (up to 70,000 on areas over 500 km²; seeded, so the same area gives the same answer). Points on a building, a road (within its class half-width) or water, outside the chosen states, or without soil data are left out; each map unit is split by its component percentages; components without a WEG are reported separately. Acres = share × analysed acres; mean I and E are weighted the same way, with E = I × C / 100; C is the county estimate where SSURGO gives the county no usable value, else the map unit's NRCS climatic-factor C, else the county's or survey area's.",
      "Field or area analysis", "App", USED],
    ["Area grid", "cells from 20 cm up: square, turned, hexagonal or your own;&nbsp; a cell's value = what lies at its centre, or weighted over 25 points in it",
      "Soil from the map units' components on chosen layers (a layer below the end of a profile is blank), weather as the means of the 4 km or coarser cell around it. Finer cells line up with other grids; they add no detail. GeoTIFF, shapefile, GeoJSON, CSV. Laid out in UTM (WGS 84 or NAD83), CONUS Albers or Web Mercator; shapefile and CSV in that, WGS 84 or NAD83 longitude and latitude, Web Mercator or a pasted proj4 definition, with an ESRI .prj; GeoJSON always WGS 84. The data sheet's model files, written once for each soil (a map unit's main soil, or its soils weighted by their %), weather cell and run, linked to the cells by soil_id, wx_id and run_id.", "Field or area analysis", "App; Karney 2011; Snyder 1987", USED],
    ["Road half-widths", "S1100 15 m · S1200 9 m · S1400 5 m · S1630 6 m · S1640 4 m · S1730/S1740/S1750 3 m · S1500 2 m · paths 1.5 m · other 4 m",
      "Census TIGER road class (MTFCC): pavement plus shoulders, measured from the centreline. A point closer than this to a road is “on the road”.", "Area analysis; map-click check", "App", USED],
    ["RWEQ erodible fraction", "EF = (29.09 + 0.31 Sa + 0.17 Si + 0.33 Sa/Cl − 2.59 OM − 0.95 CaCO₃) / 100",
      "Sa, Si, Cl: sand, silt, clay (%); OM, CaCO₃ (%). EF: fraction of dry aggregates &lt; 0.84 mm. Fitted on soils with Sa 5.5–93.6, Si 0.5–69.5, Cl 5–39.3, Sa/Cl 1.2–53, OM 0.18–4.79, CaCO₃ 0–25.2.",
      "Soil tab, as an independent check on WEG", "Fryrear et al. 1994; Fryrear et al. 1998 (RWEQ)", CHECK],
    ["RWEQ soil crust factor", "SCF = 1 / (1 + 0.0066 Cl² + 0.021 OM²)", "Cl: clay (%); OM (%). Lower SCF = stronger crust, less erosion.",
      "Soil tab", "Fryrear et al. 1998 (RWEQ)", CHECK],
    ["Flat cover and erosion", "SLR = e<sup>−0.0438 · SC</sup>",
      "SC: % of soil surface covered; SLR: soil-loss ratio vs bare. The app uses the extension table: 10% cover → 35% less erosion, 30% → 70%, 50% → 85%, 70% → 93%.",
      "Practices tab cover targets (≥ 60% on WEG 1–2, ≥ 40% on WEG 3–4L, ≥ 30% otherwise)", "Fryrear 1985; NebGuide G1537", USED],
    ["Residue needed for a target loss", "residue = E-table ratio × (site E / table E)",
      "NAM Exhibit 502-1 ratios for I 86, C 100, wide field, scaled to the site's E. Approximate.", "Practices tab residue table", "NRCS NAM Exhibit 502-1", USED],
    ["Barrier and ridge spacing", "barrier spacing ≤ 10 H · windbreak protects 10 H leeward + 2 H windward · ridge spacing ≤ 4 × ridge height",
      "H: barrier height. Barriers ≥ 1.5 ft tall, 40–50% porous; trap strips ≥ 15 ft wide.", "Practices tab", "NRCS Texas standards 603, 380, 588, 589C", USED],
    ["RWEQ weather factor", "WF = Wf · (ρ / g) · SW · SD,&nbsp; Wf = Σ U₂ (U₂ − Uₜ)² · N<sub>d</sub> / N",
      "U₂: wind at 2 m (m/s); Uₜ = 5 m/s; ρ: air density; g = 9.81 m/s²; SW: soil wetness; SD: snow-free fraction; N<sub>d</sub>: days in period; N: observations.",
      "Not computed. The app's monthly risk index uses the same idea: wind energy above threshold × dryness.", "Fryrear et al. 1998 (RWEQ)", REF],
    ["RWEQ transport capacity and field length", "Q<sub>max</sub> = 109.8 (WF · EF · SCF · K′ · COG) · s = 150.71 (WF · EF · SCF · K′ · COG)<sup>−0.3711</sup> · Q(x) = Q<sub>max</sub> [1 − e<sup>−(x/s)²</sup>]",
      "Q: kg/m; s: critical field length (m); K′: roughness; COG: crop and residue factors; x: distance downwind (m).",
      "Not computed: needs field length, roughness and cover. NRCS designs fields with WEPS.", "Fryrear et al. 1998 (RWEQ)", REF],
  ];

  const WIND = [
    ["Erosive threshold", "uₜ = 8 m/s at 10 m", "≈ 13 mph at 1 ft ≈ 18 mph at 30 ft. Adjustable 5–12 m/s on the Wind tab.", "All erosive-wind metrics", "Lyles &amp; Krauss 1971; NAM Part 502", USED],
    ["Erosive hours", "N<sub>m</sub> = (n<sub>u ≥ uₜ</sub> / n) × 24 × days<sub>m</sub>", "n: hours with data in month m (normalizes station gaps).", "Overview, Wind tab", "App", USED],
    ["Erosive wind energy", "E<sub>m</sub> = Σ u² (u − uₜ), scaled to a full month", "u: hourly 10 m wind (m/s).", "Risk index, rose, prevailing direction", "After Bagnold 1941 (cubic transport); app", USED],
    ["Dryness", "D = clamp( (ET₀ − P) / ET₀, 0, 1 )", "P: precipitation; ET₀: grass reference ET (mm/month), gridMET.", "Risk index", "App, after FAO 1979", USED],
    ["Monthly risk index and red months", "R<sub>m</sub> = E<sub>m</sub> × D<sub>m</sub>,&nbsp; share<sub>m</sub> = R<sub>m</sub> / Σ R", "Red: share ≥ 10% (8.3% if even); amber ≥ 6.7%. Only for a period covering all 12 months: with fewer, the shares are of the months covered and no month is ranked.", "Month strip, seasonal chart, Practices calendar", "App convention", USED],
    ["Gust days", "daily max gust ≥ 17.9 m/s (40 mph)", "Blowing-dust days.", "Wind tab", "App", USED],
    ["Period", "last 10 complete calendar years, or your own dates (30 days or more inside the model's record, 20 or more of them in one calendar month)", "MERRA-2 from 2001, ECMWF from 1979, both up to a few days ago; days run midnight to midnight in the location's state's standard time (no daylight saving; Texas: CST, UTC−6). Monthly values need 480 hours or more; yearly totals need all 12 months; the trend needs 5 complete years. The page address keeps the period and the model. If the chosen model fails, the other one is used for the same dates, or for as many of them as its record holds.", "Wind tab, Overview", "App", USED],
    ["Log-law height conversion", "u₂ = u<sub>z</sub> · 4.87 / ln(67.8 z − 5.42) → u₂ = 0.748 u₁₀", "z: measurement height (m).", "FAO climatic index", "Allen et al. 1998, FAO-56 Eq. 47", USED],
    ["FAO wind-erosion climatic index", "C<sub>FAO</sub> = (1/100) Σ<sub>months</sub> u₂³ · (ET₀ − P)/ET₀ · d", "u₂: mean monthly wind at 2 m (m/s); d: days. Months with P &gt; ET₀ count as 0.", "Wind tab", "FAO 1979", USED],
    ["Sand drift potential", "DP = Σ V² (V − Vₜ) / N,&nbsp; Vₜ = 12 kt", "V: hourly wind at 10 m (knots); N: all hours. RDP: length of the vector sum; RDD: its direction. DP &lt; 200 low, 200–399 intermediate, ≥ 400 high (VU).",
      "Wind tab", "Fryberger &amp; Dean 1979", USED],
    ["Prevailing erosive direction", "sector k with max 0.5 E<sub>k−1</sub> + E<sub>k</sub> + 0.5 E<sub>k+1</sub>", "16 sectors of 22.5°. Barrier and strip rows run at that direction + 90°. None when no hour reaches the threshold.", "Overview, Wind tab, Practices", "App", USED],
    ["Resultant transport direction", "atan2( Σ E sin(θ + 180°), Σ E cos(θ + 180°) )", "θ: direction the wind blows from.", "Overview, Wind tab", "App", USED],
    ["Trend", "b = Σ(x − x̄)(y − ȳ) / Σ(x − x̄)²,&nbsp; t = b / SE(b)", "y: erosive hours per year; x: year. Significant if |t| &gt; t<sub>0.975, n−2</sub>.", "Wind tab", "Ordinary least squares", USED],
    ["Calibration to the nearest station (quantile mapping)", "u′ = F<sup>−1</sup><sub>obs, m</sub>( F<sub>model, m</sub>(u) )",
      "F: empirical distribution for calendar month m, 101 quantiles 0.1–99.9%, trained on the model at the station's cell vs the station, same hours; beyond the ends u′ = u · q<sub>obs</sub>/q<sub>model</sub>. Applied to the model at the site. Gusts mapped the same way, always to an airport. A mesonet tower, when switched on, trains on its latest complete years only.",
      "Wind tab default", "Panofsky &amp; Brier 1968; Themeßl et al. 2011", USED],
    ["Station hourly series and QC", "report nearest each whole hour (routine METAR, FM-15)", "Dropped: u &gt; 40 m/s, gust &gt; 55 m/s or below u, NCEI quality codes 2, 3, 6, 7. Mesonet towers (when on): the :00 value; runs of 6+ hours at one non-zero speed or 3+ calm hours dropped; skipped when they record &lt; 0.85 times the airport's hours ≥ 8 m/s, each relative to the model.", "Calibration, station-only option", "App", USED],
    ["Model vs station statistics", "bias = mean(u<sub>model</sub> − u<sub>obs</sub>) · RMSE = √mean((u<sub>model</sub> − u<sub>obs</sub>)²) · Pearson r", "Same hours at the station.", "Comparison card", "Standard", USED],
    ["Grass reference ET₀ (computed by gridMET)", "ET₀ = [0.408 Δ (R<sub>n</sub> − G) + γ (900 / (T + 273)) u₂ (e<sub>s</sub> − e<sub>a</sub>)] / [Δ + γ (1 + 0.34 u₂)]",
      "ASCE standardized Penman–Monteith, daily, short grass: Δ slope of vapor-pressure curve, R<sub>n</sub> net radiation, G soil heat flux, γ psychrometric constant, e<sub>s</sub> − e<sub>a</sub> vapor-pressure deficit.",
      "Dryness factor, moisture chart", "ASCE-EWRI 2005; Abatzoglou 2013", USED],
    ["Grass reference ET₀ from NASA POWER (computed in the app)", "same Penman–Monteith form, daily: R<sub>n</sub> = 0.77 R<sub>s</sub> − R<sub>nl</sub>; e<sub>a</sub> from dew point; γ from elevation",
      "FAO-56 Eqs. 6–21 and 37–40 with POWER T<sub>max</sub>, T<sub>min</sub>, dew point, 2 m wind and all-sky solar radiation R<sub>s</sub> (MJ m⁻² d⁻¹). At Lubbock it runs 5% above gridMET (1,984 vs 1,886 mm/yr) with the same monthly pattern.",
      "When gridMET fails", "Allen et al. 1998 (FAO-56)", FALLBACK],
    ["Hargreaves ET₀", "ET₀ = 0.0023 (R<sub>a</sub> / 2.45)(T + 17.8) √(T<sub>max</sub> − T<sub>min</sub>)", "R<sub>a</sub>: extraterrestrial radiation, FAO-56 Eq. 21; T in °C.",
      "Only for days of NASA POWER or your weather file missing radiation, dew point or wind", "Hargreaves &amp; Samani 1985", FALLBACK],
  ];

  const SOIL = [
    ["Wilting point (Saxton &amp; Rawls)", "θ₁₅₀₀ₜ = −0.024S + 0.487C + 0.006OM + 0.005 S·OM − 0.013 C·OM + 0.068 S·C + 0.031;&nbsp; θ₁₅₀₀ = θ₁₅₀₀ₜ + (0.14 θ₁₅₀₀ₜ − 0.02)",
      "S, C: sand and clay fractions (scaled to 1 together if above); OM: % (capped at 8). Kept physical: θ₁₅₀₀ ≥ 0.01, θ₃₃ ≥ θ₁₅₀₀ + 0.01, θ<sub>S</sub> ≥ θ₃₃ + 0.01, with ρ<sub>B</sub> and K<sub>s</sub> from these.", "Surface layer with edited sand, silt, clay or OM (a pH edit alone keeps the survey's); blanks in your own soil", "Saxton &amp; Rawls 2006", USED],
    ["Field capacity", "θ₃₃ₜ = −0.251S + 0.195C + 0.011OM + 0.006 S·OM − 0.027 C·OM + 0.452 S·C + 0.299;&nbsp; θ₃₃ = θ₃₃ₜ + (1.283 θ₃₃ₜ² − 0.374 θ₃₃ₜ − 0.015)", "", "Surface layer with edited texture or OM", "Saxton &amp; Rawls 2006", USED],
    ["Saturation", "θ<sub>S−33t</sub> = 0.278S + 0.034C + 0.022OM − 0.018 S·OM − 0.027 C·OM − 0.584 S·C + 0.078;&nbsp; θ<sub>S−33</sub> = θ<sub>S−33t</sub> + (0.636 θ<sub>S−33t</sub> − 0.107);&nbsp; θ<sub>S</sub> = θ₃₃ + θ<sub>S−33</sub> − 0.097S + 0.043", "", "Surface layer with edited texture or OM", "Saxton &amp; Rawls 2006", USED],
    ["Bulk density", "ρ<sub>B</sub> = (1 − θ<sub>S</sub>) × 2.65", "g/cm³.", "Surface layer with edited texture or OM", "Saxton &amp; Rawls 2006", USED],
    ["Saturated conductivity", "B = (ln 1500 − ln 33) / (ln θ₃₃ − ln θ₁₅₀₀);&nbsp; K<sub>s</sub> = 1930 (θ<sub>S</sub> − θ₃₃)<sup>3 − 1/B</sup>", "K<sub>s</sub> in mm/h.", "Surface layer with edited texture or OM", "Saxton &amp; Rawls 2006", USED],
    ["Plant-available water", "AWC = DUL − LL", "cm³/cm³; shown in the AWC unit of the units table.", "Soil tab, Horizons", "—", USED],
    ["Organic carbon; total N", "OC = OM / 1.724;&nbsp; N ≈ OC / 10, at most 0.5%", "%.", "Soil tab, .SOL export", "Van Bemmelen factor; DSSAT convention", USED],
    ["Saturation check", "SAT = <code>wsatiated_r</code>/100, else Saxton–Rawls, else 1 − ρ<sub>B</sub>/2.65;&nbsp; SAT ≥ DUL + 0.01", "", "Soil tab", "DSSAT convention", USED],
    ["Unit conversions", "K<sub>sat</sub> (cm/h) = µm/s × 0.36 · coarse fragments = 100 − % passing #10 sieve", "", "Soil tab", "—", USED],
    ["Root growth factor", "SRGF = 1 (layer ending ≤ 15 cm), else exp(−0.02 × mid-depth); 0 below a restrictive layer", "Depth in cm.", "Soil tab, .SOL export", "DSSAT convention", USED],
    ["Stage-1 evaporation limit", "U = 4 for sand and loamy sand · 8 for clay, silty clay and sandy clay · 6 for the other classes", "U in mm, by the surface texture class.", "DSSAT, APSIM files", "HC27 generic soils (Han et al. 2019); CSM default 6", USED],
    ["Drainage rate", "very poorly 0.01 · poorly 0.05 · somewhat poorly 0.25 · moderately well 0.40 · well 0.60 · somewhat excessively 0.75 · excessively 0.85", "Fraction per day.", ".SOL export", "DSSAT convention", USED],
    ["Runoff curve number", "A 61/64/68/71 · B 73/76/80/83 · C 81/84/88/91 · D 84/87/91/94", "By hydrologic group (second letter of dual groups) and slope 0–2, 2–5, 5–10, &gt; 10%.", ".SOL export", "NRCS NEH Part 630; DSSAT", USED],
    ["Slope and aspect from the DEM", "slope = 100 √(g<sub>x</sub>² + g<sub>y</sub>²),&nbsp; g<sub>x</sub> = (z<sub>E</sub> − z<sub>W</sub>) / 2Δx,&nbsp; aspect = atan2(−g<sub>x</sub>, −g<sub>y</sub>)", "Elevations 100 m N, S, E and W of the point.", "Header, Overview, soil profile", "Finite differences", USED],
  ];

  /* model files from the data sheet: [quantity, equation, terms, used for, source, status] */
  const FILES = [
    ["Daily weather (gridMET)", "T = K − 273.15;&nbsp; R<sub>s</sub> (MJ/m²/d) = W/m² × 0.0864;&nbsp; e<sub>a</sub> = q p / (0.622 + 0.378 q);&nbsp; u₂ = 0.748 u₁₀",
      "q: specific humidity; p: air pressure from elevation (FAO-56 Eq. 7). ET₀ = gridMET's grass reference (ASCE standardized).", "All model files", "Abatzoglou 2013; Allen et al. 1998", USED],
    ["Daily weather (PRISM)", "rain, T<sub>max</sub>, T<sub>min</sub> of calendar day D = PRISM's date D + 1;&nbsp; R<sub>s</sub>, humidity, wind from gridMET;&nbsp; ET₀ by FAO-56 Penman–Monteith",
      "PRISM's day ends at 1200 UTC on its date, so it is mostly the day before: in 2023 T<sub>max</sub> against 7 airports has r 0.993–0.998 shifted, 0.88–0.96 as labelled. So files differ by a day from PRISM's own. Read through ACIS GridData, grid 21; its last six months are provisional.", "All model files", "PRISM Group, Oregon State University; NOAA RCC ACIS", USED],
    ["Daily weather (NASA POWER or your file)", "ET₀ by FAO-56 Penman–Monteith; Hargreaves (Eq. 52) on days without radiation, dew point or wind",
      "Your file: °C/°F, mm/in, MJ/W/kW/langley/kWh, m/s/mph/km/h/kn; wind at any height moved to 10 and 2 m with the log law (z₀ = 0.03 m). A column's name can state its unit and a wind column its height, as the template the sheet makes does (tmax (F), wind at 3 m (mph)); the choices in the sheet apply to the others. Excel is read as stored values; blank or text cells and codes of −99 or below are missing; “T” rain is 0; columns are found by name and the sheet lists them; a Campbell TOA5 daily record stamped at midnight is the day before; rows through the day are summarised, rain as amounts, a daily value repeated on each row, a running daily total, a running total that resets at another hour, or a season total, as its rows and name show, with a note. Rain named as a year's or a season's running total (YTD, year to date, season, year, water year) is read only as one: each day's rain is what it rose by, a reset (at most once a year) starts a new total, and the note gives the days it starts again; one so named that does not read as a running total (it falls more often, holds one value throughout, or is often blank) is refused with the reason. A month-to-date total is not read. ET₀ is the file's own grass-reference column where it has one (never ETr, pan evaporation or PET), else FAO-56 from its columns after any gap filling, with R<sub>s</sub> from the temperature range (Eq. 50) on days without it and Hargreaves on days without humidity or wind; the README counts the days. gridMET's ET₀ is not copied in.", "All model files", "Allen et al. 1998", USED],
    ["Dates", "the chosen dates, cut to the source's record", "gridMET 1979 to about 2 days ago; PRISM 1981 to about 3 days ago; NASA POWER 1981 to about 8 days ago; your file its own days, unless gaps are filled from gridMET. The status line and README say when dates were left out.", "All model files", "App", USED],
    ["Humidity from relative humidity", "e<sub>a</sub> = [e°(T<sub>min</sub>) RH<sub>max</sub> + e°(T<sub>max</sub>) RH<sub>min</sub>] / 200, else e<sub>a</sub> = RH<sub>mean</sub>/100 × [e°(T<sub>max</sub>) + e°(T<sub>min</sub>)] / 2",
      "e°(T) = 0.6108 exp(17.27 T / (T + 237.3)) kPa; dew point from e<sub>a</sub>.", "Your weather file", "FAO-56 Eqs. 11, 17, 19", USED],
    ["Values taken as missing", "rain, R<sub>s</sub>, humidity, vapour pressure or wind &lt; 0;&nbsp; R<sub>s</sub> &lt; 0.1 or &gt; 50 MJ/m²;&nbsp; T outside −60…60 °C;&nbsp; T<sub>max</sub> = T<sub>min</sub> = 0, with all zeros on that row",
      "Your file: −99 and below, 999, 9999 and 6999 are gaps on reading, unless the column's unit can hold them; the reader's notes and each README count them.", "All model files", "App", USED],
    ["CENTURY weather .wth", "prec (cm/month) = Σ valid days' rain / 10 × days in month / valid days;&nbsp; tmin, tmax = means of the days with both;&nbsp; −99.99 under 20 valid days",
      "format(a4,6x,12f7.0), whole calendar years. The model fills flagged temperature from TMN2M, TMX2M, and draws flagged rain from PRECIP, PRCSTD, PRCSKW.", "CENTURY .wth", "Century 4.0 weathr.f, wthini.f", USED],
    ["CENTURY climate lines", "mean;&nbsp; var = Σx²/n − mean²;&nbsp; skew = (Σx³/n − 3 mean var − mean³) / var<sup>1.5</sup>",
      "On monthly values: population variance. From the chosen dates with 10 years in each month, else 10 complete years read for them.", "CENTURY and DayCent .100", "FILE100 f_wthr.c", USED],
    ["CENTURY soil", "SAND, SILT, CLAY, BULKD, PH: top 20 cm of mineral soil;&nbsp; AWILT, AFIEL per ADEP layer, AFIEL ≥ AWILT + 0.01;&nbsp; b = Σ (OM/1.724) BD (1 − CF/100) Δz × 100 g C/m², split .03, .44, .53",
      "Thickness-weighted (our choice; no source gives one). Layers assume ADEP 15, 15, 15, 15, 30, 30, 30, 30 cm; NLAYER is the nearest boundary to the soil's thickness, at most 8. Without OM: IVAUTO 1 (Burke), floored at 500 g C/m². Plant and nutrient lines are NREL's Colorado shortgrass sample. CF: coarse fragment volume, so b counts the fine earth only. The app never runs CENTURY: the files are written for you to run in the model.", "CENTURY .100", "CENTURY Workbook; Century 4.0 sitein.f, prelim.f, h2olos.f", USED],
    ["DayCent weather .wth", "rain (cm) = mm / 10;&nbsp; R<sub>s</sub> (langley/day) = MJ/m² × 23.9006;&nbsp; u₂ (mph) = m/s × 2.23694;&nbsp; −99.99 on days outside the dates",
      "One row a day, 1 January to 31 December, as the model checks month and day of the year. Solar radiation, humidity and wind only when every row has them (usexdrvrs 1). Flagged temperature takes TMX2M, TMN2M; flagged rain is 0.", "DayCent .wth", "DailyDayCent Dec 2016 getwth.f", USED],
    ["DayCent soils.in", "row = Σ w<sub>i</sub> x<sub>i</sub> / Σ w<sub>i</sub>;&nbsp; K<sub>sat</sub> (cm/s) = harmonic mean (mm/h) / 36,000;&nbsp; deltamin ≤ 0.8 WP;&nbsp; site file SAND … AFIEL = width-weighted means of the rows",
      "Rows of NREL's examples (2, 5, 10, 20, 30, 45 … 210 cm) or your layers split at 2, 5 cm and ADEP 10, 20, 15, 15, 30 … cm; whole cm, at most 20 rows and 9 CENTURY layers (210 cm). Organic matter by the mass of fine earth, BD × (1 − CF/100). Roots and deltamin from NREL's Wooster file. The app never runs DayCent: the files are written for you to run in the model.", "DayCent soils.in, .100", "DailyDayCent Dec 2016 initlyrs.c, setlyrs.c, sitein.f; DayCent manual App. 1.16", USED],
    ["DayCent bottom soil temperature", "tbotmn, tbotmx = T̄ ± ½ ΔT exp(−(z + 5)/d);&nbsp; d = √(2κ/ω) = 147 cm",
      "T̄, ΔT: mean and yearly range of the climate lines' monthly air temperature; z: profile depth (cm); κ = 0.00215 cm²/s, the model's diffusivity. An estimate: no source gives a rule.", "DayCent sitepar.in", "Heat conduction; DailyDayCent soiltemp.c", USED],
    ["Gaps (DSSAT, APSIM, AquaCrop)", "T<sub>max</sub>, T<sub>min</sub>, wind: linear between neighbouring days;&nbsp; R<sub>s</sub> = 0.16 √(T<sub>max</sub> − T<sub>min</sub>) R<sub>a</sub>;&nbsp; rain 0;&nbsp; ET₀ by FAO-56",
      "These models stop on a missing value. Their files run from the first to the last day with both T<sub>max</sub> and T<sub>min</sub>; linear filling reaches 3 days past the data, and a longer run of wind at either end takes that calendar month's mean over the days written (the overall mean if the month has none). Each folder's README counts the filled days. SWAT+, EPIC and APEX get their missing-value code and generate those days.", "DSSAT, APSIM, AquaCrop files", "FAO-56 Eqs. 21, 50", USED],
    ["TAV and AMP", "monthly means of (T<sub>max</sub> + T<sub>min</sub>)/2;&nbsp; TAV = mean of the 12;&nbsp; AMP = warmest − coldest month",
      "DSSAT pools all years (as CSM and its official files do); APSIM averages complete calendar years. When the dates do not cover every month, 10 complete years are read for these and for the generator statistics; if that read fails, they come from the months the dates have, marked approximate.", "DSSAT .WTH, APSIM .met", "DSSAT-CSM 4.8; APSIM tav_amp", USED],
    ["Weather-generator statistics", "per month: mean and SD of T<sub>max</sub>, T<sub>min</sub>; rain mean, SD, skew; P(W|D), P(W|W); wet days; mean solar, humidity, wind",
      "EPIC/APEX: wet day &gt; 0 mm, as WXPM3020 (matches its output within 0.001). SWAT+: wet day ≥ 0.1 mm; max half-hour rain = a third of each month's largest daily rain. Each group comes from the chosen dates when every month has 20+ days of it, else from 10 complete years with 20+, else from the dates with 10+, else from the 10 years with 10+ (these last two with a note); otherwise the files are not written rather than written with zeros. Rain totals and wet days are per whole month.", ".WP1, weather-wgn.cli", "WXPM3020; SWAT+ IO", USED],
    ["Wind height", "DSSAT, APSIM: u₂ (2 m);&nbsp; SWAT+: u<sub>1.7</sub> = u₁₀ × 0.17<sup>0.2</sup> = 0.70 u₁₀;&nbsp; EPIC, APEX: u₁₀",
      "DSSAT WIND in km/day (m/s × 86.4).", "All weather files", "FAO-56; SWAT theory 1:1.4", USED],
    ["CO₂ (APSIM)", "NOAA Mauna Loa annual mean, 1959–2025; +2.5 ppm a year after, the 1959 value before", "APSIM Next Gen assumes 350 ppm without it. DSSAT and AquaCrop use their own Mauna Loa files.", "APSIM .met", "NOAA GML", USED],
    ["Soil layers", "custom layer = Σ w<sub>i</sub> x<sub>i</sub> / Σ w<sub>i</sub>;&nbsp; K<sub>sat</sub> = Σ w<sub>i</sub> / Σ (w<sub>i</sub> / K<sub>i</sub>)",
      "w<sub>i</sub>: overlap (cm) with horizon i. Usual layers: DSSAT splits the horizons at 5, 15, 30, 45, 60, 90, 120, 150, 180, 210 cm; APSIM 150, 150, 300 … mm. In any layering, DSSAT ≤ 20, EPIC ≤ 15, APEX and the SWAT+ user table ≤ 10, AquaCrop ≤ 5 (thinnest neighbours merged). Organic matter, carbon, CaCO₃ and N, fractions of the fine earth by mass, take w<sub>i</sub> × BD<sub>i</sub> × (1 − CF<sub>i</sub>/100), the mass of fine earth: BD the survey's bulk density of the soil under 2 mm, CF the coarse fragment volume, % of the whole soil (fragvoltot, else from frag3to10, fraggt10 and the No. 10 sieve; none given counts as none, so a soil without fragments gives the same numbers). The same weighting merges layers, mixes a map unit's soils on the area grid, and gives CENTURY's and DayCent's soil C. The profile ends at the first horizon without water retention or bulk density; a profile that simply stops is extended with its deepest horizon.", "All soil files", `App; ${A("https://doi.org/10.5194/soil-3-61-2017", "Poeplau, Vos &amp; Don 2017")} (method 4); ${A("https://sdmdataaccess.nrcs.usda.gov/documents/TableColumnDescriptionsReport.pdf", "NRCS Soil Data Mart 4.3 Table Column Descriptions (2025)")}`, USED],
    ["DSSAT soil ID", "WG + 8-digit component key (unedited survey soil, usual layers);&nbsp; else WG + 8 characters from the written soil table",
      "DSSAT runs the first profile in WG.SOL with a matching ID, so other layers or values always get another ID.", "DSSAT WG.SOL", "App", USED],
    ["APSIM soil limits", "SAT ≤ 1 − BD/2.65 − 0.001;&nbsp; AirDry = 0.5 LL15 (top layer);&nbsp; KS = K<sub>sat</sub> × 24 mm/day", "Crop KL 0.06 down to 0.01 with depth, XF 1 (0 below a restrictive layer); initial water at DUL.", "APSIM .apsimx", "ApsimX Soil.Check; apsimx R package", USED],
    ["AquaCrop soil", "CN: A 46 · B 61 · C 72 · D 77;&nbsp; REW = round(10 (FC − WP/2) × 0.04), 0–15;&nbsp; CRa, CRb from the soil class", "FC, WP, SAT in vol %; K<sub>sat</sub> mm/day; gravel 0 (survey water contents are whole-soil).", "AquaCrop .SOL", "AquaCrop 7.3 manual, Tables 2.14d, 2.24s", USED],
    ["USLE K for your own soil (SWAT+)", "K = f<sub>csand</sub> f<sub>cl-si</sub> f<sub>orgc</sub> f<sub>hisand</sub>", "Used when a layer has no survey K; sand, silt, clay %, organic C %.", "SWAT+ soils.sol", "Williams 1995; SWAT theory 4:1.1", USED],
    ["Preview", "the data the files are written from, drawn: rain and ET₀ as sums per step of the days with data, the rest as means",
      "Weather by day, month or year; each model's soil layers; the wind series and summaries; the files' first lines. Nothing is saved until Download, which reads nothing twice.", "Data sheet", "App", USED],
    ["Figure files", "pixels = inches × DPI, rounded to a whole pixel on each axis;&nbsp; PNG pHYs, JPEG JFIF density and TIFF resolution tags carry the DPI", "Fonts in points (1 pt = DPI/72 pixels). TIFF: baseline RGB, PackBits.", "Figure downloads", "PNG 3rd ed.; JFIF 1.02; TIFF 6.0", USED],
  ];

  /* [number on screen, its scale, what it means]: so no value reads as a score out of 100. */
  function scaleRows() {
    const site = WG.region && WG.region.site(), ov = site && site.overlays, st = (ov && ov.stats) || {}, where = site ? site.name : ""; // the location's state, where its statewide maps are built
    const tx = st.E_pct_by_class, c = st.C_range;
    const pct = v => Math.round(v);
    return [
      ["<b>Bare-soil potential E</b> (risk card, area tool)", "0 and up, t/ac/yr: &lt; 10 Low · 10–40 Moderate · 40–80 High · 80–150 Very high · ≥ 150 Extreme",
        `Tons of soil per acre per year a wide, bare, smooth, unsheltered field could lose: E = I × C / 100. An amount, not a score. The classes are this app's, not NRCS's${tx ? `; across ${where}, ${pct(tx[0])}% of the rated land is Low, ${pct(tx[1])}% Moderate, ${pct(tx[2])}% High, ${pct(tx[3])}% Very high and ${pct(tx[4])}% Extreme` : ""}.`],
      ["<b>Wind Erodibility Group</b> (WEG)", "1, 2, 3, 4, 4L, 5, 6, 7, 8",
        "NRCS groups surface soils by how easily they blow: 1 is the most erodible, 8 is not erodible. Groups 3, 4 and 4L share I = 86; 4L holds calcareous (limy) loamy soils. Texture guide in the table below."],
      ["<b>Wind erodibility index I</b>", "0–310 t/ac/yr",
        "Set by the WEG: the yearly loss from a wide, bare, smooth field in the climate of Garden City, Kansas (C = 100)."],
      ["<b>Climatic factor C</b>", `percent of Garden City, KS (= 100)${c ? `; ${where} ${(WG.fmtC || Math.round)(c[0])}–${(WG.fmtC || Math.round)(c[1])}` : ""}`,
        "How strongly wind speed and dryness drive erosion: C = 34.483 v³ / PE². Higher is windier or drier."],
      ["<b>Tolerable soil loss T</b>", "1–5 t/ac/yr", "The most a soil can lose each year without losing productivity (SSURGO); deep soils are 5."],
      ["<b>Erodibility index EI</b> = C·I/T", "0 and up; 8 or more = highly erodible land", "The USDA wind criterion for highly erodible land (7 CFR 12.21), with C as a fraction."],
      ["<b>Erosive wind hours</b>", "0–8,760 h/yr", `Hours a year with 10 m wind at or above the erosive threshold (${WG.units.fmt("wind", 8, ["m/s", "kn"].includes(WG.units.sym("wind")) ? 1 : 0)} by default, adjustable on the Wind tab).`],
      ["<b>Month strip</b> (Overview)", "share of the year's risk: red ≥ 10%, amber ≥ 6.7%", "Erosive wind energy × dryness in each month, as a share of the year's total. A period that does not cover all 12 months is not ranked: its months are gray."],
      ["<b>Sand drift potential DP</b> (Wind tab)", "vector units: &lt; 200 low · 200–399 intermediate · ≥ 400 high", "Fryberger &amp; Dean 1979; RDP/DP below 0.3 multidirectional, 0.3–0.8 intermediate, above 0.8 one direction."],
    ];
  }
  const wegRows = () => WG.soil.WEG_INFO.map(w => [`<b>${w.g}</b>`, `<b>${esc(w.name)}</b>: ${esc(w.def)}`, w.I]);

  function table(cols, rows, cls) {
    return `<div class="mtable-wrap"><table class="mtable ${cls || ""}"><thead><tr>${cols.map(c => `<th>${c}</th>`).join("")}</tr></thead>
      <tbody>${rows.map(r => `<tr>${r.map((v, i) => `<td data-label="${esc(cols[i])}">${v}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  }
  const eqRows = rows => rows.map(([q, eq, terms, use, src, st]) => [`<b>${q}</b> ${st}`, `<span class="eq">${eq}</span>`, terms, use, src]);
  /* the Drought & weather theme: its Overview, History, Rain, Temperature and Forecast tabs (js/weather.js) */
  const LIVE = [
    ["Normals", "N<sub>m</sub> = mean over 1991–2020 of PRISM's month m (rain total, mean high, mean low)", "At the point's 4 km PRISM cell, so recent values and normals are the same series. At least 25 of the 30 years.", "Rain, Temperature tabs", "WMO 30-year normal; PRISM via ACIS", USED],
    ["Normal over a window", "rain: Σ<sub>days</sub> N<sub>m</sub> / days in month;&nbsp; temperature: linear between the middles of the months", "% of normal = observed / normal × 100; departure = observed mean − normal mean.", "Rain, Temperature tabs", "App", USED],
    ["Running rain total", "R(t) = Σ daily rain from the period's first day", "Missing days count as 0; the average and the normal run the same way.", "Rain tab", "App", USED],
    ["Rain, last 30 days", "total = Σ daily rain;&nbsp; % of normal = 100 × total ÷ Σ<sub>days read</sub> N<sub>m</sub> / days in month", "The 30 days to PRISM's last sure day, 3 days ago, from the Rain tab's source. A day without a value is striped, not zero; no % with more than 3 missing. The full height is the wettest day, or 0.5 in when that is less.", "Overview, Rain and the week ahead", "App; PRISM via ACIS", USED],
    ["Average over chosen years", "A(d) = mean over y ∈ Y of x(y, month(d), day(d))", "Y: the 5, 10, 15 or 20 whole years before the period's first year, or the years chosen (1981 on). 29 February from the leap years in Y (28 February when there are none). A step's average is the sum (rain) or mean (temperature) of A over its days.", "Rain, Temperature tabs", "App; PRISM via ACIS", USED],
    ["Steps of a period", "daily up to 120 days; weekly (7 days from the first day) to 2 years; calendar months to 10 years; calendar years beyond", "Or chosen: daily up to 3 years, weekly 14 days to 15 years. A step is the total (rain) or the mean (highs, lows) of its days, left out when more than a tenth of them are missing; the first and last steps may be part of a week, month or year.", "Rain, Temperature tabs", "App", USED],
    ["Year against year (rain, temperature)", "the period's calendar days in each chosen year (the window ending in that year), daily up to 120 days, else weekly", "Rain as running totals; highs or lows as step means. A period longer than a year compares calendar months. Each year keeps its colour while shown.", "Rain, Temperature tabs", "App", USED],
    ["Map of a past date (rain, temperature)", "the frame's days a..b are PRISM's dates a+1..b+1: x = Σ (rain) or mean (highs, lows) over them, per 4 km cell", "Drawn row by row in Web Mercator. At the pin: the cell holding the chosen point, which matches the tab's total or mean for the same days.", "Drought & weather map: Rain, Temperature", "PRISM via ACIS", USED],
    ["Rain classes (past-date map)", "9 classes, by the frame's length: 1 day from 0.01 in (0.25 mm); up to 10 days from 0.1 in; 45 days from 0.25 in; 120 days from 0.5 in; 200 days from 1 in; 400 days from 5 in (100 mm); longer: the year's classes × years", "Below the first class: no colour. Colours: ColorBrewer YlGnBu.", "Rain map legend", "App; ColorBrewer", USED],
    ["Temperature classes (past-date map)", "11 classes: every 10 °F from 10 to 100 °F, or every 5 °C from −10 to 35 °C", "Colours: ColorBrewer RdBu, cold blue to hot red.", "Temperature map legend", "App; ColorBrewer", USED],
    ["Drought Monitor week of a date", "the Tuesday on or before day d: d − ((d − 4 Jan 2000) mod 7)", "Kept between 4 January 2000, the first map, and this week's. A month shows its last week.", "Drought & weather map, Overview", "U.S. Drought Monitor", USED],
    ["Drought classes (SPI, SPEI)", "D0 ≤ −0.5 · D1 ≤ −0.8 · D2 ≤ −1.3 · D3 ≤ −1.6 · D4 ≤ −2.0", "The Drought Monitor's ranges for SPI and SPEI. It gives none for PDSI, so PDSI is shown as values (below 0 drier).", "Overview and History tabs", A("https://droughtmonitor.unl.edu/About/AbouttheData/DroughtClassification.aspx", "U.S. Drought Monitor, Drought Classification"), USED],
    ["Index value", "x = raw × scale_factor + add_offset", "gridMET Drought's packed integers (SPI, SPEI: 0.01 and −5; PDSI: 0.01 and −15), read from each file.", "Overview and History tabs", "gridMET Drought", USED],
    ["Share of a year in drought", "100 × (5-day values in D1–D4) / (5-day values that year)", "Years with 70 or more values. Driest and wettest year: lowest and highest mean of the index.", "Overview and History tabs", "App", USED],
    ["Year against year", "each year's 5-day values placed by day of the year, in 73 steps of 5 days", "", "Overview and History tabs", "App", USED],
    ["Drought class of a grid cell", "the nearest of D0 (255,255,0), D1 (255,211,127), D2 (255,170,0), D3 (230,0,0), D4 (115,0,0); alpha &lt; 128 = none", "Each week's map read as a PNG at about 0.001° a pixel. Centre: the pixel under the cell centre; area: the majority of 25 points (shares: their mean). 99.98–99.995% of pixels agree with NDMC's polygons.", "Area grid (dm_*)", "U.S. Drought Monitor", USED],
    ["Shares of weeks and longest run", "dm_dNp = 100 × (weeks in DN or worse) / (weeks read); dm_run = longest run of D1+ weeks", "Cumulative classes, as the Drought Monitor's statistics count them. A week that cannot be read is left out and does not end a run.", "Area grid", "App", USED],
    ["Forecast by day", "amount of an interval spread evenly over its hours; each hour on the local day it starts in; hours already over do not count", "NWS intervals are ISO 8601 start/duration (PT6H). Highs: the day's largest; lows the smallest; chance of rain the day's largest.", "Forecast tab", "api.weather.gov", USED],
    ["Next seven days", "chance of rain or snow = the larger of the day's and the night's;&nbsp; amount = Σ of the forecast grid's rain still to come over the same days", "The day's high over the low of the night after it. Snow counts as melted water. The amount names the last day the grid covers. “Little or no rain”: an amount of 0 with a chance of 10% or more.", "Overview, Rain and the week ahead", "api.weather.gov", USED],
    ["CPC outlook at the point", "the most likely category (below, near or above normal) and its probability band's lower bound", "Shown as “at least x% chance”; EC: equal chances.", "Forecast tab", "NOAA CPC", USED],
    ["Temperature scale (map)", "the NDFD service's own legend colours, every 5 °F from −10 to 105 °F", "Ticks every 20 °F, shown in the chosen unit. The classes in the legend take the service's colour for every 1 °F between them.", "Temperature map legend", "NWS map services", USED],
  ];
  /* the Soil maps theme, Overview and Soil tabs (js/soilmaps.js) */
  const SOILMAPS = [
    ["Value over a depth", "Σ(value × thickness) / Σ thickness, over 0–15 and 0–30 cm", "Horizons with a value only; the map unit's value is weighted by component share. gNATSGO is weighted the same way over each depth.", "Soil maps map and Soil tab", "SSURGO; USFS gNATSGO", USED],
    ["Soil reaction class", "&lt; 3.5 ultra acid … &gt; 9.0 very strongly alkaline", "pH 1:1 in water (CaCl₂ when that is all the survey gives); limits halfway between the 0.1 steps.", "Soil maps map legend, Soil tab", "Soil Survey Manual", USED],
    ["Overview pH group", "≤ 5.5 strongly acid · 5.6–6.5 acid · 6.6–7.3 neutral · 7.4–8.4 alkaline · &gt; 8.4 strongly alkaline", "The reaction classes in five groups, for the survey's dominant component at 0–15 cm; they colour the Overview's headline.", "Soil maps Overview", "Soil Survey Manual (2017); app", USED],
    ["Salinity class", "EC &lt; 2 non-saline · 2–4 very slightly · 4–8 slightly · 8–16 moderately · ≥ 16 strongly saline", "EC of the saturated paste, dS/m.", "Soil maps map legend, Soil tab", "Soil Survey Manual", USED],
    ["Sodic and saline", "sodic: SAR ≥ 13 or ESP ≥ 15 · saline: EC ≥ 4 · saline-sodic: both", "", "Soil tab", "U.S. Salinity Laboratory, Handbook 60", USED],
    ["Base saturation", "BS = sum of bases / CEC₇ × 100", "CEC by NH₄OAc at pH 7 (ECEC when that is all the survey gives).", "Soil tab", "SSURGO", USED],
    ["Total nitrogen", "g/kg = SoilGrids cg/kg ÷ 100", "Mean and 5–95% range at 250 m. A model prediction. Where SoilGrids gives no value at this point (built-up land, water, or gaps), the tab and the tile say so; an empty answer is not kept, so the point is asked again next time. Overview tile class, g/kg: very low &lt; 1, low 1–2, medium 2–5, high 5–10, very high &gt; 10.", "Soil maps map, Soil tab, Overview", "ISRIC SoilGrids 2.0; Landon 1991", USED],
  ];
  /* basins in the Soil maps theme, Basin tab (js/basins.js) */
  const BASINS = [
    ["Mean annual runoff (EROM)", "R = 893.6 × q<sub>incr</sub> / A;&nbsp; HU12: 893.6 Σq / ΣA", "q<sub>incr</sub>: qincrama (cfs) of the catchment (on NHDPlus V2: its flowline's QA_MA less the QA_MA of the flowlines that flow into it); A: its area (km²); R in mm/yr; 1 cfs for a year = 893,600 m³. Stream catchments whose centroid is in the HU12; sinks have none.", "Basin tab", "NHDPlus HR (or V2) EROM step A (McCabe-Wolock); app", USED],
    ["Upstream catchments", "every flowline whose dnhydroseq or dnminorhyd leads to the point's hydroseq", "Inside the HU12 only; NLDI's basin for the whole drainage.", "Basin tab", "NHDPlus HR (or V2) VAA", USED],
    ["SCS runoff", "Q = (P − I<sub>a</sub>)² / (P − I<sub>a</sub> + S) for P &gt; I<sub>a</sub>;&nbsp; S = 25400/CN − 254 mm;&nbsp; I<sub>a</sub> = 0.2 S", "P: 24-hour depth (Atlas 14 or typed); S: potential retention; I<sub>a</sub>: initial abstraction; Q: runoff depth. CN from TR-55 Table 2-2, AMC II (wetlands 78, assumed; open water and ice none).", "Basin tab, design storm; the CN of each class: Soil maps › Soil, Land cover card", "NRCS TR-55 (1986)", USED],
    ["Curve number at the point", "CN = CN<sub>c,g</sub>", "c: the NLCD 2021 class of the point's 30 m cell; g: the dominant soil's hydrologic group (dual groups as undrained); then Q as above.", "Basin tab, design storm", "TR-55 Table 2-2", USED],
    ["Area-weighted CN and Q of the HU12", "CN = Σ<sub>c</sub> a<sub>c</sub> Σ<sub>g</sub> h<sub>g</sub> CN<sub>c,g</sub>;&nbsp; Q = Σ<sub>c</sub> a<sub>c</sub> Σ<sub>g</sub> h<sub>g</sub> Q(P, CN<sub>c,g</sub>);&nbsp; V = Q × land area", "a<sub>c</sub>: share of land in class c (open water and ice left out); h<sub>g</sub>: share of hydrologic group g by map-unit area × comppct (dual groups as undrained). Q is averaged, not taken at the mean CN, as it is not linear in CN.", "Basin tab, design storm", "TR-55; app", USED],
    ["Atlas 14 depth at the point", "the 0.05° cell = mean of its 6 × 6 30″ cells", "Or the nearest of its 8 neighbours with all three depths.", "Basin tab, design storm", "NOAA Atlas 14; app", USED],
    ["RUSLE", "A = R K LS C P;&nbsp; HU12: A = R [⟨K LS⟩ (C − a<sub>82</sub>C<sub>82</sub>) + ⟨K LS P⟩ a<sub>82</sub>C<sub>82</sub>];&nbsp; t/ha = 2.2417 × t/ac;&nbsp; R<sub>SI</sub> = 17.02 R;&nbsp; K<sub>SI</sub> = 0.1317 K", "R: RF7100 for the point's NHDPlus V2 catchment; K: surface Kw (Kf where blank); ⟨ ⟩: mean over components weighted by map-unit area × comppct; C by NLCD class, cropland (82) yours: above 0 and at most 1 (C = soil lost under the crop and its tillage ÷ soil lost from tilled bare fallow; 0.24, the default, = 76% less), with rough typical ranges by tillage beside the box (conventional-till row crops about 0.2–0.5, conservation or mulch tillage 0.1–0.25, no-till 0.02–0.15, small grain 0.05–0.2, hay or meadow under 0.02); a value outside that (0, 1.5 or 100, say) is refused with a note and the last valid C kept; a<sub>82</sub>: cropland's share of the land; P on cropland only.", "Basin tab, soil loss", "Renard et al. 1997 (AH 703)", USED],
    ["Slope steepness S", "S = 10.8 sin θ + 0.03 (s &lt; 9%);&nbsp; 16.8 sin θ − 0.5 (s ≥ 9%)", "θ = atan(s/100), s the component's representative slope.", "Basin tab, soil loss", "McCool et al. 1987", USED],
    ["Slope length L", "L = (λ / 22.13)<sup>m</sup>;&nbsp; m = 0.2 (&lt; 1%), 0.3 (1–3.5%), 0.4 (3.5–5%), 0.5 (≥ 5%)", "λ: SSURGO USLE slope length (m).", "Basin tab, soil loss", "Wischmeier &amp; Smith 1978", USED],
    ["Support practice P", "none: P = 1;&nbsp; contour: P<sub>c</sub>(s);&nbsp; strips: P<sub>c</sub>(s) / 2;&nbsp; terraces: P<sub>c</sub>(s) × P<sub>t</sub>;&nbsp; or yours", "P<sub>c</sub> by slope: 0.6 (&lt; 2.5%), 0.5 (2.5–8.5%), 0.6 (8.5–12.5%), 0.7 (–16.5%), 0.8 (–20.5%), 0.9 (–25.5%), 1 above. P = 1 where the slope length (λ × 3.2808 ft) passes 400, 300, 200, 120, 80, 60, 50 ft by class (3–5% 300, 6–8% 200); strips twice those; terraces judged by their widest spacing. P<sub>t</sub> (closed outlets) by spacing: &lt; 110 ft 0.5, 110–140 0.6, 140–180 0.7, 180–225 0.8, 225–300 0.9, over 300 1.0. Cropland only; other land P = 1. The list shows each choice with its P range and its P here, over the HU12's soils weighted by K × LS, with the share of soil loss it saves (contour farming: P 0.5–0.9 by slope; here P 0.55, 45% less). Your own P: above 0 and at most 1; a value outside is refused with a note and the last valid P kept.", "Basin tab, soil loss", "Wischmeier &amp; Smith 1978 (AH 537, Tables 13, 14); Foster &amp; Highfill 1983 (RUSLE, AH 703 ch. 6)", USED],
    ["Soil moved each year", "tons = A × land km² × 247.105", "Short tons; × 0.90718 = t.", "Basin tab, soil loss", "App", USED],
  ];
  /* soil moisture in the Soil maps theme, Soil moisture tab (js/soilmoisture.js) */
  const MOISTURE = [
    ["Volumetric water content", "θ (m³/m³) = AWDB % ÷ 100;&nbsp; depth cm = in × 2.54", "USCRN reports m³/m³; NWM SOILSAT_TOP is a fraction of saturation, not θ.", "Soil moisture tab", "NRCS AWDB; NOAA USCRN; NWM", USED],
    ["Daily means", "mean of the local day's hourly values (IFS); the providers' daily means (ERA5-Land, SMAP L4, AWDB SMV, USCRN)", "Today's IFS mean includes forecast hours; IFS is read for the past 31 days, or 92 when the period reaches into them.", "Soil moisture tab", "Open-Meteo; Crop-CASMA; AWDB; USCRN", USED],
    ["Period steps", "daily ≤ 120 days · 7-day steps from the first day ≤ 731 days · calendar months above;&nbsp; step = mean of its days", "Or as chosen (daily to 3 years, weekly from 14 days, monthly from 60). A step is blank where more than a tenth of its days have no value.", "Soil moisture tab", "App", USED],
    ["Average and difference", "avg(d) = mean of ERA5-Land on the same calendar day in the n whole years before the period (n = 5, 10, 20, 30; from 1950);&nbsp; Δ = period mean − average", "ERA5-Land only, at each depth.", "Soil moisture tab, models by depth", "App", USED],
    ["Year against year", "each chosen year: the period's calendar days, the window ending on its last day's date;&nbsp; daily ≤ 120 days, else weekly;&nbsp; over a year: calendar months", "ERA5-Land at one chosen depth; up to 8 years, with the average.", "Soil moisture tab", "App", USED],
    ["Water a crop can use, on the charts", "from the wilting point (15 bar) to field capacity (⅓ bar), m³/m³;&nbsp; at a depth: Σ θ<sub>i</sub> d<sub>i</sub> ÷ Σ d<sub>i</sub>", "θ<sub>i</sub>: the limit in horizon i of the dominant soil (Saxton &amp; Rawls where the survey gives only the texture), d<sub>i</sub>: its thickness within the depth; 0–7 cm is the surface horizon as it is. A band for one depth, a bar a depth for several; none where the survey has values for less than half of the depth, and nothing counts below the layer that stops the roots. The models use their own soils, so a line can lie outside it.", "Soil moisture tab", "USDA-NRCS SSURGO; app", USED],
    ["NWM grid cell", "Lambert conformal conic, sphere 6,370 km, φ₁ 30°, φ₂ 60°, φ₀ 40° N, λ₀ 97° W;&nbsp; i = round((x − x₀)/Δx)", "x₀ and Δx from the file's x and y; 1 km.", "Soil moisture tab, NWM on request", "NOAA OWP NWM 3.0", USED],
  ];
  /* the Field plan theme (js/fieldplan.js) */
  const FIELDPLAN = [
    ["Crop water use", "ET<sub>c</sub> = K<sub>c</sub> × ET₀", "K<sub>c</sub> ini through the initial stage, rising in a straight line to K<sub>c</sub> mid over the development stage, K<sub>c</sub> mid, then in a straight line to K<sub>c</sub> end; ET₀ grass reference, mm/day", "Field plan", "FAO-56 Eq. 56, Fig. 25", USED],
    ["K<sub>c</sub> for the local climate", "K<sub>c</sub> = K<sub>c,table</sub> + [0.04 (u₂ − 2) − 0.004 (RH<sub>min</sub> − 45)] (h/3)<sup>0.3</sup>", "u₂: wind at 2 m (held to 1–6 m/s) and RH<sub>min</sub> (20–80%), each season's means over the mid (or late) stage; h: crop height, m. K<sub>c</sub> end only when 0.45 or more", "Field plan", "FAO-56 Eq. 62, 65", USED],
    ["Water a crop can use", "TAW = Σ AWC<sub>i</sub> × d<sub>i</sub>;&nbsp; RAW = p × TAW;&nbsp; p = p<sub>table</sub> + 0.04 (5 − ET<sub>c</sub>)", "AWC: the soil survey's available water capacity of each horizon, d<sub>i</sub> its depth inside the root zone; roots grow from Z<sub>r</sub> min to Z<sub>r</sub> max over the initial and development stages, stopped by a restrictive layer; p held to 0.1–0.8", "Field plan", "FAO-56 Eq. 82, 83, Table 22", USED],
    ["Water stress", "K<sub>s</sub> = (TAW − D<sub>r</sub>) / ((1 − p) TAW) when D<sub>r</sub> &gt; RAW, else 1;&nbsp; ET<sub>a</sub> = K<sub>s</sub> ET<sub>c</sub>", "D<sub>r</sub>: the root zone's depletion, mm", "Field plan, dryland", "FAO-56 Eq. 84", USED],
    ["Daily water balance", "D<sub>r,i</sub> = D<sub>r,i−1</sub> − (P − RO)<sub>i</sub> − I<sub>i</sub> + ET<sub>a,i</sub> + DP<sub>i</sub>", "Water beyond the root zone's room first fills the soil below it down to the deepest roots (filled to the share chosen at planting), then drains below the roots (DP); roots reaching deeper take that soil's water with them", "Field plan", "FAO-56 Eq. 85; app (the soil below the roots)", USED],
    ["Runoff", "RO = (P − 0.2 S)² / (P + 0.8 S) for P &gt; 0.2 S;&nbsp; S = 25400/CN − 254 mm", "CN: TR-55 row crops, straight row, good (A 67, B 78, C 85, D 89); hay as pasture, good (39, 61, 74, 80); rice none (a diked field)", "Field plan", "NRCS TR-55 (1986) Table 2-2", USED],
    ["Net irrigation", "I = D<sub>r</sub> whenever D<sub>r</sub> &gt; RAW (the root zone refilled)", "summed over the season", "Field plan, irrigated", "FAO-56 ch. 8", USED],
    ["Typical and dry year", "typical = the median season;&nbsp; dry year = the 80th percentile of the net irrigation (enough in 8 years in 10); dryland: the 20th percentile of ET<sub>a</sub>/ET<sub>c</sub>", "the last 30 seasons with whole weather at the point", "Field plan", "NRCS NEH 623 ch. 2; NEH 652 ch. 4", USED],
    ["Water pumped", "gross = net / E<sub>a</sub>", "E<sub>a</sub>: the system's application efficiency, a planning value (the range across sources shown with it)", "Field plan", "NEH 652 ch. 4, 6; Texas A&amp;M B-6113", USED],
    ["Peak use and well capacity", "gpm per acre = peak (in/day) ÷ E<sub>a</sub> × 18.857", "peak: each season's highest 7-day mean ET<sub>c</sub>, the median over the seasons; 1 acre-inch = 27,154 gal", "Field plan", "App", USED],
    ["Whole season row (When water matters most)", "crop water use = Σ ET<sub>c</sub> over the typical season (full water);&nbsp; average rain = Σ<sub>seasons</sub> season rain ÷ the number of seasons;&nbsp; share met = ET<sub>a</sub>/ET<sub>c</sub> (dryland) or (rain used + soil water used) / ET<sub>c</sub> (irrigated, rice), the typical season's", "planting or green-up to the season's last day; the dryland share is the headline's; irrigated, the typical and dry year's irrigation, pumped and net, is in the headline above, and the peak use with its gpm an acre on a line under the table", "Field plan", "App", USED],
    ["Growing degree days (crop stages)", "GDD<sub>day</sub> = max(0, (T<sub>max</sub>′ + T<sub>min</sub>′) / 2 − T<sub>base</sub>);&nbsp; a stage's date: the first day Σ GDD ≥ the guide's GDD", "T′: the day's high and low capped or floored as the guide says (corn 86/50 °F; sorghum base 50, high to 100; cotton base 60; wheat base 32; rice base 50, high to 94, low to 70; sunflower 44; peanut 56, high to 95; alfalfa 41); from the day after planting (rice: emergence, 8–20 days after seeding by the first week's mean temperature); this season's days, then normal days, the count stopping at the last stage once every stage is reached; shown in °F, in °C (5/9 × °F GDD) only when °C is chosen under Units", "Field plan, crop stages", "Ohio State AGF-0101, NDAWN, Texas AgriLife, UT PB 1830, Idaho BUL 827, Arkansas MP192, NDSU A1995, NC State AG-331", USED],
    ["Corn stages for another hybrid", "GDD′ = VE + (GDD − VE) × (R6′ − VE) / (2650 − VE);&nbsp; R6′ = 24.908 × CRM − 82.821", "the Ohio State timeline is for a 2,650 GDD hybrid; R6′: the hybrid's GDD to black layer (Purdue's line for Pioneer hybrids gives its CRM); a proportional stretch, the app's own approximation", "Field plan, crop stages (corn)", "App; Purdue AY-312-W Figure 1", USED],
    ["Corn hybrid first shown", "R6′ = the longest rating in the list, up to 2,650, with date(R6′) ≤ typical first fall freeze − 21 days;&nbsp; else the shortest", "date(R6′): black layer in a normal year (the normals) planted on the target date; the freeze: 32 °F, the median of the last 30 seasons at the point; your own choice is kept", "Field plan, crop stages (corn)", "Purdue AY-312-W p. 3 (grain maturity about three weeks before a typical fall frost)", USED],
    ["Winter wheat's fall stage before winter", "winter = the first day after planting whose normal mean ≤ the base (32 °F), else 1 January;&nbsp; a stage reached on or after it: “not before winter”", "the stage: 5 to 6 leaves and 2 to 3 tillers, 1,080–1,260 GDD (BUL 827 p. 24)", "Field plan, crop stages (wheat)", "App (the guides give no date for winter)", USED],
    ["Fertigation N", "N<sub>step</sub> = N × share;&nbsp; a step in pounds = min(its lb, what is left);&nbsp; the rest = N − the preplant − the other steps;&nbsp; gallons = N<sub>step</sub> ÷ lb N a gallon", "N: the Fertilizer tab's season N after its credits; the shares, pounds and stages as the state's guide gives them; UAN 32 about 3.5 lb N a gallon (Texas's S16-6/05, p. 2; beside it Illinois' 3.5 and WSU EM022E's 21.3 lb N in 6 gallons, 3.55 worked out here), UAN 28 about 3.0 (1 gal/ac = 9.354 L/ha); each step rounded so the rows add up to N as the lead shows it (since 2026-12-22 from the same number); a dose every day = N<sub>step</sub> ÷ the window's days (cotton on subsurface drip, 45 days; 2026-12-22); the lead's gallons are the rows' gallons added up", "Field plan, fertigation", "Texas AgriLife guides; WSU EM022E; Illinois Agronomy Handbook ch. 9", USED],
    ["Fertigation stage dates", "about V8 = V6 + (V9 − V6) × 2/3 = 756 GDD (a 2,650 GDD hybrid);&nbsp; peak bloom = first flower + 21 to 28 days;&nbsp; brown silk taken as R2 (blister);&nbsp; cotton on subsurface drip = first square and the 44 days after it, 45 days", "corn's about V8, V15 (1,170) and tasseling (1,420) stretched with the hybrid as the other corn stages; LEPA cotton's injections at about 35, 50, 61 and 73 days after emergence (the middle of the owner's readings off the guide's figure: 34-35, 50, 60-62, 72-73); winter wheat by its stage only; a frost-tender crop's stage after the typical first fall freeze marked, one only next year “not before winter”", "Field plan, fertigation", "App (V8); Ohio State AGF-0101; Purdue; Mississippi P3951; Texas S16-6/05 and the High Plains N calculator", USED],
    ["Expected crop maturity", "days = date(the maturity stage) − the planting day (hay: green-up; rice: the seeding day, its DD50 counted from emergence)", "the maturity stage: the one the crop's own guide calls maturity (gdd_stages.json maturity), on the stage table's date, with the guide's range where it gives one; winter wheat, whose guides stop before winter, is not dated (its line gives the day the water part's season ends, the crop table's harvest date), and soybean (no stage dates), the hay crops and potato get no line", "Field plan, crop stages", "App", USED],
    ["Rice cultivar DD50 (worked out)", "DD50<sub>stage</sub> = Σ over Table 6-3's days after a 1 May emergence of Table 6-2's mean DD50 a day at Stuttgart", "half-month means (1–15 May 19.0, 16–31 May 23.6, 1–15 June 27.2, 16–30 June 29.4, 1–15 July 29.8 a day; late July at early July's); the DD50 program's own thresholds are not published", "Field plan, crop stages (rice)", "App, from Arkansas MP192 ch. 6", USED],
    ["Freeze dates", "the last day at or below 0 °C (32 °F) up to 31 July, the first from 1 August;&nbsp; median and the 1-in-10 dates", "gridMET's daily low at the point, the last 30 years", "Field plan", "App, as NOAA's freeze tables", USED],
    ["Fertilizer rate (Texas)", "N = n0 − nSlope × 2 × NO₃-N;&nbsp; P₂O₅ = p0 − pSlope × P;&nbsp; K₂O = k0 − kSlope × K;&nbsp; 0 at or above the critical level;&nbsp; rounded down to 5 lb", "NO₃-N, P, K: ppm in a 0–6 in sample (nitrate in 1 M KCl; P and K Mehlich III); the parameters of the lab's row for the yield goal (potatoes: for the variety, early or late)", "Field plan, fertilizer", "Texas A&amp;M SWFTL, Soil Fertility Recommendation Calculator (2023) and tables (2012)", USED],
    ["Cotton N (Texas)", "N = 50 × bales − 2 × NO₃(0–6) − f × NO₃(deeper) − 0.23 × NO₃(water) × inches;&nbsp; f = 2, 4, 6 for 6–12, 6–18, 6–24 in", "rounded down to 5 lb; inches: the water plan's typical irrigation", "Field plan, fertilizer", "AgriLife Cotton N Calculator; SCS-2009-1", USED],
    ["Nitrate credits, every crop (Texas)", "lb N/acre = ppm × layer thickness (in) ÷ 3;&nbsp; water: 0.23 lb N per ppm per acre-inch", "credited in full to 24 in (sunflower 36 in), and for water during the crop", "Field plan, fertilizer", "SCS-2009-1 Table 3; AgriLife wheat and sorghum guides", USED],
    ["Fertilizer product to buy", "P product = P₂O₅ ÷ f<sub>P</sub>;&nbsp; N product = max(0, N − P product × n<sub>P</sub>) ÷ f<sub>N</sub>;&nbsp; K product = K₂O ÷ f<sub>K</sub>;&nbsp; price of a nutrient = product price ÷ its fraction;&nbsp; cost = Σ lb × price;&nbsp; a liquid: gallons = lb ÷ its weight a gallon (L/ha = gal/ac × 9.354);&nbsp; your own by the gallon: % = the nutrient's lb in a gallon ÷ the gallon's weight × 100", "f, n: the products' grades as fractions (urea 0.46 N, DAP 0.18 N and 0.46 P₂O₅, potash 0.60 K₂O …); prices the farmer's own (a liquid's also per gallon or litre: the price ÷ its weight a gallon, or ÷ (that weight ÷ 3.785) for a litre); amounts rounded to 5 lb (zinc, manganese and boron products to 0.1 lb, lime to 100 lb); lb a gallon: UAN 32 11.05 and UAN 28 10.7 (Illinois Agronomy Handbook), 10-34-0 11.6 (Wisconsin A2809, California FREP; the guides give 11.4 to 11.7); your own liquid with no weight counted in gallons", "Field plan, Fertilizer to buy", "App; Illinois Agronomy Handbook; Wisconsin A2809", USED],
    ["Crop map share of a boundary", "A<sub>c</sub> = Σ<sub>counties k</sub> acres<sub>k,c</sub> × part<sub>k</sub> ÷ acres<sub>k</sub>;&nbsp; share<sub>c</sub> = A<sub>c</sub> ÷ Σ A", "part<sub>k</sub>: the boundary's area in county k, from a 160 × 160 grid of points weighted by cos(latitude); acres<sub>k,c</sub>: NASS's CDL acres of class c in county k", "Field plan map legend", "App", USED],
  ];
  const EQ_COLS = ["Quantity", "Equation", "Terms and units", "Used for", "Source"];

  /* The data sources by subject, each in a closed fold (2026-12-22, the design round: 70 rows in one table); a row goes to
     the first subject whose words its name holds, tested in this order and shown in SRC_SHOWN's */
  const SRC_GROUPS = [["Field plan", /field plan/i], ["Soil maps", /soil maps|soil tab|soil moisture tab|basin tab/i],
    ["Drought and weather", /drought|forecast tab|rain and temperature tabs/i],
    ["Map, search and files", /^(boundary files|base maps|visitor counts|soil map-unit lines|land cover by year|animated gif|place suggestions|zip codes|streets|building footprints|roads|water bodies)/i],
    ["Weather and wind", /wind|weather|precipitation|CO₂|station/i], ["Soil and land", /./]];
  const SRC_SHOWN = ["Weather and wind", "Soil and land", "Drought and weather", "Soil maps", "Field plan", "Map, search and files"];
  function sourcesHTML() {
    const of = row => SRC_GROUPS.find(([, re]) => re.test(row[0]))[0];
    return SRC_SHOWN.map(g => { const rows = SOURCES.filter(r => of(r) === g);
      return `<details class="fp-more fp-fold"><summary>${g} (${rows.length})</summary>${table(["Data", "Producer", "How the app reads it", "Resolution · period", "If it fails"], rows, "sources")}</details>`; }).join("");
  }

  function siteHTML() {
    const rows = WG.siteSources ? WG.siteSources() : [];
    if (!WG.state.site) return '<p class="fine">Tap a location on the map to see which source supplied each value there.</p>';
    if (!rows.length) return '<p class="fine">Still loading data for this location…</p>';
    return table(["Data", "Value used here", "Source"], rows, "site");
  }

  function render() {
    $("#methodsBody").innerHTML = `
      <section id="m-site"><h4>This location</h4>${siteHTML()}</section>
      <section id="m-scales"><h4>Classes and scales</h4>${table(["Number on screen", "Scale", "What it means"], scaleRows(), "scales")}
        <p class="fine">Every number follows the units table (the ruler button on the map). Classes keep the units they are defined in (E and I in t/ac/yr, NRCS practice specifications in US units) and are converted for display; model files always use each model's own units. Two CSV files keep fixed units, named in their columns: the soil profile from the Soil maps › Soil tab (cm, cm/h) and the area analysis (acres, t/ac/yr). Erodibility I is an NRCS figure in tons per acre per year, and the risk classes are this app's own, set in the same unit. Practice specifications come from Texas NRCS standards and keep the original in brackets when converted. Temperatures are in °F until you choose (since 23 December 2026; °C before). Your choice of units is kept on this device; one made before then stays as it was; where it has °C, the Field plan's growing degree days are in °C too.</p>
        <p class="fine">One class on the map: tap a class in a map's legend to see only that class; tap it again, or Show all, and the others come back. It stays while you move the map or change its date, as long as the legend still has the class, until another map is chosen, and a saved image or GIF shows the same class. It goes by the legend's colours, so edges that a source blends between two classes are left out. Details: docs/METHODS.md §15.</p>
        <h4>Wind Erodibility Groups</h4>${table(["WEG", "Texture guide", "I, t/ac/yr"], wegRows(), "weg")}
        <p class="fine">For a named soil, NRCS uses the group recorded in the soil survey; the texture guide is for soils that are not identified (${A("https://efotg.sc.egov.usda.gov/references/public/TX/Wind_Erosion.pdf", "National Agronomy Manual, Part 502")}). So a soil's group can differ from what its texture suggests: Pullman clay loam, for example, is WEG 7. The app shows the survey's group, and uses the guide only when you edit the surface layer. Where the main component is urban land, pits, dumps, water or another miscellaneous area, the survey gives it no erodibility (I = 0), so the Overview reads “Not rated” instead of a risk class. Texture guide: USDA-NRCS ${A("https://directives.nrcs.usda.gov/sites/default/files2/1725389517/Part%20618%20Subpart%20B%20%E2%80%93%20Exhibits.pdf", "National Soil Survey Handbook, Part 618 Subpart B")}, §618.93 (amended August 2024). Calcareous: strong or violent fizzing of the fine earth in cold dilute (1N) HCl. Rock fragments move a soil to a less erodible group, meaning the next lower I (86 → 56): one group at 15–35% by volume, two at 35–60%, I = 0 above 60% (sands and loamy sands move less).</p></section>
      <section id="m-sources"><h4>Data sources</h4>
        <p class="fine">“Direct” means the app downloads from the agency that produces the data. Every default source is direct, except the soil moisture models by depth on the Soil maps theme's Soil moisture tab (ERA5-Land and ECMWF IFS), which only Open-Meteo's copy serves without a personal key. Otherwise Open-Meteo is only a backup: for hourly wind when NASA POWER errors or has not answered within 20 s, for daily weather when gridMET and NASA POWER both fail, and for elevation when USGS fails. You can still pick <b>ECMWF (Open-Meteo copy)</b> under Model on the Wind tab; Copernicus's own data store needs each user's personal key and a queued job that takes minutes. At Lubbock, ECMWF tracks the airport hour by hour slightly better (r = 0.80 against 0.71 for MERRA-2), and after calibration both give 1,291–1,295 erosive h/yr, Feb–Apr, from the WSW.</p>
        ${sourcesHTML()}
        <p class="fine">Reliability: a page keeps at most 6 requests open to one server, and more wait their turn (a wait, never a limit on use). A busy answer is asked again, at most twice, after about 1 s and then 3 s; a request that does not get through, once only (a dropped connection and a server that sends no CORS header look the same to the page), and not at all after its server has failed that way twice in a row with no answer between. After 3 failures in a row a server is left alone for 2 minutes (the cards say it is not answering and that the app waits 2 minutes so as not to crowd it, with their reload icon); then one request goes first as a trial, and its success lets the others through again.</p>
        <h4>Other wind networks</h4>
        <p class="fine">Calibration uses airports: no other network gives a web page hourly 10 m wind for years without a key, at the airport standard, and for public use. Checked in October 2026:</p>
        <ul class="fine">
          <li>${WTM} (Texas Tech, ${N_TOWERS} towers at 10 m, ${N_USABLE} with 5 complete years): readable through the Iowa Environmental Mesonet's archive of NWS hourly reports since December 2010. Some towers match the airports (Reese Center: 0.99 of Lubbock airport's mean wind, 1.00–1.03 times its hours ≥ 8 m/s), but in a 2024 survey 7 of 16 towers recorded 24–85% fewer erosive hours than a nearby airport, relative to the model: probably sheltered. ${WTM_STATE}. Built in for when it is allowed: a tower ranks ahead of an airport when its distance plus 20 km is less than the airport's (an AWOS airport counts 100 km extra), and then calibrates the speeds if it records at least 0.85 times the airport's erosive hours, relative to the model; gusts stay with the airport.</li>
          <li>TexMesonet (Texas Water Development Board) and the West Texas Mesonet's own website do not let other websites read their data.</li>
          <li>RAWS fire-weather stations and NRCS SCAN read 20–50% below airports or 10 m mesonet towers at the same place, even after correcting for sensor height (tested at 2 RAWS and 3 SCAN sites).</li>
          <li>USCRN measures wind at 1.5 m; coastal NOAA stations measure over water.</li>
          <li>Synoptic Data needs a paid key; the Oklahoma Mesonet and TexasET need a licence or purchase; TCEQ's own pages give one site-day at a time, and EPA's copies of its air-quality sites need a personal key or come as national zip files a web page cannot use.</li>
        </ul></section>
      <section id="m-erod"><h4>Erodibility equations</h4>${table(EQ_COLS, eqRows(EROD), "eqs")}</section>
      <section id="m-wind"><h4>Wind and climate equations</h4>${table(EQ_COLS, eqRows(WIND), "eqs")}</section>
      <section id="m-soil"><h4>Soil water and profile equations</h4>${table(EQ_COLS, eqRows(SOIL), "eqs")}</section>
      <section id="m-states"><h4>States on the map</h4>
        <p class="fine">For now visitors can choose Texas only: js/config.js lists the states that can be chosen, and the others are left out of the state list until then. The code and the data keep every state, so more are added by listing them there. Each state's file (outline, airports within about 150 km, statewide erosion maps, each county's climatic factor) loads only when the state is chosen, and its statewide map images only as the map comes near it. Where SSURGO gives a county no usable C (none in 16 states, some counties in 19 more), C is estimated, and the legend says where. Days are in the location's state's standard time. While typing, the search box suggests towns, cities and counties from the app's own Census list (no server asked); Enter searches streets and addresses in OpenStreetMap Nominatim, at most one request a second, each answer kept for the visit (Nominatim's usage policy). A place looked at again within 15 days loads at once: the answers that stay the same for days (soil survey, elevation, land cover, past weather and station records, place search) are kept in this browser for 15 days; live layers and this week's Drought Monitor are always asked fresh. Practice plans: Texas from Texas sources; every other state from a profile of its own NRCS technical guide, each statement cited (docs/METHODS.md §6). Details: docs/METHODS.md §10.</p></section>
      <section id="m-live"><h4>Drought and weather</h4>${table(EQ_COLS, eqRows(LIVE), "eqs")}
        <p class="fine">The map's themes (Field plan, Soil maps, Wind erosion, Drought &amp; weather: the bar's tabs, in this order until you move them: drag a tab, or Alt+← or Alt+→ on the one in focus; Layers' Default tab order puts them back; kept on this device) choose its overlay and the panel's tabs. The app opens on the bar's first tab, unless the link names a theme; the link also names the panel's tab when it is not the theme's first (Irrigation, Rain, a detail tab; never Download) and opens on it. Each opens on the default map: Satellite (Esri World Imagery) with the place and county names (U.S. Census, drawn by the app), its own overlay alone on top (the land cover and soil map units off); Topographic or Plain, chosen in Layers, stays until a theme is chosen or the view is reset. In Drought &amp; weather, with a drought layer on (the Drought Monitor, a drought index or outlook), a point or an area turns the base map Plain, so the drought layer reads on its own; removing the point (the panel's ×) and the area, the reset button or the logo bring Satellite back (a base chosen in Layers stays). The statewide Wind erosion overlays start at 0.75 opacity (the live layers as before), and the spring wind's arrows have a white edge. Drought &amp; weather's layers come in three groups (drought, rain, temperature), and its Overview opens History, Rain, Temperature and Forecast. Live overlays are shown as their producers draw them, with the producers' own legends; none of their values is changed. The U.S. Drought Monitor's statistics service, which gives a county's weekly record, sends no header that lets a web page read it, so the between-years graphs use gridMET's drought indices at the point instead. Downloads: the data sheet's table drought_monitor_weekly.csv gives the class of every week the chosen dates touch (2000 on), and daily_weather.csv each day's class; the area grid's Drought Monitor columns give dm_now, the share of weeks in D0+ to D4 (dm_d0p–dm_d4p), the worst class (dm_max) and the longest run of D1+ weeks (dm_run), with each week's share of cells per class in drought/weeks.csv.</p>
        <p class="fine">Drought outlooks: “Drought remains but improves” is CPC's Improvement, “Drought persists” its Persistence, “Drought removal likely” its Removal, “Drought development likely” its Development. A place opens at a region's size here (zoom 8, or nearer when the map already is), as a map drawn for regions is one flat colour over a field; another theme gives the usual zoom back. Rain opens on the last 7 days' rain; the radar is in Layers.</p></section>
      <section id="m-soilmaps"><h4>Soil maps</h4>${table(EQ_COLS, eqRows(SOILMAPS), "eqs")}
        <p class="fine">Survey and model values describe typical soil, not a soil test. USGS DS-801 values are total element contents after a near-total four-acid digest, not plant-available; its 10 map classes are the national deciles of its 4,857 sites. The nutrients a plant can take up are what a <b>soil test</b> measures: nitrate; phosphorus (Bray, Olsen or Mehlich-3); potassium, calcium, magnesium and sulfur; zinc, iron, manganese and copper (DTPA). No map covers the US for them; boron and phosphorus survey data is also limited for the US. For a field's fertility, take a soil test: the total elements and lab pedons here are background, not a recommendation. KSSL pedons are sparse and often old, and their Ca is inflated in calcareous soils.</p>
        <h4>Basins</h4>${table(EQ_COLS, eqRows(BASINS), "eqs")}
        <p class="fine">The Basin tab's watershed is the small one (HU12) that holds the point, from the USGS Watershed Boundary Dataset, drawn on the map with its catchments while Soil maps is on.</p>
        <h4>Soil moisture</h4>${table(EQ_COLS, eqRows(MOISTURE), "eqs")}
        <p class="fine">Basin runoff (EROM), the curve number and RUSLE are <b>models</b>; soil moisture is labelled <b>model</b> (ERA5-Land, IFS, the National Water Model, SPoRT-LIS), <b>satellite</b> (SMAP L4 and GRACE-DA, each merged into a model) or <b>station</b> (SCAN, SNOTEL, USCRN), in m³/m³. Compare soil moisture changes more than levels. Details: docs/METHODS.md §12 and §13.</p></section>
      <section id="m-fieldplan"><h4>Field plan</h4>${table(EQ_COLS, eqRows(FIELDPLAN), "eqs")}
        <p class="fine">Three tabs, one plan (2026-12-15): Fertilizer (the crop, the water choice, the planting date, the soil test, the fertilizer and the products to buy, dry or liquid: a liquid's gallons an acre beside its pounds, small amounts in oz or fl oz), Irrigation (the same three choices with the irrigation system, the soil water at planting and, in Texas, the crop water curve; the water answer, when water matters most and the crop stages by heat units, GDD) and, since 2026-12-21, Fertigation (the same three choices with the irrigation system; for an irrigated field the Fertilizer tab's N split as the state's guide splits it, a part before or at planting and the rest through the water at the crop stages it names, dated by heat units, with gallons of UAN 32 and UAN 28, and, folded under its table, the last stage, the systems and the state's rules; Texas so far). The choices are shared: a crop chosen on one tab is the crop on the others. The Fertigation tab shows once Water is Irrigated (rice always), and hides again with Dryland, Fertilizer then opening in its place; as the water starts at dryland on every visit, a link naming it opens Fertilizer. Details: docs/METHODS.md §17.</p>
        <p class="fine">How the water answer is put together: the typical year is the middle one of the seasons, by the irrigation it needs (irrigated) or by the share of the crop's water met (dryland), and its own numbers are shown, so they add up: the crop's water use = the rain used + the soil's stored water used + the irrigation (dryland: + the water the crop went short). Not all the rain is used: the rest ran off, drained below the roots or was still in the soil at the season's end. The average rain, the dry year and the peak use come from all the seasons. A stage's needed and rain are medians over the seasons: the water the crop needs in its dates with full water, and the rain kept within the roots' reach then. The water season's last day comes from FAO-56's stage lengths, TexasET's curve or the crop table's harvest date, and can differ from the maturity date, which comes from the guide's growing degree days. With NASA POWER's weather, used when gridMET cannot be read, Kc is adjusted to the wind only, as it gives no daily minimum humidity.</p>
        <p class="fine">A planning estimate for one point: the soil survey's dominant soil there, 30 years of weather there, a crop's published coefficients and stage lengths, and the planting date chosen. It leaves out what only the field can tell: the variety, the planting date's effect on stage lengths, water stored deeper than the roots, shallow groundwater, salty water, and the well's real capacity. Rice is its crop water use only, not the flood. Your county Extension agent, your crop adviser and your groundwater district's rules come first.</p>
        <p class="fine">Revised values: “Recommend Revised Values” at the foot of the plan changes a value for your own plan at once, kept in this browser only (“Show original” turns them all off). A value suggested for everyone needs a published source, or an Extension, faculty or research expert's own judgement; “Send for review” sends it to the app's review service, and once a moderator accepts it, it shows in the plan for everyone, marked “revised” with the guide's value beside it and its contributor's name and source under Sources. The plan's own set values (system efficiencies, runoff curve numbers, the dry year's share, the freeze threshold, the nitrate credits, the fertilizer grades) are in data/fieldplan/params.json. Since v=135 the form judges a value “far from the guide's” against the guide's own value, not a revised one already in force. Details: docs/METHODS.md §17.</p>
        <p class="fine"><button type="button" class="btn small" data-m-review>Reviewer: review suggested values</button> Lists the suggestions waiting for a decision, each as a table with who sent it and its sources' links; for the app's moderators, after signing in with a name and pass code: accept or reject each value, then save the decisions, kept on the review service and used in everyone's plan at once.</p></section>
      <section id="m-files"><h4>Model files and downloads</h4>${table(EQ_COLS, eqRows(FILES), "eqs")}
        <p class="fine">The data sheet writes DSSAT 4.8, SWAT+ (and the SWAT2012 text format), EPIC 1102, APEX 1501, APSIM Next Gen / 7.10, AquaCrop 7, CENTURY 4.0 and 4.5, and DayCent (December 2016) files. Their layouts were checked against each model's manual, official example files and the reading code of its source. The app runs none of these models, CENTURY and DayCent included: it writes the files for you to run in the model yourself, and they have not been run in the models here.</p></section>
      <p class="fine">Full derivations and references: docs/METHODS.md and docs/RESEARCH.md in the ${A("https://github.com/barsa1ly/soilguard", "project repository")}.</p>`;
    fillRev();
  }
  // the Revised values row: the number approved, and those for Texas in a fold, each with its credit
  function fillRev() {
    const x = $("[data-m-rev]");
    if (!x || !WG.fieldplan || !WG.fieldplan.approved) return;
    WG.fieldplan.approved().then(s => {
      if (!x.isConnected) return;
      items = null; // the search reads the page again
      const n = s.nation + s.state + (s.shared || 0);
      x.innerHTML = `${n ? `${n} approved: ${s.nation} in the national file${s.st ? `, ${s.state} in ${esc(s.stName || s.st)}'s own` : ""}${s.shared ? `, ${s.shared} on the review service (approved by a moderator, in everyone's plan at once)` : ""}` : "none approved yet"}${s.st ? `<details class="fp-more"><summary>Those for ${esc(s.stName || s.st)} (${s.list.length})</summary>${s.list.length
        ? `<ul class="fine">${s.list.map(r => `<li><b>${esc(r.what)}</b>: ${esc(r.value)}, ${esc(r.where)}. ${esc(r.credit)}</li>`).join("")}</ul>` : `<p class="fine">None yet.</p>`}</details>` : ". Choose a location in Texas to list them."}`;
    }).catch(() => { if (x.isConnected) x.textContent = "could not be read just now"; });
  }

  // the sections' row scrolls sideways on a narrow sheet: the chosen one is brought fully into view
  function chipInView(b) {
    if (!b) return;
    const n = $("#methodsNav"), r = b.getBoundingClientRect(), nr = n.getBoundingClientRect(), pad = 36;
    if (r.left < nr.left + pad) n.scrollLeft -= nr.left + pad - r.left;
    else if (r.right > nr.right - pad) n.scrollLeft += r.right - (nr.right - pad);
  }
  /* ---------- the sheet (2026-12-22, the design round: it was 21,000 words in one scroll, always opened on the wind notes) ----------
     One section at a time, the chips as its tabs; the others are hidden but stay in the page, as fillRev writes in one and
     the search reads them all. It opens on the section of the theme on show, unless a link (data-methods) names one. The
     focus goes to its heading (not to the search box: a phone's keyboard would come up), stays inside while it is open,
     and goes back to what opened it when it closes; opened from the Units sheet, that sheet is back when it closes. */
  const SEC_OF = { fieldplan: "m-fieldplan", soilmaps: "m-soilmaps", erosion: "m-erod", drought: "m-live" };
  const sheet = $("#methodsSheet"), body = $("#methodsBody"), hits = $("#methodsHits"), find = $("#methodsFind"), count = $("#methodsCount");
  const chips = $$("#methodsNav [data-sec]");
  chips.forEach(b => { b.type = "button"; b.id = `chip-${b.dataset.sec}`; b.setAttribute("role", "tab"); b.setAttribute("aria-controls", b.dataset.sec); });
  let from = null, under = null; // what had the focus as it opened; the sheet it was opened from
  function show(sec) {
    const x = body.querySelector(`#${sec}`) ? sec : "m-site";
    [...body.children].filter(s => s.tagName === "SECTION").forEach(s => {
      s.hidden = s.id !== x;
      s.setAttribute("role", "tabpanel"); s.setAttribute("aria-labelledby", `chip-${s.id}`); s.tabIndex = 0; // the keys scroll a section with nothing to press in it
    });
    chips.forEach(b => { const on = b.dataset.sec === x; b.classList.toggle("on", on); b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; });
    body.scrollTop = 0;
  }
  function open(section) {
    if (sheet.hidden) {
      from = document.activeElement;
      under = $("#unitsSheet") && !$("#unitsSheet").hidden ? $("#unitsSheet") : null;
      if (under) under.hidden = true;
    }
    render();
    items = null;
    find.value = ""; search();
    show(section || SEC_OF[WG.state.theme] || "m-site");
    sheet.hidden = false;
    $("#sheetBackdrop").hidden = false;
    setTimeout(() => chipInView($("#methodsNav .on")), 0); // after the sheet has laid out
    $("#methodsTitle").focus({ preventScroll: true });
  }
  // all: the sheet it was opened from closes with it (the backdrop: js/app.js openSheet)
  function close(all) {
    if (sheet.hidden) return;
    sheet.hidden = true;
    if (under && all !== true) under.hidden = false; else $("#sheetBackdrop").hidden = true;
    under = null;
    const to = from && from !== document.body && from.isConnected && from.getClientRects().length ? from : $("#methodsBtn");
    from = null;
    to.focus({ preventScroll: true });
  }

  /* The search: from 2 letters the section gives way to the table rows, paragraphs and list items of every section that
     hold the words, under their section's name, the words marked. The words as typed, side by side, when something holds
     them so; else each of them anywhere in the item. Letters are compared plainly: P₂O₅ = P2O5, ET₀ = ET0, no accents,
     one kind of dash and quote; a word of up to 3 letters starts a word (Kc is not in “backcast”), a single letter is one. */
  const norm = c => c.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[‘’′]/g, "'").replace(/[“”″]/g, '"').replace(/[–—−‐‑]/g, "-").replace(/\s/g, " ");
  const BLOCK = "td, th, p, li, summary";
  // an element's text so, with the text node and the place in it that each letter came from
  function flat(el) {
    const at = [], w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let s = "", box = null;
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const b = n.parentElement.closest(BLOCK);
      if (box && b !== box) { s += " "; at.push(null); }
      box = b;
      for (let i = 0; i < n.data.length; i++) for (const c of norm(n.data[i])) { s += c; at.push([n, i]); }
    }
    return { s, at };
  }
  const LET = /[a-z0-9]/;
  function places(s, t) { // where t stands in s
    const out = [];
    for (let i = s.indexOf(t); i >= 0; i = s.indexOf(t, i + 1)) {
      const word = t.split(" ")[0], short = word.length <= 3 && LET.test(word[0]);
      if (short && i && LET.test(s[i - 1])) continue;
      if (t.length === 1 && LET.test(s[i + 1] || " ")) continue;
      out.push([i, i + t.length]);
    }
    return out;
  }
  let items = null; // every row, paragraph and list item with its section's name, read at the first search after the sheet opens
  function readItems() {
    items = [];
    [...body.children].filter(s => s.tagName === "SECTION").forEach(sec => {
      const chip = chips.find(b => b.dataset.sec === sec.id), name = chip ? chip.textContent.trim() : "";
      let sub = "";
      sec.querySelectorAll("h4, tbody tr, p, li").forEach((el, k) => {
        if (el.tagName === "H4") { sub = k ? el.textContent.trim() : ""; return; } // a section's own heading says what its chip does
        if (el.parentElement.closest("tr, p, li")) return; // a part of an item already taken
        const fold = el.closest("details.fp-fold"), s = fold ? fold.querySelector("summary").textContent.replace(/ \(\d+\)$/, "") : sub;
        items.push({ el, sec: sec.id, name: s ? `${name} › ${s}` : name, s: flat(el).s });
      });
    });
  }
  function mark(el, terms) {
    const { s, at } = flat(el), cut = new Map(); // text node -> [from, to) to mark
    terms.flatMap(t => places(s, t)).forEach(([a, b]) => {
      for (let k = a; k < b; k++) { if (!at[k]) continue; const [n, i] = at[k]; if (!cut.has(n)) cut.set(n, new Set()); cut.get(n).add(i); }
    });
    cut.forEach((on, n) => {
      const f = document.createDocumentFragment();
      for (let i = 0; i < n.data.length;) {
        let j = i + 1;
        while (j < n.data.length && on.has(j) === on.has(i)) j++;
        const t = n.data.slice(i, j);
        if (on.has(i)) { const m = document.createElement("mark"); m.textContent = t; f.append(m); } else f.append(t);
        i = j;
      }
      n.replaceWith(f);
    });
    return el;
  }
  let goTo = []; // the first item of each heading of the hits, for its Open
  function search() {
    const q = find.value.trim().replace(/\s+/g, " "), t = [...q].map(norm).join("").trim(), on = t.length >= 2;
    body.hidden = on; hits.hidden = !on;
    hits.replaceChildren(); goTo = [];
    if (!on) { count.textContent = ""; return; }
    if (!items) readItems();
    let terms = [t], list = items.filter(x => places(x.s, t).length);
    if (!list.length && t.includes(" ")) { terms = t.split(" "); list = items.filter(x => terms.every(w => places(x.s, w).length)); }
    let name = null, last = null, box = null;
    list.forEach(x => {
      if (x.name !== name) {
        name = x.name; last = null;
        const h = document.createElement("h4"); h.textContent = `${name} `;
        h.insertAdjacentHTML("beforeend", `<button type="button" class="link" data-m-go="${goTo.push(x) - 1}" aria-label="Open ${esc(name)}">Open →</button>`);
        hits.append(h);
      }
      const c = mark(x.el.cloneNode(true), terms);
      c.querySelectorAll("[data-m-rev]").forEach(e => e.removeAttribute("data-m-rev"));
      if (x.el.tagName === "TR") {
        const tb = x.el.closest("table");
        if (last !== tb) {
          const wrap = document.createElement("div"); wrap.className = "mtable-wrap";
          const cp = tb.cloneNode(false); cp.append(tb.tHead.cloneNode(true), box = document.createElement("tbody")); wrap.append(cp); hits.append(wrap);
          last = tb;
        }
      } else if (x.el.tagName === "LI") {
        if (last !== x.el.parentElement) { last = x.el.parentElement; box = last.cloneNode(false); hits.append(box); }
      } else { last = null; box = hits; }
      box.append(c);
    });
    count.textContent = list.length ? `${list.length} ${list.length === 1 ? "match" : "matches"}` : `Nothing found for “${q}”.`;
    if (!list.length) hits.innerHTML = '<p class="fine">Try one word of it, or open a section above.</p>';
    hits.scrollTop = 0;
  }
  function endSearch() { find.value = ""; search(); }

  $("#methodsBtn").addEventListener("click", () => open());
  $("#methodsClose").addEventListener("click", () => close());
  find.addEventListener("input", WG.util.debounce(search, 150));
  hits.addEventListener("click", e => { // a hit's section, at the hit, its fold opened
    const b = e.target.closest("[data-m-go]"), x = b && goTo[+b.dataset.mGo];
    if (!x) return;
    endSearch(); show(x.sec); chipInView($("#methodsNav .on"));
    const d = x.el.closest("details"); if (d) d.open = true;
    body.scrollTop += x.el.getBoundingClientRect().top - body.getBoundingClientRect().top - 40;
    $(`#${x.sec}`).focus({ preventScroll: true });
  });
  $("#methodsNav").addEventListener("click", e => {
    const b = e.target.closest("button[data-sec]");
    if (!b) return;
    if (find.value) endSearch();
    show(b.dataset.sec);
    chipInView(b);
  });
  $("#methodsNav").addEventListener("keydown", e => { // as the panel's tabs: the arrows move along, Enter or Space opens
    const i = chips.indexOf(document.activeElement), j = i < 0 ? undefined : { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: chips.length - 1 }[e.key];
    if (j === undefined) return;
    e.preventDefault();
    const b = chips[(j + chips.length) % chips.length];
    b.focus({ preventScroll: true }); chipInView(b);
  });
  sheet.addEventListener("keydown", e => { // Tab stays in the sheet, which covers the page
    if (e.key !== "Tab") return;
    const f = [...sheet.querySelectorAll("a[href], button, input, select, summary, [tabindex]")].filter(x => !x.disabled && x.tabIndex >= 0 && x.getClientRects().length), i = f.indexOf(document.activeElement);
    if (f.length && (e.shiftKey ? i <= 0 : i === f.length - 1)) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); }
  });
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-methods]");
    if (b) { e.preventDefault(); open(b.dataset.methods); }
  });
  // the Reviewer page (the chip at the end of the sections' row, and the button in Field plan): the Methods window closes first
  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("[data-m-review]");
    if (!b || !WG.fieldplan || !WG.fieldplan.openReviewer) return;
    e.preventDefault(); close(); WG.fieldplan.openReviewer($("#methodsBtn")); // the focus goes back to the Methods button
  });
  // Escape empties the search first, then closes; the sheet under it (Units) is not closed by the same key
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape" || sheet.hidden) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (find.value) { endSearch(); find.focus(); } else close();
  });

  return { open, close };
})();
