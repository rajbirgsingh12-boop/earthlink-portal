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
  once?: boolean;            // one price, however many there are
  paint?: boolean;           // painting is the work itself, not a reason to skip it
  onDoor?: boolean;          // it goes on the front door: that door is not being replaced
}
type Line = [key: string, description: string, price: number, words: RegExp | null, how?: Omit<Rule, "words"> & { unit?: string; when?: PriceItem["when"] }];

const RULES = new Map<string, Rule>();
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
const CLOSET_DOOR = g(`\\bclosets?'?s?\\s+(?:in\\s+(?:the\\s+)?(?:\\w+\\s+){1,2}?)?${FILL}doors?\\b|\\bdoors?\\s*(?:of|on|to|for|from|in)\\s*(?:the\\s*)?(?:\\w+\\s+)?closets?\\b`);
const CABINET_DOOR = g(`\\bcabinets?,?\\s*${FILL}doors?\\b|\\bdoors?\\s*(?:of|on|to|for|from|in)\\s*(?:the\\s*)?(?:kitchen\\s*)?cabinets?\\b`);
// a door that sticks or won't latch wants an hour, not a new door: no price till a person looks
export const DOOR_FIX = /^(?!.*\b(?:replac|new\b|install|chang|crack|damag|hole|missing|broken|bust|rott|split)).*\b(?:repair|fix(?!tur)|stick|stuck|latch|adjust|squeak|shav|rub(?!ber)|align|sag|clos(?:e|es|ing)\b|(?:hard|difficult)\s+to|(?:not|n't)\s+open|off\s+(?:the\s+|its\s+)?(?:track|hinge))/;
const CLOSET_ROD = g(`\\bclosets?\\s+${FILL}(?:clothes?\\s*)?(?:rods?|poles?)\\b|\\bclothes?\\s*(?:rods?|poles?)\\b|\\b(?:rods?|poles?)\\s*(?:in|for|of)\\s*(?:the\\s*)?(?:\\w+\\s+)?closets?\\b`);
const FLOORING = /\bfloor\s*coverings?\b|\blinoleum\b|\bvinyl\s*floor\w*|\bfloor(?:ing|s)?\s*(?:is\s*)?(?:curl\w*|ripp\w*|torn)\b/g;
const TILES = /\b(?:floor\s*)?tiles?\b/g;
const FAUCET = /\b(?:sinks?\s*)?faucets?\b/g;
const HOOD = /\b(?:range\s*|stove\s*|kitchen\s*)?hoods?\b/g;
const WINDOW = /\b(?:cracked\s*|broken\s*)?windows?\b(?:\s*(?:panes?|glass))?/g;
const TRI_WING = /\b(?:windows?\s*)?tri\s*wing(?:\s*screws?)?\b/g;

// ---- the lists ----
// Named the way the sheets name them, less the model and part numbers.
export const HQS_GROUPS = ["HQS: Bathroom", "HQS: Kitchen", "HQS: Bedroom", "HQS: Living & dining room", "HQS: Hallway & front door", "HQS: Detectors, lights & radiators"] as const;
export const OTHER_WORK = "Floors, cabinets & other work";

export const PARTNER_SHEET: PriceItem[] = [
  // ---- their private list: the lines ours didn't have ----
  ...lines("Doors & hardware", [
    ["fb_interior_door", "Interior door", 450, /\bdoors?\b/g, { when: "private", rooms: ["bed", "bath", "kitchen", "living"], here: true, unless: DOOR_FIX, also: /\binterior\s*doors?\b(?:\s*and\s*(?:the\s*)?doors?\b)?/g }],
  ]),
  ...lines("Plaster & walls", [
    ["fb_mold", "Mold and mildew", 235, /\bmold[ys]?\b|\bmildew\w*/g, { when: "private", paint: true, once: true }],
  ]),
  ...lines("Painting", [
    ["fb_hall_paint", "Building hallway, paint", 1800, /\b(?:hall\s*ways?|halls?|corridors?)\b/g, { when: "building", paint: true, needs: /\bpaint\w*/, unless: /\b(?:plaster|scrap|skim)\w*/ }],
    ["fb_landing_paint", "Stair hall landing, paint", 1250, /\b(?:stair\w*\s*)?(?:hall\s*)?landings?\b/g, { when: "building", paint: true, needs: /\bpaint\w*/, unless: /\b(?:plaster|scrap|skim)\w*/ }],
  ]),
  ...lines(OTHER_WORK, [
    ["fb_tile_bath", "Bathroom floor tiles", 770, /\bfloor\s*tiles?\b|\btiles?\s*(?:on\s*)?(?:the\s*)?floor\b/g, { rooms: ["bath"], once: true }],
    ["fb_tile", "Floor tiles", 30, TILES, { unit: "SF", rooms: ["kitchen", "bed", "living", "hall", ""] }],
    ["fb_cabinet", "Kitchen cabinet", 450, /\b(?:kitchen\s*)?cabinets?\b/g, { rooms: ["kitchen", ""], needs: NEW }],
    ["fb_electrician", "Electrician", 130, /\belectricians?\b/g],
    ["fb_basement_clean", "Basement cleaning and sanitizing", 3, /\b(?:clean\w*|saniti[sz]\w*|disinfect\w*)\b[^.;]{0,30}\bbasement\b|\bbasement\b[^.;]{0,30}\b(?:clean\w*|saniti[sz]\w*|disinfect\w*)/g, { unit: "SF" }],
    // on both lists at the same price
    ["fb_pipe_insulation", "Radiator pipe insulation, per pipe", 90, /\binsulat\w*[^.;]{0,30}\bpipes?\b|\bpipes?\b[^.;]{0,30}\binsulat\w*/g],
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
    ["hqs_bath_sink_cabinet", "Bathroom sink cabinet, repair or replace", 470, /\b(?:sinks?|vanity)\s*cabinets?\b|\bvanit(?:y|ies)\b/g, { rooms: ["bath", ""] }],
    ["hqs_bath_door", "Bathroom door, replace", 390, /\bdoors?\b/g, { ...HQS, rooms: ["bath"], here: true, unless: DOOR_FIX }],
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
    ["hqs_kitchen_fridge", "Refrigerator or freezer, repair or replace (from site stock)", 250, /\b(?:refrigerators?|fridges?|freezers?)\b(?:\s*freezers?\b)?/g, { needs: either(NEW, FIX, BAD) }],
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
    ["hqs_bed_door", "Bedroom door: cracked, damaged, holes, loose, missing", 350, /\bdoors?\b/g, { ...HQS, rooms: ["bed"], here: true, unless: DOOR_FIX }],
    ["hqs_bed_outlet", "Three pronged outlet, repair or replace", 85, /\b(?:outlets?|receptacles?)\b/g, { rooms: ["bed"], needs: either(NEW, FIX, BAD), unless: /\b(?:all|every|power|outage|wired|wiring|gf\w+)\b/, also: /\b(?:three|3)\s*prong\w*\s*(?:outlets?|receptacles?)\b/g }],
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
    ["hqs_hall_closet_shelf", "Install hall closet shelf and/or rod", 185, g(`\\bclosets?\\s*${FILL}(?:clothes?\\s*)?(?:shel(?:f|ves|ving)|rods?|poles?)\\b(?:\\s*(?:and|or)\\s*(?:or\\s*)?(?:rods?|poles?|shel(?:f|ves|ving))\\b)?|\\b(?:shel(?:f|ves|ving)|rods?|poles?)\\s*(?:in|for|of)\\s*(?:the\\s*)?closets?\\b`), { rooms: ["hall"], once: true }],
    ["hqs_hall_closet_door", "Hall closet, replace closet door", 200, CLOSET_DOOR, { rooms: ["hall"], unless: DOOR_FIX }],
    ["hqs_front_bolt", "Front entrance door, remove bolt lock", 65, /\bremov\w*\s*(?:the\s*)?(?:\w+\s*){0,2}?bolts?\b(?:\s*locks?\b)?|\bbolts?\s*locks?\b[^.;]{0,15}\bremov\w*/g, { onDoor: true }],
    ["hqs_front_chain", "Front entrance door, install security chain", 95, /\b(?:security|safety|door)\s*chains?\b/g, { onDoor: true }],
    ["hqs_front_fix", "Front entrance door, repair", 35, /\b(?:front|entrance|entry|apartment|apt)\s*(?:entrance\s*|entry\s*)?doors?\b/g, { ...HQS, needs: /\b(?:repair\w*|fix\w*)\b/ }],
    ["hqs_front_closer", "Front entrance door, adjust auto closer", 115, /\badjust\w*\s*(?:the\s*)?(?:\w+\s*){0,3}?closers?\b|\bclosers?\b[^.;]{0,20}\badjust\w*/g, { onDoor: true }],
    ["hqs_hall_breaker_door", "Circuit breaker box door, missing", 95, /\b(?:circuit\s*)?breaker\s*(?:box\s*|panel\s*)?(?:doors?|covers?)\b|\b(?:electric\w*|fuse)\s*(?:box|panel)\s*(?:doors?|covers?)\b/g],
  ]),
  ...lines(HQS_GROUPS[5], [
    ["hqs_detector", "CO and smoke detector, did not respond when tested", 125, /\b(?:(?:combo|smoke|carbon|monoxide|co2?|sd|fire|and|or)\s*)+(?:battery\s*operated\s*)?(?:detectors?|alarms?)\b/g, { needs: either(NEW, FIX, BAD, /\b(?:not|respond\w*|chirp\w*|beep\w*|fail\w*|expired|old)\b/) }],
    ["hqs_detector_battery", "CO and smoke detector, missing battery", 90, /\b(?:(?:combo|smoke|carbon|monoxide|co2?|sd|battery|operated)\s*)*(?:missing|dead|low|no|new|replace)\s*(?:(?:combo|smoke|carbon|monoxide|co2?|sd|and)\s*)*(?:detectors?|alarms?)?\s*batter(?:y|ies)\b(?!\s*operated)|\b(?:(?:combo|smoke|carbon|monoxide|co2?|sd|and)\s*)+(?:detectors?|alarms?)\s*(?:has\s*|is\s*|needs?\s*|with\s*|a\s*)*(?:missing|dead|low|no|new)?\s*batter(?:y|ies)\b(?!\s*operated)/g],
    ["hqs_switch_plate", "Switch plate, replace", 50, /\b(?:light\s*)?switch\s*(?:cover\s*)?(?:plates?|covers?)\b|\b(?:outlet|receptacle|wall)\s*(?:cover\s*)?plates?\b|\boutlet\s*covers?\b/g],
    ["hqs_light_fixture", "Light fixture, repair or replace", 175, /\blight(?:ing)?\s*fixtures?\b/g],
    ["hqs_radiator_paint", "Radiator, scrape, prime and paint", 30, /\bradiators?\b/g, { paint: true, needs: /\b(?:paint\w*|scrap\w*|prim(?:e|ed|er|ing)|peel\w*|rust\w*)\b/ }],
  ]),
];

// ---- which list a job gets ----
export interface JobAbout { partner?: string | null; bill_to?: string | null; text?: string | null; unit?: string | null; keys?: (string | undefined)[] }

// Fairstead and Boulevard by name, on the PO or in the bill-to block, or a job
// that already has lines off their sheet (our own signed letter coming back
// names no partner). Never by address: other partners' LLCs share the same
// office building, and "Linden Boulevard" is a street.
const NAMED = /\b(?:boulevard|blvd)\s*together\b|\bfair\s*ste+a?d\b/i;
export const onPartnerSheet = (j: JobAbout): boolean =>
  NAMED.test(j.partner || "") || NAMED.test(j.bill_to || "") || /^\W*(?:test\s+)?(?:the\s+)?(?:boulevard|blvd)\b/i.test(j.partner || "")
  || (j.keys || []).some((k) => /^(?:hqs|fb)_/.test(k || ""));

export const HQS_SAID = /\bh\.?\s?q\.?\s?s\b|\bhsq\b|\bhousing\s*quality\b|\bnspire\b/i;
const BUILDING_SAID = /\b(?:bldg|building|stair\w*|landings?|lobby|vestibule|basement|roof|floors?\s*#?\s*\d{1,2}|\d{1,2}(?:st|nd|rd|th)\s*floor)\b/i;
const APARTMENT = /(?:^|\D)\d{1,2}\s*-?\s*[a-z](?![a-z])/i;           // "13E", "4c", "0872-03B", never the property code "13-02"
const HQS_ONLY = new Set(PARTNER_SHEET.filter((p) => p.when === "hqs").map((p) => p.key));
export const kindOfJob = (j: JobAbout): NonNullable<PriceItem["when"]> => {
  const text = j.text || "";
  if (BUILDING_SAID.test(text) && !APARTMENT.test(j.unit || "") && !/\b(?:apt|apartment)\b/i.test(text)) return "building";
  return HQS_SAID.test(text) || (j.keys || []).some((k) => HQS_ONLY.has(k || "")) ? "hqs" : "private";
};

// a PO row that is only "HQS Inspection Failure" is a heading, not work
export const isHqsHeading = (row: string): boolean => /^\W*(?:pre\W*)?(?:h\.?q\.?s\.?|hsq|nspire)\W*(?:inspection)?\W*(?:failures?|failed|repairs?|items?|work)?\W*$/i.test(row || "");

// a wall, a ceiling or a whole room at one flat price
export const isFlat = (key: string | undefined): boolean => /^hqs_(?:bath|kitchen|bed|living|hall)_(?:wall|ceiling|room)/.test(key || "");
// a door that is not the apartment's own
export const isInsideDoor = (key: string | undefined): boolean => /^(?:hqs_(?:bath|bed|closet|living_closet|hall_closet|kitchen_cabinet)_(?:door|parts)|fb_interior_door)$/.test(key || "");

// ---- reading the words ----
// "bedrrom", "celing": one letter off is still the room
const SPELL = ["bedroom", "bathroom", "kitchen", "livingroom", "hallway", "ceiling"];
const oneOff = (a: string, b: string): boolean => {
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (l.length - s.length > 1) return false;
  let i = 0;
  while (i < s.length && s[i] === l[i]) i++;
  if (s.length < l.length) return s.slice(i) === l.slice(i + 1);
  return s.slice(i + 1) === l.slice(i + 1) || (s[i] === l[i + 1] && s[i + 1] === l[i] && s.slice(i + 2) === l.slice(i + 2));
};
const spelled = (word: string): string => {
  const s = word.endsWith("s") ? "s" : "", bare = s ? word.slice(0, -1) : word;
  const right = word === "halfway" ? undefined : SPELL.find((x) => oneOff(bare, x));
  return right ? right + s : word;
};
const tidy = (text: string): string => (text || "").toLowerCase()
  .replace(/[\u2018\u2019\u02bc]/g, "'")
  .replace(/\bsq\.\s*(?=f)/g, "sq ").replace(/\b(sq\s*ft|apt|no|bldg)\./g, "$1 ")
  // the inspection software's headings name a chapter, not the work
  .replace(/\bsecurity\s*\/\s*doors\b|\b(?:wall|ceiling|floor|window)\s+condition\b/g, " ")
  .replace(/\bhalls?\s*\/\s*stair\s?(?:cases?|ways?|wells?|s)\b/g, " hall ")
  .replace(/\bliving\s*(?:rooms?\s*)?(?:\/|and|&)?\s*dining\s*(?:rooms?|areas?)?\b/g, "livingroom")
  .replace(/\b(living|dining|family|bath|bed|wash|rest)\s+(rooms?)\b/g, "$1$2").replace(/\bhall\s+(ways?)\b/g, "hall$1")
  .replace(/\b(\d{1,2}(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|top|ground)\s+floor\b(?!\s*(?:tile|cover|board))/g, "$1 level")
  .replace(/\bl\s?\/\s?r\b|\blr\b/g, "livingroom").replace(/\b(br|bdrm|bedroom)(\d)\b/g, "$1 $2")
  .replace(/\bkit\b(?=\s*[:.]|\s+(?:walls?|ceilings?|cabinets?|sinks?|faucets?|floors?|outlets?|gf))/g, "kitchen")
  .replace(/\bbath\s+tub/g, "bathtub").replace(/\(s\)/g, "s")
  .replace(/\s*\n\s*/g, "; ")
  .replace(/[-_/\u2010-\u2015\u2212]+/g, " ").replace(/&/g, " and ")
  .replace(/\b[a-z]{6,11}\b/g, spelled)
  .replace(/\s+/g, " ").trim();

// a room the way POs write one; the group that matched says which
const KINDS: Room[] = ["bath", "kitchen", "bed", "living", "hall"];
const ROOM_SRC = "(?:(bath\\s*rooms?|baths?|wash\\s*rooms?|rest\\s*rooms?)|(kitchens?(?:\\s*areas?)?|kitchenettes?)|(bed\\s*r(?:oo)?ms?|bdrms?|br)|((?:living|dining|family)\\s*(?:r(?:oo)?ms?|areas?)|livingrooms?|diningrooms?)|(hall\\s*ways?|halls?|corridors?|foyers?|entry\\s*ways?))";
const ROOM = g(`\\b${ROOM_SRC}\\b`);
// the other things in a room: enough to know a sentence has moved on to one
const THING = "\\b(?:doors?|closets?|cabinets?|windows?|floors?|flooring|tiles?|sinks?|faucets?|tubs?|bathtubs?|showers?|showerheads?|toilets?|outlets?|receptacles?|switch(?:es)?|lights?|fixtures?|fans?|vents?|radiators?|pipes?|refrigerators?|fridges?|stoves?|ovens?|hoods?|drawers?|shel(?:f|ves)|rods?|locks?|knobs?|doorknobs?|handles?|hinges?|detectors?|alarms?|wires?|wiring|screens?|guards?|mirrors?|counters?|countertops?|baseboards?|moldings?|intercoms?|window\\s*sills?|sills?|ledges?|frames?|trims?|railings?)\\b";
const SURFACE = "\\b(?:walls?|ceilings?)\\b";
const STOP = new RegExp(`[.;]|${THING}|${SURFACE}`);
const TRADE = "\\b(?:re\\s*)?(?:paint\\w*|plaster\\w*|scrap(?:e|ed|es|ing)\\b|prim(?:e|ed|er|ing)\\b|skim\\w*|spackl\\w*)";
const TRADES = g(`${TRADE}(?:(?:[\\s,]|and\\b|or\\b)+${TRADE})*`);          // "scrape, plaster and paint" is one job
const WORN = /\b(?:bubbl\w*|chip\w*|crack\w*|damag\w*|peel\w*|holes?|buckl\w*|bulg\w*|mold[ys]?|mildew\w*|leak\w*|drip\w*|water|stain\w*|flak\w*|loose|repair\w*|patch\w*)\b/;
const ROCK = /\bsheet\s*rock|\bdry\s*wall|\bgypsum|\bpop\s*corn|\bstipple/;    // by the square foot, whoever the partner is
const ORDINAL = "1st|2nd|3rd|4th|first|second|third|fourth|master|back|rear|front|left|right|middle|small|big|large";
// "near the closet", "behind the refrigerator": where something is, not what is wrong
const NEAR = new RegExp(`\\b(?:near|next\\s*to|beside|behind|by|above|over|below|beneath|under|underneath|around|against|between|opposite|facing|outside|adjoining|adjacent\\s*to|close\\s*to|connected\\s*to|attached\\s*to|leading\\s*to|across\\s*from)\\s+(?:(?:the|a|an|his|her|their|that|entrance|main|closet|cabinet|${ORDINAL})\\s+|${ROOM_SRC}\\s+)*$`);
// "bathroom wall" and nothing more: on an HQS job, naming it is saying it failed
const BARE = new RegExp(`^(?:[^a-z]|\\b(?:pre|hqs|hsq|nspire|inspection|failures?|failed|items?|and|or|the|in|of|both|all|one|two|three|four|${ORDINAL})\\b|\\b${ROOM_SRC}\\b|${SURFACE})+$`);
const LEFT_OUT = /\b(?:except(?:ing)?|excluding|other\s+than|but\s+not|not\s+(?:the|in))\b[^.;]*$/;
// "the lock on the bedroom door": the door is only where the lock goes
const HARDWARE_ON = new RegExp(`\\b(?:knobs?|doorknobs?|locks?|handles?|hinges?|levers?|hardware|strikes?|plates?|screws?|peep\\s*holes?|hooks?)\\s+(?:on|for|of|from|to|in)\\s+(?:(?:the|a|his|her|${ORDINAL})\\s+|${ROOM_SRC}\\s+)*$`);
// "bedroom door missing knob", "bathroom door needs a new lock", "front door
// light fixture": one thing on the door is what's wrong with it, not the door
const DOOR_PART = "(?:peep\\s*holes?|viewers?|weather\\s*strip\\w*|sweeps?|saddles?|thresholds?|knobs?|doorknobs?|locks?|locksets?|latch\\w*|handles?|hinges?|levers?|hardware|strikes?|strikers?|closers?|chains?|bolts?|buzzers?|bells?|chimes?|intercoms?|kick\\s*plates?|plates?|stops?|stoppers?|jambs?|frames?|trims?|casings?|moldings?|mail\\s*slots?|guides?|tracks?|rollers?|hooks?|mirrors?|screws?|springs?|gaskets?|seals?|lights?|lighting|lamps?|fixtures?|glass|windows?|cameras?|mats?)\\b";
const BETWEEN = "(?:(?:is|has|have|needs?|a|an|the|its|missing|broken|loose|damaged?|defective|no|new|replac\\w*|repair\\w*|install\\w*|fix\\w*)\\s+)*(?:(?!off\\b|and\\b|with\\b|plus\\b|including\\b|near\\b|by\\b|to\\b|for\\b|at\\b|on\\b|in\\b|or\\b)\\w+\\s+)?";
const ONLY_A_PART = new RegExp(`^\\s*(?:with\\s+)?${BETWEEN}${DOOR_PART}`);
// …and the other way round, the door itself is asked for: "replace the front
// door", "door needs to be replaced", never "replace the front door peephole"
export const HAS_A_PART = new RegExp(`\\b${DOOR_PART}`, "i");
export const NEW_DOOR = new RegExp(`\\b(?:replac\\w*|new|install\\w*|provid\\w*|suppl\\w*)\\s+(?:(?:the|a|an|and|or|install\\w*|replac\\w*|new|old|existing|broken|damaged|metal|steel|fire|exit|front|entrance|entry|apartment|apt|main|unit|basement|lobby)\\s+)*doors?\\b(?!\\s+${BETWEEN}${DOOR_PART})|\\bdoors?\\s+(?:replacement\\b|(?:(?:needs?|has|have|must|should|is|are|to|be|being|get|a)\\s+)+(?:replac\\w*|new)\\b(?!\\s+${BETWEEN}${DOOR_PART}))`, "i");
const ASKED_NEW = new RegExp(`\\b(?:replac\\w*|install\\w*|new|provid\\w*|suppl\\w*)\\s+(?:(?:the|a|an|and|new|old|broken|damaged|missing|existing|both|two|\\d|${ORDINAL})\\s+|${ROOM_SRC}\\s+)*$`);
// "exposed wires in the light fixture": the fixture is where the wires are
const WIRES_IN = /\b(?:wires?|wiring)\s+(?:(?:is|are|exposed|hanging|coming|showing)\s+)*(?:in|inside|on|at|of|from|behind|by|out\s+of)\s+(?:\w+\s+){0,3}$/;

const NUMBER: Record<string, number> = { one: 1, two: 2, both: 2, three: 3, four: 4, five: 5, six: 6 };
const num = (v: string | undefined): number => (v ? NUMBER[v] || parseInt(v, 10) || 0 : 0);
const ORDER: Record<string, string> = { "1st": "1", first: "1", "2nd": "2", second: "2", "3rd": "3", third: "3", "4th": "4", fourth: "4" };
const getOr = <K, V>(m: Map<K, V>, k: K, make: () => V): V => { let v = m.get(k); if (v === undefined) { v = make(); m.set(k, v); } return v; };
const sentenceOf = (t: string, p: number): { from: number; words: string } => {
  const from = Math.max(t.lastIndexOf(".", p - 1), t.lastIndexOf(";", p - 1)) + 1, to = t.slice(p).search(/[.;]/);
  return { from, words: t.slice(from, to < 0 ? t.length : p + to) };
};

// "kitchen and bathroom", "bedroom 1, bedroom 2 and the hallway": what stands between two rooms named together
const JOINED = new RegExp(`^\\s*(?:,|and\\b|or\\b|plus\\b)?\\s*(?:and\\s+)?(?:(?:the|\\d|one|two|three|both|${ORDINAL})\\s+)*$`);

// every room the PO names as a place to work, in reading order
interface Spot { id: string; room: Room; n: number; at: number; end: number; no?: number }   // no: where the room's own number ends
const past = (s: Spot): number => s.no ?? s.end;
function spotsIn(t: string): Spot[] {
  const out: Spot[] = [];
  for (const m of t.matchAll(ROOM)) {
    const at = m.index as number, end = at + m[0].length, before = t.slice(0, at), after = t.slice(end);
    const room = KINDS[m.slice(1).findIndex(Boolean)];
    if (room === "hall" && /^\s*(?:bath|st\b|street|ave)/.test(after)) continue;       // "hall bath", "Hall Street"
    // "2 bedroom 1 bath apt" is a size, not a place
    if (/\b\d\s*$/.test(before) && /^\s*,?\s*(?:\d(?:\.5)?\s*bath(?:\s*rooms?)?|(?:apt|apartments?|units?)\b)/.test(after)) continue;
    if (room === "bath" && /\b\d\s*(?:bed\w*|br|bdrm)(?:\s*rooms?)?\s*,?\s*\d(?:\.5)?\s*$/.test(before)) continue;
    // "the wall near the bathroom" is not in it; "under the kitchen sink" is
    if (LEFT_OUT.test(before) || (NEAR.test(before) && !new RegExp(`^\\s*(?!doors?\\b)${THING}`).test(after))) continue;
    // ("bedroom 2 ceiling" is the second bedroom's, "bedroom 2 walls" is two walls)
    // ("bedroom 1 and bedroom 2 walls": after a bedroom 1, the 2 is the next one's number)
    const last = out[out.length - 1], next = !!last?.no && last.room === room && JOINED.test(t.slice(last.no, at));
    const own = after.match(next ? /^\s*#?\s*([1-4])\b/ : /^\s*#\s*([1-4])\b/) || after.match(/^\s*([1-4])(?=\s*(?:[.,;:)]|$|(?:and|needs?|replac\w*|repair\w*|install\w*|fix\w*|scrap\w*|plaster\w*|prim\w*|paint\w*|wall|ceiling)\b))/);
    // "bedrooms 1 and 2", "bedroom #1, #2 and #3", "first and second bedroom": each one is a room of its own
    // ("bedroom 1 and 2 walls" stays that one bedroom and its two walls)
    const row = after.match(/^\s*#?\s*[1-4](?:\s*,\s*#?\s*[1-4])*\s*,?\s+and\s+#?\s*[1-4]\b/) || after.match(/^\s*#\s*[1-4](?:\s*,?\s*#\s*[1-4])+\b/);
    const each = row && (/s$/.test(m[0]) || !new RegExp(`^\\s*(?:\\w+\\s+)?(?:${THING}|walls\\b)`).test(after.slice(row[0].length))) ? row[0].match(/\d/g) || []
      : (before.match(new RegExp(`\\b(?:${ORDINAL})(?:\\s*,\\s*(?:${ORDINAL}))*\\s*,?\\s+and\\s+(?:the\\s+)?(?:${ORDINAL})\\s+$`))?.[0].match(new RegExp(ORDINAL, "g")) || []);
    if (each.length > 1) {
      for (const x of new Set(each.map((v) => ORDER[v] || v))) out.push({ id: `${room}|${x}`, room, n: 1, at, end, ...(row ? { no: end + row[0].length } : {}) });
      continue;
    }
    const name = before.match(new RegExp(`\\b(${ORDINAL})\\s+$`))?.[1] || after.match(/^\s*(1st|2nd|3rd|4th)\s+rooms?\b/)?.[1] || own?.[1] || "";
    const n = /s$/.test(m[0]) ? num(before.match(/(?:^|[^\w#])(\d|two|three|four|both)\s+$/)?.[1]) || 1 : 1;
    out.push({ id: `${room}|${ORDER[name] || name}`, room, n, at, end, ...(own ? { no: end + own[0].length } : {}) });
  }
  return out;
}

// The room a piece of work is in: the one right in front of it ("first
// bedroom 4 walls"), else "in the …" behind it, else the last one named,
// reading on from there. "Kitchen and bathroom ceilings" is both.
const RIGHT_AT = new RegExp(`^(?:[\\s\\d:()]|\\b(?:the|an?|one|two|three|four|both|all|each|entire|whole|full|rooms?|areas?|side|main|new|old|broken|damaged?|missing|loose|cracked|rotted|clogged|replace|repair|install|fix|adjust|remove|${ORDINAL})\\b)*$`);
const IN_THE = new RegExp(`\\b(?:in|inside|of|at|for|from|on|throughout|to)\\s+(?:(?:the|all|both|each|every|one|two|his|her|their|this|a|\\d|${ORDINAL})\\s+)*$`);
interface Where { spots: Spot[]; same: boolean; tight: boolean }   // same sentence · part of the same phrase
const groupBack = (t: string, spots: Spot[], i: number): Spot[] => { let k = i; while (k > 0 && JOINED.test(t.slice(past(spots[k - 1]), spots[k].at))) k--; return spots.slice(k, i + 1); };
const groupAhead = (t: string, spots: Spot[], i: number): Spot[] => { let k = i; while (k + 1 < spots.length && JOINED.test(t.slice(past(spots[k]), spots[k + 1].at))) k++; return spots.slice(i, k + 1); };
function placeOf(t: string, spots: Spot[], a: number, b: number): Where {
  const inside = spots.filter((s) => s.at >= a && s.end <= b);       // "leak under kitchen sink" names its own
  if (inside.length) return { spots: inside, same: true, tight: true };
  const ni = spots.findIndex((s) => s.at >= b), pi = (ni < 0 ? spots.length : ni) - 1;
  const prev = pi >= 0 && spots[pi].end <= a ? spots[pi] : undefined, next = ni >= 0 ? spots[ni] : undefined;
  const before = prev ? t.slice(Math.min(past(prev), a), a) : "", after = next ? t.slice(b, next.at) : "";
  if (prev && before.length < 48 && RIGHT_AT.test(before)) return { spots: groupBack(t, spots, pi), same: true, tight: !before.trim() };
  if (next && after.length < 60 && IN_THE.test(after) && !STOP.test(after)) return { spots: groupAhead(t, spots, ni), same: true, tight: true };
  if (prev && !/[.;]/.test(before)) return { spots: groupBack(t, spots, pi), same: true, tight: false };
  if (next && !/[.;]/.test(after)) return { spots: groupAhead(t, spots, ni), same: true, tight: false };
  return { spots: prev ? groupBack(t, spots, pi) : [], same: false, tight: false };
}

// what is said about a thing: the words around it, up to the next thing
const PLACE_AFTER = new RegExp(`^\\s*(?:(?:in|inside|of|at|on)\\s+(?:the\\s+)?(?:\\w+\\s+)?|(?:${ORDINAL})\\s+)?${ROOM_SRC}\\b`);
const NEXT_UP = new RegExp(`${STOP.source}|\\b${ROOM_SRC}\\b`);
function saidOf(t: string, a: number, b: number): { before: string; after: string } {
  let before = t.slice(Math.max(0, a - 60), a);
  for (let m = before.match(STOP); m; m = before.match(STOP)) before = before.slice((m.index as number) + m[0].length);
  const after = t.slice(b, b + 90), skip = after.match(PLACE_AFTER)?.[0].length || 0, end = after.slice(skip).search(NEXT_UP);
  return { before, after: end < 0 ? after : after.slice(0, skip + end) };
}
// how many: a number right in front, never an apartment's or a floor's
const COUNT = /(?:^|[^\w#])\(?(\d{1,2}|two|three|four|five|six|both)\)?\s*(?:x\s+)?(?:(?:of|the|new|old|more|broken|damaged|cracked|missing|small|large|interior|bath\w*|bed\w*|kitchens?|living\w*|dining|hall\w*|room|closets?|cabinets?|smoke|full|sliding|bi\s*fold|folding|mirrored|wood\w*|metal|steel|hollow|solid|core|white|combo|carbon|monoxide|exhaust|light|window|radiator|steam|heat\w*|hot|water|loose|bent|torn|same)\s+){0,4}$/;
const NOT_COUNT = /(?:#|\bno|\bapt|\bapartment|\bunit|\bfloor|\bfl|\bbldg|\bbuilding|\bsuite|\broom)\W*$/;
const countOf = (t: string, spots: Spot[], a: number, b: number): number => {
  const before = t.slice(Math.max(0, a - 60, ...spots.map((s) => (s.no && s.no <= a ? s.no : 0))), a), m = before.match(COUNT);
  if (m && !NOT_COUNT.test(before.slice(0, before.length - m[0].length + 1))) return Math.min(20, num(m[1]));
  return Math.min(20, num(t.slice(b, b + 22).match(/^\s*(?:(?:broken|damaged|missing|cracked|loose)\s+)?(?:x|qty|\()\s*(\d{1,2})\b/)?.[1])
    || num(t.slice(b, b + 40).match(/^\s*(?:in|on|at)\s+(?:the\s+)?(?!bed|br\b|bdrm)\w+\s*\(\s*(\d{1,2})\s*\)/)?.[1])
    || num(t.slice(b, b + 40).match(/^\s*(?:(?:is|are|missing|loose|broken)\s+)*(?:in|on|for|at)\s+(?:the\s+|all\s+)?(\d{1,2}|two|three|four|five|six|both)\s+(?:\w+\s+)?windows?\b/)?.[1])
    || num(t.slice(a, b).match(/\s(\d{1,2}|two|three|four|five|six|both)\s+(?!prong)(?:[a-z]+\s+){0,2}[a-z]+$/)?.[1]));
};

// "2 closet doors in bedroom 1 and bedroom 2" is two doors, not two in each
const EACH = /\b(?:each|apiece|per\s+room|every)\b/;
const share = (n: number, among: number, i: number): number => Math.floor(n / among) + (i < n % among ? 1 : 0);

// words that look like a line on the sheet and are something else: spoken
// for, so no line takes them, and left for the reader in lib/priceBook.ts
const FRONT_DOOR = /\b(?:front|entrance|entry|apartment|apt|main|unit|building|lobby|basement|exit|steel|metal|exterior|outside|roof|vestibule|stairwell|boiler)\s*(?:room\s*|entrance\s*|entry\s*)?doors?\b/g;
const ELSEWHERE = [FRONT_DOOR, CLOSET_DOOR, CABINET_DOOR,
  /\b(?:shower|oven|stove|refrigerator|fridge|dishwasher|medicine\s*cabinet|screen|storm|glass|sliding|garage|elevator|compactor|mail\s*box|terrace|balcony|trap|access|pantry|linen)\s*doors?\b/g,
  /\bdoors?\s*(?:hardware|handles?|knobs?|locks?|closers?|chimes?|bells?|hinges?|strik\w*|frames?|jambs?|sweeps?|saddles?|stops?|stoppers?|peep\w*|viewers?|buzzers?|bars?|trims?|casings?|guides?|tracks?|levers?|way)\b/g,
  /\b(?:tub|bathtub|shower|toilet|utility|slop|laundry)\s*(?:sink\s*)?(?:faucets?|valves?|handles?|knobs?|fixtures?)\b/g,
  /\bmedicine\s*cabinets?\b|\b(?:file|filing|electric\w*|meter|hose|fire)\s*cabinets?\b/g,
  /\b(?:wall|ceiling|tub|bathtub|shower|roof|back\s*splash)\s*tiles?\b|\btiles?\s*(?:walls?|ceiling|around|behind|surround)\b/g,
  /\b(?:wall|ceiling)s?\s*(?:outlets?|sockets?|mount\w*|plates?|cabinets?|units?|lights?|lighting|lamps?|fixtures?|fans?|vents?|paper|heaters?|phones?|hooks?|ac|a\s*c)\b/g,
  /\b(?:kitchen|range|stove|box|window|ceiling)\s*(?:exhaust\s*)?(?:fans?|vents?)\b/g,
];
const HANGS = new RegExp(`${THING}\\s+(?:\\w+\\s+)?(?:in|on|off|at|from|of|to|into|through)\\s+(?:(?:the|a|his|her|${ORDINAL})\\s+|${ROOM_SRC}\\s+)*$`);
const hangsOn = (t: string, a: number): boolean => {
  const lead = t.slice(Math.max(0, a - 80), a), m = lead.match(HANGS), before = saidOf(t, a, a).before;
  return (!!m && !NEAR.test(lead.slice(0, m.index)))
    || (/\b(?:on|off|from|to|against|into|through|along)\s+(?:the\s+|a\s+|that\s+)?$/.test(before) && !WORN.test(before) && !new RegExp(TRADE).test(before));
};
const WANTED = either(NEW, FIX, BAD);
// "new paint", "cracked paint": said of the paint, not of the thing under it
const PAINTWORK = new RegExp(`\\b(?:new|fresh|missing|damaged?|crack\\w*|loose|chang\\w*|repair\\w*|fix\\w*)\\s+(?:coats?\\s+of\\s+)?${TRADE}`, "g");
// wording typed in Settings is already plain words turned into a pattern; one that can't be used is skipped
const typed = (words: string): RegExp => { try { return new RegExp(words, "gi"); } catch { return /$^/g; } };

const DOORS = new Set(PARTNER_SHEET.filter((p) => isInsideDoor(p.key) && p.key !== "hqs_kitchen_cabinet_parts").map((p) => p.key));

// ---- the things on the sheet a text names ----
interface Hit { p: PriceItem | null; a: number; b: number; spots: Spot[]; n: number; tight: boolean; each?: boolean; sf?: string }
function thingsIn(t: string, spots: Spot[], book: PriceItem[]): Hit[] {
  const spokenFor = (re: RegExp): Hit[] => [...t.matchAll(re)].filter((m) => m[0].trim())
    .map((m) => ({ p: null, a: m.index as number, b: (m.index as number) + m[0].length, spots: [], n: 0, tight: false }));
  const hits: Hit[] = ELSEWHERE.flatMap(spokenFor);
  const look = (p: PriceItem, re: RegExp, rule?: Rule) => {
    for (const m of t.matchAll(re)) {
      if (!m[0].trim()) continue;
      const a = m.index as number, b = a + m[0].length, lead = t.slice(Math.max(0, a - 80), a);
      const where = placeOf(t, spots, a, b), said = saidOf(t, a, b), about = `${said.before}|${m[0]}|${said.after}`;
      const sentence = sentenceOf(t, a).words;
      let mine = where.spots;
      if (rule) {
        if (NEAR.test(lead) || WIRES_IN.test(lead) || (rule.here && HARDWARE_ON.test(lead))) continue;
        if (DOORS.has(p.key) && ONLY_A_PART.test(t.slice(b, b + 80)) && !ASKED_NEW.test(lead)) { hits.push({ p: null, a, b, spots: [], n: 0, tight: false }); continue; }
        if (rule.rooms) {
          if (rule.here && !where.same) mine = [];
          // no room said: a tub is in the bathroom and a stove is in the kitchen
          const hint = mine.length || rule.here ? "" : /\b(?:bathtub|tub|toilet|shower)s?\b/.test(sentence) ? "bath" : /\b(?:stove|oven|refrigerator|fridge|counter|countertop)s?\b/.test(sentence) ? "kitchen" : "";
          const fits = mine.filter((s) => rule.rooms?.includes(s.room));
          if (mine.length ? !fits.length : !rule.rooms.includes(hint)) continue;
          mine = fits;
        }
        if ((rule.needs && !rule.needs.test(about)) || rule.unless?.test(about)) continue;
        // "paint the closet doors", "bathroom door peeling paint": painting, not a new door
        if (!rule.paint && new RegExp(TRADE).test(`${said.before}|${said.after}`) && !WANTED.test(`${said.before}|${said.after}`.replace(PAINTWORK, " "))) { hits.push({ p: null, a, b, spots: [], n: 0, tight: false }); continue; }
      }
      const sf = p.unit === "SF" ? sentence.match(/(\d[\d,]*(?:\.\d+)?)\s*(?:sq\s*(?:ft|feet)|sf|sqft|square\s*(?:ft|feet|foot))\b/) : null;
      const count = countOf(t, spots, a, b);
      const n = p.unit === "SF" ? parseFloat((sf?.[1] || "").replace(/,/g, "")) || 1 : rule?.once ? 1 : count > 1 ? count : mine.length === 1 ? mine[0].n : 1;
      hits.push({ p, a, b, spots: mine, n, tight: where.tight, each: p.unit !== "SF" && (rule?.once || count < 2 || EACH.test(sentence)), ...(sf ? { sf: sf[0] } : {}) });
    }
  };
  for (const p of book) {
    const rule = p.sheet ? RULES.get(p.key) : undefined;
    if (rule) look(p, rule.words, rule);
    if (rule?.also) look(p, rule.also, { ...rule, rooms: undefined, here: false });
    if (p.sheet && p.extra) look(p, typed(p.extra));
  }
  // the longest wording wins the words; on a tie the line for this one room
  // beats the line for any room. A line item they wrote themselves in
  // Settings beats them all, and the other reader prices it.
  const wide = (h: Hit) => (h.p ? RULES.get(h.p.key)?.rooms?.length || 8 : 9);
  hits.sort((x, y) => (y.b - y.a) - (x.b - x.a) || wide(x) - wide(y));
  const kept: Hit[] = book.filter((p) => p.key.startsWith("own:")).flatMap((p) => spokenFor(typed(p.words)));
  for (const h of hits) {
    // ("kitchen and bathroom faucets" is one word for two lines; "closet door" is never also a bedroom's door)
    const door = !!h.p && !!RULES.get(h.p.key)?.here;
    if (!kept.some((k) => h.a < k.b && k.a < h.b && (door || !k.p || !h.p || !k.spots.length || !h.spots.length || k.spots.some((s) => h.spots.includes(s))))) kept.push(h);
  }
  return kept;
}

const WITH_IT = /^(?:[\s,:]|\b(?:needs?|to|be|is|are|must|should|has|have|and|then|also|replac\w*|install\w*|new|it)\b)*/;
const WITH_ROOM = new RegExp(`^(?:\\s*(?:the|all|entire|whole|in|of|his|her|their|\\d|${ORDINAL})\\b)*\\s*(?:${ROOM_SRC}\\b|${SURFACE}|\\b(?:apartment|apt|unit)\\b)`);

// a leak that is over, or only what did the damage
const DRY = /\b(?:after|from|due\s+to|because\s+of|old|past|previous|fixed)\s+(?:\w+\s+){0,2}leaks?\b|\b(?:no\s+longer|not|isn'?t|stopped|was|were|been)\s+(?:\w+\s+)?(?:leaking|dripping)\b|\bleaks?\s+(?:damaged?\b|(?:(?:is|was|were|has|have|been|now|already)\s+)*(?:repaired|fixed|stopped|resolved|corrected|sealed|done)\b)/g;

// ---- one text: its things, and on an HQS job its walls, ceilings and rooms ----
interface Entry { n: number; wall?: { n: number; key: string }; ceiling?: string; leak?: string; whole?: boolean }
interface OneText { counts: Map<string, Map<string, number>>; rooms: Map<string, Entry>; rest: string; flat: boolean }
function readOne(text: string, book: PriceItem[], hqs: boolean, worn: boolean): OneText {
  const t = tidy(text), spots = spotsIn(t), kept = thingsIn(t, spots, book);
  const counts: OneText["counts"] = new Map(), rooms: OneText["rooms"] = new Map();
  const blank: [number, number][] = [];
  const things = kept.filter((h): h is Hit & { p: PriceItem } => !!h.p);
  let flat = things.some((h) => isFlat(h.p.key));

  for (const h of things) {
    const rule = RULES.get(h.p.key), mine = getOr(counts, h.p.key, () => new Map<string, number>());
    (h.spots.length ? h.spots.map((s) => s.id) : ["|"]).forEach((id, i, ids) => {
      // (square feet nobody gave stay at 1, to be measured, however many rooms there are)
      const n = h.each ? h.n : h.p.unit === "SF" ? (i ? 0 : h.n) : share(h.n, ids.length, i);
      if (n) mine.set(id, Math.max(mine.get(id) || 0, n));
    });
    blank.push([h.a, h.b]);
    if (h.sf) { const at = t.indexOf(h.sf, sentenceOf(t, h.a).from); blank.push([at, at + h.sf.length]); }
    // painting that is the line itself (a radiator, a stair landing) is paid for in it
    if (rule?.paint) {
      const { before, after } = saidOf(t, h.a, h.b);
      for (const [words, at] of [[before, h.a - before.length], [after, h.b]] as const) for (const m of words.matchAll(TRADES)) blank.push([at + (m.index as number), at + (m.index as number) + m[0].length]);
    }
    // "front entrance door, install security chain": the door is where the chain goes
    if (rule?.onDoor) for (const m of t.matchAll(FRONT_DOOR)) {
      const at = m.index as number, end = at + m[0].length;
      if (sentenceOf(t, at).from === sentenceOf(t, h.a).from && !NEW.test(saidOf(t, at, end).before) && !/^\s*(?:(?:is|was|needs?|to|be)\s+)*(?:replac|broken|busted|missing)/.test(t.slice(end))) blank.push([at, end]);
    }
    // "front door light fixture": the door is only where the light is
    if (!DOORS.has(h.p.key)) {
      const on = t.slice(0, h.a).match(/\b(?:(?:front|entrance|entry|apartment|apt|main|lobby|basement|unit)\s+)*doors?\s+$/);
      if (on) blank.push([on.index as number, h.a]);
    }
    // "bedroom door to be replaced and painted": the paint goes with the new door
    if (DOORS.has(h.p.key)) {
      const gap = t.slice(h.b).match(WITH_IT)?.[0].length || 0, at = h.b + gap, m = t.slice(at).match(new RegExp(`^${TRADES.source}`));
      if (m && !/plaster|skim|spackl/.test(m[0]) && !WITH_ROOM.test(t.slice(at + m[0].length))) blank.push([at, at + m[0].length]);
    }
    // "kitchen faucet": that kitchen is where the faucet is, not a room to paint
    if (h.tight) for (const s of h.spots) if (!new RegExp(TRADE).test(t.slice(s.end, s.end + 40).split(/[.;,]|\band\b/)[0])) blank.push([s.at, s.end]);
  }
  // "light fixture on the ceiling": the ceiling is where it hangs
  for (const m of t.matchAll(g(SURFACE))) if (hangsOn(t, m.index as number)) blank.push([m.index as number, (m.index as number) + m[0].length]);

  if (hqs) {
    const has = new Set(book.map((p) => p.key));
    const pick = (room: Room, ...kinds: string[]): string | undefined => kinds.map((k) => `hqs_${room}_${k}`).find((k) => has.has(k));
    const entry = (s: Spot): Entry => { const e = getOr<string, Entry>(rooms, s.id, () => ({ n: s.n })); e.n = Math.max(e.n, s.n); flat = true; return e; };
    for (const m of t.matchAll(g(SURFACE))) {
      const a = m.index as number, b = a + m[0].length;
      if ((!worn && !BARE.test(sentenceOf(t, a).words)) || kept.some((k) => a < k.b && k.a < b) || ROCK.test(sentenceOf(t, a).words) || NEAR.test(t.slice(Math.max(0, a - 80), a)) || hangsOn(t, a)) continue;
      const { before, after } = saidOf(t, a, b), about = `${before} ${after}`;
      const hole = /\bholes?\b/.test(about) && !/\b(?:bubbl|chip|crack|peel|damag)\w*/.test(about), minor = /\bminor\b/.test(about);
      const where = placeOf(t, spots, a, b).spots, said = countOf(t, spots, a, b), total = said > 1 && where.length > 1 && !EACH.test(sentenceOf(t, a).words);
      for (const [i, s] of where.entries()) {
        if (m[0].startsWith("wall")) {
          const key = pick(s.room, ...(hole ? ["wall_hole"] : /\b(?:buckl|bulg)\w*/.test(about) ? ["wall_bulge"] : minor ? ["wall_minor"] : []), "wall");
          if (!key) continue;
          const n = total ? Math.max(1, share(said, where.length, i)) : said || (/\ball\s+(?:the\s+)?$/.test(before) ? 4 : m[0] === "walls" ? 2 : 1), e = entry(s);
          // the same wall in two sets of words is one wall, at the plain wall's price
          e.wall = { n: Math.max(e.wall?.n || 0, n), key: e.wall && e.wall.key !== key ? pick(s.room, "wall") || key : key };
        } else {
          // leaking now, not "after leak"
          const wet = /\b(?:leaking|leaks?|drip\w*)\b/.test(after.replace(DRY, "")) || /\b(?:leaking|dripping)\s+(?:\w+\s+){0,2}$/.test(before) || /(?:^|[^a-z\s]|\b(?:water|active|hqs|is|a|the)\b)\s*leaks?\s+(?:coming\s+)?(?:from|through|in)\s+(?:\w+\s+){0,2}$/.test(before);
          const leak = wet ? pick(s.room, "ceiling_leak") : undefined;
          // (the sheet has no hallway ceiling: the hallway's own line is the one that covers it)
          const key = leak || pick(s.room, ...(/\b(?:mold[ys]?|mildew\w*)\b/.test(about) ? ["ceiling_mold"] : hole ? ["ceiling_hole"] : minor ? ["ceiling_minor"] : []), "ceiling", "room");
          if (!key) continue;
          const e = entry(s);
          if (leak) e.leak = leak; else e.ceiling = e.ceiling && e.ceiling !== key ? pick(s.room, "ceiling") || key : key;
        }
        blank.push([a, b]);
      }
    }
    // the trades with no wall or ceiling to them ("bathroom scrape plaster paint") mean the whole room
    const runs = [...t.matchAll(TRADES)];
    const about = new RegExp(`${THING}(?:\\s*:\\s*|\\s+)(?:(?!${ROOM_SRC}\\b|${SURFACE})\\w+\\s+){0,6}$`), aThing = new RegExp(THING);
    const straightOn = new RegExp(`^(?:[\\s:]|\\b(?:the|all|of|both|his|her|their|entire|whole|full|one|two|three|\\d|${ORDINAL})\\b)*$`);
    const onto = (ss: Spot[]): boolean => new RegExp(`^\\s*(?:'s\\s*)?(?:\\d\\s+|the\\s+)?(?:${THING}|${SURFACE})`).test(t.slice(past(ss[ss.length - 1])));
    for (const m of runs) {
      const a = m.index as number, b = a + m[0].length, { from, words } = sentenceOf(t, a);
      if (ROCK.test(words) || blank.some(([x, y]) => a < y && x < b)) continue;       // (spoken for: the paint on a new door, a radiator's)
      const plaster = /plaster|skim|spackl/.test(m[0]);
      const ni = spots.findIndex((s) => s.at >= b), first = spots.find((s) => s.at >= from), so = t.slice(from, a);
      // "replace the outlet and paint bedroom": that bedroom, whatever came before it
      const next = ni >= 0 && straightOn.test(t.slice(b, spots[ni].at));
      const afresh = next && /(?:,|\b(?:and|then|also))\s*$/.test(so) && aThing.test(so.slice(so.search(new RegExp(`\\b${ROOM_SRC}\\b`)) + 1));
      // "window frame peeling paint", "door to be replaced and painted", "paint the closet": about that thing, not the room
      if (!plaster && !afresh && about.test(so)) continue;
      if (new RegExp(`^\\s*(?:(?!replac|repair|install|fix|new\\b|remov|${ROOM_SRC}\\b)\\w+\\s+){0,2}?${THING}`).test(t.slice(b))) continue;
      const roomFirst = !!first && first.at < (runs.find((r) => (r.index as number) >= from)?.index ?? 0);
      // "plaster paint bathroom plaster paint bedroom": this PO says the work, then the room
      if (next && (!roomFirst || afresh)) {
        const ahead = groupAhead(t, spots, ni);
        if (!onto(ahead)) for (const s of ahead) if (pick(s.room, "room")) entry(s).whole = true;
        continue;
      }
      const place = placeOf(t, spots, a, b).spots;
      // ("peeling paint on the bedroom door" is about the door)
      if (place.length && place[0].at >= b && onto(place)) continue;
      if (place.every((s) => !rooms.has(s.id))) for (const s of place) if (pick(s.room, "room")) entry(s).whole = true;
    }
  }
  let rest = t;
  for (const [a, b] of blank) rest = rest.slice(0, a) + " ".repeat(b - a) + rest.slice(b);
  // (nothing of theirs in it: the other reader gets the words exactly as they came)
  return { counts, rooms, rest: things.length || flat ? rest : text, flat };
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
  `[^.;,\\n]*?\\b(?:already\\s+(?:been\\s+)?${DONE}|${DONE}\\s+already|not\\s+(?:needed|required|necessary|included|part\\s+of|in\\s+scope)|no\\s+longer\\s+(?:needed|required)|by\\s+others)\\b[^.;,\\n]*?${ENDS}`,
].map((src) => new RegExp(src, "gi"));
const askedFor = (text: string): string => NOT_ASKED.reduce((t, re) => t.replace(re, " "), (text || "").replace(/[\u2018\u2019\u02bc]/g, "'"));

// Every line of theirs a PO asks for, and the words left over for the other
// reader. The texts are the same PO said more than once (its description, its
// rows), so the biggest count for a room wins and nothing is added up twice.
export function readPartnerSheet(said: string[], book: PriceItem[]): { lines: PriceLineOut[]; rest: string[] } {
  const texts = said.map(askedFor);
  const byKey = new Map(book.map((p) => [p.key, p]));
  const all = texts.map(tidy).join(". ");
  const worn = WORN.test(all) || new RegExp(TRADE).test(all);
  const read = texts.map((x) => readOne(x, book, book.some((p) => isFlat(p.key)), worn));
  const lines = new Map<string, PriceLineOut>();
  const put = (key: string, qty: number) => {
    const p = byKey.get(key), had = lines.get(key);
    if (had) had.qty = Math.round((had.qty + qty) * 100) / 100;
    else if (p && qty > 0) lines.set(key, { key, description: p.description, qty, unit: p.unit, unit_price: p.price });
  };

  // ---- walls, ceilings and rooms ----
  const rooms = new Map<string, Entry & { whole2?: boolean }>();
  for (const r of read) for (const [id, e] of r.rooms) {
    const had = getOr<string, Entry & { whole2?: boolean }>(rooms, id, () => ({ n: e.n }));
    had.n = Math.max(had.n, e.n);
    if (e.wall) had.wall = { n: Math.max(had.wall?.n || 0, e.wall.n), key: had.wall?.key || e.wall.key };
    had.ceiling = had.ceiling || e.ceiling;
    had.leak = had.leak || e.leak;
    // "plaster/paint bathroom" on the row under "bathroom ceiling peeling" is that ceiling
    // again, so the room counts only where the same text means both, or nothing says less
    if (e.whole) { had.whole = true; had.whole2 = had.whole2 || !!(e.wall || e.ceiling); }
  }
  // "bedroom walls" beside "first bedroom 4 walls, second bedroom 4 walls" is those bedrooms again
  for (const [id, e] of [...rooms]) {
    const named = id.endsWith("|") ? [...rooms].find(([k]) => k !== id && k.startsWith(id))?.[1] : undefined;
    if (!named) continue;
    if (!named.whole) { named.wall = named.wall || e.wall; named.ceiling = named.ceiling || e.ceiling; }
    named.leak = named.leak || e.leak;
    rooms.delete(id);
  }
  for (const [id, e] of rooms) {
    const whole = `hqs_${id.split("|")[0]}_room`, price = (k: string | undefined) => (k && byKey.get(k)?.price) || 0;
    const parts = (e.wall?.n || 0) * price(e.wall?.key) + price(e.ceiling), pieces = (e.wall?.n || 0) + (e.ceiling ? 1 : 0);
    // a room's walls and ceiling never cost more than the whole room does
    if (byKey.has(whole) && (e.whole2 || (e.whole && !pieces) || (pieces > 1 && parts >= price(whole)))) put(whole, e.n);
    else {
      if (e.wall) put(e.wall.key, e.wall.n * e.n);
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
  for (const id of counts.get("hqs_detector_battery")?.keys() || []) counts.get("hqs_detector")?.delete(id);
  for (const [key, ids] of counts) {
    let named = 0;
    for (const room of KINDS) {
      const plain = ids.get(`${room}|`) || 0, byName = [...ids].filter(([id]) => id.startsWith(`${room}|`) && !id.endsWith("|")).reduce((s, [, n]) => s + n, 0);
      named += Math.max(plain, byName);
    }
    const total = Math.max(named, ids.get("|") || 0);
    put(key, RULES.get(key)?.once ? Math.min(1, total) : total);
  }

  // the walls are paid for at the sheet's price: no plaster, primer or paint goes beside them
  const flat = read.some((r) => r.flat), whole = /^\s*(?:the\s+)?(?:entire\s+|whole\s+|full\s+)?(?:apartment|apt|unit)\b/;
  const rest = read.map((r) => (!flat ? r.rest : tidy(r.rest).split(/([.;])/).map((s) => (ROCK.test(s) ? s : s.replace(TRADES, (m, ...x) => (whole.test(s.slice((x[x.length - 2] as number) + m.length)) ? m : " ")))).join("")));
  return { lines: [...lines.values()], rest };
}
