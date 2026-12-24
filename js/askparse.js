/* What a question in plain words means: its topic, crop, water, yield goal, place, date and numbers. Used by the Ask box
   (js/ask.js). Pure: no page, no network, and no agronomic number (the ranges below only tell a yield from another
   number). It runs in the page and under Node (the tests). Rules it keeps: not sure is said (sure false, near), never
   guessed; every number in the question is either understood or listed in unused. */
(function () {
  "use strict";

  const TOPICS = ["fert.n", "fert.p", "fert.k", "fert.other", "fert.all", "fert.buy", "plant.date", "plant.insurance", "water.need", "water.critical",
    "stage.dates", "fertig.split", "freeze.dates", "crops.grown", "crops.yield",
    "soil.type", "soil.ph", "soil.om", "soil.salt", "soil.sodium", "soil.cec", "soil.n", "soil.minerals", "soil.depth", "soil.water", "soil.moisture", "soil.drain",
    "place.about", "soil.cover", "basin.water", "basin.loss",
    "wind.risk", "wind.when", "wind.speed", "wind.dir", "wind.practice",
    "drought.now", "drought.history", "rain.recent", "rain.normal", "temp.recent", "forecast.week", "forecast.rain", "outlook",
    "help.download", "help.units", "help.sources", "help.map", "help.what", "help.hello", "help.crops", "help.soiltest", "define",
    "no.pesticide", "no.price", "no.livestock", "no.diagnosis", "no.crop", "no.place", "no.legal", "no.other", "unclear"];

  const words = s => s.trim().split(/\s+/), setOf = s => new Set(words(s));
  const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  /* ---------- states, and places outside the 48 ---------- */
  const STATES = { AL: "Alabama", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia",
    FL: "Florida", GA: "Georgia", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine",
    MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada",
    NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma",
    OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont",
    VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming" };
  const NAME_ST = Object.fromEntries(Object.entries(STATES).map(([c, n]) => [n.toLowerCase(), c]));
  Object.assign(NAME_ST, { tex: "TX", okla: "OK", kans: "KS", neb: "NE", nebr: "NE", ark: "AR", calif: "CA", colo: "CO", ariz: "AZ", minn: "MN", wisc: "WI",
    ill: "IL", mich: "MI", tenn: "TN", penn: "PA", "nuevo mexico": "NM", "n dakota": "ND", "s dakota": "SD", "n carolina": "NC", "s carolina": "SC", tejas: "TX" });
  // postal codes that are words too: in small letters they count only beside a name that is a town and nothing else
  const CODE_WORD = setOf("in or me hi ok la de oh pa al mi ma id co ne ct mo no");
  const FAR = `alaska|hawaii|puerto rico|guam|samoa|canada|alberta|saskatchewan|manitoba|ontario|quebec|british columbia|nova scotia|new brunswick|newfoundland|prince edward island|yukon|
    honolulu|hilo|maui|kauai|oahu|kona|molokai|lanai|anchorage|fairbanks|juneau|wasilla|calgary|edmonton|saskatoon|winnipeg|lethbridge|medicine hat|regina|toronto|montreal|vancouver bc|san juan pr|
    mexico|tamaulipas|chihuahua|sonora mexico|sinaloa|coahuila|nuevo leon|jalisco|guanajuato|michoacan|veracruz|zacatecas|queretaro|yucatan|chiapas|oaxaca|baja california|aguascalientes|san luis potosi|
    ciudad juarez|cd juarez|juarez|reynosa|matamoros|nuevo laredo|monterrey|mexicali|hermosillo|culiacan|obregon|ciudad obregon|delicias|cuauhtemoc|torreon|saltillo|guadalajara|tijuana|valle de mexicali|
    brazil|brasil|mato grosso|sao paulo|parana|goias|bahia brazil|argentina|buenos aires|uruguay|paraguay|bolivia|colombia|venezuela|ecuador|peru|guatemala|honduras|nicaragua|costa rica|el salvador|cuba|haiti|
    dominican republic|india|punjab|haryana|gujarat|maharashtra|uttar pradesh|telangana|andhra pradesh|pakistan|sindh|bangladesh|nepal|kathmandu|terai|sri lanka|china|xinjiang|mongolia|japan|korea|vietnam|thailand|
    cambodia|laos|myanmar|philippines|indonesia|malaysia|australia|queensland|new south wales|new zealand|africa|south africa|nigeria|kenya|ethiopia|ghana|uganda|tanzania|zambia|zimbabwe|malawi|mozambique|
    egypt|morocco|sudan africa|south sudan|somalia|mali|niger|burkina faso|senegal|cameroon|rwanda|madagascar|israel|iran|iraq|syria|saudi arabia|yemen|afghanistan|kazakhstan|uzbekistan|ukraine|russia|
    europe|england|united kingdom|scotland|ireland|wales|france|germany|spain|portugal|italy|greece|romania|bulgaria|hungary|austria|switzerland|netherlands|belgium|sweden|finland|serbia|croatia|south america|central america|asia|middle east|chile|norway|denmark|poland|jamaica|
    the bahamas|bahamas|virgin islands|cayman islands|barbados|aruba|iceland|siberia|taiwan|singapore|hong kong|qatar|kuwait|oman|algeria|tunisia|libya|botswana|namibia|congo|
    tokyo|osaka|beijing|shanghai|guangzhou|shenzhen|seoul|mumbai|new delhi|kolkata|chennai|bangalore|hyderabad|karachi|lahore|islamabad|dhaka|bangkok|hanoi|saigon|jakarta|kuala lumpur|dubai|abu dhabi|riyadh|baghdad|tehran|istanbul|tel aviv|gaza|
    nairobi|lagos|johannesburg|addis ababa|kinshasa|casablanca|dakar|reykjavik|helsinki|budapest|bucharest|kyiv|kiev|munich|rio de janeiro|caracas|guayaquil|canberra|auckland`
    .replace(/\s*\n\s*/g, "").split("|").map(s => s.trim()).filter(Boolean);
  const FAR_RE = new RegExp(`(?<![a-z])(?<!new )(${FAR.sort((a, b) => b.length - a.length).map(reEsc).join("|")})(?![a-z])`, "g");

  /* parts of the country that are no town and no county: the app works at a point, so the page asks for a town or county */
  const REGION = new RegExp("(?<![a-z])((?:(?:north|south|east|west|central|northern|southern|eastern|western|southwest|southeast|northwest|northeast|upper|lower|far|north ?central|south ?central|east ?central|west ?central)(?:ern)? )*" +
    "(?:(?:texas|oklahoma|nebraska|florida|idaho|tx|ok|ne) panhandle|high plains|south plains|southern plains|rolling plains|great plains|coastal plains?|panhandle|hill country|coastal bend|gulf coast|upper gulf coast|corn belt|cotton belt|wheat belt|mississippi delta|arkansas delta|mid ?south|midwest|" +
    "llano estacado|permian basin|trans pecos|trans-pecos|big bend|rio grande valley|blackland prairies?|blacklands|winter garden region|central valley|san joaquin valley|sacramento valley|imperial valley|salinas valley|willamette valley|" +
    "columbia basin|palouse|red river valley|sand ?hills|flint hills|ozarks|piedmont|bootheel|delmarva|eastern shore|black belt|snake river plain|magic valley|treasure valley|mesilla valley|san luis valley|pecos valley|valle del rio grande|valle de texas))(?![a-z])", "g");

  /* ---------- the vocabulary ---------- */
  const MONTHS = { january: 1, jan: 1, enero: 1, february: 2, feb: 2, febrero: 2, march: 3, mar: 3, marzo: 3, april: 4, apr: 4, abril: 4, may: 5, mayo: 5, june: 6, jun: 6, junio: 6,
    july: 7, jul: 7, julio: 7, august: 8, aug: 8, agosto: 8, september: 9, sept: 9, sep: 9, septiembre: 9, october: 10, oct: 10, octubre: 10, november: 11, nov: 11, noviembre: 11,
    december: 12, dec: 12, diciembre: 12 };
  const MON = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join("|");

  // the app's 12 crops; the first that fits wins, so spring wheat stands before wheat
  const CROPS = [
    ["wheat_spring", "(?:hard |soft )?(?:red |white )?spring wheat|spring[- ]sown wheat|(?:dark )?northern spring(?: wheat)?|(?:hard red|hard white|soft white) spring|hrsw(?: wheat)?|dnsw?(?: wheat)?|durums?(?: wheat)?|trigo de primavera|trigo duro|trigo cristalino"],
    ["wheat", "(?:hard |soft )?(?:red |white )?(?:winter )?wheats?|(?:hrww?|srww?|hwww?|swww?)(?: wheat)?|(?:hard|soft) (?:red|white)(?: winter)?|trigos?(?: de invierno)?"],
    ["corn", "(?:field |grain |yellow |dent |white )?corns?|maize|maiz|elotes?"],
    ["sorghum", "(?:grain )?sorghums?|milos?|sorgos?(?: para grano| de grano)?"],
    ["cotton", "(?:upland |pima |acala )?cottons?|acala|pima|algodon(?:es)?|algodonero"],
    ["soybean", "soy ?beans?|soyas?|sojas?|soys?|frijol(?:es)? de soya|frijol(?:es)? soya|beans?"], // "beans" alone: with another kind before it, see cropsOf
    ["peanut", "(?:runner |spanish |valencia |virginia )?peanuts?|goobers?|cacahuates?|cacahuetes?|mani"],
    ["sunflower", "sun ?flowers?|girasol(?:es)?"],
    ["rice", "rice|arroz"],
    ["alfalfa", "alfalfas?|lucerne"],
    ["bermuda", "(?:coastal |tifton |common )*bermudas?(?: ?grass)?(?: hay)?|coastal(?: hay)?|(?:tifton ?\\d\\d|midland ?99)(?: (?:bermudas?|hay|grass))?|tifton(?= (?:hay|grass|bermuda))|jiggs|grass hay|hay meadows?|zacate bermuda|heno de zacate"],
    ["potato", "(?:russet |red |irish |white |yukon gold )?potato(?:e?s)?|russets?|spuds?|taters?|papas?|patatas?"]];
  const CROP_RE = CROPS.map(([k, w]) => [k, new RegExp(`(?<![a-z])(?:${w})(?![a-z])`, "g")]);
  const CROP_AS = { cotton: "cotton", corn: "corn", sorghum: "sorghum", wheat: "wheat", wheat_spring: "wheat", soybean: "soybeans", peanut: "peanuts", sunflower: "sunflowers", rice: "rice", alfalfa: "alfalfa", bermuda: "bermuda", potato: "potatoes" };
  const CROP_WORD = new RegExp(`^(?:${CROPS.map(c => c[1]).join("|")})$`);
  // crops, plants and animals' feeds the app has nothing for; the longest first
  const OTHER = `sw(?:ee|e|ea)t[- ]?corns?|pop ?corn|(?:indian|ornamental|decorative|baby|flint|flour|candy|hominy) corn|wild rice|egyptian wheat|sorghum (?:syrup|molasses|cane)|(?:syrup|molasses) (?:sorghum|cane)|(?:perennial|rhizoma) peanuts?|(?:soy ?beans?|beans) (?:for|as|into) (?:hay|silage|haylage|forage)|
    camelina|carinata|kenaf|lupins?|lupines?|miscanthus|chia|lavender|tomatillos?|cassava|yuca|guayule|stevia|ginseng|amaranths?|spelt|emmer|einkorn|kernza|papayas?|mangos?|mangoes|kiwis?|pomegranates?|persimmons?|elder ?berr(?:y|ies)|leeks?|shallots?|artichokes?|parsnips?|rutabagas?|brussels sprouts?|collards?|kohlrabi|cilantro|basil|parsley|ginger|turmeric|horseradish|jicama|taro|macadamias?|chestnuts?|eucalyptus|bamboo|poplars?|willows?|lespedeza|sainfoin|trefoil|mushrooms?|(?:crab|johnson) ?grass hay|kochia hay|habas?|(?:silage|forage|sweet) (?:corn|sorghums?|milo|wheat)|(?:corn|maize|sorghum|milo|wheat|oat|rye|barley|triticale) (?:silage|haylage)|
    (?:corn|sorghum|milo|wheat) (?:(?:that is|to be|being|is|i am|we are) )?(?:(?:chopped|chop|chopping|cut|cutting|put up|grown|planted|raised) )?(?:for|as|into) (?:silage|haylage|earlage|forage|hay)|(?:wheat|corn|sorghum|milo|oat|rice|soybean) hay|wheat pasture|graze ?out wheat|silage|haylage|earlage|baleage|green ?chop|
    sorghum(?: ?x ?| ?- ?| by | and | times | )sudan(?: ?grass)?|sudan ?grass|sudex|sudan|hay ?grazer|haygrazer|hegari|(?:red ?top |sweet |hay |forage )cane(?: hay)?|cane hay|red ?top|broom ?corn|
    maiz (?:(?:de|para|of|for) )?(?:dulce|palomero|ensilaje|ensilado|ensilar|forrajero|forraje|pozolero|azul)|elotes? dulces?|papas? dulces?|patatas? dulces?|trigo (?:(?:de|para|of|for) )?(?:forrajero|forraje|pastoreo|ensilaje)|sorgo (?:(?:de|para|of|for) )?(?:forrajero|forraje|ensilaje|sudan|escobero)|ensilaje|forraje|pastura|potreros?|
    bermudas?(?: ?grass)? (?:golf (?:courses?|greens?)|lawns?|yards?|turf|greens?|fairways?|sod)|golf (?:courses?|greens?)|putting greens?|fairways?|sod farm|sod|(?:prairie|native|meadow) (?:hay|range|pastures?|meadow)|prairie grass|range ?land|pasture ?land|pastures?|cottonseed|
    sw(?:ee|e|ea)t[- ]?potato(?:e?s)?|sweet ?taters?|camotes?|yams?|(?:pinto|dry|black|kidney|navy|green|lima|mung|garbanzo|edible|snap|fava|great northern) beans?|frijol(?:es)?(?! de soya| soya)|black ?eyed peas?|cow ?peas?|chick ?peas?|field peas?|winter peas?|peas?|lentils?|lentejas?|garbanzos?|
    tomato(?:e?s)?|jitomates?|tomates?|(?:bell |chile |chili |hot )?peppers?|chiles?|chilis?|jalapenos?|onions?|cebollas?|garlic|ajo|lettuce|lechuga|cabbages?|repollo|spinach|broccoli|cauliflower|kale|carrots?|zanahorias?|cucumbers?|pepinos?|squash|calabazas?|zucchini|pumpkins?|okra|
    (?:water)?melons?|sandias?|melones|cantaloupes?|radish(?:es)?|turnips?|beets?|sugar ?beets?|betabel|sugar ?cane|cana de azucar|tobacco|asparagus|celery|eggplants?|
    pecans?|nogal(?:es)?|nuez|nueces|almonds?|almendras?|walnuts?|pistachios?|hazelnuts?|grapes?|vineyards?|vines|uvas?|vinas?|citrus|grapefruits?|oranges?|naranjas?|lemons?|limones|limon|limes|apples?|manzanas?|peach(?:es)?|duraznos?|pears?|plums?|cherr(?:y|ies)|avocados?|aguacates?|olives?|figs?|orchards?|
    blue ?berr(?:y|ies)|straw ?berr(?:y|ies)|fresas?|black ?berr(?:y|ies)|rasp ?berr(?:y|ies)|cranberr(?:y|ies)|berries|bananas?|pineapples?|coffee|cocoa|cacao|
    oats?|avena|barley|cebada|rye(?! ?grass)|centeno|triticale|millets?|mijo|canola|rape ?seed|sesame|ajonjoli|guar|safflowers?|cartamo|flax|mustard|buckwheat|quinoa|hemp|marijuana|cannabis|weed plants?|hops|mint|
    clovers?|vetch|sunn hemp|teff|timothy|orchard ?grass|fescue|rye ?grass|bahia(?: ?grass)?|bluestem|wheat ?grass|switch ?grass|klein ?grass|love ?grass|brome(?: ?grass)?|buffalo ?grass|native grass(?:es)?|st\\.? augustine|zoysia|turf(?: ?grass)?|lawns?|yards?|cesped|pasto|
    gardens?|vegetables?|veggies|verduras|hortalizas|flowers|flower beds?|roses?|ornamentals?|trees?|shrubs?|christmas trees?|pines?|fruit trees?|cactus|aloe|agave|herbs`.replace(/\s*\n\s*/g, "");
  const OTHER_RE = new RegExp(`(?<![a-z])(?:my |the |our )?(${OTHER})(?![a-z])`, "g"), OTHER_ONE = new RegExp(`^(?:${OTHER})$`);

  // a crop's types that are towns as well ("upland cotton", "Virginia peanuts", "Tifton 85"), and yellow leaves in Spanish: hidden from the place finder
  const TYPE_RE = /(?<![a-z])(?:tifton[ -]?\d\d|tifton(?= (?:hay|grass|bermuda))|midland[ -]?99|(?:upland|pima|acala)(?= cotton)|(?:valencia|virginia|spanish|runner)(?= (?:type )?peanuts?(?![a-z]))|yukon gold|(?<=(?:maiz|elotes?|papas?|patatas?|camotes?) )dulces?|(?<=(?:esta|estan|pone|ponen|ponga|puso|poniendo|hojas|planta|plantas|color|medio|muy|todo|toda|bien|veo|mas|poco|tan) )amarill[oa]s?)(?![a-z])/g;
  // soils that share a name with a town; before a texture word they are the soil ("Amarillo fine sandy loam")
  const TEXTURE = "(?:(?:very )?fine|coarse|sandy|loamy|silty|clayey|gravelly|cobbly|stony|clay|silt|loam|sand|loams|muck|peat)";
  const SERIES = "pullman|amarillo|acuff|olton|sherm|brownfield|patricia|miles|abilene|dalhart|dallam|gruver|lofton|estacado|springer|tivoli|houston black|houston|blackland|burleson|branyon|austin|heiden|crockett|tabor|windthorst|vernon|norfolk|cecil|drummer|hastings|hord|keith|ulysses|richfield|harney|crete|webster|clarion|nicollet|tama|sharpsburg|holdrege|valentine|dundee|sharkey|commerce|sassafras|hagerstown|miami|crosby|brookston|palouse|walla walla|portneuf|san joaquin|hanford|panoche|yolo|fargo|barnes|williams|hidalgo|victoria|orelia|willacy|laredo|harlingen|mercedes|uvalde|knippa|pecos|reeves|tillman|foard|kirkland|bethany|renfrow|grant|pond creek|tiptonville|lufkin|nacogdoches|lubbock|portales|clovis|ralls|mansker|berda|potter|posey|arch|drake|gomez|seagraves|tokio|stegall|slaughter|midland";
  const SOIL_NAME = `(?!${TEXTURE}(?![a-z]))[a-z]+`; // "miami silt loam": the name is miami, not "miami silt"
  const SERIES_RE = new RegExp(`(?<![a-z])(?:(houston black)|(${SOIL_NAME}(?: ${SOIL_NAME})?)(?= ${TEXTURE} (?:${TEXTURE} )*(?:soils?|series|loam|loams|sand|clay)(?![a-z])| (?:clay|loam|sand|silt loam|series)(?![a-z]))|(${SERIES})(?= (?:soils?(?! (?:type|ph|test|moisture|map|temp|survey|depth|texture|series|name))|series|map ?unit)(?![a-z])))`, "g");

  const SERIES_OR = new RegExp(`(?<=\\b(?:is|are) (?:this|it|that|these|they|(?:my|the|our) (?:soil|ground|land|dirt|field|place|farm)) (?:an? |more like )?)(${SERIES}) or (?:an? )?(${SERIES})(?![a-z])`, "g"); // "is this Amarillo or Acuff"
  // towns whose name is an ordinary word, typed in small letters: taken after "in", "near", "at", else not
  const SOFT = setOf(`acton ada alice alpine amber athena atlas ayer azure barry bee benjamin berry blanchard brea buffalo burke calvin colon comfort como cope crystal daisy dante darwin delta diamond donald drew earth eden
    eagle energy eros fairplay faith flushing fountain gravity gray happy haven hooks hope hydro imperial independence iota jane joy julian junction jupiter kite laguna lake liberal liberty llano loyal magnet mason mentor
    meridian mesa mesquite mobile nice oracle orange orchid ord orient pablo paradise pearl pierre pike plains platea polo post price rainbow ray reading rex roff rose ruby rule salmon sandwich shamrock story strawberry
    sulphur summit superior temple uncertain union utopia van venus violet walker weed welcome wells wink winner woody worth young crane sterling canyon`);
  // ordinary words (many are a town's name somewhere): never a place in small letters, unless a state or "County" follows
  const COMMON = setOf(`nitro web dent leach leaches gully gullies fastest accident acme advance agency ages ai airport almond alpha alto anchor annex apache apex arab arial arp assumption august axis ball banks banner basin beacon bear beaver bell bells belt between bison black
    blanket blossom blue bode boring boron bow box branch breaks bright brilliant brush bud bunch burden cache calcium campo carbon carbonate cascade cash cedar cement center central centre century chance cherry chico chloride
    christmas circle clay clever climax clover cocoa cole colo combine conception concrete cook cool corn cottonwood coyote cucumber day deal deer defiance delphi diagonal dike dish divide drain duck early echo economy effort
    english equality excel experiment export farmer farmers fate felt fertile fielding finger flat force forest forks fox freedom friend friendly frost funk gap garden gas gate gates gateway gem glide globe golden grace granite
    grant grants green gross grove gully guy guys gypsum halfway hamlet harvest hatch haystack hazard helper hickory hill home honor hood house hundred hurt ideal impact index industry interior island isle java joiner justice
    kappa keys landing lawn lead leaf learned likely limestone lodge long loop luck lucky luna magazine magna malo man many marble mark marks mars max may meadow media meta micro midway miles milo mineral minor mountain mutual
    narrows national navy normal north northwest novice oak okay olive omega ono orchard outlook oval overly page paint park parkway pax peak pine pink plain playas plum point pony pound power powers progress protection railroad
    rains rake rand rea reader reedy reform register reliance republic reserve reservoir retreat rew rice ridge rio rivers rock rocky roots rye sage saline sandstone sandy scissors section segundo sentinel shell short shorter
    silo silt smiley spade speed spray spring stamps standard star start startup stem strong success sudan sun sunflower sunrise sunset surprise tab tangent tea thermal thor tiger time toast tombstone tony tool tornado tower
    trail triangle universal university valle valley wall walnut war ward waves west western white why willow windmill winter wisdom wise zap zinc
    a about above across after again against all almost alone along already also always am among an and another any anybody anymore anyone anything anyway are area around as ask asked asking at away back bad be because been before
    behind being below best better big both bother bring brought but buy by call called calling came can cannot care case change check class close come comes coming compare compared cold could county couple cover cut cuts cutting
    data date dates days dead decide deep degree degrees did different dirt do does doing done down draw dry due during each easy edge either else end enough even ever every everybody everything exactly expect sells selling buys fixes carries stocks makes pays runs works lives calls explain extra fair
    fall far farm farming fast feed feel feet few field fields fifth figure file fill final find fine first fit fix flood folks follow following food foot for form forth fourth free from front full further get gets getting give
    given gives go goes going gone good got great ground grow growing grown grows guess had half hand happen happened happens hard has have having hay he head hear heat heavy hello help her here hey hi high higher him his history
    hit hold holding holds homework hope hot hour hours how however i idea if important in inch inches indeed inside instead into is it its job just keep kept kind kinda knew know known lab land large last late lately later laugh
    learn least leave left less lesson let level levels light like line list little live load local look looking looks lose lost lot lots low lower made main make makes making map maps matter maybe me mean means measure middle
    might mile mind mine minute money month months more morning most mostly move much must my name nah near nearly need needed needs neighbor neighbors never new next night no nobody none noon nor not nothing notice now number
    numbers of off office often old on once one ones online only onto open or order other others our out outside over own pass past pay people per percent person phone pick picture piece place places plan plans plant planted
    planting plants please plot plus poor possible pretty probably problem project pull push put putting question questions quick quit quite rain ran range rate rates rather read ready real really reason record recent recently
    region rest result results right road rough round row rows run running said same sand save saw say says school season seasons second see seed seeds seem seems seen sell send set seven several shallow share she shop should show
    shut side simple since single site size slow small so soil soils some somebody somehow someone something sometimes somewhere soon sorry sort south spot spread stand state states stay still stop store story straight stuff such
    suppose sure surface switch take taken takes taking talk talking teach teacher tell ten test tests than thank thanks that the their them then there these they thick thin thing things think this those though thought thousand
    through till tillage to today together told tomorrow tonight too took top topsoil total tough tract tried true try trying turn two type types under until up upper us usage use used uses using usual usually value values very
    wait walk want wanted wants warm was watch water way we weather week weekend weekly weeks well went were wet what whatever when whenever where whether which while who whole whose will wind window wish with within without
    wonder wondering word work working works world worry worse worst would write wrong yeah year years yes yesterday yet you your yours zero zone zones monday tuesday wednesday thursday friday saturday sunday three four five six
    eight nine eleven twelve dad mom granddad grandpa son brother wife uncle boss client producer landowner rancher agent student students professor teacher consultant buddy customer campus town city country farmland ranch
    pasture ahead ago afternoon evening summer autumn average annual inside bare base bales bushels acres acre pounds tons rainfall blow blowing blows blew bloom blooming flower dust dusty damage deeper depth earliest latest
    emerge emerged fixing forecast gauge gallons genuinely grade graph grain hail highs lows humidity humid ice snow snowing jointing kill lately layer layers loan measured mix mid needing nutrient nutrients
    planter plow plowed plowing pump pumping reach recommend recommended residue sprinkler stage stages storm storms stripper stubble supply temperature thanks timing topdress tractor trend usually wells yield yields
    wake brown smith iron coffee stone door sharp falls cross boundary towns heard bacon love swift jack cloud prairie major rich slope wood king queen bent bond box butler barber baker carter fisher cook bar bays gulf trees grass weeds leaves sick eaten elevator bringing
    golf upland pima acala dulce pasture hay
    calculator chart download equation estimate export pdf powerpoint report screen screenshot spreadsheet website app link login password`);
  // Spanish: small words that show the language, and words the rules know, each with its English
  const ES_SMALL = setOf("que cuanto cuanta cuantos cuantas cuando donde como cual cuales quien el la los las un una unos unas de del al en para pa por con sin y o mi mis su sus tu esta este esto estas estos ese esa eso hay va van ha han he se le les lo es son esta estan ser ya mas muy si aqui aca ahorita ahora tengo tiene quiero quisiera necesito necesita puedo puede debo debe hago hace hacer favor gracias hola buenas buenos quiere decir significa cada desde hasta antes despues porque nos me");
  const EN_SMALL = setOf("the how much many what whats is are for in on my do does did i when where which who will would should can could of to and it this that with a an at from have has need get you your be was were if or not");
  const ES = `cuanto=how~much cuanta=how~much cuantos=how~many cuantas=how~many cuando=when donde=where adonde=where como=how cual=which cuales=which quien=who quienes=who porque=because
    paga=pays pagan=pay pagar=pay pagaria=pay palido=pale palida=pale palidas=pale triste=sad tristes=sad secando=drying secandose=drying amarillento=yellowish amarillenta=yellowish marchito=wilted marchita=wilted quemando=burning nitrogeno=nitrogen fosforo=phosphorus fosfato=phosphorus fosfatos=phosphorus potasio=potash potasa=potash azufre=sulfur cinc=zinc boro=boron cal=lime yeso=gypsum hierro=iron fierro=iron calcio=calcium magnesio=magnesium manganeso=manganese cobre=copper minerales=minerals
    todo=all toda=all todos=all todas=all cic=cec abono=fertilizer abonos=fertilizer abonar=fertilizer fertilizante=fertilizer fertilizantes=fertilizer fertilizar=fertilizer fertilizacion=fertilizer nutrientes=nutrients amoniaco=ammonia estiercol=manure
    sembrar=plant siembra=planting siembras=planting siembro=plant siembran=plant sembrando=planting sembrado=planted sembre=planted sembro=planted sembramos=plant siembre=plant plantar=plant planto=plant plantan=plant plantacion=planting
    cosecha=harvest cosechar=harvest cosecho=harvest cosechan=harvest pizca=harvest pizcar=harvest levantar=harvest levanto=harvest trillar=harvest
    riego=irrigation riegos=irrigation irrigado=irrigated irrigada=irrigated regado=irrigated regada=irrigated regar=irrigate riego=irrigation regarlo=irrigate regarla=irrigate temporal=dryland secano=dryland
    pivote=pivot pivotes=pivot goteo=drip cintilla=drip surco=furrow surcos=furrow aspersion=sprinkler aspersores=sprinkler pozo=well pozos=well bomba=pump bombear=pump
    agua=water aguas=water lluvia=rain lluvias=rain llover=rain lloviendo=raining llueve=rain llueva=rain llovio=rained llovido=rained lloviera=rain precipitacion=precipitation humedad=moisture nieve=snow nevar=snow granizo=hail tormenta=storm tormentas=storm
    pronostico=forecast clima=weather tiempo=weather semana=week semanas=weeks manana=tomorrow hoy=today ayer=yesterday anoche=last~night noche=night noches=nights proximo=next proxima=next proximos=next proximas=next siguiente=next siguientes=next dia=day dias=days mes=month meses=months ano=year anos=years anual=annual
    ultimo=last ultima=last ultimos=last ultimas=last pasado=last pasada=last pasados=last pasadas=last primera=first primer=first primero=first temprano=early tarde=late fecha=date fechas=dates lunes=monday martes=tuesday miercoles=wednesday jueves=thursday viernes=friday sabado=saturday domingo=sunday
    helada=freeze heladas=freeze helar=freeze hielo=freeze escarcha=frost sequia=drought sequias=drought seco=dry seca=dry secos=dry reseco=dry
    suelo=soil suelos=soil tierra=soil tierras=soil terreno=soil tipo=type clase=type textura=texture arena=sand arenoso=sandy arenosa=sandy arcilla=clay barro=clay limo=silt
    parcela=field parcelas=field campo=field rancho=field milpa=field labor=field lugar=place
    sal=salt sales=salt salado=salty salada=salty salinidad=salinity salino=saline salina=saline salinos=saline salitre=salt salitroso=salty sodio=sodium sodico=sodic acido=acid acida=acid acidez=acid alcalino=alkaline alcalina=alkaline
    organica=organic organico=organic materia=matter profundo=deep profunda=deep profundidad=deep hondo=deep honda=deep caliche=caliche roca=rock capas=layers capa=layer raices=roots
    viento=wind vientos=wind aire=wind aires=wind racha=gust rachas=gusts rafaga=gust rafagas=gusts polvo=dust polvareda=dust~storm tolvanera=dust~storm tolvaneras=dust~storm erosion=erosion vuela=blow volar=blow vuele=blow sopla=blow soplar=blow fuerte=strong fuertes=strong direccion=direction lado=side rumbo=direction
    verano=summer invierno=winter otono=fall primavera=spring
    temperatura=temperature temperaturas=temperature calor=hot frio=cold caliente=hot grados=degrees
    etapa=stage etapas=stage florece=bloom florear=bloom florea=bloom floracion=bloom flor=bloom flores=bloom madura=mature maduro=mature madurez=mature madurar=mature espiga=head espigar=head espigamiento=head capullo=boll capullos=boll cuadros=squares jilotea=silk jiloteo=silk
    rendimiento=yield rendimientos=yield rinde=yield rinden=yield rinda=yield rindan=yield rendir=yield meta=goal promedio=average normal=normal normalmente=normally usualmente=usually generalmente=usually pacas=bales paca=bale libras=pounds libra=pound toneladas=tons tonelada=ton galones=gallons galon=gallon pulgadas=inches pulgada=inch hectarea=hectare hectareas=hectares acres=acres unidades=units
    cultivo=crop cultivos=crops cultivan=grow cultivar=grow cultiva=grow necesito=need necesita=need necesitan=need ocupa=need ocupan=need ocupo=need requiere=need requieren=need lleva=need gasta=use consume=use usa=use usan=use falta=lack
    echo=apply hecho=apply echar=apply echarle=apply echan=apply echo=apply echarle=apply pongo=apply poner=apply ponerle=apply pone=apply ponen=apply aplicar=apply aplico=apply aplica=apply aplican=apply aplicarle=apply mete=apply meter=apply meto=apply dosis=rate cantidad=amount recomienda=recommend recomiendan=recommend recomendacion=recommend recomendada=recommended debo=should
    condado=county aqui=here aca=here cerca=near seguro=insurance aseguranza=insurance seguros=insurance limite=final
    plaga=pest plagas=pests gusano=worm gusanos=worms pulgon=aphid pulgones=aphids insecticida=insecticide herbicida=herbicide fungicida=fungicide maleza=weeds malezas=weeds hierba=weeds hierbas=weeds fumigar=spray~pest rociar=spray veneno=insecticide
    semilla=seed semillas=seed glifosato=glyphosate atrazina=atrazine matahierba=herbicide matahierbas=herbicide matamaleza=herbicide matamalezas=herbicide malation=malathion defoliante=defoliant desecante=desiccant dinero=money producto=product productos=product quimicos=chemical
    quelite=weeds quelites=weeds monte=weeds zacate=grass trips=thrips chinche=stink~bugs chinches=stink~bugs cogollero=armyworm picudo=weevil chapulin=grasshoppers chapulines=grasshoppers mosquita=whiteflies nematodo=nematodes nematodos=nematodes barrenador=borer pulga=fleahoppers pulgas=fleahoppers  diabrotica=rootworm langosta=locusts grillos=crickets minador=leafminer cuscuta=dodder conchuela=beetles bicho=bugs bichos=bugs insecto=insects insectos=insects acaro=mites acaros=mites aranita=mites
    roya=rust hongo=fungus hongos=fungus tizon=blight moho=mold mildiu=mildew cenicilla=mildew pudricion=rot manchas=spots mancha=spots enfermedad=disease enfermedades=disease marchito=wilted marchita=wilted marchitas=wilted marchitando=wilting rojas=red roja=red moradas=purple morada=purple
    matar=kill mato=kill maten=kill controlar=control controlo=control quitar=get~rid~of quito=get~rid~of eliminar=get~rid~of elimino=get~rid~of
    vacas=cows vaca=cow ganado=cattle becerros=calves borregos=sheep chivos=goats caballos=horses precio=price precios=price cuesta=cost cuestan=cost vale=cost renta=rent costo=cost costos=cost hojas=leaves hoja=leaf amarillas=yellow amarilla=yellow enferma=sick matas=plants mata=plant plantas=plants planta=plant
    descargar=download descarga=download archivo=file unidades=units metrico=metric mapa=map cuenca=watershed peor=worst mejor=best mayor=most menos=less mucha=much mucho=much poca=little historia=history sigue=still fuerte=strong perder=lose perdida=loss proteger=protect proteccion=protect evitar=prevent parar=stop detener=stop reducir=reduce cobertura=cover rastrojo=stubble cortina=windbreak cortinas=windbreak
    de=of del=of el=the la=the los=the las=the en=in para=for por=by con=with y=and o=or mi=my mis=my un=a una=a sin=without es=is son=are esta=is este=this sobre=about no=not si=if tengo=have tiene=have
    hacer=do hago=do puedo=can puede=can hay=there~is entre=between contra=against junto=near alto=high alta=high bajo=low baja=low altas=highs bajas=lows maxima=high minima=low maximas=highs minimas=lows grande=big`;
  const ES_EN = Object.fromEntries(words(ES).map(p => { const [a, b] = p.split("="); return [a, b.replace(/~/g, " ")]; }));
  const ES_BAD = "(?:(?:la|el|las|los|al|a|mala|malas) )*(?:malezas?|hierbas?|quelites?|monte|zacate|plagas?|gusanos?|pulgon(?:es)?|insectos?|bichos?|trips|chinches?|aranas?|hongos?|roya)";
  const ES_PHRASE = [[new RegExp(`\\b(?:matan?|secar?|acabar? con|acabo con)(?= ${ES_BAD}\\b)`, "g"), "kill"], [/\barana roja\b/g, "spider mites"], [/\bgallinas? ciegas?\b/g, "grubs"], [/\bpulgas? saltonas?\b/g, "fleahoppers"], [/\bfalsos? medidor(?:es)?\b/g, "loopers"], [/\bzacate johnson\b/g, "johnsongrass"], [/\bregulador(?:es)? de crecimiento\b/g, "growth regulator"], [/\bacabo con\b|\bacabar con\b/g, "get rid of"],
    [/\b(?:amarillos?|amarillas?)\b/g, "yellow"], [/\bse (?:me |nos |le |les )?(?:esta |estan )?(?:seca|secan|secando|muere|mueren|muriendo)\b(?! (?:el suelo|la tierra|el pozo|la presa|el terreno))/g, "is dying"],
    [/\bse (?:me |nos )?(?:seco|acabo|descompuso) (?:el |la |mi )?(?:pozo|bomba|pivote|agua)\b/g, "the well went dry"], [/\bya no (?:lo |la |le )?(?:riego|regamos|regar|tengo (?:agua|riego|pozo)|hay (?:agua|riego|pozo)|tiene (?:agua|riego))\b/g, "the well went dry"],
    [/\bque (?:puedes?|sabes?) (?:hacer|contestar|responder|decirme)\b|\bpara que (?:sirve|es) est[ae] (?:pagina|app|aplicacion|sitio|mapa|cosa)\b/g, "what can you do"], [/\b(al|por|cada) ano\b/g, "a year"], [/\bque quiere decir\b|\bque significa\b|\bque significan\b/g, "what does mean"], [/\bcada (cuando|cuanto|cuantos dias)\b/g, "how often"], [/\ba (que|cuantos) (fecha|dias)\b/g, "when"], [/\b(en |para )?que (fecha|dia|mes|epoca)s?\b/g, "when what month"],
    [/\bque tan ?(to|ta|tos|tas)\b/g, "how much"], [/\bque tan\b/g, "how"], [/\bde (que|cual) (lado|direccion|rumbo|parte)\b|\bde donde\b/g, "from which direction"], [/\bpor ?que\b/g, "why"], [/\bpara cuando\b/g, "when"], [/\bque es (el |la |un |una )?/g, "what is "], [/\bque son (los |las )?/g, "what is "],
    [/\bva a llover\b|\bvaya a llover\b/g, "will it rain"], [/\bva a helar\b/g, "will it freeze"], [/\bha llovido\b/g, "has it rained"], [/\bva a (hacer|haber|estar)\b/g, "will it"], [/\bfin de semana\b/g, "weekend"], [/\besta semana\b/g, "this week"], [/\beste mes\b/g, "this month"], [/\beste ano\b/g, "this year"],
    [/\bfalta de agua\b/g, "water stress"], [/\bse lleve la tierra\b|\bse vuele la tierra\b|\bse vuele el suelo\b|\bse lleve el suelo\b/g, "blow the soil away"], [/\bcomo le hago (para|pa) que\b|\bcomo (evito|evitar) que\b|\bpara que no\b/g, "how do i prevent"], [/\bquimico\b/g, "chemical"], [/\bcompania de seguros\b/g, "insurance"],
    [/\bmateria organica\b/g, "organic matter"], [/\bconductividad electrica\b/g, "electrical conductivity"], [/\bultimo dia\b/g, "last day"], [/\bpor aca\b|\bpor aqui\b/g, "here"], [/\bcuanto (cuesta|vale|cuestan)\b|\ba como esta\b/g, "price"], [/\bmas (pega|dana|afecta)\b|\b(pega|dana|afecta) mas\b/g, "hurt most"], [/\bque le (pongo|echo|hecho)\b/g, "what should i apply"], [/^ *(y )?que\b|\bque (?=tipo|clase|suelo|tierra|cultivos?|abono|fertilizante|etapa)/g, "what"], [/\b(se|le|les|lo|que)\b/g, ""]];

  // words the topics are made of: typing errors are corrected only towards these
  const VOCAB = words(`nitrogen phosphorus phosphate potash potassium sulfur sulphur boron calcium magnesium manganese gypsum fertilizer fertilizers fertility fertilize fertigation chemigation recommendation recommendations recommended application
    cotton sorghum wheat soybean soybeans peanut peanuts sunflower sunflowers alfalfa potato potatoes bermuda bermudagrass coastal irrigated irrigation irrigate dryland rainfed pivot furrow sprinkler subsurface planting planted
    insurance drought rainfall precipitation forecast temperature temperatures moisture organic matter salinity saline sodium texture erosion erodibility windbreak prevailing direction residue stubble average freeze watershed
    drainage runoff evapotranspiration capacity available wilting profile bedrock hardpan caliche alkaline alkalinity acidity weather outlook tomorrow yesterday thursday wednesday saturday bushel bushels pounds gallons county
    maturity harvest flowering tassel tasseling silking blooming emergence growing degree cropland grassland download spreadsheet celsius fahrenheit metric sources citation herbicide insecticide fungicide glyphosate atrazine aphids
    nitrogeno fosforo fertilizante algodon cacahuate girasol sequia pronostico sembrar siembra helada
    spring tomato tomatoes onion onions pumpkin pumpkins pecan pecans watermelon watermelons pepper peppers lettuce cabbage carrots cucumber cucumbers strawberries blueberries canola barley sesame`);
  const VOCAB_SET = new Set(VOCAB);
  // words one letter from a word above that people do mean: left alone
  const LEAVE = setOf("phosphide phosphides barely union unions strings string sprint sprig sprigs sprigging sprang paper papers carrot droughty planter planters windier budget rained rainier planned planner willing welting averaged pond ponds stumble reside emergency plantings slant planet planes plane plains grower growers heather leather feather whether seating meeting eating canola castor sweat wheal pilot profit bottle button rotten bottom matters master mattered batter better latter later winter county country counties count counts courts pounding rounds grounds gallon allons bushes brushes average averages coverage beverage forest fores forecasts direct directions sorted sourced source course courses hardest harvested harvests harvester tassels texture textures mixture pasture postures metrics meters organics organize sodium podium residues residual resident capacities profiles prolific planning planter planters painting pointing printing bolting melting pelting reason season seasons seasonal stubbles erosions explosion corrosion drainages freezer freezes frees breeze breezes sneeze boron baron salient stable tables ruffian coastal coaster postal warranted citations situation");

  /* ---------- 1. tidy ---------- */
  const FRACTION = { "\u00bc": "0.25", "\u00bd": "0.5", "\u00be": "0.75" };
  function clean(t) {
    return String(t == null ? "" : t).slice(0, 800).normalize("NFC")
      .replace(/[\u2018\u2019\u02bc\u00b4`]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2010-\u2015\u2212]/g, "-").replace(/[\u200b-\u200d\u2060\ufeff]/g, "")
      .replace(/[\u2080-\u2089]/g, c => String(c.charCodeAt(0) - 0x2080)).replace(/[\u00bf\u00a1]/g, " ").replace(/\s+/g, " ")
      .replace(/(\d) ?([\u00bc-\u00be])/g, (m, d, f) => d + FRACTION[f].slice(1)).replace(/[\u00bc-\u00be]/g, f => FRACTION[f]).trim();
  }
  // small letters without accents, letter for letter, so a position in one is the same in the other
  const flat = s => Array.from({ length: s.length }, (_, i) => (s[i].normalize("NFD")[0] || s[i]).toLowerCase()[0] || " ").join("");
  const key = s => flat(clean(s)).replace(/[.']/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const blank = (s, a, b, by = " ") => s.slice(0, a) + by.repeat(b - a) + s.slice(b);

  // the letters to change to get from a to b (a swap of two neighbours is one), given up above max
  function apart(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let p2 = null, p1 = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const row = [i]; let low = i;
      for (let j = 1; j <= b.length; j++) {
        let v = Math.min(p1[j] + 1, row[j - 1] + 1, p1[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (p2 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, p2[j - 2] + 1);
        row.push(v); if (v < low) low = v;
      }
      if (low > max) return max + 1;
      p2 = p1; p1 = row;
    }
    return p1[b.length];
  }
  // the word of the vocabulary a misspelt word means, or null: one letter for 5 to 7 letters, two from 8 on, same first letter, no tie
  const fixMemo = new Map();
  function fixWord(w) {
    if (w.length < 5 || !/^[a-z]+$/.test(w) || VOCAB_SET.has(w) || COMMON.has(w) || SOFT.has(w) || LEAVE.has(w) || CROP_WORD.test(w) || OTHER_ONE.test(w) || ES_EN[w] || NAME_ST[w] || MONTHS[w]) return null;
    if (fixMemo.has(w)) return fixMemo.get(w);
    const max = w.length >= 8 ? 2 : 1; let best = max + 1, hit = null;
    for (const v of VOCAB) {
      if (v[0] !== w[0] || v.length < 5) continue;
      if (w === v + "s" || w + "s" === v) { best = 0; hit = v; break; }
      const lim = v.length >= 8 ? max : 1, d = apart(w, v, lim);
      if (d > lim) continue;
      if (d < best) { best = d; hit = v; } else if (d === best && hit !== null && v !== hit && v !== hit + "s" && hit !== v + "s") hit = "";
    }
    const r = best <= max && hit ? hit : null;
    fixMemo.set(w, r);
    return r;
  }

  /* ---------- 2. places ---------- */
  const NOT_NAME = setOf("the a an of in on at my this that and or for to is are was it we i do does how what when where which who near by with from around here there el la los las de del en un una mi por para con y");
  const PREP = /^(?:in|near|at|around|by|outside|from|nearby|en|cerca|over|down|up|north|south|east|west|northeast|northwest|southeast|southwest|above|below|toward|towards|past|close|next|behind|inside|across)$/;
  const AFTER_PLACE = /^(?:this|last|next|for|on|when|how|what|with|during|since|and|today|tomorrow|tonight|yesterday|right|now|to|is|are|was|the|my|from|if|or|over|past|will|did|does|esta|este|la|el|hoy|ayer|manana|para|y)$/;
  const ES_GROUND = setOf("mesa vega loma llano llanos laguna sierra bajo alto tiro echo"); // the lie of the land, and what a sower does: towns only with a capital
  const HERE = /\b(?:here|this (?:place|spot|field|farm|location|point|site|ground|pixel|quarter|tract|dirt|area)|my (?:place|farm|field|land|ground|county|area|school|spot)|our (?:place|farm|field|county|campus|school|area)|where i (?:live|am|farm)|aqui|por aca|mi (?:parcela|rancho|campo|milpa))\b/;

  function placeOf(raw, low, o) {
    const memo = new Map();
    const ask = (name, st) => {
      const k = `${name}|${st || ""}`;
      if (!memo.has(k)) {
        let r = [];
        try { r = (o.find && o.find(name, st || null)) || []; } catch (e) { r = []; }
        const n = key(name), alt = [n, n.replace(/\bsaint\b/g, "st"), n.replace(/\bst\b/g, "saint"), n.replace(/\bmount\b/g, "mt"), n.replace(/\bmt\b/g, "mount"), n.replace(/\bfort\b/g, "ft"), n.replace(/\bft\b/g, "fort")];
        const whole = r.filter(h => h && alt.includes(key(h.name)) && (!st || h.st === st));
        const more = r.filter(h => h && !whole.includes(h) && alt.some(a => new RegExp(`^${reEsc(a)} (?:county|parish)$`).test(key(h.name))) && (!st || h.st === st));
        // a city whose full name is longer: Boise City, Nashville-Davidson, Macon-Bibb County; before a smaller town of the short name
        const big = NAME_ST[n] ? [] : r.filter(h => h && !h.county && !whole.includes(h) && (st ? h.st === st : h.people >= 50000 && !plain(n)) && alt.includes(key(String(h.name).replace(/[-/].*$| City$/, ""))));
        const lead = big.length && (!whole.length || (!whole[0].on && !(whole[0].people >= big[0].people)));
        memo.set(k, (lead ? big.concat(whole) : whole.concat(big)).concat(more).slice(0, 8));
      }
      return memo.get(k);
    };
    // the words, with where they stand; a comma or a full stop after a word ends a name
    const T = []; const re = /[a-z0-9][a-z0-9'.&-]*/g; let m;
    while ((m = re.exec(low))) {
      const w0 = m[0].replace(/[.'&-]+$/, ""), end = m.index + w0.length, w = w0.replace(/[.']/g, "");
      if (!w) continue;
      T.push({ w, a: m.index, b: end, cap: /[A-Z]/.test(raw[m.index]), caps: /^[^a-z]*$/.test(raw.slice(m.index, end)) && /[A-Z]/.test(raw[m.index]), stop: /^[.']*\s*[,;:?!()]/.test(low.slice(end)) || /^\.\s/.test(low.slice(end)) && w.length > 3, comma: /^\.?\s*,/.test(low.slice(end)) });
    }
    const n = T.length, letters = raw.replace(/[^A-Za-z]/g, ""), shout = letters.length > 3 && letters === letters.toUpperCase();
    const capShare = T.filter(t => t.cap).length / Math.max(1, T.filter(t => /^[a-z]/.test(t.w)).length), title = capShare > 0.7 && n > 3; // every word has a capital: it says nothing
    const mixed = !shout && !title;
    const name = (i, j) => T.slice(i, j).map(t => t.w).join(" ");
    const said = (i, j) => raw.slice(T[i].a, T[j - 1].b);
    const span = (i, j) => [T[i].a, T[j - 1].b];
    const unbroken = (i, j) => { for (let k = i; k < j - 1; k++) if (T[k].stop) return false; return true; };
    const plain = w => COMMON.has(w) || VOCAB_SET.has(w) || EN_SMALL.has(w) || CROP_WORD.test(w) || OTHER_ONE.test(w) || !!MONTHS[w] || (o.es && (ES_SMALL.has(w) || !!ES_EN[w])) || TERM_WORD.has(w) || PRODUCT_WORD.has(w) || !!fixWord(w);
    const crop = w => CROP_WORD.test(w);
    const isCap = i => mixed && T[i].cap && (i > 0 && !(T[i - 1].stop && !T[i - 1].comma));
    // the state that starts at word j: { st, len, sure } (sure: not a small word such as "in" or "ok")
    const stateAt = j => {
      if (j >= n) return null;
      for (let len = 3; len >= 1; len--) { const s = j + len <= n && unbroken(j, j + len) && name(j, j + len); if (s && NAME_ST[s]) return { st: NAME_ST[s], len, sure: true }; }
      const w = T[j].w;
      if (w.length === 2 && STATES[w.toUpperCase()]) return { st: w.toUpperCase(), len: 1, sure: !CODE_WORD.has(w) || (T[j].caps && !shout) };
      return null;
    };
    const found = (i, j, st, hits, extra) => ({ txt: said(i, j), kind: "name", st: st || (hits[0] && hits[0].st) || null, lat: hits[0] ? hits[0].lat : null, lon: hits[0] ? hits[0].lon : null, hits, ...extra, span: span(i, j) });
    const isCo = w => /^(?:county|countys|counties|co|cty|cnty|parish)$/.test(w);
    // may these words be a name at all? no small words at its ends, no sentence break inside
    const nameable = (i, j) => j > i && unbroken(i, j) && !NOT_NAME.has(T[j - 1].w) && (!NOT_NAME.has(T[i].w) || /^(?:la|el|los|las|del|de)$/.test(T[i].w) && j - i > 1) && !/^\d/.test(T[i].w);
    const outside = [];
    const mask = low.replace(/\bnew mexico\b/g, x => "#".repeat(x.length));
    for (const f of mask.matchAll(FAR_RE)) outside.push([f.index, f.index + f[0].length, f[1]]);
    { // "the weather on Mars", and Bermuda where the weather is asked for: the grass has none
      const f = /(?<![a-z])on ((?:the )?moon|mars|venus|jupiter|saturn|mercury|pluto)(?![a-z])/.exec(low) || /(?:weather|forecast|temperatures?|rain|rained|snow|hurricanes?)(?: \w+){0,4} (?:in|for|on|at) (bermuda)(?! ?(?:grass|hay|pasture|field|meadow|lawn|ground|stand|sprig))(?![a-z])/.exec(low);
      if (f && !/nitrogen|fertiliz|phosph|potas|irrigat|yield|\bplant/.test(low)) { const a = f.index + f[0].lastIndexOf(f[1]); outside.push([a, a + f[1].length, f[1]]); }
    }

    /* a. a name with its county or its state: nothing else in the sentence can be meant */
    let best = null;
    const better = p => { if (!best || p.score > best.score) best = p; };
    for (let j = 1; j < n; j++) {
      if (isCo(T[j].w)) { // "Deaf Smith County", "Kingfisher Co OK"
        const s = stateAt(j + 1), next = s && (s.sure || T[j].comma || j + 2 === n) ? s : null;
        for (let len = Math.min(3, j); len >= 1; len--) {
          const i = j - len;
          if (!nameable(i, j) || T[j - 1].stop || /^(?:my|the|this|our|your|per|each|every|what|which|same|mi)$/.test(T[j - 1].w)) continue;
          const nm = name(i, j), full = `${nm} county`;
          let h = ask(full, next && next.st); if (!h.length && next) h = ask(`${nm} parish`, next.st);
          if (T[j].w === "co" && !h.length) continue;
          if (h.length) { better({ ...found(i, next ? j + 1 + next.len : j + 1, next && next.st, h), score: 100 + len }); break; }
        }
      }
      if (/^condados?$/.test(T[j - 1].w)) { // "condado de Hidalgo"
        const i = /^(?:de|del)$/.test(T[j].w) ? j + 1 : j;
        for (let len = Math.min(3, n - i); len >= 1; len--) {
          if (!unbroken(i, i + len)) continue;
          const s = stateAt(i + len), h = ask(`${name(i, i + len)} county`, s && s.st);
          if (h.length) { better({ ...found(j - 1, s ? i + len + s.len : i + len, s && s.st, h), score: 101 + len }); break; }
        }
      }
      const s = stateAt(j);
      if (s && (!T[j - 1].stop || T[j - 1].comma)) { // "Hays KS", "Holt, Nebraska"
        for (let len = Math.min(4, j); len >= 1; len--) {
          const i = j - len;
          if (!nameable(i, j) || (len > 1 && isCo(T[j - 1].w))) continue;
          const nm = name(i, j), all = T.slice(i, j), prev = i > 0 ? T[i - 1].w : "", near = /^(?:near|around|outside|at|in|by|of|from|en)$/.test(prev);
          const lone = i === 0 && j + s.len === n; // nothing else was typed
          if (all.every(t => crop(t.w)) && !(lone || (near && !(prev === "in" && !T[j - 1].comma && !s.sure)))) continue; // "corn Oklahoma": the crop, then the state
          if (all.every(t => plain(t.w)) && !(lone || near || T[j - 1].comma || (mixed && all.every(t => t.cap)))) continue; // "rates Kansas"
          if (!s.sure && !T[j - 1].comma && !(all.some(t => !plain(t.w)) && !(o.es && /^(?:de|la|al|mi|pa|me|no)$/.test(T[j].w)) && (j + 1 === n || near || shout))) continue; // "Hugo ok what date"
          if (len === 1 && /^(?:in|near|around)$/.test(nm)) continue;
          const h = ask(nm, s.st);
          // "at Cotton Center Texas" is not Center, TX: the whole name stands after "at", and the list does not have it
          if (h.length && mixed && i > 1 && T[i - 1].cap && !T[i - 1].stop && T[i].cap && PREP.test(T[i - 2].w) && !PREP.test(T[i - 1].w) && !NOT_NAME.has(T[i - 1].w)) { better({ ...found(i - 1, j + s.len, s.st, []), score: 90 + len }); break; }
          if (h.length) { better({ ...found(i, j + s.len, s.st, h), score: 90 + len + (s.sure ? 5 : 0) }); break; }
        }
      }
    }
    // a foreign place wins, unless its words belong to a US town with its state ("Mexico, MO", "Peru IL", "Palmer, Alaska")
    for (const [a, b, w] of outside) {
      if (best && a >= best.span[0] && b <= best.span[1] && !/^(?:alaska|hawaii)$/.test(w)) continue;
      if (/^(?:regina|kona|bahia|yukon|juarez|peru|cuba|china|colombia|mali|niger|wales|regina)$/.test(w) && best) continue;
      if (/^(?:yukon|wales|cuba|obregon|delicias|chile|norway|denmark|poland|jamaica)$/.test(w) && !/\b(?:in|en|near)\s+$/.test(low.slice(0, a))) continue;
      let i = T.findIndex(t => t.b > a), j = T.findIndex(t => t.b >= b) + 1;
      while (i > 0 && T[i - 1].cap && mixed && !plain(T[i - 1].w) && !(T[i - 1].stop && !T[i - 1].comma) && j - i < 5) i--; // "Reynosa Tamaulipas"
      if (mixed && i > 0 && T[i - 1].comma && T[i - 1].cap) i--;
      for (const [a2, b2] of outside) if (a2 < T[i].a && T[i].a - b2 <= 2) i = T.findIndex(t => t.b > a2);
      let [x, y] = span(i, j);
      for (const [a2, b2] of outside) if (a2 >= y && a2 - y <= 2) y = b2;
      return { no: raw.slice(x, y), span: [x, y] };
    }
    if (best) return { place: best };

    // what people call a city: "corpus", "san antone"
    for (let i = 0; i < n; i++) {
      const two = i + 1 < n && T[i].w === "san" && T[i + 1].w === "antone", full = two ? "san antonio" : T[i].w === "corpus" && !(i + 1 < n && T[i + 1].w === "christi") ? "corpus christi" : null, h = full && ask(full, "TX");
      if (h && h.length) return { place: found(i, i + (two ? 2 : 1), "TX", h) };
    }

    /* b. a part of the country */
    for (const r of low.matchAll(REGION)) {
      const a = r.index, b = a + r[0].length, st = /texas|tx/.test(r[0]) ? "TX" : /oklahoma/.test(r[0]) ? "OK" : /nebraska/.test(r[0]) ? "NE" : /florida/.test(r[0]) ? "FL" : /idaho/.test(r[0]) ? "ID" : null;
      return { place: { txt: raw.slice(a, b), kind: "name", st, lat: null, lon: null, hits: [], region: true, span: [a, b] } };
    }
    for (let i = 0; i < n; i++) { // "the Texas Hill Country", "west Texas", "valle de Mesilla", "Verde Valley"
      if (T[i].w === "valle" && i + 1 < n && /^(?:de|del)$/.test(T[i + 1].w) && i + 2 < n) return { place: { txt: said(i, i + 3), kind: "name", st: null, lat: null, lon: null, hits: [], region: true, span: span(i, i + 3) } };
    }

    /* c. a name after "in", "near", "at"; or with a capital inside a sentence; or a word that is nothing else */
    const person = i => i > 0 && /^(?:mr|mrs|ms|dr|named|name|neighbor|uncle|aunt|cousin|brother|son|wife|professor|coach|called)$/.test(T[i - 1].w);
    const inState = new Set(); // a word of a state's name is no town by itself ("north dakota")
    for (let i = 0; i < n; i++) { const s = stateAt(i); if (s && s.sure && T[i].w.length > 2) for (let k = i; k < i + s.len; k++) inState.add(k); }
    const cands = [], prevIs = (i, w) => i > 0 && T[i - 1].w === w;
    for (let i = 0; i < n; i++) {
      for (let len = Math.min(4, n - i); len >= 1; len--) {
        const j = i + len;
        if (!nameable(i, j) || person(i)) continue;
        if (len === 1 && MONTHS[T[i].w] || T[i].w === "ogallala" && prevIs(i, "the")) continue;
        if ((inState.has(i) && inState.has(j - 1)) || (inState.has(i) && inState.has(i - 1)) || (inState.has(j - 1) && inState.has(j))) continue;
        const all = T.slice(i, j), nm = name(i, j), prev = i > 0 ? T[i - 1].w : "", prev2 = i > 1 ? T[i - 2].w : "";
        if (len === 1 && nm.length < 3) continue;
        if (prev === "the" && !(j < n && /^(?:area|county|region|country|field|fields|farm|place|station|soil|airport|office|valley|campus|school)$/.test(T[j].w))) continue; // "the Brazos", "the Canadian": a river
        if (/^(?:my|our|your|his|her|their|this|that|a|an)$/.test(prev) && !(mixed && T[i].cap)) continue; // "my hillside"
        if (len === 1 && /^(?:\d+|two|three|four|five|six|eight|ten|both|some|each|every|no|any)$/.test(prev) && !(mixed && T[i].cap)) continue; // "the four wheeler"
        const prep = i > 0 && !T[i - 1].stop && (PREP.test(prev) || prev === "of" && /^(?:north|south|east|west|northeast|northwest|southeast|southwest|n|s|e|w|outside|side|n?e|n?w|s?e|s?w|town|city)$/.test(prev2) || prev === "de" && prev2 === "cerca");
        const caps = all.every((t, k) => isCap(i + k) || /^(?:de|la|el|of|the|del)$/.test(t.w) && k > 0) || (mixed && len > 1 && all.every(t => t.cap));
        const odd = all.some(t => !plain(t.w) && !SOFT.has(t.w)); // a word that is no ordinary word
        const isCrop = all.every(t => crop(t.w) || OTHER_ONE.test(t.w));
        const strongPrep = prep && /^(?:near|outside|cerca|around|of)$/.test(prev) || prev === "de";
        const alone = i === 0 && j === n;
        let w = 0;
        if (isCrop) w = alone ? 0 : 0; // a crop's name is the crop, unless its state or "County" was said
        else if (prep && caps) w = 80; else if (prep && odd) w = 78;
        else if (prep && len > 1 && all.some(t => !EN_SMALL.has(t.w))) w = 60; // "in big spring"
        else if (prep && SOFT.has(nm) && (j === n || T[j - 1].stop || /^(?:this|last|next|for|on|when|how|what|with|during|since|and|today|tomorrow|tonight|right|now|to|is|the|my)$/.test(T[j].w)) && !/^(?:from|by|up|down|over|past)$/.test(prev)) w = strongPrep ? 62 : 55;
        else if (caps && !all.every(t => plain(t.w))) w = 50;
        else if (caps && len > 1) w = 45;
        else if (mixed && i === 0 && T[0].cap && odd) w = 44;
        else if (odd) w = 40;
        else if (len > 1 && alone) w = 42;
        else if (len > 1) w = 20;
        if (w) cands.push({ i, j, w: w + len, len, odd, caps, prep, strongPrep });
      }
    }
    cands.sort((a, b) => b.w - a.w || b.len - a.len);
    const tried = cands.slice(0, 40);
    for (const c of tried) {
      const nm = name(c.i, c.j);
      if (/^(?:country club|center point|four corners|five corners|center line|key center|dry run|half moon|long view|white house|lake view|river road|cut off|level green|rising sun|state line|the plains|point place|south point|east side|west side|good hope|north east|crystal river|new town|old town)$/.test(nm) && !c.caps) continue;
      const h = ask(nm, null);
      if (!h.length) continue;
      const people = Math.max(...h.map(x => x.people || 0)), town = h.some(x => key(x.name) === key(nm));
      if (c.w < 40 && people < 5000) continue;
      if (c.w < 50 && !c.prep && people < (c.odd ? 200 : 3000)) continue;
      if (!c.caps && !c.prep && c.j < n && crop(T[c.j].w) && people < 3000 && h[0].st !== "TX") continue; // "pima cotton": a kind of it, sooner than a small town far away
      if (!town && !c.prep && !c.caps) continue; // a county's name alone, in small letters, is too often a word ("creek", "iron")
      const lone = c.i === 0 && c.j === n;
      if (!c.caps && !c.prep && !lone && c.len === 1 && people < 3000 && h[0].st !== "TX") continue; // a word by itself in small letters does not take the reader to a small town far away
      // "el campo", "en la mesa": words of the sentence, not El Campo and La Mesa
      if (o.es && !c.caps && !lone && (!c.prep || c.len > 1 && /^(?:el|la|los|las)$/.test(T[c.i].w)) && T.slice(c.i, c.j).every(t => ES_SMALL.has(t.w) || !!ES_EN[t.w] || ES_GROUND.has(t.w))) continue;
      // a state was said and no such town is known in it ("Water Valley, TX"): never the town of another state
      const s = stateAt(c.j);
      if (s && (s.sure || T[c.j - 1].comma && c.j + s.len === n) && !h.some(x => x.st === s.st)) return { place: found(c.i, c.j + s.len, s.st, []) };
      return { place: found(c.i, c.j, null, h) };
    }
    /* d. a state by itself; then a name after "near" that no list knows: the page asks */
    for (let i = 0; i < n; i++) {
      const s = stateAt(i);
      if (!s) continue;
      const w = T[i].w;
      if (w.length === 2 && !(T[i].caps && !shout) && !(s.sure && i > 0 && /^(?:in|for|near|across|en)$/.test(T[i - 1].w))) continue;
      const un = tried.find(c => c.j === i && c.odd && (c.prep || c.caps)); // a town no list knows, with its state
      if (un) return { place: found(un.i, i + s.len, s.st, []) };
      let a = i; if (i > 0 && /^(?:north|south|east|west|central|northern|southern|eastern|western|northeast|northwest|southeast|southwest|upstate|northeastern|northwestern|southeastern|southwestern)$/.test(T[i - 1].w)) a = i - 1;
      return { place: { txt: said(a, i + s.len), kind: "name", st: s.st, lat: null, lon: null, hits: [], state: true, span: span(a, i + s.len) } };
    }
    for (const c of tried) {
      if (!c.odd || !c.prep || c.len > 2) continue;
      const one = cands.filter(d => d.i === c.i && d.odd && d.prep && T.slice(d.i, d.j).every(t => !plain(t.w))).sort((a, b) => b.len - a.len)[0];
      if (!one) continue;
      // in small letters: a word no list knows, right after "in" or "near" and at the end of its part ("rain in kitale last week")
      const next = one.j < n ? T[one.j].w : "", lost = /^(?:in|near|at|around|outside|nearby|en|cerca)$/.test(T[one.i - 1].w) && T.slice(one.i, one.j).every(t => t.w.length > 3 && !known(t.w)) && (!next || T[one.j - 1].stop || AFTER_PLACE.test(next));
      if (!(one.caps || one.strongPrep || lost)) continue;
      return { place: { ...found(one.i, one.j, null, []), st: null } };
    }
    // "forecast for Mumbai": the same after "for", where only the weather is asked for
    for (let i = 1; i < n; i++) {
      if (T[i - 1].w !== "for" || T[i - 1].stop || known(T[i].w) || T[i].w.length < 4 || !T.slice(Math.max(0, i - 5), i - 1).some(t => /^(?:forecast|weather|temperature|temperatures|pronostico|clima)$/.test(t.w))) continue;
      const next = i + 1 < n ? T[i + 1].w : "";
      if (!next || T[i].stop || AFTER_PLACE.test(next)) return { place: { ...found(i, i + 1, null, []), st: null } };
    }
    return {};
  }

  /* ---------- 3. numbers ---------- */
  const ONES = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, eighteen: 18, una: 1, un: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, doce: 12, quince: 15 };
  const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90, cien: 100, ciento: 100, doscientos: 200, doscientas: 200, trescientos: 300, cuatrocientos: 400 };
  const alt = o => Object.keys(o).sort((a, b) => b.length - a.length).join("|");
  const WNUM = `(?:(?:(?:a|one|two|three|four|five) )?hundred(?: (?:and )?(?:${alt(TENS)})(?:[ -](?:${alt(ONES)}))?)?|(?:${alt(TENS)})(?:[ -](?:y )?(?:${alt(ONES)}))?|(?:${alt(ONES)})|half an?|a)(?: and a half| y medi[ao]| y media)?`;
  const DNUM = "(?:\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+ \\d/\\d|\\d*\\.\\d+|\\d+)(?: and a half| y medi[ao])?";
  const NUM = `(?:${DNUM}|${WNUM})`;
  function numOf(s) {
    let t = s.trim(), add = 0;
    if (/(?: and a half| y medi[ao])$/.test(t)) { add = 0.5; t = t.replace(/(?: and a half| y medi[ao])$/, ""); }
    if (/^half/.test(t)) return 0.5;
    const f = /^(\d+) (\d)\/(\d)$/.exec(t); if (f) return +f[1] + f[2] / f[3];
    if (/^[\d.,]+$/.test(t)) return parseFloat(t.replace(/,/g, "")) + add;
    let v = 0;
    for (const w of t.split(/[ -]+/)) {
      if (w === "hundred") v = (v || 1) * 100; else if (w === "a") v = v || 1; else if (ONES[w]) v += ONES[w]; else if (TENS[w]) v += TENS[w];
    }
    return v + add;
  }
  const UNITS = [["bale", "bales?|bails?|pacas?"], ["bu", "bushels?|bushells?|bushles?|bushls?|bushals?|buschels?|bushel?s|busheles|bus|bu"], ["cwt", "cwts?|hundred ?weights?|quintales"], ["ton", "tons?|tonnes?|toneladas?"], ["t", "mg(?=/ha)|t(?=/(?:ac|a|ha)\\b)"],
    ["lb", "pounds?|lbs?|libras?|#"], ["kg", "kilograms?|kilos?|kgs?"], ["unit", "units?|unidades"], ["gpm", "gpm|gallons? (?:per|a) minute"], ["gal", "gallons?|gals?|galones|galon"], ["oz", "ounces?|oz|onzas?|pints?|quarts?"],
    ["area", "acres?|ac(?![ -]?(?:in|ft|foot|feet))|hectares?|hectareas?|ha|sections?|quarters?"], ["acin", "(?:acre|ac)[ -]?(?:inch(?:es)?|in|feet|foot|ft)"], ["in", "inch(?:es)?|pulgadas?|in\\.|in(?= of (?:rain|water))|\""], ["ft", "feet|foot|ft|pies"], ["len", "miles?|yards?|cm|mm|centimeters?|millimeters?|meters?|metres?|m"],
    ["ppm", "ppm|parts per million|mg/kg"], ["ds", "ds/m|mmhos?(?:/cm)?"], ["deg", "degrees?|deg|grados|° ?[fc]?|f(?= (?:day|night|soil|temp))"], ["pct", "%|percent|per cent|por ciento"], ["mph", "mph|miles per hour"],
    ["time", "days?|dias?|weeks?|wks?|semanas?|months?|mos?|meses|mes|years?|yrs?|anos?|hours?|hrs?|horas?|minutes?|seasons?"], ["money", "dollars?|bucks|cents|dolares"], ["leaf", "leaf|leaves|true leaf"], ["head", "head|cows|cattle|steers|pairs|cabezas|goats|sheep"]];
  const UNIT_RE = UNITS.map(u => `(?:${u[1]})`).join("|"), UNIT_KEY = UNITS.map(([k, r]) => [k, new RegExp(`^(?:${r.replace(/\(\?=(?:[^()]|\([^()]*\))*\)/g, "")})$`)]);
  const QTY = new RegExp(`(?<![a-z0-9.\\-/$])(${NUM})(?:\\s*(?:-|to|or|and|a|o)\\s*(${DNUM}))?\\s*[-+]?\\s*(${UNIT_RE})(?![a-z0-9])(?:\\s*(?:/|per|an?|por|p/)\\s*(acre|ac|a|hectare|hectarea|ha|cutting|cut|corte)(?![a-z]))?`, "g");
  // the units a yield of each crop is told in, and the range that makes it a yield (only to know a goal from another number)
  const YIELD = { cotton: { bale: [0.3, 8], lb: [150, 3500], "kg/ha": [200, 4000] }, corn: { bu: [15, 450], "t/ha": [1, 28], "kg/ha": [1000, 28000] }, sorghum: { bu: [10, 250], lb: [700, 14000], cwt: [8, 140], "t/ha": [0.5, 16], "kg/ha": [500, 16000] },
    wheat: { bu: [8, 200], lb: [600, 12000], "t/ha": [0.5, 14], "kg/ha": [500, 14000] }, soybean: { bu: [8, 120], "t/ha": [0.5, 8], "kg/ha": [500, 8000] }, peanut: { lb: [700, 9000], ton: [0.4, 4.5], "t/ha": [0.8, 10], "kg/ha": [800, 10000] },
    sunflower: { lb: [500, 4500], cwt: [5, 45], "kg/ha": [500, 5000] }, rice: { lb: [2000, 14000], cwt: [20, 140], bu: [50, 320], "t/ha": [2, 16], "kg/ha": [2000, 16000] }, alfalfa: { ton: [0.5, 14], "t/ha": [1, 32] },
    bermuda: { ton: [0.5, 14], "t/ha": [1, 32] }, potato: { cwt: [80, 1000], ton: [5, 50], "t/ha": [10, 110] } };
  YIELD.wheat_spring = YIELD.wheat;
  const BARE_UNIT = { cotton: v => (v <= 8 ? "bale" : "lb"), corn: () => "bu", wheat: () => "bu", wheat_spring: () => "bu", soybean: () => "bu", sorghum: v => (v < 300 ? "bu" : "lb"), peanut: () => "lb", sunflower: () => "lb", rice: v => (v > 1000 ? "lb" : "bu"), alfalfa: () => "ton", bermuda: () => "ton", potato: () => "cwt" };
  const fits = (crop, unit, v) => { const r = crop && YIELD[crop] && YIELD[crop][unit]; return !!r && v >= r[0] && v <= r[1]; };
  const NUTRIENT = "nitrogen|nitrogeno|phosphorus|phosphate|fosforo|fosfato|potash|potassium|potasio|potasa|sulfur|sulphur|zinc|boron|lime|limestone|gypsum|urea|uan|ammonia|anhydrous|dap|map|mop|p2o5|k2o|fertilizer|fertilizante|abono|litter|manure|compost|seed|ams|actual|n|p|k|s";
  const TESTED = { p: "P", phosphorus: "P", phosphate: "P", phos: "P", fosforo: "P", k: "K", potassium: "K", potash: "K", potasio: "K", n: "N", nitrogen: "N", nitrate: "N", nitrates: "N", "no3": "N", "no3-n": "N", "nitrate-n": "N", "nitrate n": "N", nitrato: "N", nitratos: "N", nitrogeno: "N", s: "S", sulfur: "S", sulphur: "S",
    zinc: "Zn", zn: "Zn", boron: "B", b: "B", iron: "Fe", fe: "Fe", calcium: "Ca", ca: "Ca", magnesium: "Mg", mg: "Mg", manganese: "Mn", mn: "Mn", copper: "Cu", cu: "Cu", sodium: "Na", na: "Na" };
  const TEST_WORD = alt(TESTED).split("|").map(reEsc).join("|");

  function numbers(raw, low0, now) {
    let low = low0;
    const R = { goals: [], tests: [], amounts: [], products: [], unused: [], over: [], date: null, dates: [], period: null, ahead: null, coords: null, zip: null, years: [] };
    const txt = (a, b) => raw.slice(a, b).trim();
    const lift = (re, fn) => { low = low.replace(re, (...m) => { const g = typeof m[m.length - 1] === "object" ? m.slice(0, -1) : m, at = g[g.length - 2]; const keep = fn(g, at) === false; return keep ? m[0] : " ".repeat(m[0].length); }); };
    const drop = (at, s) => R.unused.push([at, txt(at, at + s.length)]);
    // one span of time is answered; the same month of two years side by side; another one is named as not used (R.over)
    const period = (p, at) => {
      const q = R.period, end = x => x.at + x.txt.length;
      if (!q) { R.period = { ...p, at }; return; }
      if (!p.txt || at < end(q) && at + p.txt.length > q.at) return;
      if (q.m && !q.m2 && q.year && p.year && (p.m || q.m) === q.m && !p.m2) { q.years = [...new Set((q.years || [q.year]).concat(p.year))]; const a = Math.min(q.at, at); q.txt = txt(a, Math.max(end(q), at + p.txt.length)); q.at = a; }
      else if (q.year && !q.m && !q.season && p.m && !p.year && !p.m2) { const a = Math.min(q.at, at); q.m = p.m; q.txt = txt(a, Math.max(end(q), at + p.txt.length)); q.at = a; } // "in 2012 in June"
      else R.over.push([at, p.txt]);
    };

    // names that hold a digit are not numbers
    lift(/\bhuc[ -]?\d+\b|\bp2o5\b|\bk2o\b|\bno3(?:-n)?\b|\bnh[34]\b|\bso4\b|\bd[0-4]\b|\bmehlich[ -]?(?:3|iii|1|i)\b|\bm3p?\b|\bbray[ -]?(?:p[ -]?)?[12]\b|\btifton[ -]?\d\d\b|\bt[ -]?85\b|\bmidland[ -]?99\b|\b2 ?,? ?4[ -]?d\b|\bdd ?60s?\b|\bweg ?\d\b|\bi-?\d{1,2}(?= (?:highway|exit))|\b[vr]\d{1,2}\b|\ber2?\b|\b4r\b|\bco2\b|\b1099\b|\bh2o\b/g, (g, at) => { if (/^bray|^mehlich|^m3/.test(g[0])) R.lab = true; });
    // NOAA's outlooks by their names: "the 8 to 14 day outlook"
    lift(/(?<![\d.])(?:6 ?(?:-|to|a) ?10|8 ?(?:-|to|a) ?14|3 ?(?:-|to|a) ?4)[ -]?(?:days?|dias?|weeks?|semanas?)\b/g, (g, at) => { R.ahead = R.ahead || { txt: txt(at, at + g[0].length), days: 14, named: true }; R.far = true; });
    // coordinates: two numbers with decimals, or with N and W; never a sentence
    lift(/(?<![\d.])(?:lat(?:itude)?[ :=]*)?([+-]?\d{1,2}\.\d{2,})\s*°?\s*([ns])?\s*[,; /]\s*(?:and )?(?:lon(?:g|gitude)?[ :=]*)?([+-]?\d{1,3}\.\d{2,})\s*°?\s*([ew])?(?![\d.])/g, (g, at) => {
      const lat = +g[1] * (g[2] === "s" ? -1 : 1); let lon = +g[3] * (g[4] === "w" && +g[3] > 0 ? -1 : 1);
      if (lon > 60 && lon < 130 && g[4] !== "e" && lat > 20) lon = -lon; // typed without the minus
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return false;
      R.coords = { lat, lon, txt: txt(at, at + g[0].length), span: [at, at + g[0].length] };
    });
    // fewer decimals ("40.85, -97.6", "33.6N 101.9W"): only with the minus or the W, and in the US
    if (!R.coords) lift(/(?<![\d.-])(\d{2}(?:\.\d+)?)\s*°?\s*n?\s*[,; /]\s*(-\s?\d{2,3}(?:\.\d+)?|\d{2,3}(?:\.\d+)?(?=\s*°?\s*w\b))\s*°?\s*(?:w\b)?(?![\d.])/g, (g, at) => {
      const lat = +g[1], lon = -Math.abs(+g[2].replace(/\s/g, ""));
      if (!g[0].includes(".") || lat < 24 || lat > 49.6 || lon < -125 || lon > -66 || R.coords) return false;
      R.coords = { lat, lon, txt: txt(at, at + g[0].length), span: [at, at + g[0].length] };
    });
    // fertilizer grades and products
    lift(/(?<![\d.])\d{1,2}(?:\.\d)?-\d{1,2}-\d{1,2}(?:-\d{1,2}(?:s|zn)?)?(?![\d])|(?<![\d.])(?:28|32) (?:or|vs|versus|and) (?:28|32)(?![\d.]| ?(?:%|lb|pounds|inch|bu))|(?<![\d.])(?:11-52|18-46|10-34|12-40|46-0|28-0|32-0|82-0)(?![\d-])|\b(?:uan|urea|liquid) ?-?(?:28|30|32|46)\b|(?<![\d.])(?:28|30|32) ?(?:%|percent)(?: (?:uan|nitrogen|n|liquid))?(?![a-z])|\buan ?(?:28|32)\b|(?<=\b(?:feeding|feed|it|running|run|inject|injecting|putting|put|of|some|my|apply|applying) )(?:28|32|thirty[ -]two|twenty[ -]eight)(?= (?:through|thru|on|down|with|per|and when|\?)|\?|$)|(?<=\b(?:gallons? of|gals? of|how much) )(?:28|32|thirty[ -]two|twenty[ -]eight)(?![\d.]| ?(?:%|percent|lb|pounds|inch|bu))/g, (g, at) => { R.products.push(txt(at, at + g[0].length)); drop(at, g[0]); });
    // soil tests: "20 ppm P", "P came back at 14 ppm", "pH 7.8"
    const test = (what, v, unit, at, s) => R.tests.push({ what, v, unit, txt: txt(at, at + s.length) });
    lift(/\bph\b(?: (?:level|value|reading))?(?: ?(?:of|is|was|at|came back(?: at)?|around|about|tested|tests|runs|running|=|:|reads))*\s*(\d{1,2}(?:\.\d+)?)(?!\s*(?:bu|lb|bales?|acres?|%|to \d{2}))/g, (g, at) => (+g[1] >= 3 && +g[1] <= 11 ? test("pH", +g[1], null, at, g[0]) : false));
    lift(/(?<![\d.])(\d{1,2}\.\d+|[4-9]) ?ph\b/g, (g, at) => (+g[1] >= 3 && +g[1] <= 11 ? test("pH", +g[1], null, at, g[0]) : false));
    lift(new RegExp(`(?<![\\d.])(\\d+(?:\\.\\d+)?) ?(ppm|parts per million|mg/kg)(?: (?:of|de))?(?: (?:mehlich|bray|olsen|m3|soil test|test|available|extractable|residual))*(?:[ -]*[13])? (${TEST_WORD})(?![a-z])`, "g"), (g, at) => test(TESTED[g[3]], +g[1], "ppm", at, g[0]));
    lift(new RegExp(`(?<![a-z])(${TEST_WORD})(?![a-z])((?: ?(?:level|levels|test|tests|tested|testing|result|value|number|came|come|back|is|was|at|of|in|with|around|about|only|shows?|showed|showing|says|ran|runs|=|:|-))*)\\s*(\\d+(?:\\.\\d+)?)(?: ?(ppm|parts per million|mg/kg))?(?![\\d.a-z%/]|-\\d| ?(?:bu|lb|lbs|pounds|bales?|tons?|acres?|cwt|units|gal|days|inch|in|ft|cm|%))`, "g"), (g, at) => {
      if (!g[4] && !(/test|came back|tested|result|shows|level/.test(g[2]) || /(?:soil test|lab|tested|mehlich|bray|olsen|sample)[^?]*$/.test(low0.slice(0, at)))) return false;
      test(TESTED[g[1]], +g[3], "ppm", at, g[0]);
    });
    lift(/(?<![\d.])(\d+(?:\.\d+)?) ?(?:lbs?|pounds|#)(?:\/ac(?:re)?| (?:per|an) acre)?(?: of)? (?:nitrates?|no3-n|carry ?over|residual|leftover|left ?over)(?: (?:n|nitrogen))?(?![a-z])/g, (g, at) => test("N", +g[1], "lb", at, g[0]));

    // dates and periods
    /* a day: "May 15", "the 15th of May 2025", "5/15", "the first of June"; its month from 0, as the app counts them.
       a span: { a, b } from day to day (b null: until now), { m, m2 } from month to month (1 to 12), either with its year */
    const Y4 = "(?:19|20)\\d\\d", NOTQ = "(?!\\d|[.,]\\d| ?(?:bu|lb|bale|ton|inch|percent|%|acre|day))";
    // the days in words: "the tenth of May", "June twenty first"
    const ORDS = "first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth".split(" "), ORD = `(?:twenty[ -](?:${ORDS.slice(0, 9).join("|")})|thirty[ -]first|thirtieth|${ORDS.join("|")})`;
    const ordOf = s => { const m = new RegExp(`(?<![a-z])${ORD}(?![a-z])`).exec(s); return !m ? 0 : m[0] === "thirtieth" ? 30 : /^thirty/.test(m[0]) ? 31 : /^twenty/.test(m[0]) ? 21 + ORDS.indexOf(m[0].slice(7)) : 1 + ORDS.indexOf(m[0]); };
    const DAY1 = `(?:the )?(?:(?:${MON})\\.? ?(?:the )?\\d{1,2}(?:st|nd|rd|th)?${NOTQ}|(?:${MON}) (?:the )?${ORD}(?![a-z]| (?:cut|half|week|crop|quarter|year|irrigat|water))|(?:\\d{1,2}(?:st|nd|rd|th)?|${ORD}|primero)(?: day)?(?: of| de|)? (?:${MON})(?![a-z])|(?<![\\d./-])\\d{1,2}/\\d{1,2}(?![\\d/]))(?:(?:,| of| de)? ${Y4}(?!\\d)|/${Y4}(?!\\d)|/\\d\\d(?!\\d))?`;
    const dayOf = s => {
      const y = new RegExp(`(?:^|[^\\d])(${Y4})$`).exec(s) || /\/\d{1,2}\/(\d\d)$/.exec(s), m = new RegExp(`(?<![a-z])(${MON})(?![a-z])`).exec(s), n = m ? /primero/.test(s) ? 1 : ordOf(s) || +(/\d{1,2}/.exec(s) || [0])[0] : +s.split("/")[1], k = m ? MONTHS[m[1]] : +s.split("/")[0];
      return !(k >= 1 && k <= 12) || !(n >= 1 && n <= 31) ? null : { m: k - 1, d: n, ...(y ? { y: y[1].length === 2 ? 2000 + +y[1] : +y[1] } : {}) };
    };
    const TO = "(?: ?(?:to|through|thru|until|till|til|-|hasta|al?) ?(?:el )?| (?:and|y) )", FROM = "(?:(?:from|between|entre|desde|del?)(?: el)? )?";
    const joinedBy = s => !/ (?:and|y) /.test(s) || /^(?:between|entre)/.test(s); // "May 1 and June 15" is a span only after "between"
    lift(new RegExp(`(?<![a-z\\d])${FROM}(${DAY1})${TO}(${DAY1}|(?:the )?\\d{1,2}(?:st|nd|rd|th)?${NOTQ}(?![/\\d]))`, "g"), (g, at) => {
      if (!joinedBy(g[0])) return false;
      const a = dayOf(g[1].trim()); let b = dayOf(g[2].trim()); if (!b && a && /^(?:the )?\d{1,2}(?:st|nd|rd|th)?$/.test(g[2].trim())) b = { ...a, d: +/\d+/.exec(g[2])[0] };
      if (!a || !b || b.d > 31 || /\//.test(g[1]) && g[1].split("/")[1] < 5 && !/\/.*\//.test(g[1]) && !/^(?:from|between)/.test(g[0])) return false;
      if (b.y && !a.y) a.y = b.m < a.m ? b.y - 1 : b.y; else if (a.y && !b.y) b.y = b.m < a.m ? a.y + 1 : a.y;
      period({ a, b, txt: txt(at, at + g[0].length), last: txt(at + g[0].lastIndexOf(g[2]), at + g[0].length) }, at);
    });
    lift(new RegExp(`(?<![a-z])(?:the )?week of (${DAY1})`, "g"), (g, at) => { const a = dayOf(g[1].trim()); if (!a) return false; period({ a, week: true, txt: txt(at, at + g[0].length) }, at); });
    /* since a day: "since May 1", "since planting on May 5" (the crop's own date too), "since June" (its first day) */
    lift(new RegExp(`\\b(?:since|after|desde)(?: el)? ((?:(?:i|we|it|was|were|planted|planting|sowing|drilling|emergence|sembrar|la siembra|on|around|about|the|del?|el) ){0,4})(${DAY1}|(?:${MON})(?![a-z])(?: ${Y4}(?!\\d))?)`, "g"), (g, at) => {
      const only = new RegExp(`^(${MON})(?: (${Y4}))?$`).exec(g[2].trim()), a = only ? { m: MONTHS[only[1]] - 1, d: 1, ...(only[2] ? { y: +only[2] } : {}) } : dayOf(g[2].trim());
      if (!a) return false;
      const crop = /plant|sow|drill|emerg|siembra|sembr/.test(g[1]) || /^after/.test(g[0]) && /plant|sow|drill|siembr|sembr|freeze|helad/.test(low0);
      period({ a, ...(a.m === 0 && a.d === 1 && !a.y ? { year: now } : {}), txt: txt(at, at + g[0].length) }, at);
      if (crop && !only) { R.dates.push(a); if (!R.date) R.date = a; }
    });
    // "June 2022", "July of 2024", "from May to September 2022", "in June and July"; "the summer of 2022"
    const MY = `(${MON})(?![a-z])\\.?(?:(?:,| of| de| del)? (${Y4})(?!\\d))?`;
    lift(new RegExp(`(?<![a-z])${FROM}${MY}${TO}${MY}(?! ?\\d)`, "g"), (g, at) => {
      const m = MONTHS[g[1]], m2 = MONTHS[g[3]], y2 = +(g[4] || 0), y1 = +(g[2] || 0);
      if (m === m2 || !joinedBy(g[0]) && (m2 !== m + 1 || y1 && y2 && y1 !== y2)) return false;
      period({ m, m2, ...(y1 || y2 ? { year: y1 || (m2 < m ? y2 - 1 : y2) } : {}), ...(y1 && y2 && y2 !== y1 ? { year2: y2 } : {}), txt: txt(at, at + g[0].length) }, at); R.month = m;
    });
    lift(new RegExp(`(?<![a-z])(?:in |during |for |en |de )?(${MON})(?:,| of| de| del)? (${Y4})(?!\\d)`, "g"), (g, at) => { period({ m: MONTHS[g[1]], year: +g[2], txt: txt(at, at + g[0].length).replace(/^(?:in|during|for|en|de) /i, "") }, at); R.month = MONTHS[g[1]]; });
    lift(new RegExp(`(?<![a-z])(?:the )?(spring|summer|fall|autumn|winter|primavera|verano|otono|invierno)(?: of| de| del)? (${Y4})(?!\\d)`, "g"), (g, at) => period({ season: { autumn: "fall", primavera: "spring", verano: "summer", otono: "fall", invierno: "winter" }[g[1]] || g[1], year: +g[2], txt: txt(at, at + g[0].length) }, at));
    // up to a day: the year until then, for the rain and the temperatures; the day itself for a crop
    lift(new RegExp(`\\b(?:up to|before|through|until|by|antes del?|hasta)(?: el)? (${DAY1})`, "g"), (g, at) => { const b = dayOf(g[1].trim()); if (!b) return false; period({ a: { m: 0, d: 1, ...(b.y ? { y: b.y } : {}) }, b, by: true, txt: txt(at, at + g[0].length) }, at); R.dates.push(b); if (!R.date) R.date = b; });
    const day = s => { const x = dayOf(s); if (!x) return false; R.dates.push(x); if (!R.date) R.date = x; };
    lift(new RegExp(`(?<![a-z\\d])${DAY1}`, "g"), (g, at) => (/^\d{1,2}\/\d{1,2}$/.test(g[0]) && (+g[0].split("/")[1] < 5 || /^ ?(?:bale|bu|inch|ton|section|mile|acre)/.test(low.slice(at + g[0].length))) ? false : day(g[0])));
    // a weekday that is past: "last Tuesday", "did it rain on Tuesday"
    const WD = "(sun|mon|tues?|wed(?:nes)?|thur?s?|fri|sat(?:ur)?)day", wdOf = s => ["su", "mo", "tu", "we", "th", "fr", "sa"].indexOf(s.slice(0, 2));
    lift(new RegExp(`\\b(?:last|this past|past) ${WD}\\b(?: night)?`, "g"), (g, at) => period({ wd: wdOf(g[1]), txt: txt(at, at + g[0].length) }, at));
    if (/\b(?:did|was|were|got|fell|rained|had)\b/.test(low) && !/\b(?:will|next|this|before|by|until|going to|forecast)\b/.test(low)) lift(new RegExp(`\\b(?:on )?${WD}\\b(?: night)?`, "g"), (g, at) => period({ wd: wdOf(g[1]), txt: txt(at, at + g[0].length) }, at));

    const LAST = "(?:the |los |las |el |la )?(?:last|past|previous|prior|trailing|ultim[oa]s?)", TIME = "(days?|dias?|d|weeks?|wks?|semanas?|months?|mos?|meses|years?|yrs?|anos?|seasons?|hours?|hrs?|nights?)";
    const daysOf = (v, u) => (/^h/.test(u) ? Math.max(1, Math.round(v / 24)) : /^(?:d|n)/.test(u) ? v : /^(?:w|s(?!ea))/.test(u) ? v * 7 : /^m/.test(u) ? (v % 12 === 0 ? v / 12 * 365 : Math.round(v * 30.4 / 10) * 10) : v * 365);
    const span = (v, u, s, at) => (/^(?:y|a|sea)/.test(u) ? (v === 1 ? { days: 365, txt: s } : { from: now - v, to: now - 1, txt: s }) : { days: daysOf(v, u), txt: s });
    lift(new RegExp(`\\b${LAST} (?:couple(?: of)?|few) ${TIME}\\b`, "g"), (g, at) => { period({ ...span(/couple/.test(g[0]) ? 2 : 3, g[1], txt(at, at + g[0].length)) }, at); });
    lift(new RegExp(`\\b${LAST} (${DNUM}|${WNUM})[ -]?${TIME}\\b`, "g"), (g, at) => { period(span(numOf(g[1]), g[2], txt(at, at + g[0].length)), at); });
    lift(new RegExp(`(?<![\\d.])(${DNUM}|${WNUM})[ -]?${TIME} (?:ago|back)\\b`, "g"), (g, at) => { period({ txt: txt(at, at + g[0].length) }, at); });
    lift(new RegExp(`\\b(\\d+) (?:ultim[oa]s) ${TIME}\\b`, "g"), (g, at) => { period(span(+g[1], g[2], txt(at, at + g[0].length)), at); });
    lift(new RegExp(`\\b(?:next|coming|following|proxim[oa]s|siguientes|within|en|in)(?: the)?(?: next| coming)? (${DNUM}|${WNUM})[ -]?${TIME}\\b`, "g"), (g, at) => { const v = numOf(g[1]); R.ahead = R.ahead || { txt: txt(at, at + g[0].length), days: daysOf(v, g[2]) }; if (daysOf(v, g[2]) > 16) R.far = true; else if (daysOf(v, g[2]) > 7) drop(at, g[0]); });
    lift(/(?<![\d.])(\d{1,2})[ -]?(?:day|dia)s?(?= (?:weather |rain )?(?:forecast|outlook|pronostico))/g, (g, at) => { R.ahead = R.ahead || { txt: txt(at, at + g[0].length), days: +g[1] }; if (+g[1] > 7) drop(at, g[0]); });
    lift(/\b(?:the )?(?:(?:19)?([3-9])0'?s|(thirties|forties|fifties|sixties|seventies|eighties|nineties)|los (treintas?|cuarentas?|cincuentas?|sesentas?|setentas?|ochentas?|noventas?))\b/g, (g, at) => {
      const d = g[1] ? +g[1] : 3 + Math.max(["thirties", "forties", "fifties", "sixties", "seventies", "eighties", "nineties"].indexOf(g[2]), ["treinta", "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa"].indexOf(String(g[3]).replace(/s$/, "")));
      period({ from: 1900 + d * 10, to: 1909 + d * 10, txt: txt(at, at + g[0].length) }, at);
    });

    // amounts with a unit
    lift(/(?<![a-z])(?:(?:an?|one|una|1) )?(bale|paca|ton|tonelada) (?:and a half|y media)(?![a-z])/g, (g, at) => { R.goals.push({ v: 1.5, unit: /ton/.test(g[1]) ? "ton" : "bale", at, end: at + g[0].length, txt: txt(at, at + g[0].length) }); });
    lift(QTY, (g, at) => {
      const s = g[0], end = at + s.length, u = g[3], k = (UNIT_KEY.find(x => x[1].test(u)) || [])[0], v = numOf(g[1]), v2 = g[2] ? numOf(g[2]) : null, per = g[4] || "";
      const word = !/\d/.test(g[1]), after = low.slice(end, end + 40), before = low.slice(Math.max(0, at - 40), at);
      if (word && /^an?$/.test(g[1]) && k !== "bale") return false; // "a ton", "a day": no number
      if (word && /^(?:a|un|una)$/.test(g[1]) && k === "bale" && !/cotton|algodon|lint/.test(low0) && !/^a/.test(per) && !/^ to the acre/.test(after)) return false;
      const nut = new RegExp(`^(?:/ac(?:re)?|/ha)?\\s*(?:(?:of|de|worth of)\\s+)?(?:actual |total |pure )?(?:${NUTRIENT})(?:\\b(?!')|/)`).test(after);
      if (k === "time") { if (word) return false; if (/^ ?(?:corn|hybrid|maturity|variety|bean|milo|old)/.test(after) || true) drop(at, s); return true; }
      if (["bale", "bu", "cwt", "ton", "t", "lb", "kg"].includes(k)) {
        // "6 tons N" beside hay is the yield, then the question; "2 tons lime" is an amount; a bale or a bushel is always a yield
        const amount = nut && (/^(?:lb|kg)$/.test(k) || /^t/.test(k) && /^\s*(?:(?:of|de|worth of)\s+)?(?:ag )?(?:lime|limestone|gypsum|urea|litter|manure|compost|fertilizer|fertilizante|abono)/.test(after)) || /^t/.test(k) && /^\s*(?:(?:of|de)\s+)?(?:chicken|poultry|broiler|layer|turkey|dairy|cow|cattle|beef|feedlot|feed ?yard|hog|swine|horse|composted|dry|wet|raw) (?:\w+ )?(?:litter|manure|compost)/.test(after);
        if (amount || (k === "kg" && !/^h/.test(per))) { R.amounts.push({ v, unit: k, txt: txt(at, end), at }); drop(at, s); return true; }
        const ha = /^h/.test(per);
        // "100 bushel over last year" is a difference, and "200 bushels per hectare" is no unit of these guides
        // ("under" too, but only before a yield: "200 bushel under a pivot" is the goal)
        if (ha && !/^(?:kg|t|ton)$/.test(k) || /^\s*(?:over|more than|above|better than|less than) (?!(?:the |my |a )?pivot|irrigat)|^\s*(?:under|below) (?:(?:the|my|our|a|an|what|this|that) )?(?:\w+ ){0,2}(?:last|averages?|normal|usual|county|years?|yields?|mean|neighbou?rs?|goal)(?![a-z])/.test(after)) { drop(at, s); return true; }
        const unit = k === "kg" ? "kg/ha" : k === "t" || (k === "ton" && ha) ? (ha ? "t/ha" : "ton") : k;
        R.goals.push({ v, v2, unit, per: /^c/.test(per) ? "cutting" : undefined, at, end, txt: txt(at, end), before, after });
        return true;
      }
      if (word && !["area", "gpm", "acin"].includes(k)) return false;
      if (k === "deg" && Math.round(v) === 32 && /freez|frost|helad/.test(low0)) return true; // the app's own freeze
      drop(at, s);
      return true;
    });
    // "200 busehls": the unit typed wrong
    lift(new RegExp(`(?<![\\d.])(${DNUM}) ?-?(b[a-z]{4,8})(?![a-z])`, "g"), (g, at) => { if (!["bushels", "bushel"].some(u => u !== g[2] && apart(g[2], u, 2) <= 2) || COMMON.has(g[2])) return false; const end = at + g[0].length; R.goals.push({ v: numOf(g[1]), v2: null, unit: "bu", at, end, txt: txt(at, end), before: low.slice(Math.max(0, at - 40), at), after: low.slice(end, end + 40) }); });
    // "yield goal of 200", "shooting for 40"
    lift(new RegExp(`(?:\\b(?:yield goal|goal|target yield|yield target|meta|shooting for|shoot for|aiming for|aim for|pushing(?: for)?|trying for|going for|hoping for|targeting|figuring(?: on)?|planning(?: on| for)?|expecting|yield of|yields? around)(?: (?:of|is|at|around|about|de|was))?[ :=]*)(${DNUM})(?!\\d|\\.\\d| ?[a-z]*%)`, "g"), (g, at) => { const a = at + g[0].indexOf(g[1]); R.goals.push({ v: numOf(g[1]), unit: null, at: a, end: at + g[0].length, txt: txt(a, at + g[0].length), before: "goal" }); });
    // "it makes 180 but I want 220"
    lift(new RegExp(`(?<=\\b(?:want|like|need) (?:to (?:make|get|hit|cut|reach|grow) )?)(${DNUM})(?=\\s*(?:$|[?.,]| (?:this|next|on|per|an?|now|instead|bu)\\b))`, "g"), (g, at) => (+g[1] < 1 ? false : void R.goals.push({ v: numOf(g[1]), unit: null, at, end: at + g[0].length, txt: txt(at, at + g[0].length), before: "goal" })));
    lift(new RegExp(`(?<![\\d.])(${DNUM}) (?=(?:yield )?goal\\b)`, "g"), (g, at) => { R.goals.push({ v: numOf(g[1]), unit: null, at, end: at + g[0].length, txt: txt(at, at + g[0].length), before: "goal" }); });
    lift(/(?<![\d.$-])(\d{2,3}) (?=(?:corn|wheat|milo|beans|soybeans)\b(?! hybrid))/g, (g, at) => { R.goals.push({ v: +g[1], unit: null, at, end: at + g[0].length, txt: txt(at, at + g[0].length) }); });

    // years
    const YR = "((?:19[3-9]|20[0-4])\\d)";
    lift(new RegExp(`(?<![\\d.])(?:since|desde)(?: el)? ${YR}\\b`, "g"), (g, at) => { period({ from: +g[1], to: now, txt: txt(at, at + g[0].length) }, at); });
    lift(new RegExp(`(?<![\\d.])${YR} ?(?:-|to|through|thru|a|al) ?${YR}(?!\\d)`, "g"), (g, at) => { period({ from: +g[1], to: +g[2], txt: txt(at, at + g[0].length) }, at); });
    lift(new RegExp(`\\bbetween ${YR} and ${YR}\\b`, "g"), (g, at) => { period({ from: +g[1], to: +g[2], txt: txt(at, at + g[0].length) }, at); });
    const ys = [...low.matchAll(new RegExp(`(?<![\\d.,$#])${YR}(?!\\d|,\\d|\\.\\d|-\\d)`, "g"))].filter(y => !/(?:fm|cr|rm|hwy|highway|road|rd|section) $/.test(low.slice(0, y.index)));
    if (ys.length) {
      const a = ys[0].index, z = ys[ys.length - 1], b = z.index + 4;
      R.years = ys.map(y => +y[1]);
      period(ys.length > 1 ? { txt: txt(a, b), years: R.years } : { year: R.years[0], txt: ys[0][1] }, a);
      ys.forEach(y => { low = blank(low, y.index, y.index + 4); });
    }
    lift(new RegExp(`\\b${LAST} (\\d{1,3})(?=\\s*(?:\\?|$|\\.))`, "g"), (g, at) => { period({ days: +g[1], txt: txt(at, at + g[0].length) }, at); });
    // spans in words
    const say = (re, p) => { const m = re.exec(low0); if (m) period(typeof p === "function" ? p(m) : { ...p, txt: txt(m.index, m.index + m[0].length) }, m.index); };
    say(/\b(?:this year|year to date|ytd|for the year|so far this year|este ano)\b/, { year: now });
    say(/\b(?:(?:the )?night before last|(?:the )?day before yesterday|antier|anteayer|anteanoche|antenoche)\b/, { days: 2 });
    say(/\b(?:last night|yesterday|anoche|ayer)\b/, { days: 1 });
    say(/\b(?:last|past) week\b|\bsemana pasada\b/, { days: 7 });
    say(/\b(?:last|past) month\b|\bmes pasado\b/, { days: 30 });
    say(/\blast year\b|\bano pasado\b/, { year: now - 1 });
    say(/\b(?:past|whole|entire) year\b/, { days: 365 });
    say(/\bthis month\b|\beste mes\b/, {});
    say(new RegExp(`\\b(?:last|this past) (?:summer|winter|fall|spring|season|${MON})\\b`), {});
    { const m = new RegExp(`\\b(?:in|during|for|en|every|through|of|de|by|last) (${MON})\\b(?! \\d)`).exec(low) || new RegExp("\\b(january|february|april|june|july|august|september|october|november|december)\\b(?! \\d)").exec(low); if (m) { R.month = MONTHS[m[1]]; period({ txt: txt(m.index, m.index + m[0].length), m: R.month }, m.index); } }
    { const m = /\b(?:tomorrow|tmrw|tmw|tonight|tonite?|2nite|today|this weekend|weekend|this week|next week|monday|tuesday|wednesday|thursday|friday|saturday|sunday|manana|esta noche|esta semana|fin de semana|lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/.exec(low0); if (m && !R.ahead) R.ahead = { txt: txt(m.index, m.index + m[0].length) }; }

    // a ZIP code: five digits by themselves
    lift(/(?<![\d.,$#-])(\d{5})(?:-\d{4})?(?![\d.,%]|\s*[a-z]*(?:lb|kg|bu))/g, (g, at) => { if (R.zip) return false; R.zip = { zip: g[1], txt: g[1], span: [at, at + g[0].length] }; });
    lift(/\bzip(?: code)?\b/g, () => true);
    lift(/\b\d{1,2}(?:st|nd|rd|th) (?:grade|graders?|graduate)\b/g, () => true);
    // whatever is left was not understood: said so by the page
    lift(/\$ ?\d[\d,.]*(?:\s?(?:\/|per |an? )\s?[a-z]+)?/g, (g, at) => drop(at, g[0]));
    lift(/(?<![a-z])(?:fm|cr|rm|hwy|highway|us|sh|i|county road|state highway|section|loop|pioneer|dekalb|dk|dp|phy|fibermax|nk)[ -]?\d[\d-]*[a-z]*/g, (g, at) => drop(at, g[0]));
    lift(/(?<![a-z0-9.])(?:\d[\d,]*(?:\.\d+)?|\.\d+)(?:(?:st|nd|rd|th|x|k)\b)?/g, (g, at) => drop(at, g[0].replace(/,$/, "")));
    R.low = low;
    return R;
  }

  /* ---------- 4. the words the topics are scored on ---------- */
  const ABBR = { pawc: "available water", caco3: "calcium carbonate", whats: "what is", wats: "what is", wat: "what", wut: "what", wheres: "where is", whens: "when is", hows: "how is", whos: "who is", im: "i am", ive: "i have", id: "i would", dont: "do not", doesnt: "does not", didnt: "did not", cant: "can not", cannot: "can not", wont: "will not", isnt: "is not", arent: "are not", wasnt: "was not",
    havent: "have not", hasnt: "has not", aint: "is not", its: "it is", thats: "that is", theres: "there is", youre: "you are", yall: "you", yalls: "your", gonna: "going to", gon: "going to", wanna: "want to", gotta: "got to", kinda: "kind of", whered: "where did", howd: "how did", whend: "when did", itll: "it will", ill: "i will", u: "you", ur: "your", r: "are", plz: "please", pls: "please",
    shud: "should", nite: "night", wud: "would", cud: "could", wrth: "worth", thru: "through", tho: "though", bc: "because", bout: "about", abt: "about", wnd: "wind", wnds: "wind", tmrw: "tomorrow", tmw: "tomorrow", tmr: "tomorrow", "2morrow": "tomorrow", "2nite": "tonight", tonite: "tonight", tonit: "tonight", leafs: "leaves", yelow: "yellow", yello: "yellow", yellar: "yellow", rn: "right now", wk: "week", wks: "weeks", yr: "year", yrs: "years", mo: "month", mos: "months", hrs: "hours",
    irr: "irrigated", irrig: "irrigated", irrg: "irrigated", nonirrigated: "dryland", unirrigated: "dryland", rainfed: "dryland", dry_land: "dryland", ctr: "center", pvt: "pivot", pivit: "pivot", pivet: "pivot", sdi: "drip", lepa: "lepa", fert: "fertilizer", ferts: "fertilizer", fertiliser: "fertilizer", fertilizers: "fertilizer", fertilize: "fertilizer", fertilizing: "fertilizer", fertility: "fertilizer", nitro: "nitrogen", fertilization: "fertilizer", fertilized: "fertilizer", kilos: "kilograms", kilo: "kilograms", kgs: "kilograms", rec: "recommend", recs: "recommend", reco: "recommend", recommended: "recommend", recommendation: "recommend", recommendations: "recommend", recomendation: "recommend",
    phos: "phosphorus", phosphate: "phosphorus", phosphates: "phosphorus", phosphorous: "phosphorus", p2o5: "phosphorus", potassium: "potash", k2o: "potash", sulphur: "sulfur", sulfer: "sulfur", sulpher: "sulfur", sulfate: "sulfate", om: "organic matter", som: "organic matter", soc: "organic carbon", temp: "temperature", temps: "temperature", temperatures: "temperature", precip: "rain", precipitation: "rain", rainfall: "rain", rains: "rain", raining: "raining", rainy: "rain", showers: "rain", shower: "rain", lvl: "level", lvls: "level", avg: "average", ave: "average", prevented: "prevented", moister: "moisture", draught: "drought", draughts: "drought", droughts: "drought", drouth: "drought", drout: "drought",
    typ: "type", rian: "rain", rane: "rain", hw: "how", feild: "field", feilds: "field", plantng: "planting", planing: "planting", plante: "plant", ferlizer: "fertilizer", ph: "ph", gdds: "gdd", gdus: "gdd", gdu: "gdd", gusts: "gust", winds: "wind", windiest: "windiest", topdressing: "topdress", sidedressing: "sidedress", sidedressed: "sidedress", lbs: "pounds", lb: "pounds", gal: "gallons", info: "information", hr: "hour", feets: "feet", ft: "feet", dn: "down", wx: "weather", w: "with", nite: "night", til: "until", yeild: "yield", yeilds: "yields", yeld: "yield", yelds: "yields" };
  const PHRASE = [[/\bs(?:prig|pirng|prnig|ping|pting|sping) wheat\b/g, "spring wheat"], [/\bn ?[-/ ] ?p ?[-/ ] ?k\b/g, " npk "], [/\bw\/o\b/g, " without "], [/\bw\/ ?/g, " with "], [/&/g, " and "], [/\bdry[ -]land\b/g, "dryland"], [/\brain[ -]fed\b/g, "dryland"], [/\bnon[ -]irrigated\b/g, "dryland"], [/\bside[ -]dress(ing|ed)?\b/g, "sidedress"], [/\btop[ -]dress(ing|ed)?\b/g, "topdress"], [/\bpre[ -]plant\b/g, "preplant"],
    [/\bno[ -]till(ed|ing)?\b/g, "notill"], [/\bstrip[ -]till(ed|ing|age)?\b/g, "striptill"], [/\bcenter[ -]pivot\b|\bcentre[ -]pivot\b/g, "pivot"], [/\bnight ?rogen\b|\bnitro ?gin\b|\bnitro ?gen\b|\bnitrogin\b/g, "nitrogen"], [/\bpot[ -]ash\b/g, "potash"], [/\bfos ?f[ai]te\b|\bphos ?fate\b|\bfoss ?fate\b/g, "phosphorus"], [/\bphosphoric acid\b/g, "phosphorus"],
    [/\bhow come\b/g, "why"], [/\bfixin(?:g)? to\b/g, "going to"], [/\bweather or not\b/g, "whether or not"], [/\bwhether (forecast|today|tomorrow|this week|next week|report)\b/g, "weather $1"], [/\bp\.? ?h\.?(?=[ ,.?]|$)/g, " ph "], [/\bc\.? ?e\.? ?c\.?(?=[ ,.?]|$)/g, " cec "], [/\be\.t\.?/g, " et "], [/\bg\.? ?d\.? ?d\.?s?(?=[ ,.?]|$)/g, " gdd "], [/\bdd ?-?60'?s?\b|\bheat units?\b|\bgrowing degree days?\b|(?<!\d )(?<!hundred )\bdegree days?\b|\bheat accumulation\b/g, "gdd"],
    [/\byield go\b(?!al)/g, "yield goal"], [/\bacre[ -]f(?:ee|oo)?t\b/g, "acre feet"], [/\bacre[ -]inch(?:es)?\b|\bac[ -]in\b/g, "acre inches"], [/\bsoil tipe\b|\bsoil tight\b/g, "soil type"], [/\bdraw ?down\b/g, "drawdown"], [/\bwind ?break(s)?\b/g, "windbreak"], [/\bcover[ -]crop(s|ping)?\b/g, "covercrop"], [/\bsand ?fight(er|ing)?\b/g, "sandfight"]];

  // spoken and split crop names, put right before anything is looked for
  const SPOKEN = [[/\bsore ?gum\b|\bsorg ?um\b|\bsore come\b|\bsor gum\b/g, "sorghum"], [/\bmy ?low\b(?= (?:rate|crop|field|planting|need|for|yield))|\bmy-lo\b|\bmylo\b|\bmilo ?maize\b/g, "milo"], [/\bso(?:y|i)[ -]?(?:a )?been?s?\b|\bsoy[ae]?b(?:ee|ea)ns?\b|\bsoi beans?\b|\bsoyabeens?\b/g, "soybean"], [/\bpea ?nuts?\b|\bpee ?nuts?\b/g, "peanut"], [/\bal ?fal ?fa\b|\balfa ?alfa\b|\balpha ?(?:alpha|fa)\b/g, "alfalfa"],
    [/\bhrs(?:[ -]?wheat)\b/g, "hrsw"], [/\bcott[aeiou]n\b|\bcoton\b|\bcottin\b/g, "cotton"], [/\bwheet\b|\bweat\b/g, "wheat"], [/\bsun flower/g, "sunflower"], [/\bburmuda\b|\bbermudagras\b/g, "bermuda"], [/\bto(?:o)? bale\b/g, "2 bale"]];

  // same length kept: the places and numbers are cut out of the text by position
  function spoken(low) {
    for (const [re, to] of SPOKEN) low = low.replace(re, m => (to.length <= m.length ? to.padEnd(m.length) : m));
    return low;
  }

  const TERMS = [["weg", "wind erodibility groups?|weg(?: ?\\d)?"], ["cec", "cec|cation exchange(?: capacity)?"], ["et0", "et ?[o0]|etr|pet|potential evapotranspiration|reference (?:et|evapotranspiration)"], ["etc", "etc|crop et"], ["et", "et|evapotranspiration"], ["kc", "kc|crop coefficients?|crop curve"], ["sar", "sar|sodium adsorption ratio"], ["esp", "esp|exchangeable sodium(?: percentage| percent)?"],
    ["sodic", "sodic(?:ity)?(?: soils?)?"], ["saline", "saline(?: soils?)?|salinity"], ["ec", "ec|ece|electrical conductivity"], ["gdd", "gdds?|dd ?60s?"], ["black layer", "black layers?"], ["field capacity", "field capacity"], ["wilting point", "(?:permanent )?wilting point"], ["available water", "(?:plant )?available water(?: (?:holding )?capacity| content)?|awc|water holding capacity"],
    ["organic matter", "organic matter|organic carbon|humus"], ["caliche", "caliche|petrocalcic(?: horizon)?"], ["calcareous", "calcareous(?: soils?)?"], ["huc", "hucs?(?:[ -]?\\d+)?|hydrologic units?(?: codes?)?"], ["watershed", "watersheds?|river basins?"], ["spi", "spi"], ["spei", "spei"], ["pdsi", "pdsi|palmer(?: drought)?(?: severity)?(?: index)?"], ["eddi", "eddi"], ["drought classes", "d[0-4](?: (?:and|vs|or|to) d[0-4])?|(?:abnormally dry|severe|extreme|exceptional|moderate)(?: drought)?|drought (?:monitor|classes|categories)"],
    ["p2o5", "phosphorus|p2o5"], ["k2o", "potash|k2o"], ["npk", "npk"], ["soil texture", "soil texture|texture"], ["soil structure", "soil structure"], ["base saturation", "base saturation"], ["ph", "(?:soil )?ph"], ["hydrologic group", "hydrologic (?:soil )?groups?"], ["curve number", "curve numbers?"], ["rusle", "r?usle2?"], ["k factor", "k[ -]?(?:factor|value)"], ["t value", "t[ -]?(?:factor|value)|tolerable soil loss|soil loss tolerance"], ["c factor", "c[ -]?(?:factor|value)|climatic factor|wind factor(?: c)?"], ["i value", "i[ -]?(?:factor|value)|erodibility index"],
    ["highly erodible land", "hel|highly erodible(?: land)?"], ["lepa", "lepa"], ["lesa", "lesa"], ["mesa", "mesa"], ["drip", "sdi|subsurface drip|drip(?: irrigation| tape)?"], ["pivot", "pivots?(?: irrigation)?"], ["furrow irrigation", "furrow irrigation"], ["striptill", "striptill"], ["covercrop", "covercrops?"], ["windbreak", "windbreaks?"], ["residual nitrogen", "residual nitrogen|nitrate"], ["soil test", "soil tests?"], ["alkali", "alkali(?: soil)?"], ["ecce", "ecce|cce"], ["mehlich", "mehlich(?: (?:3|iii))?"], ["olsen", "olsen"], ["bray", "bray(?: p ?1)?"], ["uan", "uan"], ["dap", "dap"], ["map", "map fertilizer"], ["ssurgo", "ssurgo|gssurgo"], ["prism", "prism"], ["gridmet", "gridmet"], ["nldas", "nldas"], ["smap", "smap"], ["nass", "nass"], ["rma", "rma"], ["ssi", "ssi"],
    ["yield goal", "yield goals?"], ["topdress", "topdress"], ["sidedress", "sidedress"], ["fertigation", "fertigation"], ["chemigation", "chemigation"], ["dryland", "dryland(?: farming)?"], ["cutout", "cut ?out"], ["pinhead square", "(?:pinhead )?squar(?:e|es|ing)"], ["silking", "silking|tasseling|vt|r1"], ["boot stage", "boot(?: stage)?"], ["jointing", "jointing"], ["pegging", "pegging"], ["la nina", "la nina"], ["el nino", "el nino|enso"], ["normal", "(?:climate )?normals?|percent of normal"], ["saltation", "saltation"], ["surface creep", "(?:surface )?creep"],
    ["residue", "(?:crop )?residue"], ["notill", "notill"], ["late planting period", "late planting(?: period)?"], ["map unit", "(?:soil )?map ?units?"], ["soil series", "soil series"], ["loam", "(?:sandy |clay |silt |fine sandy )*loam"], ["loess", "loess"], ["leaching", "leaching"], ["mineralization", "mineralization"], ["denitrification", "denitrification"], ["effective rain", "effective (?:rain|precipitation)"], ["peak use", "peak (?:water )?use"], ["prevailing wind", "prevailing winds?"], ["wind rose", "wind ?rose"], ["dew point", "dew ?point"], ["vpd", "vpd|vapor pressure deficit"],
    ["exchangeable aluminum", "exchangeable aluminum"], ["hardpan", "hard ?pan|plow ?pan"], ["runoff", "runoff"], ["infiltration", "infiltration"], ["bulk density", "bulk density"], ["salinity", "salinity"], ["anhydrous", "anhydrous(?: ammonia)?"], ["ammonia volatilization", "volatilization"], ["starter fertilizer", "starter(?: fertilizer)?"], ["lint", "lint"], ["cwt", "cwt"], ["bushel", "bushel"], ["acre inch", "acre inch(?:es)?"], ["acre foot", "acre f(?:ee|oo)t"], ["gust", "gust"], ["freeze", "killing (?:freeze|frost)|hard freeze"], ["drought", "drought"], ["growing season", "growing season"]];
  const TERM_RE = new RegExp(`(?:${TERMS.map(t => t[1]).join("|")})`), TERM_ONE = TERMS.map(([k, r]) => [k, new RegExp(`^(?:${r})$`)]);
  const TERM_WORD = setOf("weg cec eto sar esp sodic saline salinity gdd black layer capacity wilting awc caliche huc huc12 watershed watersheds spi spei pdsi palmer eddi rusle usle lepa lesa sdi ecce mehlich olsen bray uan ssurgo prism smap gridmet nass rma fertigation chemigation cutout silking tasseling jointing pegging saltation loess leaching runoff dssat swat epic apex apsim aquacrop century daycent sol wth csv excel gfs nldas ecmwf nws noaa cpc usda nrcs hel lfp fsa crp eqip nap arc plc cdl nlcd gps kml shapefile powerpoint json api");
  // names of products that are no other word; those that are ("staple", "bravo") only beside a rate or a crop
  const BRAND = "grazon(?:next)?|laudis|temik|aldicarb|sevin|carbaryl|capreno|corvus|halex|resicore|armezon|instigate|lumax|lexar|surestart|degree xtra|priaxor|trivapro|delaro|veltyma|revytek|stratego|topguard|elatus|aproach|domark|chlorothalonil|tebuconazole|propiconazole|azoxystrobin|pyraclostrobin|topsin|weed ?master|pasturegard|tordon|picloram|triclopyr|metsulfuron|cimarron|milestone herbicide|chaparral herbicide|osprey|powerflex|starane|basagran|butyrac|blazer|strongarm|sonalan|zidua|halosulfuron|sandea|karmex|linex|envoke|suprend|ginstar|folex|dropp|ethephon|finish 6|sodium chlorate|gramaxone|interline|malathion|dimethoate|bidrin|vydate|velum|telone|poncho|gaucho|baythroid|mustang maxx|besiege|prevathon|vantacor|zeal|oberon|onager|comite|abamectin|carbine|centric|spinosad|bt spray|poast|assure ii|fusilade|cheetah|" +
    "(?:bravo|staple|finesse|brake|aim|def|bicep|axial|dual|ally|warrior|karate|steward|abound|provost|convoy|echo|maverick|counter) (?:on|over|rate|herbicide|fungicide|insecticide|label|per acre|to (?:kill|control)|for (?:weeds|bugs|worms|leaf|blight))";
  const PEST = "[a-z]*(?<!sea)weeds?(?! plants?)|(?!earth)[a-z]+worms?|[a-z]{3,}hoppers?|mealy ?bugs?|moths?|hessian fl(?:y|ies)|jassids?|psyll\\w*|earwigs?|katydids?|gnats?|sawfl(?:y|ies)|ants|rats?|mice|rodents?|voles?|armadillos?|snakes?|squirrels?|jack ?rabbits?|raccoons?|coons?|" +
    "cockleburs?|cocklebur|henbit|purslane|lambs ?quarters?|velvet ?leaf|sprangle ?top|(?:barn ?yard|dallis|goose|dallas|fall panicum|texas panicum|witch|needle|signal|guinea|carpet|cogon|sand ?bur) ?grass|panicum|spurge|thistles?|sicklepod|night ?shade|horse ?nettle|buffalo ?bur|ground ?cherr(?:y|ies)|filaree|shepherds purse|(?:tansy|wild) mustard|wild (?:buckwheat|garlic|onions?|radish|carrots?)|dandelions?|kudzu|poison ivy|sedges?|broom ?sedge|broad ?lea(?:f|ves) (?:weeds?|control)|" +
    "phosphides?|strychnine|warfarin|boric acid|gibberell\\w*|in the (?:spray )?tank|spray tank|gallons of spray|(?:rice|head|leaf|neck|panicle) blast|canker|bunt|" +
    "mesotrione|s metolachlor|flumioxazin|sulfentrazone|saflufenacil|clopyralid|fluroxypyr|quinclorac|propanil|clomazone|imazethapyr|imazamox|imazapic|nicosulfuron|rimsulfuron|prosulfuron|thifensulfuron|tribenuron|chlorsulfuron|metribuzin|simazine|acetochlor|dimethenamid|pyroxasulfone|fomesafen|lactofen|acifluorfen|bentazon|bromoxynil|mcpa|diquat|tiafenacil|trifloxysulfuron|pyrithiobac|sethoxydim|quizalofop|fluazifop|pinoxaden|halauxifen|florpyrauxifen|loyant|cyhalothrin|cypermethrin|esfenvalerate|permethrin|deltamethrin|sulfoxaflor|flupyradifurone|clothianidin|thiamethoxam|chlorantraniliprole|cyantraniliprole|indoxacarb|methomyl|methoxyfenozide|novaluron|flonicamid|spirotetramat|etoxazole|fenpyroximate|spiromesifen|fluopyram|trifloxystrobin|prothioconazole|metconazole|fluxapyroxad|tetraconazole|flutriafol|mancozeb|thidiazuron|tribufos|carfentrazone|pyraflufen|" +
    "fungus|fungal|fungi|herbicides?|insecticides?|fungicides?|pesticides?|miticides?|nematicides?|burndown|burn ?down|weed ?killers?|weed control|round ?up|glyphosate|atrazine|dicamba|2 ?,? ?4 ?-?d|24d|glufosinate|paraquat|gramoxone|valor|treflan|trifluralin|prowl|pendimethalin|dual magnum|warrant(?! (?:it|this|that|a|an|any|more|the|some|sulfur|zinc|nitrogen|phosphorus|potash|lime|boron|irrigation))|metolachlor|caparol|cotoran|diuron|direx|enlist|engenia|xtendimax|clethodim|select max|sivanto|transform|lorsban|chlorpyrifos|pyrethroids?|bifenthrin|imidacloprid|acephate|orthene|headline|quadris|prosaro|caramba|miravis|tilt|folicur|callisto|huskie|sencor|harness|acuron|sharpen|reflex|cobra|zidua|authority|spartan|pursuit|raptor|facet|command|newpath|defoliants?|defoliate|defoliation|desiccants?|harvest aids?|boll opener|pix|mepiquat|growth regulators?|surfactants?|adjuvants?|chemical(?! (?:fertilizers?|propert(?:y|ies)|analysis|makeup|make up|composition|test|tests|form|formula|elements?|content))|pre ?emerge(?:nce|nt)?|post ?emerge(?:nce|nt)?|spray~pest|seed treatment|fumigant|" +
    "aphids?|mites|spider mites|boll ?worms?|bud ?worms?|army ?worms?|head ?worms?|ear ?worms?|root ?worms?|cut ?worms?|wire ?worms?|worms?|thrips?|flea ?hoppers?|lygus|stink ?bugs?|chinch bugs?|weevils?|grass ?hoppers?|leaf ?hoppers?|locusts|green ?bugs?|white ?fl(?:y|ies)|midge|corn borers?|borers?|beetles?|maggots?|termites|fire ants|nematodes?|pests?|bugs|insects?|gophers?|hogs damage|loopers?|web ?worms?|horn ?worms?|white grubs?|grubs?|caterpillars?|crickets|slugs?|snails|psyllids?|leaf ?miners?|plant ?hoppers?|squash bugs?|prairie dogs|" +
    "head scab|scab|blight|smut|rusts?|(?:stripe|leaf|stem|southern) rust|root ?rot|fusarium|mildew|leaf ?spots?|verticillium|wilt disease|white ?mold|tar spot|ergot|aflatoxin|mycotoxins?|vomitoxin|diseases?|anthracnose|(?:wheat streak )?mosaic|yellow dwarf|zebra chip|pod rot|damping off|huitlacoche|" +
    "weeds?(?! plants?)|goat ?heads?|puncture ?vine|red ?rice|salt ?cedars?|cedars?|pig ?weeds?|water ?hemp|rag ?weeds?|sun ?flower control|volunteer (?:corn|cotton|wheat|milo|sorghum)|clarity|banvel|crop oil|tank ?mix\\w*|palmer amaranth|careless ?weeds?|mare ?s?tail|kochia|bind ?weed|johnson ?grass|nut ?sedge|nut ?grass|crab ?grass|cheat ?grass|russian thistle|tumble ?weeds?|sand ?burr?s?|grass ?burr?s?|ryegrass control|mesquite|huisache|prickly pear|dodder|wild oats?|smut ?grass|foxtail(?! millet)|morning ?glory|shatter ?cane|yucca|bull ?nettle";
  // spray names that are plain words: a spray only where one is asked for (score)
  const PLAIN_BRAND = "outlook|boundary|storm|trust|peak|valor|prefix|verdict|authority|classic|harness|surpass|accent|beacon|permit|option|basis|resolve|impact|cobra|blazer|reflex|select|fusion|assure|pursuit|raptor|canopy|anthem|fierce|sharpen|spartan|python|hornet|status|distinct|clarity|finesse|ally|amber|maverick|olympus|beyond|discover|everest|osprey|staple|dual|brake|command|aim|finish|prep|stance|mustang|warrior|karate|centric|transform|carbine|diamond|besiege|intrepid|steward|tracer|headline|convoy|omega|regiment|grasp|bolt|leadoff|panther|rage|cadet|resource|scout|laser|counter|force|aztec|temper|charter|matrix|envoy|moisture shield|shield|defender|guardian|liberty|remedy|surmount|grazon|cimarron|escort|tordon|crossbow|weedmaster";
  // a crop's bred trait is no spray: "nitrogen for Roundup Ready corn"
  const TRAIT = / (?:(?:round ?up ready|rr2?x?|enlist(?: e3)?|liberty ?link|clearfield|xtend ?flex|xtend|genuity|bollgard(?: (?:ii|2|3))?|wide ?strike|smart ?stax|express ?sun|provisia|coaxium|bt|bmr|(?:herbicide|dicamba|glyphosate) (?:tolerant|resistant)) )+(?=(?:(?:spring|winter|dryland|irrigated|flex|2|3) )*(?:corn|cotton|wheat|sorghum|soybeans|sunflowers|rice|alfalfa|canola|crops?|hybrids?|variet(?:y|ies)) )/g;
  const PEST_RE = new RegExp(`\\b(?:${BRAND}|${PEST.replace(/~/g, " ")})\\b`);
  const PRODUCT_WORD = setOf("roundup glyphosate atrazine dicamba liberty glufosinate paraquat gramoxone valor treflan prowl warrant caparol cotoran diuron enlist engenia xtendimax sivanto transform lorsban headline quadris prosaro caramba tilt folicur callisto huskie sencor harness acuron sharpen reflex cobra zidua authority spartan pursuit raptor facet command newpath pix grazon laudis temik aldicarb sevin capreno corvus halex resicore priaxor trivapro delaro weedmaster tordon ethephon ginstar folex malathion bidrin vydate velum telone besiege prevathon poast fusilade deltapine fibermax phytogen stoneville nexgen pioneer dekalb urea ammonia anhydrous uan dap mop deere case kubota valley zimmatic reinke lindsay");

  function sayIt(low, raw, es) {
    let t = low;
    // Zn, Mg, Mn, B, Fe, Ca, Cu: written as the chemist does, beside the words that go with a nutrient; "HRS" by itself is a wheat, not hours
    if (raw !== raw.toUpperCase()) low = low.replace(/(?<![a-z0-9'])(zn|mg|mn|fe|ca|cu|b|s|hrs)(?![a-z0-9'/])/g, (m, ch, at) => {
      const w = raw.slice(at, at + ch.length), pre = low.slice(Math.max(0, at - 16), at), post = low.slice(at + ch.length, at + ch.length + 12);
      if (ch === "hrs") return w === "HRS" && !/(?:\d|last|past|next|few|several|many) ?$/.test(pre) ? "hrsw" : m;
      if (w !== ch[0].toUpperCase() + ch.slice(1) || /santa $/.test(pre)) return m;
      return /(?:much|rate of|pounds of|lbs? of|lbs?|pounds|enough|foliar|need|needs|and|or|,|add|apply|put|more|any|of) ?$/.test(pre) && !/^ (?:and|or) (?:the|i|we)/.test(post) || /^ (?:rate|rates|for|on|per|do|does|should|deficien|recommend|fertilizer|level|test)/.test(post) ? { zn: "zinc", mg: "magnesium", mn: "manganese", fe: "iron", ca: "calcium", cu: "copper", b: "boron", s: "sulfur" }[ch] : m;
    });
    // the letters N, P and K are nutrients when written large, or beside the words that go with them
    const big = (ch, at) => raw[at] === ch.toUpperCase();
    low = low.replace(/\betc\b/g, (m, at) => (raw.slice(at, at + 3) === "ETc" || /(?:seasonal|crop|daily|peak) $/.test(low.slice(0, at)) ? "et " : m));
    t = low.replace(/\bn ?[-/,]? ?p ?[-/,]? ?(?:and )?k\b/g, m => (/,|and/.test(m) ? "nitrogen and phosphorus and potash" : " npk "));
    const shouted = raw === raw.toUpperCase();
    if (!/npk|nitrogen and phos/.test(t)) {
      t = low.replace(/(?<![a-z0-9'])([npk])(?![a-z0-9'])/g, (m, ch, at) => {
        const pre = low.slice(Math.max(0, at - 14), at), post = low.slice(at + 1, at + 22), word = { n: "nitrogen", p: "phosphorus", k: "potash" }[ch];
        if (/^[- ]?(?:factor|value|state)\b/.test(post)) return m;
        if (ch === "n" && /^ (?:of|side) /.test(post) && /(?:mi|miles?|just|north) ?$/.test(pre)) return "north";
        const beside = /(?:lbs?|pounds|units|#|much|many|rate|total|actual|the|of|for|topdress|preplant|sidedress|fall|enough|more|extra|any|no|low|high|test|sitting|my|your|weekly|seasonal|and|or|,|some|got|with) ?$/.test(pre) && !/^ (?:the|a|my|i|is|it|then) /.test(post) || /^ (?:rate|rec|recs|recommendation|needs?|per|for|on|credit|should|do|to|in|at|total|fertilizer|application|requirement|injection|level|test|came|already|is|with|and)\b/.test(post) || /^ ?[,.?]/.test(post);
        if (big(ch, at) && !shouted) return word;
        if (ch === "n" && /(?:^|[,.?;:])\s*$/.test(low.slice(0, at)) && /^ (?:for|on|rate|needs?|to) /.test(post)) return word;
        if (ch === "n" && /^ ?(?:and|&|or|\+|,|y) ?(?:p|k|s|phos\w*|fosf\w*|pota\w*|zinc|sul\w+)(?![a-z0-9'])/.test(post)) return word; // "n and p for wheat"
        if (ch === "n" && !(beside && !/^ (?:and|with|on|for|do|is) /.test(post) || /(?:lbs?|pounds|units|much|rate|total|actual|of) $/.test(pre) || /^ (?:rate|rec|recs|recommendation|needs?|per|credit|level)\b/.test(post))) return es ? m : "and";
        return beside ? word : m;
      });
    }
    t = t.replace(/\b(?:lbs?|pounds) (?:of )?s\b(?!')|\bmuch s\b/g, " sulfur ");
    for (const [re, to] of PHRASE) t = t.replace(re, to);
    if (es) for (const [re, to] of ES_PHRASE) t = t.replace(re, ` ${to} `);
    t = t.replace(/\b(can|do|does|is|will|did|are|has|have|would|should|could|was)n't\b/g, "$1 not").replace(/'(s|re|ll|ve|d|m)\b/g, "$1").replace(/'/g, "");
    t = t.replace(/[.](?=\d)/g, "§").replace(/[?!;:.]+/g, " | ").replace(/§/g, ".").replace(/,(?=\d{3})/g, "").replace(/,/g, " , ").replace(/["()[\]/]/g, " ").replace(/-/g, " ");
    return " " + t.split(/\s+/).filter(Boolean).map(w => {
      if (ABBR[w] && !(es && ES_SMALL.has(w))) return ABBR[w];
      if (es && ES_EN[w]) return ES_EN[w];
      const f = fixWord(w);
      return f ? (ABBR[f] || (es && ES_EN[f]) || f) : w;
    }).join(" ") + " ";
  }

  function langOf(low, typed) {
    const w = low.match(/[a-z]+/g) || []; let es = /[\u00e1\u00e9\u00ed\u00f3\u00fa\u00f1\u00bf\u00a1]/i.test(typed) ? 1 : 0, en = 0, body = 0;
    for (const x of w) { if (ES_SMALL.has(x)) es++; if (EN_SMALL.has(x)) en++; if (ES_EN[x] && !ES_SMALL.has(x) && ES_EN[x] !== x && !COMMON.has(x) && !/^(?:sal|sales|meta|usa|labor|normal|acres|alto|alta|tarde|sol|vale|no|si|sobre|son|de|del|en|la|el|los|las|a|caliche|erosion|echo|lado|once|dosis|cal|boro|trips|monte|malation|salina)$/.test(x) || /^(?:algodon|maiz|sorgo|trigo|cacahuate|girasol|arroz|papas?|frijol|soya)$/.test(x)) body++; }
    return es + body * 1.5 > en && (body > 0 || es >= 2 && en === 0) ? "es" : "en";
  }

  /* ---------- 5. crop, water ---------- */
  const BEAN_IS_SOY = setOf("soy soya soi yellow group maturity full double single dryland irrigated my the our"), BEAN_KIND = setOf("castor adzuki azuki butter faba field broad white red pink small bush pole string wax coffee cocoa cacao jelly runner cranberry french horse velvet jack hyacinth tepary winged peruvian mayocoba cluster locust half yardlong garden bayo black pinto dry edible");
  function cropsOf(s, water) {
    const hits = []; let t = s;
    // crops outside the 12 first: "sweet corn" is no corn, "sweet potato" no potato
    const others = [];
    // "castor beans", "white beans": another kind of bean, in the list or not; "beans" by itself is soybeans
    t = t.replace(/ ([a-z]+) (beans?)(?= )/g, (m, w, b, at) => { if (BEAN_IS_SOY.has(w) || !BEAN_KIND.has(w) && known(w) || CROP_WORD.test(w)) return m; others.push({ w: `${w} ${b}`, at: at + 1, end: at + m.length }); return " ".repeat(m.length); });
    t = t.replace(OTHER_RE, (m, w, at) => {
      if (/^(?:flowers|yards?|mint|vines|limes|trees?|gardens?|pines?|silage|figs?|cactus|weed plants?|rose)$/.test(w) && /covercrop|windbreak|residue|stubble/.test(s)) return m;
      if (/^yards?$/.test(w) && !/\b(?:my|the|our) $/.test(s.slice(Math.max(0, at - 5), at) + " ") && !/^ (?:my|the|our)/.test(m)) return m;
      others.push({ w: w.trim(), at: at + m.indexOf(w), end: at + m.length }); return " ".repeat(m.length);
    });
    for (const [k, re] of CROP_RE) t = t.replace(re, (m, at) => {
      if (k === "bermuda" && /^coastal$/.test(m) && /^ (?:bend|plain|county|area|town|city|fog|storm)/.test(t.slice(at + m.length))) return m;
      if (k === "corn" && /^ (?:belt|borer|rootworm|ear ?worm)/.test(t.slice(at + m.length))) return m;
      hits.push({ k, w: m, at, end: at + m.length }); return "~".repeat(m.length);
    });
    hits.sort((a, b) => a.at - b.at);
    const pre = h => s.slice(Math.max(0, h.at - 34), h.at), post = h => s.slice(h.end, h.end + 26);
    const NOT = /(?:instead of|rather than|other than|besides|except(?: for)?|in place of|in stead of|replace|replacing|switch(?:ing)? from|en vez de|en lugar de|no longer|quit|never|(?<!(?:if|whether|did|does|do|can|could|would|will|should|why|or) )not)(?: (?:the|my|any|growing|planting|on|for|about|raising))* $/;
    const THAN = / (?:as|than|like|unlike|compared to|compared with) (?:the |my |irrigated |dryland )*$/, asMuch = / (?:as much|more|less|as many|fewer|like|unlike|compared)(?: \w+){0,4} (?:as|than|to|with) | (?:like|unlike) /;
    const PREV = /(?:took|lost|killed|hailed out|hail got|hail hit|wiped out|blew out|froze out|plowed up|tore up|after|following|behind|follows|followed|into|tras|despues de)(?: (?:the|my|a|failed|old|last|years?|harvesting|harvest|picking|cutting|hailed|out|el|la|del|harvested|double|crop))* $/;
    const isPrev = h => PREV.test(pre(h)) || /^ (?:stubble|stalks|residue|trash|ground(?= in\b| going)|beds)/.test(post(h));
    const live = hits.filter(h => !NOT.test(pre(h))), out = hits.filter(h => NOT.test(pre(h))).map(h => h.k);
    let keep = live.filter(h => !isPrev(h)); if (!keep.length) keep = live.filter(h => !out.includes(h.k) || true);
    const keys = [...new Set(keep.map(h => h.k))];
    let crop = keys[0] || null, crops = keys;
    if (keys.length > 1) {
      // joined by "and", "or", "vs": all are asked about; else the one beside the question itself
      // or set against each other: "does milo need as much nitrogen as corn"
      const joined = keep.length === 2 && THAN.test(pre(keep[1])) && asMuch.test(s) || keep.every((h, i) => !i || /^[\s,]*(?:(?:and|or|vs|versus|than|to|then|with|y|o|,|but|compared to|against|over|irrigated|dryland|the|some|my|on)[\s,]*)*$/.test(s.slice(keep[i - 1].end, h.at)));
      const q = Math.max(...[...s.matchAll(/ (?:how|what|when|which|should|where|will|can|is|does|do|cuanto|need) /g)].map(m => m.index), -1);
      // "how much nitrogen for corn how much nitrogen for cotton": the same question over again
      const ask1 = h => (/ (?:how|what|when|which|should|where|will|can|is|does|do|cuanto) (?!.* (?:how|what|when|which) ).*$/.exec(s.slice(0, h.at)) || [""])[0], again = ask1(keep[0]) && keep.every(h => ask1(h) === ask1(keep[0]));
      if (again) return { crop, crops: crops.slice(0, 6), noCrop: null, prev: false, at: keep[0].at, hits };
      const after = keep.filter(h => h.at > q), uniq = [...new Set(after.map(h => h.k))];
      if (!joined && uniq.length === 1) { crop = uniq[0]; crops = [crop]; }
      else if (!joined) { const on = keep.find(h => /(?:on|for|to|of|para|the) (?:the |my |our )?$/.test(pre(h))); if (on) { crop = on.k; crops = [crop]; } }
    }
    const other = others.filter(o => !NOT.test(pre(o)));
    const main = other.filter(o => !isPrev(o) && !/^ (?:stubble|cover|residue)/.test(post(o)) && !/covercrop/.test(s));
    return { crop, crops: crops.length > 1 ? crops.slice(0, 6) : [], noCrop: main[0] ? main[0].w : null, prev: other.length > main.length, at: keep[0] ? keep[0].at : -1, hits };
  }

  /* irrigation that has ended ("the well quit", "used to be under a pivot"), or that lies beside the field, is none */
  const WELL = "(?:(?:my|the|our|a|that|this|old|main|irrigation|only|last|center|if) )*(?:wells?|pivots?|pumps?|circles?|sprinklers?|drip|irrigation(?: water| well| system)?)", FORGOOD = "(?: (?:for (?:good|(?:the|this) (?:year|season|summer))|this (?:year|season|summer)|last (?:year|season|summer)|on (?:me|us)|now|years ago))*";
  const ENDED = [
    new RegExp(` ${WELL} (?:(?:just|finally|has|have|had|all|completely|about) )*(?:quit|quits|quitting|dried up|gave out|gives out|gave up|died|dies|failed|fails|broke down|broke|breaks down|played out|stopped|stops|dry up|(?:does|do|will) not (?:work|run|pump))${FORGOOD}(?= )`, "g"),
    new RegExp(` ${WELL} (?:(?:is|are|was|were|has|have|had|went|goes|go|going|ran|runs|run|running|got|gone|been|all|just|completely|finally) )+(?:dry|down|out|off|gone|dead|empty|sold|broken?(?: down)?|shut (?:off|down)|cut off|turned off|quit|not (?:working|running|pumping))(?! (?:to|by|of|at|how|or))${FORGOOD}(?= )`, "g"),
    new RegExp(` (?:lost|sold|gave up|turned off|shut off|shut down|cut off|parked|plugged|abandoned|ran out of|run out of|running out of|out of|used up|quit|quits|stopped|done|finished|through(?= (?:irrigating|watering|pumping)))(?: with| using| running)? (?:(?:the|my|our|all|any) )*(?:irrigat(?:ing|ion)(?: water)?|watering|pumping|wells?|pivots?|pumps?|water(?: rights)?)${FORGOOD}(?= )`, "g"),
    / (?:that |which )?(?:used|use) to (?:be |get |have )?(?:(?:a|the|my|our) )?(?:irrigat\w+|water(?:ed)?|(?:under|on) (?:(?:a|the|my) )?(?:center )?(?:pivot|irrigation|drip)|pivot|well)(?: it)?(?= )/g,
    / (?:(?:was|were|previously|formerly|once) )+(?:irrigated|under (?:a |the )?pivot)(?= (?:before|until|till|last|years|in the past|once|at one time|but))| (?:previously|formerly) irrigated(?= )| irrigated (?:before|until|till|last year|in the past)(?= .*(?:not|dryland|now))| (?:not|no) (?:irrigated )?(?:any ?more|any longer)(?= )/g,
    / no longer (?:(?:being|getting|to|able to) )*(?:irrigat\w+|water(?:ed|ing)?|(?:have|has|got) (?:(?:a|any|the|enough) )*(?:water|wells?|irrigation|pivot))(?= )/g];
  // "when do I shut off the pivot" asks about water still running
  const SHUTS = / (?:when|should|can|could|how (?:late|early|soon|long)|is it (?:time|safe|ok|okay)|time|too (?:early|late|soon)|last|date) (?:\w+ ){0,5}(?:shut|turn|cut|quit|stop|pull|terminate|be done)(?= )/;
  const NEARBY = / (?:next to|beside|besides|alongside|adjacent to|across from|outside|surrounding) (?:(?:of|my|the|a|an|our|irrigated|center) )*(?:pivots?|circles?|irrigated \w+|irrigation|drip)(?= )/g;
  const CORNERS = / (?:(?:dry|dryland|pivot|unwatered|unirrigated) corners?|corners? (?:of|on|off|around|outside) (?:(?:the|my|a|our|center) )*(?:pivots?|circles?))(?= )/g;

  function waterOf(all) {
    let s = all, over = false;
    if (!SHUTS.test(s)) for (const re of ENDED) s = s.replace(re, m => (/ one of /.test(m) ? m : (over = true, " |")));
    s = s.replace(NEARBY, " ").replace(CORNERS, () => { over = true; return " "; });
    const rest = s;
    if (over) return { water: "dryland", sys: null, both: false, rest };
    const DRY = / dryland | (?:no|zero|without|without any|without the|without a|without supplemental|no supplemental|sin) (?:irrigation|irrigating|irrigated|irrigate|watering|wells?|pivots?|pump|riego) | (?:no|sin) (?:water|agua) (?!in |to |holding|left|erosion|table|quality|for how)| without (?:any )?water (?!for|how|before|at )| with no water | (?:not|never|is not|are not|not going to be|not being|not getting|never gets?|never been|not get|not been) (?:irrigated|watered|irrigating|watering|under (?:irrigation|a pivot|the pivot|pivot)) | (?:can not|do not|does not|will not|did not|never|not going to|not able to|not planning to) (?:ever |even |get to |get |plan to )?(?:water|irrigate|irrigated|(?:have|got|get) (?:any |a |the |enough )?(?:water|irrigation|well|pivot)) (?!for how)| (?:dry|pivot) corners | corners of the pivot | (?:just|only|rely\w*|depend\w*|living|live) (?:on )?(?:the )?rain | rain (?:only|alone) /;
    let t = s;
    const dry = DRY.test(s); if (dry) t = t.replace(new RegExp(DRY.source, "g"), " ");
    // "irrigated, not dryland": the last word that is not turned round
    const notDry = / (?:not|instead of|rather than|no longer|en vez de) (?:the )?dryland /.test(s), notIrr = / (?:instead of|rather than|from|no longer|en vez de|not) (?:the |a )?(?:irrigated|irrigation|pivot|drip) /.test(s);
    let sys = null;
    const S = [["drip", / (?:drip|subsurface drip|drip tape|tape|goteo|cintilla) /], ["pivot", / (?:(?:sandy |my |half |quarter |whole |full |the |\d+ acre )circles?|pivots?|lepa|lesa|lpic|sprinklers?|center pivots?|linear|overhead irrigation|under the circle|wheel ?line|side ?roll|big gun|traveling gun) /], ["furrow", / (?:furrows?|row water(?:ed)?|gated pipe|siphon tubes?|surge|gravity irrigat(?:ed|ion)|flood irrigat(?:ed|ion|e)|flooded|border irrigated|flood) /]];
    const at = {}; for (const [k, re] of S) { const m = re.exec(t); if (m && !(k === "furrow" && / flash flood|flood (?:warning|watch|plain|zone|risk|damage)| flooding /.test(s)) && !(k === "furrow" && / (?:furrow (?:dik\w*|erosion)|sand blast\w*) /.test(s)) && !(/works? on|repair|fix|dealer|install/.test(s) && k === "pivot")) at[k] = m.index; }
    const keys = Object.keys(at).filter(k => !new RegExp(` (?:instead of|rather than|from|not) (?:a |the |my )?(?:${k}|${k}s) `).test(s));
    if (keys.length === 1) sys = keys[0]; else if (keys.length > 1) sys = null;
    const wet = Object.keys(at).length > 0 || / short on water (?:this|now|,|\||and|so|but) | water is (?:short|limited) | irrigated | irrigation | irrigate | irrigating | irrigates | watered | watering | gpm | gallons (?:per|a) minute | under water | pump | pumps | pumped | pumping | fertigat\w* | chemigat\w* | well capacity | (?:limited|weak|short|small|good|one|two|three|1|2|3|single|only) wells? (?!drill|log|water test|test)| (?:my|the|our) well | con riego | bajo riego | de riego | (?:how much|inches of) water (?:do|should|would|will|can|must) (?:i|we) (?:\w+ ){0,3}(?:put|apply|give|run) /.test(t) && !/ (?:well|irrigation water|water) (?:is|was|water is) (?:salty|bad)| salty /.test(s);
    let water = null;
    if (notDry && !dry) water = "irrigated"; else if (notDry) water = wet || / irrigated /.test(t) ? "irrigated" : null;
    else if (notIrr && dry) water = "dryland"; else if (notIrr && !dry) water = sys ? "irrigated" : null;
    else if (dry && wet) water = / (?:irrigated|irrigation|irrigate|dryland|vs|versus|or|and|than|compared?) /.test(t + (/ dryland /.test(s) ? " dryland " : "")) ? null : "dryland"; // "the pivot is broke, no water on it"
    else if (dry) water = "dryland"; else if (wet) water = "irrigated";
    if (dry && wet && / (?:pivot|dry) corners /.test(s)) water = "dryland";
    if (water === "dryland" || sys === "furrow" && / rice /.test(s) && !/ furrow| row water/.test(s)) sys = null; // rice stands in a flood
    return { water, sys, both: dry && wet && !notDry && !notIrr, rest };
  }

  /* the crop before this one: "after soybeans", "behind irrigated cotton", "irrigated corn last year". Neither its name nor its
     water is asked about: cut out, and named by the page as not used */
  const ANY_CROP = `(?:${OTHER}|${CROPS.map(c => c[1]).join("|")})`, WET_WORD = "(?:(?:irrigated|dryland|dry land|rain ?fed|failed|hailed out|terminated|my|the|our|a|old|some|good|last year'?s|early|late|riego|el|la|los|las) )*";
  const BEFORE_RE = new RegExp(`(?<![a-z])(?:after|following|behind|tras|despues del?) ${WET_WORD}${ANY_CROP}(?: (?:harvest|stubble|stalks|residue|crop|comes off|came off))?(?![a-z])(?! (?:plant|emerg|bloom|com(?:es|ing)|silk|tassel|head|is|are|was|were|has|starts?|gets?|reach|pollinat|matur|boll|squar|joint|seed|cutting|freeze|pops))`, "g");
  const LASTYEAR_RE = new RegExp(`(?<![a-z])(?:(?:it|this field|the field|that|we|i) (?:was|had|were|grew|raised) )?(?:(?:irrigated|dryland|dry land) )?${ANY_CROP} (?:(?:was|were|there|here|on it|grown) )*(?:last (?:year|season)|the year before|el ano pasado)(?![a-z])`, "g");
  function cropBefore(low, raw, before) {
    const out = [], any = new RegExp(`(?<![a-z])${ANY_CROP}(?![a-z])`), cut = m => " ".repeat(m.length);
    const words_ = (at, n) => { let b = at + n; while (/[a-z]/i.test(raw[b] || "")) b++; return raw.slice(at, b).trim(); };
    let t = low.replace(BEFORE_RE, (m, ...g) => { const at = g.find(x => typeof x === "number"); if (/^after /.test(m) && /(?:how (?:long|soon|many days)|when) $/.test(low.slice(0, at))) return m; out.push([at, words_(at, m.length)]); return cut(m); });
    const rest = t.replace(LASTYEAR_RE, cut);
    if (rest !== t && (any.test(rest) || before && before.crop)) t = t.replace(LASTYEAR_RE, (m, ...g) => { const at = g.find(x => typeof x === "number"); out.push([at, words_(at, m.length)]); return cut(m); });
    return { low: t, out };
  }
  /* "2 bale dryland cotton and 200 bu irrigated corn", "dryland and irrigated cotton": each water with its crop and its goal.
     Returns { pairs: [{ crop, water, sys, goal }, ...] } or, for one crop without a goal, { waters: [...] } */
  const WATERS = /(?<![a-z-])(?:(dry ?-?land|rain ?-?fed|non ?-?irrigated|unirrigated|(?:de )?temporal|(?:de )?secano|(?:with ?out|no|not) irrigat(?:ion|ed))|(irrigated|(?:de|con|bajo) riego|(?:under (?:a |the |my )?)?(?:center )?pivot|(?:sub ?surface )?drip|goteo|furrow))(?![a-z])/g;
  function pairsOf(low, cropIn, goalsIn) {
    const W = [...low.matchAll(WATERS)].map(m => ({ w: m[1] ? "dryland" : "irrigated", at: m.index, end: m.index + m[0].length })), a = W[0], b = a && W.find(x => x.w !== a.w);
    if (!b) return null;
    const J = [...low.slice(a.end, b.at).matchAll(/,|(?<![a-z])(?:and|or|vs|versus|than|to|with|against|y|o|contra)(?![a-z])/g)].pop();
    if (!J) return null;
    const cut = a.end + J.index, stop = /[?;|]|,|\.(?!\d)/.exec(low.slice(b.end)), end = stop ? b.end + stop.index : low.length;
    const c1 = cropIn(low.slice(0, cut)).pop() || null, c2 = cropIn(low.slice(cut, end))[0] || null, crop1 = c1 || c2, crop2 = c2 || c1;
    const g1 = goalsIn(crop1, 0, cut), g2 = goalsIn(crop2, cut, end), sys = (w, t) => (w === "dryland" ? null : /drip|goteo/.test(t) ? "drip" : /pivot/.test(t) ? "pivot" : /furrow/.test(t) ? "furrow" : null);
    if (crop1 === crop2 && !g1 && !g2) return { waters: [a.w, b.w], end };
    return { pairs: [{ crop: crop1, water: a.w, sys: sys(a.w, low.slice(0, cut)), goal: g1 }, { crop: crop2, water: b.w, sys: sys(b.w, low.slice(cut, end)), goal: g2 }], end };
  }

  /* ---------- 6. topics ---------- */
  const DAY = "(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)", MONTH = "(?:january|february|march|april|may|june|july|august|september|october|november|december)";
  const STAGE = "(?:first |full |peak |early |mid |late )?(?:blooms?|blooming|flowers?|flowering|heads? out|heads?(?! of)|heading|headed|in head|silks?|silking|tassels?|tasseling|matures?|maturity|mature|black layer|squares?|squaring|bolls?|cutout|cut out|boot|joints?|jointing|emerges?|emergence|emerge|come up|comes up|coming up|sprout|harvest|harvested|harvesting|ready|strip|stripping|combine|pods?|podding|pegs?|pegging|dent|milk|dough|open bolls?|dig|digging|v\\d+|r\\d)";
  const AMT = "(?:how much|how many|rates?|amount|recommend|needs?|needed|requirements?|requires?|required|should i|should we|do i|do we|put|apply|applied|applying|application|per acre|use|give|add|take|takes|go back on|go on|get|want|enough|pounds|units|removes?|removal)";

  function score(s, F) {
    const C = new Map(), has = re => re.test(s);
    // as add, also when only the test before it told the topic and not a word of its own
    const put = (t, w, re) => add(t, w, re) || add(t, w, true);
    // one cue: topic, weight, words; its place in the sentence is kept, for a question that asks two things
    const add = (t, w, re) => { const m = typeof re === "boolean" ? (re ? { index: 0, 0: "" } : null) : re.exec(s); if (!m) return false; const c = C.get(t) || { w: 0, top: 0, at: m.index, end: 0 }; c.w += w; if (w > c.top) { c.top = w; c.at = m.index; c.end = m.index + m[0].length; } C.set(t, c); return true; };
    const kill = (...ts) => ts.forEach(t => C.delete(t)), W = t => (C.get(t) || { w: 0 }).w;
    const crop = !!F.crop || !!F.noCrop, amt = has(new RegExp(` ${AMT} `)), when = has(/ (?:when|what date|what day|what month|which month|by when|how soon|how early|how late|how long|time|date|dates|window|earliest|latest) /);
    const q = has(/ (?:how|what|when|which|where|why|who|is|are|does|do|can|will|should) /);

    // "what does it cost me in yield": a loss of yield, not of money
    s = s.replace(/ costs? (?:(?:me|us|you) )?(?=(?:(?:in|of|any|the most|much|more) )*(?:yields?|bushels|bales|production) )/g, " hurts ");
    // named only to leave it out: "insurance aside", "not grazing", "before I buy fertilizer"
    s = s.replace(/ (?:insurance|cost|price|money|cheapest way|prices) aside | (?:aside from|never mind|forget|forget about|regardless of|besides|other than|not for|not the) (?:the |crop )*insurance | not (?:for )?(?:grazing|graze|graze out) | no (?:grazing|cattle) | before (?:i|we) (?:go )?(?:buy|order|spend) (?:\w+ )?(?:fertilizer|nitrogen|money|anything)(?: on \w+)? /g, " ");
    // "plant milo when the mesquite leafs out": a sign of spring, not a weed
    s = s.replace(/ (?:when|once|after|until|till|before|if|as soon as) (?:(?:the|them|those|our|my) )*(?:mesquites?|trees|oaks?|cottonwoods?|redbuds?|dogwoods?)(?: trees?)? (?:\w+ )?(?:leaf|leaves|leafed|leafing|leave|bud|buds|budded|bloom|blooms|bloomed|green|greens|greened|put|puts)(?: (?:out|up|on|leaves))*(?= )/g, " ");
    // "forget nitrogen, how much phosphorus"
    s = s.replace(/ (?:forget|forget about|never mind|besides|other than|ignore|ignoring|skip|not counting|leave out|already have (?:the |my |enough )?|not) (?:the |my )?(nitrogen|phosphorus|potash|sulfur|zinc|lime)(?= )(?! (?:deficien\w*|enough))/g, (m, x) => (new RegExp(` (?:nitrogen|phosphorus|potash|sulfur|zinc|lime|fertilizer) `).test(s.replace(m, " ")) ? " " : ` ${x}`));
    s = s.replace(/ lime (?=green )/g, " light "); // a colour
    if (has(/ (?:gdd|by heat) /) && has(/ (?:when|how many|until|till|to|for) .*defoliat/)) s = s.replace(/ defoliat(?:e|ed|ing|ion) /g, " harvest "); // its date by heat units, no product
    const nN = has(/ nitrogen /), nP = has(/ phosphorus /), nK = has(/ potash /), nO = has(/ (?:sulfur|zinc|boron|calcium|lime|limestone|liming|ag lime|gypsum|micronutrients?|micros|magnesium|manganese|molybdenum|copper|iron) /);

    /* what the app does not answer */
    add("no.pesticide", 12, PEST_RE);
    add("no.pesticide", 12, / (?:what|which|when|should|can|do|how much|how many ounces).* spray (?!drift).*(?:for|on|in|at) |ounces? (?:of|per)|how many ounces|\boz\b| (?:after|before) spraying | spraying (?:before|after) | rainfast | (?<!(?:freeze|frost|hail|cold|drought|heat|flood|rain|wind) )(?:kill|get rid of) (?:the |my |these )?(?:weeds?|grass|bugs|volunteer|bermuda|wheat|cover)/);
    // a fertilizer that is sprayed on is a fertilizer: "can I spray 28% on wheat"
    const FEEDS = "(?:\\d+|nitrogen|phosphorus|potash|sulfur|zinc|iron|boron|manganese|urea|uan|ams|thiosulfate|liquid|foliar|fertilizer|ammonium|npk)";
    if (/\bspray(?:ing)? (?:\w+ )?(?:28|30|32)(?: ?%| percent|-0-0)?(?= )/.test(F.low || "") && !has(PEST_RE)) { kill("no.pesticide"); if (F.crop) put("fert.buy", 16, / spray\w* /); }
    if (W("no.pesticide") === 12 && !has(PEST_RE) && has(new RegExp(` spray(?:ing|ed)? (?:on )?(?:(?:some|my|the|more|straight) )*${FEEDS} | ${FEEDS} (?:(?:nitrogen|fertilizer|should|do|can|could|would|to|i|we|be|is|it|solution) ){0,4}spray(?:ing|ed)? `)) && !has(/ (?:and|or|then|,|\|) (?:\w+ ){0,5}spray/) && !has(/ (?:oz|ounces?|bugs|weeds|kill) /)) kill("no.pesticide");
    add("no.pesticide", 13, / sudden death | syndrome | (?:stop|keep|hold|slow|prevent) (?:\w+ ){0,5}(?:from )?(?:growing|getting|being|grow\w*) (?:so |too |very )?(?:tall|rank|big|leggy)(?= )| (?:shorten|shorter) (?:\w+ )?(?:stalks?|stems?|plants?) | (?:put|spray|apply|use|give|throw) .* (?:fall(?:s|ing)? over|fall down|lay(?:s|ing)? down|lodg\w*|(?:keep|keeps|stay|stays) (?:it |them |my \w+ |the \w+ )?clean|clean (?:it )?up) /);
    if (has(/ (?:put|spray|apply|use|throw) .*(?:keep|stay)s? (?:\w+ ){0,3}clean /)) kill("wind.practice");
    add("no.other", 11, / refuge | (?:what size|how big (?:of )?an?|which size|size of) (?:\w+ ){0,2}(?:pump|motor|pipe|pipeline|nozzles?|engine|tractor|sprayer|planter|combine|pivot|tank|generator)(?= )/);
    // spray names that are plain words: "how much Outlook on sorghum", "Boundary rate", "and Trust"
    { const X = `(?:${PLAIN_BRAND})`, ON = "(?:cotton|corn|sorghum|wheat|soybeans|peanuts|sunflowers|rice|alfalfa|bermuda|potatoes)";
      add("no.pesticide", 12, new RegExp(` (?:how much|how many (?:\\w+ )?of|rate of|rate for|rates for|dose of|gallons of|ounces of|quarts of|pints of|pounds of|oz of|spray|spraying) ${X}(?= (?:on|per|for|in|over|to|do|should|can|${ON})\\b)(?! for (?:this|next|the) )| ${X} (?:rate|rates|dose|dosage|label|timing)(?= )| ${X} (?:on|over|in) (?:my |the |our )?${ON}(?= )`)); }
    // another plant that is to go: "what do I put on my wheat for ryegrass", "... to get the rye out"
    if (F.crop) {
      const PL = "(ryegrass|rye|bermuda|bermudagrass|sunflowers|corn|cotton|sorghum|wheat|rice|soybeans|peanuts|alfalfa|potatoes|mustard|brome|bromegrass|cheat|fescue|vetch|clovers?|bahia|bahiagrass|vines|canola|barley|oats|triticale|millet|sudan|sudangrass|sedge|bluegrass|orchardgrass|switchgrass|trees?|mesquite|brush|cactus|cedars?|turnips?|radish(?:es)?|peas|cowpeas|grass|volunteer)", crops1 = [F.crop, CROP_AS[F.crop]];
      const m = new RegExp(` (?:on|in|al|en el|en la|to) (?:(?:my|the|our|el|la|irrigated|dryland|winter) )*(?:cotton|corn|sorghum|wheat|soybeans|peanuts|sunflowers|rice|alfalfa|bermuda|potatoes) (?:\\w+ ){0,3}?(?:for|against|para|to (?:get|kill|keep|control|stop|clean|take|burn|knock|run)(?: \\w+){0,3}?) (?:(?:the|my|that|this|all|some|volunteer|wild|el|la|out|down|rid|of) )*${PL}(?= )(?! (?:hay|grazing|production|yield|crop|goal|next|this|seed|silage|to|ground))`).exec(s);
      const clean = has(/ (?:put|apply|spray|use|throw|what fertilizer|fertilizer rate|nitrogen rate|how much) /) && !has(/ (?:when|plant|planting|harvest\w*|dig) /) && new RegExp(` (?:get|keep|kill|killing|clean|burn|knock|take|choke|run|fight|fighting|smother) (?:rid of |out |down |back )?(?:(?:the|my|that|this|all|some|volunteer|wild) )*${PL} (?:out|off|down|back|away|from|in|under)(?= )`).exec(s);
      if (m && !crops1.includes(m[1]) && !has(/ (?:nitrogen|phosphorus|potash|water|yield|plant|rent|cover) /) || clean && !crops1.includes(clean[1])) add("no.pesticide", 12, true);
    }
    // something eats it, grows in it or is on it: no fertilizer is asked for, whatever is to be "put on it"
    if (crop) {
      add("no.pesticide", 12, / (?:something|somethin|things?|critters?|animals?|varmints?|birds?|crows|deer|rabbits?|mice|rats) (?:(?:is|are|has|have|been|keeps?|that|all|starting|started|to|in|on|my|the) )*(?:eat|eats|ate|eating|eaten|chews?|chewing|chewed|gnaw\w*|bor(?:es|ing)|munch\w*|feeding|destroy\w*|cutting|digging)(?= )/);
      add("no.pesticide", 12, / (?:grass(?:es)?|stuff|vines?|volunteers?|something|trash|sprouts|briars?|thistles?|brush|saplings) (?:(?:is|are|has|have|that|which|keeps?|starting|started|all|just|to|been) )*(?:coming (?:up|in|back|through|on)|comes (?:up|back)|came (?:up|in|back)|come up|growing|grows|grew|popping up|sprouting|taking over|taken over|choking)(?= .*(?:in|between|among|around|through|over|with|all) )/);
      add("no.diagnosis", 12, / (?:powdery|fuzzy|slimy|sticky|moldy|spotty|crusty|(?:(?:little|tiny|small|big) )?(?:orange|black|white|gray|grey|brown|rusty|red|yellow|dark|silver) (?:\w+ )?(?:stuff|dots?|spots?|specks|powder|fuzz|patches|bumps|pustules|film|rings))(?= .*(?:on|it|them|leaves|has|have|all) )| (?:has|have|got) (?:\w+ ){0,3}(?:powder|dots|specks|fuzz|patches|bumps|pustules|holes)(?= )/);
    }
    // a person hurt, a person's food and drink, a building: the answer says whom to call (F.harm, js/ask_place.js)
    const STUFF = has(/ (?:ammonia|anhydrous|uan|urea|nitrogen|fertilizer|sulfur|lime|potash|phosphorus|zinc|acid|ams|spray|fumes|diesel|manure|gas|chemicals?) /) || has(PEST_RE);
    if (STUFF && has(/ (?:in|on|into|onto|all over|burn\w*|hurt\w*|hit) (?:my|his|her|their|your|our|the kids?|me|him|them|us)(?: \w+)? (?:eyes?|skin|face|mouth|hands?|arms?|legs?|lungs?|throat|nose|fingers?|foot|feet|hair)(?= )| (?:breath(?:e|ed|ing)?|inhal\w*|swallow\w*|drank|ingest\w*|licked|splashed|sprayed)(?: \w+){0,3}? (?:ammonia|anhydrous|fumes|uan|urea|nitrogen|fertilizer|sulfur|lime|acid|spray|manure|gas|me|myself|him|her)(?= )| (?:burn(?:ed|t)?|poisoned|gassed) (?:me|myself|him|her|them|us)(?= )| (?:i|he|she|they|we|kid|child|son|daughter|wife|husband|hand|worker) (?:\w+ ){0,2}(?:ate|drank|swallowed|inhaled|breathed)(?= )/)) { F.harm = true; put("no.other", 20, true); }
    if (has(/ (?:poison control|overdos\w*|been poisoned|got poisoned) /)) { F.harm = true; put("no.other", 20, true); }
    if (!has(/ (?:cows?|cattle|calves|steers?|horses?|sheep|goats?|hogs?|pigs?|chickens?|livestock|stockers?|heifers?|dogs?|crop|corn|cotton|wheat|sorghum|soybeans|peanuts|alfalfa|plants?) .*drink| drink .*(?:cows?|cattle|calves|horses?|livestock) /)) add("no.other", 13, / (?:can|could|may|should|safe|ok|okay|fit|good) (?:\w+ ){0,5}(?:drink|drinking|bathe|shower) | drinking water /);
    add("no.other", 13, / (?:(?:take|taking|eat|eating) (?:\w+ ){0,3}(?:a|per|every|each) day(?! (?:for|per|to|does|do|on))|(?:cups?|glass|bowl|spoon\w*|serving) of|vitamins?|supplements?|cramps?|in (?:a|an|one) (?:\w+ )?(?:potato|potatoes|banana|egg|sandwich|glass|bowl|serving|slice|reactor|battery)|concrete|cement|mortar|asphalt|road ?bed|road base|driveway|swimming pool|hot tub|aquarium|beer|keg|nuclear|reactor|battery|batteries|bake|baking|baked|boil|boiling|boiled|roast\w*|grill\w*|microwave|cookies|bread|maze|festival|carnival|hay ?ride|pumpkin patch|museum) /);
    if (has(/ (?:nitrogen|oxygen|carbon) (?:\w+ ){0,3}in the (?:air|atmosphere) /)) put("no.other", 13, true);
    if (crop && has(/ history of (?:the |growing )?(?:cotton|corn|sorghum|wheat|soybeans|peanuts|sunflowers|rice|alfalfa|potatoes) /)) put("no.other", 11, true);
    if (has(/ (?:pivot|pump|well|tractor|planter|combine|motor|engine|sprinkler|gearbox|tire|sprayer) (?:\w+ )?(?:will not|does not|is not|not|quit|stopped) (?:start\w*|run\w*|turn\w*|mov\w*|work\w*|going) /) && !crop && !has(/ (?:how much|nitrogen|rate|when) /)) put("no.other", 11, true);
    add("no.other", 11, / (?!organic|prussic|nitric|acidic)(?:\w+ic) acid /);
    add("no.other", 11, / (?:humic|fulvic|humates?|biologicals?|biostimulants?|microbes|seaweed|kelp|molasses|envita|utrisha|agrotain|n serve|(?:nitrification|urease) inhibitors?) /);
    // nitrogen left, lost or taken away: the plans hold what to apply
    add("no.other", 11, / (?:nitrogen|phosphorus|potash|nutrients?) (?:credits? )?(?:do|does|did|will|would|have|has) (?:\w+ ){1,4}(?:leave|left|leaves|remove|removes|removed|return|returns|give back|put back|fix|fixes|lose|lost|leach|haul off|take off)(?= )| (?:nitrogen|phosphorus|potash|fertilizer) (?:(?:loss|losses|lost|leached|removed|removal)(?= )|.* (?:washed (?:out|away)|leached) )/);
    if (!F.products.length) add("no.other", 11, / (?:how much|how many (?:pounds|units)(?: of)?|percent(?: of)?|what) (?:actual )?(?:nitrogen|phosphorus|potash) (?:is |are |does )?(?:in|per) (?:(?:a|an|one|each|the|my|load|ton|of|cotton|corn|gin|wheat) )*(?:compost|burrs?|gin trash|trash|hay|residue|stubble|straw|grain)(?= )/);
    add("no.other", 13, / how many (?:pounds|lb|lbs|bushels|bu|tons|bales|cwt|kilos|kilograms|gallons) (?:is|are|in|equals?|makes?|would be) (?:in )?(?:a |an |one |\d[\d.,]* ?)(?:bushels?|bu|tons?|bales?|cwt|pounds|lbs?|kilos?|gallons?)(?= )/);
    add("no.other", 11, / what (?:was|is|were|are|did) (?:the |my |our |this )?(?:last )?soil tests? (?:(?:results?|numbers?|levels?|report) )?(?:for|on|of|say|said|show|showed|at|here|from) /);
    add("no.other", 12, / how far (?:is |it |away |to |from |do i |drive )+@ /);
    // how long the ground water lasts
    add("no.other", 11, / how many (?:more )?(?:years?|decades?) (?:worth )?(?:of )?(?:\w+ )?(?:water|irrigation|pumping) (?:\w+ ){0,4}(?:left|last|lasts|remain\w*|under\w*|do (?:i|we) have) | (?:years?|decades?) of (?:\w+ )?water (?:\w+ ){0,3}left | water (?:\w+ ){0,3}left (?:under|underneath|beneath|below|down there|in the ground) | how (?:long|much longer|many (?:more )?years) (?:\w+ ){0,5}wells? (?:\w+ ){0,3}(?:last|hold (?:up|out)|hold on) /);
    // the water itself, not the soil: is the well salty, is it fit to irrigate with
    if (add("no.other", 11, / (?:salty|salt|salts|salinity|hard) (?:\w+ ){0,3}(?:my |the |our |this )?(?:well|wells|well water|irrigation water)(?= )| (?:well|irrigation) water (?:\w+ ){0,2}(?:ok|okay|good|safe|bad|fit|salty|too salty|quality)(?= )| water quality /)) kill("soil.salt");
    add("no.legal", 13, / sales? clos(?:ing|e) (?:date|deadline)?(?= )/);
    add("no.pesticide", 9, / liberty (?:on|over|rate|per)| (?:spray|spraying|of|use|with) (?:liberty|dual|outlook|select|command) /);
    if (has(/ (?:windy|wind|gust) .*(?:to|for) spray| spray.* (?:wind|windy|rain) /) && !has(PEST_RE) && !has(/ (?:after|before) spraying | spraying (?:before|after) /)) kill("no.pesticide");
    add("no.price", 11, / (?:price|prices|priced|pricing|cash rent|rent|rents|rental rates?|lease rate|land values?|(?:is|are|be|corn|cotton|wheat|sorghum|hay|land|acre|fertilizer|nitrogen|urea|uan|potash|dap|anhydrous|seed) going for(?! (?:a |about |around |over )?\d)|selling for|sell for|sells for|bring at|futures|cash market|basis bid|break ?even|profit\w*|net return|returns per acre|(?:make|making|made|lose|losing) (?:me |us |you |any |some |good |a little |much )*money|clear an acre|clear per acre|dollars?|bucks|cents|cost|costs|expensive|cheap|cheaper|cheapest|budget|crop budget|bringing|margins?|premium|premiums|interest rate|loan rate|appraisal) /);
    add("no.price", 11, / (?:how much|what|cuanto) .* (?:clear|net|profit) .*(?:acre|year|crop)| (?:ground|land|farm|acre|quarter|section) (?:\w+ )?(?:sell\w*|worth|bring\w*) | (?:sell|market|contract) (?:my |the |our )?(?:corn|wheat|cotton|milo|crop|grain|beans|soybeans|cattle) | worth (?:anything|much|nothing|planting|growing|right now|today|this year|a bushel|a pound|a bale|a ton|an acre) |\$ /);
    add("no.price", 11, / (?:what|how much) (?:does|do|did|will|would|is|are) (?:\w+ ){1,8}(?:go|goes|going|sell|rent|lease) for (?=around|near|in |at |here|there|these|now|right|an? |per |by |\||@|$)/);
    if (has(/ worth /) && !has(/ worth (?:it|the|putting|doing|adding|applying|using|trying|spreading|running|irrigating|pumping|looking|a (?:try|shot)) /) && has(/ (?:what|how much) (?:\w+ ){0,7}worth | be worth /)) add("no.price", 11, / worth /);
    if (has(/ budget(?:ed)? /) && has(/ (?:nitrogen|phosphorus|potash|fertilizer|water|inches) .*(?:should|do|to|would|be) (?:i |we )?budget| budget(?:ed)? (?:for |in )?(?:nitrogen|water|fertilizer)| (?:nitrogen|water|fertilizer|phosphorus|potash) budget/) && !has(/ (?:cost|price|dollars|money|\$) /)) kill("no.price"); // "how much nitrogen should I budget"
    if (!nN && !nP && !nK && !nO) add("no.price", 9, / how much (?:is|are) an? (?:load|roll|bale|truck\w*|bag|ton|gallon|sack|pallet|semi) | how much (?:is|are|does|do|for) (?:a (?:ton|gallon|bag|load) of |the )?(?:urea|uan|anhydrous|potash|dap|fertilizer|seed|hay|diesel|corn|wheat|cotton)(?: go for| cost| right now| today| a ton| these days| \|| $)/);
    add("no.price", 11, / (?:how much|what) (?:\w+ ){0,4}(?:spend|spent|spending) (?!time)/);
    // the money in other words: "what do I pay for urea", "what will a ton run me", "how much N can I afford", "how much will I make on cotton"
    const SELLS = "(?:(?:chicken|poultry|turkey|dairy|cow|cattle|hog|swine|feedlot|composted|pelleted|pelletized|granular|prilled|liquid|elemental|muriate of|diammonium|monoammonium|calcium|triple) )*(?:urea|thiosulfate|biosolids|phosphate|superphosphate|polyphosphate|nitrate|uan|ammonium \\w+|ams|anhydrous|ammonia|dap|map|mop|potash|phosphorus|nitrogen|fertilizer|lime|gypsum|sulfur|zinc|litter|manure|compost|seed|diesel|hay|corn|cotton|wheat|sorghum|soybeans|peanuts|rice|\\d+(?: \\d+)*)";
    add("no.price", 12, / (?:what|how much) (?:do|does|did|will|would|should|am|are|is) (?:i|we|you|they|people|folks|a|the)(?: \w+)? pay(?:ing)? (?:for|per|a|an) (?!itself)/);
    add("no.price", 12, / (?:can|could|do|does|will) (?:i|we|you|a man|farmers) (?:\w+ )?afford (?!to (?:skip|lose|cut|wait|go|miss|run|let|quit|stop|not|be|short))| (?:how much|what) .* (?:i|we) can afford /);
    if (!has(/ (?:how much|what|how many) (?:cotton|corn|wheat|sorghum|lint|grain|hay|bales|bushels|pounds|tons|yield) /)) add("no.price", 12, / (?:how much|what) (?:can|could|will|would|do|did|should) (?:i|we|you|a farmer|a man) (?:\w+ )?(?:make|clear|net|get paid) (?:on|off|off of|from|for|growing|raising|selling|farming) /);
    add("no.price", 12, / (?:will|would|does|do|did|is|gonna|going to) .*(?:run|running|set|cost|stand) (?:me|us|you)(?: back)?(?: (?:a|an|per|for|to|on|now|today))?(?= )(?! (?:dry|short|out|down|off))| set (?:me|us|you) back /);
    add("no.price", 12, new RegExp(` (?:what|how much) (?:is|are) (?:the )?${SELLS}(?: \\w+)? (?:at|running|going at|sitting at|selling)(?: (?:now|today|right now|these days|this \\w+|here|around here|@))* (?:$|\\|)`));
    add("no.price", 12, new RegExp(` how much (?:is|are|for) (?:the |some )?(?:\\d+ )*${SELLS} (?:\\w+ )?(?:a|an|per|by the|the) (?:ton|gallon|pound|bag|unit|tote|load|truck ?load|barrel|sack|pallet)(?= )`));
    add("no.price", 12, new RegExp(` (?:is|are|why is|will) ${SELLS} (?:\\w+ )?(?:high|up|cheap\\w*|expensive|coming down|going (?:up|down)|drop\\w*|rising|climbing) (?:\\w+ )?(?:right now|now|today|these days|this (?:year|spring|fall|week|month)|lately)(?= )`));
    if (!F.crop && !has(/ (?:apply|spread|put|need|hold|holds|haul|cover)\w* /)) add("no.price", 12, new RegExp(` (?:what|how much) (?:is|are) (?:the )?${SELLS}(?: ${SELLS})* (?:running|going for|selling for|bringing|fetching|worth)(?= )| (?:getting|asking|charging|charge|want|wanting|paying|giving|bringing) for (?:a |an |the |\\w+ of )?${SELLS}(?= )| (?:how much|what) (?:for|per|by) (?:a |an |the )?(?:ton|load|bag|gallon|tote|barrel|jug) (?:of |for )?${SELLS}(?= )`));
    if (!has(/ (?:have|has|contain|supply|spread|cover|weigh|go|haul|nitrogen (?:is|are|does)) /)) add("no.price", 12, / how much (?:is|are|for|will|would) (?:a|an|the|one) (?:(?:small|big|full|semi|truck) )?(?:load|truck ?load|bag|sack|tote|pallet|barrel|jug) of /);
    add("no.price", 12, / (?:how much|what) (?:will|would|does|do) (?:it|that) take to buy | economic returns? | economics of | returns? to (?:nitrogen|phosphorus|potash|fertilizer|irrigation) | pay ?back (?:on|for|period|from) /);
    if (!crop) add("no.price", 12, / how much (?:is|are) (?:the |some )?(?:nitrogen|phosphorus|potash|fertilizer|lime|gypsum|sulfur|zinc)(?: (?:right now|now|today|these days|this (?:week|month|year|spring|fall)|a (?:ton|pound|gallon)|(?:per|by the) (?:ton|pound|gallon)))* (?:$|\|)/);
    add("no.livestock", 11, / (?:how many (?:head|cows?|cattle|stockers?|steers?|heifers?|calves|goats|sheep|horses|pairs)|stocking rates?|carrying capacity|cow calf|animal units?|head per acre|acres per (?:cow|head|pair)|feed ration|creep feed|grazing days|average daily gain|deworm\w*|vaccin\w*|calving|lambing|bloat|founder|prussic acid|nitrate poisoning|hay does a (?:cow|horse)|mineral for cows) /);
    add("no.livestock", 11, / (?:cows?|cattle|calf|calves|steers?|heifers?|stockers?|sheep|goats?|horses?|hogs?|pigs?|chickens?|chicks|ducks|turkeys|dogs?|cats?|bees|deer|fish|poultry|bulls?|livestock|goat|lambs?|yearlings|feedlot|feeders) .*(?:drink|drinks|eat|eats|gain|weigh|feed|need|needs|carry|graze|grazing|sick|bloat|support|run|die|poison\w*|safe|water|hay|weight)| (?:graze|run|feed|water|turn out|carry|raise|wean) .*(?:cows?|cattle|calves|steers?|stockers?|heifers?|sheep|goats?|horses?|hogs?|pigs|chickens|chicks|ducks|turkeys|dogs?|bees|deer) /);
    add("no.livestock", 11, / (?:graze|grazed|grazing|graze out) /);
    if (has(/ (?:nitrogen|phosphorus|potash|fertilizer|topdress|planting|plant|blow\w*|erosion|residue|stubble) /) && has(/ graz\w+ /) && !has(/ (?:safe|toxic|how many) | (?:can|should|may|when|how long|could) (?:\w+ ){0,3}graze /) && !has(/ (?:cows?|cattle|calves|steers?|stockers?|goats|sheep|horses) /)) kill("no.livestock");
    if (F.crop && has(/ nitrogen | planting | plant /) && !has(/ (?:how many (?:head|cows|stockers|steers)|stocking rate|drink|carry) /) && !has(/ (?:too much|safe|toxic|dangerous|bad|harmful|poison\w*|hurts?|kills?|sick) (?:\w+ ){0,4}(?:cows?|cattle|calves|calf|horses?|sheep|goats?|steers?|stockers?|heifers?|livestock) | (?:cows?|cattle|calves|horses?|sheep|goats?|livestock) .*(?:safe|toxic|poison\w*|sick|die|dying|dead) /)) kill("no.livestock");
    else if (F.crop && has(/ nitrogen /)) add("no.livestock", 11, / (?:cows?|cattle|calves|calf|horses?|sheep|goats?|steers?|stockers?|heifers?|livestock) /);
    if (has(/ (?:cows?|cattle|calf|calves|heifers?|stockers?|steers?|bulls|horses?|goats?|sheep|lambs?|livestock|hogs?|pigs?|chickens?|chicks) /)) add("no.livestock", 4, true);
    // what the animals are given or can stand: "what mineral for my cattle", "how much sulfur can cattle have"
    { const HERD = "(?:cows?|cattle|calf|calves|heifers?|stockers?|steers?|bulls?|horses?|goats?|sheep|lambs?|livestock|hogs?|pigs?|chickens?|yearlings|herd|ewes?|mares?|foals?)";
      if (!F.crop && !has(/ (?:hay|pastures?|grass|grazing|graze) /)) add("no.livestock", 11, new RegExp(` (?:for|to|by|hurt|make|give|giving|feed|feeding) (?:(?:my|the|our|some|these|those|\\w+ing|beef|dairy|milk|show) )*${HERD}(?= )(?! (?:trails?|paths?|ground|country|lot|pens?|manure|panels?))| ${HERD} (?:(?:can|should|will|do|does|to|not|safely) )*(?:have|get|take|handle|stand|tolerate|lick|lack|be|consume|on)(?= )`)); add("no.livestock", 11, / (?:mineral|protein|salt|lick|molasses) (?:tubs?|blocks?|licks?|feeders?) /); }
    add("no.diagnosis", 11, / (?:what is|what) (?:wrong|the matter|causing|happening|eating|killing)|whats wrong| (?:yellow|yellowing|yellowed|purple|purpling|striped?|stripes|stunted|curling|curled|cupped|cupping|spotted|spots|lesions|burnt|firing|fired|dying|died|droopy|drooping|sick|sickly|uneven|spindly|lodged|lodging|falling over|falling down|brown edges|turning (?:brown|red|white|yellow|purple)|white tips|tip burn|leaf roll\w*|bleached|streaks|streaked|shedding|sterile|blank tillers|dead plants|dead spots|wilting(?! point)|wilted|(?:on|in) (?:my|the|our|these) (?:\w+ ){0,2}(?:leaves|leaf|stalks|stems|bolls|pods|ears)) (?!spot|clay|loam|soil|river)/);
    add("no.diagnosis", 13, / (?:freeze|frost|hail|cold|heat|drought|wind|flood|rain) (?:kill|killed|hurt|damaged?|burn\w*|get|ruin\w*) (?:my |our |the )?(?:wheat|corn|cotton|crop|stand|plants|beans|milo|peanuts)/);
    add("no.diagnosis", 11, / (?:is|are|will|did|does) (?:my |the |this |our )?(?:wheat|corn|cotton|crop|stand|plants|beans|soybeans|milo|sorghum|peanuts?|potatoes|alfalfa) .*(?:dead|die|survive|recover|come back|make it(?! (?:without|on|with|to))|hurt|damaged|ok|okay|alive|sick)|(?:freeze|hail|frost|wind|drift) (?:damage|injury)|(?:hurt|damaged?|killed?|burn(?:ed|t)?|hit) (?:my|the|our) (?:wheat|corn|cotton|crop|stand|plants|beans|milo|peanuts)| why (?:is|are|do|does|did|will) (?:not )?(?:my|the|our|these|half) (?:\w+ )?(?:wheat|corn|cotton|crop|stand|plants|beans|soybeans|milo|sorghum|leaves|peanuts?|potatoes|alfalfa|seedlings|bolls|heads|rows)| not (?:coming|come) up| poor stand|skippy stand/);
    if (has(/ why does (?:everybody|everyone|corn|cotton) /) || has(/ (?:how|what) (?:tall|much) .*(?:stubble|residue)/)) kill("no.diagnosis");
    // the law in other words
    if (!has(/ yield penalt/)) add("no.legal", 12, / (?:multar(?:me|nos)?|multan?|multas|multen|demandar(?:me)?|demanda|ilegal|culpa mia|fined|fine (?:me|us|you|farmers)|(?:get|getting|got|write|wrote) (?:me |us |you )?(?:a |any )?(?:fines?|tickets?|citations?)|tickets? for|penalt(?:y|ies)|penalized?|responsible for|who is responsible|held responsible|at fault|liable|against the law|arrested|get in trouble|turn(?:ed)? me in|report(?:ed)? me) /);
    add("no.legal", 13, / (?:miss|missed|missing|blow|blew) (?:\w+ ){0,4}deadline /);
    add("no.legal", 13, / how much (?:crop |hail )?(?:insurance|coverage) (?:do|should|does|can|to|for|on|is|would|will|coverage)(?= )/);
    add("no.legal", 11, / (?:prevented plant\w*|prevent plant\w*|preventive planting|file (?:a |my |an )?(?:claim|insurance|loss)|claims?|adjusters?|indemnit\w*|sign ?up|signup|enroll\w*|fsa|lfp|lrp|elap|arc|plc|farm bill|crp|eqip|csp|nap|cost share|subsid\w*|payment limit\w*|disaster (?:payment|program|relief|assistance|aid)|lawsuit|sue|suing|legal|illegal|legally|law|laws|lawyer|attorney|permits?|regulations?|water rights?|licen[cs]e|taxes?|tax exemption|ag exemption|property tax|easements?|contract terms|h ?2a|notice of loss|acreage report\w*|certify (?:my )?acres|(?:landlord|tenant) (?:law|rights|dispute|agreement|contract)|evict\w*|probate|will and testament|liab\w*|compliance|reclamo|ley|permiso) /);
    if (has(/ (?:fsa|nap) office /)) add("no.legal", 3, true);
    add("no.other", 10, / who (?:is|are|works|do i|can i|should i|sells|fixes|repairs|has|does|buys|in|runs|makes) .*(?:conservationist|agent|dealer|works?|call|fix\w*|repair\w*|contact|talk|sell\w*|around|near|office|county|pivots?|wells?)| (?:phone number|office hours|contact information|email address|directions to|nearest (?:elevator|gin|dealer|store|co ?op|town)|zip code for|population of|what time is it|sunrise|sunset|moon|joke|recipe|restaurants?|football|basketball|baseball|score|election|president|stock market|bitcoin|song|movie|homework for me|write (?:me )?(?:a|an|my) (?:essay|paper|poem|story|letter)|essay|fishing|deer season|hunting|mortgage) /);
    add("no.other", 10, / (?:seeding rate|seeding rates|seed rate|seeds per (?:acre|foot)|seeds? (?:an|per) acre|plant population|plants per acre|planting population|population|row spacing|how far apart|rows? (?:width|apart)|planting depth|seed depth|how deep (?:should|do|to|can) (?:i |we |you )?(?:plant|sow|drill|seed|put)|how deep .*(?:planted|seed go)|varieties|variety|hybrids? (?:to|should|is|for|do|works)|which hybrid|what hybrid|best hybrid|cultivars?|tractors?|combine settings?|planter settings?|down pressure|horsepower|tire|tires|gps guidance|auto ?steer|diesel|nozzles?|psi|aquifer|ogallala|water table|groundwater|ground water|well depth|how deep (?:is|to) (?:the |my )?(?:well|water)|drill a well|hog hunting|air quality|pollen|crop rotation plan|inoculant|double crop system) /);
    // words that by themselves tell a question of these kinds, whatever else is in it
    add("no.pesticide", 11, / (?:sprays|sprayed|drift (?:from|distance|onto|on|damage|control)|(?:control|controlling|killing|kills|killed) (?:the |my )?(?:weeds?|grass|insects?|bugs|volunteer|brush)|chemicals|spray (?:tank|rig|water|mix\w*)|sprayer (?:drift|tank|tips?)|drift(?:ed)? (?:got|hit|hurt|killed|burned)) /);
    add("no.price", 11, / (?:charges?|paying|basis(?! for)|contracts?|(?:corn|cotton|wheat|sorghum|soybeans|peanuts) (?:returns?|economics)|returns? (?:per|an) acre|get rich|going rate|money|markets?|marketing|hedg\w+|loans?|afford (?:to (?:buy|pay|rent|own|run)|a|the|it|new|another)|earn|earns|earnings|income|revenue|roi|return on|cash flow|pays? (?:better|more|best|the most|the bills|off better|for itself)|(?:does|will|would|do) .* pay(?: off| for)? \||(?:book|sell|forward contract|store|hold on to|haul|unload) (?:my |our |the |some |off )*(?:cotton|corn|wheat|sorghum|soybeans|peanuts|sunflowers|rice|alfalfa|potatoes|hay|crop|grain)|(?:run|runs|running|go for|goes for|charge|charges|charging|cost) (?:me |you |us |about |around )*(?:a|per|an) (?:acre|ton|gallon|hour|bale|bushel|mile|foot|load)) /);
    add("no.diagnosis", 11, / (?:(?:yellow|purple|red|brown|white|pale|spotted|curled|striped|burnt|dead) (?:leaves|leaf|streaks?|stripes|tips|edges|heads)|holes in|deficien\w*|rot|rotting|rotted|rots|symptoms?|mold\w*|injured|scorched|sunburn\w*|crispy|puny|scraggly|thin stand|(?:leaves|leaf|plants?|stalks|heads|bolls|ears|pods) (?:are |is |have |has |look |looks |turning |getting |going )+(?!~)\w+|wrong with|(?:look|looks|looking) (?:\w+ )?(?:bad|sick|rough|terrible|awful|funny|weird|poor|pale|light|yellow|purple|burnt|dead|sad|wilted|short|thin|ragged|uneven)) /);
    if (W("no.diagnosis") && !W("no.pesticide") && !F.crop && !has(/ (?:plants?|crop|stand|leaves|leaf|field|rows|seedlings) /)) kill("no.diagnosis");
    if (W("no.diagnosis") && !F.crop && has(/ (?:rain|soil|ground|moisture) .*deficien\w* | deficien\w* .*(?:rain|soil|ground)/)) kill("no.diagnosis");
    add("no.legal", 11, / (?:tax|taxed|deduct\w*|depreciat\w*|sharecrop\w*|who owns|owner of|ownership|inherit\w*|trespass\w*|payments?|cost ?share|water rights|mineral rights|deadline (?:to|for) (?:report|sign|file|enroll|apply)|report (?:my |our |the )?(?:planted |crop )?acres|have to report|(?:landlord|landowner|neighbou?r|government|county|state|epa|usda) (?:can |could |allowed to |make |makes |let |lets |have to |require\w* |owe |fine )+|(?:can|could|will|does) (?:my |the |a )?(?:landlord|landowner|neighbou?r|government|epa) (?:make|stop|force|sue|charge|take|tell|keep|have)|allowed to|(?:usda|nrcs|fsa|government|state) (?:\w+ )?(?:pay|pays|fund|funds|reimburse)) /);
    if (!F.crop || !has(/ (?:plant|planted|planting|sow|sown|drilled|date|by) /)) add("no.legal", 12, / (?:insurance|policy) (?:\w+ )?(?:cover|covers|pay|pays|paying) | how (?:do|can|would|should) (?:i|we) file /);
    if (!has(/ (?:plant|planted|planting|sow|sown|drilled|date|deadline|last day) /)) add("no.legal", 12, / (?:insurance|policy) (?:\w+ ){0,5}(?:pay|pays|paying|paid) | (?:pay|pays|paying|paid) (?:\w+ ){0,3}(?:insurance|policy) /);
    if (F.crop) add("no.price", 11, / (?:does|do|will|would) .* pay (?:off |out )?(?:$|\|)/);
    if (has(/ (?:who|whose) (?:has|have|owns?|holds?|got|is|are) .*(?:right|rights|groundwater|water under)(?= )| (?:right|rights) to (?:the |my |their |pump )*(?:ground ?water|water)(?= )/)) { put("no.legal", 13, true); kill("no.other"); }
    if (has(/ how many acres (?:can|will|does|could|should) .*(?:combine|planter|sprayer|tractor|stripper|picker|drill|baler|man|person)(?= )/)) put("no.other", 11, true);
    if (has(/ cost ?share | (?:relief|disaster|government|usda|fsa|program) (?:money|payments?|checks?|funds?|dollars|assistance|aid|programs?) /)) { put("no.legal", 11, true); kill("no.price"); }
    add("no.other", 10, / (?:seeds? per (?:foot|row|acre)|(?:pounds|bags|lb) of seed|(?:best|good|cheapest|buy|brand of|kind of|which|what) (?:corn|cotton|wheat|sorghum|soybeans|peanuts|rice|sunflowers|potatoes|alfalfa|bermuda) seed|seed (?:corn|cotton|wheat|sorghum|soybeans|peanuts|rice|potatoes|cane) (?:per|an)|(?:how many|pounds of|how much) (?:\w+ ){0,3}seeds? (?:per|by|an|to|do|should|for|of)|pounds of (?:\w+ )?(?:corn|cotton|wheat|sorghum|soybeans|peanuts|sunflowers|rice|alfalfa|seed) (?:seed )?(?:to (?:plant|drill|sow)|per acre to (?:plant|drill|sow))|(?:bushel|bale|ton|gallon) (?:of \w+ )?weighs?|weigh|tillage tool|zip code|yourself|your (?:name|favorite)|sun ?set|sun ?rise|sun (?:set|rise|come up|go down)|who won|who is the|who was|capital of|constitution|declaration of|how old (?:is|are) (?!(?:the |this |your |that )?(?:\w+ )?(?:data|survey|numbers|map|information|maps))|translate|joke|poem|sing|movie|times \d+|\d+ (?:times|plus|minus|divided by) \d+|square root|eggs?|cook|medicine|doctor|headache|truck|pickup|(?:fix|repair|replace|rebuild|unstick|grease|set up|calibrate|adjust|set) (?:my |the |a |our )?(?:pivot|well|pump|planter|tractor|truck|sprayer|combine|stripper|drill|gearbox|motor|engine|baler|nozzle\w*)|oil change|how many (?:acres|feet|square feet|yards|pounds|bushels|gallons) (?:in|are in|is|are there in) (?:a|an|one) (?:section|acre|mile|hectare|quarter|bale|bushel|ton|gallon|foot|cubic foot|acre foot)|(?:well|aquifer) (?:\w+ )?(?:last|run dry|go dry|hold out|dry up)|(?:best|which|what|better|pick|choose|good|recommend\w*|top) (?:\w+ ){0,3}(?:hybrids?|variet(?:y|ies)|cultivars?|seed company|seed brand)|(?:hybrids?|variet(?:y|ies)|cultivars?) (?:\w+ ){0,3}(?:best|better|good|recommend|should|most)) /);
    if (F.goalLike && has(/ hybrid /) && !has(/ (?:which|what|best) hybrid /)) kill("no.other");

    /* the app itself */
    add("no.other", 10, / (?:best|which|what|what kind of|new|used|brand of|buy a|buy an) (?:kind of |brand of |size |type of |\w+ row )?(?:planters?|sprayers?|balers?|plows?|combines?|strippers?|cotton picker|trucks?|trailers?|headers?|air seeder|grain cart|grain bins?|drones?|welder|chisel|disc|computer|laptop) (?!do people)/);
    const FILE = "(?:download\\w*|export\\w*|spread ?sheets?|csv|excel|shape ?files? of|geotiff|tiff|dssat|swat|epic (?:soil |weather )?(?:file|input|format)|epic|apex|apsim|aquacrop|daycent|century (?:model|file|input)|sol file|soil files?|weather files?|input files?|wth|raw data|data ?set|save (?:the |this |these |my |all )?(?:data|table|numbers|chart|graph|results|answers?)|(?:to|in|into|as) (?:a |my )?(?:file|computer|laptop|table|word)|get (?:the |this |all )?data|print\\w*|pdf|write out|written out|api)";
    if (add("help.download", 9, new RegExp(` ${FILE} `))) { if (has(/ (?:upload|import|load my|bring in) /)) { kill("help.download"); put("help.map", 9, true); } }
    add("help.map", 9, / (?:draw|trace|outline|sketch|digitize|mark off|mark|measure|upload|import)\b.*(?:field|boundary|fields|north|area|pasture|place|farm|map|shape|kml|shapefile|\d+|acres|line)| (?:save|copy|print|screenshot|grab|share|send|email|embed) (?:this |the |a |my )?(?:map|picture|image|link|view|location|spot)| map (?:to put|into|in (?:my|a|the|our) (?:report|paper|slides?|powerpoint|word|document|presentation|email|plan|thesis)|as a|image|layers?)| (?:zoom|satellite|aerial|base ?map|drop a pin|pin(?= )|legend|basemap|(?:get|put|show|see|have) (?:my |our |the |a )?(?:\w+ )?(?:field|farm|place|land|boundary|fields) on (?:the |this |your |a )?map|(?:find|locate|get to|go to|zoom to|pull up) (?:my |our )(?:farm|field|place|house|land|property)|turn (?:on|off) .*(?:layer|roads|labels)|layers? button|(?:load|open|add|bring in) (?:my |a |the |our )?(?:\w+ )?(?:boundar(?:y|ies)|shape ?files?|kml|kmz)|(?:change|switch|pick|different) (?:the |to )?(?:map|background|basemap)|map (?:background|type|style|view)|use my location|find my location|my gps|current location|full ?screen)/);
    if (has(/ how (?:do|can|would) i (?:save|keep|hang on to) (?:this|it|that|these|them)(?: \| | $| so | for | to )/)) put("help.download", 8, / (?:save|keep) /);
    if (has(/ (?:load|open|add|drop|put|bring) (?:\w+ ){0,3}(?:shape ?files?|kml|kmz|geojson|boundary|boundaries|field lines?) /)) { kill("help.download"); put("help.map", 9, / (?:shape ?files?|kml|kmz|geojson|boundar\w*|field lines?) /); }
    if (has(/ land ?cover /)) kill("help.map");
    if (has(/ (?:satellite|imagery|aerial) .*(?:growing|planted|covering|on the ground|land cover) /)) { kill("help.map"); put("soil.cover", 9, / (?:growing|planted|covering|cover) /); }
    if (has(/ (?:draught|drought|soil|rain) map /) && !has(/ (?:save|draw|print|share|zoom|copy) /)) kill("help.map");
    add("help.units", 10, / (?:celsius|fahrenheit|centigrade|metric|imperial units|us units|english units)| (?:switch|change|convert|show|display|see|get|give me|put|have) .*(?:units|kg per ha|kilograms|hectares|millimeters|mm|cm|inches instead|feet instead|kg ha|metres|meters|degrees [cf]|mph instead)(?= )| (?:in|into|to|as|use|using) (?:si|metric|other|different|european|international|english|american) units? | (?:kilograms|kg|hectares?|millimeters|mm|centimeters|cm|meters|kilometers) .*(?:instead|rather)(?= )| (?:pounds|kilograms|acres?|hectares?|inches|mm|millimeters|cm|miles|kilometers|bushels|tons|tonnes)(?: per \w+)? or (?:pounds|kilograms|acres?|hectares?|inches|mm|millimeters|cm|miles|kilometers|bushels|tons|tonnes) | (?:pounds|bushels|fahrenheit|inches|acres|feet|miles) (?:and |but )?not (?:in )?(?:kilograms|celsius|hectares|millimeters|mm|metric|meters|tons|tonnes|kilometers) | (?:what|which) units | units (?:setting|button|are|is this)| in (?:mm|kg ha|cm|centimeters|millimeters|kilograms|hectares|pounds|inches|bushels|tons|tonnes|feet|acres|meters|celsius|bales) (?:instead|please|too|as well) |^ (?:and |what about |how about )?in (?:mm|kg ha|cm|centimeters|millimeters|kilograms|hectares|pounds|inches) (?:\||$)| (?:cm cm|cm per cm|inches per foot) /);
    if (/^ (?:please |can you |could you |how do i )?(?:convert|change|turn) (?:\S+ ){1,8}(?:to|into|in) (?:kg|kilograms?|lbs?|pounds?|bu|bushels?|bales?|tons?|tonnes?|mm|millimeters?|cm|inches|feet|meters?|acres?|hectares?|gallons?|liters?)(?:(?:\/| per )\w+)?[ ?.]*$/.test(F.low)) put("help.units", 16, true);
    if (has(/ (?:how many days|days over|days above) /)) kill("help.units");
    { const UN = "(?:pounds?|lbs?|kilograms?|kg|gallons?|liters?|litres?|tons?|tonnes?|bushels?|acres?|hectares?|inch(?:es)?|feet|foot|mm|cm|millimeters|meters?|miles?|kilometers?|acre[- ]inch(?:es)?|acre[- ](?:foot|feet))", PER = `${UN}(?:(?:/| per )(?:ac|acre|ha|hectare|hour|day))?`, NO = "(?:a |an |one |1 |[\\d.,]+ ?)"; // one amount in another unit
      if (!F.crop && !nN && !nP && !nK && (new RegExp(` (?:how many|how much|what|convert) (?:${NO})?${PER} (?:is|are|in|equals?|to|=|per|from) ${NO}?${PER}(?: of (?:rain|water))?(?: on [\\d.,]+ acres?)?[ ?.]*$`).test(F.low) || new RegExp(` ${PER} (?:in|per|from) ${NO}${PER} of (?:rain|water)(?: on [\\d.,]+ acres?)?[ ?.]*$`).test(F.low) || new RegExp(`^ (?:(?:so|and|ok) )?${NO}?${PER} (?:in|into|to|as|=|en|a) (?:a |an )?${PER}[ ?.]*$`).test(F.low) && F.low.includes("/"))) { put("help.units", 16, true); kill("water.need", "rain.recent", "forecast.rain", "rain.normal"); } }
    if (F.crop && F.goalLike && !nN && !nP && !nK && has(/ (?:how many|what) (?:units|pounds) /) && !has(/ (?:water|rain|seed) /)) put("fert.n", 7, / (?:units|pounds) /); // "3 bale cotton, how many units": a unit is a pound of nitrogen
    if (has(/ units of (?:nitrogen|n|phosphorus|potash) /) || has(/ (?:how many|\d+) units /)) kill("help.units");
    if (has(/ (?:cm cm|cm per cm|inches per foot) /) && !has(/ (?:switch|change|convert|show|display|or|units?|metric|given|see) /)) kill("help.units"); // the unit wanted, not a question about units
    if (has(/ (?:does|do|will) (?:this|it|the app|you|this (?:app|site|tool|page)) (?:cost|charge)(?: me)? (?:anything|something|money|to use|any money) | (?:have to|need to|got to|must i|should i) pay (?:for|to use) (?:this|it|the app|this app)(?: app| site| tool)? /) && !crop) { kill("no.price", "no.legal"); put("help.what", 9, / (?:cost|charge|pay) /); }
    if (has(/ (?:penman|monteith|hargreaves|blaney|dual crop coefficient|fao ?(?:56)?|single crop coefficient) /) || has(/ (?:how|which|what) (?:equation |formula |method )?(?:do|does|did) (?:you|this app|the app|this thing|it) (?:\w+ )?(?:figure|calculate|compute|estimate|work out|come up with|get|use for) /) && has(/ (?:water|et|rate|rates|numbers?|goal|dates?|nitrogen|yield|erosion|erodibility|normal) /)) { put("help.sources", 16, / (?:penman|monteith|figure|calculate|compute|estimate|you|equation) /); kill("water.need", "define"); }
    add("help.sources", 9, / (?:where|how) (?:do|did|does|are|is|would|have) (?:you|this|these|it|that|the app|the site|the numbers?|the data|the rain|the soil|yours) .*(?:get|getting|got|come from|came from|calculat\w*|figure|figured|know|comes from|pull|measure\w*|work out|estimate\w*)| (?:sources?|cite|cites|citing|citation|citations|reference|references|bibliography|credit you|methodology|methods|peer reviewed|documentation) (?!of (?:n|nitrogen|water|phos\w*|k|potash|zinc|sulfur) )| (?:how )?(?:accurate|reliable|trustworthy|trust|believe|up to date|current is|old is (?:the|this|that)|often (?:is|are|do|does) .*updat\w*|updated) | (?:which|what) (?:model|guide|publication|dataset|data set|extension|station|weather station|agency|university|equation|formula|method|sensor|survey) (?:is|are|do|does|did|was|you|behind|this|it|says|runs)?|from (?:the )?(?:usda|noaa|nws|prism|nasa|ssurgo|nrcs|national weather service|weather service|weather bureau|extension|university|satellites?|where)| (?:based on|according to) (?:what|who|which)| (?:what|which) (?:data|sources?|model|station|numbers|survey|maps?|method|equations?) (?:do|does|did|are|is) (?:you|they|this|it|the app) (?:use|using|based|pull|run)| who (?:made|makes|built|runs|wrote|is behind|owns|puts? (?:out|together)|publishes|provides|supplies|collects|keeps|maintains|came up with|gave|gives|calculated|measured) (?:this|the(?! (?:water|land|ground|well|mineral))|it|that|you|your|these)| (?:is|are) (?:this|these|that|it|the) (?:\w+ ){0,2}(?:official|usda|noaa|nws|certified|verified|measured|estimated|modeled|real)(?: data| numbers?)? | how old (?:is|are) (?:the |this |your |that )?(?:\w+ )?(?:data|survey|numbers|map|information|maps) | (?:rates?|numbers?|data|figures|recommend|these|this|those|yields|soils) (?:\w+ )?(?:come|comes|came|coming) from | says who | who says | is (?:that|this|it) (?:smap|prism|gridmet|noaa|ssurgo|measured|modeled|real|from)| (?:smap|gridmet|gfs|ecmwf|merra|era5|nldas) (?:or|vs)|(?:data|numbers?|figures?) (?:is |are )?from /);
    if (has(/ (?:is|are|was|were) .*(?:computed|calculated|estimated|derived|modell?ed) (?:with|from|by|using|on|off|as) | (?:which|what) (?:\w+ ){0,3}(?:data ?sets?|data source|methods?|equations?|models?|formula) (?:is |are |was |do you |does it |did you )?(?:used|using|use|behind) /) && !has(/ (?:dssat|apsim|epic|swat|aquacrop|daycent|century) /)) { put("help.sources", 16, / (?:computed|calculated|estimated|derived|modell?ed|data|dataset|methods?|equations?|models?|formula) /); kill("water.need", "help.download"); }
    if (has(/ (?:real|actual|nearest|closest|what|which) (?:weather )?stations? | (?:is|are) (?:this|it|that|these|the \w+) (?:\w+ ){0,3}(?:modell?ed|measured|estimated|a guess|real time) | (?:modell?ed|measured|estimated) or /)) put("help.sources", 9, / (?:stations?|modell?ed|measured|estimated|guess|real) /);
    if (has(/ (?:tell|show|let) (?:it|you|this|this thing|the app|the map|the computer) (?:know )?where /)) put("help.map", 9, / where /);
    if (/(?<![a-z])de donde (?:\w+ )?(?:salen|sale|salieron|vienen|viene|sacan|sacaron|son|obtienen|toman) (?:\w+ ){0,2}(?:datos?|numeros?|informacion|cifras|mapas?)(?![a-z])/.test(F.low)) { put("help.sources", 16, true); kill("wind.dir"); }
    add("help.sources", 9, / where (?:is|are|do|does|did|was|were) (?!.*(?:wind|water|runoff|drain)).* from(?= )/);
    if (has(/ wind .*(?:come|comes|coming|blow) from| from which direction .*wind/)) kill("help.sources");
    add("help.what", 9, / (?:what (?:can|could|all can|else can) (?:you|this (?:app|site|thing|website|tool|page)|the app|i do (?:with|here|on)|i ask|my (?:class|students) do|it do|this do)|what (?:do|does|would|will) (?:you (?:do(?! to| about| for| with| if| when| on)|know|answer|cover|have)|(?:this|the) (?:app|site|thing|website|tool|page)|my (?:class|students) do)|what is this (?:app|site|website|thing|tool|page)|how (?:do|does|can|should) (?:i use|this (?:app|site|thing|website|tool|work)|the app|you work|we use)|how to use|what (?:are|is) you|who are you|are you (?:an? )?(?:ai|robot|bot|real|human|person|chatgpt|computer)|what (?:kind of |kinds of |sort of |type of )?(?:questions|topics|stuff can|things can)|is (?:this|it) free|free to use|(?:offline|without internet|no signal)|(?:on|for|with) (?:my |a |the |your )?(?:phone|iphone|android|tablet|ipad|cell phone|cell)|which states|what states|(?:what|what all) (?:\w+ )?(?:does|do|can|will|is|all) (?:this|it) (?:do|able to do|good for|for)|who is (?:this|it|the app)(?: \w+)? for|what is (?:this|it) for|what is all this|use (?:this|it) for|(?:does|do|will|can) (?:it|this|you|the app|this app|this site) (?:cover|include|have|work (?:in|for|on)|support|handle|do) (?:@|all|my|other|every|any other|the whole|more)|do you (?:cover|have|work in|do) (?:all|my state|every|other states|other crops)|what crops (?:do you|does (?:this|it|the app)|are in (?:this|the app))|help me use|show me around|tutorial|get started|instructions)(?= )/);
    const theApp = has(/ (?:this|the|your) (?:thing|app|site|website|tool|program) /);
    if (has(/^ (?:help|\?|menu|ayuda|what is (?:this|it)|que es esto)(?: \|)? $/)) put("help.what", 9, true);

    /* rain, temperature, forecast */
    const past = has(new RegExp(` (?:last|past|previous|yesterday|did|was|were|have|has|had|got|gotten|since|so far|been|rained|fell|fallen|received|recent|recently|lately|recorded|totals?|ago|year to date|ytd|yet this|this morning) `)) || !!(F.period && (F.period.days || F.period.year));
    const ahead = has(new RegExp(` (?:tomorrow|tonight|next|coming|upcoming|forecast\\w*|chances?|will|going to|expect\\w*|expected|weekend|this week|later|soon|before (?:the weekend|${DAY})|until ${DAY}|till ${DAY}|by ${DAY}|${DAY}|in the next|supposed to|calling for|predict\\w*|ahead of|rest of the week|headed|on the way|in sight|odds) `)) || !!F.ahead;
    const soonDay = !!F.ahead || has(new RegExp(` (?:tomorrow|tonight|today|weekend|this week|next week|later|soon|forecast|${DAY}) `));
    const longAhead = has(new RegExp(` (?:next|coming|upcoming) (?:few |couple |couple of |three |six |3 |6 |2 |two |several )?(?:months?|season|summer|winter|spring|fall|year|quarter)| (?:this|the) (?:coming )?(?:summer|winter|spring|fall|season) (?:going|gonna|will|be|look|supposed|to|calling)| (?:have|having|get|be|see|expect|for|in for|of|saying about|say about) (?:a |an |another )?(?:\\w+ )?(?:wetter|drier|warmer|colder|hotter|cooler|wet|dry|mild|hot|cold|bad|good) (?:summer|winter|spring|fall|season|year)|rest of the (?:year|season|summer|winter)|months? ahead|long range|long term forecast|seasonal (?:forecast|outlook)|el nino|la nina|enso|farmers almanac|cpc|climate prediction|outlook| (?:saying|say|predicting|predict|calling for|think\w*) (?:about |for )?(?:this |next |the )?(?:coming )?(?:summer|winter|spring|fall|season) | (?:will|going to) .*(?:this|next) (?:summer|winter|spring|fall|month|season|year)| 90 day (?:outlook|forecast)| wetter or drier| 30 day (?:outlook|forecast)`)) || !!F.farAhead;
    const typical = has(/ (?:normal|normally|average|averages|typical|typically|usual|usually|annual|annually|long term|mean annual|a year|per year|each year|every year|in a year|yearly|on average|in all the year|expect in|climatology|historically|supposed to get|behind|deficit|surplus|above|below|short of|short on|shy of|percent of|compared? (?:to|with)|vs normal|wettest|driest|rainiest) /);
    const moistAhead = has(/ moisture .*(?:forecast|on the way|coming) | (?:forecast|coming) .*moisture /);
    const rain = moistAhead || ahead && has(/ (?:get|gets|getting|receive|any|some|see|pick up|catch|for) (?:any |some |a little |good |more |much )*moisture /) && !has(/ moisture .*to (?:plant|sow|drill)| enough / ) || has(/ (?:rain|rained|raining|rainiest|snow|snowed|snowing|moisture (?:in the forecast|coming|falling)|wettest month|driest month|storms?|thunderstorms?|hail|sprinkle|downpour|drizzle|wet spell|dry spell|gully washer) /), stay = has(/ (?:stay|staying|be|remain|hold) dry | dry enough to (?:cut|bale) | dry (?:out|weather|window|days)/);
    const cropWater = F.crop && has(/ (?:need|needs|use|uses|require|requires|take|takes|enough|sufficient|supply|supplies|meet|meets) /) && !has(/ (?:last|past|yesterday|tomorrow|forecast) /);
    const hist = has(/ (?:history|historic\w*|past|since|worst|record|records|ever|years ago|back (?:then|in)|compare|compared|compares|versus|vs|stack up|stacks up|dust bowl|decade|decades|how often|how many (?:weeks|months|times|years)|how long|last time|last (?:\w+ ){0,3}drought|over the years|going (?:way )?back|as bad as|driest|longest|stretch|granddad|trend|(?:percent|share|part) of (?:the )?(?:time|weeks|years|months)|frequent|frequency|usually|years|timeline) /) || !!(F.period && (F.period.year && F.period.year < F.now || F.period.from || F.period.years));
    const drought = add("drought.now", 0, ahead ? / (?:drought|d[0-4]|drought monitor|abnormally dry) / : / (?:drought|dry spell|d[0-4]|drought monitor|abnormally dry) /) || has(/ how dry (?:is it|are we|has it|it is)| (?:is it|are we) (?:too |that |still )?dry | how bad .*dry /);
    if (has(/ (?:d level|d rating|d category|d scale|d number|drought (?:level|rating|category|stage)) /)) put("drought.now", 9, / (?:d|drought) (?:level|rating|category|scale|number|stage) /);
    if (!F.crop && has(/ (?:is|are) (?:it |we |@ |things |@ area )(?:\w+ )?dry (?:right now|now|out there|there|these days|at the moment|\||$)/)) put("drought.now", 9, / dry /);
    if (drought && has(/ (?:is|are) (?:the |this |our |we |you )?(?:\w+ )?(?:drought|out of (?:the )?drought) (?:over|done|gone|finished|still)?/) && !longAhead && !hist) put("drought.now", 9, / drought /); else if (drought) {
      if (longAhead || has(/ (?:drought .*(?:end|ending|over|break|let up|(?:get|getting) (?:any )?(?:worse|better)|improve|persist|last much)|relief from (?:the |this )?drought|drought relief (?:this|in|by|next|coming)|when will .*(?:drought|dry spell)|drought outlook) /) && !has(/ did .*improve/)) put("outlook", 8, / (?:drought|dry) /);
      else if (hist && !has(/ (?:still|current|currently|right now|this weeks?|today|yet) /) || has(/ drought (?:history|of|in (?:19|20)\d\d) /)) put("drought.history", 8, / (?:drought|dry spell|dry|d[0-4]) /);
      else if (has(/ (?:critical|sensitive|most important|which stage) /) && F.crop) put("water.critical", 7, true);
      else put("drought.now", 8, / (?:drought|dry spell|d[0-4]|dry|abnormally) /);
    } else if (has(/ dust bowl /) && has(/ (?:dry|drier|driest|drought|year|years|decade|summer|worse|wetter|hotter|compared?|bad) /)) { // the years, not the dust of this field
      put("drought.history", 11, / (?:dust bowl|dry|drier|worse|bad) /);
    } else if (hist && has(/ (?:how|as) (?:dry|bad) .*(?:19\d\d|20\d\d|back then|year)| (?:drier|worse|dry|bad) .*(?:than|as) .*(?:19\d\d|20\d\d|back then|the (?:thirties|fifties)) | (?:what|which) (?:year|years|summer|decade) (?:\w+ ){0,4}(?:driest|worst|dry) | driest year| dry years? /)) put("drought.history", 7, / dry | driest /);
    if (!drought && F.period && F.period.years && has(/ (?:worse|worst|better|drier|bad) /) && !has(/ (?:rain|yield|wind) /) && !crop) { put("drought.history", 5, true); put("rain.normal", 4.5, true); }
    if (W("drought.history") && !drought && has(/ (?:normal|average|usual) /) && !(F.period && F.period.year < F.now)) { kill("drought.history"); put("rain.normal", 8, / (?:normal|average|usual|dry) /); }
    if (drought && !W("drought.history") && has(/ rain /) && typical) put("rain.normal", 6, true);
    if (!drought && !crop && !longAhead && F.period && F.period.year && has(/ (?:drier|dryer|wetter) than (?:(?:a|an|the|our|any|your|most) )*(?:regular|normal|usual|average|typical|most|other|ordinary)(?= )/)) { kill("outlook", "drought.history"); put("rain.normal", 9, / (?:drier|dryer|wetter) /); }
    if ((rain && !((W("drought.now") || W("drought.history")) && !has(/ (?:rain|rained|snow|storms?) /)) || stay && !has(/ (?:hay|corn|wheat|milo|grain) (?:dry|dries) /)) && !cropWater && !has(/ dust storm/)) {
      if (has(/ soil (?:lost|loss|washed)| wash\w* (?:away|off|out)| runoff | runs? off | run off /)) { /* water erosion, below */ }
      else if (ahead && has(/ rained (?:out|on) /)) put("forecast.rain", 8, / rained /);
      else if (longAhead) put("outlook", 8, / (?:rain|snow|wetter|drier|outlook|el nino|la nina|storms?|dry) /);
      else if (typical && !has(new RegExp(` (?:tomorrow|tonight|this week|${DAY}|weekend) `))) put("rain.normal", 8, / (?:rain|rained|snow|wettest|driest|rainiest) /);
      else if (F.period && F.period.years) put("rain.normal", 8, / (?:rain|rained|snow) /);
      else if (has(/ how much rain (?:do|does|should) (?:we|you|it|i|they|@) .*(?:get|see|have|expect)| how much (?:does|do) (?:it|we) (?:rain|get) (?:in|here|a|each)| (?:when is|what is|which month) .*(?:rainy|wet) season| (?:which|what) months? (?:\w+ ){0,3}(?:gets?|has|have|brings?|sees|is|are) .*rain /) || F.month && has(/ (?:do|does) /) && !past) put("rain.normal", 8, / rain /);
      else if (has(/ (?:did|has|have) (?:it|we|you|they|any ?(?:one|body)|every ?(?:one|body)|some ?(?:one|body)|folks|people|@) (?:\w+ )?(?:rain|had|got|gotten|get|received?|seen|see|caught|catch)(?= )(?!.* (?:coming|on the way|headed|in the forecast|expected|chance)) | (?:did it|has it|have we|did we|how much|it) (?:\w+ )?(?:rain|rained|had|got|gotten|get|fall|fell|received)| rained |rain (?:gauge|total|totals|amount|last|past|yesterday|so far|since|this month|this year|to date|received)| (?:last|past) .*rain |rain .*(?:last|past|since|yesterday|so far) /) && !(ahead && !past)) put("rain.recent", 8, / (?:rain|rained|snow) /);
      else if (has(/ (?:rain|snow) this week /) && !q) { put("rain.recent", 4, / rain /); put("forecast.rain", 4, / rain /); }
      else if (ahead) put("forecast.rain", 8, / (?:rain|raining|snow|snowing|storms?|thunderstorms?|hail|dry|moisture|dry spell) /);
      else if (past) put("rain.recent", 7, / (?:rain|rained|snow|storms?|hail) /);
      else if (has(/ (?:is it|it) raining | supposed to (?:rain|snow|storm|hail) | chance | (?:looks?|looking) like (?:it |we |a |some )?(?:\w+ )?rain /)) put("forecast.rain", 7, / rain\w* /);
      else { put("rain.recent", 4, / rain /); put("forecast.rain", 4, / rain /); put("rain.normal", 3.5, / rain /); }
      // "how much did we get and is any more coming": both
      if (W("rain.recent") >= 7 && s.split(/ (?:and|but|\||,) /).slice(1).some(c => / (?:more|any|will|going to|rain) /.test(` ${c} `) && / (?:coming|will|going to|forecast|expected|chance|on the way|tomorrow|next week|this week) /.test(` ${c} `) && !/ (?:did|have|had|last|fell) /.test(` ${c} `))) add("forecast.rain", 8, / (?:more|coming|will|going to|forecast|chance|expected) /);
      if (W("rain.normal") && has(/ how much (?:rain )?(?:did|have|has) (?:we|it|i|you) (?:get|got|gotten|had|have|receive\w*|rain\w*) /) && !has(/ (?:normal|normally|average|usual|usually|percent|compared?|behind|short of) /)) { kill("rain.normal"); put("rain.recent", 8, / how much /); }
      if (W("rain.recent") && typical && has(/ (?:normal|average|usual|behind|percent) /)) { kill("rain.recent"); put("rain.normal", 8, / rain /); }
    }
    // "is it hot in Laredo": now and the days ahead
    if (has(/ (?:is it|it is|how) (?:(?:really|very|so|still|that|going to be) )?(?:hot|cold|warm|cool|windy|humid|sunny|cloudy|raining|snowing)(?: (?:in|at|near|around|over))? (?:@|here|there|out|outside|now|right now|today|over there) /) && !past && !typical && !F.month && !F.crop) put("forecast.week", 8, / (?:hot|cold|warm|cool|windy|humid|sunny|cloudy|raining|snowing) /);
    // "rain" alone in a list of things asked for; "rain on June 10"; "rain in July"
    if (rain && !ahead && !cropWater) {
      if (/ (?:,|\||and|plus) /.test(s) && / (?:,|\||and|plus) (?:the |my |our |and |average )*rain (?:,|\||and|plus|for|@|$)|^ (?:the |my |our |average )*rain (?:,|and|plus) /.test(s) && !past) { kill("rain.recent", "forecast.rain"); put("rain.normal", 8, / rain /); }
      else if (W("rain.recent") < 7 && W("rain.normal") < 7 && !F.crop) {
        if (F.date || F.period && (F.period.a || F.period.year || F.period.wd !== undefined)) { kill("forecast.rain", "rain.normal"); put("rain.recent", 8, / (?:rain|snow|rained) /); }
        else if (F.month) { kill("forecast.rain", "rain.recent"); put("rain.normal", 8, / (?:rain|snow) /); }
      }
    }
    if (has(/ (?:most|record|heaviest|biggest) (?:rain|snow) /) && !past) kill("forecast.rain");
    if (!C.size && !F.crop && F.period && F.period.days <= 31 && has(/ how much (?:did|have|has) (?:we|it|i|you|they) (?:get|catch|have|had|got|gotten|receive)/)) put("rain.recent", 7, / how much /); // "how much did we catch last night"
    const tempW = has(/ (?:average|normal|typical|mean) (?:daily |monthly )?(?:highs?|lows?)(?: and (?:highs?|lows?))? (?:in|for|temperature|here|near|around|at|@|during|on) /) || has(/ (?:temperature|hot|hotter|hottest|cold|colder|coldest|warm|warmer|warmest|cool|cooler|heat wave|highs|lows|high and low|low and high|highs and lows|the high|the low|(?:last nights?|todays?|tonights?|tomorrows?|overnight|daily) (?:high|low)|(?:days|nights) (?:(?:over|above|below|under|hit|hitting|reached|topped|past|at) )+\d+|(?:over|above|below|under|\d+|hundred) degree (?:days|nights|weather)|cold (?:front|snap)|degrees|overnight lows?|triple digits|hundred degree days|chilly|heat index|feels like) /) && !has(/ soil temp\w* /);
    const freeze = has(/ (?:freeze|freezes|freezing|frost|frosts|frosted|frozen|froze|frostbit|frost free|freeze free|32 degree|killing cold) /);
    if (freeze && !has(/ freeze (?:damage|injury) /)) {
      const soonF = has(new RegExp(` (?:tonight|tomorrow|this week|weekend|${DAY}|next (?:few )?(?:days|week)|forecast|coming days|warning|advisory|morning|(?:freeze|frost) (?:coming|headed|on the way|in sight|due)|any (?:freeze|frost)\\w*) `)) && !has(/ (?:first|average|usually|normally) |(?<! be the| be our) last (?:\w+ )?(?:freeze|frost)\w* /);
      if (soonF || has(/ (?:will|going to|gonna) (?:it|we) (?:\w+ )?(?:freeze|frost|get)/) && !has(/ (?:first|last|usually|normally|when) /)) put("forecast.week", 8, / (?:freeze|frost|freezing) /);
      else if (has(/ (?:did it|has it|have we|how many|how often did|was there|were there) .*(?:freeze|froze|frost|freezes|freezing)/) && !has(/ (?:average|normally|usually|first|when) /)) put("temp.recent", 7, / (?:freeze|froze|frost|freezes) /);
      else put("freeze.dates", 8, / (?:freeze|freezes|freezing|frost|frosts|frost free|freeze free) /);
    }
    add("freeze.dates", 8, / (?:growing season (?:length|long)|length of (?:the )?growing season|how long is (?:the|our|my) growing season|frost free (?:days|period|season)|getting bit(?:ten)? by) /);
    if (tempW && !freeze) {
      if (has(/ how many (?:days|nights|times) (?:\w+ )?(?:hit|got|reached|were|was|did|have|has|went|topped) /)) put("temp.recent", 9, / (?:days|nights|times) /); else
      if (longAhead) put("outlook", 8, / (?:hot|cold|warm|cool|temperature|warmer|colder|hotter|cooler) /);
      else if (ahead && !has(/ (?:last|past|did|was) /)) put("forecast.week", 8, / (?:temperature|hot|cold|warm|cool|highs|lows|high|degrees|cold front) /);
      else if (past || has(/ (?:normal|average|usual|usually) /)) put("temp.recent", 8, / (?:temperature|hot|hottest|hotter|cold|coldest|colder|warm|warmest|warmer|highs|lows|overnight lows?|degrees|cool|cooler) /);
      else { put("forecast.week", 4.5, / (?:temperature|hot|cold|highs|lows|warm) /); put("temp.recent", 4, / (?:temperature|hot|cold|highs|lows|warm) /); }
    }
    if (soonDay && W("forecast.week") >= 7) kill("wind.when");
    if (has(new RegExp(` (?:what|how) (?:is|does|will|about) (?:\\w+ )?(?:${DAY}|tomorrow|tonight|weekend|next week|this week) (?:look|looking|looks|going|supposed|shape|shaping|be|like)(?= )`)) && !rain && !crop) put("forecast.week", 8, new RegExp(` (?:${DAY}|tomorrow|tonight|weekend|week) `));
    if (has(/ (?:good|right|best|dry|nice|safe) (?:enough )?(?:week|day|days|weather|weekend|window) (?:to|for) (?:\w+ ){0,3}(?:cut|cutting|bale|baling|hay|swath|haul|work|outside|rake|raking) /) || has(/ (?:when|should i) .*(?:cut|bale) (?:my |the |some )?hay /)) put("forecast.week", 8, / (?:week|day|days|weather|weekend|window|when|should) /);
    if (has(/ (?:weather|forecast|forcast) /)) {
      if (longAhead) put("outlook", 7, / (?:weather|forecast|outlook) /);
      else if (past && !has(/ forecast /) && !ahead) { put("temp.recent", 4, / weather /); put("rain.recent", 4, / weather /); }
      else if (!W("forecast.rain") || has(/ (?:whole week|week|highs|temperature|days) /) && !has(/ rain /)) put("forecast.week", 7, / (?:weather|forecast) /);
    }
    if (longAhead && !drought && !rain && !tempW && has(/ (?:outlook|el nino|la nina|enso|cpc|almanac|wetter|drier|long range|weather|months?) /) && !crop) put("outlook", 7, / (?:outlook|el nino|la nina|enso|cpc|almanac|wetter|drier|long range|months?) /);
    if (has(/ (?:will|going to|gonna) (?:it )?(?:be )?(?:dry (?:out|enough)|dry enough|fit) .*(?:plant\w*|planter|cut|harvest|combine|field|work|run|get in|drill|strip)| dry out enough /)) { put("forecast.week", 8, / dry /); kill("forecast.rain"); }
    if (longAhead && !C.size && !crop) put("outlook", 7, / (?:winter|summer|spring|fall|season|months?|year) /);
    if (longAhead && !C.size && has(/ (?:saying|calling for|predicting|looking|look) /)) put("outlook", 7, / (?:saying|calling|predicting|looking|look) /);
    if (has(/ (?:what is it|how is it|whats it) (?:going to|gonna|supposed to) (?:do|look|be) /)) put("forecast.week", 7, / going to /);
    if (F.ahead && F.ahead.days && has(/ (?:highs|lows|temperature|forecast) /)) put("forecast.week", 3, true);

    /* wind and blowing soil */
    const blow = !(has(/ dust bowl /) && W("drought.history") >= 11) && has(/ (?:blow|blows|blowing|blew|blown|blowed|dust|dusty|dust bowl|sandstorms?|dust storms?|sand (?:gets|get|getting|is|moves|moving|flies|flying|piles|picks) (?:up|moving|flying|in the air)?|(?:moving|flying) sand|haboob|sand storms?|sandblast\w*|sand (?:\w+ )?(?:cut|cuts|cutting|blasting|blast|burn\w*|storm)|blowout|wind erosion|eroding|erodes?|erodible|erodibility) /), wind = has(/ (?:wind|windy|windier|windiest|gust|gusty|gusting|breezy|breeze|wind speeds?) /);
    const NOBLOW = / (?:from blowing|from eroding|from moving|stop|stops|stopping|what helps|helps (?:with|against|stop)|reduce|reduces|control|controlling|prevent|prevents|preventing|slow|slows|slowing|keep|keeps|keeping|hold|holds|holding|protect|protects|protecting|protection|cut down|settle|fix|mitigate|help with|help stop|fight|sandfight|what (?:can|should|do|would|could) (?:i|we|you) do|what works|best way|(?:avoid|stop) erosion|how do (?:i|we|you) (?:deal|handle)|thing (?:i|we|you) can do|tie down) /;
    if (has(/ (?:stubble|residue|covercrop|windbreak|shelterbelts?|shelter belts?|notill|striptill|wind barriers?|wind strips?|strip crop\w*|sandfight|list(?:ing|er|ed)? up|emergency tillage|roughen\w*|ridge till\w*|standing stalks|mulch|terraces? for wind|cover (?:on|do|for|is|will|to)|enough cover|ground cover|tree rows?|hedgerows?) /) && (blow || wind || has(NOBLOW) || has(/ (?:how much|how tall|how high|how wide|how many|what kind|which|should|when|does|need|enough|do i) /)) && !has(/ (?:nitrogen|fertilizer) .*(?:covercrop|residue)/)) put("wind.practice", 8, / (?:stubble|residue|cover|covercrop|windbreak|shelterbelts?|notill|striptill|barriers?|sandfight|emergency tillage|cover|strips?|mulch|tree rows?) /);
    if ((blow || wind && has(/ (?:soil|dirt|ground|sand|land|field|topsoil) /)) && has(NOBLOW)) put("wind.practice", 9, / (?:stop|reduce|control|prevent|slow|slows|keep|hold|protect|settle|fight|do|works|way) /);
    // "what do I drill in after peanuts to hold the ground"
    if (has(/ (?:drill|plant|sow|seed|put) .* to (?:hold|cover|protect|keep) (?:my |the |our |this |that )?(?:sand|topsoil|dirt|soil|ground|field|land)(?= )/)) { put("wind.practice", 12, / (?:hold|cover|protect|keep) /); kill("plant.date", "fert.all"); }
    if (!W("wind.practice") && has(/ (?:keep|hold|save|holding|keeping) (?:my |the |our |this )?(?:sand|topsoil|dirt|soil|ground|sandy \w+) (?:at home|in place|on (?:my|the|our)|down|put|where|from (?:leaving|going)|still)/)) put("wind.practice", 9, / (?:keep|hold|save|holding|keeping) /);
    if (F.crop && has(/ (?:keep|stop|prevent|protect|save) (?:\w+ ){0,3}(?:wind|sand|blowing|dust) (?:from |off )?(?:\w+ )?(?:cutting|burning|hurting|blasting|killing|beating|tearing|whipping) /)) { put("wind.practice", 10, / (?:keep|stop|prevent|protect|save) /); kill("wind.speed", "wind.when", "wind.dir", "wind.risk"); }
    if (has(/ (?:blew|blow|blowing|gusting) /) && F.period && has(/ how (?:hard|strong|fast) (?:was|did|were|is) (?:it|the wind|that|they)(?= )/)) { put("wind.speed", 10, / how (?:hard|strong|fast) /); kill("wind.risk"); }
    if (blow && has(/ (?:help|quick|fast|now what|emergency) /) && !has(/ (?:rate|index|erodib\w*|risk) /)) put("wind.practice", 9, / (?:help|quick|fast|now what|emergency) /);
    if (W("wind.practice") && has(/ (?:how|where) .*(?:line up|lined up|orient\w*|face|angle|lay out|place|point) .*(?:windbreak|shelterbelts?|tree rows?|strips?|barriers?) /)) { kill("wind.practice"); put("wind.dir", 9, / (?:line|lined|orient\w*|face|angle|lay|place|point) /); }
    if (W("wind.practice") && has(/ (?:which|what) (?:way|direction|side) .*(?:windbreak|rows?|strips?|trees?|barrier) /)) { kill("wind.practice"); put("wind.dir", 10, / (?:way|direction|side) /); }
    if (W("wind.practice") && has(/ (?:when|which months?|what months?) (?:\w+ ){0,6}(?:cover|wind|blow\w*|protected|protect) /) && !has(/ (?:how|what can|stop) /)) kill("wind.practice"); // when the ground needs cover: the windy months
    if (wind || blow) {
      const rec = has(/ (?:last|past|yesterday|this month|been|recent|so far) /);
      if (has(/ mph | (?:over|above|past) \d+ (?!days|years|bushel|acres)/) && !has(/ (?:erosion|soil|dirt|ground|field) /)) put("wind.speed", 10, / (?:mph|over|above|wind|blow) /);
      else if (has(/ (?:which way|what way|which direction|what direction|direction|directions|from where|where .*(?:from|out of)|prevailing|predominant|wind ?rose|(?:north|south|east|west|northwest|southwest|northeast|southeast)(?:erly|ern)? winds?|out of the (?:north|south|east|west)\w*|from the (?:north|south|east|west)\w*|what side|which side|from which|crosswind|perpendicular|orient\w*|run my rows|rows run) /)) put("wind.dir", 10, / (?:way|direction|directions|from|prevailing|predominant|rose|side|orient\w*|rows) /);
      else if (has(new RegExp(` (?:what|which|when|time) .*(?:(?<!this |last |past |next |per |a )months?|time of (?:the )?year|times? of year|season|seasons|part of the year)| (?:windiest|dustiest|calmest) (?:month|time|season|part)|(?:spring|summer|fall|winter|march|april) (?:is |are )?(?:any )?(?:windier|worse|calmer) | ${MONTH} or ${MONTH} .*(?:wind|blow|gust)|(?:windier|windiest|dustier) (?:in |during )?${MONTH}| months? .*(?:wind|blow\\w*|windy|worst|dust)| when .*need .*cover .*| when .*(?:worry|watch|look out|expect|concerned) .*(?:wind|blow\\w*|dust\\w*)| when (?:is|does|do|are|will) .*(?:wind|blow\\w*|windy|dust\\w*) .*(?:worst|most|usually|start|stop|quit|season|end|pick up|let up|hardest|bad|strongest)| (?:wind|windy|blowing|dust) season| when .*(?:most|worst) (?:\\w+ )?(?:wind|dust|sand|blow)\\w* | when (?:is|are) (?:the |our )?(?:worst|biggest|most|usual) .*(?:wind|dust|sand|blow)\\w* | when (?:is|does|do) (?:the |it |our )?(?:\\w+ )?(?:wind|blow|dirt blow|soil blow|sand blow|get windy|windiest)`)) && !(ahead && !has(/ (?:month|months|season|year|usually) /))) put("wind.when", 10, / (?:months?|when|time|season|windiest|dustiest) /);
      else if (ahead && (soonDay || wind) && !(has(/ (?:my|our|this|the) (?:soil|dirt|ground|sand|field|land|place|quarter) /) && !soonDay) && !has(/ (?:erosion|erode\w*|plow|disk|bare) /) && !rec) put("forecast.week", 8, / (?:wind|windy|gust|blow|blowing|dust\w*|breezy) /);
      else if (blow && !has(/ (?:wind|gust) (?:speed|speeds) | how many (?:hours|days) /) && !has(/ how (?:hard|fast|strong) (?:does|is|do|will|did|can) (?:the |it )?(?:wind|blow) /)) put("wind.risk", 8, / (?:blow|blows|blowing|blew|dust|dust bowl|dusty|sandstorms?|wind erosion|erod\w*) /);
      else if (has(/ (?:speed|speeds|how hard|how fast|how strong|how windy|how many days|mph|gust|gusts|gusty|average|averages|windy|hours|strongest|highest|calm|top) /)) put("wind.speed", 9, / (?:speed|speeds|hard|fast|strong|windy|mph|gust|gusty|average|hours|days|wind) /);
      else if (has(/ (?:damage|erosion|risk|bad|lose|losing|loss|problem|take|carry) /)) put("wind.risk", 7, / (?:wind|erosion) /);
      else { put("wind.speed", 4, / wind\w* /); put("wind.when", 3.5, / wind\w* /); put("wind.dir", 3, / wind\w* /); }
    }
    add("wind.risk", 11, / (?:wind factor|c factor|c value|climatic factor)(?= )/); // on the Wind erosion card
    add("wind.risk", 10, / (?:weg|wind erodibility(?: group| index)?|erodibility (?:group|index)|i value|i factor|highly erodible|hel (?:ground|land)?|wind erosion (?:risk|potential|hazard)|susceptib\w* to (?:wind|blowing))(?= )/);
    if (has(/ windier /) && !has(/ (?:month|months|season|spring|summer|fall|winter|when) /) && !F.month) { kill("wind.when", "wind.risk"); put("wind.speed", 14, / windier /); }
    if (wind && has(/ (?:soil|topsoil|dirt) (?:loss|losses|lost) | (?:lose|losing|lost) (?:\w+ ){0,3}(?:soil|topsoil|dirt) /) && !W("wind.practice")) { put("wind.risk", 11, / (?:loss|losses|lose|losing|lost) /); kill("wind.speed", "wind.when", "wind.dir"); }
    if (has(/ (?:hillside|hill|slope|terraces?|bank|ditch|creek) (?:\w+ ){0,2}(?:eroding|erodes?) | @ eroding /) && !wind) { put("basin.loss", 9, / erod\w* /); kill("wind.risk", "wind.practice"); }
    if (has(/ (?:wash|washes|washing|washed) (?:\w+ ){0,2}(?:this|my|the|our) (?:\w+ )?(?:field|soil|ground|place|dirt|hill|land|topsoil|terraces?)(?= )/)) { put("basin.loss", 9, / wash\w* /); kill("forecast.rain", "rain.recent", "rain.normal"); }
    if (has(/ (?:gull(?:y|ies|ied|ying)|washouts?|washed out|rills?) /)) put("basin.loss", 9, / (?:gull\w*|wash\w*|rills?) /);
    if (has(/ (?:terraces?|terracing|contour\w*|grass(?:ed)? waterways?) /) && !wind && !blow) put("basin.loss", 9, / (?:terraces?|terracing|contour\w*|grass(?:ed)? waterways?) /);
    if (has(/ erosion | (?:losing|lose|lost) .*(?:soil|topsoil|dirt) | (?:soil|topsoil|dirt) .*(?:losing|lose|lost) /) && !W("wind.risk") && !W("wind.practice") && !wind) {
      if (has(/ (?:water|rain|sheet|rill|gully|gullies|wash\w*|slope|terrac\w*|runoff|hill\w*|rusle|usle|storm) /)) put("basin.loss", 10, / (?:erosion|soil loss|lose|losing|lost) /);
      else if (has(NOBLOW)) put("wind.practice", 5, / erosion /);
      else { put("wind.risk", 4.5, / (?:erosion|lose|losing|lost) /); put("basin.loss", 4, / (?:erosion|lose|losing|lost) /); }
    }
    if (has(/ (?:field|ground|slope|soil|dirt|topsoil|hill|place|land|terraces?|it) (?:\w+ ){0,2}(?:wash|washes|washing|washed) (?!the|my|your|it)/) && !has(/ (?:truck|clothes|hands) /)) { put("basin.loss", 10, / wash\w* /); kill("rain.recent", "rain.normal", "forecast.rain"); }
    add("basin.loss", 10, / (?:r?usle2?|sheet and rill|rill erosion|gully|gullies|water erosion|erosion (?:by|from) (?:water|rain\w*|runoff)|soil loss (?:from|by) (?:water|rain)|ls factor|slope length|wash(?:es|ing|ed)? (?:away|off|out|my|down the|the)|washing |soil loss)(?= )/);
    if (W("wind.risk") >= 11 && !has(/ (?:rusle\w*|water|rain|runoff|slope) /)) kill("basin.loss");

    /* the soil */
    const NOW = / (?:right now|now|today|currently|at the moment|this week|yet|as of) /;
    const soilW = has(/ (?:soil|soils|dirt|ground|land|earth|field|profile|topsoil|subsoil|place) /);
    add("soil.type", 9, / (?:(?:soil|dirt|ground|land|soils) (?:type|types|series|name|names|kind|class|classification|map unit|survey says|texture)|(?:type|types|kind|kinds|sort|kind of a|name|names) (?:(?:of|for) )?(?:the |this |that |my |our |a |an? )?(?:soil|soils|dirt|ground|land)|type of (?:type of )?soil|(?:soil|dirt|ground) (?:is )?called|(?:heavy|tight) or (?:light|loose|sandy)|light or heavy|what (?:soil|soils|dirt)(?: is| are| do| does| we| i| on| here| \||$)|which soils?|map ?units?|soil series|soil survey|dominant soil|main soil|(?:percent|how much) (?:sand|clay|silt)|(?:sand|clay|silt) (?:content|percentage)|sandy or|clay or|loam or|or (?:a )?(?:clay|sandy|loam|sand)|surface texture|(?:tight|heavy|black|red|sandy) (?:land|ground|dirt) or|what texture|texture (?:here|of|on|class)|describe (?:the |my |this )?(?:soil|dirt|ground)|(?:soil|dirt|ground|land) (?:is )?like(?! to)|(?:tell me |know |information |info )(?:more )?(?:about|on) (?:my |this |the |our )?(?:soil|dirt|ground)|taxonomic\w*|mollisol|vertisol|alfisol|aridisol)(?= )/);
    add("soil.type", 8, / (?:is|are|mapped|map|called|classified) .*(?:~series~|houston black|(?:fine |sandy |silty |clay |silt |loamy )+(?:loam|sand|clay))/);
    if (has(/ (?:is|are) .*(?:clay|clayey|sandy|loamy|loam|silty|silt|heavy|light|tight|black|red|gumbo|sand) (?:soils?|ground|dirt|land)(?= )| (?:is|it) (?:this |that |it |the soil |the ground |my ground |my soil |all |mostly |pure |just )+(?:clay|sand|sandy|loam|silt|gumbo|caliche)(?= )/) && !W("soil.type") && !has(/ (?:hold|blow\w*|erod\w*|water|plant|nitrogen|fertilizer|rate) /)) put("soil.type", 7, / (?:clay|sandy|loamy|loam|silty|heavy|tight|sand) /);
    if (has(/ how (?:sandy|clayey|loamy|heavy|tight|rocky|silty|gravelly) (?:is|are) | (?:how much|percent|percentage of) (?:sand|clay|silt) (?!blow|is blow|move)/) && !W("wind.risk") && !has(/ (?:hold|erod\w*|water) /)) put("soil.type", 8, / (?:sandy|clayey|loamy|heavy|tight|rocky|silty|gravelly|sand|clay|silt) /);
    if (has(/ (?:colou?r) .*(?:soil|dirt|ground) | (?:soil|dirt|ground) .*colou?r /)) put("soil.type", 6, / colou?r /);
    if (has(/ (?:soil|ground|dirt|this) .*(?:go|last|carry (?:me|us|it)) (?:\w+ ){0,3}(?:between|without) (?:a |any )?(?:rains?|water)(?= )/)) { put("soil.water", 9, / (?:go|last|carry) /); kill("rain.recent", "rain.normal", "forecast.rain"); }
    if (has(/ (?:soils?|dirt|ground) (?:type )?(?:change|changes|vary|varies|differs?|variable|uniform)(?= )/)) put("soil.type", 8, / (?:change|changes|vary|varies|differs?|variable|uniform) /);
    if (F.series && !has(/ (?:erodib\w*|i value|hold|available|ph|organic|cec|deep|water) /)) put("soil.type", 5, true);
    const phAsked = has(/ (?:what is|whats|how high is|tell me) (?:the |my |our |this )?(?:soils? )?ph(?: \|| $| here| of| level)/) || has(/ (?:ph|acid|sour) enough /);
    const noFertPh = !has(/ (?:lime|raise|bring up|lower|fix|correct|adjust) /);
    add("soil.ph", 9, / (?:ph|acid|acidic|acidity|alkaline|alkalinity|sour|sweet soil|acid or alkaline)(?= )/);
    if (W("soil.ph") && !phAsked && !noFertPh && !has(/ (?:ph|acid|sour) enough| too (?:acid|sour|alkaline) /) && has(/ (?:lime|raise|bring|lower|fix|correct|adjust) /)) { kill("soil.ph"); put("fert.other", 8, / (?:lime|raise|bring|lower|fix|correct|adjust|ph) /); }
    if (W("soil.ph") && F.tests.some(t => t.what === "pH") && has(/ (?:nitrogen|phosphorus|potash|fertilizer|zinc|lime) /)) kill("soil.ph");
    add("soil.om", 9, / (?:organic (?:matter|carbon|content)|humus|soil carbon|(?:how much|percent|total) carbon|carbon (?:stock|content|level|in (?:the|this|my) soil)|how rich is|black and rich)(?= )/);
    add("soil.sodium", 10, / (?:sodium|sodic|sodicity|sar|esp|slick ?spots?|slicks|exchangeable sodium|black alkali)(?= )/);
    add("soil.salt", 9, / (?:salt|salts|salty|saline|salinity|ec|ece|electrical conductivity|ds m|dsm|alkali|white crust|alkali spots?|salted|saltier)(?= )/);
    if (W("soil.sodium") && W("soil.salt") && !has(/ (?:salt|salty|saline|salinity|ec) .*(?:and|or|,) .*(?:sodium|sodic|sar|esp) | (?:sodium|sodic|sar|esp) .*(?:and|or|,) .*(?:salt|salty|saline|salinity|ec) /)) kill("soil.salt");
    add("soil.cec", 10, / (?:cec|cation exchange|cation|nutrient holding|hold(?:s)? (?:on to |onto )?(?:nutrients|fertilizer)|nutrients? (?:holding )?capacity|base saturation|buffer(?:ing)? capacity)(?= )/);
    if (has(/ (?:kind|type|sort|kinds|types) of clay(?: minerals?)? /) && !F.crop) put("soil.minerals", 11, / clay /);
    add("soil.minerals", 7, / (?:minerals?|trace elements?|calcium|iron|manganese|copper|aluminum|selenium|arsenic|lead (?:in|level)|carbonates?|calcareous|elements in|heavy metals?|calcium carbonate|magnesium)(?= )/);
    if (has(/ (?:zinc|sulfur|magnesium|gypsum|phosphorus|potash|lime) (?:is |are |do i have |content |level |levels )?(?:already )?(?:in|of) (?:the|this|my|our|these) (?:soil|soils|ground|dirt|field)/) && !has(/ (?:apply|put|rate|recommend|goal|add) /) && !F.crop) put("soil.minerals", 9, / (?:zinc|sulfur|magnesium|gypsum|phosphorus|potash|lime) /);
    if (!F.crop && has(/ (?:soil|ground|dirt|field|land) (?:\w+ )?(?:deficient|short|low|high|lacking) (?:in|on) (?:\w+ )?(?:zinc|sulfur|magnesium|calcium|iron|boron|manganese|copper) /)) put("soil.minerals", 10, / (?:deficient|short|low|high|lacking) /);
    if (!F.crop && has(/ (?:soil|ground|dirt|field|land) (?:\w+ )?(?:have|has|got|contain|contains) .*(?:zinc|sulfur|magnesium|gypsum|lime|calcium|iron|carbonates?) /) && !has(/ (?:apply|put|need|add|rate) /)) put("soil.minerals", 9, / (?:zinc|sulfur|magnesium|gypsum|lime|calcium|iron|carbonates?) /);
    if (has(/ why .*(?:soil|ground|dirt|land|earth) .*(?:red|orange|white|yellow|black|dark|brown|color)| (?:red|color of the|colour of the) (?:soil|dirt|ground)| what makes .*(?:soil|dirt|ground) .*(?:red|white|black) /) && !has(/ red (?:land|ground|dirt) or /)) { kill("soil.type"); put("soil.minerals", 9, / (?:red|orange|white|yellow|black|dark|color) /); kill("no.diagnosis"); }
    add("stage.dates", 8, / (?:black ?layers?|cut ?out) /);
    if (has(/ (?:soil|ground|dirt) .*(?:and|,|\|) how (?:deep|thick) is it(?= )/)) put("soil.depth", 9, / how (?:deep|thick) is it /);
    add("soil.depth", 9, / (?:how (?:deep|thick) (?:is|does|are|do|can|will) (?:the |my |this |our |it |that )?(?:soil|top ?soil|dirt|ground|profile|roots?|go|before|caliche|rock|clay|a horizon|root zone|rooting)|how far (?:down|is it|to|before|until)|how deep (?:is it )?(?:to|before|until|down)|depth (?:to|of) (?:the |this |my |our |that )?(?:bedrock|rock|caliche|clay|soil|hardpan|restrict\w*|layer|roots?|topsoil)|bedrock|hard ?pan|plow ?pan|clay ?pan|caliche|petrocalcic|restrictive|restriction|hit (?:rock|something hard|caliche|clay|hardpan)|something hard|soil layers?|(?<!black |map |maps )layers?|horizons?|rooting depth|root(?:ing)? zone depth|roots? (?:go|grow|reach|get)|soil depth|deep soil|deep enough|shallow (?:soil|ground)|(?:soil|ground|dirt|topsoil) (?:\w+ )?(?:shallow|deep|thick|thin)|soil profile|(?:feet|inches|foot) of (?:good |deep )?(?:soil|dirt|topsoil)|before (?:the |you hit |i hit |it hits )?(?:rock|caliche|clay|bedrock|hardpan)|where (?:does|do|is) (?:the )?(?:clay|caliche|rock|sand|subsoil|hardpan) (?:start|begin|layer|come in)|(?:under|below|beneath) (?:the |my )?(?:top|topsoil|top soil|surface|first)|topsoil depth|inches of topsoil)(?= )/);
    if (has(/ (?:soil|ground|dirt|down there|clay|sand) .*(?:at|below|under|past) (?:\w+ )?(?:feet|foot|ft|inches)(?: (?:down|deep))? /) && has(/ (?:what is|what does|like|change|changes|look) /) && !has(/ (?:water|moisture|wet|hold|holds|ph|salt|temperature) /)) put("soil.depth", 10, / (?:feet|foot|ft|inches) /);
    if (has(/ texture /)) kill("soil.depth");
    // how full the profile is, or how it is now: its water, not its depth
    if (has(/ (?:profile|subsoil|root zone) /) && has(/ (?:full|empty|wet|dry|damp|moist|muddy|filled|recharged|right now|today|currently|this week) /) && !has(/ (?:how much|hold|holds|when|deep to|how deep) /)) { kill("soil.depth", "soil.water", "drought.now"); put("soil.moisture", 10, / (?:full|empty|wet|dry|damp|moist|muddy|filled|recharged|profile|subsoil) /); }
    const holds = has(/ (?:soil|ground|dirt|land|field|profile|it|this|loam|clay|sand|acre|foot|feet|root zone) (?:\w+ ){0,4}(?:hold|holds|holding|store|stores|retain\w*|bank) /);
    if (W("soil.cec") && has(/ nutrients? (?:holding )?capacity /)) { /* no water in it */ } else if (has(/ (?:available water|water holding|holding capacity|field capacity|wilting point|awc|plant available|water storage|storage capacity|water capacity|moisture holding|usable water|water per foot|inches per foot)(?= )/) || has(/ droughty | (?:soil|ground|land) (?:\w+ )?carry (?:a |the |my )?(?:crop|cotton|corn|wheat|sorghum)/) || has(/ (?:water|inches|moisture|rain) /) && holds && !has(/ hold (?:the|a) (?:soil|dirt)/)) put("soil.water", 10, / (?:available water|water holding|holding|hold|holds|store|capacity|wilting point|awc|plant available|storage|water) /);
    if (W("soil.water") && has(/ (?:hold|holds|store|soak) /)) kill("rain.recent", "rain.normal", "forecast.rain");
    if (has(/ (?:soil moisture|sub ?soil moisture|moisture|root zone moisture|smap|full profile|wet (?:is|are) (?:the|my|this|our)|dry (?:is|are) (?:the|my|this|our) (?:soil|ground|dirt|field|top)) /) && !has(/ (?:moisture holding|moisture stress|grain moisture|moisture content of (?:the |my )?(?:corn|grain|hay|milo|wheat))/) && !W("forecast.rain")) put("soil.moisture", 9, / (?:moisture|smap|profile|wet|dry) /);
    add("soil.moisture", 9, / (?:how (?:wet|dry|damp) (?:is|are|was) (?:the |my |this |our )?(?:soil|ground|dirt|field|topsoil|subsoil|profile)|(?:is|are) (?:the |my |this |our )?(?:soil|ground|dirt|field|profile|subsoil) (?:\w+ )?(?:wet|dry|damp|muddy|full|saturated|moist)|too wet to|too muddy|(?:dry|wet|moist|damp) (?:underneath|under|down (?:deep|below)|below|deep)|wet enough to|dry enough to (?:plow|work|get in|run|drive)|enough (?:sub ?soil )?moisture|moisture (?:down|deep|in the|to plant)|how much (?:water|moisture) is (?:in|left in|stored in) (?:the|my|this) (?:soil|ground|profile|dirt))(?= )/);
    if (has(/ (?:soil|ground|dirt|sand|clay|loam|this|it) (?:\w+ ){0,2}(?:hold|holds|store|stores|bank|retain|retains) /) && has(/ moisture /) && has(/ (?:will|can|does|could|able|how much) /) && !has(/ (?:now|today|currently|right now|holding|this week) /)) kill("soil.moisture"); // what it can store, not what is in it
    if (has(/ moisture .*(?:had|gotten|got|received|get|fallen|fell)(?: \w+){0,3} (?:since|in|this|last|so far|yet|year|here|over)(?= )/) && !has(/ (?:in|down) the (?:soil|ground|profile) /)) { kill("soil.moisture"); put("rain.recent", 9, / moisture /); }
    if (F.crop && has(/ (?:how much|total) moisture .*(?:need|needs|use|uses|take|takes|require|requires) /)) { kill("soil.moisture"); put("water.need", 9, / moisture /); }
    if (W("soil.moisture")) { if (has(NOW)) put("soil.moisture", 1, true); kill("soil.water"); if (has(/ (?:soil moisture|moisture|ground|soil) /)) kill("drought.now", "rain.recent"); }
    if (has(/ (?:field capacity|wilting point|holding capacity|water holding|available water|available) /)) { kill("soil.moisture"); put("soil.water", 6, / (?:capacity|available|holding|wilting) /); }
    add("soil.cover", 10, / (?:what|which) (?:crops? |was |is |were )?(?:was |were |is |got |did they )?(?:planted |grown |growing |raised |farmed |put )?(?:on|in) (?:this|that|the|my) (?:field|place|farm|ground|land|quarter|section|tract) (?:last|in \d{4}|the year before|before|back in|two years)(?= )/);
    add("soil.cover", 10, / (?:land ?cover|land ?use|nlcd|cropland data layer|cdl|(?:crop ?land|crops?|crop ground|cropped|farmland|farm ground) (?:or|vs|versus) (?:\w+ )?(?:grassland|pasture|grass|range\w*|not|something)|(?:pasture|grassland|grass|range|rangeland) (?:or|vs|versus) (?:\w+ )?(?:crop\w*|farmland)|(?:land|ground|field|place|this) (?:is )?used for|land (?:is )?(?:classified|classed|zoned|listed)|classed as|classified as (?:crop\w*|grass\w*|pasture|developed|forest|wetland|shrub)|(?:show|shows|mapped|have|listed) (?:this |it )?(?:here )?as (?:crop\w*|pasture|grass\w*|range\w*|farmland|developed|wetland)|is (?:this|it|that|here) (?:\w+ )?(?:cropland|grassland|rangeland|wetland|farmland|crop ground|pasture ?land)|what is (?:growing|planted|on) (?:on )?(?:this|that|here) (?:pixel|field|ground|spot|land)?)(?= )/);
    const nutrientInSoil = / (?:total nitrogen (?=(?:in|content|here|of|for (?:the|this) (?:soil|profile)|level|\||$))|soil nitrogen|residual nitrogen|native nitrogen|organic nitrogen|nitrogen (?:content|status|stock|stocks|pool)|(?:nitrogen|n) (?:is |are |do i have |have i got |i have |i got |does it have )?(?:already |still |left |naturally |just )*(?:sitting |left |there |present |available |stored |held )?(?:already )?(?:in|on) (?:the |this |my |our |that |these )?(?:upper|top|soil|ground|dirt|surface|profile|field|place|soils|first)|(?:soil|ground|dirt|field|land|place) (?:already )?(?:have|has|hold|holds|contain|contains|supply|supplies|got|give|gives|provide|provides) .*nitrogen|how much (?:total )?nitrogen (?:is|does|do|will|can|would) (?:already|there|this (?:soil|ground|dirt|field|place)|the (?:soil|ground|dirt)|my (?:soil|ground|dirt|field) (?:have|hold|supply|contain|already))) /;
    if (has(/ nitrates?(?: nitrogen)? (?:\w+ ){0,5}(?:in|on|under) (?:the |this |my |our |that )?(?:\w+ )?(?:soil|soils|ground|dirt|field|profile|subsoil|topsoil|farm)(?= )| (?:soil|residual|carryover|leftover|profile) nitrates? | (?:soil|ground|dirt|field) (?:\w+ ){0,4}nitrates? /) && !W("no.livestock") && !F.crop && !F.tests.length) put("soil.n", 11, / nitrates? /);
    if (F.crop && has(/ how much .* per acre (?:on|for|in) /) && !has(FEED_WORD) && !has(/ (?:water|rain|irrigat\w*|seeds?|yield\w*|make|get|lint|grain) /)) for (const k of ["forecast.rain", "forecast.week", "forecast.wind", "outlook", "freeze.dates", "wind.speed", "wind.when", "wind.risk", "wind.practice", "drought.now", "drought.history", "rain.recent", "help.map", "temp.recent"]) if (W(k)) { kill(k); put(k, 4, true); }
    // "soil total N, top 6 inches": what the soil holds. "Total N" with nothing beside it is as likely a rate: ask
    if (!F.crop && !F.goalLike && !F.tests.length && has(/ (?:total nitrogen|soil nitrogen|nitrogen (?:content|stocks?|levels?|percent)|nitrogen (?:in|of) (?:the |my |our )?(?:soil|topsoil|ground|dirt)) /) && !has(/ (?:apply|rate|rates|need|needs|put|should|fertilizer|per acre|credit|test) /)) {
      if (has(/ (?:soil|soils|topsoil|subsoil|surface|ppm|percent|depth|profile|kg|content|stocks?|top \w+|inches|cm|ground|dirt|~series~) /)) { put("soil.n", 12, / nitrogen /); kill("fert.n"); } else F.eitherN = true;
    }
    if (has(nutrientInSoil) && !has(/ (?:apply|goal|bale|bales|bushel|bushels) /) && !(F.crop && (F.goalLike || has(/ nitrogen (?:for|on|rate|rates) /)))) put("soil.n", 10, / nitrogen /);

    if ((W("temp.recent") || W("forecast.week")) && !ahead && F.period && (F.period.a || F.period.m || F.period.year || F.period.season || F.period.wd !== undefined) && has(/ (?:temperatures?|hot|cold|warm|cool|highs?|lows?|hottest|coldest|hotter|colder) /)) { kill("forecast.week"); if (W("temp.recent") < 8) put("temp.recent", 8, / (?:temperatures?|hot|cold|warm|cool|highs?|lows?|hottest|coldest|hotter|colder) /); }
    /* the watershed */
    add("basin.water", 10, / (?:watersheds?|water shed|huc(?: ?\d+)?|huc12|huc8|hydrologic (?:unit|soil group|group)|(?:drain|drains|draining|drainage|flow|flows|run|runs|go|goes|empty|empties|end up) (?:in|into|to|off to|down to) (?:which|what|the|a)? ?(?:river|creek|lake|stream|gulf|playa|ocean|basin|bay|reservoir)?|(?:which|what|nearest|closest) (?:river|creek|stream|basin|draw|watershed)|river basin|drainage (?:area|basin)|runoff|runs? off|run off|curve numbers?|where (?:does|do|will|would) (?:the |my |our |its |this |all )*(?:water|rain|runoff|field|place|farm|tract|creek|land|it) (?:(?:that )?(?:falls?|from|off|on|here|this|the|my|our|field|place|farm|land) ){0,4}(?:drain|go|run|flow|end)|water drain)(?= )/);
    if (W("basin.water") && (has(/ (?:run|go|goes|drain|flow) (?:in|into|to|down to) the (?:field|ground|store|elevator|office)/) || !has(/ (?:water|watersheds?|huc\w*|drain\w*|river|creek|stream|basin|runoff|run off|runs off|curve|hydrologic|flow\w*|playa|rain|draw|lake) /))) kill("basin.water");
    if (has(/ drain (?:well|poorly|good|fast|slow)| well drained | drainage class| internal drainage/)) { kill("basin.water"); put("soil.type", 5, true); put("basin.water", 4, true); }

    /* fertilizer */
    if (F.crop && has(/ (?:hail|hailed|freeze|frost|wind|sand|flood|storm) (?:out |storm )?(?:got|hit|beat|took|tore|hammered|wiped|laid|shredded|stripped|cut|burned|bit|nipped|froze|killed|hurt|ruined) /)) { put("no.diagnosis", 13, / (?:hail|hailed|freeze|frost|wind|sand|flood|storm) /); }
    if (F.crop && has(/ (?:zinc|sulfur|iron|boron|lime|gypsum|nitrogen|phosphorus|potash) (?:rate|rates|recommend\w*) | rate of (?:zinc|sulfur|iron|boron|lime|gypsum|nitrogen|phosphorus|potash) | (zinc|sulfur|boron|magnesium|manganese|potash|phosphorus) deficien\w* .*how much \1 /)) kill("no.diagnosis"); // the rate is asked for in so many words
    if (has(/ when .*(?:first|last|killing) (?:freeze|frost) | (?:first|last) (?:freeze|frost) (?:date|day) /)) kill("no.diagnosis"); // a date is asked for
    if (F.crop && has(/ (?:too late|too early|still time|still plant|time) (?:to |for )?(?:plant|sow|planting|replant) /)) kill("no.diagnosis"); // "hail took my cotton, too late to plant milo?"
    if (F.sick || sickCrop(s)) put("no.diagnosis", 14, true);
    const feed = amt || crop || F.goalLike || has(/ (?:topdress|sidedress|preplant|starter|with the seed|in furrow|goal|cutting|rate|soil test|what about|how about|and|program|plan|fall|spring) /);
    const SOLD = "(?:urea|uan|ammonium nitrate|ammonium sulfate|ammonium phosphate|ams|thiosulfate|anhydrous|ammonia|dap|mop|tsp|sop|potassium chloride|muriate|kcl|potash fertilizer|triple super\\w*|super ?phosphate|chicken litter|poultry litter|litter|manure|compost|biosolids|liquid fertilizer|dry fertilizer|fertilizer blend|fertilizer products?|fertilizer to buy)";
    const buy = (F.products.length > 0 || F.crop && F.capMap || has(new RegExp(` ${SOLD} `))) && (amt || has(/ (?:which|what|or|vs|versus|worth|better|best|convert|equals?|equal|same as|gallons|pounds|tons|buy|order|kind|go with|supply|weigh\w*|is that|per acre|replace|instead|compare|compares|compared|difference|cheaper) /)) || has(/ (?:what|which) (?:kind|kinds|type|types|sort|product|products|brand|fertilizer) (?:of |should |do |to |is |for |would )*(?:fertilizer|buy|use|get|i)?.*(?:fertilizer|buy|product) | how many (?:gallons|bags|tons|totes) .*(?:nitrogen|fertilizer|acre|~|urea|liquid|get|need)| buy .*(?:fertilizer|nitrogen)| fertilizer .*(?:to buy|to order|buy|order|shopping|products?)| (?:how much|how many) .*(?:fertilizer|product) (?:should i |do i need |to )?(?:buy|order|haul|purchase) /);
    // "I have UAN, how much nitrogen do I need": the need, not the product
    const needN = F.crop && has(/ (?:do|does|will|would|should) (?:i |we |it |my |the )?(?:\w+ )?(?:still )?(?:need|want) (?:any |some |a little |much )*(?:more|additional|extra|any) (?:nitrogen|phosphorus|potash) /) || has(/ how (?:much|many pounds of|many units of) (?:actual |total )?(?:nitrogen|phosphorus|potash) (?!is|are|in|does (?:urea|a |uan|it have)|(?:would |will |do )?(?:i |we )?(?:get|have))/) && F.crop && !has(/ (?:gallons|which|what kind|vs|versus|equals?|convert|better) /);
    // "what do I put behind the planter", "over the top": a spray as likely as a fertilizer
    if (F.crop && has(/ over the top | behind (?:the|my|our) planter /) && !nN && !nP && !nK && !nO && !has(/ (?:fertilizer|urea|uan|manure) /)) F.asSpray = true;
    if (F.crop && !buy && has(/ (?:what|which) (?:blend|analysis|grade|mix|formulation) /)) put("fert.buy", 9, / (?:blend|analysis|grade|mix|formulation) /);
    // a product and a crop, no more: "anhydrous for corn", "32-0-0 on wheat", "MAP for cotton" (in capitals: no map)
    if (F.crop && !buy && (F.products.length || F.capMap || has(new RegExp(`^ ${SOLD} `))) && has(new RegExp(`^(?: (?:${SOLD}|map|liquid|\\d+|~+))* (?:for|on) `))) { kill("help.map"); put("fert.buy", 16, new RegExp(` (?:${SOLD}|map|for|on) `)); }
    if (buy && F.crop && F.capMap) kill("help.map"); // MAP in capitals beside a crop is the fertilizer
    const washed = !F.products.length && (W("basin.loss") >= 9 || W("wind.risk") >= 7) && has(/ (?:tons?|pounds|inches|much|many) (?:\w+ ){0,5}(?:lose|loses|losing|lost|loss|wash\w*|blow\w*|leav\w*|going) /); // "how many tons an acre am I losing": soil
    if (has(/ (?:chicken|poultry|turkey|broiler) (?:litter|manure) (?:any |a )?(?:good|better|worth|ok|okay|instead|as good) /)) put("fert.buy", 16, / (?:litter|manure) /);
    if (buy && !needN && !washed) put("fert.buy", F.crop && (F.capMap || F.products.length && has(/ how (?:much|many \w+ of) (?:\d+|~+) /)) ? 16 : 11, new RegExp(` (?:${SOLD}|map|gallons|buy|order|product|kind|worth|fertilizer|or) `));
    if (nN && feed && !W("soil.n")) put("fert.n", 9, / nitrogen /); else if (nN && !W("soil.n")) put("fert.n", 5, / nitrogen /);
    if (F.crop && !nN && !nP && !nK && F.tests.some(t => t.what === "N") && has(/ (?:take|taking|subtract|count|counts|credit|knock|back|cut|figure) (?:\w+ ){0,3}(?:off|out|from|against|toward|towards|in|back)(?= )| (?:need|needs|still) /) && !W("no.livestock")) put("fert.n", 9, / (?:take|taking|subtract|count|counts|credit|knock|back|cut|figure|need|needs|still) /);
    const heldBySoil = W("soil.minerals") >= 9 && !F.crop;
    if (heldBySoil) { /* "how much potassium is in this soil" */ } else if (nP && (feed || !soilW)) put("fert.p", 9, / phosphorus /); else if (nP) { put("fert.p", 4.5, / phosphorus /); put("soil.minerals", 4, true); }
    if (heldBySoil) { /* the same */ } else if (nK && (feed || !soilW)) put("fert.k", 9, / potash /); else if (nK) { put("fert.k", 4.5, / potash /); put("soil.minerals", 4, true); }
    if (nO && W("soil.minerals") < 9) { // (at 9 the question is what the soil holds, not what to put on)
      const onlyIron = !has(/ (?:sulfur|zinc|boron|lime|limestone|liming|gypsum|micronutrients?|micros) /);
      const inSoil = has(/ (?:in|of) (?:the|this|my|our|these) (?:soil|soils|ground|dirt|field)/), give = has(/ (?:apply|put|rate|recommend|add|need|needs|pounds|tons|how much|spread|should|do i|enough|worth|help|foliar|and|bring|raise|use|what about|requirement) /) || crop && !inSoil;
      if (phAsked) { /* "acid enough to need lime": the pH */ }
      else if (inSoil && !has(/ (?:apply|put|rate|recommend|add|spread|raise|bring) /)) put("soil.minerals", 9, / (?:iron|lime|calcium|zinc|sulfur|gypsum|magnesium|manganese|copper|boron) /);
      else if (!onlyIron || give && crop) { put("fert.other", give || crop ? 9 : 6, / (?:sulfur|zinc|boron|lime|limestone|liming|gypsum|micronutrients?|micros|iron|calcium|magnesium|manganese|copper) /); kill("soil.minerals"); }
    }
    add("fert.all", 7, / (?:npk|fertilizer|nutrient (?:needs?|requirements?|plan|removal|program|recommend\w*)|nutrients (?:does|do|for|should|to)|(?:all|which|what) (?:the |of the )?nutrients|plant food)(?= )/);
    if (F.crop && has(/ (?:what|how much) (?:should|do|would|all should|do i need to|else) (?:i |we |you )?(?:need to )?(?:put|apply|be putting|feed|give|throw) (?:it |them |@ )?(?:down|out|on|it|my|the)?/) && !nN && !nP && !nK && !nO && !buy) { if (purpose(s)) kill("rain.recent", "forecast.rain", "rain.normal", "temp.recent", "forecast.week"); put("fert.all", purpose(s) || F.asSpray ? 4 : 8, / (?:put|apply|feed|give|throw|putting) /); }
    if (F.crop && has(/ what (?:all )?(?:does|do|will) (?:my |the |our |a )?\w+ need (?:to|for) (?:grow|make|do|yield|produce|thrive|growing|a good)(?= )/) && !nN && !nP && !nK && !nO) { put("fert.all", 8, / need /); kill("crops.grown", "crops.yield"); }
    if (F.crop && has(/ nutrients? /) && !has(/ (?:soil|hold|holds) /)) put("fert.all", 7, / nutrients? /);
    if (has(/ (?:feed|feeding|grow) (?:my|the|our|this) (?:corn|cotton|crop|wheat|milo) /) && !has(/ (?:how do i grow|livestock) /)) put("fert.all", 5, / feed\w* /);
    if (has(/ (?:topdress|sidedress) /) && !nN && !nP && !nK && !buy) put("fert.n", has(/ (?:how much|rate|recommend|how many) /) ? 8 : 5, / (?:topdress|sidedress) /);
    if (F.crop && !nN && !nP && !nK && !nO && !buy && has(/ (?:topdress|sidedress|starter|preplant|at planting) .*(?:split|and|or) | split .*(?:topdress|sidedress|starter|preplant) /) && has(/ (?:splits?|topdress|sidedress) /) && !has(/ (?:water|irrigat\w+) (?:need|use)/)) put(F.water === "irrigated" && has(/ splits? | at planting .*(?:topdress|sidedress) /) ? "fertig.split" : "fert.n", 16, / (?:splits?|topdress|sidedress|starter) /);
    else if (F.crop && !nN && !nP && !nK && !nO && !buy && amt && has(/ (?:preplant|up front) /)) { put("fert.n", 5, / (?:preplant|up front) /); put("fertig.split", 5, / (?:preplant|up front) /); } // a part of the rate, not the rate
    const pipe = "(?:pivot|drip|drip tape|tape|sprinkler|irrigation|irrigation water|water|system|circle|lines?|drip lines?|drip system)";
    if (has(new RegExp(` (?:fertigat\\w*|chemigat\\w*|spoon ?feed\\w*)(?= )`)) || (nN || nP || nK || F.products.length || has(/ (?:fertilizer|feeding|urea|uan|liquid) /)) && (has(new RegExp(` (?:through|via|by way of|down|thru|en|by) (?:the |my |our |a |an? )?${pipe} `)) || has(/ (?:inject\w*|splits?|splitting|split applic\w*|weekly|per week|a week|by (?:growth )?stage|how often|in how many (?:shots|applications|passes)|start feeding|quit feeding|shut it off) /) && (F.sys || F.water === "irrigated" || has(/ (?:split|splits|inject\w*|splitting) /)))) put("fertig.split", 12, / (?:fertigat\w*|chemigat\w*|spoon ?feed\w*|inject\w*|splits?|splitting|through|weekly|how often|feeding|by|down) /);

    /* planting, insurance, stages */
    const PLANT = "(?:plant|plants|planted|planting|sow|sowing|sowed|sown|drill|drilling|drilled|seed|seeding|seeded|replant|replanting)";
    const about = "(?:for|on|of|in)"; // "water for corn", "stages for cotton": a noun and its crop, a whole question by themselves
    if (F.crop && !nN && !nP && !nK && !nO) {
      if (has(new RegExp(`^ (?:(?:and|so|ok|now|what about|how about|the|what is the|whats the) )*(?:(?:dryland|irrigated) )?(?:water|irrigation)(?: (?:needs?|use|requirements?))?(?: ${about} (?:(?:my|the|dryland|irrigated|growing) )*\\w+)?(?: \\|)? $`))) put("water.need", 9, / (?:water|irrigation) /);
      if (has(new RegExp(` (?:(?:growth|crop) )?stages ${about} (?:(?:my|the|dryland|irrigated) )*\\w+ (?:$|\\|)`))) put("stage.dates", 9, / stages /);
    }
    const ins = has(/ (?:insur\w*|rma|final plant\w* date|final plant\w*|final date|last (?:day|date) .*insur\w*|late plant\w* (?:period|days?|window)|late planting|mpci|multi ?peril|crop policy|full coverage|coverage|insurance agent|earliest (?:insured|replant) \w+) /);
    const insured = ins && (has(new RegExp(` (?:${PLANT}|final|late|earliest|last (?:day|date)|when|dates?|deadline|by when|cut ?off|full coverage|too late) `)) || F.crop && !has(/ (?:rain|rained|drought|freeze|frost|temperature|wind|soil|yield|yields) /));
    if (insured) put("plant.insurance", 11, / (?:insur\w*|rma|final|late plant\w*|mpci|coverage) /);
    else if (has(/ (?:cut ?off|deadline) /) && has(new RegExp(` ${PLANT} `))) { put("plant.insurance", 7, / (?:cut ?off|deadline) /); put("plant.date", 6, true); }
    if (has(new RegExp(` (?:when|what date|what day|what week|which month|what month|by when|how (?:early|late|soon)|time|dates?|window|windows|earliest|latest|too (?:late|early|soon|cold|wet)|safe|last (?:day|reasonable|date|chance)|best|right time|good time|okay|ok|yet|still|now|already|supposed|ideal|optimum|optimal|start|recommend|normally|usually|typically) .*${PLANT} `)) ||
      has(new RegExp(` ${PLANT} .*(?:when|dates?|window|windows|time|too (?:late|early|soon)|by when|deadline|season|yet|now|earliest|latest|what day|calendar|start) `)) ||
      F.crop && has(/ (?:in|into) the ground /) || has(/ when .*(?:go|goes|going) in | when .*(?:put|putting|get|getting|puts|stick) .* in | soil temp\w* .*(?:plant|cotton|corn|seed|germinat\w*)|warm enough (?:to|for)|time for planting| (?:dates?|window|time) (?:for|on|to get) (?:my |the |some )?(?:\w+ )?(?:corn|cotton|wheat|sorghum|milo|soybeans?|beans|peanuts?|sunflowers?|rice|alfalfa|potato(?:es)?|bermuda)(?= )| putting .* in (?:the ground|around|now|yet)/)) put("plant.date", 9, new RegExp(` (?:${PLANT}|ground|window|dates?|go in|goes in|putting|put|soil temp\\w*|warm enough) `));
    if (F.crop && !W("plant.date") && !nN && !nP && !nK && !F.water && has(/ (?:what is|whats|is it|is that|how) (?:too |considered )?(?:early|late) (?:for|on) /)) put("plant.date", 8, / (?:early|late) /);
    if (F.crop && !ins && !nN && !nP && !nK && has(/ how (?:warm|cold|hot|cool) (?:does|do|should|must|has|will|would) (?:the |my )?(?:soil|ground|dirt|seed ?bed) (?:need|have|be|got)(?= )/)) { put("plant.date", 9, / how (?:warm|cold|hot|cool) /); kill("forecast.week", "temp.recent"); }
    if (F.crop && !ins && !nN && !nP && !nK && has(/ (?:enough|any|much) (?:season|time|summer|heat units|gdd|days|growing season) (?:left|remaining|still) (?:to |for |in )/) && !has(/ (?:water|irrigat\w*|spray|harvest|graze|cut|fertilizer) /)) { put("plant.date", 9, / (?:enough|any|much) /); kill("wind.when", "outlook"); }
    if (!F.crop && drought && W("outlook") >= 8) kill("plant.date"); // "will this drought break before planting time"
    if (F.crop && !ins && has(new RegExp(` ${PLANT} `)) && has(/ (?:degrees|soil temp\w*|warm enough|cold ground|cold soil) /) && !has(/ (?:nitrogen|fertilizer) /)) { put("plant.date", 9, / (?:degrees|temp\w*|warm|cold) /); kill("forecast.week", "temp.recent"); }
    if (F.crop && !W("plant.date") && !ins && has(/ (?:can|should|could|does|do|will|would|is) (?:\w+ ){0,3}(?:go|goes|get|be) (?:in|planted|sown|sowed|drilled)(?= (?:after|before|in|by|now|yet|the|around|as late|this|\||$)| $)/)) put("plant.date", 8, / (?:in|planted|sown|sowed|drilled) /);
    if (F.crop && !W("plant.date") && has(new RegExp(` ${PLANT} `)) && (F.month || F.date) && !ins && !nN && !nP && !nK && has(/ (?:ok|okay|good|fine|right|early|late|bad|smart|crazy|safe|normal) /)) put("plant.date", 8, / (?:ok|okay|good|fine|right|early|late|bad|smart|crazy|safe|normal) /);
    if (F.crop && !W("plant.date") && has(new RegExp(` ${PLANT} `)) && has(/ (?:fall|spring|autumn) /) && has(/ (?:or|better|best|should|which) /) && !nN && !nP && !nK) put("plant.date", 8, / (?:fall|spring|autumn) /);
    if (F.crop && has(/ too (?:late|early|soon) (?:for|to (?:get|put)|in the season|now|yet) | how (?:late|early) (?:is too (?:late|early)|(?:can|could|should|do|will|would|to) (?:\w+ ){0,3}(?:go|get|put|stick)) |^ (?:is |am )?(?:\w+ ){1,4}too (?:late|early) /) && !W("water.critical") && !has(/ (?:spray|topdress|sidedress|nitrogen|fertilizer|irrigate|water|harvest|graze) /)) put("plant.date", 8, / (?:too (?:late|early|soon)|how (?:late|early)) /);
    if (has(new RegExp(` can i (?:still |go ahead and )?${PLANT} `))) put("plant.date", 5, new RegExp(` ${PLANT} `));
    if (W("plant.date") && has(/ (?:what|which) (?:crops?|do (?:they|people|folks|farmers)) .*(?:plant|planted) | what (?:se |is |are |gets |all )?(?:plant|planted|planting|sow|sown) (?:mostly |mainly )?(?:around|in|here|near|out|por|aqui|@) /) && !has(/ when /)) kill("plant.date");
    const stageQ = has(new RegExp(` (?:when|how long|how many (?:days|gdd|weeks)|what (?:date|day|week|month)|by when|days (?:to|until|till|from|after|before)|gdd (?:to|until|for|does|do|needed)|expect|how soon|what time|how far along|about when|roughly when) .*${STAGE} `)) || has(/ (?:gdd|crop stages?|growth stages?|stage of growth|what stage (?:is|should|would|will)|days to maturity) /) && (F.crop || has(/ (?:crop|so far|accumulat\w*|this season|since) /));
    if (!stageQ && F.crop && has(/ how far along /)) put("stage.dates", 9, / how far along /);
    if (!stageQ && F.crop && has(new RegExp(` ${STAGE} (?:\\w+ )?(?:date|dates|day|time) `))) put("stage.dates", 9, / (?:date|dates|day|time) /);
    if (stageQ) put("stage.dates", 9, new RegExp(` (?:${STAGE}|gdd|stages?) `));
    if (has(new RegExp(` when (?:do|should|can|will|to|is|does) (?:i |we |you |it |they |time to )?(?:to )?(?:harvest|strip|pick|dig|combine|cut) `)) && F.crop && !W("stage.dates")) put("stage.dates", 8, / (?:harvest|strip|pick|dig|combine|cut) /);
    if (W("plant.date") && has(new RegExp(` (?:date|time|day|week) (?:of|for|to) (?:\\w+ )?${STAGE} `)) && !has(/ (?:date|time|day|week) (?:of|for|to) (?:plant|sow|drill|harvest wheat to plant)/)) { put("stage.dates", 9, / (?:date|time|day|week) /); kill("plant.date"); }
    if (F.crop && has(/ [rv]\d{1,2} /) && (when || F.date)) { put("stage.dates", 9, / [rv]\d{1,2} /); kill("plant.date"); }
    if (W("stage.dates") && W("plant.date")) {
      if (has(/ when (?:can|will|do|should|would|could) (?:i|we|you) (?:\w+ ){0,3}(?:cut|combine|harvest|strip|dig|thresh|pick|shell|bale) /)) kill("plant.date");
      if (has(new RegExp(` (?:if|planted|planting|after|from) .*(?:when|what|how) .*${STAGE} | (?:planted|drilled|sown|sowed|seeded) (?:on |in )?(?:@ )?(?:${MONTH}|\\d)|when .*${STAGE}.* (?:if|planted|after|from|for)`)) || F.date) kill("plant.date");
      else if (has(/ when (?:should|do|can|is it|would|does|to) .*(?:plant|sow|drill) /) && !has(new RegExp(` (?:plant|sow|drill) .*(?:and|,|\\|) (?:about )?(?:when|how long|what date) .*${STAGE} `))) kill("stage.dates");
    }

    if (W("plant.date") >= 7 && has(/ (?:too (?:cold|hot|wet|dry|cool)|warm enough|cold still) /) && !has(/ (?:forecast|weather) /)) kill("forecast.week", "temp.recent"); // the reason for asking

    /* water */
    const cow = W("no.livestock") >= 9;
    if (!cow && !W("soil.water") && !W("basin.loss")) {
      if (has(/ (?:how much|how many|total|enough|amount of) (?:\w+ ){0,3}(?:water|irrigation)(?= )/) && (F.crop || F.water === "irrigated" || F.sys || has(/ (?:crop|season|irrigat\w*|pump\w*) /)) || has(/ (?:how much|how many|how often) .*(?:irrigate|irrigating|pump|pumping|watering|to water) /) && !has(/ (?:minute|cost) /) ||
        has(/ (?:water (?:use|uses|need|needs|requirements?|demand|budget|usage|consumption)|crop (?:water|demand|use|et)|seasonal (?:et|water|irrigation|need)|consumptive use|evapotranspiration|et|irrigation (?:needs?|requirements?|amount|demand|schedule|water)|(?:acre (?:feet|inches|foot|inch))|inches of (?:water|irrigation)|peak (?:use|demand|water)|gpm|well capacity|gallons (?:per|a) minute|thirst\w*|(?:drink|drinks|use|uses|take|takes|need|needs) (?:\w+ )?(?:more|less|most|a lot of|the most|much) water|water .*(?:need|needs|use|uses|require|requires|take|takes|drink|drinks)) /) && (F.crop || F.water || F.sys || has(/ (?:crop|season|crops|irrigat\w*) /)) ||
        has(/ (?:how many|how much) (?:inches|water|feet) (?:does|do|will|should|would|must|has|have) .*(?:need|needs|supply|put|pump|apply|use|take|give) /) && (F.crop || F.sys)) put("water.need", 9, / (?:water|irrigation|et|gpm|inches|acre|pump|irrigate|evapotranspiration|consumptive|thirst\w*|well) /);
      if (F.crop && !W("water.need") && !nN && !nP && !nK && !nO && has(/ (?:use|uses|using|need|needs|needing|pull|pulls|pulling|take|takes|taking) (?:\w+ ){0,2}(?:a|per|each|every) day /) && !has(/ (?:fertilizer|gdd) /)) put("water.need", 9, / (?:use|uses|using|need|needs|needing|pull|pulls|pulling|take|takes|taking) /);
      if (F.crop && !W("water.need") && has(/ (?:takes?|needs?|uses?|requires?) (?:\w+ ){0,2}(?:\d[\d.]* |~+ )(?:(?:to|or) \d+ )?(?:inches|acre) (?!of (?!water|irrigation|the water))/) && !has(/ (?:rain|rained|row|rows|deep|apart|tall|soil) /)) put("water.need", 8, / (?:inches|acre) /);
      if (cropWater && has(/ rain /)) put("water.need", 6, / rain /);
      if (!W("water.need") && F.crop && (F.water || has(/ (?:water|season) /)) && has(/ how many inches (?!of (?:rain|snow|topsoil)|apart|deep|tall)/) && !has(/ (?:rain|rained|row|rows|deep|soil|tall) /)) put("water.need", 8, / inches /);
      if (F.crop && !W("water.need") && has(/ (?:use|uses|need|needs|take|takes|want|wants|require|requires|using) (?:\w+ ){0,3}water /) && !has(/ (?:when|stage|critical|hold|holds|besides|other than|how long) /)) put("water.need", 8, / water /);
      if (F.crop && !W("water.need") && has(/ how many inches (?:to (?:grow|make|raise|finish|water)|for|does|do|will|would) | irrigation (?:is |are |water )?(?:needed|required|for|on|need) /) && !nN && !nP && !nK && !has(/ fertilizer /) && !has(/ (?:row|rows|deep|apart|tall|when) /)) put("water.need", 8, / (?:inches|irrigation) /);
      if (F.gpm && !W("water.need") && !(nN && !has(/ (?:keep up|enough|supply|water) /)) && (F.crop || F.water)) put("water.need", 8, / (?:gpm|well|keep up) /);
      if (has(/ (?:when|how often) .*(?:irrigate|irrigation|water|watering) /) && !W("water.need") && !W("fertig.split") && (F.crop || F.sys || F.water === "irrigated")) { put("water.need", 4.5, / (?:irrigate|water|watering|irrigation) /); put("water.critical", 4.5, / (?:irrigate|water|watering|irrigation) /); }
      // when going short of water costs most: a word of time, a word of weight and a word of water, with a crop
      const TIMING = / (?:when|what (?:growth )?stage|which (?:growth )?stage|stages?|what point|what part|which part|which (?:irrigation|watering)|times?|why|periods?|weeks?|window|at (?:silking|tassel\w*|bloom\w*|flowering|heading|boot|squaring|peg\w*|pod\w*|grain fill)) /,
        WEIGHT = / (?:stand|tolerate|how bad|worse|critical|crucial|most|worst|sensitive|important|importance|least|hurts?|matters?|pays? off|can not|never|hardest|shortage|costs? me|counts?|susceptible) /, THIRST = / (?:water|waterings?|irrigat\w*|moisture|dry|drought|rain|stress\w*|thirsty|short|go without|do without) /;
      if (F.crop && has(/ (?:when|how late|how long|what stage|what date) .*(?:quit|stop|cut ?off|shut (?:it |the \w+ )?(?:off|down)|terminate\w*|turn off|last) .*(?:water|watering|irrigat\w*|pump\w*|pivot|well|drip) /) && !nN && !has(/ (?:fertigat\w*|feeding) /)) put("water.critical", 11, / (?:quit|stop|cut ?off|shut|terminate\w*|turn|last) /);
      const oneShot = / (?:only|just) (?:have |got |get |have got )*(?:\w+ )?inch(?:es)? .*(?:when|where|best|stage) | (?:(?:only|just|got|have) (?:have |got |enough |water |for )*(?:one|two|1|2|a single|a couple)|one last|a single|only one|limited) (?:\w+ ){0,2}(?:irrigations?|waterings?|shots?|passes|water|well|wells|pumping) | (?:one|1|single|two) (?:irrigation|watering)s? .*(?: or |when|where|which|jointing|boot|tassel\w*|silk\w*|bloom\w*|heading|squaring|flowering) | (?:only|just) .*(?:water|irrigate) .*(?:once|one time|twice|one more time) | (?:water|irrigate) .*(?:only|just) (?:once|one time|twice) /;
      if ((F.crop || F.context) && (has(TIMING) && has(WEIGHT) && has(THIRST) && !has(new RegExp(` when .*(?:plant|sow|drill) `)) && !has(/ (?:how much|how many) (?:water|inches|irrigation) /) || has(oneShot) && has(/ (?:when|what stage|which stage|where|best|or) /) || has(/ (?:critical|most sensitive) (?:growth |water |moisture )*(?:stage|stages|period|periods|time|times|window) /) || has(/ (?:least afford|not (?:go|get|be|run) (?:dry|short|thirsty)) /))) {
        put("water.critical", 11, / (?:critical|most|worst|sensitive|important|afford|hurts?|matters?|dry|least|stage|crucial|when) /); kill("drought.now", "drought.history", "rain.recent", "forecast.rain", "temp.recent", "no.diagnosis");
      }
    }

    if (F.gpm && nN && W("water.need") && !has(/ (?:keep up|enough|supply|inches|how much water|water (?:use|need|needs|does)) /)) kill("water.need"); // the well is told, the nitrogen asked for

    /* what is grown, what it makes */
    const GROW = "(?:grow|grows|grown|growing|raise|raised|raises|farm|farmed|plant|planted|planting|produce|produced)";
    if (has(new RegExp(` (?:what|which) (?:crops?|all|kind of crops|kinds of crops|do (?:they|people|folks|farmers|most|you)|does everybody|else) .*${GROW}(?= )| (?:what|which) (?:is|are|gets?|was) (?:\\w+ ){0,3}(?:grown|planted|raised|farmed|produced)(?= )| what (?:does|do|is|are|did) @ (?:\\w+ ){0,3}${GROW}(?= )| what (?:se |is |are |do they |gets |all )?${GROW} (?:mostly |mainly )?(?:around|in|here|near|out here|por|aqui|@)| ${GROW} (?:the )?most| (?:cotton|corn|wheat|sorghum|peanuts?|rice) country | @ (?:main |top |major )?crops | crops (?:near |around |for )?@ | (?:top|main|major|common|biggest|leading|principal|number (?:one|1)|no 1|most (?:common|important|popular|planted)) (?:\\w+ )?crops?| (?:planted|harvested|crops?) (?:acres|acreage|area)| acreage |(?:how many|number of|total|most) acres (?:of|in(?! an? | one )|are|do|does|is|were)|^ acres of | crops (?:are|is|do|grown|in|around|here|of)| who grows | (?:much|a lot of|any) (?:corn|cotton|wheat|milo|sorghum|soybeans?|peanuts?|rice|alfalfa|potatoes|sunflowers?) (?:is |are |being |get |gets )?(?:grown|raised|planted|around|here|there|in @)|what grows `)) && !has(/ (?:how much (?:water|nitrogen|fertilizer)|critical) /)) put("crops.grown", 9, new RegExp(` (?:${GROW}|acres|acreage|crops?) `));
    if (F.crop && W("plant.date") >= 9 && has(/ (?:when|time|dates?|day|week|month|window|early|late|earliest|latest) /)) kill("crops.grown");
    if (has(/ (?:does|do|is|are) (?:anybody|anyone|people|folks|farmers|producers|growers|they|neighbou?rs|many|much) .*(?:grow|growing|raise|raising|farm|plant|grown) .*(?:here|county|area|@|there|state) /) && !has(/ when /)) put("crops.grown", 9, / (?:grow|growing|raise|raising|plant|farm|grown) /);
    if (has(/ (?:what|which) (?:crop |crops )?(?:should|can|could) (?:i|we|you) (?:\w+ )?(?:grow|plant|raise)|best crop/)) { put("crops.grown", 6, / (?:grow|plant|raise|crop) /); kill("plant.date"); }
    if (F.crop && !nN && !nP && !nK && !nO && !C.size && has(/ (?:average|averages|averaged|typical|normal|usual|county) /)) put("crops.yield", 7, / (?:average|averages|averaged|typical|normal|usual|county) /);
    if (F.crop && F.goalLike && !nN && !nP && !nK && !nO && !W("fert.all") && has(/ (?:about right|good|realistic|reasonable|normal|possible|too high|too low|doable|too much|achievable|decent|crazy|high|low|on par|common) /)) put("crops.yield", 8, / (?:right|good|realistic|reasonable|normal|possible|high|low|doable|much|achievable|decent|common) /);
    if (F.crop && has(new RegExp(` (?:county|area|region|state|country|@|anybody|anyone|they|people) (?:\\w+ )?(?:grow|grows|raise|raises|plant|plants|produce) `)) && !nN && !has(/ (?:when|yield|yields|bushels|bales|average|make|water|fertilizer) /)) put("crops.grown", 11, / (?:grow|grows|raise|raises|plant|plants|produce) /);
    const y = s.replace(/ (?:with|for|at|on|my|a|the|our|of|an?)? ?(?:\d[\d.]* ?\w* )?(?:yield goal|goal yield|target yield)(?= )/g, " # ");
    const yq = new RegExp(` (?:(?:average|usual|typical|normal|county|expected|good|historical|realistic|common|decent|state|what|past|past years|mean|recent|farm|nass|dryland|irrigated|corn|cotton|wheat|milo|sorghum|soybean|peanut|rice|alfalfa|potato|sunflower) (?:\\w+ ){0,3}yields?|yields? (?:\\w+ ){0,4}(?:average|usual|typical|here|county|history|around|last|past|per acre|in|like|data|for|been|look)|how (?:many|much) (?:bushels?|bales?|pounds|tons|lint|bu|cwt)? ?(?:\\w+ ){0,3}(?:does|do|did|will|can|would|should) (?:\\w+ ){0,5}(?:make|makes|yield|average|produce|cut|made|get|off|expect)|what (?:does|do|did|will|can|should|would) (?:\\w+ ){0,4}(?:make|yield|average|produce|cut)|(?:corn|cotton|wheat|milo|sorghum|soybeans?|beans|peanuts?|rice|alfalfa|potatoes|sunflowers?) (?:averages|makes|yields|produces)|yield potential|how (?:well|good) (?:does|do|did) (?:\\w+ ){0,4}(?:yield|do|produce)|(?:bushels|bales|tons|pounds) (?:per|an) acre (?:\\w+ ){0,3}(?:here|average|around|in|do)|(?:average|averages|averaging) (?:bushels|bales|tons))(?= )`);
    if (yq.test(y) && !has(/ how many gdd /) && (F.crop || F.noCrop || has(/ (?:yields?|bushels|bales|lint) /)) && !nN && !nP && !nK && !nO && ((s.match(/ (?:,|and) /g) || []).length > 2 || !has(/ (?:fertilizer|rain|water|irrigation|solids|soil loss) /))) put("crops.yield", 9, / (?:yields?|make|makes|average|produce|cut|made|bushels|bales|tons|get) /);
    if (has(/ (?:what|which|good|realistic|reasonable|set (?:a|my)) (?:\w+ )?(?:yield goal|goal)(?= )/) && !nN && !nP && !nK) put("crops.yield", 8, / goal /);

    /* the meaning of a word */
    // T and K, the two numbers of a soil in the erosion equation: the word, with this soil's own value
    const tk = has(/ (?:sheet|rill|slop\w*|terrac\w*|rusle\w*|usle|estimate) /) ? null : / (?:t (?:value|factor)|soil loss tolerance|tolerable soil loss) /.test(s) ? "t value" : / (?:k (?:value|factor)|kf|kw|erodibility factor) /.test(s) ? "k factor" : null;
    if (tk) { F.term = tk; kill("basin.loss", "wind.risk", "soil.type", "soil.depth"); put("define", 14, / (?:t|k|kf|kw|soil|tolerable|erodibility) (?=value|factor|loss|here|of|\||$)/); }
    const D = !tk && defined(s, F); if (D) { F.term = D.term; add("define", D.w, D.at === undefined ? true : new RegExp(` ${reEsc(D.word)}(?= )`)); }
    if (theApp && !C.size) put("help.what", 7, true);
    soft(s, C, F, put);
    // an animal named and nothing else asked for in clear words
    if (W("no.livestock") === 4 && ![...C].some(([k, c]) => k !== "no.livestock" && c.w >= 7)) add("no.livestock", 9, true);
    return C;
  }

  /* A sick crop in any words: whose it is, what it is or does, and a word that no healthy crop is told with. Its rate would be
     an answer to another question. "My corn is irrigated", "is up", "is behind soybeans" say how it stands, not how it looks */
  const OF_CROP = "(?:(?:cotton|corn|sorghum|wheat|soybeans|peanuts|sunflowers|rice|alfalfa|bermuda|potatoes)(?: (?:crop|leaves|leaf|plants?|ears|heads|field|stand|rows))?|crops?|leaves|leaf|plants?|stalks|ears|bolls|pods|seedlings|squares|tillers|roots|tops|tips)";
  const DEGREE = "(?:(?:a|all|so|very|really|kind of|sort of|kinda|still|just|getting|turning|going|too|bit|little|pretty|some|starting|to|turn|look|looking|like|way|now|been|mostly|half|quite|this|year|here|it|and|thin|tall) ){0,4}";
  const SICK_WORD = "(?:pale\\w*|light (?:green|colou?red|yellow)|hungry|starv\\w*|washed out|bronz\\w*|chloro\\w*|burning up|burn(?:ed|t) up|fad(?:ing|ed)|los(?:ing|t) (?:its |their )?colou?r|stressed|thin|patchy|drying (?:up|out)|dried up|struggl\\w*|rusty|rolling(?: up)?|rolled(?: up)?|leaning|downhill|backwards|weak|sad|limp|dull|bluish|yellow\\w*|yello|purpl\\w*|reddish|spotty|tattered|ragged|stalled|skimpy|scrawny|runty|bad|awful|terrible|horrible|poorly?|funny|weird|rough|off colou?r|not right|tired|no colou?r|wilt\\w*|flagging|suffering|dwarfed|misshapen|twisted|skippy|sickly|sick|stunted|dying|dead|ugly|unhealthy|hurting)(?! (?:land|soil|dirt|ground|clay|sand|point|price|market))";
  const SICK_RE = [new RegExp(` (?:my|our) (?:whole )?(?:fields?|stand) (?:is|are) ${DEGREE}(?:sad|sick|sickly|dying|dead|pale|yellow\\w*|hungry|wilt\\w*|unhealthy|stunted|purpl\\w*)(?= )`), new RegExp(` ${OF_CROP} (?:\\w+ )?(?:is|are|looks?|looking|seems?|turn(?:s|ed|ing)?|got|gets?|getting|has|have|went|gone|going|stays?|came up|this) ${DEGREE}${SICK_WORD}(?= )`),
    new RegExp(` (?:pale|light green|chlorotic|washed out|stunted|sickly|hungry|bronze|bronzed|yellowish|yellow|purple|striped|wilted) ${OF_CROP}(?= )`),
    new RegExp(` ${OF_CROP} (?:\\w+ )?(?:quit|stopped|(?:will|is|are|does|do|has|have|can|did) not|not) (?:(?:been|be|really|even|hardly|want to|wanting to) )?(?:grow\\w*|fill(?:ing)?|head(?:ing)?(?: out)?|com(?:e|ing) (?:up|on|along|out)|doing (?:well|good|right|much|anything|any good)|do (?:well|good|right|much|anything)|green\\w*|tiller\\w*|bloom\\w*|setting|cut out|mak(?:e|ing) (?:ears|bolls|heads|pods|squares)|tak(?:e|ing) off|look(?:ing)? (?:good|right|well)|develop\\w*|mov(?:e|ing)|perk\\w*|recover\\w*|emerg\\w*|right|healthy|thriv\\w*)(?= )`),
    new RegExp(` (?:leaves|leaf|tips|tops|heads|ears|bolls|plants) (?:are |is |have |keep |keeps |all |started |starting )*(?:roll\\w*|curl\\w*|droop\\w*|wilt\\w*|fir(?:ing|ed)|dropp\\w*|falling|dying|drying|browning|yellowing|cupping|bleaching)(?= )`)];
  SICK_RE.push(new RegExp(` (?:pale|chlorotic|bronzed?|yellow(?:ish|ed)?|purple|striped|striping|burnt|burned|brown) (?:(?:cotton|corn|sorghum|wheat|soybeans?|peanuts?|sunflowers?|rice|alfalfa|bermuda|potato(?:es)?) )?(?:leaves|leaf|tips|tops|heads|ears|bolls|plants|seedlings|stalks)(?= )`),
    new RegExp(` ${OF_CROP} (?:\\w+ )?(?:(?:has|have|is|are|all|just|really) )*(?:lost|losing|loses|faded|fading|quit|quitting|stopped|stalled|died|dying|turning|tired|behind(?= (?:how|what|do|should|will|where|and|\\|))|short(?= (?:how|what|do|should|will|and|\\|))|off(?= (?:how|what|do|should|will|and|\\|)))(?= )(?! (?:the well|irrigat|water))`));
  const sickCrop = s => !/ (?:how|what) .*(?:look|looks) like | if (?:my|the) /.test(s) && SICK_RE.some(re => re.test(s));

  // What the sentence patterns above did not catch: the words alone. Sure only when one topic's words stand clearly
  // ahead and hardly a word is left that this file does not know; else they only say what is nearest.
  const SOFT_WORD = Object.entries({
    "fert.n": "nitrogen=3 topdress=2 sidedress=2", "fert.p": "phosphorus=3", "fert.k": "potash=3", "fert.other": "sulfur=3 zinc=3 boron=3 lime=3 limestone=3 gypsum=3 micronutrients=3 micronutrient=3 manganese=2",
    "fert.all": "fertilizer=3 nutrients=2 nutrient=2 feed=1 apply=1 spread=1", "fert.buy": "urea=3 uan=3 dap=3 anhydrous=3 ammonia=3 litter=2 manure=2 gallons=1", "fertig.split": "fertigation=4 fertigate=4 inject=2 injection=2",
    "plant.date": "sprig=2 sprigging=2 planting=2 plant=1.5 sow=2.5 sowing=2.5 drill=1.5 seeding=2 late=1 early=1 window=1", "plant.insurance": "insurance=3 insured=3 rma=4 coverage=2", "stage.dates": "bloom=2.5 blooms=2.5 flower=2 tassel=2.5 maturity=2.5 mature=2.5 heading=2.5 silk=2.5 squaring=2.5 squares=2.5 harvest=2 gdd=3 stage=1.5 boot=2",
    "water.need": "irrigation=2 irrigate=2.5 irrigated=1 water=1.5 watering=2 pump=2 gpm=2 well=1 et=2.5 inches=1", "water.critical": "critical=2 stress=2 stage=1.5 sensitive=2", "freeze.dates": "freeze=3 frost=3 freezes=3 frosts=3",
    "crops.grown": "crops=2 grown=2 grow=1.5 growing=1.5 acreage=3 acres=2 farmers=1", "crops.yield": "yield=2.5 yields=3 bushels=1.5 bales=1.5 average=.5 averages=1 produce=1", "soil.type": "soil=2 soils=3 dirt=2 ground=1 land=.5 clay=2 sand=1.5 sandy=2 loam=2.5 silt=2 blackland=3 gumbo=3 texture=3 series=2",
    "soil.ph": "ph=3 acid=3 acidic=3 alkaline=3 acidity=3", "soil.om": "humus=3 carbon=2.5", "soil.salt": "salt=3 salty=3 saline=3 salinity=3 salts=3", "soil.sodium": "sodium=3 sodic=3 sar=3", "soil.cec": "cec=4", "soil.minerals": "minerals=3 iron=2 calcium=2.5 magnesium=2 copper=2",
    "soil.depth": "caliche=3 bedrock=3 rock=2.5 hardpan=3 layers=2 layer=1.5 roots=2 topsoil=2 deep=1.5 depth=2 shallow=2.5 thick=1.5 horizon=3", "soil.moisture": "moisture=3 wet=1.5 muddy=3 damp=3 subsoil=1.5", "soil.water": "capacity=1.5 holds=1.5 hold=1.5 store=1.5 stores=1.5",
    "soil.cover": "cropland=2.5 grassland=2.5 rangeland=2.5 pasture=1.5 landcover=4", "basin.water": "watershed=4 watersheds=4 huc=4 runoff=3 river=2 creek=2 drains=2.5 drain=2.5 drainage=2.5 basin=3 playa=2", "basin.loss": "wash=2 washes=2 steep=2 rusle=4 gully=3 gullies=3 slope=1.5 erosion=1.5 washing=2",
    "wind.risk": "blow=1.5 blowing=1.5 blows=1.5 erosion=2 erodible=3 dust=2 dusty=2 weg=4", "wind.practice": "windbreak=4 windbreaks=4 shelterbelt=4 shelterbelts=4 residue=3 stubble=3 covercrop=3 covercrops=3 notill=3 striptill=3 mulch=2 sandfight=4", "wind.when": "windiest=2.5 dustiest=2.5 month=1 months=1 season=1", "wind.speed": "wind=1.5 windy=2.5 gust=3 mph=2.5", "wind.dir": "direction=2.5 prevailing=3",
    "drought.now": "drought=3 dry=1.5", "drought.history": "driest=2 drought=1.5 history=1 worst=1", "rain.recent": "rain=1.5 rained=3 snowed=2.5", "rain.normal": "rain=1.5 normal=1.5 average=1.5 wettest=3 rainiest=3 driest=1.5 normally=1", "forecast.rain": "rain=1.5 storm=2 storms=2 snow=2 raining=2.5 umbrella=2", "forecast.week": "forecast=3 weather=2.5 temperature=1.5 tomorrow=2 tonight=1.5 cold=1 hot=1 weekend=1.5",
    "temp.recent": "temperature=2 hot=1.5 hottest=3 coldest=3 cold=1.5 warm=1.5 degree=1.5 degrees=1.5 yesterday=1", "outlook": "outlook=3 winter=1 summer=1 spring=1 wetter=1 drier=1 warmer=1 season=1", "help.download": "download=4 export=4 csv=4 excel=4 file=2.5 files=2.5 spreadsheet=4", "help.units": "units=3 metric=4 celsius=4 fahrenheit=4 hectares=2", "help.sources": "source=3 sources=3 data=1.5 numbers=1.5 accurate=3 cite=4 agency=2 updated=3", "help.map": "map=2.5 maps=2.5 satellite=2 draw=2.5 zoom=3 pin=2 layer=1.5 layers=1.5 outline=2 boundary=2", "help.what": "app=2.5 site=1.5 website=2.5 tool=1.5",
  }).map(([k, w]) => [k, Object.fromEntries(words(w).map(x => { const [a, b] = x.split("="); return [a, +b]; }))]);
  const PLAIN = setOf("date dates here there place field farm county area year years please tell show me about our us they them their there these those good bad best right now just some any all more most less than then so too also really been being going go get gets got make makes want wants like know say says think thing much many lot kind out up down off over under around through between per acre acres pound pounds foot feet percent need needs use uses using rate rates amount level high low highest lowest big small usually often still yet ever never only same other another each every one two three new old hey hi hello thanks people folks somebody anybody everybody because while after before during since until crop crops here's lets let see look looking find found give gives put take takes come comes came work works working happen happens might may must did done doing its today week month day days time times wondering question ask asking guess maybe probably actually well okay ok yes no help idea ideas may");
  function soft(s, C, F, put) {
    let best = 0; for (const c of C.values()) best = Math.max(best, c.w);
    if (best >= 5) return;
    const w = s.replace(/ how many units /, " ").replace(/[|,@~]/g, " ").trim().split(/\s+/), pts = [], known = new Set();
    for (const [k, words_] of SOFT_WORD) { let n = 0; for (const x of new Set(w)) if (words_[x]) { n += words_[x]; known.add(x); } if (n) pts.push([k, n]); }
    if (!pts.length) return;
    pts.sort((a, b) => b[1] - a[1]);
    const odd = w.filter(x => x.length > 2 && !CROP_WORD.test(x) && !known.has(x) && !PLAIN.has(x) && !EN_SMALL.has(x) && !/^\d/.test(x)).length;
    const clear = pts.length === 1 && pts[0][1] >= 2 && odd <= 1 && w.length > 1 && w.length < 9 || pts[0][1] >= 3 && (!pts[1] || pts[0][1] - pts[1][1] >= 1) && odd <= 1 && w.length > 1 && w.length < 16;
    pts.slice(0, 3).forEach(([k, n], i) => { const have = (C.get(k) || { w: 0 }).w, to = i === 0 && clear ? 6.6 : 3 + Math.min(1.4, n / 4); if (to > have) put(k, to - have, true); });
  }

  // "what does CEC mean", "what is caliche", "P2O5 the same as phosphorus": the term asked about, and how sure that is
  function defined(s, F) {
    const t = s.replace(/ (?:exactly|really|actually|even|(?:the )?(?:heck|hell)|in the world|on earth|so called|the term|term|word|the word)(?= )/g, "").replace(/ (?:the )(?=(?:little|letter) )/g, " ");
    const term = x => { const w = x.replace(/^(?:the|a|an|is|are|does|do|by|of|to|my|this|that|el|la|little|letter|i get)\s+/g, "").replace(/\s+(?:mean|means|stand|in|for|and|to|really|please|like|on|of)\s*$/g, "").trim(); const k = TERM_ONE.find(q => q[1].test(w)); return k ? k[0] : null; };
    const loose = x => { const m = TERM_RE.exec(` ${x} `.replace(/\s+/g, " ")); if (!m) return null; const all = []; for (const [k, r] of TERMS) { const q = new RegExp(`(?<![a-z0-9])(?:${r})(?![a-z0-9])`).exec(x); if (q) all.push([k, q[0], q.index]); } all.sort((a, b) => a[2] - b[2] || b[1].length - a[1].length); return all[0] || null; };
    const own = / (?:here|my|our|this (?:place|field|soil|farm|spot|location|point|county|ground|area)|on this|at this|for (?:corn|cotton|wheat|milo|sorghum|soybean|peanut|rice|alfalfa|potato|sunflower)|@) /.test(s);
    let m;
    if ((m = / (?:what does it mean (?:when|if)|what do (?:they|you) mean (?:when|by)|what is meant by) (.{1,70})/.exec(t))) { const l = loose(m[1]); if (l) return { term: l[0], word: l[1], w: 14, at: 1 }; }
    if ((m = / what does mean (.{1,50}?)(?: \||,| $| and )/.exec(t)) || (m = / what (?:does|do|is|are)? ?(.{1,60}?) (?:mean|means|stand for|stands for|meant by)(?= )/.exec(t)) || (m = / (?:meaning|definition) of (.{1,50}?)(?: \||,| $| and )/.exec(t)) || (m = / (?:define|defines) (.{1,50}?)(?: \||,| $| and )/.exec(t)) || (m = / what do you mean by (.{1,50}?)(?: \||,| $)/.exec(t)) || (m = / (?:what is|whats) (?:the )?meaning of (.{1,50}?)(?: \||,| $)/.exec(t))) {
      const l = loose(m[1]);
      if (/ (?:drought|wind|rain|yield|el nino|la nina|this|that|it) .*(?:mean|means) /.test(t) && !l) return null;
      if (/el nino|la nina/.test(m[1]) && /(?:we|will|wetter|drier)/.test(t)) return null;
      const txt = m[1].replace(/^(?:the|a|an|el|la)\s+/, "").trim();
      if (!l && txt.split(" ").length > 4) return null;
      return { term: l ? l[0] : txt, word: l ? l[1] : txt, w: 14, at: 1 };
    }
    if ((m = / what is (?:a |an )?(d[0-4])(?: drought)?(?: level| category| class| rating)? (?:$|\||,|and )/.exec(t)) && !own) return { term: "drought classes", word: m[1], w: 14, at: 1 };
    if ((m = / ([a-z0-9]+(?: [a-z0-9]+){0,2}) (?:stands? for|means?) what /.exec(t))) { const l = loose(m[1]); return { term: l ? l[0] : m[1].trim(), word: l ? l[1] : m[1].trim(), w: 13, at: 1 }; }
    if ((m = / (?:difference between|differ from|different from) (.{1,60})/.exec(t)) || / (?:what is|whats) (?:the )?difference /.test(t) && (m = /^(.*)$/.exec(t))) { const l = loose(m[1]); if (l) return { term: l[0], word: l[1], w: 14, at: 1 }; return null; }
    if ((m = / (?:what is (?:that|it|this)|what does (?:that|it|this) mean|what that is|what that means)(?: thing)? (?:\||$)/.exec(t)) && !own && !/ (?:wilt\w*|yellow\w*|dying|died|dead|sick\w*|spots?|spotted|holes?|curl\w*|stunted|droop\w*|chewed|eating) /.test(t) && (m = loose(t.slice(0, m.index + 1)))) return { term: m[0], word: m[1], w: 14, at: 1 };
    if ((m = / what is an? (.{1,40}?) of (?:water|rain|soil|dirt|land|irrigation) (?:\||$)/.exec(t))) { const l = term(m[1]); if (l) return { term: l, word: m[1], w: 14, at: 1 }; }
    if ((m = / what (?:does|do) (?:the |a |an )?(.{1,30}?) (?:measure|tell|show|indicate|describe|represent|stand for)(?= )/.exec(t)) && !own) { const l = loose(m[1]); if (l) return { term: l[0], word: l[1], w: 13, at: 1 }; }
    if ((m = / what does it mean (?:when|if|for) .{1,40}? (?:is|are|be|has|have) (\w+(?: \w+)?)/.exec(t))) { const l = loose(m[1]); return { term: l ? l[0] : m[1].trim(), word: l ? l[1] : m[1].trim(), w: 13, at: 1 }; }
    if ((m = / (.{2,30}?) (?:the )?same (?:thing )?as /.exec(t))) { const l = loose(m[1]) || loose(t); if (l) return { term: l[0], word: l[1], w: 12, at: 1 }; }
    if ((m = / explain (?:to me |what )?(?:the |a |an )?(.{1,60})/.exec(t)) && !own) { const l = loose(m[1]); if (l && l[2] < 14) return { term: l[0], word: l[1], w: 13, at: 1 }; }
    if ((m = / what (?:is|are) (a |an |the |this |these )?(.{1,40}?)(?: \||,| $| and | like im | in (?:plain|simple|english|corn|cotton|wheat|sorghum|soybeans|peanuts|rice|a soil|soils?|farming|agriculture|irrigation|ag) | anyway| for a | supposed to)/.exec(t))) {
      const k = term(m[2]), l = k ? [k, m[2]] : null;
      // "what is the pH" asks this place's value; "what is pH" and "what is a pH" ask the meaning
      const value = /^(?:ph|cec|ec|sar|esp|organic matter|soil texture|field capacity|wilting point|available water|weg|i value|k factor|t value|c factor|curve number|huc|watershed|hydrologic group|et0|gdd|base saturation|normal|drought|prevailing wind|gust|map unit|soil series|runoff|yield goal|growing season|freeze)$/;
      if (l && !own && !(m[1] && /the|this/.test(m[1]) && value.test(k))) return { term: k, word: m[2].replace(/^(?:the|a|an) /, ""), w: 12, at: 1 };
      if (l && !own) return null;
      if (!l && m[1] && /^an? $/.test(m[1]) && / what is an? \w+(?: \w+)? (?:\|)? ?$/.test(t) && !/ (?:good|normal|typical|safe|reasonable|decent|average) /.test(t)) return { term: m[2], word: m[2], w: 7, at: 1 };
    }
    // "what is caliche, and how far down is it here"
    if ((m = / what is (\w+(?: \w+)?) (?:,|and|\|)/.exec(t))) { const k = term(m[1]); if (k && !/^(?:ph|cec|ec|sar|organic matter)$/.test(k)) return { term: k, word: m[1], w: 12, at: 1 }; }
    return null;
  }

  // a topic that takes in the other when both are named: the first is the question
  const OVER = { "plant.insurance": ["plant.date", "stage.dates"], "fertig.split": ["fert.n", "fert.p", "fert.k", "fert.all", "fert.buy", "water.need", "stage.dates", "water.critical"], "fert.buy": ["fert.n", "fert.p", "fert.k", "fert.all", "fert.other"],
    "fert.n": ["fert.all", "crops.yield", "soil.moisture"], "fert.p": ["fert.all", "crops.yield"], "fert.k": ["fert.all", "crops.yield"], "fert.other": ["fert.all", "soil.minerals", "soil.ph"], "fert.all": ["crops.yield"],
    "water.critical": ["water.need", "stage.dates", "drought.now", "rain.recent", "plant.date"], "drought.history": ["drought.now", "temp.recent"], "wind.practice": ["wind.risk", "wind.speed", "wind.dir", "basin.loss", "wind.when", "soil.type"],
    "wind.risk": ["soil.type", "forecast.week", "wind.speed", "drought.history"], "wind.when": ["wind.speed", "wind.risk"], "wind.dir": ["wind.speed", "wind.when", "wind.risk"], "basin.loss": ["soil.type", "rain.recent", "basin.water"], "soil.water": ["soil.type", "water.need", "soil.depth", "soil.moisture"], "soil.moisture": ["drought.now", "plant.date", "soil.depth", "soil.type"],
    "stage.dates": ["freeze.dates", "crops.yield"], "plant.date": ["freeze.dates"], "help.download": ["soil.type", "soil.depth", "temp.recent", "rain.recent", "forecast.week", "basin.water", "help.map", "rain.normal", "wind.speed", "help.sources", "help.what", "soil.moisture"], "help.map": ["help.download", "soil.type", "help.what", "soil.depth", "soil.cover", "basin.water", "wind.speed", "drought.now", "rain.recent"], "help.units": ["temp.recent", "forecast.week", "soil.water", "rain.recent", "help.sources", "soil.depth", "wind.speed", "fert.n"],
    "help.sources": ["rain.recent", "rain.normal", "forecast.week", "forecast.rain", "soil.type", "temp.recent", "wind.speed", "help.map", "drought.now", "fert.n", "fert.all", "help.what", "basin.water"], "outlook": ["forecast.week", "forecast.rain", "rain.normal", "drought.now", "temp.recent"], "soil.n": ["fert.n", "fert.buy", "soil.type", "soil.depth"], "soil.cover": ["crops.grown", "soil.type"], "soil.depth": ["soil.type"],
    "crops.yield": ["crops.grown", "rain.normal", "temp.recent", "drought.now", "drought.history"], "rain.normal": ["rain.recent", "forecast.rain"], "soil.salt": ["water.need", "soil.type"], "freeze.dates": ["temp.recent", "forecast.week"], "forecast.week": ["temp.recent"], "crops.grown": ["plant.date", "soil.type"], "soil.sodium": ["soil.type", "water.need"], "soil.cec": ["soil.depth", "soil.type"], "soil.om": ["soil.depth", "soil.type"], "soil.ph": ["soil.type"], "soil.minerals": ["soil.type", "soil.ph"] };
  // a question about the app itself takes in what it is about ("which model does the soil moisture come from")
  for (const k of ["help.sources", "help.units", "help.download"]) OVER[k] = [...new Set(OVER[k].concat(TOPICS.filter(t => !/^(?:help|no)\.|^(?:define|unclear)$/.test(t))))];
  // pairs asked for by two words of their own ("soil type and pH", "nitrogen and potash"): never taken in
  const ASKS_ITSELF = [["soil.type", / (?:soil|dirt) (?:type|series|name)|type of soil|texture|map ?unit/], ["soil.ph", / ph | acid/], ["soil.depth", / how (?:deep|thick) | (?:soil|rooting) depth /], ["freeze.dates", / (?:first|last|average) (?:\w+ )?(?:freeze|frost)/], ["plant.date", / (?<!final )planting (?:dates?|windows?) and /]];
  const USES_CROP = /^(?:fert\.|plant\.|water\.|stage\.|fertig\.|crops\.yield)/;

  const ASKING = / (?:how|what|when|which|where|who|why|does|do|did|is|are|was|were|can|could|will|would|should|has|have|need|needs|tell|show|give|want|explain|recommend\w*|rate|rates|or) /;
  function pick(s, C, F) {
    let L = [...C].map(([k, c]) => ({ k, ...c })).filter(c => c.w >= 3).sort((a, b) => b.w - a.w || b.top - a.top);
    const no = L.filter(c => c.k.startsWith("no.") && c.w >= 9);
    const def = L.find(c => c.k === "define" && c.w >= 12);
    if (no.length && !(def && !/no\.(?:pesticide|legal)/.test(no[0].k))) {
      // what the app does not answer goes first; two of them: pesticide, livestock, then the heavier
      no.sort((a, b) => b.w - a.w);
      return { topics: [no[0].k], sure: true, near: [] };
    }
    L = L.filter(c => !c.k.startsWith("no."));
    if (!L.length) return { topics: [], sure: false, near: [] };
    const over = new Set(), marks = [...s.matchAll(/ (?:,|\||and|plus) (?:and )?/g)].map(m => m.index), item = at => marks.filter(x => x < at).length;
    // "soil type, rainfall, frost dates, crops grown and yields": a list, and each word in it is asked for
    const items = s.split(/ (?:,|\||and|plus) (?:and )?/), listed = items.length > 2 && items.slice(1, -1).every(x => x.trim().split(" ").length < 4) && items[0].trim().split(" ").length < 7;
    for (const a of L) for (const b of OVER[a.k] || []) {
      if (listed && L.some(c => c.k === b && c.top >= 7 && item(c.at + 1) !== item(a.at + 1))) continue;
      const x = L.find(c => c.k === b); if (!x || over.has(a.k)) continue;
      if (a.w + 1 < x.w && a.w < 9 || a.w < 5) continue;
      const own = ASKS_ITSELF.find(p => p[0] === b);
      if (own && own[1].test(s) && / (?:and|plus|also|,|\|) /.test(s) && /^(?:soil|plant)\./.test(a.k)) continue;
      over.add(b);
    }
    L = L.filter(c => !over.has(c.k));
    if (def) { // the meaning, and with it what else was asked in words of its own
      const rest = L.filter(c => c.k !== "define" && c.top >= 8 && / (?:,|and|\|) .*(?:how|when|where|what|does) /.test(s.slice(def.at)));
      const second = rest.filter(c => /^(?:soil\.depth|soil\.ph|soil\.cec|soil\.salt|soil\.type|soil\.water|water\.need|wind\.risk|stage\.dates|drought\.now)$/.test(c.k) && / (?:here|this|my|our|@) /.test(s.slice(def.at)));
      return { topics: ["define", ...second.slice(0, 1).map(c => c.k)], sure: true, near: L.filter(c => c.k !== "define").slice(0, 3).map(c => c.k) };
    }
    // "caliche ground and high pH, does cotton there need more phosphate": what is told before the question is no question
    const cuts = [...s.matchAll(/ [,|] /g)].map(m => m.index), part = at => cuts.filter(x => x < at).length;
    if (cuts.length && L.length > 1) {
      const parts = s.split(/ [,|] /), asks = i => ASKING.test(` ${parts[i] || ""} `), last = Math.max(-1, ...L.filter(c => c.top >= 7 && asks(part(c.at + 1))).map(c => part(c.at + 1)));
      if (last > 0) L = L.filter(c => part(c.at + 1) >= last || asks(part(c.at + 1)) || (parts[part(c.at + 1)] || "").trim().split(" ").length < 3);
    }
    const top = L[0], strong = L.filter(c => c.top >= 7);
    if (top.w < 5) return { topics: [], sure: false, near: L.slice(0, 3).map(c => c.k) };
    if (strong.length > 1) {
      // two things asked for: each has words of its own, with a joining word or a new sentence between
      const S = strong.slice(0, 8).sort((a, b) => a.at - b.at), multi = [S[0]];
      for (const c of S.slice(1)) {
        const p = multi[multi.length - 1], gap = s.slice(Math.min(p.end, c.at), c.at + 1);
        if (c.at > p.at && (/ (?:and|plus|also|,|\||or|with|y|then) /.test(` ${gap} `) || /^(?:fert|soil)\.(?!type)/.test(c.k) && /^(?:fert|soil)\.(?!type)/.test(p.k) && topOf(c.k) === topOf(p.k))) multi.push(c);
      }
      if (multi.length > 1) return { topics: multi.slice(0, 3).map(c => c.k), more: multi.slice(3).map(c => c.k), sure: true, near: L.filter(c => !multi.includes(c)).slice(0, 3).map(c => c.k) };
      if (top.w - strong.filter(c => c !== top)[0].w < 2) return { topics: [], sure: false, near: L.slice(0, 3).map(c => c.k) };
    }
    if (top.w < 6.5 && L[1] && top.w - L[1].w < 2) return { topics: [], sure: false, near: L.slice(0, 3).map(c => c.k) };
    return { topics: [top.k], sure: true, near: L.slice(1, 4).map(c => c.k) };
  }

  /* ---------- 7. what people say ---------- */
  // Practice questions by topic: the crop is written "crop", a number "#", the smallest words are left out. Each word, and each
  // pair of words, speaks for the topics it was said with. That opinion settles what the patterns above leave open, and where
  // it is strongly against them the app asks instead of answering. A question that is understood wrongly: write its words
  // here under its topic, or let "check.js --learn a-file.json" do it.
  // SAID-START
  const SAID = `
fert.n: # # # bale irrigated crop what nitrogen rate do recommend/# acres crop how much nitrogen/# bale crop at nitrogen/# bu crop on # acres # percent uan how much nitrogen do need/# bu dryland crop nitrogen please/# bushel dryland crop nitrogen/# cwt crop under pivot nitrogen/# pounds nitrogen enough for crop/# units nitrogen too much for crop/bale half dryland crop over by how much nitrogen/ballpark nitrogen for crop/been farming outside # years just put in drip want # bales what nitrogen look like/can get by with # pounds nitrogen on crop/can skip nitrogen on crop year/client in wants nitrogen recommend for dryland crop/crop # bushels nitrogen/crop all crop how much nitrogen after each cut/crop crop # tons nitrogen/crop needs how much nitrogen/crop nitrogen/crop nitrogen by yield goal/crop nitrogen following crop/crop nitrogen how much when/crop nitrogen in #/crop nitrogen near/crop nitrogen needs/crop with irrigation nitrogen recommend/do crop need any nitrogen at all/do crop need nitrogen/do not have well how much nitrogen for crop/does crop need as much nitrogen as crop/does crop need nitrogen/does crop respond to extra nitrogen/dryland crop at what would do for nitrogen/how do figure nitrogen for crop/how heavy should go with nitrogen on crop/how many pounds actual nitrogen for crop without any irrigation/how many pounds nitrogen acre dryland crop/how many pounds nitrogen apply al crop for # bushels/how many units does crop want/how much nitrogen do need to grow crop/how much nitrogen does crop need to make crop/how much nitrogen for # pounds lint crop/how much nitrogen for crop/how much nitrogen on crop/how much nitrogen on crop relying on rain only/how much nitrogen on irrigated crop/how much nitrogen should applied to irrigated crop in/how much nitrogen should go on crop after jointing/if plant crop behind crop how much nitrogen will need/landlord wants to know how much nitrogen put on crop/morning farm north with dad # acres mostly drip crop had good year thinking pushing for # bales next season how many pounds nitrogen should plan on/neighbor puts # pounds nitrogen on crop right/nitrogen budget for crop/nitrogen for crop/nitrogen for crop # inch rows/nitrogen for crop at/nitrogen for crop if can not water/nitrogen for crop instead crop/nitrogen for crop never gets irrigated/nitrogen for crop on dry corners/nitrogen guidelines for crop/nitrogen irrigated crop/nitrogen on # pounds crop/nitrogen per cutting for crop/nitrogen rate irrigated crop/nitrogen removal crop crop/nitrogen timing on crop how much in fall versus spring/ok got pivot with crop on hoping for two hundred bushel how many pounds nitrogen/one bale dryland crop nitrogen/pounds nitrogen for # pounds crop/put down # gallons # on crop already do need more nitrogen/recommend nitrogen for irrigated crop/shooting for # bushel crop nitrogen/sidedress nitrogen on crop how much/soil test shows # ppm nitrate # bu crop how much more nitrogen/spring nitrogen on crop/tell nitrogen rate for crop in kilograms/topdress crop how much/total nitrogen for long grain crop near/usually make # bushel crop how much nitrogen/what fertilizer do need on dryland crop out by/what kind nitrogen rate folks using on crop/what nitrogen requirement # bushel crop crop/what reasonable nitrogen program for dryland crop/why does crop need much nitrogen/worth topdress nitrogen on thin crop
fert.p: # ppm phosphorus enough for crop/caliche ground high ph does crop there need more phosphorus/crop phosphorus recommend/do crop want phosphorus/does dryland crop ever need phosphorus/how many pounds phosphorus by acre for crop dryland/how many pounds phosphorus does crop need/how much phosphorus should go on crop each year/mehlich # phosphorus # ppm on crop field in any phosphorus justified/phosphorus for # bale irrigated crop/should run phosphorus down drill with crop/soil test came back low phosphorus how much phosphorus for crop/soil test says # on phosphorus what do put out for crop/starter phosphorus needed on crop/what about phosphorus on crop/what does # bu crop pull out in phosphorus/will crop pay back in yield for phosphorus just tell rate/will crop respond to phosphorus
fert.k: crop heavy potash user right how much/crop potash how much/cut about # ton crop here in how much potash should go back on/do crop plants need more potash/does crop need any potash/does crop pull lot potash out ground/how many pounds potash for crop/potash fertilizer for crop/potash for # bushel crop/potash worth putting on crop/sandy circle crop soil test potash # ppm how much potash/what potash rate does crop need/when does crop need potash
fert.other: boron on crop how much/calcium for crop/crop sulfur rate/do need zinc on crop ground/does crop ever need sulfur/does crop need iron/does crop need lime/does crop respond to boron zinc/gypsum at pegging crop rate/gypsum on crop how much when/gypsum rate for crop/how many tons lime for crop/how much lime do need to bring ph up to #/how much sulfur does # bu crop crop take up/iron chlorosis in crop what rate iron/lime for crop/magnesium for crop/micronutrients for crop/should lime before crop/should putting any micronutrients on crop/soil test says ph # on crop ground lime rate/striped crop on sandy ground zinc rate/sulfur requirement crop/tons lime per acre/what about boron for crop/what can put on crop for iron/will iron help crop/worth adding zinc to starter for crop/would put sulfur on irrigated crop in deep sand at what rate/zinc rate crop high ph soil/zinc test came back # what does crop need/zinc worth putting out on crop
fert.all: # bu irrigated crop all nutrients/cheapest way aside what does dryland crop need put on/client has two sections dryland crop outside wants complete fertilizer program what would npk look like/crop fertilizer/crop fertilizer guide/crop no water # bushel what should put down/crop under pivot what all do need to put out/do crop need any fertilizer/dryland crop fertilizer recommend/fertilizer for # bushel crop/fertilizer for crop/fertilizer rates for crop/give full fertilizer plan for crop/how do fertilizer crop/how should fertilizer crop/need fertilizer recommend crop # miles north/npk recommend for dryland crop/nutrient requirements crop/nutrients removed by crop hay/what do crop need besides water/what do crop take out ground/what do put on crop field spring/what does crop crop need in way nutrients/what does crop need to grow good/what does irrigated crop need for fertilizer/what fertilizer apply al crop/what fertilizer do put on crop/what fertilizer need crop with irrigation/what nutrients do crop require/what nutrients how much each for # bale drip crop/what should feed crop/what should put on crop ground at/what will take fertilizer wise to make # bale crop
fert.buy: # # # # # # for phosphorus/convert # pounds nitrogen to gallons # percent for crop/dap map which one/how do urea ammonium sulfate compare/how many acres will ton # # # cover/how many pounds actual nitrogen in ton # # #/how many pounds urea equals # units nitrogen/how much # # # per acre for crop/how much anhydrous should run ahead crop/how much dap gives # pounds phosphorus/how much does # # # put out per # pounds/how much nitrogen in cow manure/how much thirty two do need for crop/how much urea do need for crop/if need # pounds nitrogen on crop how many gallons # # #/pounds nitrogen in gallon #/should go with # # # # # # on crop/should use urea uan on crop/tons urea needed for # acres crop/uan better than urea/what best product to topdress crop with urea liquid/what blend do ask co op for on crop/what does # # # have in/what fertilizer should order for crop/what in # # #/what kind fertilizer do need to buy/what mix urea # # do need on crop/which fertilizer would give crop what needs
plant.date: best month to plant crop/can still plant crop after hail in june/crop drilling dates/crop need to in ground by when/crop planting/crop planting date/crop planting date for best yield near/crop planting dates/crop planting recommend dates/crop planting season/crop planting starts when/crop planting time/crop planting when/crop seeding dates/crop sowing date/date planting crop/date planting crop in/drilling crop what date/earliest safe date for crop at without getting bit/early crop planting date/fall spring for seeding crop/ground warm enough for crop/has planting window for crop opened yet/hit # today can plant crop now too cold still/how late can crop planted/how late can plant crop/how late can plant crop still make crop/how late too late for crop/how soon can start planting crop/if crop hails out june # can still plant crop/if plant crop first week may ok/insurance aside when would agronomically start planting crop at/june crop planting too late/last reasonable date to drill crop for grain/may # too late for crop/missed crop there still time to get crop in/neighbor planted crop march # not too early/optimum crop planting dates for/planting window dryland crop/productor pregunta when conviene plant crop for grano/should plant crop yet/soil # degrees can plant crop/soil temperature for planting crop about what date/too late to plant crop/typical crop planting window/what best week to plant crop here/what drop dead date for crop planting/what early for crop around here/what last date youd plant crop/what lateest can put crop in ground/what latest can drill crop/what month do plant crop/what planting dates for crop in county/what safe day to plant crop/what soil temperature should wait for with crop/what time year do sprig crop/what window on crop up here/when crop go in at/when crop normally planted/when do folks around plant crop/when do good farmers plant crop/when do growers usually start planting crop/when do most people sow crop here/when do start planting crop/when do they plant crop in/when everybody planting crop at/when plant crop/when planting crop/when planting crop in/when putting crop in around/when right time for crop planting/when should crop planted/when should have crop planted by/when to flood plant crop/when to plant crop/when to plant crop crop/when to plant crop rather than crop/when to seed crop/when too late to plant crop/wife says planting crop too early april #/will crop planted july # make before frost
plant.insurance: by what date does crop have to in for insurance/crop insurance deadline/crop late planting period/cutoff to still get crop insured/does insurance cover crop planted june #/final plant date crop/how long can wait on crop before lose coverage/how many days late can plant crop keep insurance/insurance planting dates for crop/june # past insurance date for crop/last day to plant crop with full coverage/what happens to insurance if plant crop after june #/when too late to plant crop still have full crop insurance
water.need: # gpm enough for half circle crop/acre feet water for crop/average water use per day crop in july/can grow crop with # gpm per acre/crop consumptive use/crop et by month/crop how much water/crop irrigation requirement in inches/crop under pivot total water for year/crop water demand at peak bloom/crop water requirement/do crop use lot water/does crop use more water than crop/et for drip irrigated crop/furrow crop out at how much water all season/gallons per minute per acre needed for crop/how many acre inches should plan on for crop/how many gpm do need for # acres crop/how many inches week do need on irrigated crop/how much do pump on crop/how much irrigation do crop require in season/how much irrigation does crop take/how much moisture does crop crop need in total/how much rain does dryland crop need to make crop/how much rain does take to make crop crop/how much should irrigate crop/how much water do need to flood crop/how much water does crop need/how much water for crop with drip instead pivot/how much water to grow crop/how much water will crop go through between tassel dent/how much water would crop crop use from planting to maturity/how thirsty crop compared to other crops/if only have # inches to pump on crop when should go on/irrigated crop water needs/seasonal et for # bu crop at/total irrigation for crop in dry year/water use crop vs crop vs crop/well makes # gallons minute on # acres crop enough/what daily water use crop at tassel/what does crop use for water in august/which uses less water crop crop/will # gpm well carry # acres crop
water.critical: critical water periods for crop/crop most important time for rain/if crop runs dry at tassel how bad compared to other times/if only have one irrigation for crop when should use/in what stage hurt most water stress al crop/limited well when should water crop/one irrigation on crop jointing boot/what growth stage crop suffers most from lack water/what stage should never let run dry/what week bloom can crop not stand drought/when do crop need rain most/when does crop need water worst/which stage most sensitive to dry weather in crop/why does everybody say crop can not go dry at silking
stage.dates: crop boot stage timing/crop gdd/crop growth stages by date/crop half bloom date/crop harvest date/crop heading date/crop maturity date/date tasseling for crop planted in mid april/expected open boll date for crop planted # #/gdd for crop far season/how far along should crop by june #/how long does crop take to mature/how long from planting to harvest on crop/how many days from tassel to maturity in crop/how many days to black layer for crop planted april #/how many gdd does crop need to bloom/how many gdd has crop gotten since planting may #/if plant crop may # when would flower/planted crop april # when should silk/r5 in crop about what date/what growth stage should crop in on july #/what stage should crop at now/when can strip crop/when crop ready to cut/when do crop flower/when do dig crop/when does crop cut out/when does crop hit boot/when does crop joint/when does crop tassel/when does crop usually bloom around here/when should crop at jointing/when should crop planted march # harvested/when should first square show up on crop/when will crop silk/when will stripping crop planted june #
fertig.split: crop fertigation schedule/got drip on # acres crop when do start feeding # when do quit/how many pounds nitrogen per week through drip on crop/how often apply nitrogen by pivot al crop how much/how often should fertigate crop/how should split nitrogen on irrigated crop/in season nitrogen injections for crop under pivot schedule/last date to run # through pivot on crop/nitrogen timing under pivot on crop by growth stage/should put half nitrogen down before planting crop rest through sprinkler/splitting nitrogen on irrigated crop/weekly nitrogen amount for drip crop/what percent nitrogen should go through drip on crop
freeze.dates: average last # degree freeze/earliest freeze on record here/first frost/frost dates/how early can freeze here/how late does freeze at/how likely early freeze to catch crop in october/how long growing season/how many frost free days do have/last freeze/last frost date/last killing frost/latest has ever frosted here in spring/median last spring freeze date for/there still chance freeze in april/typical last freeze/what day average last freeze/what earliest weve had freeze/what last date usually freezes in spring/what odds freeze after may #/when can count on no more frost for garden/when can expect first freeze fall/when clear frost/when does usually frost in fall/when frost season over/when safe from frost
crops.grown: biggest crop in/can crop grown far north/crop acres in/crops/crops in/does anybody still raise crop in/does county grow crop/how many acres crop in/mostly crop country crop/there any crop grown near here/there much crop raised around here anymore/too cold to grow crop here/too dry for crop here/top crops by planted acres in/what county main crop/what crops grow here/what do farmers here raise/what do folks grow around here/what do people farm out here mostly/what do they grow in/what does grow/what grown in/what known for growing/what mostly planted around here/what number one crop in county/what planted in county/what planting here/what principal crops county/which crop has most acres here/will crop grow here
crops.yield: # bushel crop normal here/# bushel dryland crop about right here/average crop yield last # years/crop yield/crop yield history/how have crop yields been last few years/how many bales does irrigated crop make in county/how much crop does acre make here/how much crop per acre do people get/how much yield crop here/irrigated crop yields/realistic to shoot for # bushel crop here/ten year average lint yield/tons per acre crop makes in county/typical crop yields/what can expect crop to make here/what county average for crop/what did crop average in #/what do irrigated crop fields yield in/what does crop usually make here/what does dryland crop make around here/what good crop yield for area/what has dryland crop averaged in/what kind yields do folks get on irrigated crop/what will dryland crop make here/what yield goal should use for crop/yield trend for crop here since #
soil.type: any good for farming/black land red land/blackland/bought farm last year what soils dealing with/clay loam/clay soil here/do have clay/does soil change across section/dominant soil/field mapped fine sandy loam acuff/for class need to know soil series here/give soil survey for spot/good dirt/good dirt poor dirt/ground heavy light/ground worth farming/how much clay in soil/how sandy field/land/land clay loam/main soils in/more sand more clay here/name soil at field/percent sand clay/sand silt clay percent/sandy clay here/show soil map unit/soil/soil at/soil clay/soil name/soil sandy/soil texture at point/soil type/soil type in/soils near/something else/tell about soil/tell what soil field has/texture surface layer/what best soil on farm/what color soil here why/what common soils around/what dirt/what farming on what soil/what ground like around/what kind dirt/what kind ground/what name dirt/what percentage soil sand/what soil/what soil called/what soil do have here/what soil here/what soil in/what soil on quarter/what soil there here/what soils make up section/what standing on soil wise/what texture soil/what type soil field/which map unit in/which soil/which soil series covers most/why does clay crack open in summer
soil.ph: blueberries want acid soil how acid mine/dirt sour/do have acid soil/does field need lime ph ok/ground here alkaline/ground sour/how acid/how acidic land/how alkaline ground/how high ph/ph too high here for crop/ph topsoil/ph value/soil acidic/soil acidity here/soil ph around/soil reaction here calcareous acid/what does soil survey say ph at surface/what soil ph on place/what surface ph should expect on clay loam/which ph soil/will soil need lime what ph
soil.om: how can get soil healthier/how do bring worn out ground back/how do build soil back up/how much carbon in soil/organic matter/soil organic carbon at point/there much humus in soil/ways to raise organic matter/what organic matter/what organic matter percentage/what would make dirt better
soil.salt: buenas tardes quisiera saber if soil field have much salt why water well sale salty plants not quieren crecer/do have salt problem/does ground have salinity problem/ds m for soil/ece for mapunit/electrical conductivity here/ground too salty for crop/hay field by has white patches where nothing grows water bad ground salty/how saline soil/how salty soil/salinity soil/salt going to issue on ground/soil saline/soil salinity level/soil salty/there salts in soil would hurt crop/what ec soil/why there salt on top ground here/will salt hurt crops on field
soil.sodium: do have sodium problem/does ground have sodium trouble/exchangeable sodium percent/how much sodium in soil/sar esp at location please grower has slick spots will not take water/sar for field/sar high enough to cause crusting/sar value for soil/sodic soil/sodicity/sodium adsorption ratio here/soil sodic/there too much sodium in soil
soil.cec: # good cec what mine/can soil hold much fertilizer what exchange capacity/cation exchange capacity/cec high low in soil/cec in top foot/cec value/does soil have good cec/how well does soil hold nutrients/nutrient holding capacity/what cation exchange capacity soil/what cec/what cec here/what does cec run on place/will ground hold on to nutrients do they leach
soil.n: before buy fertilizer how much nitrogen will soil give/does soil have any nitrogen left in/how much nitrogen already in soil/how much nitrogen does ground supply on own/how much nitrogen in ground here naturally/how much nitrogen in top foot soil/nitrogen content soil by depth/what total nitrogen stock in soil
soil.minerals: carbonates in soil/does soil have iron/does soil have lime in naturally/gypsum content soil/hot spots in crop field not enough iron in dirt too much lime/how much calcium in soil/how much potash in soil/how much zinc in soil/percent calcium carbonate at # feet/potash level in soil/soil deficient in zinc/soil minerals/there gypsum in soil/there much iron in ground/what kind clay minerals in soil at school/why dirt red here/why ground by school red
soil.depth: can crop roots get past four feet here/deep soil/depth topsoil/how deep soil/how deep to clay/how deep will roots go here/how far down before hit clay/how many feet soil before rock/how many layers does soil have/how thick topsoil/rooting depth soil/show soil layers/soil horizons here/soil shallow here/there bedrock close to surface/there caliche here/there clay pan/there hardpan in field/there restrictive layer/what depth soil/what layers soil here/what soil like at # feet down/what under top foot/where does clay start
soil.water: available water to # feet/awc for dominant soil at field/does dirt hold moisture good/does soil dry out fast/does soil hold water good/droughty soil/field capacity soil/how long can soil go between rain/how many inches water per foot soil/how much moisture will soil store in root zone/how much water available to plants in soil/how much water will ground bank/permanent wilting point soil/storage capacity soil in inches/water holding/water holding capacity/what awc/what field capacity here
soil.moisture: can get tractor in there too muddy/current soil moisture/did last weeks rain soak in how wet soil/do have good subsoil moisture/dry underneath/field fit to plant today/ground dry/have got full profile/how deep moisture right now/how does soil moisture now compare with normal/how dry soil/how moisture/how much moisture in ground/how much water in soil profile now/how soil moisture looking/rained # inches how wet soil now/root zone wetness percentile/soil dry right now/soil moisture map/subsoil dry/there any moisture in ground/too wet to get in field/top foot moisture/wet enough to plant
soil.drain: corner stays boggy/do need tile drainage here/does ground drain fast/does rain soak in just stand there/does water run off soak in here/ground prone to standing water/how long until ground dries out after rain/puddles stay for days on ground/soil well drained/water sits in low end/wet natured land/why bottom field always muddy after rain/would water stand in field
place.about: give rundown on farm/how far above sea level ground/how much does field fall/how steep hill/land here level/looking at buying land what like/new to place what like/tell what know about property/what area like/what closest town to spot/what coordinates field/what county does sit in/what lay land here/where exactly point/which county would
soil.cover: does nlcd call cropland/does show as crop ground pasture/field in grass crops/land cover/mapped as grassland/what does satellite say growing here/what growing on land/what land use here/what land used for
basin.water: does field drain to playa/field in ogallala brazos basin/how much runoff do get from big rain/how much runs off in # inch rain/how much water runs off field/how much will run off after # inch storm/huc # number for farm/name watershed/nearest stream/runoff from field/students want to know what aquatic system schoolyard drains to/tell watershed river feeds/watershed name/what basin in/what curve number here/what drainage basin/what huc in/what watershed/what watershed code/what watershed in/what watershed school in/when floods where does water off place go/where does rain falls here end up/which creek gets runoff/which huc8
basin.loss: eroding/erosion from rain on field/got gullies after last storm how much soil do lose/hillside eroding/how bad water erosion on hill/how bad will # inch rain wash field/how many tons soil per acre wash off field/how much dirt washes away in big rain here/how much soil losing to water/k factor for soil/sheet erosion rate/soil erosion by water/tons per acre soil lost to runoff on slope/usle soil loss for field/water erosion problem here/water erosion risk here/what controls water erosion here/will terraces help on slope
wind.risk: bad place for blowing dirt/could dust bowl happen again right here where live/does ground around here blow much/does soil blow easy/ground prone to blowing/how bad does ground blow/how bad will field blow in spring/how bad wind erosion on field/how erodible field/how likely dust storms here/how many tons soil can blow off field/how much does soil erode in wind/how much soil could lose to wind/land highly erodible/neighbor says place will blow true/too sandy to farm crop without blowing/weg value for field/what factor/what odds soil blows/what wind erodibility group for soils in/what wind erodibility group soil/will sandy field blow away/will soil blow/wind erosion here/wind erosion potential/wind erosion problem here/wind erosion risk at farm
wind.when: how long does windy season last/in months hace mas wind/march april windier/spring windier than fall/what months does wind really tear up out here/what windy months/when blowing season/when do get most dust/when do need to have cover on ground for wind/when does blowing usually quit in spring/when does wind blow most/when does wind erosion peak/when wind worst/when windiest around here/when worst dust storms/which month has most wind/which month should worry about sand most/which months blow hardest/windiest time year/windy season/worst month for blowing sand
wind.speed: always windy/average wind speed by month/does wind get over # here/highest wind gust/how fast does wind blow here/how hard does wind blow here in march/how many days year wind over #/how strong wind here/how windy/how windy yesterday/mean wind speed at site/top wind speed ever recorded here/what strongest wind in april/what typical gust here in april/what wind average out here in march/what wind like here/wind speed/windy enough here for wind turbine/windy place
wind.dir: does wind come out north in winter/how should line up windbreak/mostly southwest wind/prevailing wind direction in march/what side field should tree row go on/what way does wind blow here/what way should lay rows for wind/which direction should rows run to stop wind erosion/which way do strongest wind come from/wind rose
wind.practice: after strip crop there nothing left on ground sand gets up every february what would do to hold/best way to protect soil from wind/do windbreak work/emergency tillage for wind erosion how deep/ground blowing help/how do fix blowing field/how do handle blowing field right now/how do prevent wind lleve soil/how many rows trees for windbreak/how much cover do need for wind/how much residue do need to leave/how tall does stubble have to before actually slows down blowing soil/how to stop wind erosion/sand moving what fastest thing can do/should run sandfight/striptill notill better for blowing ground/what can plant to control blowing dirt/what do people do to hold their land in spring wind/what helps with blowing sand/what practices reduce wind erosion on sandy soils/will covercrop stop field from blowing in march/will windbreak help here/would leaving crop stalks standing keep ground from blowing
drought.now: abnormally dry/county in extreme drought/current drought conditions for farm/d2 d3 here/drought/drought in/drought just dry/drought level/drought map for county right now/drought over yet/drought status/dry in county/estamos in drought/has come out drought/how bad drought/how bad drought here/how bad drought in/how drought/how dry/how dry right now/how much in drought/in drought/officially drought yet/still in d3 did improve on weeks monitor/there drought/there drought ahorita in/what d level/what drought category in/what drought like/what drought looking like/what drought monitor say
drought.history: # drought year here/compare drought to #/drier now than in #/drought history for county/drought in last # years/granddad farmed place in fifties he always talked about how dry got back then remember # real well cause did not strip single acre now folks at coffee shop say every bit as bad anyway there somewhere can see how bad drought here going way back/history drought here/how bad #/how did # rank for drought/how does todays drought stack up against #/how long did last drought last/how many times have been in exceptional drought since #/how many weeks in d4 in #/how often do get drought/how often in extreme drought/longest stretch in d3 worse/past drought/percent time in drought/what year driest/when last bad drought/when worst drought here/which worse # #/worst drought on record
rain.recent: any rain in last # days/did get anything out storm last night/dry last month how much rain/has rained at place week/how many inches rain did get in september/how much did rain yesterday/how much rain far year/how much rain fell at farm week/how much rain have had since may #/how much rain in may/how much rain since january/how much rain since planting june #/how much rain year far/rain far month/rain last week/rain total at month/recent rain/what did get for rain last weekend/when last rain
rain.normal: # inches about normal for year here/above normal on rain/ahead behind on rain/average rain by month/do usually get rain in september/dry year compared to normal/how far behind normal rain since january # in/how many inches rain year do get/how many inches should have by now year/how much does rain here/how much rain do normally get/how much rain does take to normal here/how much rain falls here each year/how much rain should expect in june/how much rain year here/mean annual rain/normal for rain time year/rain average/rain below average year/rain deficit/students want to compare rain had in # with # can they see both years/what # year average rain/what normal rain at for july/what wettest month/which month gets most rain/which months wettest/wife says always rain more in september than in may what averages
temp.recent: above # yesterday/average high last week/cold winter/daily highs for last week/did freeze here last night/have been hotter than usual month/highs lows for past two weeks/how cold did get last night/how cold in february #/how hot did get yesterday/how many days hit # summer/how many days over # did have summer/how many hundred degree days far/how warm has month been compared to normal/last winter colder than normal/low temperature morning/overnight lows past week at some crop had just emerged/recent temperature/what high yesterday/what hottest day year/what temperature yesterday/what yesterday high low
forecast.week: # day forecast/any frost coming week/forecast/forecast for through weekend/going to freeze week/going to frost weekend/going to get cold sunday/going to hot tomorrow/going to stay hot/going to windy friday/good week to cut hay/highs lows next # days please/hourly forecast/how cold tonight/how cold tonight at crop jointing/how cold will get week/how hot will get tomorrow/how windy will tomorrow/should cover pipes tonight how cold/should worry about wind weekend/temperature forecast/there cold front week/there freeze coming/too windy to spray today/weather/weather forecast/weather in/weather tomorrow/weather week/what # day look like/what forecast/what friday look like/what going to like tomorrow/what low tonight/what supposed to do week/what temperature will night/what tomorrow high/what weather weekend/what will weather on saturday/will dry out enough to run planter next week/will freeze tonight/will hot next week/will wind blow tomorrow/will windy tomorrow
forecast.rain: any rain in forecast/do need umbrella tomorrow any rain/does look like rain/going to get rain/going to get rained out weekend/going to rain/going to stay dry weekend/how much moisture in forecast/how much rain in forecast/how much rain sunday/how much rain they calling for/rain chances/rain forecast/rain tonight/should expect rain before friday/should hold off watering rain coming/storm going to hit tomorrow/supposed to rain/there any rain on way/there rain week/they saying anything about rain weekend/what chance rain today/what odds rain friday in/when going to rain again/when will rain next/will get any moisture week/will get rain tomorrow night/will pick up enough rain in next # days crop grower could skip pass with pivot/will rain/will see any snow week/will storm bring rain
outlook: any relief from drought coming fall/does el nino mean well have wetter spring/does noaa think will wet spring/drought going to get better spring/going to cold winter/headed for drier spring/how next year looking wet dry/la nina winter coming up/rain outlook for season/seasonal forecast/summer outlook/supposed to dry summer/what does climate prediction center say for spring/what drought outlook/what long range forecast/what summer look like/what they saying about next summer/what winter going to like/when will drought end/will get rain spring/will hot summer/will next three months wet/will rain more than normal spring/will winter warmer than usual
help.download: can email pdf/can get daily highs lows in spreadsheet/can kids download for project/can print/do have csv weather/download soil data for swat/export data/give data in excel/how do export/how do get into excel/how do get numbers out here/how do print/how do save/input files for epic/make dssat soil file/need in file for crop consultant/print report/save rain table to excel/there way to get soil profile as sol file/weather file for apsim/where do get weather data for dssat
help.units: can get in bushels instead tons/can results shown in si units/can see in kg ha/change to celsius/do have celsius/how do change inches to millimeters on here/how do change units/how do get in metric/in fahrenheit/inches millimeters/show hectares not acres/use kilograms per hectare/want celsius/water holding capacity given in cm cm inches per foot can switch to metric/why in pounds not kilograms
help.sources: can trust app/data any good/forecast from national weather service/how accurate soil data/how do know how much nitrogen/how do know soil type/how often updated/how old data/how should cite soil climate data in journal paper/official usda data/what citation for nitrogen rates/what data do use for wind/what guide nitrogen rate based on/what source for drought information/what sources/what weather station from/when crop data last updated/where did get planting dates/where do get information/where getting yield numbers/where yields from/which model does soil moisture come from/who made numbers/who puts out numbers/who says crop needs much nitrogen
help.map: can load shapefile farm/can outline # acres/draw field/how can save map as picture/how can switch to satellite picture/how do change map background/how do draw just north #/how do drop pin on field/how do find field on here/how do get to satellite view/how do go to farm on map/how do mark field/how do measure field/how do move map/how do put map in report/how do tell where farm/how do turn on soil layer/map will not zoom in on place/put in own boundary/satellite map/share link to spot/there way to outline just east field/where do click to pick field
help.what: can help with farm/can use on phone/do have to pay for/does cost anything/does cover/does work for farm in/does work in/help/how do use/how does thing work/robot/there app for iphone/thing any good for small farm/what/what able to tell about/what all/what all does do/what all does website do/what can app do/what can do/what do know about/what do use for/what else can do/what kind questions can ask/what site for/what soilthing/what supposed to do with thing/who app for/who can use
help.hello: all thank/appreciate all help today/bye for now/good evening to/have been big help/hello everybody/nice work thanks/ok bye/real person machine/somebody there/thanks lot useful/well thanks helps/who talking to
help.crops: do do vegetables just row crops/does have crop crop/how many different crops in app/list crops/what crops in here/which crops can do
help.soiltest: can extension test soil/do have to test soil every year/got soil test back now what/how deep do pull soil sample/how do put soil report in here/how many soil cores should pull/how often should soil test/soil test worth money/what do do with lab results/when best time to pull soil samples/where do type in soil test numbers/who tests soil around here
define: define fertigation/define runoff/drip stands for what/et same as evaporation/explain drought monitor categories/explain field capacity like in # grade/get et but what does little o in eto mean/how big acre feet/how does aquifer work/how does wind erosion happen/in plain words what wilting point/lab report says cec what/meaning huc/meaning weg/phosphorus same thing as phosphorus worksheet uses both/soil texture vs soil structure what difference/what acre inches water/what big deal about erosion/what black layer in crop/what cation exchange capacity/what cec/what compaction/what crop coefficient mean/what d2 drought/what difference between dryland irrigated/what do they mean by exceptional drought/what does available water capacity mean/what does cec mean/what does cec stand for why should care/what does d3 mean on drought map/what does d4 drought mean/what does lime do to soil/what does mean electrical conductivity/what does mean when soil calcareous/what does ph measure/what does phosphorus do for plant/what does photosynthesis mean/what does ppm mean/what does spei mean/what does till mean/what drip irrigation/what evapotranspiration/what exactly does weg # mean have to explain to landowner afternoon/what field capacity/what gdd/what good definition drought/what hardpan/what heck black layer/what huc/what hydrologic unit/what kc/what legume/what loam/what makes dust storm/what meaning base saturation/what organic matter/what pdsi/what pet/what point covercrop/what potash/what potash for/what saline soil/what sar/what sodic/what ssurgo/what tillage/what watershed/what weg/what wind erodibility group/what yield goal/why do farmers burn stubble/why do farmers leave stalks on field/why do people plant windbreak/why do they rotate crops/why does soil get crust/why does topsoil matter/why organic matter important
no.pesticide: best pre emergence for crop/best way to kill palmer amaranth/bollworm threshold crop/bugs in field/can spray enlist over crop/crop have white mold what do do/crop weevil treatment/do need fungicide on crop at flag leaf/do need headline on crop/drift distance for clarity in # mph wind/fungicide pick timing for head scab on crop/gramoxone safe/grasshoppers eating everything/greenbugs in crop what do do/gypsum fungicide program for crop/headworms in crop how many too many/how do control cheatgrass in crop/how do get rid johnsongrass/how long after spraying can plant/how long do have to wait to plant after dicamba/how many ounces valor can go down preplant ahead crop what wait before planting/how much # # d per acre/how much atrazine can put on crop/how much glyphosate do farmers spray per acre for debate/how much liberty per acre on crop/how much pix on crop/how much roundup nitrogen can tank mix on crop/how much surfactant do add to tank/how to clean spray tank/mesquite control/preplant herbicide nitrogen together/red crop control/roundup rate/spider mites on crop/sprayer drift got neighbor/there anything kills bindweed/thrips bad year what should do on crop/too windy to spray roundup/waterhemp/weed control/what can use on johnsongrass in crop/what do spray for aphids in crop too late/what good burndown before planting/what herbicide should use/what kills pigweed in crop/what rate glyphosate on crop/what should apply weeds/what will kill goatheads/when do need to terminate insecticide on crop/when should put on harvest aids for crop/when should put out growth regulator on crop/when should spray crop for rootworm/when to defoliate crop/when to treat crop for rust/worms
no.price: can afford new pivot/cheaper to use anhydrous urea/cheapest source nitrogen/cost per acre to grow crop/crop basis at/crop contracts year/crop futures december/crop going to worth anything year/crop price/crop profitable year/current diesel price/does # bale dryland crop pay/how much can rent pasture for/how much crop/how much does anhydrous run ton/how much does fertilizer cost/how much does pivot cost/how much does urea cost/how much fertilizer/how much load cottonseed/how much money can make on crop/how much will clear acre on dryland crop year/interest rates for farm loans/price crop today/profit per acre on crop/return per acre dryland crop/should book crop now/what crop bringing/what crop market doing/what crop worth right now/what does co op charge to spread fertilizer/what does cost to drill well/what does custom harvesting run per acre/what fair cash rent for dryland/what farmers paying for land/what fertilizer going for/what gins paying for crop seed/what hay worth/what irrigated ground selling for in/what land renting for/what land worth around here/what loan rate on crop/what would cost to put in pivot/what yield do need to break even on crop/when should sell crop/which cheaper per pound nitrogen urea #/which pays better crop crop/will crop go up before harvest price wise/will crop hit # cents/will crop make any money year
no.livestock: calf has scours/can graze crop stubble/can put cows on/cattle prices/chickens quit laying/cow down what do do/do need to worm goats/hay for horses/hens dying/how long can cows stay on crop before hurts yield/how many acres per cow here/how many head stockers can section carry/how many sheep per acre/how many stockers can run on # acres crop/how much hay do need for # cows/how much salt do cows need/how much should feed cows/how much water do cattle need per day/how much water does horse drink/how much water does steer drink/how much will cow eat day/johnsongrass toxic to cattle after freeze/prussic acid in crop after frost/stocking rate for native pasture/what do feed baby chicks/what grass worth in cow days/when can start grazing crop/when should turn cattle out on crop pasture/when to wean calves/will cows get sick on frosted crop/will crop bloat cows/will nitrates in hay hurt cattle
no.diagnosis: crop dead after frost/crop dying in patches/crop falling over/crop has striped leaves zinc/crop nitrogen deficient/crop purple when comes up what does need/crop rotting in ground/crop wilting just watered/did freeze kill crop/did frost get crop/did hail hurt crop too bad to keep/got holes in crop leaves/hail got crop will come back/half crop did not come up/how do know if crop needs nitrogen leaves pale/leaves curling up turning brown/red leaves on crop/something wrong with crop/spots on leaves/what disease does crop have/what eating crop/why crop shedding squares/why crop short/why did crop quit growing/why does crop look wilted in morning/why plants stunted/whys crop yellow/will crop recover from freeze
no.legal: burning crop stubble legal/can government make plug well/can pump neighbors water legally/can still file prevented planting on crop never got in/can sue/disaster payment for drought/do need permit to drill well/does crop insurance cover hail how do file/does landlord have to pay for lime/farm bill payments/how do apply for eqip/how do certify acres/how do get cost share for covercrop/how do get drought relief money/how do sign up for crop insurance/how much whip payment/insurance claim on hailed crop/tax deduction for fertilizer/what penalty for plowing up crp/when arc plc signup/when fsa signup deadline/who has right to groundwater under land/who liable if dust causes wreck/will usda pay for terraces
no.other: best crop seed/best tillage tool/can put house here/crop population for irrigated/crop seeding rate dryland/how deep ogallala here/how deep to plant crop/how deep water under land/how deep would water well have to/how do fix pivot/how do get rich farming/how do set planter/how far apart should crop rows/how far down water table/how long will well last/how many acres can one combine cover in day/how many acres football field/how many acres in section/how many crop seeds per acre/how many gallons can pump out ogallala before gone/how many pounds crop to drill/how many pounds seed crop acre/how many seeds per foot on # inch crop/how much does bushel crop weigh/how much does crop stripper weigh/how much does pivot cost to run/how to calibrate drill/ogallala running out/plant population for crop/safe to eat old eggs/seeding rate for crop/tell about yourself favorite food/tell joke/what # times #/what best planter/what best tractor/what capital/what crop hybrid does best on dryland/what does cost to drill well/what inoculant for crop/what phone number for nrcs office/what population should plant crop at/what row spacing for dryland crop/what seeding rate for crop/what size nozzle do need/what time does sun set/what variety crop should plant/what zip code/when declaration independence signed/when to move module truck in crop/which crop variety best for sandy soil/who can fix tractor/who county agent/who nrcs district conservationist for days/who president/who won game/who works on center pivot around here/write poem about crop
unclear: #/any good/asdf qwerty/can check/can help with assignment/crop/crop crop/crop not/crop numbers/field/good/grower called back wants numbers for east side/help with farm/how bad erosion here/how compare with normal/how does compare with normal/how much/how much should put on/nitrogen/ok/should do/tell about crop/what about/what should do/what up/why`;
  // SAID-END
  const SMALL = setOf("the a an my our your this that these those i we you it is are was were be am of and or me us so");
  const CANON = new RegExp(`^(?:${Object.values(CROP_AS).join("|")})$`);
  // the words of a question as they stand in the list
  const saidWords = s => s.replace(/~ ?series ?~|[|,@~]/g, " ").trim().split(/\s+/).filter(x => x && !SMALL.has(x)).map(x => (CANON.test(x) ? "crop" : /^\d/.test(x) ? "#" : x));
  const stem = x => (x.length > 4 ? x.replace(/(?:ings?|ed|es|s|ly)$/, m => (x.length - m.length >= 3 ? "" : m)) : x);
  const saidMarks = w => { const t = w.map(stem), f = new Set(t); for (let i = 1; i < t.length; i++) f.add(`${t[i - 1]} ${t[i]}`); f.add(`^${t[0]}`); return [...f]; };
  let BOOK = null;
  function book(list) { // how often each mark stands with each topic
    const B = { n: {}, all: 0, marks: new Map(), topics: [], whole: new Map() };
    for (const l of list.split("\n")) { const at = l.indexOf(":"), k = l.slice(0, at).trim(); if (!k || at < 0) continue; for (const p of l.slice(at + 1).split("/")) if (p.trim()) { count(B, k, saidMarks(p.trim().split(/\s+/)), 1); B.whole.set(p.trim(), k); } }
    return B;
  }
  function count(B, k, marks, by) { if (!B.n[k]) { B.n[k] = 0; B.topics.push(k); } B.n[k] += by; B.all += by; for (const m of marks) { let c = B.marks.get(m); if (!c) B.marks.set(m, c = { all: 0 }); c.all += by; c[k] = (c[k] || 0) + by; } }
  function opinion(B, marks) { // the topics, best first, with the weight of the words for each
    const M = marks.map(m => [B.marks.get(m), m.includes(" ") ? 0.6 : 1]).filter(x => x[0] && x[0].all > 0);
    return B.topics.filter(k => B.n[k] > 0).map(k => { let v = 0; for (const [c, w] of M) { const q = c.all / B.all; v += w * Math.log(((c[k] || 0) + 0.3 * q) / (B.n[k] + 0.3) / q); } return { k, v }; }).sort((a, b) => b.v - a.v);
  }
  // words of everyday speech that say nothing of a topic: not the name of a product, a crop or a place
  const EVERYDAY = setOf(`ams thiosulfate chicken poultry turkey dairy hog swine feedlot elemental muriate compost composted biosolids pelletized pelleted granular prilled soluble diammonium monoammonium polyphosphate inorganic supplemental additional rainwater snowmelt stabilized dissolved mineralized carryover corte cortes tres cuatro cinco seis siete juice sack sacks bag bags boys guys lowdown skinny howdy gimme slurp guzzle guzzles washer able above absolute absolutely accept accuracy accurate actually actual added adding advice advise affect affected afternoon afterwards afford age aged ago agree ahead alive allow allowed almost alone alright although altogether always among amounts annual annually answer answers answered anybody anymore anyone anyway apart appear approach appropriate approx approximate approximately aren argue arrive ask asked asking assume attempt automatic automatically available average avoid awful awhile
    backed balance balanced banded banding barely base based basically basis beat became become becoming bed beds begin beginning begins behave behind believe below beneficial benefit benefits besides bet big bigger biggest blank blanket blended block blocks body boss boost both bother bottom bought bound break breaking brief bring brings brought brother broadcast broadcasting build builds buildup built bulk bunch burn busy button buy buying
    calculate calculated calculator calendar call called calm came capacity careful carry case cases catch cause caused caution center central certain chance change changed changes changing cheap cheaper check checked checking chest choice choices choose circles clean clear clearly close closer coarse coated coating color combination combined come comes coming commercial common commonly compact compacted compare complete completely concern concerned condition conditions confused consider considered considering content continue continuous control conventional cool cooler copy corner corners correct cost count counts couple cousin cover covered cows crazy critical cropping crust cumulative curious current currently cut
    dad daddy damaged damp dark date daughter dead deal dealer decide decided decision decrease deep deeper deepest deficiency deficient deficit define definitely degree delay delayed demand depend depending depends depth describe desired detail details determine develop developed develops difference different differently difficult dig direct directly dirt disagree discount dis divide divided does doing done dormant double doubled doubt downhill dozen drain drained drainage dribble dribbled drier driest drill drilled drip drive drop dropped drops drought dry drying dual due dug dust dusty duration
    ear earlier earliest early easier easiest easily easy edge effect effective effects efficient efficiency eight either eleven else elsewhere empty end ended ending ends enough entire entirely equal equals equipment equivalent especially establish established establishing establishment estimate estimated even evening event eventually ever every everyone everywhere exact exactly example excellent except excess excessive expect expected expecting expensive experience explain extra extremely
    face fact factor factors fair fairly fall falls family famous far farmer farming farms farther fast faster father favor feel feels feet fell felt few fewer fifteen fifty fifth figure figured figures fill final finally find fine finer finish finished first fit five fix fixed flat flood flooded flooding floor flow folks follow following foot forget form former forty forward found four fourteen fourth fraction free freeze freezing frequency frequent frequently fresh friend friends front frozen full fully further future
    gain gave general generally gentle getting girl give given gives glad goes going gone good got gotten grab grade gradual graduate gradually grandfather grandpa grass gravel gravelly great greater greatest green grew grid ground group grow grower growers growing grown growth guess guide guideline guidelines guy guys
    had half halfway hand handle happen happened happening happens hard harder hardest harvest hate have having head headed heading health healthy hear heard heat heavier heaviest heavily heavy height held help helps hence herself hey high higher highest highly hill hills hilly himself hire hired hit hits hold holding holds hole home homestead honest honestly hope hoping hot hotter hottest hour hours house however huge humid hundred hundreds hurry husband
    ice idea ideal ideally ignore immediately impact important improve improved improvement include included includes including increase increased increases increasing indeed individual info information initial inside instead intend intended intensity interested interval intervals into inverse involve isn issue issues itself
    job join joined judge jump june just keep keeping keeps kept key kid kids kind knee knew know knowing known knows
    label lack lacking lady large larger largest last lasted lasts late lately later latest laid lay layer layers laying lead leaf learn least leave leaves leaving left leftover legume legumes length less let level levels lie life light lighter like likely limit limited limits line lines list listed listen little live lived living load loads local locally location locations log lone long longer longest look looked looking looks loose lose losing loss lost lot lots love low lower lowest luck lucky
    made magic main mainly maintain maintenance major make makes making man manage managed management many map mark marginal massive match matter matters mature maturing maturity max maximize maximum maybe mean meaning means meant measure measured medium meet meets member mention mess met method methods middle might mild mile miles mind mine minimal minimize minimum minus minute minutes miss missed missing mistake mix mixed moderate moderately modern moist moisture mom moment money monitor month monthly months mood more morning most mostly mother move moved moving much multiple must myself
    narrow nasty natural naturally near nearby nearest nearly necessary need needed needing needs negative neighbor neighborhood neighboring neighbors neither never new newer newest next nice nicer night nights nine nobody none noon normal normally note nothing notice noticed now number numbers numerous nutrient
    obviously occasional occasionally occur occurs odd oddly off offer often okay old older oldest once ones only onto open opened opener optimal optimum option options orange order ordered orders ordinary original originally other others otherwise ought ours ourselves outdoors outer outside overall overhead overnight owe own owned owner owners
    pace pack packed page paid pair paper parcel park part partial partially particular particularly partly parts pass passed passes past patch pattern pause pay paying peak people percent percentage perfect perfectly perform performance perhaps period permanent permit person personal petiole phase phone pick picked piece pieces placement places plan planned planner planning plans plate play playing plenty plot plots plow plowed plowing plus point points poor popular population populations porous portion position possible possibly post potential pour practical practically practice practices precise precisely predict predicted prefer preferred preferably prepare prepared preparing present pressure pretty prevent prevented previous previously price primarily primary print prior probably problem problems proceed process produce produced producer producers production productive productivity profile profit program programs project proper properly properties property proportion protect protected protection prove provide provided provides pull pulled pump pure purpose purposes push pushed putting
    quality quantity quarter question questions quick quicker quickest quickly quiet quit quite
    raise raised raising ran random range ranges rapid rapidly rare rarely rather ratio ratios raw reach reached read reading readings ready real realistic realistically reality realize really reason reasonable reasonably receive received recent recently recommend recommended recommending record records recover recovery reduce reduced reducing reduction refer reference region regions regular regularly related relative release released rely remain remaining remember remind remove removed renovate replace replant replanted replanting replacement report required requirement requirements requires research resource rest result resulting results return returned returning review rich rid ride ridge right rise rising risk risky road rocky role roll rolling roof room root rooted rooting roots rotate rotated rotating rotation rotations rough roughly round rounds row rows rule rules run running runs rural
    safe safely safer said same sample sampled samples sampling sat save saved saves saving saw saying says scale scared scatter schedule scheduled scheduling school science scientist seal search seasonal seasons second seconds section see seedbed seedling seedlings seeing seem seemed seems seen self semi send sending sense sensitive sent separate separately series serious seriously serve set sets setting settle seven several severe shade shaded shallow shallower shape share shared sharp sheet shift shifted short shortage shorter shortest shortly shot shots should shoulder show showed shower showers showing shown shows shut sick side sides significant similar simple simpler simply single sister sit site sites sitting situation six sixty size sizes skip skipped sleep slice slight slightly slope slopes sloping slow slower slowly small smaller smallest smart smooth soak soaked soaker soaking soft solid solution somebody somehow someone sometime sometimes somewhat somewhere son soon sooner sorry sort sorts sound sounds source sources space spaced spacing speak special specific specifically speed spell spend spent split splits splitting spot spots spotty spread spreading square stable stage stages stalk stalks stand standard stands start started starting starts starter state stay stays steady steep step steps stick sticky still stony stop stopped storage store stored stores story straight strange strategy straw street stretch strict strictly strip strips strong stronger strongly structure struggle stubble student students stuff subject subsoil subsurface succeed success successful such sudden suddenly suggest suggested suggestion suggestions suitable suited sum summary sunny super supplied supplies supply support suppose supposed sure surely surface surprise surprised surrounding switch system systems
    table tail take taken takes taking talk talked talking tall taller tank tap target targeted targeting teach teacher teachers technique tell tells temporary ten tend tendency tends term terms terrace terraced terraces terrible test tested testing tests texture than thank thanks that theirs them themselves therefore thick thicker thin thing things think thinking thinks thinner third thirds thirteen thirty this thorough those though thought thoughts thousand thousands three threshold throughout tight tighter till tillage tilled tilling time timed times timing tiny tip tips tired together told tomorrow ton tone took tool tools topic topics top topped topsoil tops total totally totals touch touched tough toward towards town track tracks tract traditional transition trash trench trend trial trials trick tried tries trip trips triple trouble truck true truly trust truth tube tunnel turn turned turning turns twelve twenty twice two type types typical typically
    ugly ultimate ultra unable uncle under underground understand understanding uneven unfortunately uniform unit unknown unless unlikely until unusual unusually updated upper upside urgent usable usage use useable used useful user uses using usual usually utilize
    vacation valid valley value values variable variation varied varies variety varieties various vary varying vast version versus very via view virgin visit volume
    wait waited waiting wake walk walked want wanted wanting wants warm warmer warmest warming warmth warn warned washed waste wasted wasting watch watched watching wave way ways weak weaker weakest wear web week weekend weekends weekly weeks weigh weight welcome went were west wet wetter wettest what whatever wheel whenever where whereas wherever whether which while who whoever whole whom whose why wide wider width wife wild will willing win wise wish with within without woman women wonder wondering word words work worked worker working works world worried worry worse worst worth wrap write writing written wrong wrote
    yard year yearly years yellow yesterday yet yield yielded yielding yields young younger your yours yourself zero zone zones bob superphosphate polymer mag prevented backup defoliate defoliated defoliation tassel tasseling silk silking silked squaring bloom blooming blooms flowering booting boot jointing joint tillering tiller pod pods podding pegging peg pegs hilling bulking emergence emerge emerged emerges sprouting germination germinate vegetative reproductive ripe ripening mature physiological dormancy greenup green breakup ratoon stubbled nurse companion interseed interseeded broadcasted dribbling knife knifed knifing coulter injected inject injecting injection incorporate incorporated incorporation foliar band sidedressed topdressed splitting fifths quarters thirds
    sacar saco saca lograr obtener tener tengo tiene llegar alcanzar necesita necesito quiero quisiera puedo puede debo debe hacer hago hace poner pongo ponerle echar echarle hecho hecha dar darle usar uso cosechar cosecha sembrar siembra sembrado regar rendir rindio cultivar cultivo mejor mucho mucha muchos muy bien mal mas menos ahora todavia tambien antes despues temprano tarde parcela rancho terreno tierra campo milpa hectarea hectareas surco surcos kilos libras quintales toneladas
    penman monteith hargreaves equation formula formulas tenth
    buckets bucket sheets sheet torrents droves spades spells bursts showers splits doses passes shots
    corpus tidewater lowland upland bottomland bottom hillside hilltop terrace creekbottom riverbottom sandhills caprock blackland blacklands prairie prairies floodplain panhandle highland highlands`);
  // the words no list here knows: "how much Zorbex per acre" is no question on nitrogen
  const SOFT_KNOWN = new Set(SOFT_WORD.flatMap(([, x]) => Object.keys(x))), OUT_WORDS = new Set([ABBR, ES_EN].flatMap(x => Object.values(x)).flatMap(words));
  const known = w => !/^[a-z]+$/.test(w) || w.length < 3 || COMMON.has(w) || EVERYDAY.has(w) || VOCAB_SET.has(w) || SOFT.has(w) || LEAVE.has(w) || EN_SMALL.has(w) || ES_SMALL.has(w) || PLAIN.has(w) || TERM_WORD.has(w) || PRODUCT_WORD.has(w) || SOFT_KNOWN.has(w) || OUT_WORDS.has(w) || !!MONTHS[w] || CROP_WORD.test(w) || OTHER_ONE.test(w) || (BOOK = BOOK || book(SAID)).marks.has(stem(w));
  const strange = s => s.trim().split(/\s+/).filter(w => !known(w));
  const FEED_WORD = / (?:nitrogen|phosphorus|potash|fertilizer|nutrients?|npk|plant food|sulfur|zinc|boron|lime|limestone|gypsum|iron|micronutrients?|micros|calcium|magnesium|manganese|topdress|sidedress|preplant|starter|manure|litter|compost|urea|uan|dap|anhydrous|ammonia|feed|feeding|fertigat\w*|units|soil test) /;
  // the opinion against (or beside) what the patterns found
  function weigh(s, R, follow, C) {
    const w = saidWords(s); if (!w.length) return R;
    if (!R.sure && / (?:how much|how many|what rate|rate of|dose of|cuanto) /.test(s) && !FEED_WORD.test(s) && strange(s).length) return { ...R, topics: [], sure: false };
    const unfed = !FEED_WORD.test(s);
    const O = opinion(BOOK = BOOK || book(SAID), saidMarks(w)); if (O.length < 2) return R;
    const [a, b] = O, lead = a.v - b.v, no = k => k.startsWith("no."), same = w.length > 3 && BOOK.whole.get(w.join(" ")); // of fewer words the small ones count too ("what is my cec", "what is cec")
    if (same && same !== "unclear" && !follow && !R.topics.includes(same) && !(R.sure && no(R.topics[0]))) return { topics: [same], sure: true, near: R.topics.concat(R.near).filter(k => k !== same && !no(k)).slice(0, 3) }; // word for word
    // small words, or words that speak for other topics ("is it hot"), are no ground for a topic: a word that can mean it must be there
    const own1 = SOFT_WORD.find(x => x[0] === a.k), ground = !own1 || no(a.k) || w.some(x => own1[1][x] || !(SOFT_KNOWN.has(x) || PLAIN.has(x) || EN_SMALL.has(x) || x === "#" || x === "crop" || /^happen/.test(x)));
    if (R.sure && w.length > 14 && !/^(?:no\.|fert)/.test(R.topics[0])) {
      const end = /^.* ((?:how|what|when|where|which) (?:\S+ ){3,})$/.exec(s), E = end && opinion(BOOK, saidMarks(saidWords(end[1])));
      if (E && E.length && R.topics.includes(E[0].k)) return R;
    }
    if (R.sure) {
      if (!ground || no(R.topics[0]) || R.topics[0] === "define" || R.topics.includes(a.k) || C && R.topics.every(k => (C.get(k) || { w: 0 }).w >= 16)) return R;
      const own = Math.max(...R.topics.map(k => (O.find(x => x.k === k) || { v: -99 }).v));
      // which nutrient, which soil property: told by one word, which the patterns read better
      const plainly = k => /^fert\.(?:n|p|k|other|all)$/.test(k) ? "fert" : /^(?:soil|plant)\./.test(k) ? k.slice(0, 4) : k;
      if (a.v - own < 12 || plainly(a.k) === plainly(R.topics[0])) return R;
      if (lead >= 6 && !no(a.k) && C && C.has(a.k) && C.get(a.k).w >= 7) return { topics: [a.k], sure: true, near: R.topics.concat(R.near).filter(k => k !== a.k).slice(0, 3) }; // the patterns had found it too
      return { topics: [], sure: false, near: (no(a.k) || a.k === "unclear" ? [] : [a.k]).concat(R.topics, R.near).filter((k, i, l) => l.indexOf(k) === i).slice(0, 3) };
    }
    if (a.k === "unclear" || unfed && /^fert/.test(a.k)) return R; // the words of a rate alone ("how much per acre for corn") may ask for seed or spray as well
    if (!ground && !R.near.includes(a.k)) return R;
    if (lead >= (follow ? 10 : no(a.k) ? 4 : R.near.includes(a.k) ? 3 : R.near.length ? 14 : 6)) return { topics: [a.k], sure: true, near: R.near.concat(b.k).filter((k, i, l) => k !== a.k && !no(k) && l.indexOf(k) === i).slice(0, 3) };
    // still not sure: what it is nearest to
    if (!R.near.length && lead >= 0 && a.v > 2) return { ...R, near: O.slice(0, 3).filter(x => x.v > 2 && !no(x.k) && x.k !== "unclear").map(x => x.k) };
    return R;
  }

  /* ---------- 7b. the general questions, whole: a question that is one of these from its first word to its last. They hold
     against what single words of them could mean ("does water stand here" is no crop's water need) ---------- */
  const LAND = "(?:soil|dirt|ground|land|field|farm|place|spot|dirt here|soil here|ground here|area|location|property)", MINE = "(?:my|our|this|the|that|your)", HERE_ = "(?: (?:here|out here|around here|right here|at my place|on my (?:place|farm|field)|in my (?:field|area)|in this (?:field|spot|place|area)|there))?", NOW_ = "(?: (?:today|tomorrow|tonight|this (?:week|weekend|morning|afternoon|evening)|now|right now|yet|next week|on \\w+day|\\w+day))?";
  const GENERAL = [
    [["help.hello"], `(?:hi|hello|hey|howdy|hola|yo|greetings|good (?:morning|afternoon|evening|day)|buenos dias|buenas (?:tardes|noches))(?: (?:there|yall|you all|everyone|friend|amigo|app))?`],
    [["help.hello"], `(?:ok |okay |great |cool |alright |well )?(?:thanks?|thank you|thx|gracias|much obliged|appreciate it|i appreciate it)(?: (?:a lot|so much|very much|you|yall|for (?:the|your) help|for that|again|muchas))*|(?:bye|goodbye|good bye|see you|see ya|adios)(?: (?:now|later))?|(?:good|great|nice) (?:job|work)`],
    [["help.hello"], `(?:who|what) are you|(?:are|is) (?:you|this|it) (?:a |an )?(?:robot|human|person|real person|bot|ai|computer|chat ?bot|chatgpt|real)(?: or (?:a |an )?\\w+)?|(?:am i|is this) (?:talking|speaking) (?:to|with) (?:a |an )?\\w+(?: \\w+)?|how are you(?: (?:doing|today))*|(?:what is|whats) your name|what (?:can|do) i (?:ask|say)(?: (?:you|here))?`],
    [["place.about"], `(?:and |so )?(?:where am i|where is this|where are we)(?: (?:at|now|right now))?|(?:what|which) (?:county|state|town|city|place|spot|location|area|region) (?:is this|is it|am i in|are we in|is (?:this|that|the) (?:place |spot |field |farm )?in|is ${MINE} ${LAND} in|do i live in)(?: in)?`],
    [["place.about"], `(?:tell me|what can you tell me|what do you know|give me (?:a summary|the rundown|an overview|some information|the facts|info)|say something|show me everything|everything)(?: (?:something|more|all))? (?:about|on|of|for) (?:${MINE} )?(?:place|spot|field|farm|location|area|property|here|land here|county)${HERE_}|(?:describe|summarize) (?:${MINE} )?(?:place|spot|field|farm|location|area|property)`],
    [["place.about"], `(?:how (?:high|steep|flat|sloped|level|hilly)|what (?:is the )?(?:elevation|altitude|slope|grade)) (?:is |are |am )?(?:the |my |this |our |it|we|i)*(?: ?(?:elevation|altitude|slope|${LAND}|above sea level|up here|at|here|of|this|my|the|in))*${HERE_}|(?:is|are) (?:${MINE} )(?:${LAND}|it) (?:flat|steep|level|sloped|hilly)${HERE_}|(?:elevation|altitude|slope)${HERE_}|(?:what (?:is|are) (?:the |my |our )?)?(?:gps |map )?(?:coordinates|latitude and longitude|lat lon|lat long|latitude)(?: (?:of|for|here|this|my|the|place|spot|field))*`],
    [["place.about"], `(?:what|which) (?:county|state|town|city|region) (?:am i|are we|is this|is it) (?:\\w+ing )?(?:in|on|at)?(?: right now| now| here)?|how (?:high|far) (?:up |above (?:the )?sea(?: level)? )?(?:are we|am i|is (?:it|this))(?: (?:up|here|above (?:the )?sea(?: level)?|sitting|now))*|(?:i |we )?(?:just |recently )?(?:bought|buying|got|inherited|am looking at|looking at|thinking (?:of|about) buying)(?: \\w+){0,8} what (?:should|do|can) i (?:need to |want to )?(?:know|look (?:at|for)|check)(?: (?:about|for|on|first|it|this|the|my|${LAND}|place))*`],
    [["fert.buy"], `(?:(?:can|could|should|may|do|would) (?:i|we|you) |how (?:do|should) (?:i|we) |is it (?:ok|okay|good|worth it) to |when (?:do|should|can) (?:i|we) )(?:use|spread|put|apply|haul|throw|add|spreading|using)(?: out| on| down| in)* (?:(?:some|any|my|the|our|this|chicken|poultry|turkey|broiler|cow|cattle|hog|pig|dairy|feedlot|horse|composted|raw|fresh) )*(?:litter|manure|compost)(?: .{0,60})?|(?:(?:chicken|poultry|turkey|broiler|hog|dairy|feedlot|cow) )(?:litter|manure)(?: (?:rate|rates|as fertilizer|on ~?\\w+~?|for ~?\\w+~?))?`],
    [["no.other"], `(?:(?:any |a |the )?(?:tornado|twister|severe (?:storm|weather)|storm|hail|flash flood|flood|winter storm|blizzard) (?:warnings?|watch(?:es)?|alerts?|advisory|advisories)(?: (?:today|tonight|tomorrow|now|right now|here|near me|this week|for .{1,20}))*)`],
    [["no.other"], `(?:how (?:tall|high) (?:does|do|will|should|can|is|did) (?:the |my |our )?~?\\w+~?(?: (?:get|grow|be|stand|supposed to be|plants?|usually|normally|here))*|(?:is|are|was|will|any)(?: there| we| it)?(?: (?:a|any|going to be|be|under|in|have))* (?:tornado|twister|severe (?:storm|weather)|flash flood|storm|hail|thunderstorm|wind|flood|winter storm|blizzard|weather)(?: (?:warnings?|watch(?:es)?|alerts?|advisory|advisories|coming|headed (?:this|our) way|on the way|out|today|tonight|tomorrow|now|here|right now|for .{1,20}|in effect|or .{1,30}))+|how (?:many acres|big|large) (?:are |is )?(?:in |there in )?(?:this|the|my|our) county)`],
    [["wind.speed", "forecast.rain"], `(?:is|will|would|looks? like)(?: (?:it|today|tomorrow|this|now|this (?:morning|afternoon|evening|week|weekend)))?(?: (?:be|going to be))?(?: (?:a|the))? ?(?:good|ok|okay|safe|right|fit|decent|bad|too windy)(?: (?:a|day|time|weather|morning|window|week|conditions))* (?:to|for) spray(?:ing)?(?: .{0,30})?|(?:can|should|could) (?:i|we) spray (?:today|tomorrow|this (?:morning|afternoon|evening|week|weekend)|now|tonight)`],
    [["place.about"], `(?:is|are) (?:${MINE} )?(?:${LAND}|this|it|place)(?: here)? (?:flat|hilly|level|steep|rolling|sloped|sloping)(?: or (?:flat|hilly|level|steep|rolling|sloped|sloping|not))?|(?:tell me|give me) (?:something|some ?thin|more|a bit|a little|anything|facts)(?: more)? (?:about|on) (?:this place|here|there)(?: texas)?`],
    [["soil.drain"], `(?:does|do|will|can|why does) (?:the )?(?:water|rain) (?:sit|stand|pond|puddle|pool|stay)(?:ing)? (?:on |in |up |around )*(?:${MINE} |the )?(?:${LAND}|place|yard|corner|low spots?|low end)?(?: ?after .{1,30})?|(?:why (?:does|is) )?(?:${MINE} |the )?(?:\\w+ )?(?:yard|field|pasture|garden|lot|corner|low (?:spot|end)|ground|lawn) (?:turns? (?:in)?to|gets|is|stays|becomes|looks like|goes|remains) (?:a |all |so |real |too )*(?:swamp|swampy|lake|mud|muddy|marsh|marshy|boggy|bog|soggy|mud ?hole|pond|soup|wet)(?: .{0,60})?`],
    [["rain.normal"], `(?:how much|how many inches(?: of rain)?|what) (?:does|do|rain do|rain does|precipitation do) (?:it|we|you|they) (?:usually |normally |typically |generally |ever )*(?:rain|get|receive|see)(?: (?:here|usually|normally|on average|rain|moisture))* (?:in|per|a|each|every|during|over)(?: (?:a|the|one|whole|normal|average|typical))* year(?: here)?`],
    [["wind.speed"], `how (?:strong|bad|high|hard|fast) (?:are|is|will|do) (?:the )?(?:gusts?|winds?|wind gusts?)(?: (?:be|get|going to be|blowing|blow))?(?: (?:right now|today|now|here|outside|out there))+`],
    [["help.soiltest"], `(?:is|are) (?:a |the )?soil (?:tests?|testing|samples?|sampling) (?:really |even |actually )*(?:worth|necessary|needed|important|required|a waste|any good|useful)(?: .{0,60})?`],
    [["soil.moisture", "forecast.rain"], `(?:do|should|can|would) (?:i|we|you) (?:water|irrigate|run (?:the )?water on|run the pivot on|put water on)(?: (?:my |the |our )?(?:~?\\w+~?|field|crop))? .{0,30}?(?:or (?:hold off|wait|not|skip it|let it go|hold)|hold off|yet)(?: .{0,20})?|(?:${MINE} |the )?~?\\w+~? (?:under|on) (?:the |a |my )?(?:pivot|drip)(?: ,)? (?:run it|water|turn it on|go) .{0,30} or (?:hold off|wait|not).{0,20}`],
    [["stage.dates"], `.{0,30}when (?:to|do (?:i|we|you|they|people|folks|farmers)|does (?:he|she|somebody|everybody|everyone)|should (?:i|we|you)) (?:usually |normally |start |first )*(?:cut|harvest|combine|strip|pick|bale|shell|dig|cutting|combining|harvesting|picking|stripping)(?:ing)? (?:the |my |our |their )?~?\\w+~?(?: (?:here|around here|usually|this year))*|when (?:do|does|will) (?:the )?(?:combines?|cutters?|strippers?|harvest(?:ers?)?|harvest crews?|crews?) (?:usually |normally )?(?:start|get|begin|roll|run|show up|come)(?:ing)?(?: (?:rolling|going|running|started|in|cutting|on|the|through|~?\\w+~?))*`],
    [["no.price"], `(?:is|are|was|were|did|has) (?:the )?~?\\w+~? (?:up or down|gone up|gone down|going up|going down|up|down|go up|go down)(?: (?:today|now|this week|yesterday|right now|lately|any|much|or down|or up))*`],
    [["soil.water"], `(?:does|do|will|can|how (?:well|good|long) (?:does|do|will|can)) (?:${MINE} )?${LAND}(?: here)? (?:hang on to|hold on to|hold onto|keep|hold|store|retain|dry out|dry up|run out of) ?(?:(?:the |its |any |much |enough )*(?:water|moisture|rain))?(?: (?:well|good|ok|long|fast|quick|quickly|for long|very long|between rains?|after a rain|pretty|real|really))*(?: or .{1,40})?${HERE_}`],
    [["soil.moisture"], `.{0,90}(?:too|still) (?:wet|muddy|soggy) (?:to (?:get|go|work|plant|drive|be|do|run|cut|disk|plow)|out there|in the field|for (?:the |a )?tractor)(?: .{0,60})?`],
    [["soil.drain"], `(?:does|do|will|is|can|how (?:well|fast|quickly|good) (?:does|do|will|is)|why does) (?:the )?(?:water|rain|rainwater) (?:stand|pond|sit|puddle|pool|stay|soak in|drain|run through|go down|get away|going to stand)(?:ing)?(?: (?:up|long|off|on|in|after a rain|after rain|${MINE} ${LAND}|the))*${HERE_}`],
    [["soil.drain"], `(?:does|do|will|is|are|how (?:well|fast|quickly|good) (?:does|do|will|is|are)) (?:${MINE} )?${LAND}(?: here)? (?:drain|drained|soak up water|take water|take in water|absorb water|take on water|well drained|poorly drained|drain ok|wet natured|hold water on top)(?: (?:well|good|ok|okay|poorly|fast|slow|slowly|quick|quickly|badly|enough|at all|right))*${HERE_}|(?:(?:what is|how is) (?:the |my )?)?(?:soil |internal )?drainage(?: (?:class|like|good|bad|of|on|this|my|the|soil|field))*${HERE_}|(?:hydrologic|hydrology) (?:soil )?group${HERE_}`],
    [["soil.om"], `(?:how (?:do|can|should|would) (?:i|we|you)|what (?:can|should) (?:i|we) do to|(?:what is )?the best way to|ways to|how to|help me) (?:improve|build|build up|better|fix up|enrich|get better|make|restore|feed|grow better) (?:${MINE} |a )?(?:soil health|healthy soil|soil better|dirt better|ground better|soil healthier|${LAND}|organic matter|better soil)(?: (?:health|quality|better|healthier|back|up|in|on|my|the|soil|organic matter))*${HERE_}|(?:how )?(?:healthy|is) (?:is )?${MINE} soil(?: healthy)?`],
    [["help.crops"], `(?:what|which|how many) (?:crops?|plants?) (?:do|does|can|are|is) (?:you|this|it|the app|there|this app|this site|covered|supported|included|in|here)(?: (?:cover|have|do|know|support|handle|include|app|site|got|work with|work for|this|in|the|here|to choose from|to pick from|about))*|(?:list|show)(?: me)? (?:all |of |the |your )*crops|what crops`],
    [["help.soiltest"], `(?:how (?:do|can|should|would) (?:i|we|you)|how to|where (?:do|can|should) (?:i|we)|when (?:do|should) (?:i|we)|do (?:i|we) (?:need|have|really need)|should (?:i|we)|can (?:i|we|you)|why (?:do|should) (?:i|we)|help me|who (?:does|can do)|is it worth)(?: (?:to|need|get|have|do|take|read|use|enter|put in|put|send|understand|interpret|pull|bother with|run|make sense of|collect|add|type in|mail|getting|taking|doing|my|a|an|the|our|some|in|off|good))* (?:soil (?:test|tests|sample|samples|testing|report|analysis|test results?|test report)|soil tested|dirt tested|ground tested)(?: (?:results?|report|done|in|to|mean|numbers|here|first|this year|every year|analyzed|tested|at|for|before (?:i|we) (?:plant|fertilize)|${LAND}|my))*|(?:what (?:is|does)) (?:a |my )?soil test(?: (?:mean|tell me|show|do|for|say))*|(?:soil test|soil testing|soil samples?)(?: lab)?`],
    [["help.soiltest"], `how (?:do|can|should) (?:i|we|you) (?:take|pull|get|collect|grab|do) (?:a |an |my |the |good |some )*soil (?:samples?|cores?|tests?)(?: .{0,40})?|(?:do|does) (?:i|we|you|a person) (?:really |even |actually |have to |need to |got to |gotta )*(?:test|sample|check) (?:my |the |our )?(?:soil|dirt|ground)(?: .{0,40})?|(?:i |we )?(?:just )?(?:got|have|here is) (?:my |the |our |a )?(?:soil |lab )*(?:sheet|test|tests|results?|report|numbers|sample)(?: .{0,24}?)? (?:where|what|how|now what)(?: .{0,60})?`],
    [["help.hello"], `(?:hola |buenos dias |buenas (?:tardes|noches) )?(?:quien eres|quien es usted|que eres|como te llamas|como estas|eres (?:un |una )?\\w+)|(?:ok |okay |alright |well |great )?(?:that is|thats|that was) (?:all|it|everything)(?: (?:i|we) (?:needed|need|wanted|had))?(?: for (?:now|today))?(?: (?:thanks?|thank you|gracias|bye).{0,20})?|(?:muchas |mil )?gracias.{0,20}`],
    [["no.livestock"], `.{0,40}(?:gallinas?|pollos?|vacas?|becerros?|puercos?|cerdos?|borregos?|chivos?|caballos?) .{0,60}`],
    [["soil.type"], `why (?:does|do|is) (?:${MINE} |the |this )?(?:clay|black|red|heavy|sandy)?(?: ?(?:clay|soil|dirt|ground|land|gumbo))? ?(?:crack|cracks|cracking|split|splits|open up)(?: .{0,40})?`],
    [["rain.recent"], `(?!(?:is|are) (?:it|we|this) (?:\\w+ )?(?:dry|wet)(?: (?:here|out|out here|now|right now))*$)(?:is|has|was|have) (?:it|we|this year|the year|this)(?: (?:been|had|getting|running|being))? (?:a |an )?(?:real |really |very |pretty |so |more |much |any )*(?:dry|wet|drier|wetter|rainy|dryer)(?: (?:year|month|season|spring|summer|fall|winter|spell|week|stretch))?(?: (?:than|compared to|so far|this|normal|usual|average|most|years|last|year|here|lately|it should be|month|season|the))*|(?:have|has|did) (?:we|it|i) (?:had|got|gotten|get|been getting) (?:enough|much|any|a lot of|plenty of) rain(?: (?:lately|so far|this|year|month|here|recently|week))*|(?:how (?:dry|wet)) (?:has it been|is it|have we been|has this year been)(?: (?:lately|here|this|year|month|so far))*|(?:are we|am i|is this place) (?:behind|ahead) (?:on|in|of)? ?(?:the )?(?:rain|rainfall|moisture)(?: (?:this|year|normal|so far|here))*`],
    [["forecast.week"], `(?:do|will|should) (?:i|we) (?:need|want|wear|bring|take|have to wear)(?: to (?:wear|bring|take|have))? (?:a |an |my )?(?:coat|jacket|sweater|gloves|hat|heavy coat)${NOW_}|(?:what is|how is) it (?:going to be |gonna be )?(?:like|doing|look like|looking)? ?(?:outside|out there|out)${NOW_}|(?:is|are|will) (?:my |the |our |it |we )?(?:~?\\w+~? )?(?:be |going to |gonna |get |be getting )*(?:cooked|fried|roasted|baked|scorched|burning up|a scorcher|boiling)(?: (?:out|there|here|by the heat|in the heat))*${NOW_}(?: or .*)?`],
    [["forecast.rain"], `(?:do|will|should) (?:i|we) (?:need|want|bring|take)(?: to (?:bring|take|have))? (?:a |an |my )?(?:umbrella|raincoat|rain coat|rain gear|rain jacket|slicker|mud boots|rubber boots)${NOW_}`],
    [["soil.moisture", "forecast.rain"], `(?:do|should|must|does|when do|when should) (?:i|we|it) (?:need to |have to |got to |be )?(?:irrigate|irrigating|water|watering|run the (?:pivot|well|water)|turn on the (?:pivot|well|water)|start the pivot|turn the (?:pivot|water) on)(?: (?:my |the |our )?(?:~?\\w+~?|field|crop))? (?:today|tomorrow|tonight|this week|this weekend|now|right now|yet|again|next week)`],
    [["wind.speed"], `why (?:is it|does it get) (?:so |always |this )*windy${HERE_}|why does (?:the wind|it) (?:always |never )?(?:blow|stop blowing)(?: (?:so much|so hard|all the time))?${HERE_}`],
    [["wind.practice"], `how wide (?:should|do|can|must|are|would) (?:i |we |my |the |our )*(?:(?:make|cut|have|set|leave|plant) (?:my |the |our )?)?(?:strips?|wind ?strips?|stripcrop\\w*|barriers?|windbreaks?|buffers?)(?: (?:be|need to be|have to be|here|to stop|blowing|wind|erosion|the))*`],
    [["no.other"], `(?:what|which) (?:(?:usda |plant |hardiness |growing |garden |gardening |climate )*zone)(?: \\w+)? (?:am i|is this|are we|is it|do i live|do we live|is ${MINE} ${LAND})(?: in)?(?: in)?${HERE_}|(?:can|could|should|may) (?:i|we) (?:build|dig|put|put in|drill|make) (?:a |an |my )?(?:pond|stock tank|tank|house|barn|shop|basement|well|lake|septic(?: system| tank)?|road|shed|airstrip|pool)${HERE_}|is (?:this|it|here) (?:a )?good (?:place|spot) (?:for|to build|to dig|to put) (?:a |an )?(?:pond|house|barn|shop|well|septic|tank)`],
  ].map(([k, x]) => [k, new RegExp(`^(?:(?:so|ok|okay|well|and|but|please|hey|hi|hello|um|now|just|say|can you tell me|could you tell me|do you know|i want to know|i would like to know|i need to know|i was wondering|tell me)[ ,|]+)*(?:${x})(?: (?:please|thanks|thank you|exactly|or not|or what|or are we (?:ok|good|okay)))*$`)]);
  // farm words with a short text of their own in js/ask_place.js (its list D): asked by themselves, that is what is wanted
  const MEANS = "(?:summer |bare |chemical )?fallow(?: land| ground| field)?|nitrogen|phosphorus|potassium|potash|micronutrients?|lime|leaching|wind erosion|water erosion|soil erosion|erosion|soil health|healthy soil|crop rotation|rotation|strip ?-?cropping|strip crops?|topsoil|top soil|subsoil|sub soil|aquifers?|ogallala(?: aquifer)?|humidity|relative humidity|pre ?-?plant(?: fertilizer)?|top ?-?dress(?:ing)?|side ?-?dress(?:ing)?|starter(?: fertilizer)?|no ?-?till(?:age| farming)?|crop residue|residue|stubble|cover ?-?crops?|cover ?-?cropping|dry ?-?land(?: farming)?|dry farming|(?:center )?pivots?|center pivot irrigation|lepa|drip(?: irrigation| tape)?|subsurface drip(?: irrigation)?|sdi|furrow irrigation|fertigation|yield goals?|cotton bale|bales?(?: of cotton)?|bushels?(?: of (?:corn|wheat|milo))?|playas?(?: lakes?)?|loess|run ?off|infiltration|extension(?: office| service| agent)?|county agent|wind ?breaks?|shelter ?belts?|dust bowl|el nino|la nina|growing season|hybrids?|hybrid seed|soil|dirt|soil moisture|irrigation|deficit irrigation|acre ?-?f(?:ee|oo)?t(?: of water)?|acre ?-?inch(?:es)?|(?:fine )?sandy loam|(?:silty |sandy )?clay loam|silt(?:y)? loam|loamy sand|loam|clay|silt|sand|(?:soil )?compaction|compacted soil|evapo ?transpiration|hail(?: ?storms?)?|la ?ni(?:n|ñ)a|el ?ni(?:n|ñ)o|photosynthesis|photosinthesis|photosynthesis|germination|legumes?|compost|tillage|contour (?:farming|plowing)|terraces?|terracing|(?:soil )?crusts?|crusting|nitrates?|nitrogeno|fosforo|potasio|cal|erosion del suelo|erosion eolica|labranza cero|cultivos? de cobertura|rotacion de cultivos|riego|suelo";
  const MEANS_ES = { nitrogeno: "nitrogen", fosforo: "phosphorus", potasio: "potassium", cal: "lime", "erosion del suelo": "erosion", "erosion eolica": "wind erosion", "labranza cero": "no-till", "cultivo de cobertura": "cover crop", "cultivos de cobertura": "cover crop", "rotacion de cultivos": "crop rotation", riego: "irrigation", suelo: "soil" };
  const MEAN_Q = new RegExp(`^(?:(?:so|ok|okay|well|and|but|please|hey|hi|hello|can you tell me|could you tell me|do you know|i want to know|tell me) )*(?:(?:what (?:exactly )?(?:is|are|was|were)|whats|what's|define|definition of|meaning of|the meaning of|explain|what (?:do|does|did)|what is meant by|que es|que son|que significa) (?:a |an |the |el |la |los |las )?)(${MEANS})(?: (?:mean|means|exactly|please|thanks|in farming|for (?:crops?|plants|farming|corn|cotton|wheat)|used for|good for|anyway|and (?:why )?does it matt?er(?: for us| to us| here| to me| for me)?|do(?: (?:for|to|in) (?:a |the |my )?(?:crops?|plants?|soil|field|corn|cotton|wheat|milo|sorghum|soybeans|peanuts|farm))?))*$|^(?:what causes|why (?:do|does) (?:we (?:have|get)|the)?|why is there|how does|how do) (?:the )?(wind erosion|water erosion|soil erosion|erosion|run ?off|leaching|irrigation|fertigation|no ?-?till|el nino|la nina)(?: (?:happen|happens|work|works|start|starts|occur))?$|^why (?:do|does|is) (?:the |my |a )?(?:crops?|plants?|corn|cotton|wheat|milo|sorghum|rice|peanuts?|potatoes) needs? (nitrogen|phosphorus|potassium|potash|lime|micronutrients?)$|^(?:so )?(?:why (?:is|are|does|do)|how come|whats the (?:big deal|point|deal) (?:about|with|of)|what is the (?:big deal|point|purpose|use) (?:about|with|of|in)|why (?:should i|do i) (?:care|worry) about) (?:a |an |the |my |all this )?(${MEANS})(?: (?:such a big deal|a big deal|so important|important|matter|matters|matter so much|good|bad|good for (?:the )?(?:soil|ground|crop)|bad for (?:the )?(?:soil|ground|crop)|needed|for|even matter|a thing))*$|^why (?:do|does|would|should) (?:farmers?|people|folks|growers?|they|you|we|i|somebody|anybody) (?:even )?(?:use|do|plant|grow|leave|put on|put down|need|spread|like|care about|worry about|bother with|have|build|add|run) (?:a |an |the |their |there |all that |all the |so much )*(${MEANS})(?: .{0,24})?$|^(?:para que (?:sirve|es|sirven) (?:el |la |los |las )?)(${MEANS})(?: (?:en|para) .{1,24})?$|^(?:so )?why does (?:it )?(?:a |the )?(hail)(?: (?:happen|form|fall|come|storms? happen|storms? form).{0,20})?$|^what (?:does it mean|do they mean|do you mean|does that mean) (?:when|if|by) (?:(?:they|people|you|somebody|farmers|someone) (?:say|says|talk about) )?(?:the |my |a |your )?(?:soil|ground|field|dirt) (?:is|gets|was) (compacted)(?: .{0,20})?$|^how (?:big|much|many gallons) is (?:a |an |one )?(acre ?-?f(?:ee|oo)?t|acre ?-?inch)(?: of (?:water|rain))?$`);
  const ROTATE = /^(?:so )?why (?:do|does|should|would) (?:\w+ ){1,2}rotate (?:\w+ )?crops?$/;
  const meansOf = low => { const q = low.replace(/[^a-z0-9'\s-]+/g, " ").replace(/\s+/g, " ").trim(), m = MEAN_Q.exec(q), w = m && m.slice(1).find(Boolean); return w ? MEANS_ES[w] || w : ROTATE.test(q) ? "crop rotation" : null; };
  // the word a longer question is about: "neighbor says his field is fallow, which means"; the longest one it knows
  const MEAN_IN = new RegExp(`(?:^| )(${MEANS})(?= |$)`, "g"), termIn = low => { const L = [...low.replace(/[^a-z0-9'\s-]+/g, " ").replace(/\s+/g, " ").matchAll(MEAN_IN)].map(m => m[1]); return /rotate (?:\w+ )?crops?|rotating/.test(low) ? "crop rotation" : L.sort((a, b) => b.length - a.length)[0] || null; };
  const generalOf = one => { const q = one.replace(/ (?:in|near|at|around|by|of|for|on|over by|outside|close to) @/g, " ").replace(/@/g, "this place").replace(/[|,?!.]+/g, " ").replace(/\s+/g, " ").trim(); const m = q && GENERAL.find(x => x[1].test(q)); return m ? m[0].slice() : null; };

  /* ---------- 8. all together ---------- */
  const FOLLOW = /^ (?:(?:ok|okay|so|well|oh|hmm|thanks|thank you|great|no|yes|sorry|wait|and then|alright|bueno|pues)[ ,|]+)*(?:and|or|but|what about|how about|what if|same|also|then|now|for|at|on|in|with|instead|i mean|i meant|make (?:it|that)|try|y|para|en|con|no i meant|no i mean|not|plus|como|what is it for|if)\b/;
  const POINTS = / (?:that|those|it|this number|that number|same|them|instead|this one) /, SMALLTALK = / (?:thanks?|thank you|hi|hello|hey|bye|ok|okay|cool|great|yes|no|lol|wow) /;
  const NOT_THERE = /(?<![a-z])not (?:in|at|near|around|for) (?:[a-z.'-]+,? ){1,4}?(?=(?:but|rather|instead|it is|it's|its) (?:for |over |up |down )?(?:in|at|near|around|by|outside)(?![a-z]))/g;
  const LIVES = /(?<![a-z])(?:live|lives|living|work|works|office|based|reside|stay|bank|house|home)(?: is| are)? (?:in|at|near|around|outside) (?:[a-z.'-]+,? ){1,4}?(?=(?:but|and|though|while) (?:[a-z']+ ){0,3}(?:farm|farms|farming|field|fields|land|place|ground|crop|crops|acres|ranch)(?![a-z]))/g;
  const HAY = / (?:for|on|my|the|our|of|dryland|irrigated|cut|cutting|grow|growing|and|or|does|will) hay | hay (?:yields?|fields?|crops?|ground|production|nitrogen|fertilizer|needs?|makes?) |^ hay /;
  // the words of a question that only makes a choice, or joins it to the one before
  const JOIN = setOf(`and or but what about how if same also then now for at on in with instead mean meant make makes making that this it to the a an my our your is are was of so ok okay well oh great no yes sorry wait alright try not plus as by do does did would will be been can could should
    am say lets let just only please tell show me us we you i need needs want get got much many rate rates amount per acre acres total without use uses using used under over from thing again too still else other another one ones crop crops field place there here going go goes instead of them those these which when or both each every
    dryland irrigated irrigation irrigating irrigate water pivot drip furrow sprinkler gpm well pump goal yield yields yielding bushel bushels bales bale pounds pound tons ton cutting inches hundredweight aiming shooting up down more less better high higher low lower
    last past days day weeks week months month year years season since between until next through during hundred two three four five six seven eight nine ten half county town area near around city state long all whole hay monday tuesday wednesday thursday friday saturday sunday tomorrow tonight today weekend`);
  const leftover = s => s.trim().split(/\s+/).filter(w => !(JOIN.has(w) || EN_SMALL.has(w) || !/^[a-z~]+$/.test(w) || MONTHS[w] || CROP_WORD.test(w) || OTHER_ONE.test(w) || w === "~" || CANON.test(w)));
  const TERM_OF = { "soil.cec": "cec", "soil.ph": "ph", "soil.salt": "ec", "soil.sodium": "sar", "soil.om": "organic matter", "soil.water": "available water", "wind.risk": "weg", "drought.now": "drought classes", "drought.history": "drought classes", "stage.dates": "gdd", "basin.loss": "rusle", "basin.water": "huc", "rain.normal": "normal" };
  // "what do I put on my cotton for loopers", "... to open the bolls": the words that tell of something other than feeding it
  const FEEDING = setOf(`put puts putting apply applying feed feeding give giving throw throwing spread down out off back spring summer fall autumn winter first second last cutting cuttings early late season grow grows growing produce thrive good big great decent best better max maximum top most
    stand have has got land soil soils sandy clay heavy light ground beyond before after planting plant planted sow sown drill normally usually typically generally recommend recommended people farmers folks everybody they he she maintain maintenance keep going healthy start started order lot lots stuff kind kinds everything anything all else besides
    follow following behind double fallow stubble old established stands hay forage grain lint need needs crop reach hit get sacar sacarle saco lograr rendir rinda cosechar producir alcanzar obtener llegar al`);
  // wherever the word stands: "cockleburs in my corn what do I put". The crop before ("after wheat") is no purpose
  const purpose = s0 => {
    const s = s0.replace(/ (?:after|behind|following|follows|followed by|into|tras) (?:(?:the|my|last|years|a|harvested|failed|double|crop) )*[a-z]+(?= )/g, " ").replace(/ (?:planted|seeded|sown|drilled) (?:in|into|to) (?:\w+ )?\w+(?= )/g, " ");
    return leftover(s).some(w => !FEEDING.has(w) && !ES_SMALL.has(w)) || s.trim().split(/\s+/).some(w => OTHER_ONE.test(w) && !/^(?:hay|pastures?|forage|silage|grass|yards?|gardens?)$/.test(w)) || new Set([...s.matchAll(CROP_NAMES)].map(m => m[1])).size > 1 && / (?:for|to|against|in|out|over|from) /.test(s) && !/ (?:and|or|vs|versus) /.test(s);
  };
  const MONTH_NAMES = "January February March April May June July August September October November December".split(" ");
  const CROP_NAMES = / (cotton|corn|sorghum|wheat|soybeans|peanuts|sunflowers|rice|alfalfa|bermuda|potatoes)(?= )/g;
  const general = setOf("my our the a this that these those land ground farm field fields place dirt property acreage acres ranch country here about of on in for is what how s it some and");
  const topOf = s => { const [a, b] = String(s || "").split("."); return b ? a : s; };

  /* a question of two parts ("is there drought in Garza county and will it get better by summer"): what the answer leaves
     out is given back in its own words (also), for the page to offer */
  /* ---------- 7c. the word model (js/askwords.js, made by tools/ask/train.js): softmax regression learned from thousands of
     practice questions. It weighs the words of the question, their meaning groups and what the rules above found, and says how
     likely each topic is. The rules keep the last word on pesticides, on crops, places and words the app does not have, and on
     every number. The model settles what they leave open; where it is sure that they took one word for the question, it is
     believed; where the two stay apart, the box asks, with the likeliest topics first ---------- */
  let LAST = null, MODEL = null;
  const JOIN_AT = { agree: 0.3, open: 0.5, openRate: 0.65, odd: 0.85, lead: 1.4, unfed: 2, swap: 0.62, own: 0.15, low: 0.08, doubt: 0.35, unno: 0.6, ownNo: 0.15, spray: 0.75, no: 0.55, nos: 0.15 }; // from the practice questions, each judged by a model that had not learned it
  const M_ABC = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_", M_SMALL = setOf("my your you i we it is was are be do does did will would can could should have has had if when where what which who why how much many");
  const RATED = /^(?:fert\.|fertig\.|water\.need)/;
  function model(text) { // the file's text: topics and their bias, the meaning groups' words, then a mark a line with the topics it speaks for
    if (!text) { MODEL = null; return; }
    const at = c => M_ABC.indexOf(c), [head, lex, body] = text.split("\n==\n"), [tops, bias, scale] = head.split("\n"), V = new Map(), X = new Map();
    for (const l of lex.split("\n")) { const i = l.indexOf(" "); if (i > 0) for (const w of l.slice(i + 1).split(" ")) { if (!X.has(w)) X.set(w, []); X.get(w).push(l.slice(0, i)); } }
    for (const l of body.split("\n")) { const i = l.lastIndexOf("\t"); if (i > 0) V.set(l.slice(0, i), l.slice(i + 1)); }
    MODEL = { T: tops.split(" "), b: bias.split(" ").map(Number), k: +scale, V, X, at };
  }
  function marksOf(p, L, X) { // what the model looks at: words, pairs, beginnings, meaning groups, and the rules' own finding
    const f = new Map(), all = L.s.replace(/~ ?series ?~|[|,@~]/g, " ").trim().split(/\s+/).filter(Boolean), t = saidWords(L.s).map(stem), put = (k, v) => f.set(k, v === undefined ? 1 : v);
    for (const x of t) put("w" + x); for (let i = 1; i < t.length; i++) put(`b${t[i - 1]} ${t[i]}`); for (let i = 2; i < t.length; i++) put(`k${t[i - 2]} ${t[i]}`);
    if (t.length) { put("^" + t.slice(0, 2).join(" ")); put("$" + t[t.length - 1]); }
    for (const x of t) if (x.length > 5) put("p" + x.slice(0, 5));
    for (const x of all) if (M_SMALL.has(x)) put("s" + x);
    const g = [...new Set([...new Set(all.concat(t))].flatMap(x => X.get(x) || []))].sort(); g.forEach(c => put("c" + c)); for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) put(`d${g[i]}+${g[j]}`, 0.7);
    [...L.C].map(([k, c]) => [k, c.w]).sort((a, b) => b[1] - a[1]).slice(0, 6).forEach(([k, w]) => { if (w > 0) put("r" + k, Math.min(w, 20) / 8); });
    (p.topics || []).forEach(k => put((p.sure ? "R" : "q") + k, p.sure ? 2 : 1)); (p.near || []).forEach((k, i) => put("n" + k, 1 - i * 0.25)); put(p.sure ? "sure" : "open");
    for (const k of ["crop", "place", "period", "goal", "date", "water", "sys"]) if (p[k]) put(k); if ((p.unknown || []).length) put("unknown");
    put(t.length < 4 ? "len0" : t.length < 9 ? "len1" : "len2");
    return f;
  }
  function likely(p, L) { // the topics with their chance, best first
    const M = MODEL, v = M.b.slice(), X = marksOf(p, L, M.X), on = []; let z = 1;
    L.odd = 0; L.n = 0; for (const [m] of X) if (m[0] === "w") { L.n++; if (!M.V.has(m) && !M.X.has(m.slice(1)) && /[a-z]{3}/.test(m)) L.odd++; } // words it has never seen
    for (const [m, x] of X) { const w = M.V.get(m); if (w === undefined) continue; z += x * x; on.push([w, x]); }
    z = 1 / Math.sqrt(z); for (const [w, x] of on) for (let i = 0; i < w.length; i += 2) v[M.at(w[i])] += (M.at(w[i + 1]) - 32) * M.k * x * z;
    const m = Math.max(...v); let s = 0; const e = v.map(x => { const y = Math.exp(x - m); s += y; return y; });
    return M.T.map((k, i) => ({ k, p: e[i] / s })).sort((a, b) => b.p - a.p);
  }
  // what the two make of it: { force } a topic, { nearest } the choices to ask with, or null (as the rules have it)
  function settle(p, P, J, L) {
    const a = P[0], b = P[1] || { p: 0 }, no = k => /^no\./.test(k), R = p.topics || [], r0 = R[0] || "", own = r0 ? (P.find(x => x.k === r0) || { p: 0 }).p : 0;
    const list = P.filter(x => x.p > 0.03 && !no(x.k) && x.k !== "unclear").slice(0, 3).map(x => x.k), ask = list.length && L.odd * 2 < Math.max(L.n, 1) ? { nearest: list } : null; // half the words unseen: no guess
    // what goes on from the question before, two topics, a place outside, and what the rules hold back or know as a whole
    if (L.hold === true || p.carried && p.carried.includes("topics") || R.length > 1 || r0 === "no.place" || p.harm || a.k === "unclear" && p.sure && !no(r0) || L.n < 3 && (p.sure || (p.near || []).length) || p.sure && r0 === "define" || no(r0) && r0 === a.k) return null;
    const refuse = P.reduce((s, x) => s + (no(x.k) ? x.p : 0), 0); // how much speaks for a question the app does not answer
    const rated = RATED.test(a.k), money = / (?:price|prices|cost|costs|pay|worth|dollars?|money|cheap\w*|buy|buying|ton|sells?|profit|expensive|budget|afford|spend\w*|charge\w*|bill|precio|cuesta\w*|barat\w*|car[oa]) /.test(L.s);
    // no rate without a word for the feed, for a word no list knows, or where the money is asked; no meaning without its term
    const law = / (?:illegal|legal|legally|laws?|lawsuit|sue|suing|liable|fined?|permits?|court|closing) /.test(L.s), inside = / how (?:much|many) [a-z ]+(?:is|are) (?:there )?in (?:an? |the |my )?~?[a-z]+~? (?:\| )?$/.test(L.s); // "how much iron is in alfalfa"
    const word = L.hold === "word" && (rated || a.p < 0.75); // a word it does not know, where a product or a crop would stand
    const can = a.k !== "unclear" && !word && !(law && !no(a.k)) && !(inside && rated) && (no(a.k) || refuse < J.nos) && !/^no\.(?:crop|place)$/.test(a.k) && (a.k !== "define" || !!p.term || !!L.term) && !(rated && ((p.unknown || []).length || L.hold || /^fert/.test(a.k) && !FEED_WORD.test(L.s) && a.p < J.unfed)) && !(a.k === "fert.buy" && money) && !(L.hold === "crop" && /^(?:soil\.|water\.|stage\.|plant\.|crops\.)/.test(a.k) && a.k !== "soil.cover");
    if (p.sure && r0 && r0 !== "unclear") {
      if (r0 === a.k) return a.p >= J.agree ? null : ask;
      if (/^rain\.recent$/.test(r0) && p.period) return null; // a day, a month or a year of its own
      if (no(r0) && L.odd && (a.p < 0.8 || L.odd * 4 > L.n)) return null;
      if (no(r0)) { // a refusal: only a plain question of another kind gets past, never a rate
        const plain = can && !no(a.k) && !/^(?:water\.|stage\.)/.test(a.k) && !rated && !(a.k === "wind.practice" && a.p < 0.8) && !(a.k === "define" && r0 === "no.pesticide");
        return plain && !(r0 === "no.price" && money) && own < J.ownNo && a.p >= (r0 === "no.pesticide" ? J.spray : J.unno) ? { force: [a.k] } : null;
      }
      if (can && a.p >= (no(a.k) ? J.no : J.swap) && own < J.own) return { force: [a.k] };
      return own < J.low && a.p >= J.doubt ? ask : null;
    }
    if (can && a.p >= (L.odd ? J.odd : no(a.k) ? J.no : rated ? J.openRate : J.open) && a.p >= J.lead * b.p) return { force: [a.k] };
    return ask;
  }
  const parseM = (text, o) => { // the rules, then the model, then the rules again with the topic settled
    const p = parse1(text, o); if (!MODEL || !LAST || !clean(text)) return p;
    // after another question the model reads this one by itself: a crop or a place that was not said speaks for no topic
    let p0 = p; if (o && o.before) { const hold = LAST.hold; p0 = parse1(text, { ...o, before: null }); LAST.hold = hold || LAST.hold; }
    const P = likely(p0, LAST); if (P[0].k === "define" && !p.term) LAST.term = termIn(clean(text).toLowerCase());
    const J = settle(p, P, JOIN_AT, LAST), others = ks => P.filter(x => x.p > 0.03 && !/^no\./.test(x.k) && x.k !== "unclear" && !ks.includes(x.k)).slice(0, 3).map(x => x.k);
    if (!J) return p.sure && p.topics.length && !/^(?:no\.|help\.hello|unclear)/.test(p.topics[0]) ? { ...p, near: [...new Set(others(p.topics).concat(p.near || []))].slice(0, 3) } : p; // "Not right?" offers the next likely ones
    const LAST0 = LAST;
    if (J.nearest) return { ...p, topics: p.sure ? [] : p.topics, sure: false, near: J.nearest };
    const q = parse1(text, { ...(o || {}), force: J.force, term: LAST0.term });
    return q.sure && q.topics[0] === J.force[0] ? { ...q, near: [...new Set((p.sure ? p.topics : []).concat(others(J.force)))].filter(k => k !== J.force[0] && !/^no\./.test(k)).slice(0, 3), byModel: true } : p;
  };
  const THAN = /^\s*(?:is|does|do|are|did)\s+(.{2,40}?)\s+(?:(?:any|much|a lot|usually|normally|generally|really)\s+)*(drier|dryer|wetter|rainier|(?:get|gets|have|has|see)\s+(?:more|less)\s+(?:rain|moisture|rainfall))\s+(?:than|then)\s+(.{2,40}?)[\s?.!]*$/i;
  function parse(text, opts) {
    const th = THAN.exec(clean(text));
    if (th) { const at = x => parse1(`normal rain in ${x}`, { ...(opts || {}), before: null }), hereRe = /^(?:it|this|here|it here|this place|my (?:place|farm|field)|our (?:place|farm|county))$/i, A = hereRe.test(th[1]) ? parse1("normal rain here", { ...(opts || {}), before: null }) : at(th[1]), B = at(th[3]);
      if ((A.place || hereRe.test(th[1])) && B.place && !A.noPlace && !B.noPlace) return { ...A, text: clean(text), also: [`Normal rain in ${th[3]}`] }; }
    const p = parseM(text, opts), T = clean(text), cuts = [...T.matchAll(/\s*[?;]+\s*|\.\s+(?=[A-Za-z])|\s*,\s*(?:(?:and|y|also|plus|then)\s+)?|\s+(?:and|y|also|plus)\s+(?:also\s+|then\s+)?/gi)].filter(m => m.index > 3 && T.length - m.index - m[0].length > 5).slice(0, 5);
    if (!cuts.length || T.length > 260 || (p.topics || []).length > 2 && p.sure || /^no\.(?:crop|place)$/.test(p.topics[0]) || p.harm) return p;
    const o = opts || {}, sound = x => x.sure && !/^(?:no\.|help\.|define|unclear)/.test(x.topics[0]), long = s => s.trim().split(/\s+/).length;
    const kin = (a, b) => a.topics.concat(a.more || []).some(k => b.topics.includes(k));
    // a question of its own, not a remark on the first ("my well went dry, nitrogen for cotton")
    const asks = (t, x, refused) => /\b(?:how|hows|what|whats|when|which|where|why|is|are|was|were|does|do|did|can|could|will|would|should|cu[aá]nt\w*|cu[aá]ndo|qu[eé]|cu[aá]l|hay|va)\b/i.test(t.replace(/\b(?:i|we) (?:do|did|will|was|am|are|can)\b/gi, "")) && (!refused || !!(x.crop || x.place)) || /^(?:soil|fert|plant|freeze|crops|fertig)\./.test(x.topics[0]) && !!(x.crop || x.place) && !/^(?:i|we|my|our)\b/i.test(t);
    let best = null;
    for (const m of cuts) {
      const L = T.slice(0, m.index).trim(), Rt = T.slice(m.index + m[0].length).replace(/^(?:also|and|then|so|but)\s+/i, "").replace(/[\s?.!,;]+$/, "").trim(); if (long(L) < 2 || long(Rt) < 2) continue;
      const a = parse1(L, o), b = parse1(Rt, { ...o, before: a.sure ? a : o.before }), own = parse1(Rt, { ...o, before: null });
      if (!b.sure || /^(?:help\.|unclear)/.test(b.topics[0]) || b.carried.includes("topics") || !a.sure && !p.sure || kin(a, b) || !(sound(a) || a.topics[0] === "define" || /^no\.(?:pesticide|price|other|legal|livestock|diagnosis)/.test(a.topics[0])) || !(sound(b) || /^no\.(?:pesticide|price|other|legal|livestock|diagnosis)/.test(b.topics[0]) && sound(a))) continue;
      if (!own.sure && !/\b(?:it|that|this|they|them|will|how|what|when)\b/i.test(Rt)) continue; // "irrigated or dryland", "2 bales": no question of its own
      const hasA = p.sure && kin(p, a), hasB = p.sure && kin(p, b);
      if (hasA && hasB) return p;
      if (!asks(hasB && !hasA ? L : Rt, hasB && !hasA ? a : own, /^no\./.test((p.topics || [])[0] || ""))) continue;
      const len = m[0].trim().length; // "?" and ", and" cut better than "and"
      if (!best || len > best.len) best = { len, L, Rt, a, b, hasA, hasB };
    }
    if (!best) return p;
    const up = s => (/^[a-z][A-Z]/.test(s) ? s : s.charAt(0).toUpperCase() + s.slice(1));
    if (p.sure && /^no\.(?:price|other|legal|livestock|diagnosis)/.test(p.topics[0]) && (sound(best.a) || sound(best.b))) { const first = sound(best.a); return { ...(first ? best.a : best.b), also: [up((first ? best.Rt : best.L).replace(/[\s?.!,;]+$/, ""))] }; }
    if (best.hasA || best.hasB || p.sure && p.topics[0] === "define") return { ...p, also: [up(best.hasA || !best.hasB && kin(p, best.a) ? best.Rt : best.hasB ? best.L.replace(/[\s?.!,;]+$/, "") : best.Rt)] };
    return p.sure ? p : { ...best.a, also: [up(best.Rt)] }; // the whole was not clear, each part is
  }

  const CUT_W = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, una: 1, un: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7 }, CUT_NO = "(?<![a-z\\d.-])(\\d|one|two|three|four|five|six|seven|una?|dos|tres|cuatro|cinco|seis|siete)";
  const CUTS = new RegExp(`(?<!\\b(?:after|first|last|next|past|per|each|every|previous|despues de|primer[ao]s?|ultim[ao]s?)\\s+(?:the\\s+|las?\\s+|los?\\s+)?)${CUT_NO}[\\s-]*(?:hay\\s+)?(?:cuttings?|cuts?|cortes?)\\b`);
  const CUT_N = new RegExp(`(?<=\\b(?:cut|cutting|cortad[ao]|cortar(?:lo|la)?|corto)\\s+(?:it\\s+|hay\\s+|the hay\\s+)?)${CUT_NO}\\s+(?:times|veces)\\b`);

  function parse1(text, opts) {
    const o = opts || {}, before = o.before || null, now = o.now || new Date().getFullYear();
    const raw = clean(text).replace(/\b(La|El) (Ni[nñ][ao])\b/g, x => x.toLowerCase()).replace(/\bnite\b/gi, "night").replace(/\b(a|some|slight|little|the) tilt\b(?= (?:to|in|on)\b)/gi, "$1 slope").replace(/\bvale la pena (?:mandar a )?analizar (?:la tierra|el suelo)\b/gi, "is a soil test worth it").replace(/\b(?:christmas|xmas) eve\b|\bnochebuena\b/gi, "December 24").replace(/\b(?:christmas(?: day)?|xmas|navidad)\b(?!\s*(?:trees?|cactus|lights?|gifts?))/gi, "December 25").replace(/\bnew years? eve\b|\bnew year's eve\b/gi, "December 31").replace(/\bnew year'?s day\b/gi, "January 1"), low0 = spoken(flat(raw)), lang = langOf(low0, String(text)), es = lang === "es";
    // soils named like towns, then places, then numbers: each is cut out before the next is looked for
    let low = low0, series = null;
    low = low.replace(SERIES_RE, (m, hb, a, b, at) => {
      const w = hb || a || b;
      if (!hb && a && !new RegExp(`^(?:${SERIES})$`).test(a)) {
        const last = a.split(" ").pop(), from = at + a.length - last.length;
        // a name before a texture is a soil's name, in the list or not; after "in" or "near" it may still be the town
        if (!new RegExp(`^(?:${SERIES})$`).test(last) && (known(last) || last.length < 4 || /(?:in|near|at|around|by|from|outside|of|en) $/.test(low0.slice(0, from)))) return m;
        series = last; return a.slice(0, a.length - last.length) + "~".repeat(last.length);
      }
      series = w; return "~".repeat(m.length);
    });
    low = low.replace(SERIES_OR, m => { series = m.split(" ")[0]; return "~".repeat(m.length); });
    // "not in Lubbock but in Tahoka", "I live in Dallas but farm near Tulia": the place meant is the second
    const shown = low.replace(NOT_THERE, m => " ".repeat(m.length)).replace(LIVES, m => " ".repeat(m.length));
    const P = placeOf(raw, shown.replace(TYPE_RE, m => " ".repeat(m.length)).replace(/~/g, " ").replace(/\bjohnson grass/g, "johnson-grass").replace(/\bturkey(?= (?:litter|manure|barns?|houses?)\b)/g, "      ").replace(/\b(zacate|pasto|sacate) johnson\b/g, "$1-johnson"), { find: o.find, es });
    if (P.span || P.place) { const [a, b] = P.span || P.place.span; low = blank(low, a, b); }
    const CB = cropBefore(low, raw, before); low = CB.low;
    const N = numbers(raw, low, now);
    let place = P.place ? { ...P.place } : null, noPlace = P.no || null;
    if (N.coords) {
      const c = N.coords;
      if (c.lat >= 24 && c.lat <= 49.6 && c.lon >= -125 && c.lon <= -66) { place = { txt: c.txt, kind: "coords", st: null, lat: c.lat, lon: c.lon, hits: [], span: c.span }; noPlace = null; } else if (!place) noPlace = c.txt;
    } else if (N.zip) {
      const alone = /^(?:996|997|998|999|967|968|006|007|009)/.test(N.zip.zip);
      if (alone && !place) noPlace = N.zip.txt; else if (!place) place = { txt: N.zip.txt, kind: "zip", st: null, lat: null, lon: null, hits: [], span: N.zip.span };
    }
    // the sentence the topics are read from: places as @, soils named as ~series~
    let t = series ? low.replace(/~+/g, m => " ~series~ ".padEnd(m.length)) : low; const cuts = [P.span || (P.place && P.place.span), N.coords && N.coords.span, N.zip && N.zip.span].filter(Boolean).sort((a, b) => b[0] - a[0]);
    for (const [a, b] of cuts) t = t.slice(0, a) + " @ ".padEnd(b - a) + t.slice(b);
    const s = sayIt(t, t.length === raw.length ? raw : t, es).replace(/ ~ ?series ?~ /g, " ~series~ ").replace(TRAIT, " ");
    const wat = waterOf(s), cr = cropsOf(s, wat);
    let crop = cr.crop;
    // hay by itself: alfalfa or bermuda, whichever the plan here has; both: the reader picks
    let either = null;
    if (!crop && !cr.noCrop && (HAY.test(s) || !es && / hay /.test(s) && s.trim().split(" ").length < 4)) { const list = (o.crops || []).map(c => c.k || c), have = ["alfalfa", "bermuda"].filter(c => !list.length || list.includes(c)); /* the place's crops: keys, or { k, name } */ if (have.length === 1) crop = have[0]; else if (have.length) either = { kind: "crop", list: have, txt: "hay" }; else cr.noCrop = "hay"; }
    // a yield goal: a yield unit that fits the crop, and only one of them
    const goalLike = N.goals;
    if (!crop && !cr.noCrop && goalLike.some(g => g.unit === "bale" && g.v <= 8) && !/ (?:hay|round|square|straw) /.test(s)) crop = "cotton"; // only cotton's yield is told in bales
    if (!crop && !cr.noCrop && / lint /.test(s)) crop = "cotton";
    if (!crop && !cr.noCrop && / bales? /.test(s) && / (?:make|makes|made|yield|yields|average|averages|acre|lint|get) /.test(s) && !/ (?:hay|round|square|straw|grass|feed|cows?|cattle) /.test(s)) crop = "cotton";
    const withGoal = c => goalLike.map(g => ({ ...g, unit: g.unit || (c && BARE_UNIT[c] && BARE_UNIT[c](g.v)) || null }));
    const chooseGoal = c => {
      const all = withGoal(c), ok = all.filter(g => g.unit && !g.v2 && (c ? fits(c, g.unit, g.v) : /^(?:bu|cwt|bale|ton)$/.test(g.unit)));
      const lb = g => g.unit !== "lb" || g.v >= 1000 && /^(?:sorghum|rice|peanut|sunflower)$/.test(c || "") && !/(?:apply|applied|put|with|using|got|have|bag|bought|buy|needs?|get|supply|of)\s*$/.test(g.before || "") && !/^\s*(?:of|bags?|totes?) /.test(g.after || "") || /goal|yield|meta|for|shoot|expect|target|mak\w+|at |around|sacar|saque|sacando|rend\w+|rind\w+|lograr|cosech\w+|producir|alcanzar|llegar a/.test(g.before || "") && !/(?:apply|put|with|using|got|have|bag|needs?|get|supply)\s*$/.test(g.before || "") || /^\s*(?:of )?(?:lint|~|cotton|milo|sorghum|grain|peanuts?|rice|sunflowers?|yield|goal|crop|wheat)/.test(g.after || "") || /^\s*(?:$|[?,.])/.test(g.after || "") && /(?:~|cotton|milo|sorghum|peanuts?|rice|sunflowers?|dryland|irrigated)\s*,?\s*$/.test(g.before || "");
      let use = ok.filter(lb);
      const past = g => /(?:made|got|averaged|cut|yielded|last year|harvested|was|did)\s*(?:about |around |only )?$/.test(g.before || "") || /^\s*(?:last year|last season)/.test(g.after || "");
      if (use.length > 1) { const nu = use.filter(g => !past(g)); if (nu.length === 1) use = nu; else { const cue = use.filter(g => /(?:goal|for|shoot\w*|want|target|at)\s*(?:of |a |an |about )?$/.test(g.before || "")); use = cue.length === 1 ? cue : []; } }
      return { goal: use.length ? use[0] : null, rest: all.filter(g => g !== use[0] && !(use[0] && g.at === use[0].at)) };
    };
    const G = chooseGoal(crop);
    let goal = G.goal ? { v: G.goal.v, unit: G.goal.unit, txt: G.goal.txt, ...(G.goal.per ? { per: G.goal.per } : {}) } : null;

    const F = { low: ` ${low0} `, crop, noCrop: cr.noCrop, water: wat.water, sys: wat.sys, goalLike: !!goal, tests: N.tests, products: N.products, capMap: /\bMAP\b/.test(raw) && /[a-z]/.test(raw), period: N.period, ahead: N.ahead, farAhead: N.far, month: N.month, now, series, date: N.date, term: null, gpm: /\bgpm\b|gallons? (?:per|a) minute/.test(low0), context: before && before.crop && FOLLOW.test(s) };
    if (/ (?:yellow|white) corn (?:leaves|leaf|plants?|tips|tops|seedlings) /.test(s)) F.sick = true; // the leaves are yellow, not the corn
    // every name of a crop as one word ("maiz", "milo", "coastal"), so that the topics need not know them all
    let wholeYear = false;
    let one = s; for (const h of cr.hits.slice().reverse()) one = `${one.slice(0, h.at)}${CROP_AS[h.k]}${one.slice(h.end)}`;
    // "..., and how does it compare with normal?": the answers on rain and temperature say so by themselves
    one = one.replace(/( (?:rain|rained|snow|snowed|temperatures?|hot|cold|warm) .*?) (?:(?:and|but|[|,]) )+how (?:does|do|did) (?:it|that|this|they|those) (?:compare|stack up) (?:to|with|against) (?:the |a |an )?(?:normal|average|usual)(?= )/, "$1");
    // "the adjuster asked me when ...", "my aunt wants to know if ...": what is asked stands after it, who asks bears on nothing
    const HEAD = /^.* (?:(?:asked|asks|asking|ask|tell|telling|told) (?:me|us|him|her)|asks for|asked for|asking for|(?:wants?|wanted|needs?|like|trying|wondering) (?:to know|to find out|to see)|wondering|is asking)(?= (?:\w+ ){2,})/.exec(one);
    if (HEAD && !PEST_RE.test(HEAD[0]) && / (?:insur\w*|adjusters?|agent|banker|lender|landlord|landowner|rent\w*|fsa|nrcs|usda|bank|lease\w*|claims?|cows?|cattle|market|sold|sell) /.test(HEAD[0])) one = one.slice(HEAD[0].length);
    const C = score(one, F);
    if (o.debug) o.debug(one, C, F); // for the tests
    if (!o.force && !o.nearest) LAST = { s: one, C }; // for the word model
    const extra = leftover(wat.rest), points = POINTS.test(one) || FOLLOW.test(one); // the words that are no mere choice (a crop, a place, a time): none of them, and it goes on with the question before
    let R = pick(one, C, F); if (!before || extra.length && !points) R = weigh(one, R, false, C); // after another question, what is not said is first looked for in that one
    let topics = R.topics, sure = R.sure, near = R.near, more = R.more || [];

    let was0 = [];
    /* crops outside the 12, places outside the 48 */
    if (cr.noCrop && !crop && !/^no\./.test(topics[0] || "") && topics[0] !== "define" && !/^help\./.test(topics[0] || "")) {
      const about = !topics.length || topics.some(k => USES_CROP.test(k) || k === "crops.grown" || k === "soil.n") || / (?:like|likes|grow|grows|need|needs|good for|for|want|prefer) (?:\w+ )?/.test(s) && /^soil\.|^freeze/.test(topics[0] || "") && !/ (?:frost|freeze) /.test(s);
      if (about) { was0 = topics.slice(); topics = ["no.crop"]; sure = true; near = []; }
    } else if (cr.noCrop && crop && topics.some(k => USES_CROP.test(k)) && !cr.prev) {
      const joined = /^(?:gardens?|yards?)$/.test(cr.noCrop) && / in (?:my|the|our|a|mi|el) (?:gardens?|yards?) /.test(s) || new RegExp(` (?:for|on|of) (?:my |the |some )?${reEsc(cr.noCrop)} `).test(s) && !new RegExp(` (?:for|on|of) (?:my |the |some )?${CROPS.find(c => c[0] === crop)[1].split("|").map(x => `(?:${x})`).join("|")} `).test(s);
      if (joined) { was0 = topics.slice(); topics = ["no.crop"]; sure = true; near = []; crop = null; }
    }
    if (before && !noPlace && !place && before.noPlace && !HERE.test(low0) && (topics.some(k => !/^(?:define|help\.|no\.)/.test(k)) || !topics.length && (cr.crop || wat.water || wat.sys || N.period || N.date || FOLLOW.test(s) && !leftover(wat.rest).length) && !SMALLTALK.test(s))) noPlace = before.noPlace; // "nitrogen for corn in Ontario", "and phosphorus": still there
    const was = []; // what was asked of a crop or a place the app does not have: "and in Iowa" goes on with it
    if (noPlace && topics.length && !/^(?:no\.|define)/.test(topics[0])) was.push(...topics); else if (noPlace && before && before.was) was.push(...before.was);
    if (noPlace && topics[0] !== "define" && topics[0] !== "help.units" && !/^no\./.test(topics[0] || "")) { near = topics.concat(near).slice(0, 3); topics = ["no.place"]; sure = true; }

    /* A word no list knows, standing where a crop, a product or a place would: it may be any of them, so nothing is answered.
       "how much Zorvex per acre", "bags of Zorvex", "Zorvex with nitrogen on wheat", "camelina nitrogen rate" */
    const bare = one.replace(/ @ (?:(?:and|or|vs|versus|\||,) (?:in |near |at )?\w+ )+/g, " @ "), shortQ = one.trim().split(/\s+/).length <= 14; // "in Lubbock and Amarillo": the second town
    let held = false; // with o.force the topic is settled: nothing is held back for a word
    const unknown = [...new Set(strange(bare).filter(w => w.length > 2 && !(cr.noCrop || "").split(" ").includes(w)))];
    // at a place outside too ("what rate of Zorvex on corn in Iowa"): what was asked must not come back as a rate once another place is named
    const abroad = topics[0] === "no.place", T0 = abroad ? was : topics;
    if (sure && unknown.length && !/^(?:no\.|define|help\.)/.test(T0[0] || (abroad ? "fert" : "define"))) {
      const U = new Set(unknown), at = re => [...bare.matchAll(re)].some(m => U.has(m[1])), rates = /^(?:fert|fertig|plant|water|stage|crops)\b/.test(T0[0] || "");
      if (abroad && !R.topics.length && (crop || cr.noCrop || / (?:how much|how many|rates?|dose|cuanto|cuantos) /.test(one))
        || (!before || abroad) && !crop && !cr.noCrop && !either && T0.some(k => USES_CROP.test(k) && k !== "crops.yield")
        || at(/ (?:gallons|pounds|ounces|quarts|pints|bags|tons|units|rate|rates|cups|amount|dose|sacks|jugs) (?:of|for) (\w+)(?= )/g)
        || at(/ (?:how much|how many|what rate of|cuanto|cuantos) (\w+)(?= )/g) || at(/ (?:how much|how many|what rate of|cuanto|cuantos) \w+ (\w+)(?= )/g)
        || rates && at(/ (?:for|plant|planting|grow|growing|raise|mix|mixing|use|using|apply|applying|spray|spraying|add|adding|put|putting|echar|poner|aplicar) (?:(?:my|the|some|our|a) )?(\w+)(?= )/g)
        || rates && shortQ && at(/ (\w+) (?:rate|rates|with|and|plus|in|on|or)(?= )/g)
        || rates && shortQ && at(/ (?:with|and|plus|or|on) (?:(?:my|the|some|our|a) )?(\w+)(?= )/g)) { near = (abroad ? R.topics.concat(R.near || []) : topics.concat(near)).filter((k, i, L) => !/^(?:no\.|unclear)/.test(k) && L.indexOf(k) === i).slice(0, 3); topics = []; sure = false; was.length = 0; held = !o.force; }
    }
    if (unknown.length && topics[0] === "no.crop") was0 = [];
    if (F.eitherN) { topics = []; sure = false; near = ["soil.n", "fert.n"]; }
    // the general questions, as a whole; a crop or product of its own keeps what was read of it
    const word1 = place ? null : meansOf(low0) || (/(?:\bwhich means|\bwhat(?:'?s| does) (?:that|it|this)(?: even)? mean(?:ing)?|\bwhat is that|\bmeaning what)\W*$/.test(low0) ? termIn(low0) : null);
    // greetings and thanks, before the Spanish words are turned into English ones
    const plain0 = low0.replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim(), hello = /^(?:(?:hola|buenos dias|buenas tardes|buenas noches|buen dia|que tal|como estas?|quien eres(?: tu)?|quien es usted|que eres|como te llamas|muchas gracias|mil gracias|gracias|adios|hasta luego)(?: |$))+$/.test(plain0) || /^(?:(?:ok|okay|great|cool|alright|well|awesome|perfect) )*(?:thx|thanks|thank you|thank u|ty|tysm|gracias)(?: .*)?$/.test(plain0) && !/\b(?:how|what|when|where|which|why|can|does|is|are|do|will|should|need|now|but|que|cuando|cuanto|como)\b/.test(plain0) && plain0.split(" ").length < 10;
    // "... in the fall?" after the freeze dates, "when does it matter most" after the water, "what if I shoot for 3 bales" after a rate
    const goesOn = before && !noPlace && !cr.noCrop && !before.noCrop && (before.topics || [])[0], onTo = !goesOn ? null : goesOn === "freeze.dates" && /^(?:and |what about |how about |or |so )*(?:when )?(?:in |is |the |first |last |one |date )*(?:fall|spring|autumn|winter)(?: (?:one|freeze|frost|date))*$/.test(plain0) ? ["freeze.dates"]
      : /^water\./.test(goesOn) && / when (?:does|is|do|will) (?:it|that|they|the crop|water) .*(?:matter|count|critical|important|need it|worst|most) /.test(s) ? ["water.critical"]
      : /^(?:define|drought\.)/.test(goesOn) && /drought/.test(before.term || goesOn) && /^(?:so |and |ok |then )*(?:are|is) (?:we|it|this|here|my county|our county)(?: here| now| area| county)* (?:in|having|under) (?:one|it|a drought|that|drought)(?: (?:now|right now|here|too))*$/.test(plain0) ? ["drought.now"]
      : /^(?:define|soil\.)/.test(goesOn) && /^(?:so |and |ok |then )*(?:is|do i have|have i got|is that) (?:that |this |it )?(?:what|the kind|the type|the one)?(?: ?(?:of soil )?(?:i|we) (?:have|got|have here|have got))?(?: here)?$/.test(plain0) && / (?:have|got)\b/.test(plain0) ? ["soil.type"]
      : goesOn === "crops.grown" && /^(?:so |and |ok )*(?:how much|what|how many|how good) (?:do|does|did|can|will) (?:they|it|those|people|folks|farmers) (?:make|yield|get|produce|do)(?: (?:usually|normally|on average|per acre|an acre|here|around here))*$/.test(plain0) ? ["crops.yield"]
      : /^fert\./.test(goesOn) && goal && /^ (?:and |ok |so |but )*(?:what if|if|say|suppose|how about if|what about if) (?:i|we) (?:shoot|aim|go|push|try|want|plan|am shooting|make|got|get|set|hope)\b/.test(s) ? [goesOn] : null;
    const waterNow = /^(?:debo|debemos|puedo|podemos|tengo que|tenemos que|hay que|necesito|conviene|toca|ya toca|es hora de) (?:regar|poner agua|echar agua|prender el pivote)\b.{0,30}\b(?:hoy|manana|ahora|ya|esta semana|este fin|esta noche|todavia)\b/.test(plain0) || /^(?:debo|debemos|ya toca|toca|hay que) regar(?: ya| ahora)?$/.test(plain0);
    const whole1 = o.force ? o.force : hello ? ["help.hello"] : waterNow ? ["soil.moisture", "forecast.rain"] : onTo ? onTo : word1 ? ["define"] : !noPlace && !cr.noCrop ? generalOf(one) : null;
    // "neighbor says his field is fallow. which means?"
    if (word1) F.term = word1; else if (o.force && o.term && !F.term) F.term = o.term;
    if (whole1 && (o.force || hello || waterNow || word1 || onTo || !(topics[0] === "no.pesticide" && sure)) && !(before && FOLLOW.test(s) && sure)) { topics = whole1; sure = true; near = []; if (topics[0] === "rain.recent" && !N.period && / year/.test(one)) wholeYear = true; }
    const firm = () => { if (LAST && !o.force && !o.nearest) LAST.hold = true; }; // the word model leaves it as it is
    if (held && !noPlace && LAST && !o.force && !o.nearest) LAST.hold = "word"; else if (whole1 || F.eitherN || noPlace || before && (FOLLOW.test(s) || POINTS.test(s) && s.trim().split(/\s+/).length < 9 || s.trim().split(/\s+/).length < 5)) firm(); if (cr.noCrop && LAST && LAST.hold !== true && !o.force && !o.nearest) LAST.hold = "crop";
    // "my land", "our ground": nothing is asked
    const vague = !whole1 && !before && !place && !noPlace && !crop && !cr.noCrop && !N.period && s.trim().split(/\s+/).every(w => general.has(w)) && !/ (?:how|what) /.test(s);
    // "what about next year", with nothing asked before
    if (!before && !crop && !cr.noCrop && !place && !noPlace && /^ (?:(?:and|so|ok|okay|but|well) )*(?:(?:what|how) about )?(?:the )?(?:next|last|this) (?:year|season|week|month|spring|summer|fall|winter)(?: \|)? $/.test(one)) { near = /last/.test(one) ? ["rain.normal", "temp.recent", "drought.history"] : /week|month/.test(one) ? ["forecast.week", "outlook", "rain.normal"] : ["outlook", "forecast.week", "rain.normal"]; topics = []; sure = false; firm(); }
    if (!before && !crop && !cr.noCrop && /^ (?:(?:and|so|ok|hey) )*(?:is|are|was) (?:it|they|that|this|these|those) (?:all |still |even )?(?:ready|done|good|ok|okay|right|time|safe|bad|enough|worth it|close|there)(?: (?:yet|now|here|already|today))?(?: \|)? $/.test(one)) { near = topics.filter(k => !/^no\./.test(k)).slice(0, 3); topics = []; sure = false; firm(); }
    if (vague && !/^(?:help\.|define)/.test(topics[0] || "")) { near = [...new Set(["soil.type", ...topics.filter(k => !/^no\./.test(k)), "drought.now", "wind.risk"])].slice(0, 3); topics = []; sure = false; firm(); }

    // "which crop needs the most nitrogen": no crop is named, and the plan's own is not the answer
    if (sure && !crop && !cr.noCrop && topics.some(k => USES_CROP.test(k) && k !== "crops.yield") && / (?:which|what) (?:of these |of the )?crops? .*(?:most|least|more|less|fewest|highest|lowest) /.test(one)) { near = topics.concat(near).slice(0, 3); topics = []; sure = false; firm(); }
    // "nitrogen for tomatillas": a word no list knows, where the crop stands: ask
    if (sure && !before && !crop && !cr.noCrop && topics.some(k => USES_CROP.test(k) && k !== "crops.yield")) {
      const u = / (?:for|on|plant|planting|grow|growing|raise) (?:my |the |some |our )?([a-z]{5,})(?= )/.exec(one);
      if (u && !(COMMON.has(u[1]) || VOCAB_SET.has(u[1]) || SOFT.has(u[1]) || LEAVE.has(u[1]) || EN_SMALL.has(u[1]) || TERM_WORD.has(u[1]) || MONTHS[u[1]] || (BOOK = BOOK || book(SAID)).marks.has(stem(u[1])))) { near = topics.concat(near).slice(0, 3); topics = []; sure = false; firm(); }
    }

    /* a follow-up: what is not said is the question before's */
    const carried = [];
    const said = { crop: !!crop || !!cr.noCrop || !!either, water: !!wat.water, sys: !!wat.sys, goal: !!goal, place: !!place || !!noPlace, period: !!N.period, date: !!N.date };
    let water = wat.water, sys = wat.sys, period = N.period, date = N.date, crops = cr.crops, still = null;
    if (before) {
      const thanks = /^ (?:(?:thanks?|thank you|hi|hello|hey|bye|ok|okay|cool|great|yes|no|lol|wow|good|very|much|so|a|lot|that|helps|\|) )+$/.test(s);
      const REF = /^no\.(?:pesticide|diagnosis|price|livestock|legal|other)$/, b1 = (before.topics || [])[0] || "", few = s.trim().split(" ").length <= 9;
      const fed = / (?:nitrogen|phosphorus|potash|sulfur|zinc|boron|lime|gypsum|iron|npk|fertiliz\w*|topdress|sidedress|urea|uan|manure|litter|compost|nutrients?|water|irrigat(?:e|ion|ing)|rain|yield) /.test(one);
      // refused, and it goes on in the same way: "how much roundup on corn", "ok what do I put on then", "for 100 acres"
      if (REF.test(b1) && few && !fed && !cr.noCrop && !noPlace && !/^(?:no\.|define|help\.)/.test(topics[0] || "") && !thanks && (!topics.length || !sure || /^(?:fert\.|crops\.|area)/.test(topics[0]) || !leftover(wat.rest).some(w => !/^(?:today|tomorrow|tonight|now|then|here)$/.test(w)) && !said.place) && (FOLLOW.test(s) || POINTS.test(s) || / (?:put|apply|use|spray|need|rate|rates|do|give|throw|per|acre|acres|treat|fix|help|it|much) /.test(s))) still = b1;
      // a crop the app does not have, and no other named since
      if (before.noCrop && /^no\.crop$/.test(b1) && !said.crop && !still && (topics.some(k => USES_CROP.test(k)) || !topics.length && few && FOLLOW.test(s) && !extra.length)) { cr.noCrop = before.noCrop; still = "no.crop"; was0 = topics.filter(k => USES_CROP.test(k)); }
      // "nitrogen for cotton", "and Outlook": a spray's name as likely as the outlook
      if (/^(?:fert|fertig|plant|water|stage|no\.pest)/.test(b1) && new RegExp(`^ (?:(?:and|or|what about|how about|plus|with|also) )+(?:the |some )?(?:${PLAIN_BRAND}) (?:\\| )?$`).test(one)) { near = topics.concat(near).slice(0, 3); topics = []; sure = false; still = "ask"; }
      // "how much Zorvex on cotton", "what do I put on it": the word before is still not known
      if (b1 === "unclear" && before.unknown && few && !fed && !still && !thanks && !unknown.length && (!topics.length || /^fert\.(?:all|buy)|^crops\./.test(topics[0])) && !leftover(wat.rest).some(w => !/^(?:put|apply|use|down|out|it)$/.test(w))) { near = topics.concat(near).slice(0, 3); topics = []; sure = false; still = "ask"; }
      // "nitrogen for cotton", "and for the sunflowers in it": a plant in the crop
      if (before.crop && said.crop && crop !== before.crop && !fed && / (?:in|on|out of|from) (?:it|them|there|that|the (?:field|crop)) /.test(s) && FOLLOW.test(s)) still = "no.pesticide";
    }
    if (still) firm();
    if (still === "ask") { /* below: unclear */ } else if (still) { topics = [still]; sure = true; near = []; } else if (before) {
      // "and the month before that"
      { const B = before.period, w = / (month|week|year) before(?: (?:that|last|it))? /.exec(s), b0 = (before.topics || [])[0] || "";
        if (w && B && !said.period && /^(?:rain|temp|drought)\./.test(b0)) {
          const back = B.year && !B.m && !B.m2 ? { year: B.year - 1, txt: String(B.year - 1) } : B.m && B.year && w[1] !== "week" ? w[1] === "year" ? { m: B.m, year: B.year - 1, txt: `${MONTH_NAMES[B.m - 1]} ${B.year - 1}` } : { m: B.m === 1 ? 12 : B.m - 1, year: B.m === 1 ? B.year - 1 : B.year, txt: `${MONTH_NAMES[(B.m + 10) % 12]} ${B.m === 1 ? B.year - 1 : B.year}` } : /last (?:month|week|year)/.test(B.txt || "") ? w[1] === "year" ? { year: now - 2, txt: String(now - 2) } : { txt: `the ${w[1]} before last` } : null;
          if (back) { period = back; said.period = true; topics = [b0]; sure = true; near = []; N.unused.length = 0; }
        } }
      // "how does it compare with 2012" after this week's drought
      if (/^drought\./.test((before.topics || [])[0] || "") && N.period && N.period.year < now && / (?:compare|compared|compares|like|than|as) /.test(s) && s.trim().split(" ").length <= 9 && !said.crop) { topics = ["drought.history"]; sure = true; near = []; }
      const bt = /^no\.(?:crop|place)$/.test((before.topics || [])[0] || "") && before.was ? before.was.slice() : (before.topics || []).filter(k => k !== "unclear" && !/^no\./.test(k)), short = s.trim().split(" ").length <= 7;
      // "60 days?" after "the last 30 days"
      if (!said.period && before.period && before.period.days && short && N.unused.length === 1) { const g = /^(\d{1,3}) (days?|weeks?|months?)$/.exec(N.unused[0][1].toLowerCase()); if (g) { period = { days: +g[1] * (/^d/.test(g[2]) ? 1 : /^w/.test(g[2]) ? 7 : 30), txt: N.unused[0][1] }; said.period = true; N.unused.length = 0; topics = []; sure = false; } }
      const starts = FOLLOW.test(s), points = POINTS.test(s); let own = topics.length > 0 && !(topics.length === 1 && !sure);
      const choices = said.crop || said.water || said.sys || said.place || said.period || said.date || cr.noCrop;
      let follow = false;
      const b0 = bt[0] || "";
      if (topics[0] === "define" && F.term === "normal" && /^(?:rain|temp|forecast)\./.test(b0)) { topics = [/^temp/.test(b0) ? "temp.recent" : "rain.normal"]; own = true; }
      // "how strong", "what about the direction" after a question on the wind
      if (!own && short && /^wind\./.test(b0)) { const X = pick(s, score(`${s}wind `, F), F); if (X.sure && /^wind\./.test(X.topics[0] || "")) { topics = X.topics; sure = own = true; near = X.near; } }
      // "and the first one" after the last freeze
      if (!own && short && b0 === "freeze.dates" && / (?:first|last|other|early|late|earliest|latest)(?: one)? /.test(s) && !leftover(s).filter(w => !/^(?:first|last|early|late|earliest|latest)$/.test(w)).length) { topics = ["freeze.dates"]; sure = own = true; near = []; }
      // "what about tomorrow" after "will it rain today": rain still
      if (own && topics[0] === "forecast.week" && b0 === "forecast.rain" && N.ahead && !leftover(s).length) topics = [b0];
      // "ok and the wind" after a forecast: the days ahead still
      if (!own && short && /^forecast\./.test(b0) && !said.period && !strange(one).length && / (?:wind|windy|gust|temperature|hot|cold|warm|highs|lows|humid|humidity) /.test(s) && !/ (?:soil|blow\w*|erosion|month|months|average|normal|usually) /.test(s)) { topics = ["forecast.week"]; sure = own = true; near = []; }
      // "how much of that comes as rain" after a crop's water: the answer on the water says it
      if (!own && short && /^water\.need/.test(b0) && / (?:that|it|this) /.test(s) && / rain /.test(s)) { topics = ["water.need"]; sure = own = true; near = ["rain.normal"]; }
      // "and how much water will it use": read with the crop of the question before
      if (!own && before.crop && !said.crop && !said.period && !strange(one).length) { const F2 = { ...F, crop: before.crop }, X = pick(one, score(one, F2), F2); if (X.sure && USES_CROP.test(X.topics[0])) { topics = X.topics; sure = own = true; near = X.near; } }
      // "can some of it go through the pivot" after a rate; "since when" after a drought; "is that a lot" after a rain
      if (/^fert\./.test(b0) && / (?:it|some|part|half|rest|all|that) /.test(s) && / (?:through|via|down|in|with|by) (?:(?:the|my|our|a) )?(?:pivot|drip|irrigation|water|sprinkler|well|tape|lines?) /.test(s)) { topics = ["fertig.split"]; sure = own = true; near = []; }
      // "how much of that goes on at planting" after a rate: its split, which the app has for irrigated fields
      if (/^(?:fert\.(?:n|all)|fertig)/.test(b0) && !strange(one).length && (/ (?:how much|how many|what|which|percent|part|share|pounds|units|half|all|some|most|rest) (?:\w+ ){0,3}(?:it|that|this|them) .*(?:at planting|preplant|pre plant|before planting|starter|up front|sidedress|topdress|early|later|after planting|in the (?:spring|fall|summer)|in season) /.test(s) || / (?:it|that|them) (?:all )?(?:in|on|out|down) (?:at once|in one (?:shot|pass|trip)|all at once) | split (?:it|that|this|them)(?: up)? | when (?:do|does|should|would|can|is) (?:i |we |it |that )(?:put|apply|go|goes|run|applied)(?: (?:it|that|them))?(?: (?:on|down|out))? (?:$|\|)/.test(s))) { const wet = (wat.water || before.water) === "irrigated"; topics = wet ? ["fertig.split"] : []; sure = wet; own = true; near = wet ? [] : ["fert.n", "fertig.split"]; }
      if (/^drought\./.test(b0) && / (?:since when|how long|when did (?:it|this|that) (?:start|begin|set in)) /.test(s) && short && !said.crop && !(sure && topics.length && !/^(?:drought|rain)\./.test(topics[0]))) { topics = ["drought.history"]; sure = own = true; near = ["drought.now"]; }
      if (/^rain\./.test(b0) && short && / (?:is|was) (?:that|this|it) (?:(?:about|a|very|too|really|pretty) )*(?:lot|much|normal|good|bad|unusual|high|low|enough|typical|average|little|usual|more|less) /.test(s) && !said.crop && !cr.noCrop) { topics = ["rain.normal"]; sure = own = true; near = []; }
      if (/^forecast\./.test(b0) && /^ (?:(?:and|but|so) )?how much(?: (?:rain|of it|then|total|is that))?(?: \|)? $/.test(s)) { topics = [b0]; sure = own = true; near = []; }
      // two were as likely: the one of the same kind as the question before
      if (!own && short && !choices && !strange(one).length) { const same = near.filter(k => topOf(k) === topOf(b0)); if (same.length === 1) { topics = same; sure = own = true; near = near.filter(k => k !== same[0]); } }
      // "make it 250", "at 3": a number alone takes the unit of the goal before
      if (!goal && before.goal && N.unused.length === 1 && /^\d[\d.,]*$/.test(N.unused[0][1]) && short) {
        const v = numOf(N.unused[0][1]), c = crop || before.crop;
        if (fits(c, before.goal.unit, v)) { goal = { v, unit: before.goal.unit, txt: N.unused[0][1] }; said.goal = true; N.unused.length = 0; }
      }
      // a crop bears on nothing in the weather: "is that too high for peanuts" after the week's highs is not the highs again
      const cropOnly = (said.crop || cr.noCrop) && !(said.water || said.sys || said.place || said.period || said.date) && bt.length > 0 && bt.every(k => /^(?:temp|rain|forecast|outlook|drought|basin|help)\b/.test(k));
      // "what if I irrigate it" after a rate: the same question for the other water
      if (own && /^water\./.test(topics[0]) && /^(?:fert|crops|plant|stage)\./.test(b0) && water && !said.crop && /^ (?:(?:and|so|ok|okay|but|well) )*(?:what if|if|what about if|say|suppose|now if) (?:i|we|it|they|you) (?:(?:do|did|does|will|would|can|could|not|never|just|only|also|to|have|had|decide|decided|want|start|started|is|was|were|are|am) ){0,4}(?:irrigates?|irrigated|water|watered)(?: (?:it|them|that|this|the field|the crop))?(?: \|)? $/.test(s)) { topics = []; near = []; sure = own = false; }
      // a time alone goes on only with a question that has one ("last 90?"), not with a rate ("how was 2022")
      const timeOnly = (said.period && !(period && period.year === now && !period.m) || said.date || N.ahead) && !bt.some(k => /^(?:rain|temp|drought|forecast|outlook|wind|plant|stage|freeze)\b/.test(k));
      if (!own && !extra.length && !cropOnly && !timeOnly && bt.length && (starts || short) && (choices || said.goal || N.ahead || / (?:per|each|every|a|in) (?:week|day|month|acre|cutting|inches|pounds|bales|bushels) | total /.test(s))) { // "what about irrigated", "last 90?", "at 3 bales"
        follow = true; topics = bt.slice(0, 3); sure = before.sure !== false; near = []; carried.push("topics");
        if (N.ahead && /^(?:rain|temp)\.recent/.test(topics[0]) && !said.period && /^\w+day$/i.test(N.ahead.txt) && !/^today$/i.test(N.ahead.txt)) { near = [topics[0], /^rain/.test(topics[0]) ? "forecast.rain" : "forecast.week"]; topics = []; sure = false; } // "and sunday" after last week's rain: the one past, or the one to come
        else if (N.ahead && /^rain\.|^temp/.test(topics[0]) && !said.period) topics = [/^rain/.test(topics[0]) ? "forecast.rain" : "forecast.week"];
        if (topics[0] === "drought.now" && (N.period && (N.period.year < now || N.period.from || N.period.years))) topics = ["drought.history"];
        if (cr.noCrop && !crop) { topics = ["no.crop"]; sure = true; }
        if (noPlace) { topics = ["no.place"]; sure = true; }
      } else if (own && bt.length && (starts || points && short || short && !said.crop && topics.every(k => topOf(k) === topOf(bt[0])))) follow = true; // "and sulfur", "is that too high for peanuts"
      if (own && follow && /^forecast/.test(topics[0]) && bt[0] === topics[0]) follow = true;
      const need = topics.some(k => USES_CROP.test(k));
      if (!said.place && before.place && !HERE.test(low0)) { place = { ...before.place }; carried.push("place"); }
      if (!said.crop && before.crop && (follow || need)) { crop = before.crop; crops = before.crops || []; carried.push("crop"); }
      if (follow || !said.crop && need && / (?:it|that|them|this) /.test(s)) {
        const same = !said.crop || crop === before.crop;
        if (!said.water && before.water && (follow || same)) { water = before.water; carried.push("water"); }
        if (!said.sys && before.sys && water === "irrigated" && !said.water) { sys = before.sys; carried.push("sys"); }
        const dried = said.water && water !== before.water; // another water has another yield goal
        if (!said.goal && before.goal && same && !dried) { goal = { ...before.goal }; carried.push("goal"); }
        if (!said.date && !said.period && !/\b(?:today|tonight|tomorrow|weekend|this week|next week|now|hoy|ma[nñ]ana|esta (?:noche|semana)|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/.test(low0) && before.date && same) { date = before.date; carried.push("date"); }
        const DAYS = /^(?:rain\.|temp\.)/, back = / (?:it|that|this|same) /.test(s) && topics.some(k => DAYS.test(k)) && bt.some(k => DAYS.test(k)); // "how does that compare with normal": the same days
        if (!said.period && before.period && (back || (carried.includes("topics") || starts) && topics.some(k => (before.topics || []).includes(k)))) { period = before.period; carried.push("period"); }
      }
    }
    if (before && before.noPlace && !place && !noPlace && !HERE.test(low0) && sure && topics.some(k => !/^(?:define|help\.|no\.)/.test(k))) { noPlace = before.noPlace; was.push(...topics); topics = ["no.place"]; near = []; }
    // a goal said for the crop of the question before ("at 3 bales")
    if (!G.goal && N.goals.length && crop && crop !== cr.crop) { const g = chooseGoal(crop); if (g.goal) { goal = { v: g.goal.v, unit: g.goal.unit, txt: g.goal.txt, ...(g.goal.per ? { per: g.goal.per } : {}) }; G.rest = g.rest; const i = carried.indexOf("goal"); if (i >= 0) carried.splice(i, 1); } }
    if (cr.crop && goal && !fits(cr.crop, goal.unit, goal.v)) goal = null;

    if (held && !still && !/^(?:no\.|define|help\.)/.test(topics[0] || "")) { near = topics.concat(near).filter((k, i, L) => L.indexOf(k) === i).slice(0, 3); topics = []; sure = false; } // no rule of a follow-up brings back what a word nobody knows took away
    if (!topics.length && before && still !== "ask" && !held) { const X = weigh(one, { topics: [], sure: false, near }, true); topics = X.topics; sure = X.sure; near = X.near; }
    if (!topics.length && before && / (?:what (?:does|is) (?:that|this|it)(?: \w+)? mean|mean by that|meaning of (?:that|this)) /.test(s) && TERM_OF[(before.topics || [])[0]]) { topics = ["define"]; sure = true; F.term = TERM_OF[before.topics[0]]; }
    /* nothing clear: say so, with the nearest topics */
    if (!topics.length || !sure) {
      if (!before && crop && !extra.length && !N.period && !place && s.trim().split(" ").length <= 2) near = ["fert.n", "plant.date", "water.need", "stage.dates"]; // a crop's name alone
      if (!near.length && before && !said.crop && !extra.length && s.trim().split(" ").length <= 7 && !SMALLTALK.test(s)) near = (before.topics || []).filter(k => k !== "unclear" && !/^no\./.test(k));
      if (!near.length) near = / (?:put|apply|spread|throw|lay|need) /.test(s) ? ["fert.all", "water.need", "plant.date"].slice(0, 2 + (crop ? 1 : 0)) : crop ? (place ? ["crops.yield", "plant.date", "fert.n"] : ["fert.n", "plant.date", "water.need", "stage.dates"]) : place && !/ \w{4,} /.test(s.replace(/@/g, "")) ? ["soil.type", "drought.now", "forecast.week"] : [];
      // one topic only is near, and every word is known ("soil", "planting"): that one
      if (near.length === 1 && !vague && !before && !crop && (SOFT_WORD.find(x => x[0] === near[0]) || [0, {}])[1] && saidWords(one).some(x => (SOFT_WORD.find(y => y[0] === near[0]) || [0, {}])[1][x]) && s.trim().split(" ").length <= 4 && !strange(one).length) { topics = near; near = []; sure = true; }
      else { topics = ["unclear"]; sure = false; more = []; }
    }
    // two waters, or two crops each with its water and its goal: all that was asked, for the page to answer one by one
    if (either && !topics.some(k => USES_CROP.test(k))) either = null;
    // "3 cuttings", "4-cut": of a hay's season, not "after 2 cuttings"
    let mow = null;
    if (/^(?:bermuda|alfalfa)$/.test(crop || "")) {
      const m = CUTS.exec(low) || CUT_N.exec(low);
      if (m) { const v = /^\d$/.test(m[1]) ? +m[1] : CUT_W[m[1]]; if (v > 0 && v < 9) mow = { v, txt: clean(m[0]), at: m.index, end: m.index + m[0].length }; }
      if (!mow && before && before.cuts && carried.includes("crop")) { mow = { ...before.cuts }; carried.push("cuts"); }
    }
    // "40 to 50 bushels": the reader picks one of the two
    const span2 = !goal && !either && sure && topics.some(k => /^fert/.test(k)) && N.goals.filter(g => g.v2).map(g => ({ ...g, unit: g.unit || (crop && BARE_UNIT[crop] && BARE_UNIT[crop](g.v)) })).find(g => g.unit && (crop ? fits(crop, g.unit, g.v) && fits(crop, g.unit, g.v2) : /^(?:bu|cwt|bale)$/.test(g.unit)));
    if (span2) either = { kind: "goal", list: [span2.v, span2.v2].map(v => ({ v, unit: span2.unit, txt: `${v} ${span2.unit}`, ...(span2.per ? { per: span2.per } : {}) })), txt: span2.txt };
    let pairs = null, waters = null;
    const kinds = new Set(cr.hits.map(h => h.k)).size;
    if (wat.both && topics.some(k => /^(?:fert|plant|water|fertig)\./.test(k))) {
      const cropIn = t => cropsOf(sayIt(t, t, es), null).hits.map(h => h.k);
      const goalsIn = (c, a, b) => { const g = N.goals.filter(x => x.at >= a && x.at < b && !x.v2).map(x => ({ ...x, unit: x.unit || (c && BARE_UNIT[c] && BARE_UNIT[c](x.v)) || null })).find(x => x.unit && c && fits(c, x.unit, x.v)); return g ? { v: g.v, unit: g.unit, txt: g.txt, ...(g.per ? { per: g.per } : {}) } : null; };
      const X = pairsOf(low, cropIn, goalsIn);
      if (X && X.pairs && kinds > 1 && cr.crops.length < 2) { const mine = X.pairs.find(x => x.crop === crop); if (mine) { water = mine.water; sys = mine.sys; } } // one crop is asked for, the other only told of
      else if (X && X.pairs) { pairs = X.pairs; pairs.forEach(x => { x.crop = x.crop || crop; }); crop = pairs[0].crop; water = pairs[0].water; sys = pairs[0].sys; goal = pairs[0].goal; const used = pairs.map(x => x.goal && x.goal.txt); G.rest = N.goals.filter(g => !used.includes(g.txt)); }
      else if (X) { waters = X.waters; water = waters[0]; }
    }
    // for a forecast the days ahead are the period; elsewhere they are not a period
    let per = null;
    if (/^(?:forecast|outlook)/.test(topics[0])) per = N.ahead ? { txt: N.ahead.txt } : null;
    else if (topics[0] === "plant.date" || topics[0] === "plant.insurance" || topics[0] === "stage.dates") per = period && (period.year || period.from) ? period : null;
    else per = period;
    if (!per && wholeYear) per = { txt: "this year" };
    if (!per && /^(?:rain|temp)\.recent$/.test(topics[0]) && !date) { const m = /\b(this week|this month|esta semana|este mes)\b|\bsince the (?:first|1st) of (?:the|this) month\b/.exec(low0); if (m) per = { txt: m[1] || "this month" }; }
    if (per) { per = { ...per }; delete per.at; }
    if (place) { delete place.span; }
    // a time the answer has no use for ("this week" for a season's water), the crop before, a crop the app does not have
    const idle = [], has1 = re => topics.some(k => re.test(k)), only = re => topics.every(k => re.test(k)), YEARLY = /^(?:this (?:year|season)|for the year|the year|so far this year|este ano|year to date|ytd|today|tonight|hoy)$/i;
    const long = s.trim().split(" ").length > 28; // a long story tells of times that bear on nothing
    if (sure && !long && !/^(?:no\.|help|define|unclear)/.test(topics[0])) idle.push(...N.over);
    // "gdd from May 1 to September 1": the first day is the planting date, the last is not used
    if (topics[0] === "stage.dates" && !date && period && period.a) { date = period.a; if (period.last) idle.push([(N.period || {}).at || 0, period.last]); }
    if (sure && !/^(?:no\.|help|define|unclear)/.test(topics[0])) {
      const say = x => { if (x && x.txt && !YEARLY.test(x.txt) && !(x.year === now && !x.m) && !carried.includes("period") && !long) idle.push([x.at || 0, x.txt]); };
      if (only(/^(?:fert|water|fertig|plant|soil|crops|freeze|basin)\.(?!moisture|yield)/)) { if (!(only(/^plant|^freeze|^soil|^basin/) && N.period && N.period.m && !N.period.year)) say(N.period); if (N.ahead && !N.ahead.named && !only(/^plant|^soil|^freeze|^basin/) && !(N.period && N.period.txt === N.ahead.txt)) say(N.ahead); }
      if (only(/^wind\./) && N.period && !N.period.m) say(N.period);
      if (has1(/^temp\./) && / ever /.test(s) && !N.period) { const at = low.search(/(?<![a-z])ever(?![a-z])/); if (at >= 0) idle.push([at, "ever"]); }
      if (has1(/^(?:fert|plant|water|stage|fertig|crops)\./)) { idle.push(...CB.out); if (cr.noCrop && crop && topics[0] !== "no.crop" && !cr.prev && !/^(?:pastures?|hay)$/.test(cr.noCrop) && low.includes(cr.noCrop)) idle.push([low.indexOf(cr.noCrop), cr.noCrop]); }
    }
    const unused = N.unused.filter(x => !(mow && x[0] >= mow.at && x[0] < mow.end)).concat(idle, G.rest.filter(g => !(goal && g.txt === goal.txt)).map(g => [g.at, g.txt])).sort((a, b) => a[0] - b[0]).map(x => x[1].trim()).filter((x, i, a) => x && a.indexOf(x) === i && !(has1(/^water\./) && /^(?:in |per |for |over |during )?(?:(?:a|the|this|per|each|every|one|whole|all|growing) )*seasons?$/i.test(x)) && !(has1(/^freeze\./) && /^(?:in |the )*(?:last|first|next|this|late|early)? ?(?:spring|fall|autumn|winter)$/i.test(x)));
    if (N.ahead && N.ahead.days > 7 && /^(?:forecast|outlook)/.test(topics[0])) { const i = unused.indexOf(N.ahead.txt); if (i >= 0) unused.splice(i, 1); } // these answers say themselves how far ahead they go
    const out = { topics: topics.slice(0, 3), sure, near: near.filter(k => !topics.includes(k)).slice(0, sure ? 3 : 4), crop: crop || null, crops, noCrop: cr.noCrop && (!crop || topics[0] === "no.crop" || !cr.prev) ? (es ? cr.noCrop.replace(/ of /g, " de ").replace(/ for /g, " para ") : cr.noCrop) : null, water: water || null, sys: sys || null,
      goal, place, noPlace, date: date || null, period: per, term: topics.includes("define") ? F.term : null, tests: N.tests, unused, carried: carried.filter(k => k !== "topics"), lang };
    if (mow) out.cuts = { v: mow.v, txt: mow.txt };
    if (N.products.length) out.products = N.products;
    if (unknown.length) out.unknown = unknown;
    { const W0 = topics[0] === "no.crop" ? (was0.length ? was0 : before && before.was || []) : topics[0] === "no.place" ? was : []; if (W0.length) out.was = W0.filter(k => !/^(?:no\.|unclear)/.test(k)).slice(0, 3); }
    if (F.harm && topics[0] === "no.other") out.harm = true;
    more = topics.slice(3).concat(more).filter((k, i, a) => !out.topics.includes(k) && a.indexOf(k) === i); if (more.length && sure) out.more = more;
    if (either && sure) out.either = either;
    if (pairs) out.pairs = pairs; else if (waters) out.waters = waters;
    return out;
  }

  /* Do the words in the search box read as a question? Cheap: no list is read. A place, an address, a ZIP code or
     coordinates never do ("Rice, TX", "Cotton County, OK", "What Cheer, Iowa"). */
  const ASKS = /^(?:how|hows|what|whats|wat|when|whens|where|wheres|which|who|whos|why|is|are|am|was|were|do|does|did|can|could|will|would|should|has|have|show|tell|explain|give|any|chance|define|compare|need|help|cuanto|cuanta|cuantos|cuantas|cuando|donde|como|que|cual|cuales|quien|por que|hay|va a)\b/;
  const CLEAR = /\b(?:nitrogen|phosphorus|phosphate|potash|potassium|fertilizer|fertility|fertigation|rainfall|precip\w*|forecast|drought|weather|temperature|humidity|erosion|erodib\w*|moisture|organic matter|salinity|sodium|cec|huc|watershed|runoff|irrigation|irrigated|dryland|insurance|planting|plant date|yield|yields|soil type|soil ph|ph|gdd|frost dates?|freeze dates?|last frost|first frost|first freeze|last freeze|wind speed|gusts?|lbs?|bushels?|bu\/ac|per acre|download|metric|celsius|fahrenheit|nitrogeno|fertilizante|abono|sequia|pronostico|lluvia|siembra|sembrar|riego|helada|suelo|viento)\b/;
  // words that stand in short questions and in no place's name (check.js tries them on every name of the list)
  const TALK = /\b(?:crops|soils|minerals|(?:planted|how many) acres|acres of|acreage|dominant|biggest crop|satellite map|input files|roundup|condition(?:s|ing)|acidity|wettest|driest|windiest|hottest|coldest|average|avg|typical|dates?|percent|depth to|depth of|topsoil|texture|export|print|outlook|chances? of|season|recent|history|sulfur|sulphur|zinc|boron|lime|urea|manure|calcium|carbonates?|gypsum|salinity|sodicity|sodic|saline|awc|ece|weg|sdi|nass|rma|ssurgo|evapotranspiration|conductivity|capacity|percentile|direction|gust|rose|spray|weeds?|bugs|price|prices|cattle prices|insured|bloom|black layer|heat units|tonight|tomorrow|yesterday|this year|last (?:week|month|year|night)|pivot|land ?cover|nutrients?|fertiliz\w*|bales?|pounds of|clay percent|sand and clay|storm chances?|droughts|temperatures?|forcast|frost|wind)\b/;
  const LANDFORM = /\b(?:lake|lakes|city|valley|creek|springs?|hills?|falls|park|grove|center|centre|county|parish|town|township|village|heights|beach|point|island|ridge|river|rivers|rock|rocks|plains?|station|junction|bluffs?|gap|hollow|harbor|landing|mills?|crossing|prairie|corners?|estates|acres|colony|colonia|ranch|addition|cdp|bend|bay|cove|forest|gardens?|haven|manor|meadows?|mount|mountain|view|woods|place|farms?|flats?|fork|branch|bottom|head|house|port|road|street|avenue|highway|lane|drive|rd|st|ave|hwy|fm)\b/;
  function looksLikeQuestion(text) {
    const raw = clean(text), low = flat(raw).replace(/'/g, "");
    if (low.length < 5) return false;
    if (/^[\d\s.,;:°nsew+-]+$/.test(low) || /^(?:zip(?: code)?\s*:?\s*)?\d{3,5}(?:-\d*)?$/.test(low)) return false;
    const w = low.match(/[a-z0-9.]+/g) || [], n = w.length;
    // "Name, ST", "Name County ST", "Name State"
    const m = /^(.*?)[\s,]+([a-z]{2}|[a-z]+(?: [a-z]+){0,2})$/.exec(low.replace(/[?!.]+$/, "").trim()), st = m && (STATES[m[2].toUpperCase()] || NAME_ST[m[2]]);
    const tail = (() => { const t = low.replace(/[?!.]+$/, "").trim().split(/[\s,]+/); for (let k = 3; k >= 1; k--) { const x = t.slice(-k).join(" "); if (t.length > k && (NAME_ST[x] || (k === 1 && STATES[x.toUpperCase()]))) return t.length - k; } return 0; })();
    const mark = /\?\s*$/.test(low), asks = ASKS.test(low);
    if (/^\d+[a-z]?\s+[a-z]/.test(low) && !asks && !CLEAR.test(low) && !/\b(?:how|what|when|enough|which|does)\b/.test(low)) return false; // a house number and a street
    const talk = TALK.test(low), clear = CLEAR.test(low) || talk && n > 2;
    if (/\([a-z ]+\)/.test(low) && !asks && !clear && !mark) return false; // "El Paso de Robles (Paso Robles), CA"
    if (tail && !asks && !clear && !mark && n < 9 && !w.some(x => CROP_WORD.test(x)) && !/\b(?:rain|wind|soil|dirt|frost|freeze|hot(?! springs?)|cold|dry|wet|water|my|i|we)\b/.test(low)) return false; // "Lake in the Hills, IL"
    if (!asks && !clear && !mark && n < 8 && !/(?<!\bSt)[.!] /.test(raw) && raw.split(/[\s-]+/).every(x => /^[^a-z]/.test(x) || /^(?:of|the|and|in|on|at|by|de|del|la|las|los|el|y)$/.test(x)) && !/^[^a-z]+$/.test(raw)) return false; // "Lakes of the Four Seasons": all names
    if (!asks && !clear && !mark && /^[a-z][a-z .-]* (?:county|parish|borough|census area)(?:[\s,]+[a-z ]+)?$/.test(low) && (/(?:county|parish|borough|area)$/.test(low) || st || tail)) return false; // "East Baton Rouge Parish LA"
    if (/,\s*[a-z. ]+$/.test(low) && (st || tail) && tail <= 5 && !(asks && n > 6) && !mark && !(clear && (asks || tail > 2))) return false;
    if (tail && tail <= 3 && !mark && !CLEAR.test(low) && !(asks && n > 4)) return false;
    if (/\b(?:county|parish)\b/.test(low) && n <= 4 && !asks && !CLEAR.test(low)) return false;
    if (mark && n >= 3) return true;
    if (asks) return n >= 4 || n === 3 && !LANDFORM.test(low) && !(tail === 1) || (mark || CLEAR.test(low)) && n >= 2 && !LANDFORM.test(low);
    if (CLEAR.test(low)) return !(LANDFORM.test(low) && n <= 3) && !(tail && tail === 1);
    if (n >= 5) return true;
    if (talk && n >= 2 && !tail) return !(LANDFORM.test(low.replace(/\bcounty\b/, "")) && n <= 3);
    if (/^define \w/.test(low)) return true;
    if (mark) return n >= 2 && !tail && !LANDFORM.test(low) && w.some(x => CROP_WORD.test(x));
    return n >= 3 && w.some(x => CROP_WORD.test(x) || /^(?:rain|wind|soil|water|frost|freeze)$/.test(x)) && !LANDFORM.test(low) && !tail;
  }

  const API = { parse, model, likely, rules: (q, o) => { const p = parse1(q, o); return { p, last: LAST }; }, marksOf, settle, JOIN_AT, ABC: M_ABC, looksLikeQuestion, TOPICS, practice: { SAID, saidWords, saidMarks, book, count, opinion } }; // practice: for check.js --learn
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  if (typeof window !== "undefined") (window.WG = window.WG || {}).askParse = API;
})();
