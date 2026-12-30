// What a NYCHA PO is on this portal, worked out from what is already here.
//
// NYCHA's purchase order is its Blanket Release ("This Purchase Order (PO)"),
// numbered contract-release: 2442583-494. Before it comes there is our own
// proposal for the work, the walk sheet. So here every release IS a PO, and a
// proposal NYCHA hasn't answered yet is a PO still on its way: when the release
// comes, the proposal's card becomes that PO, never a second one.
//
// Nothing new is stored in the database. The release's row is the PO, and the
// few words it has no column for (what the work is, what was delivered, which
// proposal it came from, the day NYCHA wrote it) are kept as lines in its
// notes, each with its own name in front ("[Work] Canopy cleaning"). Every
// other line in the notes stays exactly as it was.
//
// A PO made from our own proposal, before NYCHA's PDF is here, says so ("[Made
// from] PROP-2026-270"; "[Lines from]" when only its lines are the proposal's).
// Until NYCHA's lines take their place, those come and go with that proposal:
// the wrong one picked never leaves its lines behind to be billed.
//
// One rule above the rest: tying a proposal to a PO never changes what the
// invoice or the Statement of Services bills. Those two take a proposal's
// quantities, at today's price book, over the PO's own lines whenever the
// proposal carries the release's number (lib/releaseDoc). So nothing here puts
// that number on a proposal: the PO's notes name the proposal, for its words,
// and the PO keeps lines of its own. A number somebody typed on a proposal
// stays theirs, until NYCHA's PDF says something else.
//
// The totals are read here to tell which proposal a PO came from and whether
// the two still agree. They are never shown: a PO is the work, and what it
// pays is on the Releases, Proposals and Invoice Package tabs.
//
// Pure: no database, no screen. The POs tab, the intake and the paper all read
// a PO through these.
import { contractKey } from "./matchRelease";
import { sameDev, siteOf, type Site } from "./nychaSite";
import { pdfSafeText } from "./photoPdf";

export type PoFile = { name: string; path: string };
export interface PoContract { id: string; number: string; name?: string | null }
export interface PoRelease {
  id: string; contract_id: string; rel_number: string;
  location?: string | null; address?: string | null; buildings?: string | null; ticket?: string | null;
  amount?: number | string | null; notes?: string | null; attachments?: PoFile[] | null;
  received?: boolean | null; canceled?: boolean | null; payroll_done?: boolean | null;
  invoice_sent?: string | null; paid_date?: string | null; date_completed?: string | null; created_at?: string | null;
}
export interface PoSheet {
  id: string; number: string; contract_id?: string | null; status?: string | null;
  job?: string | null; development?: string | null; address?: string | null; apt?: string | null; stairhall?: string | null;
  release_number?: string | null; nycha_staff?: string | null; total?: number | string | null; created_at?: string | null;
}
export interface PoDay { release_id?: string | null; day: string; employee_id?: string | null; description?: string | null }
export interface PoLine { line?: number | null; code?: string | null; description?: string | null; qty?: number | string | null; uom?: string | null }

const text = (v: unknown): string => (v === null || v === undefined ? "" : String(v)).trim();
const num = (v: unknown): number => { const n = Number(v); return isFinite(n) ? n : 0; };
export const isIso = (s: unknown): boolean => /^\d{4}-\d{2}-\d{2}$/.test(text(s));

// ---- the number ----
// "007" and "7" are the same release; a number may be stored either way
export const relKey = (v: unknown): string => text(v).replace(/^0+(?=\d)/, "");
export const relVariants = (v: unknown): string[] => {
  const raw = text(v), base = relKey(raw);
  const out = new Set<string>([raw]);
  if (base) out.add(base);
  if (/^\d+$/.test(base)) for (let w = base.length + 1; w <= 5; w += 1) out.add(base.padStart(w, "0"));
  return Array.from(out).filter(Boolean);
};
// the PO number the way NYCHA prints it: "2442583-494"
export const poNumberOf = (contract: unknown, rel: unknown): string => {
  const c = contractKey(text(contract)) || text(contract), r = relKey(rel);
  return [c, r].filter(Boolean).join("-");
};
// What someone typed for a PO number, on a proposal of `contract`: "494",
// "#494", "2442583-494", "PO 2442583 494", or the invoice number's way of
// running them together, "2442583494". The contract comes back only when it
// was typed, so the wrong contract can be said out loud.
export const readPoNumber = (typed: string, contract: unknown): { rel: string; contract: string } | null => {
  const groups = text(typed).match(/\d+/g) || [];
  const own = contractKey(text(contract));
  if (!groups.length) return null;
  if (groups.length === 1) {
    const g = groups[0];
    if (own && g.length > own.length && g.startsWith(own)) return { contract: own, rel: relKey(g.slice(own.length)) };
    // six digits or more is a contract by itself, not a release
    return g.length >= 6 ? null : { contract: "", rel: relKey(g) };
  }
  // two or more numbers: the contract, then the release (a contract that has a
  // dash of its own, "2215867-2", is taken off whole)
  const at = groups.findIndex((g) => g.length >= 6);
  if (at < 0) return null;
  const mine = text(contract).match(/\d+/g) || [];
  const whole = mine.length > 1 && groups.length > at + mine.length && mine.every((g, i) => groups[at + i] === g);
  const left = groups.slice(at + (whole ? mine.length : 1));
  return left.length === 1 && left[0].length < 6 ? { contract: relKey(groups[at]), rel: relKey(left[0]) } : null;
};

// ---- the words a PO keeps ----
export interface PoWords {
  work: string;      // what the work is, as typed on the PO
  items: string[];   // what was delivered or installed, one to a line: "2 Water Station"
  proposal: string;  // the proposal it came from ("PROP-2026-270"), or NO_PROPOSAL
  ordered: string;   // the day NYCHA wrote it, YYYY-MM-DD
  rev: string;       // which version of NYCHA's PDF its lines are off: "" is the first
  shipTo: string;    // the ship-to on NYCHA's PDF: the development's office, not always where the work is
  place: string;     // the address a proposal put on it: that one goes when the proposal does, and one somebody typed stays
  person: string;    // who that PDF delivers to: "Dana Cruz, dana.cruz@nycha.nyc.gov"
  sos: string;       // the day its Statement of Services was made, YYYY-MM-DD
  open: boolean;     // "not done yet", said by hand over a done payroll or an old invoice
  madeFrom: string;  // the proposal all of it came from, its lines, total and place: NYCHA's PDF isn't in yet
  linesFrom: string; // or only its lines did
  rest: string;      // everything else in the notes, as it was
}
export const NO_PROPOSAL = "none";
// (in brackets, so a line somebody types in the notes box is never taken for one)
const TAG = /^\[(Work|Item|Proposal|Ordered|Rev|Ship to|Place|For|SOS|Not done|Made from|Lines from)\][ \t]*(.*)$/;
// (typed that way all the same: round brackets keep it an ordinary note)
const plainNotes = (typed: string): string => typed.split(/\r\n|\r|\n/).map((x) => (TAG.test(x.trim()) ? x.trim().replace(/^\[([^\]]*)\]/, "($1)") : x)).join("\n");
export const readWords = (notes: string | null | undefined): PoWords => {
  const out: PoWords = { work: "", items: [], proposal: "", ordered: "", rev: "", shipTo: "", place: "", person: "", sos: "", open: false, madeFrom: "", linesFrom: "", rest: "" };
  const work: string[] = [], rest: string[] = [];
  for (const ln of (notes || "").split(/\r\n|\r|\n/)) {
    const m = ln.match(TAG);
    if (!m) { rest.push(ln); continue; }
    const v = m[2].trim();
    if (m[1] === "Work") work.push(v);
    else if (m[1] === "Item") { if (v) out.items.push(v); }
    else if (m[1] === "Proposal") out.proposal = v;
    else if (m[1] === "Rev") out.rev = v;
    else if (m[1] === "Ship to") out.shipTo = v;
    else if (m[1] === "Place") out.place = v;
    else if (m[1] === "For") out.person = v;
    else if (m[1] === "Not done") out.open = true;
    else if (m[1] === "Made from") out.madeFrom = v;
    else if (m[1] === "Lines from") out.linesFrom = v;
    else if (!isIso(v)) rest.push(ln);
    else if (m[1] === "Ordered") out.ordered = v;
    else out.sos = v;
  }
  out.work = work.join("\n").trim();
  out.rest = rest.join("\n").trim();
  return out;
};
const linesIn = (s: string): string[] => s.split(/\r\n|\r|\n/).map((x) => x.trim());
// the notes with some of those words changed, the others and every other line kept
export const writeWords = (notes: string | null | undefined, change: Partial<PoWords>): string => {
  const w = { ...readWords(notes), ...change, ...(change.rest === undefined ? {} : { rest: plainNotes(change.rest) }) };
  const work = linesIn(w.work.trim());
  return [
    ...(w.work.trim() ? work.map((x) => `[Work] ${x}`) : []),
    ...w.items.map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean).map((x) => `[Item] ${x}`),
    ...(text(w.proposal) ? [`[Proposal] ${text(w.proposal)}`] : []),
    ...(text(w.madeFrom) ? [`[Made from] ${text(w.madeFrom)}`] : text(w.linesFrom) ? [`[Lines from] ${text(w.linesFrom)}`] : []),
    ...(isIso(w.ordered) ? [`[Ordered] ${w.ordered}`] : []),
    ...(Number(w.rev) > 0 ? [`[Rev] ${Number(w.rev)}`] : []),
    ...(text(w.shipTo) ? [`[Ship to] ${text(w.shipTo).replace(/\s+/g, " ")}`] : []),
    ...(text(w.place) ? [`[Place] ${text(w.place).replace(/\s+/g, " ")}`] : []),
    ...(text(w.person) ? [`[For] ${text(w.person).replace(/\s+/g, " ")}`] : []),
    ...(isIso(w.sos) ? [`[SOS] ${w.sos}`] : []),
    ...(w.open ? ["[Not done]"] : []),
    ...(w.rest.trim() ? [w.rest.trim()] : []),
  ].join("\n");
};
// The notes box saved: what was typed in it, and any line that landed on the
// PO while it was being typed (the crew's "nobody home" comes in by text)
export const keepNew = (was: string, typed: string, now: string): string => {
  const before = linesIn(was), mine = linesIn(typed);
  return [typed.trim(), ...linesIn(now).filter((x) => x && !before.includes(x) && !mine.includes(x))].filter(Boolean).join("\n");
};
// The items box saved on a list somebody else changed meanwhile: what was typed
// here goes in, what was taken out here comes out, and their lines stay
export const mergeItems = (was: string, typed: string, now: string[]): string[] => {
  const before = linesIn(was).filter(Boolean), mine = linesIn(typed).filter(Boolean);
  if (before.join("\n") === now.join("\n")) return mine;
  const out = before.filter((x) => !mine.includes(x));
  return [...now.filter((x) => !out.includes(x)), ...mine.filter((x) => !before.includes(x) && !now.includes(x))];
};
// Two copies of one release becoming one (Fix duplicates, the Excel import):
// what the one that stays says wins, what only the other one says goes over.
export const mergeWords = (keep: string | null | undefined, gone: string | null | undefined): string => {
  const a = readWords(keep), b = readWords(gone), has = linesIn(a.rest);
  return writeWords(keep, {
    work: a.work || b.work, items: a.items.length ? a.items : b.items, proposal: a.proposal || b.proposal, ordered: a.ordered || b.ordered,
    shipTo: a.shipTo || b.shipTo, place: a.place || b.place, person: a.person || b.person, sos: a.sos || b.sos, rest: [a.rest, ...linesIn(b.rest).filter((x) => x && !has.includes(x))].filter(Boolean).join("\n"),
  });
};

// ---- where it is, and what it is ----
const flat = (v: unknown): string => text(v).replace(/\s+/g, " ");
// Nothing of the tab's in its notes: from before it. Nobody could type an
// address on a release then, so what stands there is an import's or a proposal's.
export const unmarked = (w: PoWords): boolean => !(w.place || w.shipTo || w.ordered || w.madeFrom || w.linesFrom);
// NYCHA's ship-to: the development's office. On a PO from before the tab it only
// stands in the address, and the ZIP at its end tells (a walk sheet's has none).
export const officeOf = (r: PoRelease): string => {
  const w = readWords(r.notes), own = flat(r.address);
  return flat(w.shipTo) || (unmarked(w) && /\b\d{5}(?:-\d{4})?$/.test(own) && nychaIn(r) ? own : "");
};
// What the Buildings column says: where, the work, or both ("B2 4A
// countertop"). NYCHA's ship-to standing in it is an address and nothing else.
export const siteWords = (r: PoRelease): Site => { const b = flat(r.buildings), site = siteOf(b); return b && b === officeOf(r) ? { where: b, work: "" } : { where: noPrices(site.where), work: noPrices(site.work) }; };
// Where the work is, as far as the PO says. NYCHA's ship-to is the
// development's office, so it only stands while nobody has said it better.
export const whereOf = (r: PoRelease): string => {
  const ship = officeOf(r), own = text(r.address), site = siteWords(r).where;
  return own && flat(own) !== ship ? own : site && site !== ship ? site : own || site;
};
// it is still that office: a paper NYCHA signs shouldn't say the work was there
export const atOffice = (r: PoRelease): boolean => { const ship = officeOf(r); return !!ship && flat(whereOf(r)) === ship; };
// What the work is, by the first that says: typed on the PO, the proposal's
// Work line, or the office's own word in the Buildings column. Never what it costs.
export const workOf = (r?: PoRelease | null, s?: PoSheet | null): string => (r ? noPrices(readWords(r.notes).work) : "") || sheetWork(s) || (r ? siteWords(r).work : "");
// A number and nothing else: the office's sheets keep a row ready for each of
// the next POs. It is a PO once there is something on it.
export const isBlank = (r: PoRelease): boolean =>
  ![r.location, r.address, r.buildings, r.ticket, r.notes, r.date_completed, r.invoice_sent, r.paid_date].some((v) => text(v)) && !(num(r.amount) > 0) && !r.received && !r.canceled && !r.payroll_done && !filesOf(r).length;
// A price somebody typed in with the work ("Repair door, not over $450", "2 doors
// @ 450$ ea") stays off this tab and off the paper NYCHA signs, with the words that
// lead up to it and what it is the price of. A word or a count of the work never
// goes with it: rather "/door" too many than "floor" gone from "Paint $900 / floor
// tile $500". (Every part has a limit, so a very long text is quick.)
// ("$900,1430 Main Ave", "$900,350 East Main St", "apt 101 $450,102 $450": what follows the comma is the next place)
const ROAD = "(?:streets?|str?|avenue|ave?|road|rd|blvd|boulevard|place|pl|drive|dr|walk|lane|ln|court|ct|parkway|pkwy|plaza|terrace|ter)\\b";
const TIGHT = `\\d{2,4}(?=,[1-9]\\d{3,4}\\s+[a-z])|\\d{3}(?=,(?!0|\\d00)\\d{3}(?:\\s{0,2}\\$|\\s+(?!(?:for|at|in|on|per|total|plus|to|and|or|each|ea|the|max)\\b)(?:[\\w'.]{1,20}\\s+){0,3}${ROAD}))`;
const NUM = `(?:(?:${TIGHT}|\\d(?:[\\d,]{0,13}\\d)?)(?:\\.\\d{1,4})?|\\.\\d\\d)`, GAP = "[\\s,;:=@(\\[\\u2013\\u2014-]";
const LEADS_UP = "not[\\s-]+(?:to[\\s-]+exceed|over|more[\\s-]+than)|(?:no\\s+more|less|more)\\s+than|under|over|up\\s+to|n\\.?t\\.?e|max(?:imum)?|pric(?:e|ed|es|ing)|cost(?:s|ing)?|quoted?|budget(?:ed)?|est(?:imated?)?|approx(?:imately)?|about|around|between|from|(?:in|with)\\s+(?:an?|the)\\s+(?:amount|sum|total|budget|price|cost)|amount|sum|total|is|of|for|at|an?|the|x";
const BIG = "(?:[km]\\b|\\s(?:hundred|thousand|million)\\b)?", DOLLARS = "(?:dollars?|usd)\\b(?!\\s+(?:stores?|general|tree|bills?)\\b)";
const MONEY = `(?:(?:\\bUSD?\\s?)?\\$(?:\\s?\\d{1,3}\\s\\d{3}\\.\\d\\d|\\s{0,3}[(-]?${NUM}|\\s{4,12}\\d[\\d,]{0,12}\\.\\d\\d)${BIG}(?:\\.-)?(?:\\s?(?:dollars?|usd)\\b|\\s?\\(usd\\))?|\\$\\s?(?:tb[da]\\b|_{1,20}|\\?{1,5})|\\bUSD\\s?${NUM}|\\b${NUM}(?:\\$(?!\\.?\\d|tb[da]\\b)|\\s\\$(?!\\s{0,3}(?:\\.?\\d|[_?]|tb[da]\\b|to\\s))|${BIG}\\s?${DOLLARS}|\\s?\\(usd\\)))`;
// "$400-500": the second one has no sign of its own, and ends there. "$450 - 350 West Main St" is an address, "$450-24 x 36" a size.
const ENDS = "(?=\\s*(?:[.;:)\\]+]|,(?!\\s*\\d)|$|(?:each|ea|per|plus|total|max|for|to\\s+[a-z])\\b))";
const UP_TO = `(?:(?:\\s?(?:to|and|or|[\\u2013-])\\s?|\\/(?=\\$))${MONEY}|(?:[\\u2013-]\\d\\d|\\/\\d{3}|\\s?(?:to|or|[\\u2013-])\\s?\\d{3})[\\d,]{0,12}(?:\\.\\d\\d)?\\b${ENDS})`;
// what it is the price of: a measure, or one thing with nothing after it that makes it the next work ("Lock $85/door paint $200", "Door $450 / apt
// 4B"), and after a slash only one that was named before ("2 doors $450/door", but "Paint kitchen $900 / lock" is two works)
const NOUN = "(?:floor|room|apt|apartment|door|side|end|way|wall|unit|building|bldg|hall|hallway|stair|stairhall|landing|window)", EA = `(?:each|ea)\\b(?!\\s+${NOUN}s?\\b)\\.?`;
const MEASURE = `(?:${EA}|(?:(?:sq|square|lin|linear)\\.?\\s?(?:ft|foot)|[slc]f|hr|hour|man[\\s-]?hour|lb)\\b\\.?)`;
const THING = "(?:ft|foot|day|week|month|gal|gallon|yd|yard|door|gate|lock|window|room|wall|ceiling|unit|apt|apartment|floor|bldg|building|sheet|coat|piece|pc|item|set|trip|load|man|person|job|opening|panel|bag|box|roll|pair|visit)\\b";
const TAX = "(?:(?:plus|with|w\\/|and|incl(?:uding|\\.)?|[+&])\\s*(?:\\d[\\d.]{0,6}%\\s?)?(?:sales\\s)?tax|tax\\s+incl(?:uded|\\.)?)(?![a-z]|\\s+(?:lot|map|block)\\b)";
const LAST = `(?=\\s*(?:[,.;:)\\]+=]|$|${TAX}|(?:for|in|at|on|x|incl(?:uding|\\.)?|installed)(?![a-z])))`;
const EACH = `(?:\\s?\\/\\s?${MEASURE}|(\\s?\\/\\s?${THING})${LAST}|\\s?per\\s(?:${MEASURE}|${THING}(?!\\.?\\s*(?:[#$\\d]|(?:plan|schedule|spec|list|drawing)s?\\b)))|\\s?an?\\s(?:${MEASURE}|${THING}${LAST}))`;
const PRICE = new RegExp(`((?:(?:^|${GAP}{1,4})(?:${LEADS_UP})\\b\\.?){0,5})${GAP}{0,6}${MONEY}${UP_TO}?${EACH}?[)\\]]?(?:\\s*(?:${EA}|total\\b(?!\\s+[a-z\\d])|\\(?${TAX}))?[)\\]]?`, "gi");
// with no sign at all: "3 locks @ 85.00", "3 locks 85.00 each". "2.00 EA" is a count, "1.25 each side" a size.
const AT_PRICE = new RegExp(`\\s{0,3}@\\s?\\d[\\d,]{0,12}\\.\\d\\d\\b(?!\\s?(?:[ap]\\.?m\\b|x\\b|ft\\b|in\\b|[sl]f\\b|["']))(?:\\s?${EA})?(?:\\s*${TAX})?`, "gi");
const EA_PRICE = new RegExp(`(\\b(?:qty|quantity)[\\s.:]{0,3})?\\s{0,3}\\b(\\d[\\d,]{0,12}\\.\\d\\d)\\s?(?:each|ea)\\b\\.?(?:\\s*${TAX}|(?=\\s*(?:[,;)\\]]|$)))`, "gi");
// (the brackets it stood in go with it, one around other words stays; \u0000 marks one a line began with.
// "at the $450 job" is still at the job. The A of "apt 4 A $900" and "stairhall A: $900" is its name, the x of "8 hrs x $107" is not)
const NAMED = /\b(?:apt|apartment|unit|bldg|building|stairs?|stair(?:hall|way|well|case)|hall|hallway|entrance|section|wing|line|type|side|room|area|zone|phase|part|suite|tower|door|gate|floor|level|elevator|riser|option|item|block|roof|shaft)\.?$/i;
const count = (s: string, re: RegExp): number => (s.match(re) || []).length;
const cutPrice = (m: string, lead: string, of: string | undefined, at: number, line: string): string => {
  const thing = (of || "").replace(/[^a-z]/gi, "").toLowerCase();
  if (thing && !line.slice(0, at).toLowerCase().includes(thing)) return of || "";
  if (/(?:^|[^a-z])(?:an?|the)$/i.test(lead) && /^\s+[a-z]/i.test(line.slice(at + m.length))) return lead;
  const open = count(m, /[([]/g) - count(m, /[)\]]/g), left = open > 0 ? " (" : open < 0 ? ")" : "";
  const name = lead.match(/^[\s\u2013-]{0,3}([ax])(?![a-z])/i), before = line.slice(0, at);
  if (name && at && (NAMED.test(before) || (/a/i.test(name[1]) && /\d$/.test(before)) || (/[AX]/.test(name[1]) && /[a-z]/.test(line)))) return name[0] + left;
  return left || (at ? "" : "\u0000");
};
export const noPrices = (words: string): string => words.split("\n").map((line) => {
  // ("between $450 and 500": the second one gets its sign)
  const left = line.replace(/\b(between\s\$\s?[\d,.]{1,15}\sand\s)(?=\d)/gi, "$1$$").replace(PRICE, cutPrice).replace(AT_PRICE, "").replace(EA_PRICE, (m: string, qty: string, n: string) => (qty || (/\.00$/.test(n) && num(n.replace(/,/g, "")) < 20) ? m : ""));
  return left === line ? line : left.replace(/\u0000[\s.,;:=\u2013\u2014-]*(?:(?:for|to)\s+)?/, "").replace(/([([])[\s,;]+/g, "$1").replace(/\s{2,}/g, " ").trim() || null;
}).filter((x) => x !== null).join("\n").trim();

// The work the way NYCHA's Statement of Services can print it: one line, only
// the letters its font has (one emoji would stop the whole form), and no more
// than its box holds, ended at a sentence or a word.
export const workForForm = (work: string, room = 600): string => {
  const one = pdfSafeText(work).replace(/[\u2013\u2014]/g, "-").replace(/\s+/g, " ").trim();
  if (one.length <= room) return one;
  const cut = one.slice(0, room), stop = cut.lastIndexOf(". ");
  return stop > room / 2 ? cut.slice(0, stop + 1) : cut.slice(0, Math.max(cut.lastIndexOf(" "), 1));
};

// ---- a proposal's own words ----
// Its Work line often starts with the address over again ("100 Main Street-
// Canopy cleaning"). That has a box of its own: the work is the rest.
export const sheetWork = (s?: PoSheet | null): string => {
  const job = noPrices(text(s?.job));
  let left = job;
  for (const said of [text(s?.address), text(s?.apt) && `Apt ${text(s?.apt)}`]) {
    if (said && left.toLowerCase().startsWith(said.toLowerCase()) && /^[^a-z0-9]/i.test(left.slice(said.length))) left = left.slice(said.length).replace(/^[\s,;:./&-]+/, "");
  }
  return /[a-z]{2}/i.test(left) ? left.charAt(0).toUpperCase() + left.slice(1) : job;
};
export const sheetWhere = (s?: PoSheet | null): string =>
  s ? [text(s.address), text(s.apt) && `Apt ${text(s.apt)}`, text(s.stairhall) && `Stairhall ${text(s.stairhall)}`].filter(Boolean).join(", ") : "";
// Add to release puts a proposal on a release that is here: its address goes in
// place of nothing, of NYCHA's ship-to and of what a proposal put there before
// (`others`: the ones on it till now, or this one before it was corrected). One
// somebody typed stays (`stays`): that is done on the POs tab, which writes down
// what stood there. A release from before the tab takes the proposal's address as
// it always did.
type Spot = Pick<PoSheet, "address" | "apt" | "stairhall">;
export const placeFor = (old: PoRelease, sheet: Spot, others: Spot[]): { put: { address?: string; buildings?: string }; stays: string } => {
  const w = readWords(old.notes), ship = officeOf(old), to = flat(sheetWhere(sheet as PoSheet));
  const from = [w.place, ...others.map((x) => sheetWhere(x as PoSheet)), ...(to && unmarked(w) ? [old.address] : [])].map(flat).filter(Boolean);
  // (an apartment and nothing else doesn't take the place of NYCHA's office)
  const best = text(sheet.address) ? to : ship || to;
  const next = (v: unknown): string | null => { const is = flat(v); return from.includes(is) ? best : !is || is === ship ? best || null : null; };
  const address = next(old.address), buildings = next(old.buildings);
  return { put: { ...(address === null ? {} : { address }), ...(buildings === null ? {} : { buildings }) }, stays: address === null && to && flat(old.address) !== to ? flat(old.address) : "" };
};

// ---- is it the same job? ----
// to the cent, give or take the rounding of a line or two
export const sameMoney = (a: unknown, b: unknown): boolean => Math.abs(num(a) - num(b)) <= 0.05;
// Quantities by price book code. The papers write a code with its leading zero
// or without ("062001840", "62001840"); a line of nothing is no line.
const codeKey = (c: unknown): string => text(c).replace(/^0+(?=\d)/, "").toUpperCase();
export const qtyByCode = (rows: { code?: unknown; qty?: unknown }[]): Map<string, number> => {
  const out = new Map<string, number>();
  for (const r of rows) {
    const k = codeKey(r.code), q = num(r.qty);
    if (k && q > 0) out.set(k, (out.get(k) || 0) + q);
  }
  return out;
};
export const qtyOfMap = (m: Record<string, unknown> | null | undefined): Map<string, number> =>
  qtyByCode(Object.entries(m || {}).map(([code, qty]) => ({ code, qty })));
export const sameQty = (a: Map<string, number>, b: Map<string, number>): boolean =>
  a.size > 0 && a.size === b.size && Array.from(a).every(([k, q]) => Math.abs((b.get(k) ?? -1) - q) < 0.005);

// ---- where a PO stands ----
export type PoStage = "waiting" | "todo" | "done" | "paid";
// the calendar day a timestamp falls on, where the reader is
export const dayOf = (ts: string | null | undefined): string => {
  if (!ts) return "";
  if (isIso(ts)) return ts;
  const d = new Date(ts);
  return isNaN(d.getTime()) ? "" : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export const SIGNED_FOLDER = "/signed/";
export const PAPER_FOLDER = "/made/work-order/";
const filesOf = (r: PoRelease): PoFile[] => (Array.isArray(r.attachments) ? r.attachments : []).filter((a) => a && typeof a.path === "string");
export const signedCopies = (r: PoRelease): PoFile[] => filesOf(r).filter((a) => a.path.includes(SIGNED_FOLDER));
export const paperOn = (r: PoRelease): PoFile | undefined => filesOf(r).filter((a) => a.path.includes(PAPER_FOLDER)).pop();
const isOurs = (a: PoFile): boolean => a.path.includes(PAPER_FOLDER) || a.path.includes(SIGNED_FOLDER);
// NYCHA's own PDF seems to be in: the day on it was read, or a PDF that isn't one of ours is on the PO
export const nychaIn = (r: PoRelease): boolean => !!readWords(r.notes).ordered || filesOf(r).some((a) => /\.pdf$/i.test(a.name) && !isOurs(a));
// Whose lines a PO made from a proposal holds until NYCHA's take their place
// ("PROP-2026-270"). None once it is invoiced or paid: from there on its lines
// stay, whatever proposal is picked.
export const linesOf = (r: PoRelease): string => { const w = readWords(r.notes); return r.received || text(r.invoice_sent) ? "" : w.madeFrom || w.linesFrom; };
// Something was written or kept on it here: the Excel import never throws it
// away. A done day counts when the portal wrote it (2026-12-28; the office's
// sheets say 12/28/26).
export const keptAsPo = (r: { notes?: string | null; attachments?: PoFile[] | null; date_completed?: string | null }): boolean => {
  const w = readWords(r.notes);
  return !!(w.work || w.items.length || w.proposal || w.ordered || w.shipTo || w.place || w.person || w.sos || w.open || w.rest) || isIso(r.date_completed) || filesOf(r as PoRelease).some(isOurs);
};
// An invoice date doesn't say the work was done: the package is often made
// before anyone has been to the job, and saving one PDF on the Releases tab
// makes it that same day. For the releases from before this tab it is the only
// word there is, so there it counts, unless it is the day the release came in
// (that save stamped it) or the crew's last day is after it.
export const TAB_DAY = "2026-12-30";
const billedBefore = (r: PoRelease, lastCrew: string): boolean => {
  const sent = text(r.invoice_sent).slice(0, 10), came = dayOf(r.created_at);
  return !!sent && !!came && came < TAB_DAY && sent < TAB_DAY && sent !== came && !(lastCrew > sent);
};
// The work is done when anything says so: the day it was done first of all.
// "Not done yet", said by hand, wins over the rest: NYCHA's signature on file,
// its payroll done, that old invoice. A crew still to go, over the last two.
export const workDone = (r: PoRelease, lastCrew = "", today = ""): boolean => {
  if (text(r.date_completed)) return true;
  if (readWords(r.notes).open) return false;
  if (signedCopies(r).length > 0) return true;
  return !(today && lastCrew >= today) && (!!r.payroll_done || billedBefore(r, lastCrew));
};
export const stageOf = (r: PoRelease, lastCrew = "", today = ""): PoStage => (r.received ? "paid" : workDone(r, lastCrew, today) ? "done" : "todo");

// ---- the list ----
export interface PoCard {
  key: string;                 // the release's id, or the proposal's while there is none
  release: PoRelease | null;
  sheet: PoSheet | null;       // the proposal it came from, or probably came from
  // how the two are tied: the proposal carries the number, the PO's notes name
  // it, or it only looks like it (same contract, development and total)
  tie: "" | "number" | "notes" | "looks";
  contract: PoContract | null;
  number: string;              // "2442583-494", or "" while it's waited for
  stage: PoStage;
  place: string;               // the development, else the address
  address: string;
  work: string;
  workFrom: "" | "typed" | "proposal" | "site" | "crew" | "lines"; // site: the Buildings column
  amount: number;
  day: string;                 // the next day a crew is on it, else the last one
  crew: number;                // how many people that day
  signed: boolean;
  words: PoWords;
  ours: boolean;               // the lines on it are its proposal's: NYCHA's aren't in yet
  // The proposal says another total than the PO. When it carries the number the
  // invoice and the SOS go out by it; when the PO was made from it, one of the two was changed since.
  differs: boolean;
  numberKnown: boolean;        // a number typed on the proposal, its PO not in the portal yet
  was: string;                 // the PO it had, canceled since: "2442583-499"
  like: string;                // a paid PO that looks like it and names no proposal: probably long done
  maybe: PoSheet[];            // a PO with no proposal: the waiting ones it could be from
  down: boolean;               // a proposal NYCHA said no to: out of the way, never gone
  sosDue: boolean;             // done, and its Statement of Services hasn't been made
  at: string;                  // when it came in, or when NYCHA wrote it if that is later (a row kept ready for it), for the newest first
}
const newest = (a: { created_at?: string | null }, b: { created_at?: string | null }) => text(b.created_at).localeCompare(text(a.created_at));
const relPair = (contractId: unknown, rel: unknown) => `${text(contractId)}|${relKey(rel)}`;
const live = (s: PoSheet) => text(s.status) !== "declined";
// a proposal that is in a PO already, whatever PO it is
export const sheetTaken = (s: PoSheet): boolean => text(s.status) === "approved" || text(s.status) === "invoiced";
export const sameName = (a: unknown, b: unknown): boolean => !!text(a) && text(a).toUpperCase() === text(b).toUpperCase();
// Whether a proposal is for that development. Its Development box says so; with
// that one empty its address can only say yes ("1250 Grant Ave" is no word on
// whether it is Grant).
export const sheetDev = (s: PoSheet, location: unknown): "same" | "different" | "unknown" =>
  text(s.development) ? sameDev(s.development, location) : sameDev(s.address, location) === "same" ? "same" : "unknown";
// two versions of one walk sheet: the same work at the same place
export const sameJob = (a: PoSheet, b: PoSheet): boolean => {
  const said = (s: PoSheet) => flat(`${sheetWork(s)}|${sheetWhere(s)}`).toLowerCase();
  return a.contract_id === b.contract_id && said(a) !== "|" && said(a) === said(b) && sameDev(a.development || a.address, b.development || b.address) === "same";
};

// Which proposal each of these releases came from. The number typed on a
// proposal comes first, turned down or not (the invoice goes by it, so the PO
// has to show it), then the one named in the PO's notes. What is left is
// matched by looks: the same contract, the same total to the cent, no other
// development, and only when there is exactly one of each, so two apartments
// at the same price are never mixed up.
export function pairUp(releases: PoRelease[], sheets: PoSheet[]): Map<string, { sheet: PoSheet; tie: "number" | "notes" | "looks" }> {
  const out = new Map<string, { sheet: PoSheet; tie: "number" | "notes" | "looks" }>();
  const used = new Set<string>();
  const all = sheets.slice().sort(newest), alive = all.filter(live);
  const byNumber = new Map<string, PoSheet[]>();
  const byName = new Map(sheets.map((s) => [text(s.number).toUpperCase(), s]));
  for (const s of all) {
    if (!text(s.release_number)) continue;
    used.add(s.id);
    const k = relPair(s.contract_id, s.release_number);
    byNumber.set(k, [...(byNumber.get(k) || []), s]);
  }
  const open: PoRelease[] = [];
  for (const r of releases) {
    const own = byNumber.get(relPair(r.contract_id, r.rel_number));
    const said = readWords(r.notes).proposal;
    // the newest with quantities, the way the invoice picks it
    if (own) { out.set(r.id, { sheet: own.find((s) => num(s.total) > 0) || own[0], tie: "number" }); continue; }
    if (said.toLowerCase() === NO_PROPOSAL) continue;
    const named = said ? byName.get(said.toUpperCase()) : undefined;
    if (named) { out.set(r.id, { sheet: named, tie: "notes" }); used.add(named.id); continue; }
    if (!said && !r.canceled) open.push(r);
  }
  // the ones that only look alike
  const free = alive.filter((s) => !used.has(s.id) && !sheetTaken(s) && num(s.total) > 0);
  const fits = (r: PoRelease, s: PoSheet) =>
    s.contract_id === r.contract_id && sameMoney(s.total, r.amount) && sheetDev(s, r.location) !== "different"
    // (a proposal written long after the PO came in isn't what it came from)
    && (!s.created_at || !r.created_at || Date.parse(s.created_at) <= Date.parse(r.created_at) + 14 * 86_400_000);
  const cents = (v: unknown) => Math.round(num(v) * 100);
  const near = new Map<number, PoSheet[]>();
  for (const s of free) for (let c = cents(s.total) - 5; c <= cents(s.total) + 5; c += 1) near.set(c, [...(near.get(c) || []), s]);
  const wants = new Map<string, PoRelease[]>();
  const picks = new Map<string, PoSheet[]>();
  for (const r of open) {
    if (!(num(r.amount) > 0)) continue;
    const mine = (near.get(cents(r.amount)) || []).filter((s) => fits(r, s));
    picks.set(r.id, mine);
    for (const s of mine) wants.set(s.id, [...(wants.get(s.id) || []), r]);
  }
  for (const r of open) {
    const mine = picks.get(r.id) || [];
    if (mine.length === 1 && (wants.get(mine[0].id) || []).length === 1) out.set(r.id, { sheet: mine[0], tie: "looks" });
  }
  return out;
}

// The waiting proposals a PO with none could be from: the same contract and
// development, written before it came (or while it did), not half a year before.
// The closest total first. For the office to pick from, never picked for it.
const HALF_YEAR = 180 * 86_400_000;
export const couldBe = (r: PoRelease, sheets: PoSheet[]): PoSheet[] => {
  const came = Date.parse(r.created_at || "");
  return sheets.filter((s) => {
    const made = Date.parse(s.created_at || "");
    return s.contract_id === r.contract_id && live(s) && !sheetTaken(s) && !text(s.release_number) && num(s.total) > 0 && sheetDev(s, r.location) === "same"
      && !(made && came && (made > came + 14 * 86_400_000 || made < came - HALF_YEAR));
  }).sort((a, b) => Math.abs(num(a.total) - num(r.amount)) - Math.abs(num(b.total) - num(r.amount)));
};

export interface PoData {
  contracts: PoContract[];
  releases: PoRelease[];       // the ones to show
  sheets: PoSheet[];           // the proposals' headers, any status
  days: PoDay[];               // the crew's days on those releases
  // releases found while looking for what a proposal became: paid or canceled ones too
  others?: PoRelease[];
  said?: Record<string, string>; // what a PO's own lines are, by release, for one nobody wrote the work on
  blank?: boolean;             // the ones with nothing on them but a number too (one opened by its link)
  today: string;
}
export function buildPos(d: PoData): PoCard[] {
  const contractOf = new Map(d.contracts.map((c) => [c.id, c]));
  const shown = new Set(d.releases.map((r) => r.id));
  const every = [...d.releases, ...(d.others || []).filter((r) => !shown.has(r.id))];
  const pairs = pairUp(every, d.sheets);
  // A paid PO that only looks like a proposal is asked about nowhere, so it
  // doesn't take the proposal off the list: that one stays under the older ones,
  // and says which PO it is.
  const likes = new Map(every.filter((r) => r.received && pairs.get(r.id)?.tie === "looks").map((r) => [pairs.get(r.id)!.sheet.id, r]));
  const taken = new Set(every.filter((r) => pairs.has(r.id) && !(r.received && pairs.get(r.id)!.tie === "looks")).map((r) => pairs.get(r.id)!.sheet.id));
  // A canceled PO answers nothing: the proposal it had waits again, unless
  // another PO has it (one canceled before this tab stays as it was)
  const kept = new Set(every.filter((r) => !r.canceled && pairs.has(r.id)).map((r) => pairs.get(r.id)!.sheet.id));
  const lost = new Map<string, PoRelease>();
  for (const r of every) {
    const p = r.canceled && !r.received ? pairs.get(r.id) : undefined;
    if (p && p.tie !== "looks" && !kept.has(p.sheet.id) && (p.tie === "notes" || dayOf(r.created_at) >= TAB_DAY)) lost.set(p.sheet.id, r);
  }
  const free = d.sheets.filter((s) => !taken.has(s.id)), again = d.sheets.filter((s) => lost.has(s.id) && live(s)).map((s) => ({ ...s, status: "draft", release_number: "" }));
  const whole = new Map(d.sheets.map((s) => [s.id, s]));
  const daysOf = new Map<string, PoDay[]>();
  for (const x of d.days) if (x.release_id) daysOf.set(x.release_id, [...(daysOf.get(x.release_id) || []), x]);
  const out: PoCard[] = [];
  for (const r of d.releases) {
    if (r.canceled) continue;
    const pair = pairs.get(r.id);
    const words = readWords(r.notes), sheet = pair?.sheet || null, tie = pair?.tie || "";
    const days = (daysOf.get(r.id) || []).slice().sort((a, b) => a.day.localeCompare(b.day));
    if (!d.blank && !pair && !days.length && isBlank(r)) continue;
    const next = days.find((x) => x.day >= d.today)?.day || "", day = next || days[days.length - 1]?.day || "";
    const crewWords = days.slice().reverse().map((x) => text(x.description)).find(Boolean) || "";
    const told: [string, PoCard["workFrom"]][] = [[words.work, "typed"], [sheetWork(sheet), "proposal"], [siteWords(r).work, "site"], [noPrices(crewWords), "crew"], [noPrices(text(d.said?.[r.id])), "lines"]];
    const [work, workFrom] = told.find(([w]) => w) || ["", "" as const];
    const c = contractOf.get(r.contract_id) || null, stage = stageOf(r, days[days.length - 1]?.day || "", d.today);
    const at = [text(r.created_at), words.ordered].sort()[1], before = stage === "done" && !(signedCopies(r).length && !text(r.date_completed)) && [isoOf(r.date_completed), dayOf(at)].sort()[1] < TAB_DAY, ours = !!sheet && tie !== "looks" && sameName(linesOf(r), sheet.number);
    out.push({
      key: r.id, release: r, sheet, tie, contract: c, number: poNumberOf(c?.number, r.rel_number), stage,
      place: text(r.location) || text(sheet?.development) || whereOf(r),
      address: whereOf(r) || sheetWhere(sheet), work, workFrom,
      amount: num(r.amount), day, crew: new Set(days.filter((x) => x.day === day).map((x) => x.employee_id || x)).size,
      signed: signedCopies(r).length > 0, words,
      ours, differs: (tie === "number" || ours) && !r.received && num(sheet?.total) > 0 && num(r.amount) > 0 && !sameMoney(sheet?.total, r.amount),
      // (work that was finished before this tab isn't asked about: the proposal is picked for its words, and nobody needs them any more)
      numberKnown: true, maybe: sheet || words.proposal || r.received || before ? [] : couldBe(r, [...free, ...again]).map((s) => whole.get(s.id) || s), was: "", like: "", down: false,
      // (nobody wrote it down before this tab, so only a PO that came or was finished since, or that NYCHA signed since, is known to have none)
      sosDue: stage === "done" && !words.sos && !before, at,
    });
  }
  // the proposals no PO has come for yet, and the ones NYCHA turned down
  const known = new Set(every.map((r) => relPair(r.contract_id, r.rel_number)));
  for (const s of d.sheets) {
    const gone = lost.get(s.id);
    if ((!gone && (sheetTaken(s) || taken.has(s.id))) || !s.contract_id || !(num(s.total) > 0)) continue;
    const typed = gone ? "" : text(s.release_number);
    if (typed && known.has(relPair(s.contract_id, typed))) continue; // (an older copy of the one that PO goes by)
    const c = contractOf.get(s.contract_id) || null;
    if (!c) continue;
    out.push({
      key: s.id, release: null, sheet: s, tie: "", contract: c, number: typed ? poNumberOf(c.number, typed) : "", stage: "waiting",
      place: text(s.development) || text(s.address) || text(s.number), address: sheetWhere(s),
      work: sheetWork(s), workFrom: sheetWork(s) ? "proposal" : "", amount: num(s.total), day: "", crew: 0, signed: false,
      words: readWords(""), ours: false, differs: false, numberKnown: !!typed, was: gone ? poNumberOf(c.number, gone.rel_number) : "", like: likes.has(s.id) ? poNumberOf(c.number, likes.get(s.id)!.rel_number) : "", maybe: [], down: !live(s), sosDue: false, at: text(s.created_at),
    });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at) || b.number.localeCompare(a.number, undefined, { numeric: true }));
}
// Old and quiet, so kept out of the way under "Show older": a proposal no PO
// came for in months, and the open releases of the years before this tab that
// nobody has touched lately. A PO that came in since stays where it is until it
// is done and paid, and finished work stays in Done however old it gets: that
// is the office's list of what NYCHA still has to receive.
export const STALE_DAYS = 120;
const QUIET_DAYS = 45;
export const isStale = (c: PoCard, today: string): boolean => {
  const came = dayOf(c.at), back = (days: number) => new Date(Date.parse(`${today}T12:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
  if (!came || c.down || c.stage === "done" || c.stage === "paid") return false;
  if (c.stage === "waiting") return !!c.like || (!c.numberKnown && came < back(STALE_DAYS));
  return came < TAB_DAY && !c.words.sos && came < back(STALE_DAYS) && c.day < back(QUIET_DAYS);
};
// a day written any of the ways the portal has them ("2026-12-28", "12/28/26",
// "12/28/2026", or the office's "12/28/26-"), as a date box takes it; "" when it isn't one
export const isoOf = (v: unknown): string => {
  const s = text(v).replace(/[\s-]+$/, "");
  if (isIso(s.slice(0, 10))) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (!m || Number(m[1]) < 1 || Number(m[1]) > 12 || Number(m[2]) < 1 || Number(m[2]) > 31) return "";
  return `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
};

// ---- what goes on the paper ----
export interface PaperItem { qty: string; unit: string; what: string }
// words before a number that make it a name, not a count: "Apt 4", "Floor 12"
const NAMES_A_NUMBER = /(?:^|\s)(?:apt|apartment|floor|fl|bldg|building|room|rm|stair|stairhall|line|type|model|size|no|number|unit|#|house|gate|door|phase|key|sw|bm|colou?r|code|part|series|schedule|sch)\.?$/i;
// a number before one of these is how big or which kind, not how many: "24000 BTU
// AC", "40 gallon water heater", "90 minute fire door". (More than one of them
// is a count: "2.5 yards gravel".) The line is printed as it stands.
const SIZES = /^(?:btus?|k|gal|gallon|quart|qt|pint|liter|oz|ounce|lbs?|pound|ton|yard|yd|amp|volt|watt|[wv]|a(?![/\w.])|kw|hp|psi|cfm|mil|mm|cm|minute|min|hour|hr|degree|way|pole|gang|ply|panel|step|drawer|burner|compartment|hole|grit)\b/i;
// One typed line of what was delivered or installed: "2 Water Station",
// "Water Station x2", "Hose: 2", "FDNY Adaptor 2". No count said: none printed.
export const readItem = (line: string): PaperItem => {
  const s = line.replace(/\s+/g, " ").trim();
  // a count before a size: "3 24x36 doors"
  let m = s.match(/^(\d{1,3})\s+(\d+\s*x\s*\d.*)$/i);
  if (m) return { qty: m[1], unit: "", what: m[2].trim() };
  m = s.match(/^\(?(\d+(?:\.\d+)?)\)?\s*(?:x\s+|x$|pcs?\.?\s+|pieces?\s+(?:of\s+)?|ea\.?\s+|each\s+|[-:]\s+)?(?=[^\d\s.,/"'-])(.+)$/i);
  if (m && SIZES.test(m[2])) return { qty: "", unit: "", what: s };
  if (m && !/^(?:inch|in\.|ft|feet|foot|"|'|x\s*\d+|st|nd|rd|th|gauge|ga)\b/i.test(m[2])) return { qty: m[1], unit: "", what: m[2].trim() };
  if (/\d\s*["']?\s*x\s*\d+(?:\.\d+)?["']?$/i.test(s)) return { qty: "", unit: "", what: s }; // it ends in a size: "Closet door 36 x 80"
  m = s.match(/^(.+?)\s*(?:[x:=]\s*|\s-\s*|\()(\d+(?:\.\d+)?)\)?$/i);
  if (m && /[a-z]/i.test(m[1]) && !NAMES_A_NUMBER.test(m[1])) return { qty: m[2], unit: "", what: m[1].replace(/[\s:=-]+$/, "").trim() };
  m = s.match(/^(.+?)\s+(\d{1,3})$/);
  if (m && /[a-z]/i.test(m[1]) && !NAMES_A_NUMBER.test(m[1])) return { qty: m[2], unit: "", what: m[1].trim() };
  return { qty: "", unit: "", what: s };
};
// NYCHA's own wording of a line, as a thing on a list: the pay terms come off
// the end, and so does the "Provide and install" nearly every line starts with
// (the list it goes on is headed "Installed or delivered"), and a price in it
export const lineWords = (description: unknown): string => {
  const s = text(description).replace(/\s*\(\s*labor\s*(?:&|and)\s*materials?\s*\)/gi, "").replace(/\s+/g, " ").trim();
  const bare = noPrices(s.replace(/^(?:provide|furnish|supply)\s*(?:and|&)\s*install\s+(?=\S)/i, ""));
  return bare.charAt(0).toUpperCase() + bare.slice(1);
};
// a PO's own lines in one breath, for its card: "Steel door, Door closer and 3 more"
export const linesSaid = (lines: PoLine[]): string => {
  const all = Array.from(new Set(paperItems([], lines).map((x) => (x.what.length > 60 ? `${x.what.slice(0, 57).replace(/\s+\S*$/, "")}...` : x.what))));
  return all.length <= 2 ? all.join(", ") : `${all.slice(0, 2).join(", ")} and ${all.length - 2} more`;
};
const UNIT_WORDS: Record<string, string> = { EACH: "each", EA: "each", "SQ FT": "sq ft", SF: "sq ft", "LIN FT": "lin ft", LF: "lin ft" };
// Hours are NYCHA's own count of our labor and a line in dollars is an amount
// of money: neither is something that was put in or handed over, and a paper a
// super signs carries no prices, so both stay off it.
export const isHours = (uom: unknown): boolean => /^H(?:OU)?RS?$/i.test(text(uom));
export const isDollars = (uom: unknown): boolean => /^(?:DOLLARS?|USD|\$)$/i.test(text(uom));
export const paperItems = (typed: string[], lines: PoLine[]): PaperItem[] => {
  if (typed.length) return typed.map(readItem).filter((x) => x.what);
  return lines
    .filter((l) => num(l.qty) > 0 && !isHours(l.uom) && !isDollars(l.uom) && text(l.description))
    .map((l) => ({
      qty: String(Math.round(num(l.qty) * 100) / 100),
      unit: UNIT_WORDS[text(l.uom).toUpperCase()] || text(l.uom).toLowerCase(),
      what: lineWords(l.description),
    }));
};
