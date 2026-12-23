// The two price lists Fairstead and Boulevard jobs are priced from (December
// 2026): the HQS sheet, room by room, and the lines their private list added.
// The rest of their private list (locks, plaster, painting an apartment) was
// already in lib/priceBook.ts, which every partner uses.
//
// An HQS price is by the wall, by the ceiling or by the room, never by the
// square foot, so these lines need a reader of their own: one that knows
// WHICH room the PO is talking about. It runs first and hands back whatever
// it didn't price, for the reader in lib/priceBook.ts to look at.
//
// (Only types come from priceBook.ts: it builds its list out of this file, so
// importing anything real from it here would go round in a circle.)
import type { PriceItem, PriceLineOut } from "./priceBook";

type Room = "bath" | "kitchen" | "bed" | "living" | "hall";
interface Rule {
  words: RegExp;             // what a PO calls it (lower case, no dashes or slashes)
  also?: RegExp;             // a name that is enough by itself, whatever the room
  rooms?: (Room | "")[];     // only in these rooms ("" = no room named). Left out: any room
  here?: boolean;            // …named in the same sentence, not carried over from the one before
  needs?: RegExp;            // only when this is said about it
  unless?: RegExp;           // never when this is
  then?: RegExp;             // …nor when the sentence goes on to say this
  once?: boolean;            // one price, however many there are
  paint?: boolean;           // painting is the work itself, not a reason to skip it
  onDoor?: boolean;          // it goes on the front door: that door is not being replaced
  place?: boolean;           // a place in the building: named alone, it takes the "Paint" that stands on a line of its own, and its price is the building's
}
type Line = [key: string, description: string, price: number, words: RegExp | null, how?: Omit<Rule, "words"> & { unit?: string; when?: PriceItem["when"] }];

const RULES = new Map<string, Rule>();
// one price for the whole building: its hallway, its stair hall landing
// "2 buildings", "building 2 and building 4", "building 5, 2 and 3 floor": how many are painted is for a person to look at
export const moreBuildings = (text: string): boolean => /\b(?:buildings|bldgs)\b/i.test(text) || /\b(?:building|bldg)\b\.?\s*#?\s*(?:\d{1,2}|[a-h])\b\s*(?:(?:,|&|and\b)\s*(?:\d|[a-h]\b)|[^.;\n]{0,120}\b(?:building|bldg)\b\.?\s*#?\s*(?:\d{1,2}|[a-h])\b)/i.test(text);
export const byTheBuilding = (key: string | undefined): boolean => !!RULES.get(key || "")?.place;
const lines = (group: string, list: Line[]): PriceItem[] => list.map(([key, description, price, words, how = {}]) => {
  const { unit = "EACH", when, ...rule } = how;
  if (words) RULES.set(key, { words, ...rule });
  return { key, description, unit, price, group, words: "", sheet: true, ...(when ? { when } : {}) };
});

// ---- the words the lines share ----
const NEW = /\b(?:replac\w*|install\w*|new|missing|provid\w*|suppl(?:y|ied|ies)|chang(?:e|ed|ing)|swap\w*)\b/;
const FIX = /\b(?:repair\w*|fix\w*|adjust\w*|tighten\w*|loose|leak\w*|drip\w*)\b/;
const BAD = /\b(?:broken|busted|damaged?|crack\w*|not\s*working|doesn'?t\s*work|inoperable|defective|out\s*of\s*order)\b/;
const either = (...res: RegExp[]) => new RegExp(res.map((r) => r.source).join("|"));
// the small words that sit inside a name: "closet (is missing its) door"
const FILL = "(?:(?:replac\\w*|repair\\w*|install\\w*|fix\\w*|adjust\\w*|new|no|the|a|an|its?|is|are|has|have|with|and|or|needs?|both|two|\\d|broken|damaged?|missing|loose|cracked|sliding|bi\\s*fold|folding|mirrored|wood(?:en)?)\\s+)*";
const g = (src: string) => new RegExp(src, "g");
const HQS = { when: "hqs" as const };
const CLOSET_DOOR = g(`\\bclosets?'?s?(?::(?=\\s*(?:\\d|two|three|both)\\b))?\\s+(?:in\\s+(?:the\\s+)?(?:\\w+\\s+){1,2}?)?${FILL}doors?\\b|\\bdoors?\\s*(?:of|on|to|for|from|in)\\s*(?:the\\s*)?(?:\\w+\\s+)?closets?\\b`);
// ("replace cabinet and door", "new cabinets with doors" is the whole cabinet)
const FILL_IN = FILL.replace("with|and|", ""), WITH_BAD = "(?:(?:with|and)\\s+(?=(?:(?:the|a|an|its?|one|two|both|\\d)\\s+)*(?:broken|damaged?|missing|loose|cracked|no)\\b))?";
const CABINET_DOOR = g(`\\b(?:kitchens?\\s*)?(?:(?:base|wall|upper|lower|top|bottom)\\s*)?cabinets?,?\\s*${WITH_BAD}${FILL_IN}doors?\\b|\\bdoors?\\s*(?:of|on|to|for|from|in)\\s*(?:the\\s*)?(?:kitchen\\s*)?cabinets?\\b`);
const ROOM_DOOR = /\b(?:(?:bath|bed|living)rooms?\s+(?:entrance|entry)\s+|kitchens?\s+(?:entrance|entry)\s+)?doors?\b/g;      // "bathroom entrance door" is the bathroom's
// a door that sticks or won't latch wants an hour, not a new door: no price till a person looks
export const DOOR_FIX = /^(?!.*\b(?:replac|new\b|install|chang|crack|damag|hole|missing|broken|bust|rott|split)).*\b(?:repair|fix(?!tur)|clean|wash|cut\b|cutting|trim(?!s)|shorten|remov|swing|open(?:s|ed|ing)\b|unlock|block|obstruct|stick|stuck|jam(?:s|med|ming)?\b|drag(?:s|ging)?\b|latch|adjust|squeak|shav|rub(?!ber)|(?:mis\s?)?align|sag|clos(?:e|es|ing)\b|(?:hard|difficult)\s+to|(?:not|\w+n't)\s+(?:open|shut|lock|close|latch)|off\s+(?:the\s+|its\s+)?(?:track|hinge))/;
// "repair front door, door needs to be replaced": that door again, and a new one is what it needs
const SAME_DOOR_NEW = /(?:^|,|\band\b)\s*(?:(?:the|this|same|front|entrance|entry|apartment|apt)\s+)*doors?\s+(?:(?:needs?|has|have|must|should|is|are|to|be|being|get|a)\s+)+(?:replac\w*|new)\b|\b(?:replac\w*|install\w*|new)\s+(?:(?:the|with|a|new|entire|whole|front|entrance|entry|apartment|apt)\s+)*doors?\b(?!\s*(?:lock|knob|handle|hinge|closer|frame|stop|saddle|sweep|strike|chain|bell|chime|peep|viewer))/;
const CLOSET_ROD = g(`\\bclosets?\\s+${FILL}(?:clothes?\\s*)?(?:rods?|poles?)\\b|\\bclothes?\\s*(?:rods?|poles?)\\b|\\b(?:rods?|poles?)\\s*(?:in|for|of)\\s*(?:the\\s*)?(?:\\w+\\s+)?closets?\\b`);
const FLOORING = /\bfloor\s*coverings?\b|\blinoleum\b|\bvinyl\s*floor\w*|\bfloor(?:ing|s)?\s*(?:is\s*)?(?:curl\w*|ripp\w*|torn)\b/g;
const TILES = /\b(?:floor\s*)?tiles?\b/g;
const FAUCET = /\b(?:vanity\s*)?(?:sinks?\s*)?faucets?\b/g;
const HOOD = /\b(?:range\s*|stove\s*|kitchen\s*)?hoods?\b(?!\s*(?:filters?|lights?|bulbs?|knobs?|switch\w*|covers?|screens?|ducts?)\b)/g;
const WINDOW = /\b(?:cracked\s*|broken\s*)?windows?\b(?!\s*(?:(?:is\s+|are\s+|has\s+|have\s+|with\s+|needs?\s+|a\s+|the\s+|its\s+)*(?:missing|broken|no|damaged|loose|torn|new)\s+(?:a\s+|the\s+|its\s+)?)?(?:safety\s*|child\s*)*(?:guards?|screens?|locks?|latch\w*|handles?|cranks?|gates?|shades?|blinds?|curtains?|sills?|stops?|balances?|ac|a\s*c|air)\b)(?:\s*(?:panes?|glass))?/g;
const TRI_WING = /\b(?:windows?\s*)?tri\s*wing(?:\s*screws?)?\b/g;

// ---- the lists ----
// Named the way the sheets name them, less the model and part numbers.
export const HQS_GROUPS = ["HQS: Bathroom", "HQS: Kitchen", "HQS: Bedroom", "HQS: Living & dining room", "HQS: Hallway & front door", "HQS: Detectors, lights & radiators"] as const;
export const OTHER_WORK = "Floors, cabinets & other work";
export const SHEET_ROCK = "fb_sheetrock";

export const PARTNER_SHEET: PriceItem[] = [
  // ---- their private list: the lines ours didn't have ----
  ...lines("Doors & hardware", [
    ["fb_interior_door", "Interior door", 450, ROOM_DOOR, { when: "private", rooms: ["bed", "bath", "kitchen", "living"], here: true, unless: DOOR_FIX, also: /\binterior\s*doors?\b(?:\s*and\s*(?:the\s*)?doors?\b(?:\s*(?:frames?|casings?|trims?|jambs?)\b)?)?/g }],
  ]),
  ...lines("Plaster & walls", [
    // (no words of its own: bookFor in lib/priceBook.ts puts its name, its unit and its price on the shared list's sheet rock)
    [SHEET_ROCK, "Sheet rock, per sheet", 100, null, { unit: "SHEET" }],
    ["fb_mold", "Mold and mildew", 235, /\bmold[ys]?\b|\bmildew\w*/g, { when: "private", paint: true, once: true, unless: /\ballerg\w*|\basthma\w*/ }],
  ]),
  ...lines("Painting", [
    ["fb_hall_paint", "Building hallway, paint", 1800, /\b(?:hall\s*ways?|halls?|corridors?)\b(?!\s+(?:(?!and\b|or\b|incl|with\b|plus\b|on\b|near\b|by\b|from\b|to\b|at\b)\w+\s+)?(?:doors?|windows?|radiators?|frames?|lights?|railings?|hand\s*rails?|banisters?)\b(?!(?:[\s,]|\b(?:and|the|all|doors?|windows?|radiators?|frames?|trims?|railings?)\b)*\b(?:walls?|ceilings?)\b))/g, { when: "building", paint: true, needs: /\bpaint\w*/, place: true, unless: /\b(?:plaster|scrap|skim)\w*/ }],
    ["fb_landing_paint", "Stair hall landing, paint", 1250, /\b(?:stair\w*\s*)?(?:hall\s*)?landings?\b/g, { when: "building", paint: true, needs: /\bpaint\w*/, place: true, unless: /\b(?:plaster|scrap|skim)\w*/ }],
  ]),
  ...lines(OTHER_WORK, [
    ["fb_tile_bath", "Bathroom floor tiles", 770, /\bfloor\s*tiles?\b|\btiles?\s*(?:on\s*)?(?:the\s*)?floor\b/g, { rooms: ["bath"], once: true }],
    ["fb_tile", "Floor tiles", 30, TILES, { unit: "SF", rooms: ["kitchen", "bed", "living", "hall", ""] }],
    ["fb_cabinet", "Kitchen cabinet", 450, g(`\\b(?:kitchen\\s*)?(?:(?:base|wall|upper|lower|top|bottom)\\s*)?cabinets?\\b(?:\\s*(?:(?:and|with)\\s+(?:(?:the|its|their|new|all)\\s+)*doors?|with\\s+(?:(?:the|its|their|new|all)\\s+)*(?:shel(?:f|ves|ving)|drawers?)(?:\\s*(?:,|and)\\s*(?:shel(?:f|ves|ving)|drawers?|doors?))*)\\b|(?!,?\\s*(?:and\\s*)?${FILL}(?:doors?(?!\\s*(?:closers?|locks?|bells?|chimes?))|drawers?|pulls?|knobs?|handles?|hinges?|shel(?:f|ves|ving))\\b))`), { rooms: ["kitchen", ""], needs: NEW }],
    ["fb_electrician", "Electrician", 130, /\belectricians?\b/g, { unit: "HOUR" }],
    ["fb_basement_clean", "Basement cleaning and sanitizing", 3, /\b(?:clean\w*|saniti[sz]\w*|disinfect\w*)\b[^.;]{0,30}\bbasement\b|\bbasement\b[^.;]{0,30}\b(?:clean\w*|saniti[sz]\w*|disinfect\w*)/g, { unit: "SF" }],
    // on both lists at the same price
    ["fb_pipe_insulation", "Radiator pipe insulation, per pipe", 90, /\binsulat\w*[^.;]{0,30}\bpipes?\b|\bpipes?\b[^.;]{0,30}\binsulat\w*(?:[\s,]*(?:\d{1,2}|two|three|four|five|six)\s*pipes?\b)?/g],
  ]),

  // ---- the HQS sheet ----
  ...lines(HQS_GROUPS[0], [
    ["hqs_bath_grab_bar", "Grab bar, repair or replace, ADA compliant 12 inch", 115, /\bgrab\s*bars?\b/g],
    ["hqs_bath_faucet_fix", "Bathroom sink, repair faucet", 70, FAUCET, { rooms: ["bath"], needs: either(FIX, BAD), unless: /^(?!.*\b(?:repair|fix)).*\b(?:replac\w*|install\w*|new)\b/ }],
    ["hqs_bath_faucet", "Bathroom sink, replace faucet", 265, FAUCET, { rooms: ["bath"], needs: NEW, unless: /\b(?:repair|fix)\w*/ }],
    ["hqs_bath_caulk", "Bathroom caulking, tub, sink or tile", 70, /\b(?:re\s*)?ch?aulk\w*\b/g, { rooms: ["bath"], once: true }],
    ["hqs_bath_towel_bar", "Towel bar, repair or replace", 120, /\btowel\s*(?:bars?|racks?|rods?|rails?|holders?)\b/g],
    ["hqs_bath_showerhead", "Showerhead, repair or replace", 220, /\bshower\s*heads?\b(?:\s*and\s*(?:shower\s*)?handles?\b)?/g],
    ["hqs_bath_tub_reglaze", "Tub chipped or finish damaged, reglaze", 275, /\bre\s*glaz\w*(?:\s*(?:the\s*)?bathtubs?|\s*(?:the\s*)?tubs?)?|\b(?:bath)?tubs?\s*(?:is\s*)?(?:surface\s*|finish\s*)?(?:chip\w*|finish\w*|re\s*finish\w*|peel\w*|re\s*surfac\w*|re\s*glaz\w*)|\bchipped\s*(?:bath)?tubs?\b|\bre\s*(?:finish|surfac)\w*\s*(?:the\s*)?(?:bath)?tubs?\b/g, { once: true }],
    ["hqs_bath_tub_clog", "Unclog bathtub", 70, /\b(?:un\s*)?clog\w*\s*(?:the\s*)?(?:bath)?tubs?\b(?:\s*drain)?|\b(?:bath)?tubs?\s*(?:drain\s*)?(?:is\s*)?(?:un\s*)?(?:clog\w*|back\w*\s*up|stopped\s*up|not\s*draining)/g],
    ["hqs_bath_stopper", "Tub or sink, install drain stopper", 58, g(`\\b(?:tubs?\\s*|sinks?\\s*|drain\\s*)+${FILL}(?:drain\\s*)?stoppers?\\b|\\bstoppers?\\s*(?:for|in|on)\\s*(?:the\\s*)?(?:bath)?(?:tub|sink)s?\\b`)],
    ["hqs_bath_overflow", "Tub overflow drain plate, replace", 60, /\b(?:tubs?\s*)?over\s*flow\s*(?:drain\s*)?(?:plates?|covers?)\b/g],
    ["hqs_bath_ceiling", "Bathroom ceiling: bubbling, chipping, cracking, damaged, peeling", 235, null, HQS],
    ["hqs_bath_ceiling_hole", "Bathroom ceiling: large holes", 235, null, HQS],
    ["hqs_bath_ceiling_mold", "Bathroom ceiling: mildew or mold", 235, null, HQS],
    ["hqs_bath_ceiling_leak", "Bathroom ceiling: dripping or leaking", 475, null, HQS],
    ["hqs_bath_room", "Bathroom: scrape, prime, plaster and paint", 425, null, HQS],
    ["hqs_bath_wall", "Bathroom wall: bubbling, chipping, cracking, damaged, peeling", 235, null, HQS],
    ["hqs_bath_wall_bulge", "Bathroom wall: buckling or bulging", 235, null, HQS],
    ["hqs_bath_window_rot", "Bathroom window frame, rotted", 105, /\bwindows?\s*(?:frames?|sills?)?\s*(?:is\s*|are\s*)?rott?\w*|\brott?\w*\s*windows?(?:\s*(?:frames?|sills?))?/g, { ...HQS, rooms: ["bath"] }],
    ["hqs_bath_window_pane", "Bathroom window, cracks in pane", 125, WINDOW, { ...HQS, rooms: ["bath"], needs: /\bcrack\w*|\bbroken\b|\bshatter\w*/ }],
    ["hqs_bath_gfi", "Bathroom GFI outlet, repair or replace", 100, /\bgf(?:c?i|ic)s?\b(?:\s*pronged)?(?:\s*(?:outlets?|receptacles?)\b)?/g, { rooms: ["bath"] }],
    ["hqs_bath_paper_holder", "Toilet paper holder, repair or replace", 85, /\b(?:toilet\s*)?(?:paper|tissue)\s*(?:roll\s*)?holders?\b/g],
    ["hqs_bath_cup_holder", "Sink cup holder, replace", 90, /\b(?:sink\s*)?(?:cup|tooth\s*brush)\s*holders?(?:\s*cups?)?\b/g],
    ["hqs_bath_soap_dish", "Soap dish, replace", 100, /\bsoap\s*(?:dish(?:es)?|holders?|trays?)\b/g],
    ["hqs_bath_sink", "Bathroom sink and faucet, install", 395, /\bsinks?\s*(?:and|with)\s*(?:the\s*|a\s*|new\s*)*faucets?\b|\bfaucets?\s*and\s*(?:the\s*)?(?:bath\s*room\s*)?sinks?\b/g, { rooms: ["bath"], needs: NEW }],
    ["hqs_bath_sink_cabinet", "Bathroom sink cabinet, repair or replace", 470, /\b(?:sinks?|vanity)\s*cabinets?\b(?!\s*(?:doors?|drawers?|handles?|knobs?|pulls?|hinges?)\b)|\bvanit(?:y|ies)\b(?!\s*(?:cabinets?\s*)?(?:lights?|lighting|mirrors?|faucets?|tops?|doors?|drawers?|bulbs?|fixtures?|lamps?|handles?|knobs?|pulls?|hinges?|sinks?)\b)/g, { rooms: ["bath", ""] }],
    ["hqs_bath_door", "Bathroom door, replace", 390, ROOM_DOOR, { ...HQS, rooms: ["bath"], here: true, unless: DOOR_FIX }],
    ["hqs_bath_fan", "Bathroom exhaust fan vent, not working", 90, /\bexhaust\s*(?:fans?|vents?)(?:\s*vents?)?\b|\bvent(?:ilation)?\s*(?:fans?|exhaust\s*fans?(?:\s*vents?)?)\b|\bventilation\b|\b(?:fans?|vents?)\b/g, { rooms: ["bath"] }],
  ]),
  ...lines(HQS_GROUPS[1], [
    ["hqs_kitchen_gfi", "Kitchen GFI outlet not working, repair or replace", 100, /\bgf(?:c?i|ic)s?\b(?:\s*(?:outlets?|receptacles?)\b)?/g, { rooms: ["kitchen", ""] }],
    ["hqs_kitchen_gfi_new", "Wrong outlet installed, GFI needed", 100, /\bwrong\s*outlets?\b(?:\s*installed)?|\bgf(?:c?i|ic)\s*(?:outlets?\s*)?(?:is\s*|are\s*)?(?:needed|required)\b|\bneeds?\s*(?:a\s*|new\s*)*gf(?:c?i|ic)\b(?:\s*outlets?\b)?/g],
    ["hqs_kitchen_wiring", "Exposed wiring (24 hour)", 115, /\b(?:exposed|open|bare)\s*(?:electric\w*\s*)?(?:wires?|wiring)\b|\b(?:wires?|wiring)\s*(?:is\s*|are\s*)?exposed\b/g, { once: true }],
    ["hqs_kitchen_faucet", "Kitchen faucet, repair or replace", 250, FAUCET, { rooms: ["kitchen"] }],
    ["hqs_kitchen_caulk", "Kitchen caulking, around sink and behind counter", 60, /\b(?:re\s*)?ch?aulk\w*\b/g, { rooms: ["kitchen"], once: true }],
    ["hqs_kitchen_cabinet_parts", "Cabinet doors, drawers or pulls, repair or replace", 200, /\bcabinets?(?:\s*doors?)?(?:[\s,]*(?:and|or)?\s*(?:drawers?|pulls?|knobs?|handles?))+\b|\b(?:cabinet\s*)?drawers?\b/g, { rooms: ["kitchen", ""] }],
    ["hqs_kitchen_cabinet_door", "Cabinet door, repair or replace", 150, CABINET_DOOR, { rooms: ["kitchen", ""] }],
    ["hqs_kitchen_sink_leak", "Leak under kitchen sink", 90, /\bleak\w*\s*(?:coming\s*)?(?:from\s*)?(?:under|underneath|beneath|below)\s*(?:the\s*)?(?:kitchen\s*)?sinks?\b|\bsinks?\s*(?:is\s*)?leak\w*(?:\s*(?:under\w*|below|beneath)\b)?|\bunder\s*(?:the\s*)?(?:kitchen\s*)?sinks?\s*(?:is\s*)?leak\w*/g, { rooms: ["kitchen"] }],
    ["hqs_kitchen_sink_clog", "Unclog kitchen sink", 75, /\b(?:un\s*)?clog\w*\s*(?:the\s*)?(?:kitchen\s*)?sinks?\b|\bsinks?\s*(?:is\s*)?(?:drain\s*)?(?:un\s*)?(?:clog\w*|back\w*\s*up|stopped\s*up|not\s*draining)/g, { rooms: ["kitchen"] }],
    ["hqs_kitchen_drainpipe", "Kitchen sink, repair or replace drainpipe", 135, g(`\\b(?:sinks?\\s*)?${FILL}drain\\s*pipes?\\b|\\bp\\s*traps?\\b`), { rooms: ["kitchen"] }],
    ["hqs_kitchen_hood_loose", "Range hood, loose", 50, HOOD, { needs: /\bloose\b/ }],
    ["hqs_kitchen_hood", "Range hood, replace (from site stock)", 285, HOOD, { needs: either(NEW, BAD), unless: /\bloose\b/ }],
    ["hqs_kitchen_bulb", "Stove or refrigerator light bulb, repair or replace", 70, /\b(?:light\s*)?bulbs?\b[^.;]{0,30}\b(?:stoves?|refrigerators?|fridges?|ovens?|hoods?)\b(?:\s*(?:and\s*|or\s*)?(?:refrigerators?|fridges?)\b)?|\b(?:stoves?|refrigerators?|fridges?|ovens?|hoods?)\s*(?:light\s*bulbs?|bulbs?|lights?)\b/g],
    ["hqs_kitchen_stove_control", "Stove or oven control", 35, /\b(?:stoves?|ovens?|ranges?)\s*(?:or\s*ovens?\s*)?(?:burner\s*)?(?:controls?|knobs?)\b|\b(?:controls?|knobs?)\s*(?:on|of|for|from|to)\s*(?:the\s*)?(?:stove|oven|range)\b/g],
    ["hqs_kitchen_room", "Kitchen: scrape, prime, plaster and paint", 350, null, HQS],
    ["hqs_kitchen_ceiling_minor", "Kitchen ceiling: minor scrape, prime, plaster and paint", 320, null, HQS],
    ["hqs_kitchen_wall_minor", "Kitchen wall: minor scrape, prime, plaster and paint", 300, null, HQS],
    ["hqs_kitchen_ceiling", "Kitchen ceiling: scrape, prime, plaster and paint", 350, null, HQS],
    ["hqs_kitchen_wall", "Kitchen wall: repair, prime, plaster and paint", 300, null, HQS],
    ["hqs_kitchen_floor", "Kitchen floor covering: curled, loose, ripped, torn", 300, FLOORING, { ...HQS, rooms: ["kitchen"], once: true }],
    ["hqs_kitchen_window_screw", "Kitchen window, tri wing screw loose or missing", 65, TRI_WING, { ...HQS, rooms: ["kitchen"] }],
    ["hqs_kitchen_fridge", "Refrigerator or freezer, repair or replace (from site stock)", 250, /\b(?:refrigerators?|fridges?|freezers?)\b(?:\s*freezers?\b)?(?!\s*(?:(?:water|ice|air|doors?)\s*)?(?:filters?|shel(?:f|ves|ving)|bins?|drawers?|gaskets?|seals?|hoses?|lines?|cords?|plugs?|outlets?)\b)/g, { needs: either(NEW, FIX, BAD) }],
    ["hqs_kitchen_fridge_handle", "Refrigerator door handle, missing or loose", 85, /\b(?:refrigerators?|fridges?|freezers?)\s*(?:doors?\s*)?handles?\b/g],
  ]),
  ...lines(HQS_GROUPS[2], [
    ["hqs_bed_tile", "Bedroom floor tiles: cracked, damaged, loose, missing", 30.4, TILES, { ...HQS, unit: "SF", rooms: ["bed"] }],
    ["hqs_bed_room", "Bedroom: scrape, plaster, prime and paint", 460, null, HQS],
    ["hqs_bed_wall", "Bedroom wall: bubbling, chipping, cracking, damaged, peeling", 330, null, HQS],
    ["hqs_bed_wall_hole", "Bedroom wall: hole in wall", 275, null, HQS],
    ["hqs_bed_floor", "Bedroom floor covering: curled, loose, ripped, torn", 2.1, FLOORING, { ...HQS, unit: "SF", rooms: ["bed"] }],
    ["hqs_bed_ceiling", "Bedroom ceiling: bubbling, chipping, cracking, damaged, peeling", 330, null, HQS],
    ["hqs_closet_rod_bent", "Closet clothes rod, bent or missing", 95, CLOSET_ROD, { rooms: ["bed", "bath", "kitchen", "living", ""], needs: /\bbent\b|\bmissing\b/ }],
    ["hqs_closet_door", "Closet door, replace", 190, CLOSET_DOOR, { rooms: ["bed", "bath", "kitchen", ""], unless: DOOR_FIX }],
    ["hqs_closet_rod", "Replace closet rod", 95, CLOSET_ROD, { rooms: ["bed", "bath", "kitchen", "living", ""], unless: /\bbent\b|\bmissing\b/ }],
    ["hqs_closet_shelf", "Replace closet shelf", 190, g(`\\bclosets?\\s*${FILL}shel(?:f|ves|ving)\\b|\\bshel(?:f|ves|ving)\\s*(?:in|for|of)\\s*(?:the\\s*)?closets?\\b`), { rooms: ["bed", "bath", "kitchen", "living", ""] }],
    ["hqs_bed_door", "Bedroom door: cracked, damaged, holes, loose, missing", 350, ROOM_DOOR, { ...HQS, rooms: ["bed"], here: true, unless: DOOR_FIX }],
    ["hqs_bed_outlet", "Three pronged outlet, repair or replace", 85, /\b(?:(?:wall|electric\w*)\s*)?(?:outlets?|receptacles?)\b/g, { rooms: ["bed"], needs: either(NEW, FIX, BAD), unless: /\b(?:all|every|power|outage|wired|wiring|gf\w+)\b/, also: /\b(?:three|3)\s*prong\w*\s*(?:outlets?|receptacles?)\b/g }],
    ["hqs_bed_window_screw", "Bedroom window, tri wing screw loose or missing", 65, TRI_WING, { ...HQS, rooms: ["bed"] }],
  ]),
  ...lines(HQS_GROUPS[3], [
    ["hqs_living_room", "Living and dining room: scrape, prime, plaster and paint", 550, null, HQS],
    ["hqs_living_ceiling", "Living room ceiling: minor scrape, prime, plaster and paint", 250, null, HQS],
    ["hqs_living_wall", "Living room wall: minor scrape, prime, plaster and paint", 190, null, HQS],
    ["hqs_living_wall_hole", "Living room wall: large hole in wall", 190, null, HQS],
    ["hqs_living_floor", "Living room floor covering: curled, loose, ripped, torn", 2.1, FLOORING, { ...HQS, unit: "SF", rooms: ["living"] }],
    ["hqs_living_window", "Living room window: chipped, cracked, loose, missing", 125, WINDOW, { ...HQS, rooms: ["living"], needs: /\bchip\w*|\bcrack\w*|\bbroken\b|\bloose\b|\bmissing\b/ }],
    ["hqs_window_guard", "Window guard, loose or missing", 120, /\bwindow\s*(?:safety\s*)?guards?\b/g, HQS],
    ["hqs_living_closet_door", "Living room closet door, repair or replace", 200, CLOSET_DOOR, { rooms: ["living"] }],
    ["hqs_closet_hinge", "Living room closet hinges: cracked, damaged, loose, missing", 115, /\bclosets?\s*(?:doors?\s*)?hinges?\b|\bhinges?\s*(?:on|of|for)\s*(?:the\s*)?closets?(?:\s*doors?)?\b/g, { rooms: ["living"], once: true }],
    ["hqs_living_window_track", "Living room window off track", 30, /\bwindows?\s*(?:is\s*)?off\s*(?:of\s*)?(?:the\s*|its\s*)?tracks?\b/g, { ...HQS, rooms: ["living"] }],
  ]),
  ...lines(HQS_GROUPS[4], [
    ["hqs_hall_room", "Hallway: scrape, plaster, prime and paint", 350, null, HQS],
    ["hqs_hall_wall", "Hallway wall: scrape, prime, plaster and paint", 285, null, HQS],
    ["hqs_hall_wall_hole", "Hallway wall: large hole in wall", 285, null, HQS],
    ["hqs_hall_closet_shelf", "Install hall closet shelf and/or rod", 185, g(`\\bclosets?\\s*${FILL}(?:clothes?\\s*)?(?:shel(?:f|ves|ving)|rods?|poles?)\\b(?:\\s*(?:and|or)\\s*(?:or\\s*)?(?:closets?\\s*)?(?:clothes?\\s*)?(?:rods?|poles?|shel(?:f|ves|ving))\\b)?|\\b(?:shel(?:f|ves|ving)|rods?|poles?)\\s*(?:in|for|of)\\s*(?:the\\s*)?closets?\\b`), { rooms: ["hall"], once: true }],
    ["hqs_hall_closet_door", "Hall closet, replace closet door", 200, CLOSET_DOOR, { rooms: ["hall"], unless: DOOR_FIX }],
    ["hqs_front_bolt", "Front entrance door, remove bolt lock", 65, /\bremov\w*\s+(?:the\s+)?(?:\w+\s+){0,2}?bolts?\b(?:\s*locks?\b)?|\bbolts?\s*locks?\b[^.;]{0,15}\bremov\w*/g, { onDoor: true }],
    ["hqs_front_chain", "Front entrance door, install security chain", 95, /\b(?:security|safety|door)\s*chains?\b/g, { onDoor: true }],
    ["hqs_front_fix", "Front entrance door, repair", 35, /\b(?:front|entrance|entry|apartment|apt)\s*(?:entrance\s*|entry\s*)?doors?\b/g, { ...HQS, needs: /\b(?:repair\w*|fix\w*)\b/, unless: /^(?!.*\b(?:repair|fix)\w*\s+(?:(?:and|or)\s+)*replac).*\b(?:replac\w*|new|install\w*)\b/, then: SAME_DOOR_NEW }],
    ["hqs_front_closer", "Front entrance door, adjust auto closer", 115, /\badjust\w*\s+(?:the\s+)?(?:\w+\s+){0,3}?closers?\b|\bclosers?\b[^.;]{0,20}\badjust\w*/g, { onDoor: true }],
    ["hqs_hall_breaker_door", "Circuit breaker box door, missing", 95, /\b(?:circuit\s*)?breaker\s*(?:box\s*|panel\s*)?(?:doors?|covers?)\b|\b(?:electric\w*|fuse)\s*(?:box|panel)\s*(?:doors?|covers?)\b/g],
  ]),
  ...lines(HQS_GROUPS[5], [
    ["hqs_detector", "CO and smoke detector, did not respond when tested", 125, /\b(?!and\b|or\b)(?:(?:combo|smoke|carbon|monoxide|co2?|sd|fire|and|or)\s*)+(?:battery\s*operated\s*)?(?:detectors?|alarms?)\b/g, { needs: either(NEW, FIX, BAD, /\b(?:not|respond\w*|chirp\w*|beep\w*|fail\w*|expired|old)\b/) }],
    ["hqs_detector_battery", "CO and smoke detector, missing battery", 90, /\b(?:(?:combo|smoke|carbon|monoxide|co2?|sd|battery|operated)\s*)*(?:missing|dead|low|no|new|replace)\s*(?:(?:combo|smoke|carbon|monoxide|co2?|sd|and)\s*)*(?:detectors?|alarms?)?\s*batter(?:y|ies)\b(?!\s*operated)|\b(?!and\b)(?:(?:combo|smoke|carbon|monoxide|co2?|sd|and)\s*)+(?:detectors?|alarms?)\s*(?:has\s*|is\s*|needs?\s*|with\s*|a\s*|and\s*|chirping\s*|beeping\s*)*(?:missing|dead|low|no|new)?\s*batter(?:y|ies)\b(?!\s*operated)|\bbatter(?:y|ies)\s+(?:(?:is|are|was|were|missing|dead|low|expired|died|needed|needs?|replaced?|replacement|to|be)\s+)+(?:in|for|from|on|of)\s+(?:(?:the|both|all|a|\d|two)\s+)*(?:(?:combo|smoke|carbon|monoxide|co2?|sd|and)\s*)*(?:detectors?|alarms?)\b/g],
    ["hqs_switch_plate", "Switch plate, replace", 50, /\b(?:light\s*)?switch\s*(?:cover\s*)?(?:plates?|covers?)\b|\b(?:outlet|receptacle|wall)\s*(?:cover\s*)?plates?\b|\boutlet\s*covers?\b/g],
    ["hqs_light_fixture", "Light fixture, repair or replace", 175, /\b(?:(?:ceiling|wall|overhead)\s*)?light(?:ing)?\s*fixtures?\b/g],
    ["hqs_radiator_paint", "Radiator, scrape, prime and paint", 30, /\bradiators?(?:\s+covers?)?\b/g, { paint: true, needs: /\b(?:paint\w*|scrap\w*|prim(?:e|ed|er|ing)|peel\w*|rust\w*)\b/ }],
  ]),
];

// ---- which list a job gets ----
export interface JobAbout { partner?: string | null; bill_to?: string | null; text?: string | null; unit?: string | null; keys?: (string | undefined)[] }

// Fairstead and Boulevard by name, on the PO or in the bill-to block, or a job
// that already has lines off their sheet (our own signed letter coming back
// names no partner; one that names another partner is that partner's, whatever
// its lines were priced from before). Never by address: other partners' LLCs
// share the same office building, and "Linden Boulevard" is a street.
// A letter off is still them ("Boulevard Togther", "Farstead"); another company
// with the word in its name is not ("Boulevard Towers", "14 Fairstead Avenue").
const oneOff = (a: string, b: string): boolean => {
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (l.length - s.length > 1) return false;
  let i = 0;
  while (i < s.length && s[i] === l[i]) i++;
  if (s.length < l.length) return s.slice(i) === l.slice(i + 1);
  return s.slice(i + 1) === l.slice(i + 1) || (s[i] === l[i + 1] && s[i + 1] === l[i] && s.slice(i + 2) === l.slice(i + 2));
};
const wordsIn = (name: string | null | undefined): string[] => (name || "").toLowerCase().replace(/['\u2019]/g, "").split(/[^a-z0-9]+/).filter(Boolean);
const bare = (w: string): string => w.replace(/(?:llc|inc|corp)$/, "").replace(/s$/, "");
const A_STREET = /^(?:ave|avenue|st|street|rd|road|dr|drive|ln|lane|pl|place|ct|court|way|ter|terrace|blvd|boulevard|pkwy|parkway)$/;
const isBlvd = (w: string): boolean => /^bl?vds?$/.test(w) || oneOff(bare(w), "boulevard");
const namesThem = (name: string | null | undefined): boolean => {
  const ws = wordsIn(name);
  return ws.some((w, i) => {
    const next = ws[i + 1] || "";
    return (oneOff(bare(w), "fairstead") && w[0] === "f" && (!A_STREET.test(next) || (isBlvd(next) && !ws.some((x) => /^\d+$/.test(x))))) || (w[0] === "f" && oneOff(bare(w + next), "fairstead") && !A_STREET.test(ws[i + 2] || ""))
      || (isBlvd(w) && (oneOff(next, "together") || /^tog/.test(next))) || oneOff(bare(w), "boulevardtogether") || bare(w) === "blvdtogether";
  });
};
// words that name nobody: "Blvd private", "TEST Boulevard", "PACT"
const NOBODY = /^(?:test|the|a|an|llc|inc|corp|co|pact|private|hqs|nspire|nycha|jobs?|work|orders?|po|houses?|developments?|partners?|tenants?|master|owners?|unknown|none|n|na|tbd)$/;
const ANOTHER = /\bprc\b|\bproperty\s+resources?\b|\b75\s+lewis\b/i;        // the partner that has its own list
export const onPartnerSheet = (j: JobAbout): boolean => {
  const ws = wordsIn(j.partner);
  if (namesThem(j.partner) || (ws.some(isBlvd) && ws.every((w) => isBlvd(w) || NOBODY.test(w)))) return true;
  // (a building's own company, billed care of Fairstead, is Fairstead's)
  if (ANOTHER.test(j.partner || "")) return false;
  return namesThem(j.bill_to) || (ws.every((w) => NOBODY.test(w)) && (j.keys || []).some((k) => /^(?:hqs|fb)_/.test(k || "")));
};

export const HQS_SAID = /\bh\.?\s?q\.?\s?s\b|\bhsq\b|\bhousing\s*quality\b|\bnspire\b/i;
const BUILDING_SAID = /\b(?:bldgs?|buildings?|stair\w*|landings?|lobby|vestibule|basement|roof|public\s+(?:halls?|hall\s*ways?|corridors?)|floors?\s*#?\s*\d{1,2}(?!\d|\s*(?:x|tiles?|sq|sf|ft|feet|bed\s*rooms?|bath\s*rooms?|br|bdrms?|rooms?|coats?)\b)|(?:\d{1,2}(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth)\s*floors?)\b/i;
// "hallways on all 6 floors", "hallway on each floor", "6 floors of hallways": never "refinish all floors", "a leak from 2 floors above"
const A_HALL = "(?:(?:stair\\w*\\s+)?(?:hall\\s+)?landings?|halls?|hall\\s*ways?|corridors?)", MANY = "(\\d{1,2}|two|three|four|five|six)\\s+(?:floors|levels)\\b(?!\\s+(?:(?:to|be|needs?|are|is|must|should)\\s+)*(?:walk|above|below|up|down|away|high|tall|refinish\\w*|sand\\w*|repair\\w*|replac(?!e\\s+(?!(?:as|if|when|where|all|them|floors?|tiles?)\\b)[a-z])\\w*|clean\\w*|mop\\w*|wax\\w*|buff\\w*|strip\\w*|polish\\w*|swe\\w*)\\b)";
const FROM_HALL = `\\b${A_HALL}\\b(?:[\\s,:()&/\\u2010-\\u2015-]|\\b(?:all|each|every)\\s+(?:the\\s+)?(?:floors?|levels?)\\b|\\bfloor\\s+by\\s+floor\\b|\\b(?:on|in|at|of|for|the|all|and|with|both|throughout|walls?|ceilings?|doors?|trims?|frames?|stair\\w*|landings?|lobby|lobbies|building|bldg|public|common|entire|whole|areas?|total|needs?|to\\s+be|(?:re)?paint(?:ed|ing)?|scrap(?:e|ed|ing)|plaster(?:ed|ing)?|prim(?:e|ed|er|ing)|coats?|\\d|one|two|three|white|off|colou?rs?|(?:semi)?gloss|semi|satin|flat|eggshell|finish|fresh|new|work|job|damaged?|by|due|to|after|because|leaks?|leaking|water|flood(?:ing)?|near|elevators?|match(?:ing)?|existing|like|same)\\b)*`;
const ON_THE_FLOORS = new RegExp(`${FROM_HALL}${MANY}|${FROM_HALL}\\b(?:all|each|every)\\s+(?:(?:the|of)\\s+)*(?:floors?|levels?)\\b(?=\\s*(?:$|[.,;:()&\\n]|and\\b|with\\b|in\\b|of\\b|\\d\\s*coats?|two\\s+coats?|white\\b))|\\b${MANY}\\s+(?:of\\s+)?(?:the\\s+)?(?:(?:public|building|common)\\s+)?${A_HALL}\\b`, "i");
// (beside an apartment's own rooms, the building's hallway is the one that is called that: "leak from the roof" makes no hallway a building's)
const ITS_ROOMS = /\b(?:(?:bed|bath|living|dining)\s*r(?:oo)?ms?|bdrms?|kitchens?)\b/i;
const THE_HALLS = new RegExp(`\\b(?:bldgs?|buildings?|public|common|basement|lobby|vestibule|stair\\w*|floors?\\s*#?\\s*\\d{1,2}|\\d{1,2}(?:st|nd|rd|th)\\s*floors?)(?:[\\s,&]|\\b(?:and|the|public|building|common)\\b)*\\s${A_HALL}\\b|\\blandings?\\b|\\b(?:halls|hall\\s*ways|corridors)\\b(?:[\\s,:(&\\u2010-\\u2015-]|\\b(?:on|in|at|of|for|the|all|throughout|building|bldg)\\b)*(?:floors?\\s*#?\\s*\\d|\\d{1,2}(?:st|nd|rd|th)\\b|${MANY})`, "i");
// ("paint hallway on 4th floor due to leak from 5th floor bathroom": that bathroom is only where the water came from)
const LEAK_FROM = /\b(?:leak\w*|water|flood\w*|overflow\w*|drip\w*)\s+(?:(?:is|was|damage|coming|came|down)\s+)*from\b[^.;,\n]*/gi;
const APARTMENT = /(?:^|\D)\d{1,2}\s*-?\s*[a-z](?![a-z])/i;           // "13E", "4c", "0872-03B", never the property code "13-02"
const IN_ONE = /\b(?:apt|apartment)\b|\b(?:in|at|for|unit)\s+#?\d{1,2}-?[a-z]\b/i;     // "in apartment 3B", "in 3B"
const HQS_ONLY = new Set(PARTNER_SHEET.filter((p) => p.when === "hqs").map((p) => p.key));
export const kindOfJob = (j: JobAbout): NonNullable<PriceItem["when"]> => {
  const text = j.text || "", dry = ITS_ROOMS.test(text) ? text.replace(LEAK_FROM, " ") : text;
  if (!APARTMENT.test(j.unit || "") && !IN_ONE.test(text) && (ITS_ROOMS.test(dry) ? THE_HALLS.test(text) : BUILDING_SAID.test(dry) || ON_THE_FLOORS.test(dry))) return "building";
  return HQS_SAID.test(text) || (j.keys || []).some((k) => HQS_ONLY.has(k || "")) ? "hqs" : "private";
};

// a PO row that is only "HQS Inspection Failure" is a heading, not work
export const isHqsHeading = (row: string): boolean => /^\W*(?:pre\W*)?(?:h\.?q\.?s\.?|hsq|nspire)\W*(?:inspection\W*)?(?:(?:failures?|failed|repairs?|items?|work)\W*)?$/i.test(row || "");

// a wall, a ceiling or a whole room at one flat price
export const isFlat = (key: string | undefined): boolean => /^hqs_(?:bath|kitchen|bed|living|hall)_(?:wall|ceiling|room)/.test(key || "");
// the job has walls, ceilings or rooms at one price each (over: a person typed other words on that line), so square feet texted or measured never add a Plaster line
export const byTheWall = (items: { key?: string; over?: string }[]): boolean => items.some((it) => isFlat(it.key) || isFlat(it.over));
// a door that is not the apartment's own
export const isInsideDoor = (key: string | undefined): boolean => /^(?:hqs_(?:bath|bed|closet|living_closet|hall_closet|kitchen_cabinet)_(?:door|parts)|fb_interior_door)$/.test(key || "");

// ---- reading the words ----
// "bedrrom", "celing": one letter off is still the room
const SPELL = ["bedroom", "bathroom", "kitchen", "livingroom", "hallway", "ceiling"];
const spelled = (word: string): string => {
  const s = word.endsWith("s") ? "s" : "", bare = s ? word.slice(0, -1) : word;
  const right = word === "halfway" ? undefined : SPELL.find((x) => oneOff(bare, x));
  return right ? right + s : word;
};
export const wellSpelled = (t: string): string => t.toLowerCase().replace(/\b[a-z]{6,11}\b/g, spelled);
// "Pre-HQS Repair", "Court Ordered Repairs": the heading over the work. Its
// "repair" is only what's being asked for when the PO says nothing else.
const HEADINGS = /\b(?:pre\s*)?(?:hqs|hsq|nspire)\s*(?:inspection\s*)?(?:failures?|failed|repairs?|item\s*(?:#|no\.?)?\s*\d{1,2}\b(?!\s*(?:x|sq)\b)|items?|work)\b|\bcourt\s*ordered\s*(?:repairs?|work)\b/g;
const SAYS_MORE = /\b(?:replac|repair|install|provid|suppl|new\b|fix|adjust|tighten|remov|chang|unclog|clog|caulk|paint|plaster|scrap|prim|skim|patch|glaz|clean|insulat|broken|bust|damag|missing|loose|crack|leak|drip|peel|chip|bubbl|bulg|buckl|torn|ripp|curl|bent|rott|mold|mildew|holes?\b|not\b|need|wrong|expos)/;
// "1) replace faucet 2) bedroom door missing": the numbers of a list, not how many
const LISTED = /(^|[\s;,.])\(?\d{1,2}\s?[).-]\s+(?=[a-z])/g;
export const unbracketed = (t: string): string => {
  const at = [...t.matchAll(/\((\d)\)\s*(?=[a-z])/gi)], says = at.map((m, i) => t.slice((m.index as number) + m[0].length, at[i + 1]?.index).toLowerCase());
  const many = new RegExp(`^(?:\\w+\\s+){0,3}?(?:${THING})(?:\\s+${THING})*`);
  if (at.length < 2 || at.some((m, i) => Number(m[1]) !== i + 1) || !says.every((x) => ANY_WORD.test(x)) || says.slice(1).some((x) => !new RegExp(`^(?:please\\s+)?(?!new\\b)${TO_DO}`).test(x) && /s$/.test(x.match(many)?.[0] || ""))) return t;
  return at.reduceRight((s, m) => `${s.slice(0, m.index)}; ${s.slice((m.index as number) + m[0].length)}`, t);
};
const unnumbered = (said: string, t = unbracketed(said)): string => (/(?:^|[\s;,.])1\s?[).-]\s/.test(t) && /[\s;,.]2\s?[).-]\s/.test(t)
  ? t.replace(LISTED, (m, lead: string, at: number) => (/(?:rooms?|br|bdrm|apt|unit|no|#|floor|fl|bldg|level|baths?|kitchens?|halls?|hallways?)\.?\s*$/.test(t.slice(0, at + lead.length)) || /^\s*\(/.test(m) ? m : `${lead}; `))
  // (and a row that keeps its number from a list, "3) closet door broken", is one thing too)
  : t.replace(/^(\s*)\d{1,2}\s?\)\s*(?=[a-z])/, "$1"));
// "- Replace kitchen faucet - paint bedroom and hallway": a dash before the next
// thing to do starts it, in a list that starts that way. "Ceiling - peeling" and
// "first bedroom - replace door" are one thing each.
const A_TRADE_FIRST = /^(?:re\s?)?(?:scrape|plaster|paint|prime|prep|skim|patch|spackle)\b/, TO_DO_FIRST = /^(?:please\s+)?(?:replace|repair|install|remove|provide|supply|furnish|fix|adjust|tighten|unclog|caulk|clean|treat|change|reglaze|refinish|(?:re\s?)?(?:scrape|plaster|paint|prime|prep|skim|patch|spackle))\b/;
export const ITS_OWN_ITEM = /^(?:\w+\s+){0,3}(?:detectors?|alarms?|doors?|locks?|faucets?|outlets?|windows?|walls?|ceilings?|floors?|tiles?|cabinets?|closers?|hinges?|fixtures?|bars?|toilets?|sinks?|tubs?)\s+(?:(?:is|are)\s+)?(?:missing|broken|loose|damaged|peeling|leaking|cracked)\b/;
// ("Bathroom:" over "- paint window sill" and "- replace faucet" is where both of them are. And what stands before the dash may be any piece of
// work that says all of it, "Bathroom ceiling needs paint", when the dashes are all there is to the list. But in "Hallway – 2 walls, plaster
// and paint first bedroom – replace door" a dash stands between a room and its work, and starts nothing)
const ONLY_HEADING = /^(?:\W|\b(?:pre|hqs|hsq|nspire|inspection|failures?|failed|repairs?|items?|work|violations?|court|ordered)\b)*$/;
const bulleted = (said: string): string => {
  const DASH = /(?:^|\s)[-\u2010-\u2015\u2212]+\s+/g, t = said.replace(/(?:^|\s)\*+(?=\s)|[\u2022\u00b7\u25aa\u25cf\u25e6]/g, "; "), [first, ...more] = t.split(DASH);
  if (!more.length) return first;
  const newLine = [...t.matchAll(DASH)].map((m) => !t.slice(0, m.index).trim() || /\n\s*$/.test(t.slice(0, (m.index as number) + 1)));
  const lastOf = (x: string): string => x.split(/[.;:/\n]+/).filter((y) => y.trim()).pop()?.trim() || "";
  let prev = first.replace(/\b(?:pre\W*)?(?:hqs|hsq|nspire)\b(?:\s+(?:inspection|failures?|failed|repairs?|items?|work))*\W*/g, "").trim(), room = "";
  const its = [prev, ...more], heads = (i: number): string => { const x = lastOf(its[i]); return A_ROOM_ONLY.test(x) && (/:\s*$/.test(its[i]) || newLine[i]) ? x : ""; };
  const list = !prev || TO_DO_FIRST.test(prev), all = (list || ONLY_HEADING.test(prev) || !!heads(0)) && !more.some((_, i) => A_ROOM_ONLY.test(lastOf(its[i])) && !heads(i));
  return more.reduce((so, next, i) => {
    // (what stands right before the dash has to be a thing to do itself, never "Bedroom" or "hallway wall")
    const before = lastOf(prev), now = next.split(/[.;:/\n]/)[0], under = more.length > 1 ? heads(i) : "", order = TO_DO_FIRST.test(next) && (!A_TRADE_FIRST.test(next) || A_ROOM.test(now) || (!!(under || room) && ANY_THING.test(now)));
    const starts = (list && (TO_DO_FIRST.test(next) || (new RegExp(THING).test(before) && ITS_OWN_ITEM.test(now))) && (!before || TO_DO_FIRST.test(before)) && (!A_TRADE_FIRST.test(next) || A_ROOM.test(now)))
      || ((all || newLine[i]) && !under && order && (ONLY_HEADING.test(before) || (ITS_OBJECT.test(before) && ANY_WORD.test(before) && (newLine[i] || !ENDS_IN_A_ROOM.test(before)))));
    room = under || (starts && !A_ROOM.test(before) ? room : "");
    const where = starts && room && !A_ROOM.test(now) && now.search(FRONT_DOOR) < 0 ? `${room}: ` : "";
    prev = next;
    return `${so}${starts ? "; " : under && !/:\s*$/.test(so) && order ? ": " : " - "}${where}${next}`;
  }, first);
};
// "36 x 80 door", "failed 12/18", "5/8 sheetrock"
const SIZES = /\b\d{1,3}\s*(?:"|''|inch(?:es)?|in\.?|ft\.?|')?\s*x\s*\d{1,3}\b\s*(?:"|''|inch(?:es)?|in\b\.?|ft\b\.?|')?(?:\s*x\s*\d{1,3}\b\s*(?:"|''|inch(?:es)?|')?)?/g;
const DATES = /(^|[^\w/])(?:0?[1-9]|1[0-2])\/(?:0?[1-9]|[12]\d|3[01])(?:\/(?:20)?\d\d)?(?![\w/])/g;
const DASHED_DATES = /(^|[^\w-])(?:0?[1-9]|1[0-2])-(?:0?[1-9]|[12]\d|3[01])-(?:20)?\d\d(?![\w-])|(\b(?:fail\w*|inspect\w*|dated?|since|due|on|by|of)\s+(?:on\s+)?)(?:0?[1-9]|1[0-2])-(?:0?[1-9]|[12]\d|3[01])(?![\w-])/g;
// One job reads the same words many times over (every row against the whole
// PO), so what they came to is kept for the next time.
const remember = <V>(make: (text: string) => V): ((text: string) => V) => {
  const had = new Map<string, V>();
  return (text) => { let v = had.get(text); if (v === undefined) { if (had.size > 400) had.clear(); v = make(text); had.set(text, v); } return v; };
};
// "2 door refrigerator", "double door closet": what kind it is, never two doors
export const TWO_DOOR = /\b(?:[2-4]|two|three|double|single|french)[\s-]*doors?\s+(?=(?:closets?|cabinets?|refrigerators?|fridges?|freezers?|wardrobes?)\b)/gi;
const POINT = "\u2024";                 // "22.5 sq ft": the point in a number, kept apart from the one that ends a sentence
const pointed = (t: string): string => t.replace(/\u2024/g, ".");
// "bedroom (2) door" is the door of bedroom 2; "bedroom (2) doors" is two
const ROOM_NO = /\b((?:bed|bath)\s*rooms?|bdrms?|br)\s*\(\s*#?\s*([1-4])\s*\)(?=\s*(?:closet\s+|light\s+|smoke\s+|sink\s+)?(?:door|closet|light|fixture|window|outlet|ceiling|wall|floor|sink|faucet|vanity|detector)\b)/g;
// "unclog kitchen sink and bathtub", "caulk missing around tub and sink": said once, meant for both
const DRAIN = "(?:(?:the|his|her|their) )?(?:(?:kitchen|bathroom) )?(?:sinks?|(?:bath)?tubs?)(?: drains?)?";
const SAID_FOR_BOTH = new RegExp(`\\b((?:un ?)?clog(?:ged)?|(?:re ?)?caulk(?:ing)?(?: (?:is|are|needed|missing|cracked|loose|old|worn|moldy|around|on|at|in|for))*) (${DRAIN}) and (?=${DRAIN} ?(?:[.,;]|$|and\\b|in\\b))`, "g");
// ("2 1/2 hours" before the 1/2 is taken for a date, and "three (3) hours")
const HALF_HOURS = /\b(\d{1,2})\s*(?:(?:-|and)\s*)?(?:1\/2|\u00bd)(?=\s*(?:man\s*)?(?:hours?|hrs?)\b)/g, HOURS_IN_BRACKETS = /(?:\b(?:one|two|three|four|five|six|seven|eight|nine|ten|twelve)\s*)?\(\s*(\d{1,2})\s*\)(?=\s*(?:man\s*)?(?:hours?|hrs?)\b)/g;
const tidy = remember((text: string): string => bulleted(unnumbered((text || "").toLowerCase().replace(/\b(bath|bed|living|dining|laundry)\s*room\s+room\b/g, "$1room").replace(HALF_HOURS, "$1.5").replace(HOURS_IN_BRACKETS, "$1").replace(ROOM_NO, "$1 #$2")))
  .replace(SIZES, " ").replace(DATES, (m, lead: string, at: number, all: string) => (/(?:rooms?|br|bdrm|#)\s*$/.test(all.slice(0, at + lead.length)) ? m : `${lead} `))
  .replace(/\b((?:floors|buildings|bldgs\.?)\s*#?\s*\d{1,2})\s*[-\u2010-\u2015\u2212]\s*(?=\d{1,2}\b)/g, "$1 through ").replace(DASHED_DATES, (_m, a: string | undefined, b: string | undefined) => `${a || b || ""} `).replace(/\bthru\b/g, "through")
  .replace(/[\u2018\u2019\u02bc]/g, "'").replace(/\bh\.\s?q\.\s?s\b\.?/g, "hqs").replace(/\b(\d)\.5\s*(?=ba(?:ths?)?(?:\s*rooms?)?\b)/g, "$1 ").replace(/(\d)\.(?=\d)/g, `$1${POINT}`)
  // ("Dec. 4", "Fl. 4", "Viol. 4", "W.O. 4": that point ends no sentence, and the number is that word's)
  .replace(/\b(jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec|fl|flr|rm|viol|insp|ref|sect?|pg|ste)\.\s*(?=#?\s*\d)/g, "$1 ")
  // ("245 Main St. 3 bedroom walls": that may be the apartment's number. "245 Main St. 4 walls in bedroom" is 4 walls)
  .replace(/\b(st|ave|av|rd|blvd|pl|ct|ln|pkwy|terr)\.\s*(?=#?\s*\d{1,3}\s+(?:bed|bath|living|dining|kitchen|hall)[a-z]*\s(?:rooms?\s)?walls?\b)/g, "$1 ").replace(/\b([pw])\.\s?o\.\s*(?=#?\s*\d)/g, "$1o ")
  .replace(/\bsq\.\s*(?=f)/g, "sq ").replace(/\b(sq\s*ft|apt|no|bldgs?)\./g, (m, x: string, at: number, all: string) => {
    // ("tiles 30 sq ft. Paint bathroom": this point does end the sentence, the next one is a job of its own)
    const next = all.slice(at + m.length).split(/[.;\n]/)[0].trim();
    return x.startsWith("sq") && TO_DO_FIRST.test(next) && (A_ROOM.test(next) || ANY_THING.test(next)) && ANY_WORD.test(all.slice(0, at).split(/[.;\n]/).pop() || "") ? m : `${x} `;
  })
  // the inspection software's headings name a chapter, not the work
  .replace(/\bsecurity\s*\/\s*doors\b|\b(?:wall|ceiling|floor|window)\s+condition\b/g, " ")
  .replace(/\bhalls?\s*\/\s*stair\s?(?:cases?|ways?|wells?|s)\b/g, " hall ")
  .replace(/\b(living|dining|family|bath|bed|wash|rest)\s*rm(s?)\b/g, "$1room$2")
  .replace(/\bliving\s*(?:rooms?\s*)?(?:\/|and|&)?\s*dining\s*(?:rooms?|areas?)?\b/g, "livingroom")
  .replace(/\b(living|dining|family|bath|bed|wash|rest)\s+(rooms?)\b/g, "$1$2").replace(/\bhall\s+(ways?)\b/g, "hall$1")
  .replace(/\bfloors?\s*(?:#|no\.?|number)?\s*(\d{1,2})\b(?!\s*(?:x\b|tiles?|sq|sf|ft))/g, "level $1")
  .replace(/\b(\d{1,2}(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|top|ground)\s+floor\b(?!\s*(?:tile|cover|board))/g, "$1 level")
  .replace(/\bl\s?\/\s?r\b|\blr\b/g, "livingroom").replace(/\b(br|bdrm|bedroom)(\d)\b/g, "$1 $2")
  .replace(/\bkit\b(?=\s*[:.]|\s+(?:walls?|ceilings?|cabinets?|sinks?|faucets?|floors?|outlets?|gf))/g, "kitchen")
  .replace(TWO_DOOR, " ").replace(/\bnext\s+door\b(?:\s+to\b)?/g, "next to")
  .replace(/\b(hall\s*ways?|halls?|corridors?|foyers?)\s*[-\/\u2010-\u2015\u2212]+\s*(?=(?:bath|wash|rest)\s*room)/g, "$1, ")
  .replace(/\bbath\s+tub/g, "bathtub").replace(/\(s\)/g, "s")
  .replace(/\s*\n\s*/g, "; ")
  // "2 - Bathroom scrape and paint": the second thing on a list, not two bathrooms
  .replace(g(`(^|[\\s;,.:])(\\d{1,2})\\s+[-\\u2010-\\u2015\\u2212]+\\s+((?:(?:${ORDINAL})\\s+)?${ROOM_SRC})\\b`), (m, lead: string, no: string, room: string) => (room.endsWith("s") ? m : `${lead}${no}, ${room}`))
  .replace(/[-_/\u2010-\u2015\u2212]+/g, " ").replace(/&/g, " and ")
  // "mold resistant paint", "anti mold paint": what is bought, not mold to be taken care of
  .replace(/\b(?:anti\s*)?(mold|mildew)(?=(?:\s*(?:and|or)\s*(?:mold|mildew))?\s*(?:resist|proof|inhibit|retard|prevent|free\b))|\banti\s*(mold|mildew)\b/g, (_m, a?: string, b?: string) => `anti${a || b}`)
  .replace(/\b[a-z]{6,11}\b/g, spelled)
  .replace(/\s+/g, " ").trim()
  .replace(SAID_FOR_BOTH, "$1 $2 and $1 ").replace(/\b(sinks?|(?:bath)?tubs?) ((?:is |are )?)(clogged|leaking) and (?=clogged|leaking)/g, "$1 $2$3 and $1 ")
  .replace(HEADINGS, (m, at: number, all: string) => {
    // ("HQS repair window and paint bedroom": the window is to be repaired, and that is no heading)
    const item = all.slice(at + m.length).split(/[.;]/)[0], first = item.split(/,|\band\b/)[0];
    return SAYS_MORE.test(item) && !(/repair$/.test(m) && ANY_THING.test(first) && !SAYS_MORE.test(first)) ? " " : m;
  })
  .replace(ROD_AND_SHELF, "$1 $2 closet $3")
  .replace(/\bre\s?(?=paint)/g, "").replace(FLOORS_OF, (_m, many: string, floors: string, whose: string | undefined, what: string) => `${whose || ""}${what} on ${many} ${floors}`)
  // (a bifold door is a closet's, never the room's own door)
  .replace(/\b(closets?\s+)?bi\s*fold(?:ing)?\s+(?=doors?\b)/g, (m, its?: string) => (its ? m : "closet "))
  // (but "paint 2 bedrooms and closet doors" paints two bedrooms, not their doors)
  .replace(DOORS_OF, (m, list: string, ...x) => (/closet|cabinet/.test(list) && !(/(?:rooms|kitchens|hallways)\b/.test(list) && ROOMS_PAINTED.test(`${(x[x.length - 1] as string).slice(0, x[x.length - 2] as number)}~${(x[x.length - 1] as string).slice((x[x.length - 2] as number) + m.length)}`)) ? list.split(/\s*,\s*and\s+|\s*,\s*|\s+and\s+/).map((x, i, all) => `${i ? (i < all.length - 1 ? ", " : " and ") : ""}${x} door`).join("") : m))
  // "…replace soap dish Hallway: front entrance door…": a room with a colon starts the next item
  .replace(ROOM_COLON, (m, ...x) => {
    const at = x[x.length - 2] as number, so = (x[x.length - 1] as string).slice(0, at), item = so.slice(Math.max(so.lastIndexOf("."), so.lastIndexOf(";")) + 1);
    return !/\b(?:in|of|on|at|inside)\s+(?:(?:the|his|her|their)\s+)*$/.test(item) && (ANY_THING.test(item) || (A_TRADE.test(item) && A_ROOM.test(item))) ? `; ${m}` : m;
  }));

// "- Paint bedroom - Paint radiator": a list whose every item is a job told in full is read as so many sentences. In "- Bedroom - replace door"
// and "- Bathroom ceiling - peeling" a dash stands inside an item, and such a list is left as it is
const LIST_DASH = /(?:^|\s)[-\u2010-\u2015\u2212]+(?:\s+|(?=[a-z]))/i;
// ("front door sticks", "toilet won't flush", "hole in bedroom wall")
const A_COMPLAINT = /\b(?:(?:do|does|did|is|are|was|wo|ca|has|have)n['\u2019]?t|cannot|not|(?:hard|difficult)\s+to|stick(?:s|ing|y)?|jam(?:s|med|ming)?|drag(?:s|ging)?|rub(?:s|bing)?|squeak\w*|sag\w*|warp\w*|split\w*|dent\w*|fell|fall(?:s|ing|en)?|burn\w*|scratch\w*|worn|weak|wobbl\w*)\b/;
const aWholeJob = (item: string, first = false): boolean => {
  const s = tidy(item).split(/[.;]/)[0].trim(), order = TO_DO_FIRST.test(s), room = A_ROOM.test(s);
  return (ANY_WORD.test(s) || A_COMPLAINT.test(s)) && ITS_OBJECT.test(s) && (order || ((!first || room || s.search(FRONT_DOOR) >= 0) && (SUBJECT_FIRST.test(s) || (A_FAULT_FIRST.test(s) && (room || !A_SURFACE.test(s))))))
    && (!A_TRADE_FIRST.test(s) || room || A_PAINTABLE.test(s));
};
const LIST_HEAD = /^(?:[^a-z]|\b(?:pre|hqs|hsq|nspire|inspection|failures?|failed|repairs?|items?|work|violations?|court|ordered|needed|required|necessary|following|please|do|the|to|be|done|apartment|apt|unit|general|scope|of|list|for|as|follows|complete|perform|make|these)\b)*$/;
// ("Apt 4B", "Tenant complaint", "Work order 1234": no room, no thing and no work in it. "Basement" and "2nd floor" are where the work is)
const A_BUILDING_PLACE = /\b(?:basements?|cellars?|lobb(?:y|ies)|vestibules?|stair\w*|landings?|roofs?|bulkheads?|floors?|levels?|public|common|buildings?|bldgs?|boiler|laundry|compactor|yard|garage|exterior|outside|entrances?|storage)\b/;
const onlyHeads = (said: string): boolean => LIST_HEAD.test(said) || ![A_ROOM, ITS_OBJECT, ANY_WORD, A_TRADE, A_COMPLAINT, A_BUILDING_PLACE].some((re) => re.test(said));
// "Repairs needed: paint bathroom ceiling": the heading of a job that says its own order is no repair beside it. ("Repairs needed: front door broken" is one)
const REPAIRS_THEN = /\b(repairs?(?:\s+(?:work|items?|needed|required|requested|necessary|to\s+be\s+(?:done|made|completed)|as\s+follows|list|includ(?:e|es|ing)))*)\s*:(?=\s*(?:please\s+)?(?:replace|install|remove|provide|supply|furnish|adjust|tighten|unclog|caulk|clean|treat|reglaze|refinish|(?:re\s?)?(?:scrape|plaster|paint|prime|skim|patch|spackle))\b(?!\s*(?:[,;.]|$)))/gi;
const REPAIR_THAT = /(\bdoors?\b[^.;\n]*)\.[^\S\n]+(?=(?:please\s+|pls\s+)?(?:repair|fix)(?:\s+(?:it|this|that|asap|immediately))*\s*(?:[.;\n]|$))/gi;
export const asSentences = remember((text: string): string => {
  const [lead, ...items] = (text || "").replace(REPAIR_THAT, "$1, ").replace(REPAIRS_THEN, (m, said: string, at: number, all: string) => (/(?:hqs|hsq|nspire|ordered)\s*(?:inspection\s*)?$/i.test(all.slice(0, at)) ? m : `${said}.`)).split(LIST_DASH);
  const head = tidy(lead), last = head.split(/[.;:]/).pop()?.trim() || "", bare = !lead.trim();
  if (!items.length) return lead;
  if ((bare && items.length < 2) || !items.every((x) => aWholeJob(x, !bare && items.length < 2))) return text;
  // (what stands before the first dash is a heading, a sentence that has ended, or a job as well. "Bathroom:" is where all of them are)
  if (!bare && (last ? !onlyHeads(last) && !aWholeJob(last) : /:\s*$/.test(lead) && ITS_OBJECT.test(head.split(/[.;]/).pop() || ""))) return text;
  const under = /:\s*$/.test(lead) && !TO_DO_FIRST.test(tidy(items[0])) && !SAYS_WHAT.test(tidy(items[0])), all = under ? [`${lead.trim()} ${items[0].trim()}`, ...items.slice(1)] : [lead, ...items];
  return all.map((x) => x.trim().replace(/[\s,;:.]+$/, "")).filter(Boolean).join(". ");
});

// Words typed in Settings ("living room floor sanding", "keys/fobs") written the
// way a PO's come out of the tidying above, so the two still meet. Wording that
// loses something on the way (the size in "36x80 door") is left as it was typed.
export const asRead = (words: string): string => {
  const letters = (x: string): number => x.replace(/[^a-z0-9]/gi, "").length;
  return (words || "").split(/[,\n]/).map((w) => ({ w, t: tidy(w) })).filter(({ w, t }) => letters(t) >= letters(w)).map(({ t }) => pointed(t)).join(", ");
};

// a room the way POs write one; the group that matched says which
const KINDS: Room[] = ["bath", "kitchen", "bed", "living", "hall"];
const ROOM_SRC = "(?:(bath\\s*rooms?|baths?|wash\\s*rooms?|rest\\s*rooms?)|(kitchens?(?:\\s*areas?)?|kitchenettes?)|(bed\\s*r(?:oo)?ms?|bdrms?|br)|((?:living|dining|family)\\s*(?:r(?:oo)?ms?|areas?))|(hall\\s*ways?|halls?|corridors?|foyers?|entry\\s*ways?))";
const ROOM = g(`\\b${ROOM_SRC}\\b`);
// the other things in a room: enough to know a sentence has moved on to one
// (dxxr: on an HQS PO a room's own door that is only painted. It is read as a thing of the room, and never as a door to be ordered)
const OWN_DOOR = "dxxr", OWN_DOORS = /\b(d)xxr(?=s?\b)/gi, THING = "\\b(?:doors?|dxxrs?|closets?|cabinets?|windows?|floors?|flooring|tiles?|sinks?|faucets?|tubs?|bathtubs?|showers?|showerheads?|toilets?|outlets?|receptacles?|switch(?:es)?|lights?|bulbs?|fixtures?|fans?|vents?|radiators?|pipes?|risers?|refrigerators?|fridges?|stoves?|ovens?|hoods?|drawers?|shel(?:f|ves)|rods?|locks?|knobs?|doorknobs?|handles?|hinges?|detectors?|alarms?|wires?|wiring|screens?|guards?|mirrors?|counters?|countertops?|baseboards?|moldings?|intercoms?|hand\\s*rails?|banisters?|fire\\s*escapes?|window\\s*sills?|sills?|ledges?|frames?|trims?|railings?|vanit(?:y|ies)|soap\\s*dish(?:es)?|(?:grab|towel)\\s*(?:bars?|racks?)|(?:paper|tissue|cup|tooth\\s*brush)\\s*holders?|stoppers?|(?:security|safety|door)\\s*chains?|bolts?|closers?|sockets?|peep\\s*holes?|viewers?)\\b";
const SURFACE = "\\b(?:walls?|ceilings?)\\b";
const ORDINAL = "1st|2nd|3rd|4th|first|second|third|fourth|master|back|rear|front|left|right|middle|small|big|large";
const STOP = new RegExp(`[.;]|${THING}|${SURFACE}`);
const TRADE = "\\b(?:re\\s*)?(?:paint\\w*|plaster\\w*|scrap(?:e|ed|es|ing)\\b|prim(?:e|ed|er|ing)\\b|skim\\w*|spackl\\w*|patch\\w*)\\b(?:\\s+coat(?:s|ing)?\\b)?";
const A_TRADE = new RegExp(TRADE), A_SURFACE = new RegExp(SURFACE), A_ROOM = new RegExp(`\\b${ROOM_SRC}\\b`);
const COATS = /\b(?:tap(?:e|ing)|(?:scratch|finish|seal\w*|skim|top|base|two|one|2|1)\s*coats?)\b/g;
const TRADES = g(`${TRADE}(?:(?:[\\s,]|\\b(?:and|or)\\b)+(?!scrap)${TRADE})*`);          // "scrape, plaster and paint" is one job, and a second "scrape" the start of the next
const WORN = /\b(?:bubbl\w*|chip\w*|crack\w*|damag\w*|peel\w*|holes?|buckl\w*|bulg\w*|mold[ys]?|mildew\w*|leak\w*|drip\w*|water|stain\w*|flak\w*|loose|repair\w*|patch\w*)\b/;
const ANY_THING = new RegExp(`${THING}|${SURFACE}|\\bgf(?:c?i|ic)s?\\b|\\bcaulk|\\bbatter(?:y|ies)\\b`);
const ROOM_COLON = g(`\\b(?:(?:${ORDINAL})\\s+)?${ROOM_SRC}(?:\\s*#?\\s*\\d)?\\s*:`);
const ROD_AND_SHELF = (() => { const X = "(?:clothes?\\s*)?(?:rods?|poles?|shel(?:f|ves|ving))"; return g(`(\\bclosets?\\s+${FILL}${X})\\s*(,?\\s*\\band\\b|,|&)\\s*(?:the\\s+)?(${X})\\b`); })();
const FLOORS_OF = /\b(\d{1,2}|two|three|four|five|six)\s+(floors|levels)\s+(?:of\s+)?(?:the\s+)?((?:public|building|common)\s+)?(hallways?|halls?|corridors?|(?:stair\w*\s+)?(?:hall\s+)?landings?)\b/g;
const DOORS_OF = (() => { const X = "(?:(?:bed|bath|living)rooms?|kitchens?|hallways?|(?:kitchen\\s+)?cabinets?|closets?)"; return g(`\\b(${X}(?:\\s*,\\s*${X})*\\s*,?\\s+and\\s+${X})\\s+doors\\b`); })();
const ROOMS_PAINTED = new RegExp(`${TRADE}\\s+(?:(?:the|all|both|entire|\\d|two|three|four)\\s+)*~|~\\s*(?:(?:needs?|requires?|must|should|has|have|is|are|to|be|get|a|new|fresh|all)\\s+)*${TRADE}`);
// Sheet rock that is only what gets painted or plastered is a wall like any other, and no new sheet: "paint new sheetrock", "plaster over
// sheetrock", "bathroom sheetrock ceiling peeling", "sheetrock needs to be painted", "tape sheetrock seams". It stays sheet rock in a list
// ("plaster, sheetrock and paint", "scrape plaster sheetrock paint"), and when more than that is to be done to it ("patch and paint sheetrock")
const A_ROCK = /\b(?:sheet\s*rock|dry\s*wall|gypsum(?:\s*board)?|blue\s*board)\b/gi, ROCK_WORDS = /[a-z]+|\d+(?:st|nd|rd|th)?|[.,;:&/+()\n-]/g;
const FINISHES = /^(?:(?:re)?paint\w*|(?:re)?prim(?:e|ed|er|ing)|plaster\w*|skim\w*|spackl\w*|tap(?:e|ed|ing)|mud|mudd\w*|compound\w*|sand(?:ed|ing)?|scrap(?:e|ed|ing)|finish\w*|coat\w*)$/;
const ITS_WALL = /^(?:the|an?|all|any|its|new|newly|installed|old|existing|exposed|bare|this|that|these|both|whole|entire|over|on|onto|of|to|in|at|around|areas?|walls?|ceilings?|(?:bath|bed|living|dining|laundry)?rooms?|bath|bed|living|dining|kitchens?|hall|halls|hallways?|closets?|master|small|big|large|front|back|rear|left|right|side|upper|lower|top|bottom|first|second|third|\d+(?:st|nd|rd|th)?)$/;
const MUST_BE = /^(?:needs?|must|should|has|have|is|are|be|requires?)$/, NO_WORD = /^(?:also|still|not|fresh|another|one|two|coats?)$/, AND_ALSO = /^(?:,|&|\/|\+|and|then)$/, FEET_WORD = /^(?:sq|sqft|sf|ft|feet|foot|square)$/, WORE_OFF = /^(?:peel|flak|chip|bubbl|blister|crack|stain|discolou?r)/;
const A_NEW_SHEET = /^[^.;\n]*\b(?:replac|install|remov|demo|tear|cut|hang)\w*(?: (?:out|down|and|install|replace))*(?: (?:it|them|this|that|with|as|asap|if|immediately)\b| (?:(?:the|a|new|old|damaged|bad|wet|all|entire|whole) )*(?:walls?|ceilings?|sheet\w*|dry\w*|gypsum|blue|sections?|areas?|pieces?|parts?|boards?)\b| ?[,.;\n]| ?$)/;
const MORE_THAN_PAINT = /^(?:(?:re)?install\w*|replac\w*|hang\w*|hung|put|provid\w*|suppl\w*|furnish\w*|patch\w*|repair\w*|fix\w*|cut\w*|remov\w*|demo\w*|clos\w*|cover\w*|fram\w*|missing|broken|damag\w*|holes?|open\w*)$/;
export const plainWalls = remember((said: string): string => said.replace(A_ROCK, (m: string, at: number) => {
  const words = (x: string): string[] => x.toLowerCase().match(ROCK_WORDS) || [], back = words(said.slice(Math.max(0, at - 160), at)).reverse(), next = words(said.slice(at + m.length, at + m.length + 160));
  const past = (ws: string[], from: number, ok: (w: string) => boolean): number => { let i = from; while (i < ws.length && ok(ws[i])) i++; return i; };
  const i = past(back, 0, (w) => ITS_WALL.test(w) || FEET_WORD.test(w) || w === "("), first = past(back, i, (w) => ITS_WALL.test(w) || FINISHES.test(w) || AND_ALSO.test(w));
  const k = past(next, 0, (w) => ITS_WALL.test(w) || MUST_BE.test(w) || NO_WORD.test(w) || w === ")"), last = past(next, k, (w) => ITS_WALL.test(w) || FINISHES.test(w) || AND_ALSO.test(w));
  // ("plaster 60 sq ft sheetrock 40 sq ft": each has its own)
  if ([back[i], back[first], next[k], next[last]].some((w) => MORE_THAN_PAINT.test(w || "")) || (/^\d/.test(next[0] || "") && back.slice(0, i).some((w) => FEET_WORD.test(w)))) return m;
  const lead = back[i] || "", then = next[k] || "", asked = next.slice(0, k).some((w) => MUST_BE.test(w)), seams = /^(?:seams?|joints?)$/.test(then);
  // ("scrape plaster sheetrock paint": so many trades with no comma between them)
  const inARow = FINISHES.test(next[0] || "") || (FINISHES.test(back[i + 1] || "") && lead !== "coat" && lead !== "coats") || (FINISHES.test(then) && !asked);
  // What is only wrong with its face leaves the sheet where it is: "sheetrock ceiling peeling", "paint peeling off the sheetrock wall", "crack in
  // the sheetrock", "sheetrock wall: bubbling, chipping". Unless the PO goes on to ask for a new one ("peeling, needs to be replaced")
  const aWall = /^(?:walls?|ceilings?)$/.test(next[0] || ""), onIt = (w: string): boolean => /^(?:off|from|on|in|at|of)$/.test(w), off = back.slice(0, 9).findIndex((w) => WORE_OFF.test(w)), between = back.slice(0, Math.max(0, off));
  const comesOff = off > 0 && between.every((w) => ITS_WALL.test(w) || onIt(w)) && (aWall ? between.some(onIt) : onIt(between[past(between, 0, (w) => /^(?:the|an?)$/.test(w))] || ""));
  const paintIs = aWall && /^(?:(?:[,:-] )+(?:the )?paint (?:is |are )?|(?:[:-] )+)(?:peel|flak|chip|bubbl|blister|crack|stain)/.test(next.slice(past(next, 0, (w) => ITS_WALL.test(w) || w === ")")).join(" "));
  const worn = (WORE_OFF.test(then) || (/^paint/.test(then) && next.slice(k + 1, k + 3).some((w) => WORE_OFF.test(w))) || comesOff || paintIs || (off === 0 && !back.slice(1, 4).some((w) => MORE_THAN_PAINT.test(w)))) && !A_NEW_SHEET.test(next.join(" "));
  if (!((FINISHES.test(lead) && !inARow) || (asked && FINISHES.test(then)) || seams || worn)) return m;
  // (taped and nothing more: that is plastering)
  const trades = [...back.slice(i, first), ...next.slice(k, last)], taped = (seams || trades.some((w) => /^(?:tap|mud|compound)/.test(w))) && !trades.some((w) => /^(?:plaster|skim|spackl)/.test(w));
  return taped ? "plaster wall" : /^(?:walls?|ceilings?)$/.test(next[0] || "") ? "" : "wall";
}));
const ROCK = /\bsheet\s*rock|\bdry\s*wall|\bgypsum|\bpop\s*corn|\bstipple/;    // the shared list's own words: bookFor puts Fairstead and Boulevard sheet rock on it, by the sheet
// "near the closet", "behind the refrigerator": where something is, not what is wrong
const NEAR = new RegExp(`\\b(?:near|next\\s*to|beside|behind|by|above|over|below|beneath|under|underneath|around|against|between|opposite|facing|outside|adjoining|adjacent\\s*to|close\\s*to|connected\\s*to|attached\\s*to|leading\\s*to|across\\s*from)\\s+(?:(?:the|a|an|his|her|their|that|new|old|existing|entrance|main|closet|cabinet|${ORDINAL})\\s+|${ROOM_SRC}\\s+)*$`);
// "bathroom wall" and nothing more: on an HQS job, naming it is saying it failed
const BARE = new RegExp(`^(?:[^a-z]|\\bx(?=\\s?\\d)|\\b(?:pre|hqs|hsq|nspire|inspection|failures?|failed|items?|and|or|the|in|of|both|all|each|one|two|three|four|${ORDINAL})\\b|\\b${ROOM_SRC}\\b|${SURFACE})+$`);
const HOW_HIGH = /^(?:[^a-z\d]|\b(?:with|has|have|is|are|the|a|in|room|standard|ceilings?|feet|foot|ft|inch(?:es)?|high|height|tall|\d{1,2}(?:ft)?)\b)*\bceilings?\b(?:[^a-z\d]|\b(?:is|are|at|of|about|approx|ceilings?|feet|foot|ft|inch(?:es)?|high|height|tall|\d{1,2}(?:ft)?)\b)*$/;
const LEFT_OUT = /\b(?:except(?:ing)?|excluding|other\s+than|but\s+not|not\s+(?:the|in))\b[^.;]*$/;
// "the lock on the bedroom door": the door is only where the lock goes
const HARDWARE_ON = new RegExp(`\\b(?:knobs?|doorknobs?|locks?|handles?|hinges?|levers?|hardware|strikes?|plates?|screws?|peep\\s*holes?|hooks?|mirrors?|racks?|towel\\s*bars?|numbers?|signs?|stickers?)\\s+(?:(?:is|are|was|missing|broken|loose|damaged?|needed|not\\s+working)\\s+)*(?:on|for|of|from|to|in)\\s+(?:(?:the|a|his|her|${ORDINAL})\\s+|${ROOM_SRC}\\s+)*$`);
// …and on each of a list of them: "locks on bedroom and bathroom doors"
const HARDWARE_ON_ALL = new RegExp(`\\b(?:knobs?|doorknobs?|locks?|handles?|hinges?|levers?|hardware|strikes?|plates?|screws?|peep\\s*holes?|hooks?)\\s+(?:on|for|of|from|to|in)\\s+(?:(?:the|a|his|her|all|both|and|or|${ORDINAL})\\s+|${ROOM_SRC}(?:\\s*,)?\\s*|(?:closets?|cabinets?)(?:\\s*,)?\\s*|doors?\\s*(?:,|and\\b|or\\b)\\s*)*$`);
// "bedroom door missing knob", "bathroom door needs a new lock", "front door
// light fixture": one thing on the door is what's wrong with it, not the door
const DOOR_PART = "(?:peep\\s*holes?|viewers?|weather\\s*strip\\w*|sweeps?|saddles?|thresholds?|knobs?|doorknobs?|locks?|locksets?|latch\\w*|handles?|hinges?|levers?|hardware|strikes?|strikers?|closers?|chains?|bolts?|buzzers?|bells?|chimes?|intercoms?|kick\\s*plates?|plates?|stops?|stoppers?|jambs?|frames?|trims?|casings?|moldings?|mail\\s*slots?|guides?|tracks?|rollers?|hooks?|mirrors?|screws?|springs?|gaskets?|seals?|lights?|lighting|lamps?|fixtures?|glass|windows?|cameras?|mats?|cylinders?|(?:keys?|fobs?)(?!\\s+(?:(?:is|are|will|be)\\s+)*(?:with|at|in|from|by|left|available|under|provided|held)\\b)|alarms?)\\b";
const BETWEEN = "(?:(?:is|has|have|needs?|a|an|the|its|missing|broken|loose|damaged?|defective|no|new|replac\\w*|repair\\w*|install\\w*|fix\\w*)\\s+)*(?:(?!off\\b|and\\b|with\\b|plus\\b|including\\b|near\\b|by\\b|to\\b|for\\b|at\\b|on\\b|in\\b|or\\b)\\w+\\s+)?";
const ONLY_A_PART = new RegExp(`^(?:\\s*:|\\s*,(?=\\s*(?:replac|repair|install|fix)))?\\s*(?:with\\s+)?${BETWEEN}${DOOR_PART}`), ITS_PART = new RegExp(`^\\s*${DOOR_PART}`);     // "replace the closet door knob" is a knob
// …and the other way round, the door itself is asked for: "replace the front
// door", "door needs to be replaced", never "replace the front door peephole"
export const HAS_A_PART = new RegExp(`\\b${DOOR_PART}`, "i");
export const NEW_DOOR = new RegExp(`\\b(?:replac\\w*|new|install\\w*|provid\\w*|suppl\\w*)\\s+(?:(?:the|a|an|and|or|his|her|their|its|one|install\\w*|replac\\w*|new|old|existing|broken|damaged|rotted|rusted|bent|dented|cracked|defective|missing|entire|whole|complete|metal|steel|wood(?:en)?|hollow|solid|core|aluminum|fire|proof|rated|self|closing|hour|hr|min(?:ute)?|pre|hung|exit|front|rear|back|side|exterior|outside|entrance|entry|apartment|apt|main|unit|basement|lobby|\\d{1,3}|two|three|four|both)\\s+)*doors?\\b(?!\\s+${BETWEEN}${DOOR_PART})|\\bdoors?\\s+(?:replacement\\b|(?:(?:needs?|has|have|must|should|is|are|to|be|being|get|a)\\s+)+(?:replac\\w*|new)\\b(?!\\s+${BETWEEN}${DOOR_PART}))`, "i");
const ASKED_NEW = new RegExp(`\\b(?:replac\\w*|install\\w*|new|provid\\w*|suppl\\w*)\\s+(?:(?:the|a|an|and|new|old|broken|damaged|missing|existing|both|two|\\d|${ORDINAL})\\s+|${ROOM_SRC}\\s+)*$`);
// "exposed wires in the light fixture": the fixture is where the wires are
const THROUGH = new RegExp(`\\b(?:through|into|onto)\\s+(?:(?:the|a|an|his|her|their)\\s+|${ROOM_SRC}\\s+|${SURFACE}\\s+)*$`);     // "leaking through the light fixture"
const DONE_BY = new RegExp(`(?:\\b(?:made|caused)\\s+)?\\b(?:from|by)\\s+(?:(?:the|a|an|his|her|their)\\s+|${ROOM_SRC}\\s+)*$`);       // "hole in wall from bathroom door"
const WIRES_IN = /\b(?:wires?|wiring)\s+(?:(?:is|are|exposed|hanging|coming|showing)\s+)*(?:in|inside|on|at|of|from|behind|by|out\s+of)\s+(?:\w+\s+){0,3}$/;

const NUMBER: Record<string, number> = { one: 1, two: 2, both: 2, three: 3, four: 4, five: 5, six: 6 };
const num = (v: string | undefined): number => (v ? NUMBER[v] || parseInt(v, 10) || 0 : 0);
const ORDER: Record<string, string> = { "1st": "1", first: "1", "2nd": "2", second: "2", "3rd": "3", third: "3", "4th": "4", fourth: "4" };
const getOr = <K, V>(m: { get(k: K): V | undefined; set(k: K, v: V): unknown }, k: K, make: () => V): V => { let v = m.get(k); if (v === undefined) { v = make(); m.set(k, v); } return v; };
const sentenceOf = (t: string, p: number): { from: number; words: string } => {
  const from = Math.max(t.lastIndexOf(".", p - 1), t.lastIndexOf(";", p - 1)) + 1, to = t.slice(p).search(/[.;]/);
  return { from, words: t.slice(from, to < 0 ? t.length : p + to) };
};

// "kitchen and bathroom", "bedroom 1, bedroom 2 and the hallway": what stands between two rooms named together
const LETTERED = /\bbed\s*rooms?\s*a\b[^]*\bbed\s*rooms?\s*b\b/;
const JOINED = new RegExp(`^\\s*(?:,|and\\b|or\\b|plus\\b)?\\s*(?:and\\s+)?(?:(?:the|of|in|\\d|one|two|three|both|${ORDINAL})\\s+)*$`);

// every room the PO names as a place to work, in reading order
interface Spot { id: string; room: Room; n: number; at: number; end: number; no?: number }   // no: where the room's own number ends
const A_THING_IN_IT = new RegExp(`^\\s*(?!doors?\\b)${THING}`), THINGS_IN_IT = new RegExp(`^\\s*(?:\\w+\\s+)?(?:${THING}|walls\\b)`), ITS_NAME = new RegExp(`\\b(${ORDINAL})\\s+$`);
// "Master bedroom and 2 bedrooms" is three; "2 bedrooms. Bedroom 1 wall damaged" is two, and so is "2 bedrooms, bedroom 1 needs paint".
// (the rooms with a name that stand in one list with some that have none: they are on top of those, whatever number was given for them.
// But "2 bedrooms, master bedroom and small bedroom" says which two they are)
const IN_A_LIST = /^\s*(?:(?:,|\/|and\b|plus\b)\s*)+(?:the\s+)?(?:(?:\d|two|three|four)\s+)?$/, ITS_OWN_NAME = /\b(?:master|small|big|large|main|first|second|third|fourth|1st|2nd|3rd|4th)\s+$/;
function besideIn(t: string, spots: Spot[]): Set<string> {
  const out = new Set<string>(), bare = (x: Spot): boolean => x.id.endsWith("|");
  for (let i = 0; i < spots.length;) {
    let j = i + 1;
    const gap = (k: number): string => t.slice(past(spots[k - 1]), spots[k].at).replace(ITS_OWN_NAME, "");
    while (j < spots.length && IN_A_LIST.test(gap(j))) j++;
    // ("bedroom, bath and master bedroom": the bath between them changes nothing)
    const list = spots.slice(i, j);
    for (const x of list) if (!bare(x)) {
      if (list.some((y, k) => k > 0 && !bare(y) && y.room === x.room && y.at <= x.at && bare(list[k - 1]) && list[k - 1].room === x.room && list[k - 1].n > 1 && /^\s*,\s*(?:the\s+)?$/.test(gap(i + k)))) continue;
      const plain = list.filter((y) => bare(y) && y.room === x.room).reduce((m, y) => m + y.n, 0);
      if (plain && !(Number(x.id.split("|")[1]) <= plain)) out.add(x.id);
    }
    i = j;
  }
  return out;
}
// how many rooms of one kind these come to (id: how many)
const ofKind = (ids: Map<string, number>, room: string, beside: Set<string>): number => {
  const plain = ids.get(`${room}|`) || 0, named = [...ids].filter(([id]) => id.startsWith(`${room}|`) && !id.endsWith("|")), sum = (xs: [string, number][]) => xs.reduce((m, [, k]) => m + k, 0);
  return Math.max(plain ? plain + sum(named.filter(([id]) => beside.has(id))) : 0, sum(named));
};
const ANY_NAME = new RegExp(`\\b(?:${ORDINAL})\\s+(?=(?:bed|bath)\\s*rooms?\\b)`, "g");
const SOME_OF_THEM = new RegExp(`\\b(?:${ORDINAL})(?:\\s*,\\s*(?:${ORDINAL}))*\\s*,?\\s+and\\s+(?:the\\s+)?(?:${ORDINAL})\\s+$`);      // "first and second bedroom"
const ITS_NUMBER = new RegExp(`^\\s*([1-4])\\s+(?:(?!${ROOM_SRC}\\b|(?:and|or|walls|ceilings)\\b)[a-z]+\\s+){0,2}?(${THING}(?:\\s+${THING})*)`);
const past = (s: Spot): number => s.no ?? s.end;
const oneThing = (after: string): RegExpMatchArray | null => { const m = after.match(ITS_NUMBER); return m && !/s$/.test(m[2]) ? after.match(/^\s*([1-4])/) : null; };
const BED_ONE = /\b(?:bed\s*rooms?|bdrms?|br)\s*1\s+(?:walls?|ceilings?|paint\w*|scrap\w*|plaster\w*)\b/g, BATH_ONE = /\bbath\s*rooms?\s*1\s+(?:walls?|ceilings?|paint\w*|scrap\w*|plaster\w*)\b/g;
const THEN_A_ROOM = new RegExp(`^\\s*([1-4])(?=\\s+(?:the\\s+)?(?:bath|bed|living|dining|family)(?:room|\\s*area)\\b|\\s+(?:the\\s+)?(?:kitchen|hall(?:way)?|foyer)\\b)`);
const ROOM_ALONE = new RegExp(`^\\s*(?:[.,;:)]|$|(?:and|or|plus|needs?|to|is|are|in|at|as|only)\\b|${TRADE})`);
const TROUBLE_IN = /\b(?:(?:no|without|low|poor|insufficient|inadequate|lack\s+of)\s+(?:heat(?:ing)?|(?:hot\s+|cold\s+)?water(?:\s+pressure)?|gas|power|electricity|light|pressure)|roach\w*|mice|mouse|rats?|rodents?|vermin|bed\s?bugs?|bugs|ants|flies|pests?|infest\w*|smells?|odou?rs?|noise|drafts?)\s+(?:(?:is|are|seen|found|coming|all)\s+)*(?:in|inside|at|to|from|around|throughout)\s+(?:(?:the|his|her|their)\s+)*$/;
const WORK_THERE = new RegExp(`${ANY_THING.source}|${TRADE}`);
function spotsIn(t: string): Spot[] {
  const out: Spot[] = [];
  for (const m of t.matchAll(ROOM)) {
    const at = m.index as number, end = at + m[0].length, before = t.slice(0, at), after = t.slice(end);
    const room = KINDS[m.slice(1).findIndex(Boolean)];
    if (room === "hall" && /^\s*(?:bath|st\b|street|ave)/.test(after) && !(/^\s*bath/.test(after) && out.length && /^\s*$/.test(t.slice(past(out[out.length - 1]), at)))) continue;       // "hall bath", "Hall Street"
    // "2 bedroom 1 bath apt" is a size, not a place
    const listing = room === "bed" ? /^s?\s*,?\s*\d\s*bath\w*(?:\s*rooms?)?\s*(?:,|and\b)\s*(?:and\s+)?(?:the\s+)?(?:kitchen|living|hall|dining|foyer)/.test(after) : /^\s*(?:,|and\b)\s*(?:and\s+)?(?:the\s+)?(?:kitchen|living|hall|dining|foyer)/.test(after);
    if (!listing && /\b\d\s*$/.test(before) && /^\s*,?\s*(?:\d(?:\.5)?\s*bath(?:\s*rooms?)?|(?:apt|apartments?|units?)\b)/.test(after)) continue;
    if (!listing && room === "bath" && /\b\d\s*(?:bed\w*|br|bdrm)(?:\s*rooms?)?\s*,?\s*\d(?:\.5)?\s*$/.test(before)) continue;
    // "no heat in living room", "mice in kitchen": nothing to do there, unless the same breath goes on to say so
    if (TROUBLE_IN.test(before)) { const more = after.split(/[.;]/)[0], work = more.search(WORK_THERE), next = more.search(A_ROOM); if (work < 0 || (next >= 0 && next < work)) continue; }
    // "the wall near the bathroom" is not in it; "under the kitchen sink" is
    if (LEFT_OUT.test(before) || (NEAR.test(before) && !A_THING_IN_IT.test(after))) continue;
    // ("bedroom 2 ceiling" is the second bedroom's, "bedroom 2 walls" is two walls)
    // ("bedroom 1 and bedroom 2 walls": after a bedroom 1, the 2 is the next one's number)
    const last = out[out.length - 1], next = !!last?.no && last.room === room && JOINED.test(t.slice(last.no, at));
    // (…and once the PO says "bedroom 1 walls", its numbers are the bedrooms')
    // ("bedroom 2 kitchen": that number is the bedroom's, and no kitchen has it)
    const lead = last ? t.slice(Math.min(past(last), at), at) : before, many = lead.match(/(?:^|[^\w#])(\d|two|three|four|both)\s+$/);
    const said = many && !NOT_COUNT.test(before.slice(0, before.length - many[0].length + (/^\W/.test(many[0]) ? 1 : 0))) ? num(many[1]) : 0;      // ("floor 5 hallway" is one)
    // (only another room of its kind tells that, and one with no name of its own: "kitchen 3 walls and bathroom 1 wall" are the kitchen's three, and
    // "first bedroom 1 wall, second bedroom 4 walls" are five)
    const itsWalls = /^\s*(?:1\s+wall|[1-4]\s+(?:walls|ceilings))\b/.test(after), hasName = itsWalls && ITS_NAME.test(before.slice(-12));
    const numbered = itsWalls && !hasName && /^b/.test(room) && [...t.matchAll(room === "bed" ? BED_ONE : BATH_ONE)].some((x) => !ITS_NAME.test(t.slice(Math.max(0, (x.index as number) - 12), x.index)));
    const own = hasName ? null : after.match(next || (numbered && !/^\s*1\s+wall\b/.test(after)) ? /^\s*#?\s*([1-4])\b/ : /^\s*#\s*([1-4])\b/) || (LETTERED.test(t) ? after.match(/^\s*([a-d])\b/) : null) || after.match(/^\s*([1-4])(?!\d)(?=\s*(?:[.,;:)]|$|\(\s*\d|(?:[1-9]|one|two|three|four|both|all)\s|(?:and|needs?|replac\w*|repair\w*|install\w*|fix\w*|scrap\w*|patch\w*|skim\w*|spackl\w*|plaster\w*|prim\w*|paint\w*|wall|ceiling)\b))/) || oneThing(after) || (!said && /^b/.test(room) && !/s$/.test(m[0]) ? after.match(THEN_A_ROOM) : null);
    // "bedrooms 1 and 2", "bedroom #1, #2 and #3", "first and second bedroom": each one is a room of its own
    // ("bedroom 1 and 2 walls" stays that one bedroom and its two walls)
    const row = after.match(/^\s*(?:#\s*)?[1-4](?:\s*,\s*(?:#\s*)?[1-4])*(?:\s*,)?\s+and\s+(?:#\s*)?[1-4]\b/) || after.match(/^\s*#\s*[1-4](?:\s*,?\s*#\s*[1-4])+\b/);
    const each = row && (/s$/.test(m[0]) || !THINGS_IN_IT.test(after.slice(row[0].length))) ? row[0].match(/\d/g) || []
      : (before.slice(-60).match(SOME_OF_THEM)?.[0].match(g(ORDINAL)) || []);
    if (each.length > 1) {
      for (const x of new Set(each.map((v) => ORDER[v] || v))) out.push({ id: `${room}|${x}`, room, n: 1, at, end, ...(row ? { no: end + row[0].length } : {}) });
      continue;
    }
    const name = before.slice(-12).match(ITS_NAME)?.[1] || after.match(/^\s*:?\s*(1st|2nd|3rd|4th)\s+rooms?\b/)?.[1] || own?.[1] || "";
    // ("paint 2 bedroom and living room" is three rooms; "3 kitchen bulbs" and "living room (4) walls" count the bulbs and the walls)
    const n = /s$/.test(m[0]) ? said || num(after.match(/^\s*\(\s*(\d)\s*\)/)?.[1]) || 1 : /^[bh]/.test(room) && ROOM_ALONE.test(after) ? said || 1 : 1;
    out.push({ id: `${room}|${ORDER[name] || name}`, room, n, at, end, ...(own ? { no: end + own[0].length } : {}) });
  }
  return out;
}

// The room a piece of work is in: the one right in front of it ("first
// bedroom 4 walls"), else "in the …" behind it, else the last one named,
// reading on from there. "Kitchen and bathroom ceilings" is both.
const RIGHT_AT = new RegExp(`^(?:[\\s\\d:()]|\\b(?:the|an?|one|two|three|four|both|all|each|entire|whole|full|rooms?|areas?|side|main|new|old|broken|damaged?|missing|loose|cracked|rotted|clogged|replace|repair|install|fix|adjust|remove|${ORDINAL})\\b)*$`);
const IN_THE = new RegExp(`\\b(?:in|inside|of|at|for|from|on|throughout|to)\\s+(?:(?:the|all|both|each|every|one|two|his|her|their|this|a|\\d|${ORDINAL})\\s+)*$`);
const ITS_OWN = new RegExp(`^\\s*(?:'s\\s*)?(?:\\d\\s+)?(?:${THING}|${SURFACE})`);
const NEXT_JOB = new RegExp(`^\\s*(?:'s\\s*)?(?:\\d\\s+)?(?:(?:exhaust|smoke|carbon|monoxide|co2?|light|medicine|closet|entrance|gf(?:c?i|ic)|tri|clothes?)\\s+){0,3}?(?:${ANY_THING.source}|${TRADE})`);
interface Where { spots: Spot[]; same: boolean; tight: boolean; loose?: boolean }   // same sentence · part of the same phrase · a room only named further on
// ("paint the ceiling in the bathroom and bedroom walls": that bathroom goes with its ceiling, not with the walls)
// ("smoke detector missing in hallway, kitchen ceiling peeling": and that hallway with its detector)
const TAKEN = new RegExp(`(?:${THING}|${SURFACE}|\\bgf(?:c?i|ic)s?\\b)(?:\\s+(?:covers?|plates?))?\\s+(?:(?:is|are|was|needs?|missing|broken|busted|damaged?|loose|cracked|leaking|dripping|clogged|defective|inoperable|expired|not\\s+\\w+|to\\s+be\\s+\\w+)\\s+)*(?:in|of|on)\\s+(?:(?:the|his|her|their|${ORDINAL})\\s+)*$`);
const PAINTED = new RegExp(`${TRADE}\\s+(?:(?:the|entire|whole|all|his|her|their|${ORDINAL})\\s+|${ROOM_SRC}\\s*(?:,|and\\b)\\s*(?:and\\s+)?)*$`);     // "paint bathroom, kitchen outlet not working"
const PAINTED_IN = new RegExp(`${TRADE}\\s+(?:in|on|inside|throughout)\\s+(?:(?:the|entire|whole|all|his|her|their|${ORDINAL})\\s+|${ROOM_SRC}\\s*(?:,|and\\b)\\s*(?:and\\s+)?)*$`);      // "peeling paint in living room, bathroom window cracked"
// (what: a thing, a wall or ceiling, or one with words of its own: "scrape plaster paint bathroom, kitchen ceiling peeling")
const groupBack = (t: string, spots: Spot[], i: number, what?: "thing" | "surface" | "worn"): Spot[] => {
  let k = i;
  while (k > 0) {
    const gap = t.slice(past(spots[k - 1]), spots[k].at), lead = t.slice(Math.max(0, spots[k - 1].at - 60), spots[k - 1].at);
    if (!JOINED.test(gap) || TAKEN.test(lead)) break;
    if (what === "thing" && (PAINTED.test(lead) || PAINTED_IN.test(lead))) break;
    if (what && /^\s*,\s*$/.test(gap) && (PAINTED_IN.test(lead) || (what === "worn" && PAINTED.test(lead)))) break;
    k--;
  }
  return spots.slice(k, i + 1);
};
const MORE_ROOMS = new RegExp(`^\\s*(?:(?:areas?|[a-d]|\\(\\s*\\d\\s*\\)|(?:due\\s+to|after|because\\s+of)\\s+(?:(?:a|the)\\s+)?\\w+(?:\\s+damage)?)\\s*)?(?:,|\\+|and\\b|or\\b|plus\\b|then\\b|also\\b|as\\s+well\\s+as\\b)?\\s*(?:(?:and|then|also|plus)\\s+)?(?:(?:the|of|in|entire|whole|full|all|\\d|one|two|three|both|${ORDINAL})\\s+)*$`);
const groupAhead = (t: string, spots: Spot[], i: number, painting?: "painting"): Spot[] => { let k = i; while (k + 1 < spots.length && [JOINED, ...(painting ? [OVER_THINGS, MORE_ROOMS] : [])].some((x) => x.test(t.slice(past(spots[k]), spots[k + 1].at)))) k++; return spots.slice(i, k + 1); };
// "paint the living room, kitchen, closets and bedroom": the closets are one more thing on the list, and the list goes on
const OVER_THINGS = new RegExp(`^\\s*(?:,|and\\b|plus\\b)\\s*(?:(?:and|the|all|of)\\s+)*(?:(?:${THING}|${SURFACE})\\s*(?:,|and\\b|plus\\b)\\s*(?:(?:and|the|all|of|\\d|${ORDINAL})\\s+)*)+$`);
// "the walls in the bedroom and bathroom ceiling": the bathroom has a ceiling of its own there, so the walls are the bedroom's
const NEEDS_PAINT = new RegExp(`^\\s*(?:\\b(?:needs?|needing|requires?|has|must|should|is|to|be|a|new|fresh|coat|of)\\s+)+${TRADE}`);
function roomsAhead(t: string, spots: Spot[], i: number): Spot[] {
  const ahead = groupAhead(t, spots, i), last = ahead[ahead.length - 1];
  if (ahead.length > 1 && /^\s*,/.test(t.slice(past(ahead[ahead.length - 2]), last.at)) && NEEDS_PAINT.test(t.slice(past(last))) && ANY_WORD.test(sentenceOf(t, spots[i].at).words.slice(0, spots[i].at - sentenceOf(t, spots[i].at).from).replace(TRADES, " "))) ahead.pop();
  while (ahead.length > 1 && (ITS_OWN.test(t.slice(past(ahead[ahead.length - 1]))) || (/,/.test(t.slice(past(ahead[ahead.length - 2]), ahead[ahead.length - 1].at)) && NEXT_JOB.test(t.slice(past(ahead[ahead.length - 1])))))) ahead.pop();
  return ahead;
}
function placeOf(t: string, spots: Spot[], a: number, b: number, what?: "thing" | "surface" | "worn"): Where {
  const inside = spots.filter((s) => s.at >= a && s.end <= b);       // "leak under kitchen sink" names its own
  if (inside.length) return { spots: inside, same: true, tight: true };
  const ni = spots.findIndex((s) => s.at >= b), pi = (ni < 0 ? spots.length : ni) - 1;
  const prev = pi >= 0 && spots[pi].end <= a ? spots[pi] : undefined, next = ni >= 0 ? spots[ni] : undefined;
  const before = prev ? t.slice(Math.min(past(prev), a), a) : "", after = next ? t.slice(b, next.at) : "";
  if (prev && before.length < 48 && RIGHT_AT.test(before)) return { spots: groupBack(t, spots, pi, what), same: true, tight: !before.trim() };
  if (next && after.length < 60 && IN_THE.test(after) && !STOP.test(after)) {
    return { spots: roomsAhead(t, spots, ni), same: true, tight: true };
  }
  if (prev && !/[.;]/.test(before)) return { spots: groupBack(t, spots, pi, what), same: true, tight: false };
  if (next && !/[.;]/.test(after)) return { spots: groupAhead(t, spots, ni), same: true, tight: false, loose: true };
  return { spots: prev ? groupBack(t, spots, pi, what) : [], same: false, tight: false };
}

// What is said about a thing: the words around it, up to the next thing. POs
// run their items together with nothing in between ("outlet cover missing
// kitchen cabinet door broken range hood replace"), so what stands between two
// things is shared out: "replace" goes with what follows it, "broken" with
// what it follows when the next thing has words of its own.
const TO_DO = "(?:replac\\w*|install\\w*|repair\\w*|fix(?!tur)\\w*|adjust\\w*|tighten\\w*|provid\\w*|suppl(?:y|ies)|remov\\w*|chang(?:e|ing)|swap\\w*|un\\s*clog\\w*|re\\s*glaz\\w*|caulk\\w*|clean\\w*|insulat\\w*|secur(?:e|ing)|paint\\w*|plaster\\w*|scrap(?:e|ing|ed)|prim(?:e|ing|ed)|patch\\w*|skim\\w*|spackl\\w*|new)";
const WORN_PAINT = "(?:peel\\w*|chip\\w*|flak\\w*|crack\\w*|loose|bubbl\\w*)\\s+paint\\b";
const WRONG = `(?:${WORN_PAINT}|missing|loose|broken|busted|damaged?|crack\\w*|leak\\w*|drip\\w*|peel\\w*|chip\\w*|bubbl\\w*|bulg\\w*|buckl\\w*|flak\\w*|torn|ripp\\w*|curl\\w*|bent|rott\\w*|rust\\w*|clog\\w*|stuck|defective|inoperable|exposed|mold\\w*|mildew\\w*|stain\\w*|holes?|expired|chirp\\w*|beep\\w*|fail\\w*|wrong|needs?|running|not\\s+\\w+|doesn'?t\\s+\\w+|off\\s+(?:the\\s+|its\\s+)?(?:track|hinge)s?)`;
const IS_WRONG = new RegExp(`\\b${WRONG}`), ACTS = g(`\\breplacement\\b|\\b${TO_DO}\\b(?:(?:\\s*(?:,|and\\b|or\\b)\\s*|\\s+)(?!replacement\\b)${TO_DO}\\b)*`), STATES = g(`\\b${WRONG}`), ANY_WORD = new RegExp(`\\b(?:${TO_DO}|${WRONG})\\b`);
// ("hole in bedroom wall", "leak under kitchen sink")
const A_FAULT_FIRST = new RegExp(`^(?:(?:the|a|an|some|large|small|big|minor|water|active|\\d)\\s+)*(?!needs?\\b)${WRONG}\\b`);
// ("Repairs needed:" over "- Front door needs paint": the item says what it needs, so the heading is no repair of that door)
const SAYS_WHAT = new RegExp(`${TRADE}|\\b(?:needs?|requires?|must|should|ha(?:s|ve)\\s+to)\\b`);
const LINK = /,|\b(?:and|then|also|plus)\b/g, ACTS_ON = new RegExp(`\\b${TO_DO}\\b`);
// "scrape, plaster and paint the bathroom", "bathroom: scrape plaster paint": a piece of work of its own, not said of what comes next
const DETS = `(?:\\s+(?:the|entire|whole|full|all|of|in|both|his|her|their|\\d|one|two|three|four|${ORDINAL}))*`;
const TRADE_ROOM = g(`${TRADES.source}${DETS}\\s+${ROOM_SRC}(?:\\s*(?:,|and\\b)\\s*(?:the\\s+)?(?:(?:${ORDINAL})\\s+)?${ROOM_SRC})*\\b(?!\\s*(?:'s\\s*)?(?:\\d\\s+)?(?:${ANY_THING.source}))`);
const ROOM_TRADE = g(`\\b${ROOM_SRC}(?:\\s*\\d)?\\s*:?\\s*(?:(?:needs?|to|be|is|are|has|have|must|should|requires?)\\s+)*${TRADES.source}`);

// what of a room is painted besides its walls and ceiling
const PAINTABLE = "(?:(?:window|door|closet|cabinet|radiator|heat\\w*|steam|hot|cold|water|base|wood\\w*|metal|medicine|linen|kitchen|interior|entrance|front)\\s+){0,3}(?:sills?|ledges?|frames?|jambs?|casings?|trims?|moldings?|baseboards?|pipes?|risers?|radiators?|covers?|railings?|hand\\s*rails?|banisters?|saddles?|doors?|dxxrs?|windows?|cabinets?|closets?|shel(?:f|ves|ving)|vanit(?:y|ies))\\b(?!\\s+(?:guards?|screens?|locks?|glass|blinds?|shades?|tracks?|handles?|knobs?|hinges?|lights?|fixtures?|outlets?|balances?))";
// (", paint window sill", ", replace outlet": the next one on the list, with an order of its own)
const NEXT_ITEM = new RegExp(`^\\s*,\\s*(?:and\\s+)?(?:${ACTS.source})${DETS}\\s+(?:${ROOM_SRC}(?:\\s*\\d)?\\s+)?(?:${SURFACE}|${THING}|${PAINTABLE}|${ANY_THING.source}).*$`), PLASTERS = /plaster|skim|spackl|patch/;
const PAINT_AN_ITEM = new RegExp(`^\\s+(?:(?:the|a|an|his|her|their|all|both|\\d|${ORDINAL})\\s+)*(?:${ROOM_SRC}(?:\\s*#?\\d)?\\s+)?${PAINTABLE}(?=\\s*,)`);
const PLACE_AFTER = new RegExp(`^\\s*(?:(?:in|inside|of|at|on)\\s+(?:the\\s+)?(?:\\w+\\s+)?|(?:${ORDINAL})\\s+)?${ROOM_SRC}\\b`);
type Span = [a: number, b: number];
type Said = (a: number, b: number) => { before: string; after: string; shared: string };
// "replace the faucet, range hood and closet door", "faucet and range hood
// missing": said once, meant for each. Nothing but small words and rooms
// stands between them
const JOINT = new RegExp(`^(?:[\\s,()]|\\b(?:and|or|plus|also|the|a|an|old|both|all|his|her|their|one|two|three|four|\\d{1,2}|${ORDINAL})\\b|\\b${ROOM_SRC}\\b)+$`);
const FOR_ALL = g(`\\b(?:${TO_DO}|missing|broken|busted|damaged|defective|inoperable|not\\s+working|stick(?:s|ing|y)?|stuck|squeak\\w*|(?:not|n't)\\s+(?:open|shut|lock|close|latch)\\w*|hard\\s+to\\s+(?:open|close|lock))\\b`);
const TRADE_LAST = new RegExp(`${TRADE}\\s*$`), ONLY_SMALL = new RegExp(`^(?:\\s|\\b(?:the|a|an|both|all|new|old|\\d|one|two|three|${ORDINAL})\\b|\\b${ROOM_SRC}\\b)*$`);
// where the words between two things stop being the first one's, and where they start being the second one's
function shareOut(gap: string, verbFirst: boolean, nextHasOwn: boolean): [stop: number, start: number] {
  const n = gap.length, states = [...gap.matchAll(STATES)], hidden = states.filter((m) => /paint$/.test(m[0]));
  const act = [...gap.matchAll(ACTS)].filter((m) => !hidden.some((h) => (m.index as number) >= (h.index as number) && (m.index as number) < (h.index as number) + h[0].length)).pop();
  const links = [...gap.matchAll(LINK)];
  if (act) {
    const at = act.index as number, before = gap.slice(0, at), link = links.filter((m) => (m.index as number) < at).pop();
    // ("ceiling scrape plaster paint, replace toilet": the last of them is said of what follows)
    const last = act[0].match(/^(.*\S)\s*(,|\band\b)\s*((?:un\s|re\s)?\w+)$/);
    if (last && !verbFirst && !A_TRADE.test(last[3]) && (last[2] === "," || TRADE_LAST.test(last[1])) && ONLY_SMALL.test(gap.slice(at + act[0].length))) return [at + last[1].length, at + act[0].length - last[3].length];
    if (verbFirst) return [at, at];
    if (link && ONLY_SMALL.test(before.slice((link.index as number) + link[0].length))) return [at, at];      // "…, replace the hood"
    if (nextHasOwn) return [n, n];
    return IS_WRONG.test(before) ? [at, at] : [n, 0];
  }
  if (!states.length) return [n, 0];
  if (nextHasOwn) return [n, n];
  const last = states[states.length - 1].index as number, link = links.filter((m) => (m.index as number) < last).pop();
  if (link) return [link.index as number, link.index as number];
  return states.length > 1 ? [last, last] : verbFirst ? [0, 0] : [n, 0];
}
function wordsOf(t: string, spans: Span[]): Said {
  const merge = (list: Span[]): Span[] => {
    const out: Span[] = [];
    for (const [a, b] of [...list].sort((x, y) => x[0] - y[0] || y[1] - x[1])) { const last = out[out.length - 1]; if (last && a < last[1]) last[1] = Math.max(last[1], b); else out.push([a, b]); }
    return out;
  };
  const at = (re: RegExp): Span[] => [...t.matchAll(re)].map((m) => [m.index as number, (m.index as number) + m[0].length]);
  const things = merge([...spans, ...at(g(THING)), ...at(g(SURFACE))]);
  // "bathroom scrape and paint radiator" is the radiator's paint; "bathroom scrape plaster paint closet: replace shelf" the bathroom's
  const own = at(ROOM_TRADE).filter(([a, b]) => { const m = things.find((x) => x[0] >= b), said = (x: string): string => (PLASTERS.test(t.slice(a, b)) ? x : x.replace(NEXT_ITEM, " ")); return !m || /[a-z.;,]/.test(t.slice(b, m[0]).replace(/\b(?:the|and|a|all|of)\b/g, "")) || ANY_WORD.test(t.slice(m[0], m[1])) || ANY_WORD.test(said(t.slice(m[1]).split(/[.;]/)[0])); });
  const marks = merge([...things, ...at(TRADE_ROOM), ...own]);
  const bounds = marks.map(([a]) => { const from = Math.max(t.lastIndexOf(".", a - 1), t.lastIndexOf(";", a - 1)) + 1, to = t.slice(a).search(/[.;]/); return [from, to < 0 ? t.length : a + to] as Span; });
  const before: string[] = [], after: string[] = [];
  const words = (i: number): string => (i + 1 < marks.length && marks[i + 1][0] < bounds[i][1] ? t.slice(marks[i][1], marks[i + 1][0]) : t.slice(marks[i][1], Math.max(marks[i][1], bounds[i][1])));
  const has = (i: number, verbFirst: boolean): boolean => {
    if (ANY_WORD.test(t.slice(marks[i][0], marks[i][1]))) return true;
    const w = words(i), next = i + 1 < marks.length && marks[i + 1][0] < bounds[i][1];
    if (next && !/[a-z]/.test(w)) return !(/^\s*$/.test(w) && A_ROOM.test(t.slice(...marks[i + 1])) && A_TRADE.test(t.slice(...marks[i + 1]))) && has(i + 1, verbFirst);
    return next && verbFirst ? IS_WRONG.test(w) : ANY_WORD.test(w);
  };
  marks.forEach(([a, b], i) => {
    const [from, to] = bounds[i], first = i === 0 || marks[i - 1][1] <= from, last = i === marks.length - 1 || marks[i + 1][0] >= to;
    if (first) before[i] = t.slice(from, a);
    if (last) { after[i] = t.slice(b, Math.max(b, to)); return; }
    let start = i; while (start > 0 && marks[start - 1][1] > from) start--;
    const verb = t.slice(from, to).search(ANY_WORD), verbFirst = verb >= 0 && from + verb <= marks[start][0];
    const gap = t.slice(b, marks[i + 1][0]), [stop, begin] = shareOut(gap, verbFirst, has(i + 1, verbFirst));
    after[i] = gap.slice(0, stop); before[i + 1] = gap.slice(begin);
  });
  const forAll = (w: string): string => (w.match(FOR_ALL) || []).join(" "), shared = marks.map(() => "");
  for (let i = 0; i < marks.length; i++) {
    let j = i;
    const joint = (k: number): boolean => { const gap = k + 1 < marks.length && marks[k + 1][0] < bounds[k][1] ? t.slice(marks[k][1], marks[k + 1][0]) : ""; return /,|\b(?:and|or|plus|also)\b/.test(gap) && JOINT.test(gap); };
    while (joint(j)) j++;
    if (j === i) continue;
    // (a room to be painted is one of the list too: "scrape plaster paint bedroom and radiator")
    const verb = forAll(before[i] + (A_TRADE.test(t.slice(...marks[i])) ? ` ${t.slice(...marks[i])}` : "")), state = /\band\b/.test(t.slice(marks[j - 1][1], marks[j][0])) ? forAll(after[j]) : "";
    for (let k = i; k <= j; k++) shared[k] = `${k > i ? verb : ""} ${k < j ? state : ""}`.trim();
    i = j;
  }
  return (a, b) => {
    const i = marks.findIndex((m) => a < m[1] && b >= m[0] && (a > m[0] || b > m[0] || a === b));
    if (i < 0) {      // not a thing of its own (the mold in "mold on the bathroom ceiling"): the words up to the things around it
      const s = sentenceOf(t, a), next = marks.find((m) => m[0] >= b), prev = marks.filter((m) => m[1] <= a).pop();
      return { before: t.slice(Math.max(s.from, prev ? prev[1] : 0, a - 60), a), after: t.slice(b, Math.min(next ? next[0] : t.length, b + 90)).split(/[.;]/)[0], shared: "" };
    }
    const tail = (t.slice(b, marks[i][1]) + after[i]).slice(0, 90), skip = tail.match(PLACE_AFTER)?.[0].length || 0, end = tail.slice(skip).search(A_ROOM);
    return { before: (before[i] + t.slice(marks[i][0], a)).slice(-60), after: end < 0 ? tail : tail.slice(0, skip + end), shared: shared[i] };
  };
}
// how many: a number right in front, never an apartment's or a floor's
const COUNT = /(?:^|[^\w#\u2024])\(?(\d{1,2}|two|three|four|five|six|both)\)?\s*(?:x\s+)?(?:(?:of|the|new|old|more|broken|damaged|cracked|missing|small|large|interior|bath\w*|bed\w*|kitchens?|living\w*|dining|hall\w*|room|closets?|cabinets?|smoke|full|sliding|bi\s*fold|folding|mirrored|wood\w*|metal|steel|hollow|solid|core|white|combo|carbon|monoxide|exhaust|light|window|radiator|steam|heat\w*|hot|water|base|wall|ceiling|upper|lower|overhead|loose|bent|torn|same)\s+){0,4}$/;
const NOT_COUNT = /(?:#|\b(?:no|apt|apartment|unit|floor|fl|level|bldg|building|suite|room|item|section|stair(?:way|case|well)?|line|step|phase|lot|case))[\s:#(]*$/;
const A_SIZE = /\b\d\s*(?:bed\s*rooms?|br|bdrms?)\s*(?:\d\s*ba(?:th)?s?(?:\s*rooms?)?\s*)?(?:apt|apartment|unit)\s*$/;      // "paint 1 bedroom apt 3 closet doors": no apartment 3
const OUT_OF = /(?:^|[^\w#])(\d{1,2}|one|two|three|four|five|six)\s+(?:out\s+)?of\s+(?:the\s+|his\s+|her\s+|their\s+)?$/;     // "1 of 2 closet doors missing"
const countOf = (t: string, spots: Spot[], a: number, b: number): number => {
  const before = t.slice(Math.max(0, a - 60, ...spots.map((s) => (s.no && s.no <= a ? s.no : 0))), a), m = before.match(COUNT);
  const lead = m ? before.slice(0, before.length - m[0].length + 1) : "";
  if (m && (!NOT_COUNT.test(lead) || A_SIZE.test(lead))) return Math.min(20, num(lead.match(OUT_OF)?.[1] || m[1]));
  return Math.min(20, num(t.slice(b, b + 22).match(/^\s*(?:(?:broken|damaged|missing|cracked|loose)\s+)?(?:x|qty|\()\s*(\d{1,2})\b/)?.[1])
    || num(t.slice(b, b + 40).match(/^\s*(?:in|on|at)\s+(?:the\s+)?(?!bed|br\b|bdrm)\w+\s*\(\s*(\d{1,2})\s*\)/)?.[1])
    || num(t.slice(b, b + 40).match(/^\s*(?:(?:is|are|missing|loose|broken)\s+)*(?:in|on|for|at)\s+(?:the\s+|all\s+)?(\d{1,2}|two|three|four|five|six|both)\s+(?:(?:\w+\s+)?windows?|rooms)\b/)?.[1])
    || num(t.slice(a, b).match(/\s(\d{1,2}|two|three|four|five|six|both)\s+(?!prong)(?:[a-z]+\s+){0,2}[a-z]+$/)?.[1]));
};

// ---- how many walls ----
// Every wall is billed at its own price, so a number is the walls' only where it can be nothing else: "4 walls", "(4) walls", "4 bedroom
// walls", "walls x 4". A date, an apartment, the number of a list or of the bedrooms, feet and coats are none of theirs, and then the PO
// doesn't say how many (n: 0). every: "all the walls", or "all 4", of each room. doubt: there are two ways to read it
const OF_A_WALL = /^(?:x|of|the|new|old|bare|broken|damaged|crack(?:ed|ing)|peel(?:ed|ing)|chipp(?:ed|ing)|bubbl(?:ed|ing)|flak(?:ed|ing)|stained|dirty|mold[ys]?|water|wet|bad|small|large|big|long|short|full|whole|entire|separate|different|interior|inside|inner|side|main|painted|plastered|bed|bath|bedroom|bathroom|kitchen|livingroom|diningroom|familyroom|dining|living|family|room|hall|hallway|foyer|corridor|master|bdrm|br)$/;
const A_ROOM_THERE = /^(?:bed|bath|bedroom|bathroom|kitchen|livingroom|diningroom|familyroom|dining|living|family|room|hall|hallway|foyer|corridor|bdrm|br)$/;
const HOW_MANY = /^(?:\d{1,2}x?|one|two|three|four|five|six|both)$/;
const BEFORE_A_COUNT = /^(?:[,;:()]|on|in|of|and|or|plus|with|has|have|had|is|are|to|for|at|the|all|about|only|just|other|more|following|needs?|requires?|required|total|hqs|hsq|nspire|inspection|failures?|fail(?:ed|s)?|repair(?:s|ed)?|fix|patch|(?:re)?paint(?:ing)?|plaster(?:ing)?|scrap(?:e|ing)|prim(?:e|ing)|skim|sand|spackle|wash|clean|cover|peeling|chipping|cracked|damaged|work|do|also|then|please|finish|treat|walls?|ceilings?|bedrooms?|bathrooms?|kitchen|livingroom|diningroom|hall|hallway|foyer)$/;
const NOT_A_COUNT = /^(?:nos?|numbers?|apts?|apartments?|units?|floors?|fl|levels?|bldgs?|buildings?|suite|rooms?|rm|items?|sections?|stair\w*|lines?|steps?|phase|lots?|cases?|blocks?|jan\w*|feb\w*|mar|march|apr\w*|may|june?|july?|aug\w*|sept?\w*|oct\w*|nov\w*|dec\w*|viol\w*|wo|po|orders?|tickets?|req\w*|ref\w*|id|insp|sect?|flrs?|deficienc\w*|defects?|findings?|locations?|notes?|ext|box|exhibit|attachment|visit|attempt|jobs?|tasks?|priority|class|code|days?|dated?|weeks?|pages?|pg|photos?|pics?|pictures?|towers?|sites?|projects?|streets?|st|avenue|ave|road|rd|pact|boulevard|blvd)$/;
const NOT_WALLS = "(?!\\d)(?!\\s*(?:x\\b|'|\"|%|\\/|\u2024|sq|sf\\b|square|ft\\b|feet|foot|inch|yds?\\b|yard|lf\\b|linear|coats?|gal|hours?|hrs?\\b|days?|in\\b(?!\\s+(?:(?:the|each|both|all)\\s+)*(?:bed|bath|kitchen|living|dining|hall))))";
const AFTER_A_WALL = new RegExp(`^\\s*[,:]?\\s*(?:x|qty|quantity)\\s*[:.]?\\s*(\\d{1,2})${NOT_WALLS}|^\\s*(\\d{1,2})\\s?x\\b(?!\\s*\\d)|^\\s*:?\\s*\\(\\s*(?:(?:x|qty|all)\\s*)?(\\d{1,2}|two|three|four|five|six)\\s*(?:x|ea|each|total|walls?)?\\s*\\)|^\\s*,?\\s*all\\s+([2-4]|two|three|four)\\b${NOT_WALLS}|^\\s*(?:in|on|at)\\s+(?:the\\s+)?(?!bed|br\\b|bdrm)\\w+\\s*\\(\\s*(\\d{1,2})\\s*\\)`);
const THEN_A_COUNT = /^\s*:\s*([2-9]|1[0-2])(?=\s*(?:$|[.,;]|(?:peel|crack|damag|chip|bubbl|flak|need|scrap|plaster|paint|prim)))/;
const wallCount = (t: string, spots: Spot[], a: number, b: number): { n: number; every: boolean; doubt: boolean } => {
  const from = Math.max(sentenceOf(t, a).from, a - 90, ...spots.map((s) => (s.no && s.no <= a ? s.no : 0)));
  const words = [...t.slice(from, a).matchAll(/[a-z0-9']+|[^\sa-z0-9']/g)].map((m) => ({ w: m[0], at: from + (m.index as number) })), word = (k: number): string => words[k]?.w || "";
  let i = words.length - 1, room = false;
  while (OF_A_WALL.test(word(i))) { room = room || A_ROOM_THERE.test(word(i)); i--; }
  if (/^(?:all|every|each)$/.test(word(i))) return { n: 0, every: true, doubt: word(i) !== "all" };
  // ("3) bedroom walls" is the third thing on a list, "(3) bedroom walls" is three)
  const inside = word(i) === ")" && word(i - 2) === "(";
  if (inside) i--;
  if (HOW_MANY.test(word(i))) {
    let n = num(word(i)), k = inside ? i - 2 : i - 1;
    if (/^[a-z]/.test(word(k)) && num(word(k)) === n) k--;            // "four (4) walls"
    const some = t.slice(from, words[Math.max(0, k + 1)].at).match(OUT_OF);      // "3 of 4 walls"
    if (some) { n = num(some[1]); k = words.findIndex((x) => x.at >= from + (some.index as number) + some[0].search(/[a-z0-9]/)) - 1; }
    const lead = word(k), its = !lead || BEFORE_A_COUNT.test(lead) || (!room && /^[a-z]/.test(lead) && !NOT_A_COUNT.test(lead));
    // ("3 bedroom wall peeling": bedroom 3's, or three of them)
    if (its && n > 1 && room && t.slice(a, b) === "wall") return { n: 0, every: false, doubt: true };
    // (nobody has fourteen walls in a room: that is some other number)
    if (its && n > 0) return n > 12 ? { n: 0, every: false, doubt: true } : { n, every: lead === "all", doubt: room && word(i) === "both" };
  }
  const after = t.slice(b, b + 40), m = after.match(AFTER_A_WALL) || (t.slice(a, b) === "walls" ? after.match(THEN_A_COUNT) : null);
  const said = m ? num(m.slice(1).find(Boolean)) : 0;
  return { n: said > 12 ? 0 : said, every: false, doubt: said > 12 };
};
const APIECE = /\b(?:each|apiece|every|per\s+(?:bed|bath)?\s*room)\b|\bboth\s+(?:the\s+|of\s+)*(?:\w+\s+)?(?:bed|bath)\s*rooms\b/;
// ("4 walls in bedroom and living room, 2 coats each": the coats)
const OF_A_COAT = /\bcoats?\b[^.;,]{0,40}?\b(?:each|apiece|every)\b(?!\s*(?:bed|bath)?\s*rooms?\b)|\b(?:each|every)\s+coat\b|\b(?:each|every)(?:\s+walls?)?\s+(?:with|needs|gets|takes|requires|to\s+get|to\s+have)\s+(?:(?:a|one|two|three|\d)\s+)?(?:[a-z]+\s+)?coats?\b/g;

// ---- how many buildings, how many hours ----
// The building's hallway and its stair hall landing are one price for the building, however many floors, halls or landings the PO
// names. Only another building makes it more: "2 buildings", "both buildings", "buildings 2 and 3", "building 2 and building 3"
// (which: the ones it calls by their number, so two rows about one building are one, and two rows about two buildings are two)
const BLDG_NAMED = /\b(?:building|bldg)(s?)\s*(?:(?:#|nos?\b|numbers?\b)\s*)*(\d{1,2}|[a-h])(?![\w\u2024])/g;
const BLDG_NEXT = /^\s*(?:(,\s*and\b|,|and\b|plus\b)|(through|to)\b)\s*(?:#\s*)?(\d{1,2}|[a-h])(?![\w\u2024])(?!\s*(?:x\b|sq|sf\b|ft\b|feet\b|coats?|floors?|levels?|flights?|stor(?:y|ies)|stair|steps?|landings?|doors?|windows?|walls?|ceilings?|rooms?|bed|bath|kitchens?|closets?|apartments?|apts?|units?|radiators?|lights?|fixtures?|buildings|bldgs|hours?|hrs?|days?|fls?\b|flrs?\b))/;
// ("building 5, 1, 2 and 3 floor", "building 3, 4 and 5th floor": the floors of one building)
const ITS_FLOORS = /^(?:\s*(?:,\s*and\b|,|and\b|plus\b|through\b|to\b)\s*\d{1,2}(?:st|nd|rd|th)?)*\s*(?:floors?|levels?|fls?|flrs?)\b/;
// How many buildings is believed only from words about painting halls and nothing else: "replace door closers in 3 buildings" beside the
// hallway, or "building 4 lobby", says nothing of how many hallways are painted, and that is for a person to look at
const HALL_WORD = /^(?:\d+(?:st|nd|rd|th)?|and|plus|then|(?:re)?paint(?:s|ed|ing)?|prim(?:e|er|ed|ing)|coats?|the|an?|all|both|each|every|entire|whole|separate|different|residential|apartment|in|on|at|of|for|to|per|from|through|throughout|inside|with|is|are|be|needs?|needed|please|also|total|only|one|two|three|four|five|six|first|second|third|fourth|fifth|sixth|top|ground|public|common|interior|areas?|buildings?|bldgs?|nos?|numbers?|halls?|hallways?|corridors?|ways?|landings?|stairs?|stairhalls?|floors?|fls?|flrs?|levels?|stor(?:y|ies)|walls?|ceilings?|trims?|white|gr[ae]y|beige|colou?r|gloss|semigloss|semi|satin|flat|eggshell|finish|x|b?[a-h])$/;
const justHalls = (sentence: string): boolean => sentence.split(/[^a-z\d]+/).every((w) => !w || HALL_WORD.test(w));
const BLDG_COUNT = /(?:^|[^\w#\u2024])(?:(one|1|1st|first|last)\s+(?:out\s+)?of\s+(?:the\s+)?)?(\d{1,2}|two|three|four|five|six|both)\s+(?:(?:separate|different|whole|entire|residential|apartment)\s+)*(?:buildings|bldgs)\b/g;
const A_FLOOR_LIST = /(?:\bbetween|(?:^|[^\d\s])\s*\b(?:floors?|levels?)|\b(?:floors?|levels?)\s+\d[\d\s,]*(?:,|and|through|to))\s*$/;
// (a building that is only where the water came from, or what the paint is to match, is not painted)
const NOT_THAT_ONE = /\b(?:from|by|near|behind|beside|opposite|like|match\w*|same|as|except\w*|excluding|not|leading|next|across|between|other|than)\b/;
const AND_THAT_ONE = /^(?:[\s,:()]|\b(?:and|plus|also|then|in|on|at|of|for|the|all|both|public|common|halls?|hallways?|corridors?|landings?|stair\w*|walls?|ceilings?|(?:re)?paint(?:ed|ing)?|floors?|levels?|\d{1,2}(?:st|nd|rd|th)?|first|second|third|fourth|fifth|sixth|top|ground)\b)*$/;
const buildingsIn = (sentence: string): { n: number; which: string[] } => {
  const got = countedIn(sentence);
  return got.n > 1 && (!justHalls(sentence) || (/\blandings?\b/.test(sentence) && (sentence.match(/\b(?:building|bldg)\b/g) || []).length > 1)) ? { n: 1, which: [] } : got;
};
const countedIn = (sentence: string): { n: number; which: string[] } => {
  const which = new Set<string>();
  let end = -1;
  for (const m of sentence.matchAll(BLDG_NAMED)) {
    const at = m.index as number;
    if (at < end) continue;
    const gap = sentence.slice(Math.max(end, 0), at), lead = gap.split(/,|\band\b/).pop() || "";
    if (which.size ? !AND_THAT_ONE.test(gap) : NOT_THAT_ONE.test(lead)) { end = at + m[0].length; continue; }
    const ids = [m[2]], letters = /[a-h]/.test(m[2]);
    end = at + m[0].length;
    for (let next = sentence.slice(end).match(BLDG_NEXT); next && /[a-h]/.test(next[3]) === letters; next = sentence.slice(end).match(BLDG_NEXT)) {
      // ("hallway in building 2 and 3 more": one building by its number, and 3 of something)
      if (!m[1] && (letters || !/^\s*(?:$|[.,;:()]|and\b|(?:halls?|hallways?|corridors?)\b)/.test(sentence.slice(end + next[0].length)))) break;
      const rest = sentence.slice(end + next[0].length);
      if ((!m[1] && ITS_FLOORS.test(rest)) || (/^\s*,/.test(next[0]) ? /^\s*(?:halls|hall\s*ways|corridors)\b/ : /^\s*(?:halls?|hall\s*ways?|corridors?)\s+(?:doors?|windows?|walls?|ceilings?|lights?)\b/).test(rest)) break;
      const from = Number(ids[ids.length - 1]), to = Number(next[3]);
      if (next[2] && !letters && to > from && to - from < 20) for (let i = from + 1; i < to; i++) ids.push(String(i));
      ids.push(next[3]);
      end += next[0].length;
    }
    for (const id of ids) which.add(`b${letters ? id : Number(id)}`);
  }
  if (which.size) return { n: which.size, which: [...which] };
  const many = [...sentence.matchAll(BLDG_COUNT)].filter((m) => !A_FLOOR_LIST.test(sentence.slice(0, m.index as number + m[0].search(/[\w]/)))).map((m) => (m[1] ? 1 : num(m[2])));
  return { n: many.length ? Math.min(20, Math.max(...many)) : 1, which: [] };
};
// "electrician for 3 hours", "electrician (3 hrs)", "electrician to check outlets, 3 hours", "3 hours of electrician": only the hours said
// right by it, never a deadline ("within 24 hours", "4 hour response") or how long something has been out ("no power for 3 hours")
const SO_MANY_HOURS = "(\\d{1,2}(?:\\u2024\\d{1,2})?|one|two|three|four|five|six)\\s*(?:man\\s*)?(?:hours?|hrs?)\\b(?!\\s*(?:notice|respon\\w*|from|away|ago|late\\w*|window|call|service|after|before|since|delay\\w*|without|no|with\\s+no|not))";
const HOURS_AFTER = new RegExp(`^(?:[\\s,:(]|\\b(?:is|are|needed|required|requested|for|about|approx|approximately|total|of|up|to|minimum|min|maximum|max|x|labor|work|time|the|at|in(?!\\s+(?:about\\s+)?\\d)|(?:(?:bed|bath|living|dining|laundry)\\s*rooms?|kitchens?|hallways?|basement|lobby|apartment|apt|unit)(?:\\s+\\d(?=\\s*[,:(]|\\s+\\d))?)\\b)*${SO_MANY_HOURS}`);
const HOURS_AT_END = new RegExp(`^[^.;,(]{0,60}[,(]\\s*(?:(?:for|about|approx|approximately|total|of|up|to|minimum|min|maximum|max)\\s+)*${SO_MANY_HOURS}\\s*(?:(?:of|labor|work|time|total|minimum|min|maximum|max|only)\\s*)*(?:[.;,)]|$)`);
const HOURS_BEFORE = new RegExp(`(?:^|[.;,(]|\\b(?:provide|supply|need|needs|needed|require|requires|send|and|with)\\b)\\s*(?:(?:about|approx|approximately|up|to|a|total|of|minimum|min)\\s+)*${SO_MANY_HOURS}\\s*\\)?\\s*(?:(?:of|an?|licensed|master|by|the)\\s+)*$`);
const NOT_ITS_HOURS = /\b(?:within|response|respond|notice|no|not|out|without|since|last|past|every|per|call|open|wait\w*|timers?|rated)\b/;
const NO_WORK_TIME = /^\s*(?:(?:emergency|advanced?|written|prior|arrival|access|power|electric(?:al)?|service|planned|tenant|time|in|of|the)\s+){0,3}(?:notice|notification|access|appointments?|appt|window|respon\w*|emergency|outage|shut\s*(?:down|off)|time\s*frame|advance|prior|ahead|arriv\w*|turn\s*around|deadline|delay\w*)\b/;
const AFTER_A_POINT = /^\.\s*(?:(?:emergency|advanced?|written|arrival|time)\s+)?(?:notice|notification|window(?!s?\s+[a-z])|respon\w*|time\s*frame|frame|outage|advance)\b/;
const hoursOf = (t: string, a: number, b: number): { n: number; at: Span } | null => {
  const { from, words } = sentenceOf(t, a), before = words.slice(0, a - from), after = words.slice(b - from);
  const m = after.match(HOURS_AFTER), far = m ? null : after.match(HOURS_AT_END), late = far && !NOT_ITS_HOURS.test(far[0]) ? far : null, early = m || late ? null : before.match(HOURS_BEFORE);
  const found = m || late || early, n = found ? parseFloat(pointed(found[1])) || num(found[1]) : 0;
  if (!found || !n || n > 40 || n === 24) return null;       // ("24 hours" is how soon, or all day)
  // ("8 hour access", "4 hr. notice", "3 hours prior to inspection": when, and not how long they work)
  const next = early ? "" : t.slice(b + found[0].replace(/[.;,)]$/, "").length, b + found[0].length + 60);
  if (NO_WORK_TIME.test(next) || (/\bhrs?[.]?$/.test(found[0]) && AFTER_A_POINT.test(next))) return null;
  // ("electrician to fix outlet and replace front door, 3 hours": the hours are at the end, and the door is still to be read)
  const cut = late ? Math.max(0, late[0].replace(/[.;,)]$/, "").search(/[,(][^,(]*$/)) : 0;
  const at = early ? from + (early.index as number) : b + cut;
  return { n, at: [at, at + found[0].length - cut] };
};
// "window guards missing 2 in living room and 1 in bedroom", "interior doors, 2 bedrooms 1 bathroom"
const A_ROOMS = "(?:the )?(?:\\w+ )?(?:bedroom|bathroom|livingroom|kitchen|hallway)s?\\b(?: \\d\\b(?! in\\b))?";
const IN_EACH = new RegExp(`^(?: (?:is|are|missing|loose|broken|needed|needs?|replaced?))*[,:]? ?((?:(?:,|and)? ?(?:and )?\\d{1,2} in ${A_ROOMS}){2,}|(?:(?:,|and)? ?(?:and )?\\d ${A_ROOMS}){2,})`);
const inEach = (after: string): number => (after.match(IN_EACH)?.[1].match(/\d{1,2}(?= (?:in )?(?:the )?(?:\w+ )?(?:bed|bath|living|kitchen|hall))/g) || []).reduce((s, x) => s + Number(x), 0);

// "2 closet doors in bedroom 1 and bedroom 2" is two doors, not two in each
const EACH = /\b(?:each|apiece|per\s+room|every)\b/;
const share = (n: number, among: number, i: number): number => Math.floor(n / among) + (i < n % among ? 1 : 0);
// "replace 2 closet doors in bedroom and 1 in hallway": the hallway's own number
const perRoom = (t: string, among: Spot[], n: number): number[] => {
  const own = among.map((x, i) => (i ? num(t.slice(past(among[i - 1]), x.at).match(/\b(\d{1,2}|one|two|three|four)\s+(?:in|on|at|for)\s+(?:the\s+)?$/)?.[1]) : 0)), open = own.filter((x) => !x).length;
  let i = 0;
  return own.map((x) => x || share(n, open, i++));
};

// words that look like a line on the sheet and are something else: spoken
// for, so no line takes them, and left for the reader in lib/priceBook.ts
const LAST_WAS_FRONT = /\b(?:front|entrance|entry|apartment|apt|main|unit)\s*(?:entrance\s*|entry\s*)?doors?\b(?:(?!\bdoors?\b)[^])*$/;
const FRONT_DOOR = /\b(?:front|entrance|entry|apartment|apt|main|unit|building|lobby|basement|exit|steel|metal|exterior|outside|roof|vestibule|stairwell|boiler)\s*(?:room\s*|entrance\s*|entry\s*)?doors?\b/g;
const ELSEWHERE = [FRONT_DOOR, CLOSET_DOOR, CABINET_DOOR,
  /\b(?:shower|oven|stove|refrigerator|fridge|dishwasher|medicine\s*cabinet|screen|storm|glass|sliding|garage|elevator|compactor|mail\s*box|terrace|balcony|trap|access|pantry|linen)\s*doors?\b/g,
  /\bvanit(?:y|ies)\s+(?:(?:has|is|a|the|its|missing|broken|loose)\s+)*doors?\b/g,
  /\bdoors?\s*(?:hardware|handles?|knobs?|locks?|closers?|chimes?|bells?|hinges?|strik\w*|frames?|jambs?|sweeps?|saddles?|stops?|stoppers?|peep\w*|viewers?|buzzers?|bars?|trims?|casings?|guides?|tracks?|levers?|way)\b/g,
  /\b(?:tub|bathtub|shower|toilet|utility|slop|laundry)\s*(?:sink\s*)?(?:faucets?|valves?|handles?|knobs?|fixtures?)\b/g,
  /\bmedicine\s*cabinets?\b|\b(?:file|filing|electric\w*|meter|hose|fire)\s*cabinets?\b/g,
  /\b(?:wall|ceiling|tub|bathtub|shower|roof|back\s*splash)\s*tiles?\b|\btiles?\s*(?:walls?|ceiling|around|behind|surround)\b/g,
  /\b(?:wall|ceiling)s?\s*(?:outlets?|sockets?|mount\w*|plates?|cabinets?|units?|lights?|lighting|lamps?|fixtures?|fans?|vents?|paper|heaters?|phones?|hooks?|ac|a\s*c)\b/g,
  /\b(?:kitchen|range|stove|box|window|ceiling)\s*(?:exhaust\s*)?(?:fans?|vents?)\b/g,
];
// The hinges of a bedroom's or a closet's door, the tiles of a wall or a ceiling: a row
// under them that says only "Hinges" or "Tiles" is those again, never the front door's or the floor's
const INNER_HINGE = /\b(?:closets?|cabinets?|vanity|interior|bedrooms?|bathrooms?|livingrooms?|kitchens?|refrigerators?)\b[^.;,]{0,30}\bhinges?\b|\bhinges?\s+(?:on|of|for|to|from)\s+(?:the\s+)?(?:\w+\s+)?(?:closet|cabinet|vanity|interior|bedroom|bathroom|livingroom|kitchen|refrigerator)\b/;
const OUTER_HINGE = /\b(?:front|entrance|entry|apartment|apt|main|lobby|basement|exit|unit)\s+(?:entrance\s+|entry\s+)?(?:doors?\s+)?(?:\w+\s+){0,3}hinges?\b/;
const UP_TILE = /\b(?:wall|ceiling|tub|bathtub|shower|roof|back\s*splash)\s*tiles?\b|\btiles?\s*(?:walls?|ceiling|around|behind|surround)\b/;
const elsewhereIn = (t: string): Set<string> => new Set([...(INNER_HINGE.test(t) && !OUTER_HINGE.test(t) ? ["hinge"] : []), ...(UP_TILE.test(t) && !/\bfloor/.test(t) ? ["tile"] : [])]);
const PAINT_ONLY = /\bpaint(?:ing)?\s+(?:(?:the|all|both|\d)\s+)*$/;
const HANGS = new RegExp(`${THING}\\s+(?:\\w+\\s+)?(?:in|on|off|at|from|of|to|into|through)\\s+(?:(?:the|a|his|her|${ORDINAL})\\s+)*(?:${ROOM_SRC}\\s+)?$`);
const hangsOn = (t: string, a: number, said: Said): boolean => {
  const lead = t.slice(Math.max(0, a - 80), a), m = lead.match(HANGS), { before } = said(a, a);
  return (!!m && !NEAR.test(lead.slice(0, m.index)))
    || (/\b(?:on|off|from|to|against|into|through|along)\s+(?:the\s+|a\s+|that\s+)?$/.test(before) && !WORN.test(before) && !A_TRADE.test(before));
};
const placedBy = (x: string): Room | "" => (/\b(?:bathtub|tub|toilet|shower)s?\b/.test(x) ? "bath" : /\b(?:stove|oven|refrigerator|fridge|counter|countertop)s?\b/.test(x) ? "kitchen" : "");
const WANTED = either(NEW, FIX, BAD);
const ASKED = /\b(?:replac\w*|install\w*|new|provid\w*|suppl(?:y|ied|ies)|chang(?:e|ed|ing)|swap\w*)\b/;       // a new one, said outright
// "new paint", "cracked paint": said of the paint, not of the thing under it
const PAINTWORK = new RegExp(`\\b(?:new|fresh|missing|damaged?|crack\\w*|loose|chang\\w*|repair\\w*|fix\\w*)\\s+(?:coats?\\s+of\\s+)?${TRADE}`, "g");
// wording typed in Settings is already plain words turned into a pattern; one that can't be used is skipped
const typed = (words: string): RegExp => { try { return new RegExp(words, "gi"); } catch { return /$^/g; } };

// "on the front door", "attached to the entrance door"
export const ON_THE = /\b(?:on|onto|off|from|for|at|(?:attach\w*|install\w*|add\w*|secur\w*|fasten\w*|screw\w*)\s+(?:\w+\s+){0,3}to)\s+(?:(?:the|a|an|his|her|their|tenant'?s?|existing|front|entrance|entry|apartment|apt|main|unit)\s+)*$/i;
const DOORS = new Set(PARTNER_SHEET.filter((p) => isInsideDoor(p.key) && p.key !== "hqs_kitchen_cabinet_parts").map((p) => p.key));
// "Bathroom door peeling", "closet shelf stained": the list only has a new one, and nobody asked for that.
// (a cabinet's price is for repairing it too)
const ONLY_NEW = new Set([...DOORS].filter((k) => k !== "hqs_kitchen_cabinet_door").concat("hqs_closet_shelf", "hqs_hall_closet_shelf")), WORN_LOOK = /\b(?:peel|chip|flak|bubbl|stain|fad)\w*/g, OFF_ITS = /\boff\s+(?:(?:of|the|its|their)\s+)*(?:hinge|track)/;

// ---- what the rest of the PO tells ----
// A PO says its work more than once, and the short row under the description
// leaves out the room: "Door replacement" under "Bedroom door is broken" is
// that bedroom's door, "Wall repair" under "Bedroom: hole in wall" that wall.
const KIN: [name: string, keys: RegExp][] = [["gfi", /_gfi/], ["closet door", /closet_door$/], ["closet shelf", /closet_(?:shelf|rod)/], ["tile", /_tile/], ["faucet", /_faucet/], ["caulk", /_caulk$/],
  ["floor", /_floor$/], ["door", /^(?:fb_interior_door|hqs_(?:bath|bed)_door)$/], ["cabinet", /^(?:fb_cabinet|hqs_bath_sink_cabinet)$/], ["tri wing", /window_screw$/], ["window", /_window(?:_pane)?$/]];
export const kinOf = (key: string): string => KIN.find(([, keys]) => keys.test(key))?.[0] || key;
interface Named { bare: Set<string>; rooms: Map<string, Spot[]>; carried: Map<string, Spot[]>; doors: { p: PriceItem; spots: Spot[]; a?: number; b?: number; n?: number }[]; sinks: { p: PriceItem; spots: Spot[] }[]; spots: Spot[]; front?: boolean; elsewhere?: boolean; other: Set<string> }     // the rooms a text names for each thing, the doors inside the apartment and the sink cabinets (bare: what it names with no room, before it comes to one)
interface About { dining?: boolean; bare?: Set<string>; carried?: Map<string, Spot[]>; front?: boolean; elsewhere?: boolean; other?: Set<string>; seen: Map<string, Spot[]>; others: Map<string, Spot[]>; doors: Named["doors"]; sinks: Named["doors"]; only?: Spot; under?: Spot; paint?: boolean; thing?: boolean }     // dining: the PO names a living room and a dining room, each by itself. under: the room the PO is headed with. elsewhere: a door of something else is named too, a cabinet's or a stove's. paint: "Paint" stands on a line of its own. thing: what is peeling is a thing in the room, a window sill or a pipe
const NOTHING: About = { seen: new Map(), others: new Map(), doors: [], sinks: [] };
const together = (list: Named[]): Map<string, Spot[]> => {
  const out = new Map<string, Spot[]>();
  for (const { rooms } of list) for (const [k, ss] of rooms) for (const x of ss) { const had = getOr(out, k, () => [] as Spot[]); if (!had.some((y) => y.id === x.id)) had.push(x); }
  return out;
};
// the one room a PO is about, when it names only one
const onlyRoom = (list: Named[]): Spot | undefined => {
  const all = list.flatMap((n) => n.spots), ids = [...new Set(all.map((x) => x.id))], named = ids.filter((id) => !id.endsWith("|") || !ids.some((o) => o !== id && o.startsWith(id)));
  return named.length === 1 ? all.find((x) => x.id === named[0]) : undefined;
};
// "HQS Inspection Failure Bathroom" over the row "Door replacement": the heading is where all of it is
const ROOM_HEADING = new RegExp(`^(?:[^a-z]|\\b(?:pre|hqs|hsq|nspire|inspection|failures?|failed|repairs?|items?|work|the|in|${ORDINAL})\\b|\\b${ROOM_SRC}\\b)+$`);
const headed = (texts: string[]): Spot | undefined => { const t = texts.map(tidy).find((x) => A_ROOM.test(x) && ROOM_HEADING.test(x)), at = t ? spotsIn(t) : []; return at.length === 1 ? at[0] : undefined; };
// a place in the building and nothing else
const PLACE_ONLY = /^(?:[^a-z]|\b(?:bldgs?|buildings?|both|stair\w*|halls?|hallways?|corridors?|landings?|lobby|vestibule|basement|roof|floors?|levels?|\d+(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|top|ground|public|common|areas?|the|on|of|in|at|and|to)\b)+$/;
const PAINT_ITS = new RegExp(`\\bpaint(?:ing)?\\s+(?:(?:the|all|both|\\d|and|or|,)\\s*|${SURFACE}\\s*)+(?:in|on|of|at|throughout|along)\\s+(?:(?:\\b(?:the|all|both|each|every|public|buildings?|bldgs?|common|on|of|levels?|floors?|\\d{1,2}(?:st|nd|rd|th)?|top|ground|and|first|second|third|fourth|master|back|rear|front|left|right|middle|small|big|large)\\b|,)\\s*)*$`);
const PAINT_HALLS_AND = new RegExp(`\\bpaint(?:ing)?\\s+(?:(?:the|all|both|every|public|buildings?|bldgs?|common|\\d|two|three|four|five|six)\\s+)*${A_HALL}\\s*(?:,|and\\b)\\s*(?:and\\s+)?(?:(?:the|all|both|every)\\s+)*$`);
const PAINT_THE = new RegExp(`${TRADE}\\s+(?:(?:in|the|entire|whole|all|both|his|her|their|\\d|one|two|three|four|${ORDINAL})\\s+)*$`);
const roomsFor = (about: About, kin: string, where: Where, t: string, spots: Spot[], at: number): Spot[] => {
  // (an exhaust fan is the bathroom's as soon as that is the one room the PO is about)
  if (!where.spots.length) return about.seen.get(kin) || about.carried?.get(kin) || (about.only && (kin === "hqs_bath_fan" ? about.only.room === "bath" : !spots.length && !about.bare?.has(kin)) ? [about.only] : []);
  // a room only carried over from the row before gives way to the one the PO names for this very thing
  const others = where.same ? undefined : about.others.get(kin);
  if (others && !others.some((o) => where.spots.some((x) => x.id === o.id))) return others;
  // "paint living room, kitchen and hallway. Replace closet rod": any of those closets, not the hallway's because it came last
  if (!/^closet/.test(kin) || where.tight) return where.spots;
  const group = groupBack(t, spots, spots.indexOf(where.spots[where.spots.length - 1]));
  return group.length > 1 && (!where.same || (where.spots[0].end <= at && PAINT_THE.test(t.slice(0, group[0].at)))) ? [] : where.spots;
};

// ---- the things on the sheet a text names ----
// (off: the line is switched off in Settings. Its work waits for a person and
// never moves on to another line: "cabinet door" to "cabinet", a closer to be
// adjusted to a new closer. again: the same door as elsewhere on the PO. of: the
// door inside the apartment whose knob or hinges these are)
// ns: how many in each of its rooms, when the PO's one number is for rooms that have lines of their own
// which: the buildings it is in, by their number
interface Hit { p: PriceItem | null; a: number; b: number; spots: Spot[]; n: number; which?: string[]; ns?: number[]; tight: boolean; each?: boolean; feet?: Span; off?: boolean; paint?: boolean; again?: boolean; asked?: boolean; ask?: boolean; carried?: boolean; of?: { p: PriceItem; spots: Spot[] } }
const FEET = /(\d[\d,]*(?:\u2024\d+)?)\s*(?:sq\s*(?:ft|feet)|sf|sqft|square\s*(?:ft|feet|foot))\b/g;
// "plaster 100 sq ft bathroom wall and replace 40 sq ft of floor tiles": each
// number belongs to the work it stands nearest to
const feetOf = (t: string, a: number, b: number, rivals: Span[]): { n: number; at: Span } | null => {
  const { from, words } = sentenceOf(t, a), far = ([x, y]: Span, p: number, q: number) => (p >= y ? p - y : x >= q ? x - q : 0);
  const all = [...words.matchAll(FEET)].map((m) => ({ n: parseFloat(pointed(m[1]).replace(/,/g, "")) || 0, at: [from + (m.index as number), from + (m.index as number) + m[0].length] as Span }));
  const mine = all.filter(({ at }) => !rivals.some(([x, y]) => (y <= a || x >= b) && x >= from && x < from + words.length && far([x, y], ...at) < far([a, b], ...at)));
  return mine.sort((x, y) => far([a, b], ...x.at) - far([a, b], ...y.at))[0] || null;
};
const DOOR_OF = /\b(?:cabinet|vanity|closet|pantry|stove|oven|microwave|refrigerator|fridge|freezer|dishwasher|washer|dryer|shower|tub|mail\s*box|screen|storm)\s+$/;      // whose door it is, when it is no room's
// how many doors inside the apartment the PO names, each room with its own
const doorsNamed = (about: About): number => {
  const per = new Map<string, number>();
  for (const d of about.doors) for (const x of d.spots.length ? d.spots : [{ id: "", n: 1 }]) per.set(`${d.p.key} ${x.id}`, Math.max(per.get(`${d.p.key} ${x.id}`) || 0, x.n, d.spots.length < 2 ? d.n || 0 : 0));
  return [...per.values()].reduce((s, n) => s + n, 0);
};
const OFF_LINES = new WeakMap<PriceItem[], PriceItem[]>();
const switchedOff = (book: PriceItem[]): PriceItem[] => getOr(OFF_LINES, book, () => {
  const has = new Set(book.map((p) => p.key)), kinds = new Set(book.map((p) => p.when));
  return PARTNER_SHEET.filter((p) => !has.has(p.key) && (!p.when || kinds.has(p.when)));
});
// work that is what it says, whatever is painted beside it
const ITSELF = /clog|caulk|glaz|insulat|clean|saniti|disinfect|leak|expos|bare|remov|adjust|replac|install|repair|missing|wrong|batter|electrician|need/;
function thingsIn(t: string, spots: Spot[], book: PriceItem[], said: Said, about: About, named: Named): Hit[] {
  const spokenFor = (re: RegExp): Hit[] => [...t.matchAll(re)].filter((m) => m[0].trim())
    .map((m) => ({ p: null, a: m.index as number, b: (m.index as number) + m[0].length, spots: [], n: 0, tight: false }));
  const hits: Hit[] = ELSEWHERE.flatMap(spokenFor);
  const look = (p: PriceItem, re: RegExp, rule?: Rule, off = false) => {
    // (what else the square feet could be of)
    const rivals = (a: number): Span[] => [...t.matchAll(g(SURFACE)), ...t.matchAll(g(TRADE)), ...t.matchAll(g(ROCK.source)), ...[...t.matchAll(re)].filter((x) => x.index !== a)].map((x) => [x.index as number, (x.index as number) + x[0].length]);
    for (const m of t.matchAll(re)) {
      if (!m[0].trim()) continue;
      const a = m.index as number, b = a + m[0].length, lead = t.slice(Math.max(0, a - 80), a);
      const where = placeOf(t, spots, a, b, "thing"), w0 = said(a, b), w = /\b(?:leak|drip)\w*/.test(w0.after) && !/\b(?:both|all|each)\b/.test(w0.after) && !ANY_WORD.test(w0.before) ? { ...w0, shared: "" } : w0, words = `${w.before}|${m[0]}|${w.after}`;
      const sentence = sentenceOf(t, a).words;
      let mine = where.spots, among = mine;
      if (rule) {
        const fitting = DOORS.has(p.key) && (HARDWARE_ON.test(lead) || (HARDWARE_ON_ALL.test(lead) && !ANY_WORD.test(`${/\bdoors?\b/.test(w.before) ? "" : w.before.replace(HARDWARE_ON_ALL, "")} ${w.after}`)));
        const by = lead.match(DONE_BY);
        if (by) { hits.push({ p: null, a: a - (lead.length - (by.index as number)), b, spots: [], n: 0, tight: false, off: true }); continue; }
        if (NEAR.test(lead) || WIRES_IN.test(lead) || THROUGH.test(lead) || fitting) { if (THROUGH.test(lead) || fitting) hits.push({ p: null, a, b, spots: [], n: 0, tight: false }); continue; }
        if (DOORS.has(p.key) && (ITS_PART.test(t.slice(b, b + 40)) || (ONLY_A_PART.test(t.slice(b, b + 80)) && !ASKED_NEW.test(lead)))) {
          const its = where.same ? mine.filter((s) => rule.rooms?.includes(s.room)) : [], known = its.length > 0 || (!rule.here && !(where.same && mine.length) && !!rule.rooms?.includes(""));
          hits.push({ p: null, a, b, spots: [], n: 0, tight: false, ...(known && !off ? { of: { p, spots: its } } : {}) }); continue;
        }
        if (rule.rooms) {
          if (!where.spots.length && spots.length) named.bare.add(kinOf(p.key));
          mine = !rule.here ? roomsFor(about, kinOf(p.key), where, t, spots, a) : where.same ? mine : about.seen.get("door") || (about.under && spots.every((x) => x.room === about.under?.room) ? [about.under] : []);
          // no room said: a tub is in the bathroom and a stove is in the kitchen
          // ("replace kitchen faucet. Caulk bathtub": that one too, though the PO was in the kitchen)
          const so = `${t.slice(Math.max(0, a - 30), a).split(/[.;,]|\band\b/).pop()}${m[0]}${t.slice(b, b + 30).split(/[.;,]|\band\b/)[0]}`;
          if (!rule.here && !where.tight && !A_ROOM.test(so) && placedBy(so)) mine = [];
          const hint = mine.length || rule.here ? "" : placedBy(so) || placedBy(sentence);
          const fits = mine.filter((s) => rule.rooms?.includes(s.room));
          if (mine.length ? !fits.length : !rule.rooms.includes(hint)) continue;
          among = mine; mine = fits;
        }
        const partOf = hits.some((h) => !h.p && h.a <= a && h.b >= b && h.b - h.a > b - a);       // the "door" in "closet door"
        if (!where.same && where.spots.length && mine.length && !partOf && !rule.here) named.carried.set(kinOf(p.key), mine);
        if (where.loose && mine.length > 1 && A_TRADE.test(t.slice(b, mine[0].at))) mine = among = rule.rooms ? mine.slice(0, 1) : [];
        if (where.same && mine.length && !partOf) named.rooms.set(kinOf(p.key), [...(named.rooms.get(kinOf(p.key)) || []), ...mine]);
        if (isInsideDoor(p.key) && !off && !partOf) named.doors.push({ p, spots: mine, a, b, n: countOf(t, spots, a, b) });
        if (p.key === "hqs_bath_sink_cabinet" && !off) named.sinks.push({ p, spots: mine });
        const asWell = DOORS.has(p.key) ? t.slice(b, b + 60).split(/[.;,]|\band\b/)[0] : "";        // what is said of a door runs on past its lock: "bedroom door will not lock"
        // ("paint walls and ceiling of 3rd floor hallway")
        const alone = !!rule.place && ((!!about.paint && PLACE_ONLY.test(sentence)) || ((PAINT_ITS.test(lead) || PAINT_HALLS_AND.test(lead)) && !rule.unless?.test(sentence)));
        if (rule.then?.test(t.slice(b).split(/[.;]/)[0]) && !off) { hits.push({ p: null, a, b, spots: [], n: 0, tight: false, again: true }); continue; }
        if ((rule.needs && !rule.needs.test(words) && !rule.needs.test(w.shared) && !alone) || rule.unless?.test(`${words} ${w.shared} ${asWell}`)) { if (asWell) hits.push({ p: null, a, b, spots: [], n: 0, tight: false }); continue; }
        // "paint the closet doors", "bathroom door peeling paint": painting, not a new door
        const around = `${w.before}|${w.after}`;
        if (!rule.paint && A_TRADE.test(around + w.shared) && !ITSELF.test(m[0]) && !WANTED.test(around.replace(PAINTWORK, " "))) {
          const sf = p.unit === "SF" ? feetOf(t, a, b, rivals(a)) : null;
          hits.push({ p: null, a, b, spots: [], n: 0, tight: false, ...(sf ? { feet: sf.at } : {}) }); continue;
        }
        if (!rule.paint && DOORS.has(p.key) && PAINT_ROOM_AND.test(lead) && !ANY_WORD.test(w.after)) { hits.push({ p: null, a, b, spots: [], n: 0, tight: false }); continue; }
        const looks = `${around} ${w.shared} ${asWell}`;
        if (p.key === "hqs_living_window" && /\b(?:peel|flak|bubbl)\w*|\bpaint/.test(looks) && !/\b(?:crack\w*|broken|loose|missing)\b/.test(looks.replace(/\b(?:loose|crack\w*)\s+paint/g, " "))) { hits.push({ p: null, a, b, spots: [], n: 0, tight: false }); continue; }
        if (ONLY_NEW.has(p.key) && looks.search(WORN_LOOK) >= 0 && !ANY_WORD.test(looks.replace(WORN_LOOK, " ")) && !OFF_ITS.test(t.slice(b, b + 60).split(/[.;]/)[0])) { hits.push({ p: null, a, b, spots: [], n: 0, tight: false }); continue; }
      }
      if (off) { hits.push({ p: null, a, b, spots: mine, n: 0, tight: where.tight, off, paint: rule?.paint }); continue; }
      const sf = p.unit === "SF" ? feetOf(t, a, b, rivals(a)) : null;
      if (where.loose && mine.length > 1 && A_TRADE.test(t.slice(b, mine[0].at))) mine = among = rule?.rooms ? mine.slice(0, 1) : [];
      // (a building's own hallway is counted by the building, and an electrician by the hour: never by the halls, the floors or the rooms)
      const whole = byTheBuilding(p.key) ? buildingsIn(sentence) : null, hours = p.unit === "HOUR" ? hoursOf(t, a, b) : null, so = whole || p.unit === "HOUR";
      const each = rule && !rule.rooms && p.unit !== "SF" && !so ? inEach(t.slice(b, b + 120)) : 0;
      if (each) mine = among = [];
      const all = so ? whole?.n || hours?.n || 1 : each || countOf(t, spots, a, b);
      // ("Replace 3 doors" after 2 bathroom doors and the kitchen's: the third is the kitchen's)
      const count = rule?.here && !where.same && all > 1 && (about.front || about.elsewhere) ? Math.max(1, Math.min(all, doorsNamed(about))) : all;
      const n = p.unit === "SF" ? sf?.n || 1 : so ? all : rule?.once ? 1 : count > 1 ? count : mine.length === 1 && where.tight && !/(?:^|[^\w#])(?:1|one|a|an)\s+(?:\w+\s+){0,2}$/.test(lead) ? mine[0].n : 1;
      const ns = p.unit !== "SF" && !so && !rule?.once && count > 1 && among.length > 1 && !EACH.test(sentence) ? perRoom(t, among, count) : undefined;
      hits.push({ p, a, b, spots: mine, n, ...(whole?.which.length ? { which: whole.which } : {}), ...(ns ? { ns: mine.map((x) => ns[among.indexOf(x)]) } : {}), tight: where.tight, ...(!where.same && !ns ? { carried: true } : {}), each: p.unit !== "SF" && (rule?.once || count < 2 || EACH.test(sentence)), asked: ASKED.test(p.key === "hqs_detector_battery" ? `${w.before} ${m[0]}` : /^hqs_kitchen_cabinet_/.test(p.key) && /,\s*$/.test(lead) && IS_WRONG.test(w.after) ? words : `${w.shared} ${words}`), ...(sf || hours ? { feet: (sf || hours)?.at } : {}) });
    }
  };
  for (const p of book) {
    const rule = p.sheet ? RULES.get(p.key) : undefined;
    if (rule) look(p, rule.words, rule);
    if (rule?.also) look(p, rule.also, { ...rule, rooms: undefined, here: false });
    if (p.sheet && p.extra) look(p, typed(p.extra));
  }
  for (const p of switchedOff(book)) {
    const rule = RULES.get(p.key);
    if (rule) look(p, rule.words, rule, true);
    if (rule?.also) look(p, rule.also, { ...rule, rooms: undefined, here: false }, true);
  }
  // a door and no more, on a PO that names one inside the apartment: that one again, never the apartment's own
  const inside = [...new Set(about.doors.map((d) => d.p.key))];
  const wider = (a: number, b: number): boolean => hits.some((h) => h.a <= a && h.b >= b && h.b - h.a > b - a);
  // ("closet door knob broken" over the row "replace door": that closet's, as long as these words name no other door)
  const doorWords = [...t.matchAll(/\bdoors?\b/g)].map((m) => ({ a: m.index as number, b: (m.index as number) + m[0].length }));
  const itsDoor = hits.find((h) => h.of)?.of, byItsKnob = !!itsDoor && isInsideDoor(itsDoor.p.key) && !named.doors.length && !named.front && doorWords.every((m) => wider(m.a, m.b));
  // a door besides the ones that are counted here: a cabinet's, a stove's, the kitchen's, one that only needs its hinges
  // ("closet door handle missing. Replace 2 doors" names one door, "bedroom door broken, closet door hinges broken" two)
  named.elsewhere = !byItsKnob && doorWords.some((m) => {
    const its = placeOf(t, spots, m.a, m.b, "thing"), of = hits.filter((h) => h.of && h.a <= m.a && h.b >= m.b).sort((x, y) => (y.b - y.a) - (x.b - x.a))[0]?.of;
    if (of) return [...named.doors, ...about.doors].some((d) => d.p.key !== of.p.key || (d.spots.length > 0 && of.spots.length > 0 && !d.spots.some((x) => of.spots.some((y) => y.id === x.id))));
    return !named.doors.some((d) => (d.a ?? -1) <= m.a && (d.b ?? -1) >= m.b) && (DOOR_OF.test(t.slice(0, m.a)) || (its.same && its.spots.length > 0) || (wider(m.a, m.b) && !ITS_PART.test(t.slice(m.b, m.b + 40))));      // ("door knobs" alone are nobody's in particular)
  });
  // ("Replace 2 doors" is only two of the door that was named when the PO names no other that could be the second one)
  const another = !!about.front || !!named.front || !!about.elsewhere || named.elsewhere;
  // "Bedroom ceiling peeling. Door missing": the bedroom's, or the apartment's? A person says so, and it never goes out as the apartment's
  if (!inside.length && !about.front && !named.front) for (const m of t.matchAll(/\bdoors?\b/g)) {
    const a = m.index as number, b = a + m[0].length, where = placeOf(t, spots, a, b, "thing");
    if (wider(a, b) || (where.same && where.spots.length)) continue;
    if (where.spots.length) named.carried.set("door", where.spots); else if (spots.length || !about.carried?.get("door")) continue;
    hits.push({ p: null, a, b, spots: [], n: 0, tight: false, ask: true });
  }
  if (!spots.length && about.other) for (const [noun, re] of [["hinge", /\b(?:doors?\s+)?hinges?\b/g], ["tile", /\btiles?\b/g]] as const) if (about.other.has(noun) && !(noun === "tile" ? /\bfloor/ : OUTER_HINGE).test(t))
    for (const m of t.matchAll(re)) hits.push({ p: null, a: m.index as number, b: (m.index as number) + m[0].length, spots: [], n: 0, tight: false, again: true, off: true });
  if (inside.length) for (const m of t.matchAll(/\bdoors?\b/g)) {
    const a = m.index as number, b = a + m[0].length, where = placeOf(t, spots, a, b, "thing"), w = said(a, b);
    if (where.same && where.spots.length) continue;
    // ("closet door chipped, paint door": painted, whichever it is)
    if (A_TRADE.test(`${w.before} ${w.after}`) && !ANY_WORD.test(`${w.before} ${w.after}`.replace(LOOKS_ONLY, " ").replace(TRADES, " ").replace(NEEDS, " "))) { hits.push({ p: null, a, b, spots: [], n: 0, tight: false, again: true }); continue; }
    // (this very text names the closet door as well: this one is another, left for a person)
    // ("closet doors broken in 2 bedrooms, replace doors": those are the closets' again. "Door missing. Closet door missing" are two)
    const there = (d: Named["doors"][number]): boolean => d.spots.some((x) => where.spots.some((y) => y.id === x.id)), only = ACTS_ON.test(`${w.before} ${w.after}`) && !IS_WRONG.test(`${w.before} ${w.after}`);
    if (where.spots.length && named.doors.some((d) => (/closet|cabinet/.test(d.p.key) ? !(only && there(d) && (d.a ?? a) < a) : d.spots.length > 0 && !there(d))) && ANY_WORD.test(`${w.before} ${w.after}`)) { hits.push({ p: null, a, b, spots: [], n: 0, tight: false, ask: true }); continue; }
    const { p, spots: one } = about.doors[0], sure = inside.length === 1 && !RULES.get(p.key)?.unless?.test(`${w.before}|${m[0]}|${w.after}`);
    // ("Replace 3 doors" after the bathroom's and the 2 bedroom doors is those three, each room with its own.
    // After one closet door "Replace 2 doors" is two of that, unless the PO names another door that could be the second one)
    const count = countOf(t, spots, a, b), many = count > 1 || /s$/.test(m[0]), per = new Map<string, { x: Spot; n: number }>();
    for (const d of about.doors) if (many && d.p.key === p.key) for (const x of d.spots) per.set(x.id, { x, n: Math.max(per.get(x.id)?.n || 0, x.n, d.spots.length === 1 ? d.n || 0 : 0) });
    const at = per.size ? [...per.values()].map((e) => e.x) : one, ns = at.map((x) => per.get(x.id)?.n || 1), had = ns.length ? ns.reduce((s, x) => s + x, 0) : many ? Math.max(1, ...about.doors.map((d) => d.n || 1)) : 1;
    const oneDoor = new Set(about.doors.flatMap((d) => (d.spots.length ? d.spots.map((x) => x.id) : [""]))).size < 2 && !another, more = oneDoor ? Math.max(0, count - had) : 0;
    if (ns.length) ns[0] += more;
    hits.push({ p: sure ? p : null, a, b, spots: at, n: had + more, ...(ns.length ? { ns } : {}), tight: false, each: had + more < 2, again: true });
  }
  // "closet door broken replace door", "refrigerator door broken need new door": the door just named, said again
  for (const m of t.matchAll(/\bdoors?\b/g)) {
    const a = m.index as number, b = a + m[0].length, w = said(a, b), own = `${w.before} ${w.after}`;
    // ("front door hinges broken, replace door": that new door is the apartment's, and the reader after this one has it)
    const named2 = (h: Hit): boolean => !!h.of || (h.b - h.a > 5 && /\bdoors?$/.test(t.slice(h.a, h.b)) && !new RegExp(`^(?:${FRONT_DOOR.source})$`).test(t.slice(h.a, h.b)));
    if (wider(a, b) || !ASKED.test(own) || /\b(?:missing|broken|busted|damaged?|crack\w*|loose|holes?|rott\w*|bent|defective|off)\b/.test(own) || placeOf(t, spots, a, b, "thing").tight) continue;
    const before = hits.filter((h) => h.b <= a && (h.p ? DOORS.has(h.p.key) : named2(h))), last = before.filter((h) => h.p), front = Math.max(-1, ...[...t.slice(0, a).matchAll(FRONT_DOOR)].map((x) => x.index as number));
    if (front > Math.max(-1, ...before.map((h) => h.a))) continue;
    // ("first bedroom replace door, second bedroom replace door": a room of its own in front of it makes it another one)
    const since = Math.max(...before.map((h) => h.b));
    if (!before.length || spots.some((s) => s.at >= since && s.end <= a && !/\b(?:in|of|at|on)\s+(?:(?:the|his|her|their)\s+)*$/.test(t.slice(0, s.at)))) continue;
    named.doors = named.doors.filter((d) => d.a !== a);
    const at = new Set(before.map((h) => h.a)), one = last.length === 1 && at.size === 1 ? last[0] : undefined, count = countOf(t, spots, a, b), whose = at.size === 1 ? before.find((h) => h.of)?.of : undefined;
    // ("closet door hinges broken, replace door": the closet's)
    if (!one && whose) { named.doors.push({ ...whose, a }); hits.push({ p: whose.p, a, b, spots: whose.spots, n: Math.max(1, count), tight: false, each: count < 2, again: true, asked: true }); continue; }
    hits.push(one ? { ...one, a, b, n: another ? one.n : Math.max(one.n, count), each: one.each && count < 2, ns: undefined, tight: false, again: true } : { p: null, a, b, spots: [], n: 0, tight: false, again: true });
  }
  if (byItsKnob && itsDoor && !named.doors.length) named.doors.push({ ...itsDoor, a: -1 });
  if (about.sinks.length) for (const m of t.matchAll(/\bcabinets?\b(?!\s*(?:doors?|drawers?|pulls?|knobs?|handles?|hinges?|shel\w*))/g)) {
    const a = m.index as number, b = a + m[0].length, where = placeOf(t, spots, a, b, "thing");
    if (!/\b(?:kitchen|base|wall|upper|lower|top|bottom|sink|medicine)\s*$/.test(t.slice(0, a)) && !(where.same && where.spots.length)) hits.push({ ...about.sinks[0], a, b, n: 1, tight: false, each: true, again: true });
  }
  // the longest wording wins the words; on a tie the line for this one room
  // beats the line for any room, and one that is priced beats one that isn't. A line item they wrote themselves in
  // Settings beats them all, and the other reader prices it.
  const wide = (h: Hit) => (h.again ? 0 : h.p ? RULES.get(h.p.key)?.rooms?.length || 8 : 9);
  hits.sort((x, y) => (y.b - y.a) - (x.b - x.a) || wide(x) - wide(y));
  // (their own "cabinet" in "kitchen cabinet door" has the whole of it: what is left over is never the kitchen's door)
  const kept: Hit[] = book.filter((p) => p.key.startsWith("own:")).flatMap((p) => spokenFor(typed(p.words))).map((k) => {
    const all = hits.find((h) => h.a <= k.a && h.b >= k.b);      // (the longest one: they are in that order)
    return all ? { ...k, a: all.a, b: all.b } : k;
  });
  for (const h of hits) {
    // ("kitchen and bathroom faucets", "bedroom and bathroom doors" are one word for two lines; "closet door" is never also a bedroom's door)
    const door = !!h.again || (!!h.p && !!RULES.get(h.p.key)?.here);
    if (!kept.some((k) => h.a < k.b && k.a < h.b && ((door && (h.a !== k.a || h.b !== k.b)) || !k.p || !h.p || !k.spots.length || !h.spots.length || k.spots.some((s) => h.spots.includes(s))))) kept.push(h);
  }
  return kept;
}

// "living room scrape plaster paint, paint bathroom": a trade said over again, right in front of a room, is the next job
interface Run { 0: string; index: number }
const A_ROOM_NEXT = new RegExp(`^\\s*(?:(?:the|all|both|his|her|their|entire|whole|in|\\d|one|two|three|four|${ORDINAL})\\s+)*${ROOM_SRC}\\b`);
const runsIn = (t: string): Run[] => [...t.matchAll(TRADES)].flatMap((m) => {
  const at = m.index as number, words = [...m[0].matchAll(g(TRADE))], stem = (w: string): string => w.replace(/^re\s*/, "").slice(0, 4);
  const i = words.findIndex((w, k) => k > 0 && words.slice(0, k).some((x) => stem(x[0]) === stem(w[0])) && /,|\band\b/.test(m[0].slice((words[k - 1].index as number) + words[k - 1][0].length, w.index)));
  if (i < 0 || !A_ROOM_NEXT.test(t.slice(at + m[0].length))) return [{ 0: m[0], index: at }];
  const cut = words[i].index as number, end = (words[i - 1].index as number) + words[i - 1][0].length;
  return [{ 0: m[0].slice(0, end), index: at }, { 0: m[0].slice(cut), index: at + cut }];
});

const BESIDE_AFTER = new RegExp(`^\\s*(?:,|and\\b)\\s*(?:and\\s+)?(?:(?:the|all|both|\\d|${ORDINAL})\\s+)*(?:(?:${ROOM_SRC}\\s+)?${SURFACE}|${ROOM_SRC}\\s*(?:$|[,.;]|and\\b))`), BESIDE_BEFORE = new RegExp(`(?:${SURFACE}|\\b${ROOM_SRC})\\s*(?:,|and\\b)\\s*(?:and\\s+)?(?:the\\s+)?(?:${ROOM_SRC}\\s+)?$`);
const WITH_IT = /^(?:[\s,:]|\b(?:needs?|to|be|is|are|must|should|has|have|and|then|also|replac\w*|install\w*|new|it)\b)*/;
const TRADE_FIRST = new RegExp(`^${TRADES.source}`);
const WITH_ROOM = new RegExp(`^(?:\\s*(?:the|all|both|entire|whole|in|of|his|her|their|\\d|one|two|three|four|${ORDINAL})\\b)*\\s*(?:${ROOM_SRC}\\b|${SURFACE}|\\b(?:apartment|apt|unit)\\b)`);

const AND_THE = "\\s*(?:(?:,|and\\b|or\\b|plus\\b)\\s*)?(?:(?:the|all|both|\\d|one|two|three|four)\\s+)*";
const MORE_OF_IT = new RegExp(`^(?:${AND_THE}${SURFACE})+`), FIRST_OF_IT = new RegExp(`(?:${SURFACE}${AND_THE})+$`);
// "walls and ceiling in the bedroom", "kitchen wall and ceiling": both are that one room's
function surfaceIn(t: string, spots: Spot[], a: number, b: number): Where {
  const end = b + (t.slice(b).match(MORE_OF_IT)?.[0].length || 0), start = (t.slice(0, a).match(FIRST_OF_IT)?.index ?? a);
  const next = spots.find((s) => s.at >= end), prev = [...spots].reverse().find((s) => s.end <= start);
  const ahead = !!next && /^\s*(?:in|inside|of|on|at)\s+(?:(?:the|both|his|her|their)\s+)*$/.test(t.slice(end, next.at));
  // ("ceiling in bathroom damaged ceiling in kitchen peeling": the second one says its own room)
  if (ahead && next && !/^(?:[\s:]|the\b)*$/.test(prev ? t.slice(Math.min(past(prev), start), start) : ".")) return { spots: roomsAhead(t, spots, spots.indexOf(next)), same: true, tight: true };
  return placeOf(t, spots, start < a && !ahead && prev && RIGHT_AT.test(t.slice(Math.min(past(prev), start), start)) ? start : a, end, WORN_NEXT.test(t.slice(end)) ? "worn" : "surface");
}

const WORN_NEXT = /^\s*(?:(?:is|are|has|have|needs?|to|be|with)\s+)*(?:bubbl|chip|crack|damag|peel|hole|buckl|bulg|mold|mildew|leak|drip|water|stain|flak|scrap|plaster|paint|prim|repair|patch)/;
const HOLE_IN = /\bholes?\s+(?:in|on|through)\s+(?:the\s+)?(?:\w+\s+)?$/;
// a leak that is over, or only what did the damage
const DRY = /\b(?:after|from|by|due\s+to|because\s+of|caused\s+by|no|old|past|previous|fixed)\s+(?:\w+\s+){0,2}leaks?\b|\b(?:no\s+longer|not|isn'?t|stopped|was|were|been)\s+(?:\w+\s+)?(?:leaking|dripping)\b|\bleaks?\s+(?:damaged?\b|(?:(?:is|was|were|has|have|been|now|already)\s+)*(?:repaired|fixed|stopped|resolved|corrected|sealed|done)\b)/g;

// ---- one text: its things, and on an HQS job its walls, ceilings and rooms ----
// (how: "said", the PO gives the number of walls. "unsure", it gives one that can be read two ways, or "all the walls". "many", it says
// "walls" and no number, and that is two at the least. "each": "paint each wall")
interface Walls { n: number; how?: "said" | "unsure" | "many" | "each" }
const SURER = ["", "many", "each", "unsure", "said"];
// (a guess never raises a number the PO gives: "2 walls peeling. Paint all damaged walls" is those 2, and "bedroom wall peeling. Paint each wall" that one)
const moreWalls = (a: Walls | undefined, b: Walls): Walls => {
  const said = [a, b].map((w) => w?.how === "said"), each = [a, b].map((w) => w?.how === "each");
  const w = !a ? b : said[0] !== said[1] ? (said[1] ? b : a) : each[0] !== each[1] ? { n: (each[1] ? a : b).n, how: "unsure" as const } : b.n > a.n || (b.n === a.n && SURER.indexOf(b.how || "") > SURER.indexOf(a.how || "")) ? b : a;
  return { n: w.n, how: w.how };
};
interface Entry { n: number; wall?: Walls & { key: string }; ceiling?: string; leak?: string; whole?: boolean; full?: boolean; said?: number[] }   // said: the sentences that name its walls or ceiling
const TWO_DETECTORS = "hqs_detector_battery hqs_detector", DINING = "living|dining", BOTH_IN_ONE = /\b(?:(?:living|lr|l)\s*(?:r(?:oo)?ms?\s*)?(?:(?:\/|,|-|&|\+|and\b|plus\b|the\b|in\b)\s*)*(?:dining|dr|d)\s*r(?:oo)?ms?|(?:dining|dr|d)[^\S\n]*(?:(?:r(?:oo)?ms?|areas?)[^\S\n]*)?(?:(?:\/|,|-|&|\+|and\b|plus\b|the\b|in\b)[^\S\n]*)*(?:living|lr|l)[^\S\n]*r(?:oo)?ms?)\b/i;
interface OneText { asked: Set<string>; two: Set<string>; mends: boolean; counts: Map<string, Map<string, number>>; rooms: Map<string, Entry>; rest: string; flat: boolean; named: Named; wet: number; wetIn: Map<string, number>; dry: Map<string, number>; painted: boolean; place: boolean; left: Left[]; beside: Set<string>; t: string; trim: Trim[]; wetIds: Map<string, number>; rocks: Rock[]; dabs: Dab[] | null }
// new sheet rock, or popcorn that comes off: the rooms it is in, and what of them it is on
interface Rock { spots: Spot[]; on: ("wall" | "ceiling")[] }
const OFF = "off";
const ONTO = new RegExp(`^\\s*(?:'s\\s*)?(?:\\d\\s+|the\\s+)?(?:(?:heat\\w*|steam|water|riser|hot|cold|medicine|linen|base|wood\\w*|metal)\\s+)*(?:${THING}|${SURFACE})`), ONTO_ONLY = new RegExp(`^\\s*(?:[(:]\\s*(?:(?:\\d|one|two|three|four|the|only)\\s+)*${SURFACE}|,\\s*(?:(?:\\d|one|two|three|four|only|just)\\s+)+${SURFACE}|,\\s*${SURFACE}\\s+only\\b)`);
// Work with no line on the sheet: "replace toilet", "kitchen outlet not
// working". It comes back in its own words, so it can go on the job at no price
// instead of dropping out of sight beside the lines that have one.
export interface Left { what: string; noun: string; room: string; id?: string; at?: [number, number]; held?: boolean; trim?: boolean }      // held: no list is to price it. trim: painting that waits for a person
const ROOM_NAME: Record<Room, string> = { bath: "Bathroom", kitchen: "Kitchen", bed: "Bedroom", living: "Living room", hall: "Hallway" };
const IS_THE_FRONT = /\b(?:front|entrance|entry|apartment|apt|main|unit|building|lobby|basement|exit)\s+$/;
const AT_THE = new RegExp(`\\b(?:on|off|in|inside|from|to|at)\\s+(?:(?:the|a|an|his|her|their)\\s+|${ROOM_SRC}\\s+)*$`);
const PAINT_IT = g(`(?:,|\\b(?:and|then)\\b)\\s*${TRADE}\\s+(?:(?:the|all|entire|whole|full)\\s+)*(?:apartment|apt|unit)\\b`);
const A_PART_NAMED = new RegExp(THING);
const LEAK_BY = new RegExp(`\\bleak\\w*\\s+(?:(?:is|coming|from)\\s+)*(?:under|underneath|beneath|below|behind)\\s+(?:(?:the|a|his|her|their)\\s+|${ROOM_SRC}\\s+)*$`);      // "leak under the bathroom sink"
// (every word can be read one way only here: one that can be read two ways doubles the work each time it is said again)
const NAMED_ONLY = new RegExp(`^(?:\\s|\\b(?:the|a|an|new|\\d|one|two|three|pre|hqs|hsq|nspire|inspection|failures?|failed|smoke|carbon|monoxide|co|exhaust|${ORDINAL})\\b|\\b${ROOM_SRC}\\b|${THING.replace("window\\s*sills?", "windowsills?")})+$`);
const SMALL_TALK = /\b(?:pre|hqs|hsq|nspire|inspection|failures?|failed|inspect\w*|court\s+ordered|please|asap|repairs)\b/g;
const NEEDS = /\b(?:needs?|needing|to|be|being|is|are|has|have|must|should|requires?|also|and|the|a|an|get)\b/g;
// ("paint hallways on 2nd and 3rd floors, 5 floors": where, or how many, and no floor that is to be done)
const WHY = /\b(?:due\s+to|after|because\s+of|caused\s+by|from)\b[^]*$/;
const SO_MANY = /(?:\b(?:\d{1,2}(?:st|nd|rd|th)?|two|three|four|five|six|first|second|third|fourth|fifth|sixth|all|each|every|top|upper|lower)\s+)$/;
const NTH_LEVEL = /\b(\d{1,2}(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|top|ground) level\b/gi;
// ("electrician 3 hours to fix outlet": the outlet is what the hours are for, up to the next job: "to restore power replace toilet")
const HOURS_ARE_FOR = /^\s*:?\s*(?:(?:is|needed|required|wanted|for|[\d\u2024]+|hours?|hrs?)\s+)*(?:to|for)\b(?:\s+[a-z]+\b)?(?:(?!\b(?:and|replac\w*|install\w*|repair\w*|paint\w*|plaster\w*|clean\w*|remov\w*|fix\w*|caulk\w*|patch\w*|secure|provide|supply|scrape|unclog)\b)[^.;,:])*$/;
function leftIn(t: string, spots: Spot[], kept: Hit[], blank: Span[], said: Said): Left[] {
  const out: Left[] = [], things: [number, number, number][] = [];
  for (const m of t.matchAll(g(THING))) {
    const a = m.index as number, b = a + m[0].length, last = things[things.length - 1];
    if (last && !/\S/.test(t.slice(last[1], a))) { last[1] = b; last[2] = a; } else things.push([a, b, a]);     // "stove door"
  }
  for (const [a, b, z] of things) {
    if (kept.some((k) => k.p && k.a < b && a < k.b) || blank.some(([x, y]) => x < b && a < y)) continue;
    const lead = t.slice(Math.max(0, a - 80), a), w = { ...said(a, b), after: said(z, b).after }, own = `${w.before} ${w.after}`.replace(TRADES, " ");
    if (t.slice(a, b) === "floors" && SO_MANY.test(lead) && !ANY_WORD.test(own.replace(WHY, " "))) continue;
    if (!LEAK_BY.test(lead) && (NEAR.test(lead) || THROUGH.test(lead) || WIRES_IN.test(lead) || HARDWARE_ON.test(lead) || AT_THE.test(lead))) continue;
    if (kept.some((k) => k.p?.key === "fb_electrician" && k.b <= a && a - k.b < 80 && HOURS_ARE_FOR.test(t.slice(k.b, a)))) continue;
    // (the paint on it is in the paint line already)
    const item = t.slice(Math.max(...[".", ";", ","].map((c) => t.lastIndexOf(c, a - 1))) + 1).split(/[.;,]/)[0];
    // "bathroom door needs to be painted", "tub needs reglazing", "door needs new hinges": what it needs has its line, or is a thing of its own
    if (!ANY_WORD.test(own.replace(NEEDS, " ")) && ANY_WORD.test(own) && (own !== `${w.before} ${w.after}` || kept.some((k) => k.p && k.a >= b && !t.slice(b, k.a).replace(NEEDS, "").trim()))) continue;
    const part = /^doors?$/.test(t.slice(z, b)) && !ASKED_NEW.test(lead) ? t.slice(b, b + 80).match(ONLY_A_PART)?.[0] || "" : "";
    if (part && (A_PART_NAMED.test(part) || kept.some((k) => k.p && k.a < b + part.length && k.b > b))) continue;      // (its hinges or its lock is a thing of its own; a saddle or a sweep is only said here)
    if (kept.some((k) => k.p?.key === "hqs_bath_sink_cabinet") && (/^vanit/.test(t.slice(a, b)) || kept.some((k) => !k.p && k.a <= a && k.b >= b && t.startsWith("vanit", k.a)))) continue;
    if (!ANY_WORD.test(own) && !w.shared.replace(TRADES, " ").trim() && !(NAMED_ONLY.test(item) && !A_TRADE.test(w.shared + w.before))) continue;
    // (a peephole is in no bathroom, whichever room came before it)
    // ("bathroom ceiling peeling. front door lock broken, replace door": that door is the front one again)
    const { spots: at, same } = placeOf(t, spots, a, b, "thing"), room = (same || at.length === 1) && !(t.slice(a, b).startsWith("door") && LAST_WAS_FRONT.test(t.slice(0, a))) && !/^(?:peep|viewer|intercom|(?:security|safety|door)\s*chain)/.test(t.slice(a, b)) ? at[0] : undefined;
    const bare = (x: string): string => (ANY_WORD.test(own) ? x.replace(PAINT_IT, " ").replace(TRADES, " ") : x);        // "…scrape plaster paint, replace toilet" is the toilet's
    const words = `${/\S/.test(w.before.replace(SMALL_TALK, "").replace(ROOM, "")) ? "" : `${w.shared} `}${bare(w.before)}${t.slice(a, b)}${bare(w.after)}`.replace(SMALL_TALK, " ").replace(/\s+/g, " ").replace(/^[\s,:.()]+|(?:[\s,:(]|\b(?:and|the|in|of|on|at|to)\b)+$/g, "").replace(/^(?:and|the|in|of|also|then)\s+/, "");
    // ("replace kitchen faucet, replace toilet seat": no kitchen has one)
    const named = room && !A_ROOM.test(words) && words.search(FRONT_DOOR) < 0 && [room.room, ""].includes(placedBy(words)) ? `${ROOM_NAME[room.room]}: ${words}` : words;
    out.push({ what: (named.charAt(0).toUpperCase() + named.slice(1)).replace(NTH_LEVEL, "$1 floor").replace(/\blivingroom/gi, (x) => (x[0] === "L" ? "Living room" : "living room")).replace(/\u2024/g, ".").slice(0, 120).trim(), noun: (part.trim().split(/\s+/).pop() || t.slice(a, b)).replace(/s$/, ""), room: room?.room || "", id: room?.id, ...(kept.some((k) => k.a <= a && k.b >= b && k.b - k.a > b - a) ? {} : { at: [a, b] }) });
  }
  return out;
}
const LIST_ON = new RegExp(`^\\s*(?:(?:\\d\\s+|the\\s+|and\\s+)*${SURFACE}\\s*)*(?:,|and\\b)\\s*(?:and\\s+)?(?:(?:the|both|\\d|${ORDINAL})\\s+)*$`);
const WHOLE_JOB = ["scrap", "prim", "plaster|skim|spackl|patch", "paint"].map((x) => new RegExp(x));      // the sheet's own words for a whole room
const THING_BEFORE = new RegExp(`${THING}(?:\\s*:\\s*|\\s+)(?:(?!${ROOM_SRC}\\b|${SURFACE})\\w+\\s+){0,6}$`), BETWEEN_THEM = new RegExp(`${THING}|${SURFACE}|${TRADE}`);
// What a sentence says is worn is a thing in the room, never the room or its walls: "peeling paint on bedroom window sill", "window sill in
// bedroom: peeling paint", "bedroom: radiator cover, chipping". The painting that is asked for with it is that thing's
const WORN_LOOKS = "(?:(?:peel|chip|flak|bubbl|rust|stain|fad)\\w*(?:(?:\\s*,|\\s+(?:and|or)\\b)\\s*(?:peel|chip|flak|bubbl|rust|stain|fad)\\w*)*(?:\\s+paint(?:ed)?)?|(?:loose|crack\\w*)\\s+paint)", ITS_DETS = `(?:(?:the|a|an|his|her|their|all|both|\\d|${ORDINAL})\\s+)*`;
const A_WORN_THING = g(`${ITS_DETS}(?:${ROOM_SRC}(?:\\s*#?\\d)?\\s*:?\\s*(?:${WORN_LOOKS}\\s+(?:(?:on|of|at|around|from|off)\\s+|(?=${PAINTABLE}\\s*(?:$|[.;,:]|in\\b|and\\b))))?${ITS_DETS})?${PAINTABLE}(?:\\s*(?:,|and\\b)\\s*(?:and\\s+)?${ITS_DETS}${PAINTABLE})*(?:\\s+(?:in|of|on|at|inside)\\s+${ITS_DETS}${ROOM_SRC}(?:\\s*#?\\d)?)?`);
const IT_IS_WORN = new RegExp(`\\b${WORN_LOOKS}`), A_PAINTABLE = new RegExp(`\\b${PAINTABLE}`);
const onlyAThing = (sentence: string): boolean => {
  if (!IT_IS_WORN.test(sentence) || A_SURFACE.test(sentence)) return false;
  // ("bathroom: closet door missing, peeling paint": what is missing says nothing about the paint)
  const said = sentence.split(",").filter((x) => IT_IS_WORN.test(x) || !ANY_WORD.test(x.replace(TRADES, " ").replace(/\bmoldings?\b/g, " "))).join(","), rest = said.replace(A_WORN_THING, " ");
  return rest !== said && !A_ROOM.test(rest);
};
// "paint bathroom heat pipe", "window sill peeling, scrape and paint": a sentence that only paints a sill, a frame, a door or a pipe of a
// room's own (its cabinets and the apartment's front door are jobs of their own)
const THING_NAMED = new RegExp(`${THING}(?:\\s+${THING})*`);
interface Trim { at: Span; what: string; noun: string; id: string }
interface Dab { at: Span; ids: [string, number][] }      // a sentence that paints things and no walls, and the rooms they are in
const OWN_JOB = new RegExp(`\\bcabinets?\\b|\\bvanit|\\bfront ${OWN_DOOR}|${FRONT_DOOR.source}`), LOOKS_ONLY = g(`\\b${WORN_LOOKS}`);
// ("bathroom: paint door" is "paint bathroom door")
const ROOM_FIRST = g(`\\b${ROOM_SRC}(?:\\s*#?\\d)?\\s*[:,-]?\\s*${TRADES.source}\\s+(?=${ITS_DETS}${PAINTABLE})`);
const justThings = (said: string): boolean => {
  if (A_SURFACE.test(said)) return false;
  const s = said.replace(ROOM_FIRST, (m) => `${(m.match(TRADES) || [""])[0]} ${m.replace(TRADES, " ").replace(/[:,-]/g, " ")}`);
  const rest = s.replace(A_WORN_THING, " ");
  return rest !== s && !A_ROOM.test(rest) && !ANY_WORD.test(rest.replace(LOOKS_ONLY, " ").replace(TRADES, " ").replace(NEEDS, " "));
};
const onlyTrim = (said: string): boolean => !OWN_JOB.test(said) && (A_TRADE.test(said) || IT_IS_WORN.test(said)) && justThings(said);
// "bedroom window sill, scrape and paint", "window sill in bedroom, needs paint": what stands right before the work is a thing of the room's
// and nothing more, so the work is that thing's ("kitchen, bathroom, closets, scrape and paint" is a list of places)
const aThingAhead = (lead: string): boolean => {
  const said = lead.split(",").filter((x) => /[a-z]/.test(x.replace(SMALL_TALK, " ").replace(TRADES, " ").replace(NEEDS, " "))), last = said.pop() || "";
  return justThings(last) && said.filter((x) => A_ROOM.test(x) && !ANY_THING.test(x) && !A_TRADE.test(x)).length < 2;
};
// "bathroom: paint walls and ceiling, paint door, window sill peeling, scrape and paint": every item with a look or a trade of its own
// stands by itself, as if the PO had ended the sentence there ("walls, ceiling, window sill peeling" shares the one it has)
const isAnItem = (x: string): boolean => (A_TRADE.test(x) || IT_IS_WORN.test(x)) && (A_SURFACE.test(x) || A_ROOM.test(x) || A_PART_NAMED.test(x));
// ("scrape and paint walls" is one order and stays together)
const ITEM_CUT = /(,|\s+and\s+(?=(?:please\s+)?paint\w*\s))/, ENDS_IN_A_TRADE = new RegExp(`${TRADE}\\s*$`);
function itemsApart(sentence: string): string {
  if (!ITEM_CUT.test(sentence) || !(A_TRADE.test(sentence) || IT_IS_WORN.test(sentence))) return sentence;
  let out = "", now = "";
  const cut = sentence.split(ITEM_CUT), its = cut.filter((_, i) => i % 2 === 0);
  its.forEach((x, i) => {
    if (now && (cut[i * 2 - 1] === "," || !ENDS_IN_A_TRADE.test(now)) && isAnItem(x) && isAnItem(now) && (onlyTrim(x) || onlyTrim(now))) {
      // ("plaster ceiling, paint bathroom door": no room said for the ceiling, so it is the bathroom's as well)
      const next = A_SURFACE.test(now) && !A_ROOM.test(out + now) ? its.slice(i).join(",").match(A_ROOM_SAID)?.[0] : "";
      out += `${next ? `${next}: ` : ""}${now};`; now = cut[i * 2 - 1] === "," ? x : ` ${x}`;
    } else now += (now || out ? cut[i * 2 - 1] : "") + x;
  });
  return out + now;
}
// "paint bathroom ceiling and window sill", "kitchen walls and cabinets need paint": the sill and the cabinets share the order, and each is an
// item of its own ("paint bathroom window sill"). So none of them drops out of sight behind the price of a wall
const AN_ORDER_AHEAD = new RegExp(`\\b${WORN_LOOKS}\\s+(?:on|of|at|around|from|off)\\s+|${TRADES.source}\\s+`), A_ROOM_SAID = g(`(?:\\b(?:${ORDINAL})\\s+)?\\b${ROOM_SRC}(?:\\s*#?\\d)?\\b`);
const THE_FRONT = new RegExp(`\\bfront ${OWN_DOOR}|${FRONT_DOOR.source}`);
const SAYS_NEEDS = /^(?:[\s,]*|needs?|needing|to|be|being|is|are|has|have|must|should|requires?|also|and|get|all|both)$/;
const thingsApart = (sentence: string): string => {
  if (!A_SURFACE.test(sentence) || !A_PAINTABLE.test(sentence) || !/,|\band\b/.test(sentence)) return sentence;
  const ahead = sentence.match(AN_ORDER_AHEAD), at = ahead ? (ahead.index as number) : -1, first = at >= 0 && !ANY_THING.test(sentence.slice(0, at)) && !ANY_WORD.test(sentence.slice(0, at));
  let from = 0, to = sentence.length;
  if (first && ahead) from = at + ahead[0].length;
  else {
    // (the order stands behind the list)
    const words = sentence.split(/(\s+|,)/);
    let k = words.length;
    while (k > 0 && (SAYS_NEEDS.test(words[k - 1]) || A_TRADE.test(words[k - 1]) || LOOKS_WORN_AT_ALL.test(words[k - 1]))) k--;
    to = words.slice(0, k).join("").length;
    if (!A_TRADE.test(sentence.slice(to))) return sentence;
  }
  const roomIn = (x: string): string => (x.match(A_ROOM_SAID) || []).pop() || "", items = sentence.slice(from, to).split(/(\s*,\s*(?:and\s+)?|\s+and\s+)/);
  const another = items.findIndex((x, i) => i % 2 === 0 && (A_TRADE.test(x) || ANY_WORD.test(x))), end = another < 0 ? items.length : another;
  if (!items.some((x, i) => i < end && i % 2 === 0 && A_SURFACE.test(x))) return sentence;
  let room = roomIn(sentence.slice(0, from)), mains = room, main = "", joins = false;
  const own: string[] = [];
  for (let i = 0; i < end; i += 2) {
    const x = items[i];
    if (justThings(x) && !/\bradiators?\b/.test(x)) {
      const its = x.trim().replace(/^(?:(?:the|a|an|all|both|his|her|their)\s+)+/, "").replace(/\s*:\s*/g, " "), last = own[own.length - 1] || "", where = room || (items.slice(i).join("") + sentence.slice(to)).match(A_ROOM_SAID)?.[0] || "";
      if (joins && !A_ROOM.test(its) && !OWN_JOB.test(its) && !OWN_JOB.test(last) && !STARTS_AGAIN.test(its)) own[own.length - 1] = `${last} and ${its}`;
      else own.push(`paint ${A_ROOM.test(its) || !where || THE_FRONT.test(its) ? "" : `${where} `}${its}`);
      joins = true; room = roomIn(x) || room; continue;
    }
    // ("paint bedroom window sill and walls", "scrape and paint ceiling, window sill in kitchen": the walls and the ceiling are that room's as well)
    const said = roomIn(x), wall = !said && A_SURFACE.test(x), later = wall && !room ? items.slice(i + 1).find((y, k) => k % 2 === 1 && A_ROOM.test(y)) || "" : "";
    if (later && justThings(later)) room = roomIn(later);
    main += `${main && i ? items[i - 1] : ""}${wall && room !== mains ? `${room} ` : ""}${x}`; joins = false;
    room = said || room; if (said || wall) mains = room;
  }
  if (another >= 0) main += items.slice(Math.max(0, another - 1)).join("");
  return own.length ? `${sentence.slice(0, from)}${main}${sentence.slice(to)}${own.map((x) => `; ${x}`).join("")}` : sentence;
};
// "Bathroom: paint window sill and replace faucet", "door in bedroom needs to be painted", "paint radiator and window sill": an order that
// stands right in front of its one thing is always read right, so a sentence that paints a sill, a door, a cabinet or a radiator beside other
// work is written that way first, an order and a thing at a time, each with its room. Every other sentence stays as the PO has it
const NEXT_ONE = /\s*,\s*(?:(?:and|then|also|plus)\s+)*|\s+(?:and|then|also|plus)\s+(?:(?:then|also)\s+)*/g, SPLIT_LIST = /\s*,\s*(?:(?:and|plus)\s+)?|\s+(?:and|plus)\s+/;
const DET = `(?:(?:the|a|an|his|her|their|all|both|old|existing|\\d|one|two|three|four)\\s+)*`, ONE_ROOM = `(?:(?:${ORDINAL})\\s+)?${ROOM_SRC}(?:(?:\\s*#)?\\s*\\d)?`;
const AN_ORDER_NEXT = new RegExp(`^(?:please\\s+)?(?!new\\b)(?:${ACTS.source})`), ITS_OBJECT = new RegExp(`${ANY_THING.source}|\\b${ROOM_SRC}\\b`), A_DOOR_PART = new RegExp(`^${DET}${DOOR_PART}`);
const HEAD_WORDS = "(?:[^a-z]|\\b(?:pre|hqs|hsq|nspire|inspection|failures?|failed|repairs?|items?|work|court|ordered|violations?|please)\\b)*";
const SUBJECT_FIRST = new RegExp(`^${DET}(?:(?:front|entrance|entry|apartment|apt|main|unit|medicine|smoke|carbon)\\s+)*(?:${ROOM_SRC}\\b|${ANY_THING.source})`);
const A_ROOM_ONLY = new RegExp(`^${ONE_ROOM}$`), ENDS_IN_A_ROOM = new RegExp(`(?:^|\\s)(?!(?:in|of|on|at|the|inside)\\s)\\S+\\s+${ONE_ROOM}$`);
const ROOM_IN_FRONT = new RegExp(`^(${HEAD_WORDS})(${ONE_ROOM})(?:\\s*:\\s*|\\s+(?=(?:please\\s+)?(?!new\\b)${TO_DO}\\b))`);
const ONE_PAINTED = new RegExp(`^${DET}(?:(${ONE_ROOM})\\s+)?${DET}((?:(?:apartment|apt|main|unit|entry)\\s+)?${PAINTABLE})(?:\\s+(?:in|of|on|at|inside)\\s+(?:the\\s+)?(${ONE_ROOM}))?$`);
const PAINT_FIRST = new RegExp(`^(?:please\\s+)?(${TRADES.source})\\s+`), PAINT_LAST = new RegExp(`(?:\\s*,\\s*|\\s+)(?:(?:needs?|needing|requires?|must|should|has|have|is\\s+to|are\\s+to|to|be|get|a|new|fresh|coats?|of|both|all|also|and|please)\\s+)*(${TRADES.source})(?:\\s+(?:too|also|as\\s+well|asap))?$`);
const AS_ORDER = (trade: string): string => trade.replace(/\bpaint\w*/g, "paint").replace(/\bscrap\w*/g, "scrape").replace(/\bprim\w*/g, "prime");
const A_BARE_DOOR = new RegExp(`^((?:please\\s+)?(?:${ACTS.source})\\s+${DET})(doors?|shel(?:f|ves|ving))$`), ITS_DOOR_PART = new RegExp(`^((?:please\\s+)?(?:${ACTS.source})\\s+${DET})(doors?\\s+(?:hinges?|knobs?|handles?|tracks?))$`), HAS_DOORS = /\b(closet|cabinet)s?\b/;
const A_FRAME = /^(?:(?:door|metal|wood\w*|steel)\s+)*(?:frames?|jambs?|casings?|trims?|moldings?|saddles?)$/;
const BY_A_RADIATOR = /\b(?:pipes?|risers?|covers?|valves?)$/, STARTS_AGAIN = /\b(?:doors?|dxxrs?|closets?|cabinets?|vanit(?:y|ies))$/;
const paintsThings = (clause: string, room: string): string[] | null => {
  const front = clause.match(PAINT_FIRST), last = front ? null : clause.match(PAINT_LAST), trade = AS_ORDER((front || last)?.[1] || "");
  if (!trade || PLASTERS.test(trade)) return null;
  const items = (front ? clause.slice(front[0].length) : clause.slice(0, last?.index)).trim().split(SPLIT_LIST).map((x) => x.match(ONE_PAINTED));
  if (!items.every(Boolean)) return null;
  // (a room said once is meant for all of them: "paint bedroom sill and closet door", "door and frame in kitchen")
  const its = items.map((m) => ({ said: m?.[0] || "", where: m?.[1] || m?.[m.length - 6] || "", what: m?.[7] || "" })), behind = its.length > 1 && its.slice(0, -1).every((x) => !x.where) ? its[its.length - 1].where : "";
  let at = room || behind;
  const out: string[] = [];
  its.forEach((x, i) => {
    const where = x.where || at, front = THE_FRONT.test(x.what), had = out[out.length - 1] || "", hot = /\bradiators?\b/.test(x.what), many = hot && /\b(?:\d|two|three|four)\s/.test(x.said);
    at = x.where || at;
    if (i && !x.where && A_FRAME.test(x.what) && THE_FRONT.test(its[i - 1].what)) { out[out.length - 1] = `${had} and ${x.what}`; return; }
    const one = many ? x.said.replace(/^(?:(?:the|all|both)\s+)+/, "") + (x.where || !where ? "" : ` in ${where}`) : `${front || !where ? "" : `${where} `}${x.what}`;
    // (a door's frame goes with the door, and a pipe with the radiator)
    if (i && !front && !THE_FRONT.test(its[i - 1].what) && (!x.where || x.where === its[i - 1].where) && (/\bradiators?\b/.test(had) || hot ? BY_A_RADIATOR.test(x.what) || (hot && BY_A_RADIATOR.test(had)) : !STARTS_AGAIN.test(x.what))) out[out.length - 1] = `${had} and ${many ? one : x.what}`;
    else out.push(`${trade} ${one}`);
  });
  return out;
};
// "front door sticks, replace smoke detector", "paint front door, bathroom sink leaking": the jobs in one sentence, each told in full, so that
// what is said of one of them is never taken for something said of the door
export const jobsIn = (sentence: string): string[] => {
  const out: string[] = [], says = (x: string): boolean => ANY_WORD.test(x) || DOOR_FIX.test(x);
  let from = 0;
  for (const m of sentence.matchAll(NEXT_ONE)) {
    const at = m.index as number, before = sentence.slice(from, at), after = sentence.slice(at + m[0].length), order = after.match(AN_ORDER_NEXT), object = order ? after.slice(order[0].length).trim().split(SPLIT_LIST)[0] : "";
    if (!(order ? ITS_OBJECT.test(object) : SUBJECT_FIRST.test(after) && says(after.split(SPLIT_LIST)[0])) || !ITS_OBJECT.test(before) || !says(before) || (/\bdoors?\b/.test(before) && order && A_DOOR_PART.test(object))) continue;
    out.push(before); from = at + m[0].length;
  }
  return [...out, sentence.slice(from)];
};
const PAINT_ROOM_AND = new RegExp(`(?:^|[.;,:]|\\b(?:and|then)\\b)\\s*(?:please\\s+)?${TRADES.source}\\s+${DET}${ONE_ROOM}(?:\\s*(?:,|and\\b)\\s*${DET}${ONE_ROOM})*\\s+and\\s+${DET}$`);
const A_BARE_TRADE = new RegExp(`^(?:please\\s+)?${TRADES.source}\\s*(?:,(?!\\s*(?:and\\s+)?(?!scrap)${TRADE})|$)`);
const oneByOne = (sentence: string): string => {
  if (!A_TRADE.test(sentence) || A_SURFACE.test(sentence) || !A_PAINTABLE.test(sentence)) return sentence;
  const head = sentence.match(ROOM_IN_FRONT), lead = head ? head[1] : (sentence.match(new RegExp(`^${HEAD_WORDS}`))?.[0] || "").replace(/\b(?:please\s+)?repair\s+$/, ""), all = sentence.slice(head ? head[0].length : lead.length).trim();
  // where one order is complete and the next begins
  const parts: string[] = [];
  let from = 0;
  for (const m of all.matchAll(NEXT_ONE)) {
    const at = m.index as number, before = all.slice(from, at), after = all.slice(at + m[0].length), order = after.match(AN_ORDER_NEXT);
    // ("door frame peeling, scrape and paint, replace closet door": that paint is the frame's, and stays with it)
    if (A_BARE_TRADE.test(after) && A_PAINTABLE.test(before)) continue;
    // ("replace faucet, front door needs paint": the order for the next one stands behind it)
    const object = order ? after.slice(order[0].length).trim().split(SPLIT_LIST)[0] : paintsThings(after.split(",")[0].trim(), "") ? after : "";
    if (!object || !ITS_OBJECT.test(object) || !ANY_WORD.test(before) || !ITS_OBJECT.test(before) || (/\bdoors?\b/.test(before) && A_DOOR_PART.test(object)) || (TRADE_LAST.test(before) && A_TRADE_FIRST.test(after))) continue;
    parts.push(before); from = at + m[0].length;
  }
  parts.push(all.slice(from));
  // (a room said for one of them is where the others are too: the one before it, or else the next: "replace faucet, paint kitchen cabinets".
  // But a tub is in the bathroom wherever it is said. And in "paint closet, replace door" it is the closet's door)
  const rooms = parts.map((x) => (x.match(A_ROOM_SAID) || []) as string[]);
  let room = head ? head[2].trim() : "", found = false, owner = "";
  const said = parts.map((x, i) => {
    const own = rooms[i][rooms[i].length - 1] || "", where = room || rooms.slice(i + 1).find((r) => r.length)?.[0] || "", things = paintsThings(x.trim(), where);
    // ("replace faucet, paint 2 bedrooms and closet doors": nobody orders a new closet door)
    if (things || (parts.length > 1 && PAINT_FIRST.test(x.trim()) && A_PAINTABLE.test(x))) found = true;
    const its = owner && !things ? [A_BARE_DOOR, ...(owner === "closet" ? [ITS_DOOR_PART] : [])].reduce((so, re) => so.replace(re, (_m, order: string, part: string) => `${order}${owner} ${part}`), x.trim()) : x.trim();
    const so = things ? things : [own || !where || placedBy(x) || x.search(FRONT_DOOR) >= 0 ? its : `${where}: ${its}`];
    room = own || room; owner = things?.[things.length - 1].match(HAS_DOORS)?.[1] || "";
    return so;
  });
  // (one order and its one thing, in that order, is what it should be)
  if (!found || (said.length === 1 && said[0].length === 1 && PAINT_FIRST.test(all))) return sentence;
  return `${lead}${/[a-z]\s*$/.test(lead) ? ": " : ""}${said.flat().join("; ")}`;
};
const ITS_ROOM_AHEAD = new RegExp(`^\\s*(?:(?:the|his|her|their)\\s+)*${ONE_ROOM}\\s+`);
const A_STUCK_DOOR = new RegExp(`^(?:(?:closet|cabinet|interior|apartment|entrance|entry|front|main|unit)\\s+)*doors?\\b`);
const brokenApart = (sentence: string): string => {
  if (!A_TRADE.test(sentence)) return sentence;
  let from = 0, out = "";
  for (const m of sentence.matchAll(NEXT_ONE)) {
    const at = m.index as number, before = sentence.slice(from, at), item = sentence.slice(at + m[0].length).split(NEXT_ONE)[0], its = item.replace(ITS_ROOM_AHEAD, "");
    const sticks = A_STUCK_DOOR.test(its) && DOOR_FIX.test(its);
    if (!A_TRADE.test(before) || !ITS_OBJECT.test(before) || A_TRADE.test(item) || !(sticks || (NOT_PAINTED.test(its) && IS_WRONG.test(its))) || IT_IS_WORN.test(its) || (its === item && A_ROOM.test(before) && its.search(THE_FRONT) !== 0)) continue;
    out += `${before}; `; from = at + m[0].length;
  }
  return out + sentence.slice(from);
};
export const eachByItself = remember((text: string): string => {
  const t = tidy(text), out = t.split(/([.;])/).map((x, i) => (i % 2 ? x : brokenApart(x))).join("").split(/([.;])/).map((x, i) => (i % 2 ? x : oneByOne(x))).join("");
  return out === t ? text : pointed(out);
});
// (without HQS only a radiator has a price of its own: "paint bathroom ceiling, paint radiator")
const laidOut = (text: string, hqs: boolean): string => (hqs ? text.split(/([.;])/).map(itemsApart).join("").split(/([.;])/).map(thingsApart).join("") : /\bradiators?\b/.test(text) ? text.split(/([.;])/).map((x) => (/\bradiators?\b/.test(x) ? itemsApart(x) : x)).join("") : text);
const LOOKS_WORN_AT_ALL = /\b(?:peel|chip|flak|rust|bubbl|stain|fad)\w*/;
const LOOKS_WORN = /\b((?:peel|chip|flak|rust|bubbl|stain|fad)\w*(?:\s+paint(?:ed)?)?)\s*[,:]/g;
const ITS_OWN_PAINT = new RegExp(`${THING}(?:\\s+(?:in|of|on|at|inside)\\s+(?:(?:the|his|her|their|${ORDINAL})\\s+)*${ROOM_SRC}(?:\\s*#?\\d)?)?(?:\\s*:\\s*|\\s+)(?:(?!${ROOM_SRC}\\b|${SURFACE})\\w+\\s+){0,6}$`);
const PEELING_JUST = /\b(?:peel|chip|flak|bubbl|crack|loose)\w*\s+$/;
const STRAIGHT_ON = new RegExp(`^(?:[\\s:]|\\b(?:the|all|of|both|his|her|their|entire|whole|full|apartment|apt|unit|one|two|three|\\d|${ORDINAL})\\b)*$`), THROUGHOUT = new RegExp(`^(?:[\\s:]|\\b(?:the|all|of|in|throughout|paint|${ORDINAL})\\b)*$`);
const NEXT_ORDER = /^\s*(?:please\s+)?(?:replac\w*|install\w*|provid\w*|suppl(?:y|ies)|furnish\w*|repair\w*|fix(?!tur)\w*|remov\w*|adjust\w*|unclog\w*|secur(?:e|ing)|chang(?:e|ing))\b/;
const OWN_THING = new RegExp(`^\\s*(?:\\d\\s+)?((?:(?!(?:and|or|the|plus)\\b|${ROOM_SRC}\\b|${SURFACE}|${TRADE})[a-z]+\\s+){0,2}?)(?!${SURFACE})(?:${ANY_THING.source})(.*)$`),
  NOT_PAINTED = /^\s*(?:the\s+|\d\s+)?(?:(?:exhaust|smoke|carbon|monoxide|co2?|light|bath|kitchen|shower|toilet|sink)\s+)*(?:gf(?:c?i|ic)s?|outlets?|receptacles?|switch(?:es)?|lights?|fixtures?|fans?|vents?|sinks?|faucets?|(?:bath)?tubs?|showers?|showerheads?|toilets?|refrigerators?|fridges?|stoves?|ovens?|hoods?|detectors?|alarms?|mirrors?|intercoms?|soap\s*dish(?:es)?|(?:grab|towel)\s*(?:bars?|racks?)|(?:paper|tissue|cup|tooth\s*brush)\s*holders?|stoppers?|caulk\w*|(?:un)?clog\w*|counters?|countertops?|screens?|guards?)\b/,
  OF_A_THING = new RegExp(`^\\s*(?:(?!replac|repair|install|fix|new\\b|remov|adjust|unclog|caulk|leak|clog|${ROOM_SRC}\\b)\\w+\\s+){0,2}?${THING}`), ITS_SURFACE = new RegExp(`^\\s*(?:(?:\\d|one|two|three|four)\\s+)?${SURFACE}`);
const IN_ROOM = new RegExp(`^\\s*(?:in|on|inside|throughout)\\s+(?:(?:the|all|both|his|her|their|entire|whole|${ORDINAL})\\s+)*$`);
const ALL_OF = /\b(?:entire|whole|full|complete|all)\b/;
// "Closet door missing in bedroom. Paint 2 bedroom 1 bath apartment": all of it, whichever room came before (never "paint apt 4B", "paint apartment bedroom")
const THE_WHOLE = new RegExp(`^\\s*(?:(?:the|all|of|entire|whole|full|complete|vacant)\\s+)*(?:(?:\\d|one|two|three|four)\\s*(?:bed\\s*rooms?|br|bdrms?)\\s*(?:\\d\\s*ba(?:th)?s?(?:\\s*rooms?)?\\s*)?)?(?:apartment|apt|unit)\\b(?!\\s*(?:[:(#]|no\\b|\\d|${ROOM_SRC}\\b))`);
const OTHER_ROOMS = /\b(?:dens?|laundry|utility|pantr(?:y|ies)|nurser(?:y|ies)|vestibules?)\b/;
function readOne(asSaid: string, book: PriceItem[], hqs: boolean, worn: boolean, about: About = NOTHING): OneText {
  const text = eachByItself(asSaid), t = laidOut(tidy(noPaintedDoor(text, hqs)), hqs), spots = spotsIn(t), named: Named = { bare: new Set(), rooms: new Map(), carried: new Map(), doors: [], sinks: [], spots, front: tidy(text).search(FRONT_DOOR) >= 0, other: elsewhereIn(t) };
  const has = new Set(book.map((p) => p.key)), sheet = [...book.filter((p) => p.sheet), ...switchedOff(book)];
  const spansOf = (re: RegExp): Span[] => [...t.matchAll(re)].filter((m) => m[0].trim()).map((m) => [m.index as number, (m.index as number) + m[0].length]);
  const said = wordsOf(t, [...sheet.flatMap((p) => { const r = RULES.get(p.key); return r && (!r.paint || p.key === "hqs_radiator_paint") ? [...spansOf(r.words), ...(r.also ? spansOf(r.also) : [])] : []; }), ...ELSEWHERE.flatMap(spansOf)]);
  const kept = thingsIn(t, spots, book, said, about, named);
  const counts: OneText["counts"] = new Map(), rooms: OneText["rooms"] = new Map();
  const blank: Span[] = [...kept.filter((h) => h.off || (h.again && !h.p)).map((h): Span => [h.a, h.b]), ...kept.flatMap((h) => (!h.p && h.feet ? [h.feet] : []))];
  const things = kept.filter((h): h is Hit & { p: PriceItem } => !!h.p);
  // painting that is the line itself (a radiator, a stair landing) is paid for in it, and waits with it when it is switched off
  const listed: Spot[] = [], elsewhere = (end: number, its: Spot[]): boolean => { const to = spots.find((s) => s.at >= end); return !!to && its.length > 0 && !its.some((s) => s.id === to.id) && STRAIGHT_ON.test(t.slice(end, to.at)); };
  for (const h of kept) if (h.p ? RULES.get(h.p.key)?.paint : h.paint) {
    // ("paint radiator and bedroom": and that bedroom)
    const ni = PAINT_ONLY.test(t.slice(0, h.a)) ? spots.findIndex((x) => x.at >= h.b) : -1;
    if (ni >= 0 && /^\s*(?:,|and\b)\s*(?:and\s+)?(?:the\s+)?$/.test(t.slice(h.b, spots[ni].at)) && !ANY_THING.test(t.slice(past(spots[ni])).split(/[.;,]/)[0])) { listed.push(...groupAhead(t, spots, ni, "painting")); continue; }
    const { from, words } = sentenceOf(t, h.a), before = words.slice(0, h.a - from), after = words.slice(h.b - from), on = said(h.a, h.b);
    // ("paint radiator and walls", "bathroom and radiator need paint": those walls and that bathroom as well)
    if (/^radiator/.test(t.slice(h.a, h.b)) && (A_TRADE.test(before) ? BESIDE_AFTER.test(after) : BESIDE_BEFORE.test(before) && A_TRADE.test(on.after))) continue;
    // ("bedroom radiator peeling. Scrape and paint": that is the radiator)
    const next = h.p && !RULES.get(h.p.key)?.place ? t.slice(from + words.length).match(/^[.;]([^.;]*)/) : null;
    if (next && A_TRADE.test(next[1]) && ONLY_TRADES.test(next[1]) && !A_TRADE.test(words.replace(g(WORN_PAINT), " ")) && !ANY_THING.test(words.replace(/\bradiators?\b/g, " "))) blank.push([from + words.length + 1, from + words.length + 1 + next[1].length]);
    for (const [part, at, of] of [[before, from, on.before], [after, h.b, on.after]] as const) for (const m of part.matchAll(TRADES)) if (of.includes(m[0]) && !elsewhere(at + (m.index as number) + m[0].length, h.spots)) blank.push([at + (m.index as number), at + (m.index as number) + m[0].length]);
  }
  const asked = new Set(things.filter((h) => h.asked).map((h) => h.p.key));
  // Two jobs, however alike the words: work on the cabinets beside a new one ("install a cabinet, fix the cabinet pulls"), and
  // a cabinet door beside pulls or drawers (the line for all of them has the door in it only when it is said there)
  const two = new Set<string>(), ofKey = (key: string): Hit[] => things.filter((h) => h.p.key === key);
  for (const k of ["hqs_kitchen_cabinet_door", "hqs_kitchen_cabinet_parts"]) if (ofKey(k).some((h) => { const w = said(h.a, h.b); return ACTS_ON.test(`${w.before} ${w.after}`); })) two.add(`${k} fb_cabinet`);
  if (!ofKey("hqs_kitchen_cabinet_parts").some((h) => /\bdoors?\b/.test(t.slice(h.a, h.b)))) two.add("hqs_kitchen_cabinet_door hqs_kitchen_cabinet_parts");
  // (the smoke detector with no battery is not the carbon monoxide one that is missing)
  const kindOfOne = (h: Hit): string => {
    // ("replace battery in smoke detector and install carbon monoxide detector": what its own part of the sentence says)
    const own = t.slice(h.a, h.b), so = /smoke|\bsd\b|carbon|monoxide|\bco2?\b/.test(own) ? own : `${t.slice(0, h.a).split(/[.;,]|\band\b/).pop()}${own}${t.slice(h.b).split(/[.;,]|\band\b/)[0]}`;
    return (/smoke|\bsd\b/.test(so) ? "s" : "") + (/carbon|monoxide|\bco2?\b/.test(so) ? "c" : "");
  };
  // ("smoke detector chirping needs new battery, CO detector missing": the chirping one is the one with the battery)
  const flatOnes = ofKey("hqs_detector_battery").map(kindOfOne), itsBattery = (h: Hit): boolean => two.has(TWO_DETECTORS) && h.p?.key === "hqs_detector" && flatOnes.includes(kindOfOne(h));
  if (flatOnes.length && flatOnes.every((k) => k.length === 1) && ofKey("hqs_detector").map(kindOfOne).every((k) => k.length === 1) && ofKey("hqs_detector").some((h) => !flatOnes.includes(kindOfOne(h)))) two.add(TWO_DETECTORS);
  let flat = things.some((h) => isFlat(h.p.key));

  for (const h of things) {
    const rule = RULES.get(h.p.key), mine = getOr(counts, h.p.key, () => new Map<string, number>());
    // ("closet door broken bedroom 1. closet door broken bedroom 2. replace 2 closet doors": the two are those two)
    if (byTheBuilding(h.p.key)) for (const x of h.which || ["|"]) mine.set(h.which ? `hall|${x}` : x, Math.max(mine.get(x) || 0, h.which ? 1 : h.n));
    // (hours are added up only when each has its own room)
    else if (h.p.unit === "HOUR") { const id = h.feet && h.spots.length === 1 && !h.carried ? h.spots[0].id : "|"; mine.set(id, Math.max(mine.get(id) || 0, h.n)); }
    else if (!itsBattery(h)) (h.spots.length && !(h.carried && h.n > 1 && h.p.unit !== "SF") ? h.spots.map((s) => s.id) : ["|"]).forEach((id, i, ids) => {
      // (square feet nobody gave stay at 1, to be measured, however many rooms there are)
      const n = h.ns ? h.ns[i] : h.each ? h.n : h.p.unit === "SF" ? (i ? 0 : h.n) : share(h.n, ids.length, i);
      if (n) mine.set(id, Math.max(mine.get(id) || 0, n));
    });
    blank.push([h.a, h.b]);
    if (h.feet) blank.push(h.feet);
    // "front entrance door, install security chain": the door is where the chain goes
    if (rule?.onDoor) for (const m of t.matchAll(FRONT_DOOR)) {
      const at = m.index as number, end = at + m[0].length;
      if (sentenceOf(t, at).from === sentenceOf(t, h.a).from && (ON_THE.test(t.slice(0, at)) || !NEW.test(said(at, end).before)) && !/^\s*(?:(?:is|was|needs?|to|be)\s+)*(?:replac|broken|busted|missing)/.test(t.slice(end))) blank.push([at, end]);
    }
    // "front door light fixture": the door is only where the light is
    if (!DOORS.has(h.p.key)) {
      const on = t.slice(0, h.a).match(/\b(?:(?:front|entrance|entry|apartment|apt|main|lobby|basement|unit)\s+)*doors?\s+$/);
      if (on && !(NEW.test(t.slice(0, on.index).split(/[.;,]/).pop() || "") && IS_WRONG.test(t.slice(h.a).split(/[.;,]/)[0]))) blank.push([on.index as number, h.a]);
    }
    // "bedroom door to be replaced and painted": the paint goes with the new door
    if (DOORS.has(h.p.key)) {
      const gap = t.slice(h.b).match(WITH_IT)?.[0].length || 0, at = h.b + gap, m = t.slice(at).match(TRADE_FIRST);
      if (m && !/plaster|skim|spackl|patch/.test(m[0]) && !WITH_ROOM.test(t.slice(at + m[0].length)) && !OF_A_THING.test(t.slice(at + m[0].length))) blank.push([at, at + m[0].length]);
    }
    // "kitchen faucet": that kitchen is where the faucet is, not a room to paint
    // (nor is the "bathroom" in "bathroom radiator needs paint": that paint is the radiator's)
    const unspoken = (a: number, b: number): string => blank.reduce((x, [p, q]) => (p < b && q > a ? x.slice(0, Math.max(0, p - a)) + " ".repeat(Math.min(b, q) - Math.max(a, p)) + x.slice(Math.max(0, Math.min(b, q) - a)) : x), t.slice(a, b));
    if (h.tight) for (const s of h.spots) if (!A_TRADE.test(unspoken(s.end, Math.min(t.length, s.end + 40)).split(/[.;,]|\band\b/)[0])) blank.push([s.at, s.end]);
  }
  // "bedroom door off hinges replace door": that is what is wrong with the door, no hinges are ordered
  for (const m of t.matchAll(/\boff\s+(?:(?:of|the|its|their)\s+)*(?:doors?\s+)?hinges?\b/g)) {
    const a = m.index as number, door = kept.filter((k) => k.b <= a && k.a >= sentenceOf(t, a).from && /\bdoors?$/.test(t.slice(k.a, k.b))).pop();
    if (door && !new RegExp(`^(?:${FRONT_DOOR.source})$`).test(t.slice(door.a, door.b))) blank.push([a, a + m[0].length]);
  }
  if (counts.has("hqs_bath_tub_reglaze")) for (const m of t.matchAll(TRADES)) {
    const a = m.index as number, b = a + m[0].length;
    if (/^\s*(?:(?:is|are|peeling|chipping|chipped|flaking|coming)\s+)*(?:in|on|inside|from|off|of)\s+(?:the\s+)?(?:bath)?tubs?\b/.test(t.slice(b)) || /\b(?:bath)?tubs?\s+(?:(?:has|is|with|peeling|chipped|chipping|flaking|bubbling)\s+)*$/.test(t.slice(0, a))) blank.push([a, b]);
  }
  // "light fixture on the ceiling": the ceiling is where it hangs
  for (const m of t.matchAll(g(SURFACE))) {
    const a = m.index as number, b = a + m[0].length;
    if (hangsOn(t, a, said) || kept.some((k) => !k.p && k.a === a && k.b > b)) blank.push([a, b]);
  }

  // ---- the rooms its painting and plastering is in ----
  // ("Dining room 2 walls | Living room 4 walls": they share a line of the sheet, and each has walls of its own)
  const idOf = (x: Spot): string => (about.dining && x.room === "living" && t.startsWith("dining", x.at) ? DINING : x.id);
  const runs = runsIn(t), wet = new Map<string, number>();
  const wetIn = (ss: Spot[]) => { for (const s of ss) wet.set(s.id, Math.max(wet.get(s.id) || 0, s.n)); };
  const ownThing = (x: Spot): boolean => { const m = t.slice(past(x)).split(/[.;]/)[0].match(OWN_THING); return !!m && ANY_WORD.test(`${m[1]} ${m[m.length - 1]}`); };
  const ownSurface = (ss: Spot[]): boolean => { const x = ss[ss.length - 1], m = t.slice(past(x)).match(ITS_SURFACE); return !!m && WORN_NEXT.test(t.slice(past(x) + m[0].length)) && /^\s*,\s*$/.test(t.slice(past(ss[ss.length - 2]), x.at)); };
  // ("paint bathroom towel bar missing": nobody paints a towel bar, so that is the bathroom, and a bar)
  const onto = (ss: Spot[]): boolean => { const next = t.slice(past(ss[ss.length - 1])); return (ONTO.test(next) && !(NOT_PAINTED.test(next) && ownThing(ss[ss.length - 1]))) || (ONTO_ONLY.test(next) && !IS_WRONG.test(next.split(/[.;]/)[0])); };
  // (null: about a thing, or about a wall or ceiling counted already)
  const roomsOf = (m: Run): { spots: Spot[]; ahead: boolean; all: boolean } | null => {
    const a = m.index, b = a + m[0].length, { from, words } = sentenceOf(t, a);
    if (ROCK.test(words) || blank.some(([x, y]) => a < y && x < b)) return null;       // (spoken for: the paint on a new door, a radiator's)
    const plaster = /plaster|skim|spackl|patch/.test(m[0]);
    const ni = spots.findIndex((s) => s.at >= b), first = spots.find((s) => s.at >= from && !blank.some(([x, y]) => x <= s.at && s.end <= y)), so = t.slice(from, a);
    // "replace the outlet and paint bedroom": that bedroom, whatever came before it
    // ("smoke detector missing in hallway, paint bedroom", "replace bathroom door and peeling paint in living room")
    const gap = ni >= 0 ? t.slice(b, spots[ni].at) : "", onward = so.match(/(?:,|\b(?:and|then|also))\s*(?:(?:peel|chip|flak|crack|bubbl|loos)\w*\s+(?:and\s+)?)*$/), done = onward ? so.slice(0, onward.index) : "";
    const last = [...spots].reverse().find((s) => s.end <= a && s.at >= from), taken = !!last && TAKEN.test(t.slice(Math.max(0, last.at - 60), last.at));
    const inIt = ni >= 0 && !!onward && IN_ROOM.test(gap) && ANY_THING.test(done) && ANY_WORD.test(done);
    const next = ni >= 0 && (STRAIGHT_ON.test(gap) || inIt);
    const told = A_TRADE_FIRST.test(m[0]) && THING_BEFORE.test(so) && ANY_WORD.test(so.replace(TRADES, " ")) && !/\b(?:peel|chip|flak|crack|bubbl|loos|and|to\s+be|needs?)\w*\s+$/.test(so);
    // (its ceiling or its walls: they are counted where they are named)
    if ((told || (!!onward && ANY_THING.test(done) && ANY_WORD.test(done))) && ITS_SURFACE.test(t.slice(b).replace(/^\s*(?:the|all|both)\s+/, " "))) return null;
    const afresh = (next && told) || next && !!onward && (inIt || taken || things.some((h) => !!RULES.get(h.p.key)?.paint && h.a >= from && h.b <= a && h.spots.length > 0 && !h.spots.some((s) => s.id === spots[ni].id)) || BETWEEN_THEM.test(so.slice(so.search(A_ROOM) + 1)));
    // "window frame peeling paint", "door to be replaced and painted", "paint the closet": about that thing, not the room
    // ("bedroom window sill peeling, scrape and paint": that sill)
    // (…and "bedroom window sill peeling. Scrape and paint")
    const prior = from > 1 && ONLY_TRADES.test(words) ? `${sentenceOf(t, from - 2).words}, ` : "";
    if (!plaster && !afresh && (THING_BEFORE.test(so) || ITS_OWN_PAINT.test((prior + so).replace(LOOKS_WORN, "$1 ")))) return null;
    const behind = t.slice(b).split(/[.;]/)[0];
    if (hqs && !plaster && !afresh && (PEELING_JUST.test(so) ? onlyAThing(words) : A_ROOM.test(behind) ? !A_ROOM.test(so) && onlyAThing(behind) : onlyAThing(prior + so) || aThingAhead(prior + so))) return null;
    // ("bathroom: scrape and paint window sill, replace outlet": that sill as well)
    const item = plaster ? null : t.slice(b).match(PAINT_AN_ITEM);
    if (item && NEXT_ITEM.test(t.slice(b + item[0].length).split(/[.;]/)[0])) return null;
    if (OF_A_THING.test(t.slice(b)) && !spots.some((s) => s.at >= from && s.end <= a && RIGHT_AT.test(t.slice(past(s), a)) && ANY_WORD.test(t.slice(b).split(/[.;]/)[0]))) return null;
    const roomFirst = !!first && first.at < (runs.find((r) => (r.index as number) >= from)?.index ?? 0);
    // "plaster paint bathroom plaster paint bedroom": this PO says the work, then the room
    if (next && (!roomFirst || afresh)) {
      const ahead = groupAhead(t, spots, ni, "painting");
      // ("paint living room and hallway replace closet door": both are painted, and a new job starts)
      const starts = (ss: Spot[]): boolean => /\band\b/.test(t.slice(past(ss[ss.length - 2]), ss[ss.length - 1].at)) && NEXT_ORDER.test(t.slice(past(ss[ss.length - 1])));
      while (ahead.length > 1 && ((ownThing(ahead[ahead.length - 1]) && !starts(ahead)) || ownSurface(ahead))) ahead.pop();
      return onto(ahead) ? null : { spots: ahead, ahead: true, all: ALL_OF.test(t.slice(b, spots[ni].at)) };
    }
    if (THE_WHOLE.test(t.slice(b)) && (!!onward || !spots.some((x) => x.at >= from && x.end <= a))) return null;
    const place = placeOf(t, spots, a, b).spots;
    // ("peeling paint on the bedroom door" is about the door)
    return place.length && place[0].at >= b && onto(place) ? null : { spots: place, ahead: false, all: false };
  };

  // "bathroom wall peeling, install sheetrock on kitchen wall": the bathroom's wall has nothing to do with the sheetrock
  const rocky = (a: number, b: number): boolean => {
    const { from, words } = sentenceOf(t, a);
    if (!ROCK.test(words)) return false;
    const piece = words.slice(words.lastIndexOf(",", a - from) + 1).split(",")[0], at = surfaceIn(t, spots, a, b);
    if (ROCK.test(piece) || !at.same || !at.spots.length || !(IS_WRONG.test(piece) || A_TRADE.test(piece))) return true;
    const its = [...words.matchAll(g(ROCK.source))].flatMap((m) => placeOf(t, spots, from + (m.index as number), from + (m.index as number) + m[0].length).spots);
    return !its.length || its.some((x) => at.spots.some((y) => y.id === x.id));
  };
  const itsHeight = (a: number): boolean => { const x = t.slice(Math.max(...[".", ";", ","].map((c) => t.lastIndexOf(c, a - 1))) + 1).split(/[.;,]/)[0]; return HOW_HIGH.test(x) && /\d|\bh(?:igh|eight)\b/.test(x); };
  const surfaces = [...t.matchAll(g(SURFACE))].map((m) => ({ m, a: m.index as number, b: (m.index as number) + m[0].length })).filter(({ m, a, b }) =>
    !(m[0].startsWith("ceiling") && itsHeight(a)) && (worn || BARE.test(sentenceOf(t, a).words) || (hqs && BARE.test(t.slice(Math.max(...[".", ";", ","].map((c) => t.lastIndexOf(c, a - 1))) + 1).split(/[.;,]/)[0]))) && !kept.some((k) => a < k.b && k.a < b) && !rocky(a, b) && !NEAR.test(t.slice(Math.max(0, a - 80), a)) && !hangsOn(t, a, said));
  if (hqs) {
    const onSheet = (k: string) => PARTNER_SHEET.some((p) => p.key === k);
    // the line for it, or "off" when that very line is switched off in Settings
    const pick = (room: Room, ...kinds: string[]): string | undefined => { const k = kinds.map((x) => `hqs_${room}_${x}`).find(onSheet); return k && (has.has(k) ? k : OFF); };
    const entry = (s: Spot): Entry => { const e = getOr<string, Entry>(rooms, idOf(s), () => ({ n: s.n })); e.n = Math.max(e.n, s.n); flat = true; return e; };
    for (const { m, a, b } of surfaces) {
      const { before, after } = said(a, b), words = `${before} ${after}`, wall = m[0].startsWith("wall");
      const hole = (/\bholes?\b/.test(words) || HOLE_IN.test(t.slice(0, a))) && !/\b(?:bubbl|chip|crack|peel|damag)\w*/.test(words), minor = /\bminor\b/.test(words);
      const found = surfaceIn(t, spots, a, b);
      if (found.loose && !IN_THE.test(t.slice(b, found.spots[0].at)) && ITS_SURFACE.test(t.slice(past(found.spots[0])))) { blank.push([a, b]); continue; }
      const where = roomsFor(about, wall ? "wall" : "ceiling", found, t, spots, a), many = wallCount(t, spots, a, b), among = where.reduce((n, s) => n + s.n, 0), apiece = many.every || APIECE.test(sentenceOf(t, a).words.replace(OF_A_COAT, " "));
      if (!found.same && found.spots.length && where.length) named.carried.set(wall ? "wall" : "ceiling", where);
      if (found.same) named.rooms.set(wall ? "wall" : "ceiling", [...(named.rooms.get(wall ? "wall" : "ceiling") || []), ...where]);
      for (const [i, s] of where.entries()) {
        let key: string | undefined;
        if (wall) {
          key = pick(s.room, ...(hole ? ["wall_hole"] : /\b(?:buckl|bulg)\w*/.test(words) ? ["wall_bulge"] : minor ? ["wall_minor"] : []), "wall");
          if (!key) continue;
          // (one number for two bedrooms is how many there are in all, unless the PO says each. More than four in a room is for a person to look at.
          // And all the walls of a hallway are its two long ones, or the whole hallway)
          const its: Walls = many.n ? (among > 1 && !apiece ? { n: Math.max(1, (where.length > 1 ? share(many.n, where.length, i) : many.n) / s.n), how: "unsure" } : { n: many.n, how: many.n > 4 || many.doubt ? "unsure" : "said" })
            : many.every && s.room !== "hall" ? { n: 4, how: many.doubt ? "each" : "unsure" } : many.every || m[0] === "walls" ? { n: 2, how: "many" } : { n: 1, how: many.doubt ? "unsure" : undefined }, e = entry(s);
          // the same wall in two sets of words is one wall, at the plain wall's price
          e.wall = { ...moreWalls(e.wall, its), key: e.wall && e.wall.key !== key ? pick(s.room, "wall") || key : key };
        } else {
          // leaking now, not "after leak"
          const wetNow = /\b(?:leaking|leaks?|drip\w*)\b/.test(after.replace(DRY, "")) || /\b(?:leaking|dripping)\s+(?:\w+\s+){0,2}$/.test(before) || /\bactive\s+leaks?\s+(?:\w+\s+){0,3}$/.test(before.replace(DRY, "")) || /(?:^|[^a-z\s]|\b(?:water|active|hqs|is|a|the)\b)\s*leaks?\s+(?:coming\s+)?(?:from|through|in)\s+(?:\w+\s+){0,2}$/.test(before);
          const leak = wetNow ? pick(s.room, "ceiling_leak") : undefined;
          // (the sheet has no hallway ceiling: the hallway's own line is the one that covers it)
          key = leak || pick(s.room, ...(/\b(?:mold[ys]?|mildew\w*)\b/.test(words) ? ["ceiling_mold"] : hole ? ["ceiling_hole"] : minor ? ["ceiling_minor"] : []), "ceiling", ...(s.room === "hall" ? ["room"] : []));
          if (!key) continue;
          const e = entry(s);
          // ("2 bedroom ceilings": a room has one, so that is two bedrooms)
          if (m[0] === "ceilings" && where.length === 1) { const lead = t.slice(0, s.at), many = lead.match(/(?:^|[^\w#])(\d|two|three|four|both)\s+$/); if (many && !NOT_COUNT.test(lead.slice(0, lead.length - many[0].length + 1))) e.n = Math.max(e.n, Math.min(6, num(many[1]))); }
          if (leak) e.leak = leak; else e.ceiling = e.ceiling && e.ceiling !== key ? pick(s.room, "ceiling") || key : key;
        }
        const e = rooms.get(idOf(s));
        if (e) e.said = [...(e.said || []), sentenceOf(t, a).from];
        blank.push([a, b]);
      }
    }
    // the trades with no wall or ceiling to them ("bathroom scrape plaster paint") mean the whole room
    for (const m of runs) {
      // "scrape plaster paint kitchen ceiling, bathroom, hallway": the rooms after that ceiling are on the list too
      const b = (m.index as number) + m[0].length;
      for (let k = spots.findIndex((s) => s.at >= b); k >= 0 && k + 1 < spots.length && LIST_ON.test(t.slice(past(spots[k]), spots[k + 1].at)) && (k > 0 && spots[k - 1].at >= b || THROUGHOUT.test(t.slice(b, spots[k].at))); k++) {
        const s = spots[k + 1];
        if (/^\s*(?:[.,;]|and\b|$)/.test(t.slice(past(s))) && !rooms.get(idOf(s))?.said && pick(s.room, "room")) entry(s).whole = true;
      }
      const at = roomsOf(m), { from, words } = sentenceOf(t, m.index as number), aSurface = A_SURFACE.test(words), full = !aSurface && WHOLE_JOB.every((x) => x.test(m[0]));
      if (!at) continue;
      // ("bathroom wall peeling. Plaster and paint bathroom" is that wall again, not the whole bathroom beside it)
      const place = at.spots.length ? at.spots : !spots.length && !aSurface && about.only && !(about.thing && !/plaster|skim|spackl|patch/.test(m[0])) && !about.seen.has("wall") && !about.seen.has("ceiling") ? [about.only] : [];
      for (const s of place) {
        const before = rooms.get(idOf(s))?.said;
        if (!pick(s.room, "room") || !(at.all || full || !before || (at.ahead && before.every((x) => x >= from)))) continue;
        const e = entry(s); e.whole = true; e.full = e.full || full || at.all;
      }
    }
  }
  if (hqs) for (const x of listed) if (PARTNER_SHEET.some((p) => p.key === `hqs_${x.room}_room`)) { const e = getOr<string, Entry>(rooms, idOf(x), () => ({ n: x.n })); e.whole = true; flat = true; }
  wetIn(listed.filter((x) => !rooms.has(idOf(x))));
  for (const { a, b } of surfaces) wetIn(surfaceIn(t, spots, a, b).spots.filter((x) => !rooms.has(idOf(x))));
  for (const m of runs) wetIn((roomsOf(m)?.spots || []).filter((x) => !rooms.has(idOf(x))));
  // "plaster and paint bedroom walls, living room and kitchen": the rooms after those walls are on the list too
  if (!hqs) for (const m of runs) {
    const b = (m.index as number) + m[0].length;
    for (let k = spots.findIndex((s) => s.at >= b); k >= 0 && k + 1 < spots.length && LIST_ON.test(t.slice(past(spots[k]), spots[k + 1].at)) && (k > 0 && spots[k - 1].at >= b || THROUGHOUT.test(t.slice(b, spots[k].at))); k++)
      if (/^\s*(?:[.,;]|and\b|$)/.test(t.slice(past(spots[k + 1])))) wetIn([spots[k + 1]]);
  }
  // ("repair bathroom after leak" is that bathroom's plaster and paint)
  for (const m of t.matchAll(g(`\\b(?:repair\\w*|restor\\w*|redo|fix)${DETS}\\s+(?=${ROOM_SRC}\\b(?!\\s*(?:'s\\s*)?(?:\\d\\s+)?(?:${ANY_THING.source})))`))) { const ni = spots.findIndex((s) => s.at >= (m.index as number)); if (ni >= 0) wetIn(groupAhead(t, spots, ni)); }
  const dry = new Map(wet), rocks = [...t.matchAll(g(ROCK.source))].map((m): Rock => {
    const a = m.index as number, piece = t.slice(Math.max(...[".", ";", ","].map((c) => t.lastIndexOf(c, a))) + 1).split(/[.;,]/)[0];
    return { spots: placeOf(t, spots, a, a + m[0].length).spots, on: (["wall", "ceiling"] as const).filter((x) => (/^(?:pop|stip)/.test(m[0]) ? x === "ceiling" : new RegExp(`\\b${x}s?\\b`).test(piece))) };
  });
  for (const x of rocks) wetIn(x.spots);

  const left = leftIn(t, spots, kept, blank, said);
  for (const x of left) if (x.at && x.room && (/^doors?(?:\s+hinges?)?$/.test(x.noun) || (x.noun === "hinge" && elsewhereIn(sentenceOf(t, x.at[0]).words).has("hinge"))) && !IS_THE_FRONT.test(t.slice(0, x.at[0]))) { blank.push(x.at); x.held = true; }
  for (const h of kept) if (h.ask) blank.push([h.a, h.b]);
  // (a sentence of them, or its own part of one: "kitchen walls and ceiling need paint, kitchen door and frame need paint")
  const trim: Trim[] = !hqs ? [] : [...t.matchAll(/[^.;]+/g)].flatMap((m) => (onlyTrim(m[0]) ? [m] : [...t.matchAll(/[^.;,]+/g)].filter((x) => (x.index as number) >= (m.index as number) && (x.index as number) < (m.index as number) + m[0].length))).flatMap((m) => {
    const from = m.index as number, to = from + m[0].length, thing = onlyTrim(m[0]) ? m[0].match(THING_NAMED) : null;
    if (!thing || kept.some((k) => k.p && k.a < to && from < k.b)) return [];
    const a = from + (thing.index as number), at = spots.find((x) => x.at >= from && x.end <= to) || placeOf(t, spots, a, a + thing[0].length, "thing").spots[0] || about.only;
    const words = m[0].replace(SMALL_TALK, " ").replace(/\s+/g, " ").replace(/^[\s,:()&-]+|[\s,:(&-]+$/g, ""), all = at && !A_ROOM.test(words) ? `${ROOM_NAME[at.room]}: ${words}` : words;
    return [{ at: [from, to] as Span, what: (all.charAt(0).toUpperCase() + all.slice(1)).replace(/\u2024/g, ".").slice(0, 120).trim(), noun: thing[0].replace(/s$/, ""), id: at?.id || "" }];
  });
  // ("paint bathroom door. Replace kitchen outlet": the bathroom is painted in, and nothing in the kitchen is. null: one of its sentences can't be told)
  let dabs: Dab[] | null = [];
  for (const m of t.matchAll(/[^.;]+/g)) {
    const from = m.index as number, to = from + m[0].length, open = runs.filter((r) => r.index >= from && r.index < to && !blank.some(([x, y]) => r.index < y && x < r.index + r[0].length));
    if (!open.length || !dabs) continue;
    if (justThings(m[0])) {
      const thing = m[0].match(THING_NAMED), a = from + (thing?.index || 0), its = spots.filter((x) => x.at >= from && x.end <= to), at = its.length || !thing || THE_FRONT.test(m[0]) ? its : placeOf(t, spots, a, a + thing[0].length, "thing").spots.slice(0, 1);
      // ("Paint closet doors" under "Paint 2 bedrooms" is one line of its own, and the front door is in neither of them. With no room said it is in
      // the one room the PO names, on the row that names it as well as on the one that doesn't)
      dabs.push({ at: [from, to], ids: THE_FRONT.test(m[0]) ? (NEW_DOOR.test(m[0]) || ORDERED.test(m[0].slice(0, m[0].search(THE_FRONT))) ? [] : [["front|", 1]]) : its.length ? its.map((x) => [x.id, x.n]) : at.length ? at.map((x) => [x.id, 1]) : about.only ? [[about.only.id, 1]] : [] });
    } else if (!A_SURFACE.test(m[0]) && !open.some((r) => roomsOf(r)?.spots.length)) dabs = null;
  }
  const beside = besideIn(t, spots), painting = new Map([...new Set([...wet.keys()].map((id) => id.split("|")[0]))].map((room) => [room, ofKind(wet, room, beside)]));
  let rest = t;
  for (const [a, b] of blank) if (b > a) rest = rest.slice(0, a) + "~" + " ".repeat(b - a - 1) + rest.slice(b);
  // (nothing of theirs in it: the other reader gets the words exactly as they came)
  return {
    asked, two, mends: counts.has("hqs_front_fix"), counts, rooms, rest: blank.length || flat || (/\s[-\u2010-\u2015\u2212]+\s/.test(text) && t.includes(";") && !text.includes(";")) ? pointed(rest) : text, flat, named,
    wet: OTHER_ROOMS.test(t) ? 0 : [...painting.values()].reduce((x, y) => x + y, 0) || (rooms.size ? 1 : 0), wetIn: painting, painted: things.some((h) => RULES.get(h.p.key)?.paint), place: things.some((h) => RULES.get(h.p.key)?.paint && RULES.get(h.p.key)?.place), beside,
    left, t: rest, trim, wetIds: wet, dry, rocks, dabs: OTHER_ROOMS.test(t) ? null : dabs,
  };
}

// What the PO says NOT to do, what somebody else is doing, and what is done
// already: named on the PO, and never billed.
const DOING = "(?:paint|plaster|scrap|prim|skim|spackl|patch|replac|repair|install|fix|remov|touch|includ)\\w*";
const DONE = "(?:done|painted|plastered|repaired|replaced|fixed|installed|completed|scraped|removed)";
const ENDS = `(?=[.;,\\n]|\\bbut\\b|\\b(?:and|then)\\s+(?:then\\s+|please\\s+)?${DOING}|$)`;
const NOT_ASKED = [
  `\\b(?:(?:do|does|will|should|must)\\s+not|don'?t|doesn'?t|won'?t|no\\s+need\\s+(?:to|for))\\s+(?:(?:need|have|want|require)\\s+(?:(?:to|be|any|a|an|new|the)\\s+)*)?${DOING}[^.;,\\n]*?${ENDS}`,
  `\\bno\\s+(?:more\\s+|other\\s+|additional\\s+)?(?:work|paint(?:ing)?|plaster(?:ing)?|scrap(?:e|ing)|prim(?:er|ing)|repairs?|replacements?)\\b[^.;,\\n]*?${ENDS}`,
  `\\b(?:tenants?|residents?|owners?|super(?:intendent)?s?|management|maintenance|others?|someone\\s+else)\\s+(?:will|to|(?:is|are)\\s+going\\s+to)\\s+(?:(?:be|the|their|own|it)\\s+)*(?:paint|plaster|scrap|prim|replac|install|suppl|provid|handl|do\\b)\\w*[^.;,\\n]*?${ENDS}`,
  `[^.;,\\n]*?\\b(?:(?:is|are|was|were|looks?|seems?)\\s+(?:all\\s+|still\\s+)?(?:fine|ok(?:ay)?|good(?!\\s+(?:only|for))|in\\s+(?:good|fair)\\s+(?:condition|shape)|intact|undamaged|not\\s+damaged)|(?:was|were|has\\s+been|have\\s+been|got)\\s+(?:just\\s+|recently\\s+)?${DONE}|already\\s+(?:been\\s+)?${DONE}|${DONE}\\s+already|not\\s+(?:needed|required|necessary|included|part\\s+of|in\\s+scope)|no\\s+longer\\s+(?:needed|required)|by\\s+others)\\b[^.;,\\n]*?${ENDS}`,
].map((src) => new RegExp(src, "gi"));
// ("bathroom ceiling leak has been repaired": the leak is done, the ceiling isn't)
export const askedFor = remember((text: string): string => NOT_ASKED.reduce((t, re) => t.replace(re, (m) => (/\bleak/i.test(m) ? m : " ")), (text || "").replace(/[\u2018\u2019\u02bc]/g, "'")));

// "Plaster only, do not paint": the PO takes the painting out, and asks for it nowhere else
const NO_PAINT = /(?:\b(?:not|no|without)|n't)\s+(?:(?:need|have|want|to|be|any|include|includes|including)\s+)*(?:re\s?)?paint(?:ing)?\b([^.;,\n]*)|\bpaint(?:ing)?\s+(?:is\s+)?(?:not\s+(?:needed|required|necessary|included|part|in\s+scope)|by\s+others)|\b(?:tenants?|residents?|others?)\s+(?:will|to)\s+paint\b/i;
export const noPaint = (texts: string[]): boolean => !texts.some((x) => /\bpaint/i.test(askedFor(x))) && texts.some((x) => {
  const m = (x || "").replace(/[\u2018\u2019\u02bc]/g, "'").match(NO_PAINT), room = m?.[1]?.toLowerCase().match(A_ROOM)?.[0];
  return !!m && (!room || askedFor(x).toLowerCase().includes(room));
});

// "Plaster/Paint", "Patch and paint as needed": a row that names the trade and nothing else
const ONLY_TRADES = new RegExp(`^(?:[^a-z]|${TRADE.replace("(?:\\s+coat(?:s|ing)?\\b)?", "")}|\\b(?:hqs|hsq|nspire|and|or|the|as|if|needed|required|only|work|job|all|coat(?:s|ing)?|finish|areas?|affected)\\b)+$`);
export const onlyTrades = (text: string): boolean => { const t = tidy(text); return A_TRADE.test(t) && ONLY_TRADES.test(t.replace(COATS, " ")); };

// "Paint building hallways, 2 coats. Paint to be white semi gloss": the second sentence says how, and nothing more to paint.
// (a hallway's own walls and ceiling are in its price; a radiator's room is not)
const MORE_TO_PAINT = new RegExp(`\\b${ROOM_SRC}\\b|${THING}|\\b(?:rooms?|lobb(?:y|ies)|stair\\w*|steps|treads?|risers?|mail\\s*box(?:es)?|bulkheads?|elevators?|vestibules?|basements?|cellars?|roofs?|apartments?|apts?|units?|gates?|fences?|exterior|facade|walkways?)\\b`);
const ON_FLOORS = /\b(?:\d{1,2}(?:st|nd|rd|th)?|two|three|four|five|six|all|each|every|top|ground|first|second|third|fourth|fifth|sixth)\s+(?:floors?|levels?)\b|\b(?:floors?|levels?)\s+\d{1,2}\b/g;
const HOW_PAINTED = /\b(?:coats?|white|colou?rs?|(?:semi\s*)?gloss\w*|flat|eggshell|satin|matte|latex|oil\s*based|match\w*|sheen|finish\w*)\b/;
const noMoreToPaint = (rest: string, place: boolean): string => rest.split(/([.;\n])/).map((x) => {
  const t = x.toLowerCase().replace(ON_FLOORS, " ");
  // (a row that only says "Paint" is another matter: see itsOwn)
  if (A_TRADE.test(t)) return MORE_TO_PAINT.test(t) || !(HOW_PAINTED.test(t) || (place && A_SURFACE.test(t))) || (!place && A_SURFACE.test(t)) ? x : x.replace(new RegExp(TRADES.source, "gi"), " ").replace(new RegExp(COATS.source, "gi"), " ");
  return x.replace(new RegExp(COATS.source, "gi"), " ");
}).join("");

// "Paint bathroom and front door", "front door, hallway and walls to be painted": the
// door is on the painter's list, and no new one is ordered
const LISTED_DOOR = /(^|[,&(~/+]|\s[-\u2010-\u2015]+(?=\s+(?:all\s+)?doors?\b[^.;\n]*\b(?:walls?|ceilings?)\b)|\b(?:and|plus|including|incl|with)\b)(\s*(?:(?:the|a|an|all|both|old|existing|\d|one|two|three|four|front|entrance|entry|apartment|apt|main|unit|exterior|outside|interior|inside|metal|steel|wood(?:en)?|lobby|basement|exit|fire)\s+)*doors?\b(?:(?:\s*(?:,|&|\band\b)\s*|\s+)(?:(?:the|its|their)\s+)?(?:frames?|jambs?|trims?|casings?|moldings?)\b)*)(?=\s*(?:$|[,&)/+]|(?:and|plus|with|including)\b|(?:on\s+)?(?:both|all|inside|outside|interior|exterior|one)\s+sides?\b|(?:in|inside|of|at|throughout)\s+(?:(?:the|all|both|his|her|their|entire|whole|\d|two|three|four)\s+)*(?:apartment|apt|unit|\w+\s?rooms?|rooms?|kitchens?|hall\s*ways?)\b))/gi;
const AN_ORDER = new RegExp(`\\b(?:re\\s?)?(?:${TO_DO}|sand(?:ed|ing)?|touch\\s*up)\\b`, "gi"), PAINTS = /^(?:re\s?)?(?:paint|plaster|scrap|sand|prim|patch|skim|spackl|touch)/i, OLD_PAINT = new RegExp(`\\b${WORN_PAINT}`, "gi");
const ON_THE_LIST = new RegExp(`${MORE_TO_PAINT.source}|${SURFACE}`, "i");
const TO_BE_PAINTED = new RegExp(`^(?:[\\s,&~]|\\b(?:and|plus|the|all|both|\\d|${ORDINAL})\\b|\\b${ROOM_SRC}\\b|${SURFACE}|${THING.replace("window\\s*sills?", "windowsills?")})*(?:\\b(?:(?:needs?|needing|to|be|must|should|has|have|is|are|requires?|all|both|get|a|new|fresh|coats?|of|\\d|scraped?|sanded|primed|plastered|and)\\b[\\s,]*)+(?:re\\s?)?paint|(?:re\\s?)?paint(?:ing)?\\s*$)`, "i");
const ASKED_AFTER = /^\s*(?:[,&:\u2010-\u2015-]+|and\b)?\s*(?:(?:the|its|it|that|which|frames?|jambs?|locks?|hinges?|hardware|is|are|was|were|to|be|been|got|a|badly|very|needs?|needing|must|should|has|have|both|all|also|and)\s+)*(?:replac\w*|installed|missing|broken|busted|damaged|rott\w*|bent|new|kicked\s+in)\b\s*(?:$|[,&]|(?:and|when|one|it|them|asap|needed|required)\b|(?:by|from|during|due|since|after|because)\b(?!\s+(?:(?:to|of|the|a|an|old|recent|active|heavy|upstairs|above|bathroom)\s+)*(?:water|leak\w*|flood\w*|moisture|steam|humidity|mold|mildew|pipes?)\b))/i;
// ("paint bathroom and front door. Needs replacement", "… - replace"), and "need front door and painting"
const ASKED_NEXT = /^\s*(?:please\s+)?(?:(?:it|door|this|is|was|got|needs?|must|should|has|have|to|be|been|a|install|provide|supply|furnish|order)\s+)*(?:replac(?:e|ed|ement|ing)|new\s+(?:(?:front|entrance|entry|apartment|apt)\s+)?(?:one|door)|broken|missing|damaged|busted)(?:\s+(?:it|one|door|asap|needed)\b)*(?:\s+(?:by|due|from|with)\b[^]*)?\s*$/i;
const ORDERED = /\b(?:needs?|needed|needing|wants?|wanted|requires?|requests?|requested|requesting|orders?|ordered)\s+(?:(?:a|an|the|new|one|1|2|two|front|entrance|entry|apartment|apt|main|unit|metal|steel|fire|exterior|interior)\s+)*$/i, AND_PAINTING = /^\s*(?:,|&|\+|and\b|plus\b)\s*(?:re\s?)?paint(?:ing)?\b/i;
// "peeling paint on bathroom ceiling and door": the door's as well; "painting. Doors and trim included": painted, like the rest
// (word by word: a pattern that could read "front" or "frame" two ways would take forever on a long list of them)
const A_PAINTED_WORD = /^(?:and|the|all|both|\d|two|three|four|1st|2nd|3rd|4th|first|second|third|fourth|master|back|rear|front|left|right|middle|small|big|large|entrance|entry|apartment|apt|interior|bath|bed|living|dining|family|wash|rest|rooms?|(?:bath|bed|living|dining|wash|rest)rooms?|bdrms?|br|kitchens?|halls?|ways?|hallways?|corridors?|foyers?|walls?|ceilings?|doors?|closets?|cabinets?|windows?|sills?|frames?|jambs?|casings?|trims?|moldings?|baseboards?|radiators?|covers?|pipes?|risers?|heat|steam|vanity|vanities|shel(?:f|ves|ving)|ledges?|railings?|hand|(?:hand)?rails?|banisters?|medicine|linen)$/i;
const onlyPainted = (words: string, more = /^$/): boolean => words.split(/[\s,&/()]+/).every((w) => !w || A_PAINTED_WORD.test(w) || more.test(w));
const PEELS_ON = new RegExp(`\\b${WORN_PAINT}\\s+(?:(?:is|was|found|noted|observed|visible|present)\\s+)*(?:on|at|in|of|off|from|around|throughout|along)\\b`, "gi");
const peelingOn = (words: string): string => { const m = [...words.matchAll(PEELS_ON)].pop(), on = m ? words.slice((m.index as number) + m[0].length) : ""; return onlyPainted(on) ? on : ""; };
const INCLUDED_AT = /\b(?:(?:are|is|to|be)\s+){0,3}includ(?:ed|ing)\b/i, SAYS_INCLUDED = /\b(?:includ(?:e|es|ed|ing)|also|too|as\s+well)\b/i, INCLUDED_WORD = /^(?:please|also|too|as|well|are|is|to|be|includ(?:e|es|ed|ing))$/i;
const isIncluded = (after: string): boolean => { const at = after.search(INCLUDED_AT); return at >= 0 && onlyPainted(after.slice(0, at)); };
// ("paint bathroom, front door, smoke detector": three jobs, nobody paints a detector)
const NEVER_PAINTED = /\b(?:locks?|locksets?|cylinders?|peep\s*holes?|closers?|chimes?|bells?|intercoms?|detectors?|alarms?|outlets?|receptacles?|switch(?:es)?|gfcis?|lights?|lighting|fixtures?|sinks?|faucets?|(?:bath)?tubs?|toilets?|showers?|refrigerators?|fridges?|stoves?|ovens?|hoods?|mirrors?|guards?|screens?|blinds?|shades?|tiles?|batter(?:y|ies))\b/i, IS_PAINTED = new RegExp(`${SURFACE}|\\b${PAINTABLE}`, "i");
const aJobItself = (before: string, after: string): boolean => {
  const next = after.replace(/^\s*(?:(?:,|&|\band\b)\s*)+/i, "").split(/[,&]|\band\b/i)[0];
  return NEVER_PAINTED.test(next) && !/paint/i.test(next) && !IS_PAINTED.test(before.split(/,|\band\b/i).pop() || "");
};
const PAINTED_NEXT = new RegExp(`^\\s*(?:,|&|and\\b)\\s*(?:and\\s+)?(?:(?:the|all|both|${ORDINAL}|${ROOM_SRC})\\s+)*(?:${SURFACE}|frames?|trims?|jambs?|closets?|windows?|sills?|baseboards?|moldings?|radiators?|${ROOM_SRC}\\s*(?:$|[,&]))`, "i");
// "front door rusted, scrape and paint": what it needs is said right behind it
const SPOILED = /\b(?:broken|missing|damag\w*|bust\w*|rott\w*|bent|holes?|crack\w*)\b/i;
// (a bedroom's or a closet's door stays where it is: without it the words would ask for the whole bedroom)
const A_ROOMS_DOOR = new RegExp(`(?:\\b${ROOM_SRC}|\\b(?:closets?|cabinets?|vanity|pantry|interior|bi\\s?folds?|shower|oven|stove|refrigerator|fridge|screen|storm))(?:'?s)?\\s*[:\\u2013-]?\\s+(?:(?:entrance|entry|\\d|#\\d)\\s+)*$`, "i");
const DOOR_THEN_PAINT = new RegExp(`\\bdoors?(?=(?:\\s+(?:and\\s+frames?|frames?|is|has|have|are|a|some|very|badly|rust\\w*|peel\\w*|chip\\w*|flak\\w*|paint|stain\\w*|scratch\\w*|faded|dirty)\\b)*\\s*[,:(\\u2013-]*\\s*(?:(?:please|needs?|to|be|apply|scrap\\w*|sand\\w*|prim\\w*|clean\\w*|touch\\s*up|and|then|a|new|fresh|coats?|of|\\d|two)\\b[\\s,]*)*(?:re\\s?)?paint(?:ed|ing)?\\b(?!\\s+(?:(?:the|all|both|entire|whole|\\d|one|two|three|four)\\s+)*(?:${ROOM_SRC}|${SURFACE}|${THING}|apartment|apt|unit)))`, "gi");
const lastOrder = (words: string): string => (words.replace(OLD_PAINT, " ").match(AN_ORDER) || []).pop() || "";
// (own: an HQS PO is read. "Bedroom: ceiling peeling, door chipped, scrape and paint": with that door gone the last words would ask for the
// whole bedroom, so a door that is all its part of the sentence paints stays in, as a painted one)
const A_FRONT = /\b(?:front|entrance|entry|apartment|apt|main|unit|exterior|outside|lobby|basement|exit|fire|metal|steel|roof)\b/i;
const HEADS_IT = new RegExp(`\\b${ROOM_SRC}(?:\\s*#?\\d{1,2})?\\s*[:\\u2010-\\u2015-]+\\s*(?:(?:the|a|both|all|\\d)\\s+)*$`);
const PAINT_AT_ONCE = new RegExp(`^[^a-z]*(?:(?:${ORDINAL})\\s+)?${ROOM_SRC}(?:\\s*#?\\d{1,2})?\\s*[:\\u2010-\\u2015-]*\\s*${TRADES.source}\\s+(?:(?:the|a|both|all|\\d)\\s+)*$`);
const painted = (s: string, at: number, m: string): string => {
  const a = at + (m.match(/^\s*,/)?.[0].length || 0), lead = s.slice(s.lastIndexOf(",", a - 1) + 1, a).toLowerCase(), [its0, next = ""] = s.slice(at + m.length).toLowerCase().split(",");
  // ("front door, scrape and paint": the work stands behind the comma)
  const words = `${lead} ${its0}${!/[a-z]/.test(its0) && A_TRADE.test(next) && !/[a-z]/.test(next.replace(TRADES, " ").replace(NEEDS, " ")) ? next : ""}`;
  const its = (A_TRADE.test(words) || LOOKS_WORN_AT_ALL.test(words)) && !A_SURFACE.test(words) && !A_PART_NAMED.test(words) && (!A_ROOM.test(words) || (HEADS_IT.test(lead) && !A_TRADE.test(lead)) || PAINT_AT_ONCE.test(lead.replace(SMALL_TALK, " ")));
  // ("bathroom ceiling and door need paint": it stands on the list, behind the ceiling)
  const onList = !its && /^doors?$/i.test(m) && A_SURFACE.test(s.slice(0, at).toLowerCase());
  return its || onList ? ` ${A_FRONT.test(m) && !A_FRONT.test(lead) ? "front " : ""}${OWN_DOOR}${/doors\b/i.test(m) ? "s" : ""} ` : " ";
};
const PAINT_A_DOOR = new RegExp(`(${TRADE}\\s+(?:(?:the|all|both|a|\\d)\\s+)*)(doors?)\\b`, "gi");
// (dxxl: "paint bathroom and front door". The front door stands on that list, and is a job of its own beside a bathroom that has its price)
const ON_A_LIST = "dxxl", LISTED_ONE = g(`[^.;]*\\b${ON_A_LIST}\\b[^.;]*[.;]?`), MARKS = /\s*\bdxx(?:rs?|l)\b/g;
export const noPaintedDoor = (text: string, own = false): string => {
  if (!/paint/i.test(text) || !/\bdoor/i.test(text)) return text;
  const fronts = new Set<string>();
  const said = text.replace(/[^\S\n]+/g, " ").split(/([.;\n])/).map((s, i, all) => {
    if (i % 2 || !/\bdoor/i.test(s)) return s;
    if (!/paint/i.test(s)) return SAYS_INCLUDED.test(s) && onlyPainted(s, INCLUDED_WORD) && /^(?:re\s?)?paint/i.test(lastOrder(all[i - 2] || "")) ? s.replace(/\b(?:(?:front|entrance|entry|apartment|apt|interior|closets?|all|the)\s+)*doors?\b/gi, " ") : s;
    if (own) s = s.replace(PAINT_A_DOOR, (m, lead: string, door: string, at: number, now: string) => { const its = painted(now, at + lead.length, door).trim(); return its ? lead + its : m; });
    return s.replace(DOOR_THEN_PAINT, (m, ...x) => {
      const at = x.find((y) => typeof y === "number") as number, before = s.slice(0, at).split(/,/).pop() || "";      // ("replace front door, scrape and paint" is a new one)
      return (before.replace(OLD_PAINT, " ").match(AN_ORDER) || []).some((o) => !PAINTS.test(o)) || SPOILED.test(before) || A_ROOMS_DOOR.test(before) || (ORDERED.test(before) && AND_PAINTING.test(s.slice(at + m.length))) ? m : own ? painted(s, at, m) : " ";
    }).replace(LISTED_DOOR, (m, sep: string, _door: string, at: number, now: string) => {
      const said = now.slice(0, at), before = said.replace(OLD_PAINT, " "), after = now.slice(at + m.length), order = lastOrder(said);
      const peels = peelingOn(said);
      // ("paint, front door, lock": three jobs)
      if (!peels && /^\s*,\s*$/.test(sep) && aJobItself(said, after)) return m;
      // ("peeling paint on bathroom ceiling, front door" may well be two jobs; "on walls, ceiling, front door" is one)
      const listed = ON_THE_LIST.test(peels) && (!/^\s*,\s*$/.test(sep) || /[,&/]|\band\b/i.test(peels.trim()) || PAINTED_NEXT.test(after)) ? true : order ? PAINTS.test(order) && (ON_THE_LIST.test(before.slice(before.lastIndexOf(order) + order.length)) || isIncluded(after)) : TO_BE_PAINTED.test(after);
      if (!listed || ASKED_AFTER.test(after) || (!after.trim() && ASKED_NEXT.test(all[i + 2] || ""))) return m;
      const its = own ? painted(now, at, m) : " ";
      if (own && !its.trim() && !A_FRONT.test(m) && A_SURFACE.test(said.toLowerCase())) return m.replace(/\bdoor(s?)\b/i, `${OWN_DOOR}$1`);
      if (own && !its.trim() && A_FRONT.test(m)) fronts.add(ON_THE_LIST.test(peels) ? `front ${OWN_DOOR} ${ON_A_LIST} peeling; ` : `paint front ${OWN_DOOR} ${ON_A_LIST}; `);
      return /^[(~]$/.test(sep) ? `${sep} ` : own && /^\s*,/.test(m) ? `,${its}` : its;
    });
  }).join("");
  return [...fronts].join("") + said;
};

// "Front door" on a row under "Paint front door": the row is the door in that sentence, and nobody ordered a new one. So
// it reads "paint front door" as well, unless the PO says anywhere that this door is broken or is to be replaced. The same for a vanity and the cabinets
const DOOR_NAMED = new RegExp(`^(?:[^a-z]|\\b(?:the|a|an|both|all|old|existing)\\b|\\b(?:pre|hqs|hsq|nspire)\\b(?:[^a-z]+(?:inspection|failures?|failed|repairs?|items?|work)\\b)*)*((?:(?:entrance|entry|apartment|apt|main|unit|building|lobby|basement|interior|metal|steel|closets?|cabinets?|vanity|${ORDINAL}|${ROOM_SRC}(?:\\s*#?\\d)?)\\s+)*(?:doors?|vanity|cabinets?))[^a-z]*$`);
const A_DOOR = g(`(?:\\b(?:front|entrance|entry|apartment|apt|main|unit|building|lobby|basement|interior|metal|steel|closets?|cabinets?|vanity|${ROOM_SRC}(?:\\s*#?\\d)?)\\s+)*\\b(?:doors?|vanity|cabinets?)\\b`), KIND_OF_DOOR = /\b(?:closet|cabinet|vanit|lobby|basement|building|front|entrance|entry|apartment|apt|main|unit)/;
const whichDoor = (words: string, room = ""): string => { const k = words.match(KIND_OF_DOOR)?.[0], its = words.match(A_ROOM)?.[0] || room; return k ? (/closet|cabinet|vanit|lobby|basement|building/.test(k) ? k : "front") : its ? its.replace(/\W|s$/g, "").slice(0, 4) : ""; };
const DOOR_WANTED = new RegExp(`${WANTED.source}|\\boff\\b`), NOT_ITSELF = new RegExp(`^\\s*${DOOR_PART}`);
const THIS_DOOR = /\b(?:doors?|vanity|cabinets?)\b/i;
// ("Paint hallway" and "Door" run together into "Paint hallway Door": two rows of the PO, and no sentence about that door)
const ranOn = (text: string, row: string): boolean => {
  if (!/^[A-Z]/.test(row) || (text.match(/[a-z]{4,}/gi) || []).every((w) => /^[A-Z]/.test(w))) return false;
  for (let at = text.indexOf(row); at >= 0; at = text.indexOf(row, at + 1)) {
    const before = text.slice(0, at).split(/[.;:\n]/).pop() || "";
    if (/^\s+[A-Z]/.test(text.slice(at + row.length)) || (/[a-z\d]\s+$/i.test(before) && /[a-z]/i.test(before.replace(TRADES_ONLY, " ")))) return true;
  }
  return false;
};
// ("HQS Inspection Failure Closet door" is the row "Closet door" under its heading)
const ITS_HEADING = /^\W*(?:pre\W*)?(?:h\.?q\.?s\b\.?|hsq\b|nspire\b)\W*(?:inspection\b\W*)?(?:(?:failures?|failed|repairs?|items?|work)\b\W*)?/i;
const noHeading = (row: string): string => row.replace(ITS_HEADING, ""), wordsAlone = (text: string): string => text.replace(/[^a-z\d]+/g, " ").trim();
const TRADES_ONLY = new RegExp(`${TRADE}|\\b(?:and|the|please|pre|hqs|hsq|nspire|inspection|failures?|failed|repairs?|items?|work)\\b`, "gi");
// (lines: each line of the PO by itself. "Clean up" under "Door" doesn't say that this door is only to be cleaned)
const doorTalk = remember((y: string) => {
  const its = (x: string): string[] => tidy(eachByItself(askedFor(x))).split(/[.;]/).flatMap((z) => jobsIn(z.trim())).map((z) => noHeading(z.trim())).filter(Boolean), all = its(y);
  return { y, all: wordsAlone(noHeading(tidy(askedFor(y)))), its: all, lines: y.includes("\n") ? y.split("\n").flatMap(its) : all };
});
const DOORS_READ = new Map<string, string>();       // (each line of a job is read against the same PO many times)
export const sameDoor = (text: string, around: string[], theirs = false): string => {
  if (!THIS_DOOR.test(text) || !around.some((x) => (theirs || /paint|scrap/i.test(x)) && THIS_DOOR.test(x))) return text;
  if (DOORS_READ.size > 1000) DOORS_READ.clear();
  return getOr(DOORS_READ, [`${theirs}`, text, ...around].join("\u0000"), () => readDoor(text, around, theirs));
};
// On a Fairstead or Boulevard job the row follows that sentence when it says the door sticks, is to be repaired, or has a broken lock as well:
// the sentence is read, and "Bathroom door" under it asks for nothing more
// ("Repairs needed: walls, door" is a heading with a door under it, and no order to repair that one)
const A_REPAIR = /\brepair(?:ed|ing)?\b(?!\s+(?:items?|work|list|orders?|needed|required|requests?)\b|\s*[:\u2010-\u2015-])|\b(?:needs?|some|minor|doors?|frames?)\s+repairs\b|\brepairs\s+(?:to|on|of)\b|\bfix(?!tur)\w*\b/, PART_OF_IT = new RegExp(`\\b${DOOR_PART}\\s+(?:on|of|for|to|from|at|in)\\s+(?:(?:the|a|an|his|her|their)\\s+)*$`);
const AN_APPLIANCE = /\b(?:refrigerators?|fridges?|freezers?|ovens?|stoves?|microwaves?|dishwashers?|showers?|tubs?|medicine|mail\s*box(?:es)?|elevators?|compactors?|screen|storm|garage|terrace|balcony|oven\s+and\s+stove)\s+$/;
const NEEDS_A_PART = new RegExp(`^\\s+(?:needs?|has|have|requires?|missing|without)\\s+(?:(?:a|an|the|its|no|new|broken|loose|missing|damaged|bad|worn|replacement)\\s+)*${DOOR_PART}`), A_NEW_PART = g(`\\b(?:replac\\w*|install\\w*|new|missing|provid\\w*|chang\\w*|swap\\w*)\\s+(?:(?:the|a|an|its|new|old|broken|existing|door)\\s+)*${DOOR_PART}`);
const onlyMends = (y: string, its: string): boolean => DOOR_FIX.test(y) || (A_REPAIR.test(y) && !NEW.test(y.replace(A_NEW_PART, " "))) || (its === "front" && /\b(?:loose|drag\w*)\b/.test(y) && !WANTED.test(y.replace(/\bloose\b/g, " ")));
const readDoor = (text: string, around: string[], theirs: boolean): string => {
  const talk = around.map(doorTalk);
  // (the point in "apt." ends nothing)
  return text.replace(/\b(apt|no|bldg|sq\s*ft)\./gi, `$1${POINT}`).split(/([.;\n])/).map((x, i) => {
    const row = noHeading(tidy(x).trim()), mine = i % 2 ? undefined : row.match(DOOR_NAMED)?.[1];
    if (!mine) return x;
    const its = whichDoor(mine), says = (ys: string[]): string[] => ys.filter((y) => !DOOR_NAMED.test(y)).flatMap((y) => [...y.matchAll(A_DOOR)].flatMap((m) => {
      const which = whichDoor(m[0], y.match(A_ROOM)?.[0]), after = y.slice((m.index as number) + m[0].length);
      if ((its && which && its !== which) || AN_APPLIANCE.test(y.slice(0, m.index))) return [];
      if (NOT_ITSELF.test(after) || (theirs && (NEEDS_A_PART.test(after) || PART_OF_IT.test(y.slice(0, m.index))))) return theirs ? ["part"] : [];
      return [A_TRADE.test(y) && !PLASTERS.test(y) && !DOOR_WANTED.test(y.replace(PAINTWORK, " ")) ? "paint" : theirs && onlyMends(y, its) ? "mend" : "more"];
    }));
    // The words that paint it have to be the PO's own sentence. A text with this very row on it is the rows: what they paint has a line already
    const beside = talk.filter((t) => t.its.includes(row)).flatMap((t) => t.its).filter((z) => z !== row), rows = talk.filter((t) => t.its.includes(row) || ranOn(t.y, noHeading(x.trim())));
    // (nor is one that only strings the rows together: "Paint apartment, Door")
    const about = talk.filter((t) => !rows.some((r) => r.all === t.all) && !beside.some((z) => A_TRADE.test(z) && [`${z} ${row}`, `${row} ${z}`].some((w) => t.all.includes(wordsAlone(w))))), own = about.flatMap((t) => t.its), said = says(own);
    const near = says(beside), mends = (y: string): boolean => y === "mend" || y === "part", byLine = theirs ? says(about.flatMap((t) => t.lines)) : [];
    if (byLine.length && [...byLine, ...said, ...near].every(mends)) return x.replace(/[a-z][^]*$/i, "");
    if (!said.includes("paint") || !said.every((y) => y === "paint" || mends(y)) || !near.every((y) => y === "part")) return x;
    // ("Paint closet door in bedroom" over the row "Closet door": it is that bedroom's)
    const how = [...new Set(own)].filter((y) => says([y]).includes("paint")), one = how.length === 1 && A_ROOM.test(how[0]) && justThings(how[0]) && [...how[0].matchAll(A_DOOR)].length === 1 ? how[0] : "";
    return x.replace(/[a-z][^]*$/i, (y) => one || `Paint ${y}`);
  }).join("").replace(/\u2024/g, ".");
};

// "Bathroom faucet leaking" over the row "Replace bathroom faucet" is one
// faucet: a new one when the PO asks for that outright, else the smaller price
const SAME_THING: [less: string, more: string][] = [["hqs_bath_faucet_fix", "hqs_bath_faucet"], ["hqs_bath_faucet_fix", "hqs_bath_sink"], ["hqs_bath_faucet", "hqs_bath_sink"], ["hqs_detector_battery", "hqs_detector"], ["hqs_kitchen_hood_loose", "hqs_kitchen_hood"],
  ["hqs_kitchen_gfi", "hqs_kitchen_gfi_new"], ["hqs_closet_rod", "hqs_closet_rod_bent"], ["hqs_kitchen_cabinet_door", "hqs_kitchen_cabinet_parts"], ["hqs_kitchen_cabinet_door", "fb_cabinet"], ["hqs_kitchen_cabinet_parts", "fb_cabinet"], ["hqs_front_fix", "door"]];
// A new cabinet has its doors, drawers and pulls in its price. Broken ones in a sentence that doesn't lead up to the new one may be another cabinet's
const CABINET_PART = /\bcabinets?\s*(?:doors?|drawers?|pulls?|knobs?|handles?)\b|\bdrawers?\b/;
export const noCabinetDoor = (text: string): string => text.replace(new RegExp(CABINET_DOOR.source, "gi"), " cabinet ");
export const cabinetOnly = (text: string): string => text.replace(new RegExp(CABINET_PART.source, "gi"), " cabinet ");
export const partsApart = (text: string): boolean => {
  const said = tidy(askedFor(text)).split(/[.;]/).filter((x) => x.trim()), whole = g(RULES.get("fb_cabinet")?.words.source || "$^");
  const at = said.findIndex((x) => NEW.test(x) && x.search(whole) >= 0);
  return said.some((x, i) => CABINET_PART.test(x) && i !== at && i !== at - 1);
};
export const sameWork = (a: string, b: string): boolean => a === b || SAME_THING.some(([x, y]) => (x === a && y === b) || (x === b && y === a));

// ---- two rows of a PO about one thing ----
const SOME_WORK = g(`\\b(?:${WRONG}|${TO_DO}|${NEEDS.source}|not|existing|old|please|front|entrance|entry|main|apartment|apt|unit)\\b`), A_PLACE = new RegExp(`^(?:${ROOM_SRC}|rooms?|#\\w+)$`);
const thingWords = (text: string): string[] => (tidy(askedFor(text)).replace(SOME_WORK, " ").match(/#?[a-z0-9]+/g) || []).filter((w) => !/^\d$/.test(w)).map((w) => w.replace(/(.{3})s$/, "$1"));
// a row that asks for something to be done, and one that names the thing and says nothing about it
export const asksForWork = (text: string): boolean => ACTS_ON.test(tidy(askedFor(text)));
export const onlyNames = (text: string): boolean => { const t = tidy(askedFor(text)); return !ANY_WORD.test(t) && !/\b(?:near|next\s*to|beside|behind|by|above|over|below|under|around|against|between|opposite|outside)\b/.test(t); };
// "Front door broken" beside "Replace front door": the first says nothing the second doesn't (but the room it is in, and never another room)
// What a row is about: its things and their kind, the rooms, and the place. How
// it is broken, by whom, or how badly makes no second job; another apartment,
// floor, building or entrance does.
const ON_DOORS = "(?:closers?|locks?|knobs?|doorknobs?|handles?|levers?|hinges?|strikes?|chains?|bolts?|peep\\s*holes?|viewers?|frames?|saddles?|sweeps?|bells?|chimes?|buzzers?)";
const ROW_THING = g(`${THING}|${SURFACE}|\\b(?:strikes?|levers?|panic|bells?|chimes?|buzzers?|saddles?|sweeps?|batter(?:y|ies)|smoke|carbon|monoxide|co|gf(?:c?i|ic)|mortise|cylinders?|electric|magnetic|exhaust|medicine|sliding|storm)\\b`);
const ONE_WORD: Record<string, string> = { fixture: "light", bulb: "light", alarm: "detector", receptacle: "outlet", gfci: "gfi", gfic: "gfi", fridge: "refrigerator", bathtub: "tub", doorknob: "knob", monoxide: "carbon", co: "carbon", chime: "bell", viewer: "peephole" };
const NO_THING = /\b(?:heat|hot\s+water|gas|mold\w*|mildew\w*|mice|mouse|rats?|roach\w*|pests?|power|smells?|odors?|elevators?|peel\w*|bubbl\w*)\b/g;
const NUMBERED: [string, RegExp][] = [["apt", /\b(?:apartments?|apts?|units?)\s*(?:no\b\s*)?#?\s*(\d+\s?[a-z]?|[a-z]\s?\d*)\b/g], ["bldg", /\b(?:bldgs?|buildings?)\s*(?:no\b\s*)?#?\s*(\d+\w?|[a-z])\b/g],
  ["floor", /\b(?:floors?|fl|levels?)\s*(?:no\b\s*)?#?\s*(\d+|[a-z])\b|\b(\d+)(?:st|nd|rd|th)\s+(?:floors?|fl|levels?)\b|\b(first|second|third|fourth|fifth|sixth|top|ground)\s+(?:floors?|fl|levels?)\b/g]];
const ELSE_WHERE: [string, RegExp][] = [["main", /\bmain\s+(?:entrance|entry|door)|\bbuilding'?s?\s+(?:front|main|entrance|entry|door)/], ["lobby", /\blobb(?:y|ies)\b/], ["vestibule", /\bvestibules?\b/], ["basement", /\b(?:basements?|cellars?|boiler)\b/], ["roof", /\b(?:roofs?|bulkheads?)\b/], ["stair", /\bstair\w*/],
  ["hall", new RegExp(`\\b(?:halls?|hall\\s*ways?|corridors?|landings?)\\s+(?:(?:fire|exit|entrance)\\s+)?(?:doors?|${ON_DOORS})\\b`)], ["rear", /\b(?:rear|back|side|yard|laundry|compactor|garage)\s+(?:(?:exit|entrance|entry|room)\s+)?doors?\b/]];
const AT_HOME = /\b(?:apartments?|apts?|units?|front)\b/, INSIDE_ONE = new RegExp(`\\b(?:closets?|cabinets?|interior|${ROOM_SRC})\\s+(?:\\w+\\s+)?doors?\\b`);
interface RowAbout { things: string[]; other: string[]; rooms: string[]; at: Map<string, string[]>; public: string[]; home: boolean; front: boolean; inside: boolean }
const rowAbout = remember((text: string): RowAbout => {
  let t = tidy(askedFor(text)).replace(/\boff\s+(?:of\s+)?(?:(?:the|its|their)\s+)?hinges?\b/g, " broken "); const at = new Map<string, string[]>();      // (a door off its hinges is a broken door, not hinges to replace)
  const all = t, elseWhere = ELSE_WHERE.filter(([, re]) => re.test(t)).map(([k]) => k);
  for (const [kind, re] of NUMBERED) t = t.replace(re, (...m) => { const v = (m.slice(1, -2).find((x) => typeof x === "string") as string || "").replace(/\s/g, ""); at.set(kind, [...(at.get(kind) || []), ORDER[v] || v]); return ` ${kind === "apt" ? "apartment" : ""} `; });
  // (the door is where its lock is: "closer on front door is broken" is a closer)
  const what = t.replace(g(`\\b(${ON_DOORS})\\s+(?:on|of|for|from|to|in|at)\\s+(?:the\\s+)?(?:\\w+\\s+){0,2}?doors?\\b`), "$1").replace(g(`\\bdoors?\\s+(?=(?:(?:mortise|lever|cylinder|dead|peep)\\s*)?${ON_DOORS}\\b)`), " ");
  const words = (re: RegExp): string[] => [...new Set((what.match(re) || []).flatMap((x) => x.split(/\s+/)).map((w) => w.replace(/(.{3})s$/, "$1")).map((w) => ONE_WORD[w] || w))];
  return { things: words(ROW_THING), other: words(NO_THING), rooms: spotsIn(t).map((s) => s.id), at, public: elseWhere, home: AT_HOME.test(t) && !elseWhere.includes("main"), front: new RegExp(FRONT_DOOR.source).test(t) && !elseWhere.length, inside: INSIDE_ONE.test(all) && !elseWhere.includes("hall") };
});
const oneRoom = (a: string, b: string): boolean => a === b || (a.split("|")[0] === b.split("|")[0] && (a.endsWith("|") || b.endsWith("|")));
const onePlace = (a: RowAbout, b: RowAbout): boolean =>
  (!a.rooms.length || !b.rooms.length || a.rooms.every((x) => b.rooms.some((y) => oneRoom(x, y))) || b.rooms.every((x) => a.rooms.some((y) => oneRoom(x, y))))
  && [...a.at].every(([k, vs]) => !b.at.has(k) || vs.some((v) => b.at.get(k)?.includes(v)))
  && (a.public.length && b.public.length ? a.public.some((x) => b.public.includes(x)) : !(a.public.length && b.home) && !(b.public.length && a.home))
  && !(a.front && b.inside && !b.front) && !(b.front && a.inside && !a.front);
// "Hallway light not working" names a room and nothing to paint in it; "paint bedroom" does
export const roomTalk = remember((text: string): "trade" | "thing" | "" => { const t = tidy(text); return A_TRADE.test(t) ? "trade" : new RegExp(THING).test(t) && !A_SURFACE.test(t) ? "thing" : ""; });
// "Touch up paint", "Plaster": a trade, and no room to do it in
export const noRoomSaid = remember((text: string): boolean => { const t = tidy(text); return A_TRADE.test(t) && !A_ROOM.test(t); });
export const saysNoMore = (row: string, than: string): boolean => {
  const a = rowAbout(row), b = rowAbout(than);
  if (a.things.length && b.things.length) return a.things.every((w) => b.things.includes(w)) && a.other.every((w) => b.other.includes(w)) && onePlace(a, b);
  const mine = thingWords(row), its = thingWords(than), where = (ws: string[]): string[] => ws.filter((w) => A_PLACE.test(w)), here = where(mine), there = where(its);
  return mine.some((w) => its.includes(w) && !here.includes(w)) && mine.every((w) => its.includes(w) || here.includes(w)) && (!here.length || !there.length || (here.every((w) => there.includes(w)) || there.every((w) => here.includes(w))));
};
// "Replace outlet cover in kitchen" under "Sparks from kitchen outlet", "replace stove hood" under "tenant has no stove":
// what is asked for is only a part of it, or something beside it, and what is wrong is still wrong
const A_PART = /^(?:cover|plate|hood|holder|paper|faucet|switch|guard|screen|seat|lid|handle|knob|door|drawer|shelf|shelve|hose|cord|button|burner|filter|drain|valve|trap|grille?|frame|sill|lock|latch|hinge|pull|fan|vent|cabinet|legs?|trim|chain|curtain|rod)$/;
export const onlyAPart = (row: string, than: string): boolean => {
  const word = (w: string): string => { const x = w.replace(/(.{3})s$/, "$1"); return ONE_WORD[x] || x; };
  const its = (tidy(askedFor(than)).match(/[a-z0-9]+|[^a-z0-9\s]/g) || []).map(word);
  return rowAbout(row).things.some((w) => its.includes(w) && its.every((x, i) => x !== w || A_PART.test(its[i + 1] || "")));
};
const oneOfTwo = (read: OneText[]): void => {
  // …and in one breath: "faucet leaking, replace faucet", "cabinet door broken replace cabinet" (two that are both asked for are two)
  for (const { counts, asked, two } of read) for (const [less, more] of SAME_THING) {
    const a = counts.get(less), b = counts.get(more);
    if (!a || !b || asked.has(less) === asked.has(more) || two.has(`${less} ${more}`)) continue;
    const [gone, stays, key] = asked.has(more) ? [a, b, less] : [b, a, more], any = gone.has("|") || stays.has("|");
    for (const [id, n] of [...gone]) if (any || stays.has(id)) { gone.delete(id); if (id !== "|" && !stays.has(id)) stays.set(id, n); }
    if (!gone.size) counts.delete(key);
  }
  for (const [less, more] of SAME_THING) for (const x of read) for (const y of read) {
    if (x === y || !x.counts.has(less) || x.counts.has(more) || !y.counts.has(more) || y.counts.has(less)) continue;
    (y.asked.has(more) ? x.counts.delete(less) : y.counts.delete(more));
  }
};

// Every line of theirs a PO asks for, and the words left over for the other
// reader. The texts are the same PO said more than once (its description, its
// rows), so the biggest count for a room wins and nothing is added up twice.
// about: the PO the words are from, when they are only a part of it (one row).
// alone: how many of the texts, at the end, a person typed on the job. Each of those is read by itself, and tells nothing about the rest.
// ("paint the front door", "paint the lobby", "front door needs paint": that is no wall, ceiling or room that has its price already)
const OF_ITS_OWN = /^\s*(?:(?:the|a|an|all|both|\d|two|three|front|entrance|entry|apartment|apt|main|unit|fire|steel|metal|closet|cabinet|bed\s*room|bath\s*room|kitchen|living\s*room|hall\s*way|window)\s+)*(?:doors?|dxxrs?|cabinets?|vanit(?:y|ies)|sills?|lobby|lobbies|stair\w*|vestibule|fire\s*escapes?)\b/i;
// (the paint on a new door is in its price)
const A_NEW_ONE = /\b(?:replac\w*|install\w*|new|provid\w*|suppl(?:y|ies))\b[^.;]*$/i;
const A_DOORS = /\b(?:doors?|dxxrs?|cabinets?|vanit(?:y|ies))(?:\s+and\s+frames?)?(?:[\s,:]+(?:needs?|has|have|must|should|is|are|to|be|new|a|coat|of|and|rust\w*|peel\w*|chipp\w*|flak\w*|paint|scrape[ds]?|sanded))*[\s,:]+$/i;
const FIRST_LOOK = new WeakMap<PriceItem[], Map<string, OneText>>();
export interface SheetRead { lines: PriceLineOut[]; rest: string[]; wet: number[]; wetIn?: Map<string, number>[]; painted?: Map<string, number>[]; noPrep?: boolean[]; left?: Left[] }       // noPrep: its new sheet rock is all where the walls have their price. wet: how many rooms each text paints or plasters (0: it doesn't say). painted: with the ones where only a door or a sill is painted
// The texts are the PO's own first; then what a person typed on the job (typed), read in light of the PO, which is
// never read in light of them; then the trades they typed with no room (alone), each by itself
// ("HQS Failure Paint 1 wall in second bedroom 4 walls in first bedroom peeling", over those two rows: the description says one after the other,
// and where the first of them ends, a sentence does. Else the 4 walls are the second bedroom's too. Letter by letter, whatever stands between.
// Only between rows that say what is to be done and to what: over "Paint" and "Front door" the description paints the door)
const OWN_ROW = new RegExp(`\\b${ROOM_SRC}\\b`, "i"), WALL_WORK = /\b(?:walls?|ceilings?|(?:re)?paint\w*|plaster\w*|scrap\w*)\b/i, A_LETTER = /[a-z0-9]/i;
// ("Need new cabinet door install", "First bedroom light not working". But "Needs to be replaced in bathroom" goes on about the row before it)
const GOES_ON = /^(?:needs?\s+(?:to\s+be\b|(?:replac|repair|paint|plaster|scrap|fix)\w*)|(?:must|should|is|are|was|were|has|have|to\s+be|and|or|with|in|on|at|of|for|from|by|also|plus|including|both|all|each|same)\b)/;
const itsOwnRow = (row: string): boolean => {
  const s = tidy(row).split(/[.;]/)[0].trim();
  return (WALL_WORK.test(row) && OWN_ROW.test(row)) || aWholeJob(row.replace(/\bre[\s-]?(?=caulk)/i, ""))
    || (/^\S+\s+\S+\s+\S/.test(s) && (ANY_WORD.test(s) || A_COMPLAINT.test(s) || /^no\s|\b(?:out|slow)\b/.test(s)) && ITS_OBJECT.test(s) && !A_TRADE_FIRST.test(s) && !GOES_ON.test(s));
};
const cutLikeRows = (all: string[], po: number): string[] => {
  const rows = all.slice(0, po).flatMap((t) => (t.includes("\n") ? t.split("\n") : [])).map((t) => ({ said: t.toLowerCase().replace(/[^a-z0-9]/g, ""), own: itsOwnRow(t), room: OWN_ROW.test(t) }));
  return rows.length < 2 ? all : all.map((t, i) => {
    if (i >= po || t.includes("\n")) return t;
    const at = [...t].length === t.length ? [...t].flatMap((c, k) => (A_LETTER.test(c) ? [k] : [])) : [], letters = at.map((k) => t[k].toLowerCase()).join("");
    // where a row begins right after another one, and where that one ended: whatever their order, and also where the description leaves one out.
    // A row that names no room must end clear of what comes next as well, or it would take the room from there: "Kitchen wall peeling Replace smoke
    // detector Living room light out", over the first two, is no second detector. (The dash between them goes: at the end of a line it would hold them together)
    const own = rows.filter((x) => x.own && x.said), cuts = new Map<number, number>(), clear = new Map<number, boolean>(), between = (to: number) => t.slice(at[to - 1] + 1, at[to]);
    const follows = (to: number): boolean => own.some((next) => letters.startsWith(next.said, to) && (next.room || endsClear(to + next.said.length)));
    const endsClear = (to: number): boolean => getOr(clear, to, () => to >= letters.length || /[.;,:\n]/.test(between(to)) || follows(to));
    for (const { said: row } of own) for (let found = letters.indexOf(row); found >= 0; found = letters.indexOf(row, found + 1)) {
      const to = found + row.length;
      if (to < letters.length && /^[\s*\u2010-\u2015\u2022-]+$/.test(between(to)) && follows(to)) cuts.set(at[to], at[to - 1] + 1);
    }
    return [...cuts].sort((a, b) => b[0] - a[0]).reduce((x, [next, end]) => `${x.slice(0, end)}\n${x.slice(next)}`, t);
  });
};
// ("Dining room and living room 4 walls" is the one line of the sheet, as "living and dining room 4 walls" is. But "2 walls in dining room, living room 3 walls",
// and two rows that meet like that, tell of two rooms: each has walls or a ceiling of its own, and a sentence ends between them)
const TWO_NAMES = new RegExp(BOTH_IN_ONE.source, "gi"), JOINS_THE_TWO = /[\/&+]|\b(?:and|plus)\b/i, WALLS_TOLD = /\b(?:walls?|ceilings?)\b/i,
  ITS_WALLS_FIRST = /\b(?:walls?|ceilings?)(?:\s+(?!(?:and|with|plus|bed|bath|kitchen|hall)\w*)\S+){0,4}\s*$/i, ANOTHER_ROOM_NEXT = /[.;,\n]|\b(?:bed|bath|kitchen|hall|foyer|closet|master)/i;
const eachItsOwn = (names: string, at: number, all: string): boolean => !JOINS_THE_TWO.test(names) && ITS_WALLS_FIRST.test(all.slice(0, at).split(/[.;,\n]/).pop() || "") && WALLS_TOLD.test(all.slice(at + names.length).split(ANOTHER_ROOM_NEXT)[0]);
const inOne = (text: string): boolean => [...text.matchAll(TWO_NAMES)].some((m) => !eachItsOwn(m[0], m.index as number, text));
const itsTwoRooms = (texts: string[]): string[] => texts.map((text) => text.replace(TWO_NAMES, (names: string, at: number) => {
  const second = names.search(/(?:living|lr|l|dining|dr|d)\s*r(?:oo)?ms?$/i);
  return eachItsOwn(names, at, text) && second > 0 ? `${names.slice(0, second).replace(/[\s,-]+$/, "")}.${names.includes("\n") ? "\n" : " "}${names.slice(second)}` : /^d/i.test(names) && JOINS_THE_TWO.test(names) ? "living and dining room" : names;
}));
export function readPartnerSheet(told: string[], book: PriceItem[], thePo: string[] = told, alone = 0, typed = 0): SheetRead {
  const hqs = book.some((p) => isFlat(p.key)), said = hqs ? itsTwoRooms(cutLikeRows(told, told.length - alone - typed)) : told, about = thePo === told ? said : hqs ? itsTwoRooms(cutLikeRows(thePo, thePo.length)) : thePo;
  const texts = said.map(askedFor), po = texts.length - alone - typed, its = texts.slice(0, po), around = about === said ? its : about.map(askedFor);
  const byKey = new Map(book.map((p) => [p.key, p]));
  const kept = getOr(FIRST_LOOK, book, () => new Map<string, OneText>());
  if (kept.size > 200) kept.clear();
  // ("Living and dining room" is the one line of the sheet. Only where each is named by itself does each have walls of its own)
  const dining = hqs && !its.some(inOne) && its.some((x) => /\blivingroom/.test(tidy(x)) && /\bdiningroom/.test(tidy(x)));
  const lightOf = (around: string[], more: string[]) => {
    const all = [...more, ...around].map(tidy).join(". "), worn = WORN.test(all) || A_TRADE.test(all);
    const under = headed(around), paint = around.some((x) => tidy(x).split(/[.;]/).some((y) => /\bpaint/.test(y) && ONLY_TRADES.test(y)));
    const first = around.map((x) => getOr(kept, `${hqs}${worn}${paint}${x}`, () => readOne(x, book, hqs, worn, { ...NOTHING, paint }))), named = first.map((r) => r.named);
    const thing = around.some((x) => laidOut(tidy(eachByItself(x)), hqs).split(/[.;]/).some((y) => (hqs && (onlyAThing(y) || (A_TRADE.test(y) && justThings(y)))) || ITS_OWN_PAINT.test(`${y.trim()}, `.replace(LOOKS_WORN, "$1 ")) && LOOKS_WORN_AT_ALL.test(y)));
    return { first, read: (x: string, at: number): OneText => readOne(x, book, hqs, worn, {
      dining, under, paint, thing, bare: new Set(named.flatMap((x) => [...x.bare])),
      seen: together(named), carried: new Map(named.flatMap((x) => [...x.carried])), front: named.some((x) => x.front), elsewhere: named.some((x) => x.elsewhere), other: new Set(named.flatMap((x) => [...x.other])), others: together(named.filter((_, j) => j !== at)), doors: named.flatMap((x) => x.doors), sinks: named.flatMap((x) => x.sinks), only: onlyRoom(named),
    }) };
  };
  const light = lightOf(around, around === its ? [] : its), first = light.first, beside = typed ? lightOf([...around, ...texts.slice(po, po + typed)], []) : light;
  const read = texts.map((x, i) => i < po ? light.read(x, around === its ? i : -1) : i < po + typed ? beside.read(x, around.length + i - po) : readOne(x, book, hqs, true));
  oneOfTwo(read);
  if (read.some((r) => r.mends)) for (const r of read) if (!r.mends) r.rest = r.rest.replace(FRONT_DOOR, (m, ...x) => {
    const at = x[x.length - 2] as number, all = x[x.length - 1] as string;
    return NEW.test(sentenceOf(all.toLowerCase(), at).words) ? m : " ".repeat(m.length);
  });
  const lines = new Map<string, PriceLineOut>();
  const put = (key: string, qty: number) => {
    const p = byKey.get(key), had = lines.get(key);
    if (had) had.qty = Math.round((had.qty + qty) * 100) / 100;
    else if (p && qty > 0) lines.set(key, { key, description: p.description, qty, unit: p.unit, unit_price: p.price });
  };

  // the same bedrooms under other names ("master" and "small" above, "1" and "2" on the rows): the same work in as many of them is that work again
  const beds = read.map((r) => [...r.rooms].filter(([id]) => /^bed\|./.test(id)).map(([, e]) => e));
  const alike = (es: Entry[]): string => es.map((e) => `${e.n} ${e.wall?.n || 0} ${e.ceiling || ""} ${e.leak || ""} ${e.whole || ""}`).sort().join("/");
  read.forEach((r, i) => {
    if (beds[i].length > 1 && read.some((o, j) => j < i && beds[j].length === beds[i].length && alike(beds[j]) === alike(beds[i]) && ![...r.rooms.keys()].some((id) => /^bed\|./.test(id) && o.rooms.has(id))))
      for (const id of [...r.rooms.keys()]) if (/^bed\|./.test(id)) r.rooms.delete(id);
  });

  // ("master bedroom 4 walls" above and "bedroom 1 4 walls" on the row are the one bedroom, and so are the small one and bedroom 2, unless a text names both)
  const names = (r: OneText): string[] => [...r.rooms.keys()].filter((id) => /^bed\|./.test(id));
  for (const [no, also] of [["bed|1", /^bed\|(?:master|main|big|large)$/], ["bed|2", /^bed\|small$/]] as const) for (const r of read.slice(0, po)) {
    const id = names(r).find((x) => also.test(x));
    if (!id || names(r).includes(no) || !read.slice(0, po).some((o) => names(o).includes(no)) || read.some((o) => names(o).includes(no) && names(o).some((x) => also.test(x)))) continue;
    r.rooms = new Map([...r.rooms].map(([k, e]) => [k === id ? no : k, e]));
  }

  // ---- walls, ceilings and rooms ----
  // (byWall: the PO says how many of its walls, so it is those walls, whatever else it calls the room)
  const rooms = new Map<string, Entry & { whole2?: boolean; byWall?: boolean }>();
  const special = (k: string | undefined) => !!k && !/_(?:wall|ceiling)$/.test(k);
  read.forEach((r, i) => { for (const [id, e] of r.rooms) {
    const had = getOr<string, Entry & { whole2?: boolean; byWall?: boolean }>(rooms, id, () => ({ n: e.n }));
    // (the PO asked for the whole room: "Bathroom ceiling" typed beside it by a person is part of that, and never makes it less)
    if (i >= po && had.whole && !had.wall && !had.ceiling) had.whole2 = true;
    had.n = Math.max(had.n, e.n);
    // ("hole in wall" says more than "wall repair")
    if (e.wall) had.wall = { ...moreWalls(had.wall, e.wall), key: had.wall && (special(had.wall.key) || !special(e.wall.key)) ? had.wall.key : e.wall.key };
    if (i < po && ["said", "unsure", "each"].includes(e.wall?.how || "")) had.byWall = true;
    if (e.ceiling && (!had.ceiling || (!special(had.ceiling) && special(e.ceiling)))) had.ceiling = e.ceiling;
    had.leak = had.leak || e.leak;
    // "plaster/paint bathroom" on the row under "bathroom ceiling peeling" is that ceiling
    // again, so the room counts only where the same text means both, or nothing says less
    if (e.whole) { had.whole = true; had.whole2 = had.whole2 || !!(e.wall || e.ceiling || e.full); }
  } });
  // "bedroom walls" beside "first bedroom 4 walls, second bedroom 4 walls" is those bedrooms again, and "2 bedrooms" has bedroom 1 in it
  const apart = new Set([...read.flatMap((r) => [...r.beside]), DINING]);
  // (…but a text that gives each of them its own number of walls, in the same words, "bedroom 4 walls scrape and paint; second bedroom 4 walls scrape and
  // paint", is about two bedrooms. In other words, "second bedroom 4 walls peeling. Paint 4 walls in bedroom", it may be the one, and a person looks)
  const plainly = (s: string): string => s.replace(ANY_NAME, " ").replace(/\b((?:bed|bath)\s*rooms?)\s*#?\s*[1-4](?=\s+\(?\d)/g, "$1").replace(/\d+/g, "0").replace(/[^a-z0]+/g, " ").trim();
  const maybeOne = new Set<string>();
  read.forEach((r, i) => { for (const [id, e] of r.rooms) if (/\|./.test(id) && e.wall?.how === "said" && r.rooms.get(`${id.split("|")[0]}|`)?.wall?.how === "said") {
    const rows = tidy(texts[i]).split(/[.;]/).filter((x) => /\bwalls?\b/.test(x) && x.includes(id.split("|")[0])).map(plainly);
    // (with a first bedroom named as well, a "bedroom" beside it may be any of them)
    (!r.rooms.has(`${id.split("|")[0]}|1`) && rows.some((x, j) => rows.indexOf(x) < j) ? apart : maybeOne).add(id);
  } });
  for (const [id, e] of [...rooms]) {
    const among = id.endsWith("|") ? [...rooms].filter(([k]) => k !== id && k.startsWith(id) && !apart.has(k)).map(([, x]) => x) : [];
    if (!among.length) continue;
    for (const x of e.n > 1 ? among : among.slice(0, 1)) {
      if (!x.whole) {
        x.byWall = x.byWall || (!x.wall && e.byWall);
        x.wall = x.wall && e.wall && x.wall.how === "said" && e.wall.how === "said" && (x.wall.n !== e.wall.n || [...rooms].some(([k, o]) => o === x && maybeOne.has(k))) ? { ...x.wall, n: Math.max(x.wall.n, e.wall.n), how: "unsure" } : x.wall || e.wall;
        x.ceiling = x.ceiling || e.ceiling;
      }
      x.leak = x.leak || e.leak;
    }
    e.n -= among.length;
    if (e.n < 1) rooms.delete(id);
  }
  const spent = new Map<string, { n: number; whole: boolean; cost: number; top: number }>(), waits: Left[] = [];
  // The living room and the dining room, both of them whole, are the one line the sheet has for the two. One of them whole beside the other's own
  // walls: those walls have their price, and the room waits for a person
  // (the living room under any of its names: "Living room 1 wall", "Large living room")
  const two = !rooms.has(DINING) ? [] : [...rooms].filter(([id]) => id.startsWith("living|")).map(([id, e]) => ({ id, name: id === DINING ? "Dining room" : ROOM_NAME.living, whole: !e.byWall && (!!e.whole2 || (!!e.whole && !e.wall && !e.ceiling)) }));
  if (two.length > 1 && two.every((x) => x.whole)) rooms.delete(DINING);
  else if (two.length > 1) for (const x of two) if (x.whole) { rooms.delete(x.id); waits.push({ what: `${x.name}: scrape, plaster and paint`, noun: `${x.name.toLowerCase()}: scrape, plaster and paint`, room: "living", id: x.id, trim: true }); }
  for (const [id, e] of rooms) {
    const whole = `hqs_${id.split("|")[0]}_room`, price = (k: string | undefined) => (k && byKey.get(k)?.price) || 0;
    if (e.leak) e.ceiling = undefined;           // one ceiling, at the price of the leak
    // (the sheet has no ceiling for a hallway, only the whole hallway, walls and all. Beside a number of walls that ceiling waits for a person)
    if (e.wall && e.ceiling === whole) {
      if (e.byWall && e.wall.n > 1) { e.ceiling = undefined; waits.push({ what: `${ROOM_NAME.hall} ceiling`, noun: "ceiling", room: "hall", id, trim: true }); }
      else e.wall = undefined;
    }
    // Every wall has its own price, and so has the ceiling, whatever they come to together. The room's price is for a PO that asks for the room
    const parts = (e.wall?.n || 0) * price(e.wall?.key) + price(e.ceiling), top = price(whole) || PARTNER_SHEET.find((p) => p.key === whole)?.price || Infinity;
    spent.set(id, { n: e.n, whole: !e.byWall && (!!e.whole2 || (!!e.whole && !e.wall && !e.ceiling)), cost: parts, top });
    if (spent.get(id)?.whole) put(whole, e.n);
    else {
      if (e.wall) { put(e.wall.key, Math.round(e.wall.n * e.n)); const l = lines.get(e.wall.key); if (l && e.wall.how && e.wall.how !== "said") l.unsure = true; }
      if (e.ceiling) put(e.ceiling, e.n);
    }
    if (e.leak) put(e.leak, e.n);
  }

  // ---- everything else, counted room by room ----
  const counts = new Map<string, Map<string, number>>();
  for (const r of read) for (const [key, ids] of r.counts) {
    const mine = getOr(counts, key, () => new Map<string, number>());
    for (const [id, n] of ids) mine.set(id, Math.max(mine.get(id) || 0, n));
  }
  // a detector with no battery is one repair, not a new detector as well
  if (!read.some((r) => r.two.has(TWO_DETECTORS))) for (const id of counts.get("hqs_detector_battery")?.keys() || []) counts.get("hqs_detector")?.delete(id);
  for (const [key, ids] of counts) {
    let named = 0;
    for (const room of KINDS) named += ofKind(ids, room, apart);
    const total = Math.max(named, ids.get("|") || 0);
    put(key, RULES.get(key)?.once ? Math.min(1, total) : total);
  }

  // the walls are paid for at the sheet's price: no plaster, primer or paint goes beside them
  // (a wall that a person typed on the job is paid for, and the PO's own painting is still the PO's)
  const flatAt = [read.slice(0, po).some((r) => r.flat), read.some((r) => r.flat)], whole = THE_WHOLE;
  // (and a row that only says "paint" under a wall, or a landing, that has its price is that painting again)
  const itsOwn = (r: OneText): boolean => r.painted && (!A_TRADE.test(tidy(r.rest)) || onlyTrades(r.rest));
  // (what was typed stands beside the PO and the rest that was typed; the PO's rows beside the PO alone)
  const paid = first.some((r) => r.flat || itsOwn(r)) || read.slice(0, po).some(itsOwn), too = paid || beside.first.some((r) => r.flat || itsOwn(r));
  // A wall's price has its plaster, its primer and its paint in it, so new sheet rock there brings its sheets and nothing else. In a room that
  // has no such price, or on a ceiling where only the walls have one, it comes with all three
  const noPrep = read.map((r, i) => {
    if (!r.rocks.length) return false;
    const has = read.slice(0, i < po ? po : read.length).flatMap((o) => [...o.rooms]), priced = (e: Entry, on: Rock["on"]): boolean => !!e.whole || (on.length ? on.every((x) => !!(x === "wall" ? e.wall?.key !== OFF && e.wall : e.ceiling !== OFF && e.ceiling)) : !!(e.wall || e.ceiling));
    const inIt = (id: string, k: string): boolean => k === id || (k.split("|")[0] === id.split("|")[0] && (k.endsWith("|") || id.endsWith("|")));
    if (!has.length) return false;
    const open = r.rocks.map((x) => ({ x, left: x.spots.filter((s) => !has.some(([k, e]) => inIt(s.id, k) && priced(e, x.on))) })).filter(({ x, left }) => (x.spots.length ? left.length : !has.some(([, e]) => priced(e, x.on))));
    const ids = new Map(r.dry);
    for (const { left } of open) for (const s of left) ids.set(s.id, Math.max(ids.get(s.id) || 0, s.n));
    r.wetIds = ids; r.wetIn = new Map([...new Set([...ids.keys()].map((id) => id.split("|")[0]))].map((room) => [room, ofKind(ids, room, r.beside)]));
    if (r.wet) r.wet = [...r.wetIn.values()].reduce((x, y) => x + y, 0) || 1;
    return !open.length;
  });
  const unpaid = (s: string, all = false): string => (ROCK.test(s) && !all ? s : s.replace(TRADES, (m, ...x) => {
    const at = x[x.length - 2] as number, before = s.slice(0, at), after = s.slice(at + m.length);
    return whole.test(after) || OF_ITS_OWN.test(after) || (A_DOORS.test(before) && !WITH_ROOM.test(after.toLowerCase()) && !/^\s*(?:(?:the|all|both)\s+)*~/.test(after) && !A_NEW_ONE.test(before)) ? m : " ";
  }).replace(COATS, " "));
  // Painting a room's own sill, frame, door or pipe never takes that room over its whole price, which has all of that in it already.
  // Beside a wall or the ceiling it then waits for a person, in its own words, and so does the painting no other line stands for
  const trims: Left[] = [...waits], paint = byKey.get("paint_sf")?.price || 0;
  const itsRoom = (id: string): { whole: boolean; cost: number; top: number } | undefined => {
    const kin = [...spent].filter(([k]) => !id || k.split("|")[0] === id.split("|")[0]), same = spent.get(id) || (/\|./.test(id) ? kin.find(([k, x]) => k.endsWith("|") && x.n > 1)?.[1] : undefined);
    if (same || /\|./.test(id) || !kin.length || (!id && kin.length > 1)) return same;
    return { whole: kin.every(([, x]) => x.whole), cost: Math.max(...kin.map(([, x]) => x.cost)), top: Math.min(...kin.map(([, x]) => x.top)) };
  };
  if (flatAt[0]) for (const r of read.slice(0, po)) for (const x of r.trim) {
    const its = itsRoom(x.id), over = !!its && (its.whole || its.cost + paint > its.top);
    if (!over && A_TRADE.test(unpaid(r.t.slice(...x.at)))) continue;       // (it has the $220 line)
    r.t = r.t.slice(0, x.at[0]) + "~".padEnd(x.at[1] - x.at[0]) + r.t.slice(x.at[1]); r.rest = pointed(r.t);
    if (!its?.whole) trims.push({ what: x.what, noun: x.noun, room: x.id.split("|")[0], id: x.id, trim: true });
  }
  for (const r of read) if (r.painted) r.rest = noMoreToPaint(r.rest, r.place);
  const rest = read.map((r, i) => (((i < po ? paid : too) || (i >= po && itsOwn(r))) && (onlyTrades(texts[i]) || (r.painted && onlyTrades(r.rest))) ? "" : !flatAt[i < po ? 0 : 1] ? r.rest : pointed(tidy(r.rest).split(/([.;])/).map((x) => unpaid(x, noPrep[i])).join("")))).map((x, i) => (flatAt[i < po ? 0 : 1] ? x : x.replace(LISTED_ONE, " ")).replace(MARKS, " "));
  // ("bedroom 1 window sill", "bedroom 2 window sill": two of them)
  const left: Left[] = [], apartFrom = (a = "", b = ""): boolean => /\|./.test(a) && /\|./.test(b) && a !== b;
  const itsPaint = (r: OneText, x: Left): boolean => {
    if (!x.at || !justThings(x.what.toLowerCase())) return false;
    const { words } = sentenceOf(r.t, x.at[0]);
    return A_TRADE.test(flatAt[0] ? unpaid(words) : words);
  };
  for (const x of [...read.flatMap((r) => r.left.filter((y) => !itsPaint(r, y))), ...trims]) if ((flatAt[0] || !x.what.includes(ON_A_LIST)) && !left.some((y) => y.noun === x.noun && (!x.room || !y.room || (y.room === x.room && !apartFrom(x.id, y.id))))) left.push({ ...x, what: x.what.replace(` ${ON_A_LIST}`, "").replace(OWN_DOORS, "$1oor").replace(/^d(?=oors?\b)/, "D"), noun: x.noun.replace(OWN_DOORS, "$1oor") });
  // (a sill that waits for a person is no painting that is billed)
  const painted = read.map((r) => {
    if (!r.dabs?.length) return new Map<string, number>();
    const ids = new Map(r.wetIds);
    const left = r.dabs.filter((d) => /[a-z]/.test(r.t.slice(...d.at).replace(MARKS, " ")));
    for (const d of left) for (const [id, n] of d.ids) ids.set(id, Math.max(ids.get(id) || 0, n));
    // ("Paint front door. Kitchen sink leaking. Replace bathroom door": the front door is all that is painted, and it is one)
    if (left.length && !ids.size) ids.set("somewhere|", 1);
    return new Map([...new Set([...ids.keys()].map((id) => id.split("|")[0]))].map((room) => [room, ofKind(ids, room, r.beside)]));
  }), inAll = (m: Map<string, number>): number => [...m.values()].reduce((x, y) => x + y, 0);
  return { lines: [...lines.values()], rest, wet: read.map((r, i) => (r.dabs?.length && !r.wetIds.size && inAll(painted[i])) || r.wet), painted, wetIn: read.map((r) => (r.wet ? r.wetIn : new Map<string, number>())), noPrep, left };
}
