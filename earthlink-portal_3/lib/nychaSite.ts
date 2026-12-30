// How the office and NYCHA write where a job is. Two readings, both pure.
//
// siteOf: the Buildings column of a contract's sheet says where the job is
// ("B2 4A", "100 Main Ave Apt 4A"), what it is ("Water station", "Repair
// stairhall doors"), or both in one breath ("B2 4A countertop"). Here the two
// are told apart, so a PO that came off that sheet can say what its work is.
// Only words that are plainly work count: anything else is a place, so an odd
// address is never printed as what was done.
//
// sameDev: the same development however it is written. A street that happens to
// be called like one ("1250 Grant Ave") is not it.
const text = (v: unknown): string => (v === null || v === undefined ? "" : String(v)).trim();

export interface Site { where: string; work: string }

const STREET = "(?:streets?|sttreet|str|st|avenue|ave|av|road|rd|blvd|boulevard|place|pl|drive|dr|walk|lane|ln|court|ct|parkway|pkwy|plaza|terrace|ter)\\b\\.?";
const DIR = "(?:(?:east|west|north|south|[ewns])\\b\\.?\\s+)?";
const FLAT = "(?:apt\\.?|apartment|#)?\\s*#?\\d{1,2}\\s?[a-z]\\b";
const BLDG = "(?:b|bl?d?g|buildings?)\\.?\\s*";
// what a line can start with that is only where: the rest of it is the work
const LEADS = [
  // building numbers, an apartment after them or not: "B2 4A", "B2, B3", "b1-b4"
  new RegExp(`^${BLDG}#?\\s*\\d{1,2}[a-z]?\\b(?:\\s*(?:,|&|\\.|/|-|and)\\s*(?:${BLDG})?#?\\d{1,2}[a-z]?\\b)*(?:\\s+${FLAT})?`, "i"),
  // a street address, with its apartment
  new RegExp(`^\\d[\\d-]*[a-z]?\\s+${DIR}(?:[\\w'.]+\\s+){0,2}?${STREET}(?:\\s+[a-z]\\b)?(?:\\s*[,-]?\\s*${FLAT})?`, "i"),
  // the short way: "100 Main 4A", "100 4A"
  new RegExp(`^\\d[\\d-]*\\s+(?:[a-z][a-z'.]{2,}\\s+){0,2}?${FLAT}`, "i"),
];
const JOB = new RegExp(`\\b(?:${[
  "doors?(?:\\b|\\d)", "repair", "replac", "install", "remov", "debri", "clean", "paint", "plaster", "prim(?:e|er|ing)\\b", "til(?:es?|ing)\\b", "floors\\b", "flooring", "wood floor", "con(?:cr|ce)", "fenc", "gates?\\b", "canopy",
  "windows?\\b", "cabinets?\\b", "counter ?tops?", "sin(?:k|jk)s?\\b", "slo[pb]\\b", "tub\\b", "toilet", "faucet", "shower", "vanit", "hopp?er", "(?:water|hose|cooling|charging) ?stations?\\b", "fountains?\\b", "drains?\\b", "exhaust", "fans?\\b",
  "ducts?\\b", "a/?cs?\\b", "btu", "heaters?\\b", "radiator", "gfis?\\b", "outlets?\\b", "electric", "lights?\\b", "lighting", "camera", "monitor", "intercom", "buzzer", "detector", "alarm", "plates?\\b", "cages?\\b", "ladder", "contai", "mail ?box",
  "signs?\\b", "plywood", "sheet ?rock", "drywall", "ceilings?\\b", "walls?\\b", "mold", "baseboard", "locks?\\b", "cylinder", "hinge", "push ?bar", "bucks?\\b", "button ?up", "carpent", "brick", "gazeb", "gravel", "black ?top", "asphalt", "paving",
  "bas\\w*ball", "refrig", "stove", "washer", "move ?-?outs?\\b", "gara?ba?ge", "motors?\\b", "amateur", "armature", "railings?\\b", "ramp\\b", "scaffold", "demo\\b", "demolition", "leaks?\\b", "caulk", "weld", "re-?wire", "wiring", "hatch", "covers?\\b",
  "glass\\b", "frames?\\b", "furniture", "shel(?:f|ves)\\b", "blinds\\b", "terrazzo", "vct\\b", "epoxy", "pip(?:es?|ing)\\b", "plumbing", "pumps?\\b", "valves?\\b", "trees?\\b", "hoses?\\b", "adapt[eo]r",
].join("|")})`, "i");
// where one of those words is part of a place's name: a room or a shop, a
// floor, a street ("100 Gates Ave", or "100 Gates 4A")
const NAMED = [
  /\b(?:motor|compactor|tank|boiler|electric\w*|carpent\w*|plumb\w*|glaz\w*|brick ?layers?|paint\w*|repairs?|garbage|pump|meter)\s+(?:rooms?|rm|shops?)\b|\b\d+(?:st|nd|rd|th)\s+fl(?:oor)?s?\b/gi,
  new RegExp(`\\b\\d[\\d-]*[a-z]?\\s+${DIR}(?:[\\w'.]+\\s+){0,2}?${STREET}`, "gi"),
  new RegExp(`\\b\\d{3}[\\d-]*\\s+(?:[a-z][a-z'.]{2,}\\s+){1,2}?${FLAT}`, "gi"),
];
const isJob = (s: string): boolean => JOB.test(NAMED.reduce((t, re) => t.replace(re, " "), s));

export const siteOf = (buildings: unknown): Site => {
  // (typed in a hurry: "b2 4a" is Building 2, Apartment 4A, and prints as B2 4A)
  const s = text(buildings).replace(/\s+/g, " ").replace(/^[\s,;:/-]+|[\s,;:/-]+$/g, "").replace(/\b(?:b\d{1,2}|\d{1,3}[a-z])\b/gi, (m) => m.toUpperCase());
  const said = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  if (!/[a-z0-9]/i.test(s)) return { where: "", work: "" };
  // an air conditioner by its size alone: "24000"
  if (/^\d{4,5}$/.test(s) && Number(s) % 1000 === 0 && Number(s) >= 5000 && Number(s) <= 60000) return { where: "", work: `${s} BTU` };
  if (!isJob(s)) return { where: s, work: "" };
  for (const lead of LEADS) {
    const m = s.match(lead), rest = m ? s.slice(m[0].length).replace(/^[\s,;:./&-]+/, "") : "";
    if (m && rest && isJob(rest)) return { where: m[0].trim(), work: said(rest) };
  }
  return { where: "", work: said(s) };
};

// ---- the development ----
// "VLADECK FEDERAL" and "Vladeck", "GRANT" and "Grant General", "SMITH" and
// "Alfred E. Smith Houses", "ST NICHOLAS" and "Nicks", "LAGUARDIA" and "La
// Guardia", "INGERSOLL" and "Ignersoll". (Plurals are taken off first, so the
// words below stand without their S.)
const NOISE = new Set(["HOUSE", "HSE", "FEDERAL", "STATE", "CITY", "GENERAL", "CONSOLIDATED", "CONSOLIDATION", "CONSOL", "CONSO", "NYCHA", "THE", "DEVELOPMENT", "APARTMENT", "APT", "ADDITION", "MGMT", "MANAGEMENT", "OFFICE", "OF", "AND", "GARDEN", "GDN", "GRDN", "GRD", "GROUND", "S"]);
const SHORT: Record<string, string> = { NICK: "NICHOLA", ST: "SAINT", WASH: "WASHINGTON", LEX: "LEXINGTON", RD: "ROAD", AV: "AVENUE", AVE: "AVENUE", BLVD: "BOULEVARD" };
const ROADS = new Set(["STREET", "ROAD", "AVENUE", "BOULEVARD"]);
const ADDRESS = new RegExp(`\\b\\d[\\d-]*[a-z]?\\s+${DIR}(?:[\\w'.]+\\s+){0,2}?${STREET}`, "gi");
const PART: Record<string, string> = { I: "1", II: "2", III: "3", IV: "4", "1": "1", "2": "2", "3": "3", "4": "4" };
const devWords = (v: unknown): { words: string[]; part: string } => {
  const all = text(v).replace(ADDRESS, " ").toUpperCase().replace(/[^A-Z0-9]+/g, " ").split(" ").map((w) => (w.length > 3 ? w.replace(/S$/, "") : w)).filter((w) => w && !NOISE.has(w) && !/^0\d+$/.test(w));
  // ("St Nicholas" is Saint Nicholas, "Smith St" and "E 152nd St" are streets)
  const nth = (w?: string) => /^\d+(?:ST|ND|RD|TH)$/.test(w || "");
  return { words: all.filter((w) => !PART[w]).map((w, i, own) => (w === "ST" && i > 0 && (i === own.length - 1 || nth(own[i - 1])) ? "STREET" : w === "E" && nth(own[i + 1]) ? "EAST" : w === "W" && nth(own[i + 1]) ? "WEST" : SHORT[w] || w)), part: all.map((w) => PART[w]).find(Boolean) || "" };
};
const flatDev = (v: unknown): string => text(v).toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
// one slip of the finger: a letter too many, missing or wrong, or two the wrong way round
const slip = (a: string, b: string): boolean => {
  if (a === b) return true;
  if (a[0] !== b[0] || Math.min(a.length, b.length) < 4 || Math.max(a.length, b.length) < 5) return false;
  let i = 0;
  while (a[i] === b[i]) i += 1;
  const x = a.slice(i), y = b.slice(i);
  return x.slice(1) === y.slice(1) || x === y.slice(1) || x.slice(1) === y || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
};
export const sameDev = (a: unknown, b: unknown): "same" | "unknown" | "different" => {
  if (flatDev(a) && flatDev(a) === flatDev(b)) return "same"; // (some developments are named by their address)
  const x = devWords(a), y = devWords(b);
  if (!x.words.length || !y.words.length) return "unknown";
  if (x.part && y.part && x.part !== y.part) return "different"; // Morris I and Morris II
  const [short, long] = x.words.length <= y.words.length ? [x.words, y.words] : [y.words, x.words];
  // every word of the shorter name is in the longer one, and one of them past doubt
  const sure = (w: string) => (w.length >= 3 && long.includes(w)) || (w.length >= 5 && long.some((l) => l.length >= 5 && slip(w, l)));
  // (one of them with a street's name after it may be an address: that can't be told)
  if (short.every((w) => long.some((l) => slip(w, l))) && short.some(sure)) return long.some((l) => ROADS.has(l) && !short.includes(l)) ? "unknown" : "same";
  return slip(x.words.join(""), y.words.join("")) ? "same" : "different";
};
