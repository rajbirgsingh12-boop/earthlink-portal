// The partner price list (Fairstead / Boulevard) turned into something the
// invoice maker can use: every line they quoted, what it's measured in, and
// the words on a purchase order that mean that line. When a PO comes in
// saying "plaster the bedroom wall", this is what turns it into priced work
// lines — plaster, primer and paint — instead of one blank row to type out.
//
// Prices are editable in Settings; what's here is the list as they gave it.
//
// Fairstead and Boulevard sent new prices in December 2026. Two of the lines
// here cost more on their jobs than on everybody else's (`others`), and the
// lines only they have (their HQS sheet, room by room) are in
// lib/partnerSheet.ts. Their sheet rock goes by the sheet and everybody else's by
// the square foot. bookFor() hands each job the list that is its own.
import { sb } from "./supabase";
import { splitPaperwork, isTaxLine } from "./paperwork";
import { unbracketed, PARTNER_SHEET, OTHER_WORK, SHEET_ROCK, byTheBuilding, moreBuildings, DOOR_FIX, HAS_A_PART, NEW_DOOR, ON_THE, readPartnerSheet, onlyTrades, onPartnerSheet, kindOfJob, isFlat, isInsideDoor, isHqsHeading, asRead, askedFor, noPaint, noPaintedDoor, sameDoor, asSentences, plainWalls, jobsIn, ITS_OWN_ITEM, noCabinetDoor, cabinetOnly, partsApart, sameWork, asksForWork, onlyNames, saysNoMore, onlyAPart, noRoomSaid, roomTalk, kinOf, TWO_DOOR, wellSpelled, type JobAbout, type SheetRead } from "./partnerSheet";
export { HQS_GROUPS } from "./partnerSheet";

export interface PriceItem {
  key: string;
  description: string;   // how the line reads on a proposal / invoice
  unit: string;          // EACH · SF · SHEET · HOUR · ROOM
  price: number;
  group: string;
  words: string;         // the PO wording that means this line (regex source)
  price2?: number;       // painting: the second-coat price
  others?: number;       // the price for every partner but Fairstead and Boulevard, where theirs is not the same
  sheet?: boolean;       // on Fairstead's and Boulevard's lists only, and read by lib/partnerSheet.ts
  when?: "hqs" | "private" | "building"; // …and only on this kind of their jobs
  extra?: string;        // …the wording added to it in Settings (regex source)
}

export const PRICE_GROUPS = ["Doors & hardware", "Plaster & walls", "Painting", OTHER_WORK] as const;

// their list, as written, with the wording a PO tends to use for each line
export const PRICE_BOOK: PriceItem[] = [
  // ---- doors & hardware (counted) ----
  { key: "door", description: "Apartment / basement door, supply & install", unit: "EACH", price: 1495, others: 1395, group: "Doors & hardware", words: "\\bdoors?\\b(?!\\s*(?:closer|chime|hinge|bell|bar|strike|frame|knob|sweep|handle|saddle|stopper|jamb|track))" },
  { key: "mortise", description: "Apartment mortise lock", unit: "EACH", price: 990, group: "Doors & hardware", words: "mortise" },
  { key: "lever", description: "Lever handle lock", unit: "EACH", price: 495, others: 490, group: "Doors & hardware", words: "lever\\s*handle(?:\\s*lock)?" },
  { key: "strike_bsmt", description: "Electrical strike, basement", unit: "EACH", price: 890, group: "Doors & hardware", words: "electric(?:al)?\\s*strikes?" },
  { key: "strike_lobby", description: "Electrical strike, lobby", unit: "EACH", price: 1090, group: "Doors & hardware", words: "electric(?:al)?\\s*strikes?" },
  { key: "panic_lever", description: "Stainless steel panic exit push bar with lever handle", unit: "EACH", price: 1550, group: "Doors & hardware", words: "panic" },
  { key: "panic", description: "Stainless steel panic exit push bar", unit: "EACH", price: 1250, group: "Doors & hardware", words: "panic" },
  { key: "chime", description: "Mechanical door chime", unit: "EACH", price: 190, group: "Doors & hardware", words: "chime|door\\s*bell" },
  { key: "closer", description: "Door closer", unit: "EACH", price: 1050, group: "Doors & hardware", words: "closers?\\b" },
  { key: "hinge_lobby", description: "Lobby door hinges", unit: "EACH", price: 350, group: "Doors & hardware", words: "\\bhinges?\\b" },
  { key: "hinge_apt", description: "Apartment entrance door hinges", unit: "EACH", price: 150, group: "Doors & hardware", words: "\\bhinges?\\b" },
  // ---- plaster & walls (measured) ----
  // scraping a wall is the front half of plastering it — a PO that says scrape
  // is asking for the whole job. It has to say WHAT is being scraped, though:
  // a fire escape, a floor, a sticker and an apartment being repainted are all
  // somebody else's line, and pricing them as plaster invents money nobody
  // agreed to.
  { key: "plaster", description: "Plaster", unit: "SF", price: 6, group: "Plaster & walls", words: "\\bscrap(?:e|es|ed|ing)\\b(?=[^.]{0,30}\\b(?:walls?|ceilings?|plaster|skim|sheet\\s*rock|sheetrock|dry\\s*wall|drywall)\\b)|\\b(?:walls?|c(?:ei|ie|e|i)l+ings?)\\b|\\bplaster(?:ing)?\\b|\\bskim(?:\\s*coat)?\\b|\\bspackl(?:e|ing)\\b|\\bpatch(?:ing|es)?\\b|\\btape\\s*(?:and|&)\\s*spackle\\b|\\bscratch\\s*coat\\b" },
  { key: "popcorn", description: "Popcorn ceiling removal", unit: "SF", price: 5, group: "Plaster & walls", words: "popcorn|textured?\\s*ceilings?|stipple" },
  { key: "wall_repair", description: "Scrape and plaster", unit: "SF", price: 6, group: "Plaster & walls", words: "wall\\s*repair|repair[^.:\\n]{0,12}walls?|hole[s]?\\s*in\\s*the\\s*walls?" },
  { key: "sheetrock", description: "Sheet rock", unit: "SF", price: 12, group: "Plaster & walls", words: "sheet\\s*rock|sheetrock|dry\\s*wall|drywall|gypsum|blue\\s*board|rock\\s*the\\s*walls?" },
  { key: "hourly", description: "Additional services", unit: "HOUR", price: 12, group: "Plaster & walls", words: "additional\\s*services?|time\\s*(?:and|&)\\s*materials?\\b|\\bt\\s*&\\s*m\\b|labou?r\\s*only|\\bhourly\\s*(?:work|labou?r|rate\\s*work)\\b" },
  // ---- painting (per apartment: 1 coat / 2 coat) ----
  { key: "paint_1br", description: "Paint 1 bedroom 1 bath apartment", unit: "EACH", price: 1190, price2: 1490, group: "Painting", words: "1\\s*(?:bed(?:\\s*rooms?)?|br|bdrm)\\b" },
  { key: "paint_2br", description: "Paint 2 bedroom 1 bath apartment", unit: "EACH", price: 1350, price2: 1650, group: "Painting", words: "2\\s*(?:bed(?:\\s*rooms?)?|br|bdrm)\\b" },
  { key: "paint_3br", description: "Paint 3 bedroom 1 bath apartment", unit: "EACH", price: 1550, price2: 1900, group: "Painting", words: "3\\s*(?:bed(?:\\s*rooms?)?|br|bdrm)\\b" },
  { key: "paint_4br", description: "Paint 4 bedroom 1.5 bath apartment", unit: "EACH", price: 1900, price2: 2250, group: "Painting", words: "4\\s*(?:bed(?:\\s*rooms?)?|br|bdrm)\\b" },
  // priming and painting are priced by the room, not by the square foot
  // the coat count is how WE price, not something the customer is told —
  // the line just says "Primer" (the old wording still reads back in)
  { key: "primer", description: "Primer", unit: "ROOM", price: 150, group: "Painting", words: "primer|prime\\b|priming|seal(?:er|ing)?\\s*coat" },
  // just "Paint" — they don't do two coats. The two-coat wording stays in the
  // trigger words so a letter already sent out still reads back as this line.
  { key: "paint_sf", description: "Paint", unit: "ROOM", price: 220, group: "Painting", words: "paint(?:ing|ed)?\\b|re\\s*paint|finish\\s*coat|two\\s*coats?|2\\s*coats?" },
  // ---- what Fairstead's and Boulevard's own lists add ----
  ...PARTNER_SHEET,
];

// Wet trades carry their prep with them: nobody plasters a wall and leaves it
// bare. Hardware is never bundled — a lock only gets billed when the PO asks
// for one.
export const BUNDLES: { key: string; adds: string[] }[] = [
  { key: "plaster", adds: ["primer", "paint_sf"] },
  { key: "wall_repair", adds: ["primer", "paint_sf"] },
  { key: "popcorn", adds: ["primer", "paint_sf"] },
  { key: "sheetrock", adds: ["plaster", "primer", "paint_sf"] },
];

export interface PriceLine { description: string; qty: number; unit: string; unit_price: number }
// (feet: the square feet that became these sheets of sheet rock. unsure: "bedroom walls", and the PO doesn't make clear how many)
export interface PriceLineOut extends PriceLine { key: string; feet?: number; unsure?: boolean }

// ---- the line items they keep in Settings ----
// The list above is what the partners quoted. Everything about it is editable
// on the Settings page — the wording, the unit, the price — and they can add
// line items of their own for work the sheet never covered. That's all this
// store holds; the built-in list stays the fallback.
export interface PriceOverride {
  price?: number;
  price2?: number;
  description?: string;
  unit?: string;
  extra?: string;   // more PO wording that means this line (plain words, comma separated)
  off?: boolean;    // stop using this line
}
export type PriceOverrides = Record<string, PriceOverride>;
// a line item they wrote themselves
export interface CustomItem { key: string; description: string; unit: string; price: number; group: string; words: string }
// who a PACT proposal is addressed to when the purchase order doesn't name
// anybody — the partner's POs print the office, not the person at it
export interface ProposalContact { name?: string; title?: string }
export interface PriceStore { overrides: PriceOverrides; custom: CustomItem[]; attn?: ProposalContact }
export const EMPTY_STORE: PriceStore = { overrides: {}, custom: [] };
// who these letters go to unless Settings says otherwise — the partner's POs
// print the office, never the person at it
export const DEFAULT_ATTN: Required<ProposalContact> = { name: "Marsha Rhule-Allen", title: "Purchasing Manager" };
export const attnFrom = (store: PriceStore | null | undefined): Required<ProposalContact> =>
  // once they have set it, what they set is what it is — including blank, which
  // means "leave the letter unaddressed"
  (store?.attn ? { name: store.attn.name || "", title: store.attn.title || "" } : DEFAULT_ATTN);
export const CUSTOM_GROUP = "Our own line items";

// Word turns "-" into a dash and "\'" into a curly quote, and people write
// "move-out" where a PO says "move out". Both sides get flattened the same way
// so wording matches the way a person means it to.
export const flatten = (t: string): string =>
  (t || "")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\u2018\u2019\u02BC]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ");

// What they type as trigger wording is plain words — "popcorn, textured
// ceiling" — never a regular expression, so a stray bracket can't break the
// reader or match something wild. A word must carry letters or digits to
// count, so a stray "-" can't attach a price to every PO.
export const keywordsRe = (words: string): string =>
  flatten(words).split(/[,\n]/).map((w) => w.trim().replace(/\.+$/, "")).filter((w) => /[a-z0-9]/i.test(w) && w.length > 1)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+").replace(/\\\./g, "\\.?"))
    .map((w) => `${/^[a-z0-9]/i.test(w) ? "\\b" : ""}${w}${/[a-z0-9]$/i.test(w) ? "\\b" : ""}`)
    .join("|");

// (as typed, and as the reader of Fairstead's and Boulevard's POs writes them)
const ownWords = (words: string): string => [...new Set([...words.split(/[,\n]/), ...asRead(words).split(",")].map(keywordsRe).filter(Boolean))].join("|");

// Fairstead's and Boulevard's own lines for the work a line added in Settings is for:
// on a PO of theirs the two can land side by side
export const alsoOnSheet = (words: string): string[] => {
  const own = keywordsRe(words);
  return own ? PARTNER_SHEET.filter((p) => new RegExp(own, "i").test(p.description)).map((p) => p.description) : [];
};

// the unit follows the work: doors are counted, plaster is measured, and
// priming and painting are by the room — never by the square foot
export const unitFor = (desc: string): string => {
  const d = desc.toLowerCase();
  // "paint 2 bedroom 1 bath apartment" is an apartment at the apartment price, counted
  if (/paint/.test(d) && /\d\s*(?:bed(?:\s*rooms?)?|br|bdrm)\b/.test(d) && /\b(?:apartments?|apt\b|units?|bath)/.test(d)) return "EACH";
  if (/(paint|primer|prime\b|priming)/.test(d) && !/(plaster|sheet\s*rock|dry\s*wall|skim|popcorn)/.test(d)) return "ROOM";
  if (/(plaster|sheet\s*rock|dry\s*wall|skim|tile|floor|wall|ceiling|demo|popcorn)/.test(d)) return "SF";
  if (/(molding|baseboard|cove|trim|pipe|caulk)/.test(d)) return "LF";
  if (/(hour|labor|additional\s*services?)/.test(d)) return "HOUR";
  return "EACH";
};

// a unit is only meaningful to the reader as EACH, SF, SHEET, HOUR or ROOM — however it
// gets typed
export const normUnit = (u: string): string => {
  const t = flatten(u).trim().toUpperCase().replace(/\./g, "");
  if (/^(SF|SQ ?FT|SQFT|S F|SQUARE (FT|FEET)|FT2|SQ)$/.test(t)) return "SF";
  if (/^(HOUR|HOURS|HR|HRS|PER HOUR|HOURLY)$/.test(t)) return "HOUR";
  if (/^(ROOM|ROOMS|RM|RMS|PER ROOM)$/.test(t)) return "ROOM";
  if (/^(SHEETS?|SHEET ?\(?S\)?|SHTS?|PER SHEET)$/.test(t)) return "SHEET";
  if (/^(EACH|EA|UNIT|UNITS|PC|PCS|PIECE|PIECES)$/.test(t) || !t) return "EACH";
  return t;
};

// …and on a Fairstead or Boulevard job their sheet rock goes by the sheet, and their electrician by the hour
export const unitOn = (desc: string, theirs: boolean): string =>
  (theirs && ROCK_AGAIN.test(desc) && !/plaster|skim|spackl|\btap(?:e|ing)\b|paint|prim(?:e|ing)/i.test(desc) ? "SHEET" : theirs && /\belectricians?\b/i.test(desc) ? "HOUR" : unitFor(theirs ? plainWalls(desc) : desc));

// ---- sheet rock by the sheet ----
// Fairstead and Boulevard pay for it by the sheet. A sheet is 4 by 8 feet, 32 square feet, and a piece of one is a whole one.
export const SHEET_SF = 32;
export const sheetsFor = (sqft: number): number => Math.max(1, Math.ceil((Number(sqft) || 0) / SHEET_SF - 1e-9));
// how many a line comes to: the sheets it has, or the ones its square feet take. null when its count is neither ("120 EACH",
// "40 LF"), which is for a person to say: a sheet's price never multiplies square feet
export const sheetsOn = (it: { qty: number; unit?: string }): number | null => {
  const u = normUnit(it.unit || ""), qty = Number(it.qty) || 0;
  return u === "SHEET" ? qty : qty <= 1 ? 1 : u === "SF" ? sheetsFor(qty) : u === "EACH" && qty <= MOST_OF_ONE ? Math.ceil(qty) : null;
};
export const bySheet = (p: { key: string; unit: string } | undefined): boolean => p?.key === "sheetrock" && normUnit(p.unit) === "SHEET";
// A Fairstead or Boulevard PO's words as they are read (by the sheet: a sheet rock wall that is only painted brings no sheet)
// ("Electrician needed approx. 2 hours", "Replace sheetrock approx. 64 sq ft": that point ends no sentence. In "200 sq ft approx. 2 sheets of sheetrock in kitchen" it does)
const HAS_ITS_NUMBER = /\d\s*(?:(?:sq|square)\.?\s*(?:ft|feet|foot)|s\.?\s?f|ft|feet|foot|sheets?|hours?|hrs?|inch(?:es)?|in|rooms?|walls?|["'%])\.?[\s,;(]*$/i;
const noApprox = (text: string): string => text.replace(/\b(app?ro?x)\.(?=\s*\(?\d)/gi, (m, word: string, at: number) => (HAS_ITS_NUMBER.test(text.slice(Math.max(0, at - 40), at)) ? m : word));
// (beside sheet rock the point ends a sentence for their sheet, as it did for the jobs already in the portal, except before the hours. The sheets are counted without it)
const HOURS_NEXT = /\b(app?ro?x)\.(?=\s*\(?\d+(?:\.\d+)?\s*(?:hours?|hrs?)\b)/gi;
const theirWords = (book: PriceItem[]): ((text: string) => string) => (book.some(bySheet) ? (x) => plainWalls(asSentences(ROCK_AGAIN.test(x) ? x.replace(HOURS_NEXT, "$1") : noApprox(x))) : asSentences);

const newKey = (existing: string[]): string => {
  for (let i = 1; ; i++) { const k = `own${i}`; if (!existing.includes(k)) return k; }
};
export const blankCustom = (existing: CustomItem[]): CustomItem =>
  ({ key: newKey(existing.map((c) => c.key)), description: "", unit: "EACH", price: 0, group: CUSTOM_GROUP, words: "" });

// the list the reader actually works from: the sheet as edited, minus what
// they switched off, plus their own line items
export function bookFrom(store: PriceStore): PriceItem[] {
  const built = PRICE_BOOK
    .filter((p) => !store.overrides[p.key]?.off)
    .map((p) => {
      const o = store.overrides[p.key];
      if (!o) return p;
      const extra = ownWords(o.extra || "");
      return {
        ...p,
        price: o.price ?? p.price,
        price2: o.price2 ?? p.price2,
        // a price typed in Settings is the price, whoever the partner is
        others: o.price === undefined ? p.others : undefined,
        description: o.description?.trim() || p.description,
        // (the price for a sheet is never one for a square foot)
        unit: p.key === SHEET_ROCK ? p.unit : normUnit(o.unit || p.unit),
        ...(p.sheet ? { extra } : { words: extra ? `${p.words}|${extra}` : p.words }),
      };
    });
  const own = (store.custom || [])
    .filter((c) => c.description.trim() && keywordsRe(c.words))
    .map((c) => ({ key: `own:${c.key}`, description: c.description.trim(), unit: normUnit(c.unit), price: Number(c.price) || 0, group: c.group || CUSTOM_GROUP, words: ownWords(c.words) }));
  return [...built, ...own];
}

// The list one job is priced from. Fairstead and Boulevard get their own
// lines and prices, the HQS ones only on an HQS job; everybody else gets the
// list without them.
// (their sheet rock is the same line of the list, read by the same words, at their own price by the sheet. Switched off in
// Settings, it has no price at all on their jobs: never the square foot's)
export function bookFor(items: PriceItem[], job: JobAbout = {}): PriceItem[] {
  if (!onPartnerSheet(job)) return items.filter((p) => !p.sheet).map((p) => (p.others === undefined ? p : { ...p, price: p.others }));
  const kind = kindOfJob(job), rock = items.find((p) => p.key === SHEET_ROCK), plain = items.find((p) => p.key === "sheetrock") || PRICE_BOOK.find((p) => p.key === "sheetrock");
  const theirs = rock && plain ? [{ ...plain, description: rock.description, unit: rock.unit, price: rock.price, words: rock.extra ? `${plain.words}|${rock.extra}` : plain.words }] : [];
  return items.flatMap((p) => (p.key === SHEET_ROCK ? theirs : p.key !== "sheetrock" && (!p.when || p.when === kind || (p.when === "private" && kind === "building")) ? [p] : []));
}
const FOR_OTHERS = bookFor(PRICE_BOOK);

// The saved list is written as a new file each time and the newest one wins.
// The docs bucket allows insert and delete but not update, so overwriting one
// fixed name would fail from the second save on — and a delete-then-write
// would leave a moment with no list at all.
const FOLDER = "pricebook";
const LEGACY = "pricebook/list.json";
const stamped = (name: string) => Number(name.match(/^list-(\d+)\.json$/)?.[1] || 0);

// Reading has to tell "nothing saved yet" from "couldn't read it" — a save
// that guessed wrong would write over work it never loaded. Listing the folder
// answers that without reading error text.
async function readStore(): Promise<{ store: PriceStore; ok: boolean; from: string | null; older: string[] }> {
  try {
    // newest first, or a backlog of old versions would hide the current one
    const { data: listed, error } = await sb().storage.from("docs").list(FOLDER, { limit: 100, sortBy: { column: "name", order: "desc" } });
    if (error || !Array.isArray(listed)) return { store: EMPTY_STORE, ok: false, from: null, older: [] };
    const versions = listed.filter((f) => stamped(f.name) > 0).sort((a, b) => stamped(b.name) - stamped(a.name));
    const newest = versions[0]?.name || (listed.some((f) => f.name === "list.json") ? "list.json" : null);
    const older = versions.slice(1).map((f) => `${FOLDER}/${f.name}`);
    if (!newest) return { store: EMPTY_STORE, ok: true, from: null, older: [] }; // never saved any
    const path = newest === "list.json" ? LEGACY : `${FOLDER}/${newest}`;
    const { data, error: de } = await sb().storage.from("docs").download(path);
    if (de || !data) return { store: EMPTY_STORE, ok: false, from: null, older: [] };
    const raw = JSON.parse(await data.text()) as Partial<PriceStore> & PriceOverrides;
    // the first version of this file was just {key: {price}} — still readable
    const store: PriceStore = raw && (raw.overrides || raw.custom)
      ? { overrides: raw.overrides || {}, custom: Array.isArray(raw.custom) ? raw.custom : [], ...(raw.attn ? { attn: raw.attn } : {}) }
      : { overrides: (raw || {}) as PriceOverrides, custom: [] };
    return { store, ok: true, from: path, older: newest === "list.json" ? older : [...older, ...(listed.some((f) => f.name === "list.json") ? [LEGACY] : [])] };
  } catch { return { store: EMPTY_STORE, ok: false, from: null, older: [] }; }
}

// `ok` false means the saved list couldn't be read — the page must not then
// save, or it would write over edits it never loaded
export async function loadPrices(): Promise<{ items: PriceItem[]; store: PriceStore; ok: boolean }> {
  const { store, ok } = await readStore();
  return { items: bookFrom(store), store, ok };
}

export async function savePrices(store: PriceStore): Promise<string | null> {
  // check again at the moment of writing: if the saved list can't be read
  // right now, nothing is written at all
  const { ok, older, from } = await readStore();
  if (!ok) return "Couldn't read the saved line items just now, so nothing was changed. Try again in a moment.";
  // the name is stamped AFTER that read, so it always sorts above anything the
  // read saw; two saves in the same millisecond just take the next stamp
  const body = () => new Blob([JSON.stringify(store)], { type: "application/json" });
  const known = [...older, ...(from ? [from] : [])];
  let stamp = Date.now();
  const seen = Math.max(0, ...known.map((f) => stamped(f.split("/").pop() || "")));
  if (stamp <= seen) stamp = seen + 1;
  let written = "";
  for (let tries = 0; tries < 3; tries++) {
    const path = `${FOLDER}/list-${stamp + tries}.json`;
    const { error } = await sb().storage.from("docs").upload(path, body(), { contentType: "application/json" });
    if (!error) { written = path; break; }
    if (!/exists|409|duplicate/i.test(error.message)) return error.message;
  }
  if (!written) return "Couldn't write the line items, try again in a moment.";
  // the new one is safely written, so anything OLDER than it can go — never a
  // file someone else wrote in the meantime
  const mine = stamped(written.split("/").pop() || "");
  const stale = [...new Set(known)]
    .filter((f) => f !== written && (f.endsWith("list.json") || stamped(f.split("/").pop() || "") < mine));
  if (stale.length > 0) { try { await sb().storage.from("docs").remove(stale); } catch { /* leftovers are harmless */ } }
  return null;
}

// ---- reading a purchase order ----
// Reading a PO is guesswork, so the rules lean the safe way: a quantity is
// only believed when the PO puts it right next to the work, a price only goes
// on work the PO actually names, and anything unclear comes through as 1 for
// them to correct. Over-billing a partner is the outcome worth contorting the
// code to avoid.
const n = (v: string): number => { const x = parseFloat(String(v).replace(/,/g, "")); return Number.isFinite(x) && x > 0 ? x : 0; };

// sentences hold the measurements ("…320 sq ft"); clauses hold the meaning
// ("panic bar on the lobby door" is one thing, not three)
const splitAt = (text: string, re: RegExp): { s: string; at: number }[] => {
  const out: { s: string; at: number }[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m[0] === "." && /\d/.test(text[(m.index as number) - 1] || "") && /\d/.test(text[(m.index as number) + 1] || "")) continue;      // "12.5 sq ft" is one number
    if (/^\.\s*$/.test(m[0]) && /\bno$/i.test(text.slice(0, m.index)) && /\d/.test(text[(m.index as number) + m[0].length] || "")) continue;      // "bedroom no. 2"
    out.push({ s: text.slice(last, m.index), at: last });
    last = (m.index as number) + m[0].length;
  }
  out.push({ s: text.slice(last), at: last });
  return out.filter((c) => c.s.trim());
};
const SENTENCE = /[.;\n]+\s*/g;
const CLAUSE = /\s*(?:,|\band\b|\balso\b|\bplus\b)\s+/gi;

const MEASURE = /(\d[\d,]*(?:\.\d+)?)\s*(?:sq\.?\s*(?:ft|feet)|sf\b|square\s*feet)/gi;
const HOURS = /(\d[\d,]*(?:\.\d+)?)\s*(?:hours?|hrs?)\b/gi;
// "3 rooms" — only a plain room count, never "2 bedroom apartment" (that's a
// size, not a number of rooms to paint)
const ROOMS = /(\d[\d,]*(?:\.\d+)?)\s*rooms?\b/gi;
// the rooms a PO names — "prime and paint the kitchen, bathroom and hallway"
// is three rooms even though it never says a number
const ROOM_WORDS = /\b(kitchens?|bath\s*rooms?|bed\s*rooms?|living\s*rooms?|dining\s*rooms?|hall\s*ways?|foyers?|vestibules?|dens?|laundry\s*rooms?|utility\s*rooms?|pantr(?:y|ies)|nurser(?:y|ies)|entry\s*ways?)\b/gi;
const STREETY = /\b(?:ave|avenue|st|street|blvd|boulevard|rd|road|dr|drive|ln|lane|pl|place|ct|court|ter|terrace|pkwy|parkway|houses?|towers?)\b/i;
const NOT_A_ROOM_COUNT = /(?:apt\.?|apartment|unit|#|no\.?|bldg|building|floor|fl\.?|suite|ste\.?|p\.?o\.?)\s*$/i;
// "except the kitchen", "not the bathroom": the rooms after these words in a
// sentence are the ones being left alone
const EXCEPT = /\b(?:except(?:ing)?|excluding|excluded|not|minus|other\s+than|without|but)\b/i;
// (now: "Hallway light not working. Paint bedroom" is one room to paint, once the PO says which)
const roomsNamed = (t: string, now = false): number => {
  const kinds = new Map<string, number>(), says = now ? splitAt(t, SENTENCE).filter((x) => x.s.search(ROOM_WORDS) >= 0) : [];
  const idle = says.some((x) => roomTalk(x.s) === "trade") ? says.filter((x) => roomTalk(x.s) === "thing") : [];
  for (const m of t.matchAll(ROOM_WORDS)) {
    const at = m.index as number;
    if (idle.some((x) => at >= x.at && at < x.at + x.s.length)) continue;
    // "1465 Bedford Avenue" and "Kitchen Lane" name a place, not a room
    if (STREETY.test(t.slice(at, at + m[1].length + 14))) continue;
    // a room named after "except" in its sentence is the one NOT being done
    const sentAt = Math.max(t.lastIndexOf(".", at), t.lastIndexOf(";", at), t.lastIndexOf("\n", at)) + 1;
    if (EXCEPT.test(t.slice(sentAt, at))) continue;
    // "leak from upstairs bathroom" is somebody else's
    if (/\b(?:from|by)\s+(?:the\s+|an?\s+)?(?:upstairs|neighbou?r\w*(?:'s)?|(?:apartment|apt|unit|floor)\s+above(?:'s)?)\s+$/i.test(t.slice(Math.max(0, at - 40), at))) continue;
    const lead = t.slice(Math.max(0, at - 14), at);
    const kind = m[1].toLowerCase().replace(/\s+/g, "").replace(/(?:es|s)$/, "");
    // "hall bath" and "master bedroom" are one room, not two
    if (/\b(?:hall|master|half|full|en\s*suite)\s*$/i.test(lead) && /bath/.test(kind)) continue;
    // an apartment SIZE ("1 bedroom 1 bath apartment") is not a room count
    if (/\d\s*(?:bed\s*rooms?|br)\b[^.]{0,14}$/i.test(lead) && /bath/.test(kind)) continue;
    // "2 bedrooms and the living room" is three rooms, not two kinds of room
    const said = lead.match(/(\d{1,2})\s+$/);
    const count = said && !NOT_A_ROOM_COUNT.test(lead.slice(0, lead.length - said[0].length))
      ? Math.min(20, parseInt(said[1], 10)) : 1;
    kinds.set(kind, Math.max(kinds.get(kind) || 0, count));
  }
  return [...kinds.values()].reduce((a, b) => a + b, 0);
};
// how many rooms a PO's words cover: "3 rooms" said outright, else the rooms
// it names, else one
export const roomsIn = (text: string, now = false): number => {
  const raw = flatten(text || "");
  return n([...raw.matchAll(ROOMS)][0]?.[1] || "") || Math.max(1, roomsNamed(raw, now));
};
// on a Fairstead or Boulevard job, only the rooms the paint and plaster are in
const roomsToDo = (texts: string[], book: PriceItem[]): number => {
  const all = texts.join(". ");
  if (!book.some((p) => p.sheet)) return roomsIn(all, true);
  return n([...flatten(all).matchAll(ROOMS)][0]?.[1] || "") || Math.max(...readPartnerSheet(texts.map(theirWords(book)), book).wet) || roomsIn(all);
};
// a count right before the work, with room for one adjective
const COUNT_BEFORE = /(?:^|[^\d])(\d{1,2})\s+(?:(?!(?:sf|sq|sqft|ft|feet|foot|hours?|hrs?|coats?|rooms|\w+rooms|bdrms|baths|kitchens|walls?|ceilings?|replac(?!ement)\w*|repair\w*|install\w*|provid\w*|paint\w*|plaster\w*|scrap\w*|clean\w*)\b)[A-Za-z.'-]+\s+){0,3}$/i;
const COUNT_THEN = /(?:^|[^\d])(\d{1,2})\s+(?:[A-Za-z.'-]+\s+){0,3}$/;       // how it was read before, for telling an old job's lines
// …unless that number is a PO number, an apartment, a building or a date
const NOT_A_COUNT = /(?:p\.?\s*o\.?|no\.?|#|apt\.?|apartment|unit|bldg|building|floor|fl\.?|suite|ste\.?|room|work\s*order|\d[/-]?)\s*$/i;

// How many sheets of sheet rock a PO says: "3 sheets of sheetrock", "sheetrock, 3 sheets", "3 drywall boards", "sheetrock x 3".
// Never a size ("4 by 8", "1/2 inch"), and never what else is counted beside it ("patch 2 holes with sheetrock")
const ONE_TO_TEN = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const SO_MANY_SHEETS = `\\(?(\\d{1,3}|${ONE_TO_TEN.join("|")})\\)?`, A_SHEET = "(?:sheets?|boards?|panels?|pieces?|pcs?|slabs?)\\b";
const OF_A_KIND = "(?:(?:\\(?\\d{1,2}(?:\\s*(?:'|ft|feet))?\\s*(?:x|by)\\s*\\d{1,2}(?:\\s*(?:'|ft|feet))?\\)?|\\d/\\d\"?|inch(?:es)?|half|new|full|whole|large|standard|regular|thick|fire|rated|moisture|mold|water|resistant|proof|type|x|green|wall|ceiling|of|the)\\s+)*";
const SHEETS_BEFORE = new RegExp(`(^|[^\\w#./(-])${SO_MANY_SHEETS}\\s+${OF_A_KIND}${A_SHEET}\\s*${OF_A_KIND}$`, "i"), SHEETS_ITS_OWN = new RegExp(`(^|[^\\w#./(-])${SO_MANY_SHEETS}\\s+${OF_A_KIND}$`, "i"), A_SHEET_NEXT = new RegExp(`^\\s*${A_SHEET}`, "i");
// What else comes in sheets: "3 sheets of plywood" are no sheet rock, and neither are the 3 of "plywood, 3 sheets". ("2nd floor: 3 sheets" is where they go)
const ANOTHER_BOARD = "(?:ply|panel|metal|steel|alumin|foam|styro|insul|vinyl|lino|plastic|plexi|acryl|wood|mdf\\b|glass|tin\\b|tile|cement|concrete|paper|lamin|formica|hardi|duro|wonder|back(?:er|splash)|luan|osb\\b|masonite|particle|frp\\b|roofing|mirror|under\\s*lay|floor(?:ing|s?\\s+(?:tile|board|cover|under)))";
const OF_IT = `(?!\\s*(?:of\\s+(?:(?!(?:sheet|dry|gyp|(?:and|with|on|at|for|to|behind|over|then|plus|above|under|below|around|near|against|before|after|beside|between|along|from)\\b|by\\b(?!\\s*\\d)|in\\b(?!\\.?\\s+(?:${ANOTHER_BOARD}|thick))))[^\\s.,;:()]+\\s+){0,5}|(?:(?:new|full|half|large|thick|the|inch|in\\.?|ft|x|by|cdx|"|'|\\d[\\d/x'"]*)\\s+)*)(?:${ANOTHER_BOARD}|photo|pictur|drawing|sketch|attach))`, OF_ANOTHER = new RegExp(`\\b(?:${ANOTHER_BOARD}|floors?\\b)\\w*(?:\\s+\\w+)?[\\s,:(-]*$`, "i");
const A_FLOOR = /\b(?:\d{1,2}(?:st|nd|rd|th)?|first|second|third|fourth|fifth|sixth|top|ground)\s+floors?\b|\bfloors?\s*#?\s*\d{1,2}\b/gi, ofAnother = (lead: string): boolean => OF_ANOTHER.test(lead.replace(A_FLOOR, " "));
// After the word they are its own ("sheetrock, 3 sheets", "sheetrock 3 sheets ASAP"), unless they are another board's. Pieces or panels only right
// behind it, and with nothing else named after them ("sheetrock 3 pieces", and not "3 pieces of trim" or "and install 6 panel door"). A "2)" is a
// number on a list
const ENDS_THERE = "(?=\\s*(?:$|[,:)&/+-]|of\\s+(?:(?:new|full|green|fire|rated|moisture|mold|water|resistant|regular|standard|the)\\s+)*$|(?:of\\s+)?(?:it|same|\\d|half)\\b|(?:needed|required|total|only|each|in|on|at|for|to|from|behind|over|under|above|near|around|by|with|and|then|plus|also|the|bath\\w*|bed\\w*|living|dining|kitchens?|hall\\w*|closets?|walls?|ceilings?|plaster\\w*|paint\\w*|tap(?:e|ed|ing)|prim\\w+|scrap\\w+|skim\\w*|sand\\w*|spackl\\w*|install\\w*|replac\\w*|hang|hung|asap|please|apt|apartment|unit|bldg|building|due|left|right|master|main|back|rear|first|second|third)\\b))";
const SHEETS_AFTER = new RegExp(`^([^.;\\d]{0,60}?[^\\w#./(-])(?!\\d{1,3}\\))${SO_MANY_SHEETS}\\s+${OF_A_KIND}sheets?\\b${OF_IT}`, "i"), PIECES_AFTER = new RegExp(`^(\\s*(?:(?:in|on|at|for)\\s+(?:the\\s+)?(?:[a-z]+\\s+){1,2})?[-:,(]*\\s*)(?!\\d{1,3}\\)\\s*\\w)${SO_MANY_SHEETS}\\s+(?:boards|panels|pieces|pcs?|slabs)\\b${ENDS_THERE}`, "i");
const SHEETS_TIMES = /^(\s*(?:sheets?|boards?|panels?)?\s*(?:[x\u00d7]|qty\.?|quantity)\s*:?\s*)(\d{1,3})\b(?!\s*(?:x\b|by\b|sq|s\s?[./]\s?f\b|sf\b|ft\b|feet\b|'|"|in\b|inch|holes?\b|walls?\b|ceilings?\b|rooms?\b|areas?\b|spots?\b|patch|places?\b|locations?\b|units?\b|doors?\b))/i;
const ROCK_AGAIN = /sheet\s*rock|dry\s*wall|gypsum|blue\s*board/i, NOT_SHEETS = /(?:p\.?\s*o\.?|\bno\.?|#|\b(?:apt|ste|fl)\.?|\b(?:apartment|unit|bldg|building|floor|level|suite|work\s*order))\s*$/i;
// (at: where its number stands, so that "Replace sheetrock, 3 sheets of sheetrock" says it once)
// (its part of the sentence ends at `end`. "60 sq ft of sheetrock in bathroom and install 2 sheets of sheetrock in kitchen": those 2 are the kitchen's)
const sheetsSaid = (s: string, from: number, to: number, end: number): { n: number; at: number } => {
  const before = s.slice(0, from), again = s.slice(to).search(ROCK_AGAIN), upTo = again < 0 ? s.slice(to) : s.slice(to, to + again), next = again < 0 || to + again <= end ? null : upTo.match(SHEETS_BEFORE);
  const after = next ? upTo.slice(0, (next.index as number) + next[1].length) : upTo;
  for (const [t, re, base] of [[before, SHEETS_BEFORE, 0], ...(A_SHEET_NEXT.test(after) ? [[before, SHEETS_ITS_OWN, 0]] : []), [after, SHEETS_TIMES, to], [after, SHEETS_AFTER, to], [after, PIECES_AFTER, to]] as [string, RegExp, number][]) {
    const m = t.match(re), lead = m ? t.slice(0, m.index) + m[1] : "";
    // ("sheetrock x 120": more than any job has, so it is square feet, or a slip. "x 20 sheets" is what it says)
    if (!m || NOT_SHEETS.test(lead) || (re === SHEETS_AFTER && ofAnother(lead)) || (re === SHEETS_TIMES && n(m[2]) > MOST_OF_ONE && !A_SHEET_NEXT.test(t.slice(m[0].length)))) continue;
    return { n: n(m[2]) || ONE_TO_TEN.indexOf(m[2].toLowerCase()) + 1, at: base + lead.length + (t[lead.length] === "(" ? 1 : 0) };
  }
  return { n: 0, at: -1 };
};

// "2 sheets of sheetrock in bathroom and 3 sheets in kitchen", "sheetrock: bathroom 2 sheets, kitchen 3 sheets": the word is said once and meant
// for all of them. Only when every count has a room of its own: "5 sheets of sheetrock, 2 in bathroom" says nothing more than 5
const ITS_ROOM = "((?:(?:\\d(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|top|ground|master|small|big|large|front|back|rear)\\s+)?(?:(?:bath|bed|living|dining|laundry)\\s*rooms?|kitchens?|hall\\s*ways?|closets?|foyers?|floors?|basement|lobby)(?:\\s*#?\\s*\\d)?(?:\\s+(?:walls?|ceilings?))?)";
const ROOM_SHEETS = new RegExp(`(?:\\b${ITS_ROOM}\\s*:?\\s*)?(?:^|[^\\w#./-])${SO_MANY_SHEETS}\\s+${OF_A_KIND}sheets?\\b${OF_IT}(?:\\s+of\\s+(?:new\\s+)?(?:sheet\\s*rock|dry\\s*wall))?(?:\\s+(?:in|on|for|at)\\s+(?:the\\s+)?${ITS_ROOM})?`, "gi");
const A_COUNT = new RegExp(`\\d|\\b(?:${ONE_TO_TEN.join("|")})\\b`, "i");
const roomByRoom = (s: string): number => {
  if ((s.match(new RegExp(ROCK_AGAIN.source, "gi")) || []).length !== 1) return 0;
  const all = [...s.matchAll(ROOM_SHEETS)].filter((m) => !ofAnother(s.slice(0, (m.index as number) + m[0].search(A_COUNT)))).map((m) => ({ k: n(m[2]) || ONE_TO_TEN.indexOf(m[2].toLowerCase()) + 1, room: (m[1] || m[3] || "").toLowerCase().replace(/[^a-z0-9]/g, "").replace(/s$/, "") }));
  // ("5 sheets on 2nd floor: 2 sheets in bathroom, 3 sheets in kitchen": a floor and the basement hold the rooms named beside them. The lobby is no room of theirs, unless it is
  // the 1st floor: "5 sheets on 1st floor, 2 sheets in lobby" may well be 5 in all)
  const wide = all.filter((x) => /floor|basement/.test(x.room)).length, lobby = all.filter((x) => /lobby/.test(x.room)).length;
  const apart = wide === all.length || (wide + lobby === all.length && !all.some((x) => /^(?:1st|first|ground)floor|^floors?1$/.test(x.room)));
  return all.length > 1 && (!wide || apart) && all.every((x) => x.room) && new Set(all.map((x) => x.room)).size === all.length ? all.reduce((sum, x) => sum + x.k, 0) : 0;
};

export interface PriceMatchOpts {
  book?: PriceItem[];
  coats?: 1 | 2;      // painting: which column of their list (2 unless the PO says one)
  bundle?: boolean;   // add the prep lines that go with wet trades (default yes)
  noPrep?: boolean;   // the new sheet rock is where the walls have their own price: that has the plaster, the primer and the paint in it
  about?: string[];   // the whole PO, when the words are one row of it: a row that leaves the room out means the PO's
  alone?: string[];   // what a person typed on the job that is read by itself, beside the PO's words
  typed?: string;     // …and what they typed that is read in light of the PO, on a job whose lines remember it
  before?: boolean;   // read the way the portal did when every door was the apartment's: what an old job's lines came from
}

// a narrower line wins over the general one it would double up with — but only
// inside the same clause, so other work in the PO is never quietly deleted
// a popcorn ceiling has its own price — scraping one is that job, not plastering
const IN_THE_LOBBY = /\b(?:in|at|of|for)\s+(?:the\s+)?(?:(?:main|building)\s+)?lobby\b[^a-z]*$/i;
const TWINS: [string, string][] = [["hinge_apt", "hinge_lobby"], ["strike_bsmt", "strike_lobby"], ["panic", "panic_lever"]];
const twinOf = (k: string, lines: { key: string }[]): string => { const t = TWINS.find(([x]) => x === k)?.[1]; return t && !lines.some((l) => l.key === k) && lines.some((l) => l.key === t) ? t : k; };
const BEATS: [string, string][] = [["wall_repair", "plaster"], ["popcorn", "plaster"]];
// hardware that names a door as the place it goes, not a door being ordered
const ON_A_DOOR = /lock|closer|hinge|chime|door\s*bell|strike|panic|push\s*bar/i;
// the wording that means the wall gets scraped before it gets plastered —
// and repair talk means the same thing: damaged, cracked, peeling or
// water-hit plaster comes off before new plaster goes on
const SCRAPED = /\bscrap(?:e|es|ed|ing)\b|\brepair\w*\b|\bdamag\w*\b|\bcrack\w*\b|\bholes?\b|\bpeel\w*\b|\bchip\w*\b|\bflak\w*\b|\bwater\b|\brestor\w*\b|\bresurfac\w*\b/i;
// A wall or a ceiling on its own says nothing — what is being DONE to it is
// what makes it the plaster job. These three decide it:
//   the trade, said outright
const PLASTER_SAID = /\b(?:plaster\w*|skim\w*|spackl\w*|patch\w*|scratch\s*coat|scrap(?:e|es|ed|ing))\b/i;
//   something being done to the surface itself
const SURFACE_WORK = /\b(?:damage\w*|water|crack\w*|holes?|peel\w*|chip\w*|flak\w*|prep\w*|repair\w*|fix\w*|re-?d(?:o|one|oing)|resurfac\w*|smooth\w*|done|finish\w*|restor\w*|seal\w*)\b/i;
//   …and the things that merely HANG on a wall or a ceiling, which are somebody
//   else's trade however broken they are
const ON_A_SURFACE = /\b(?:fans?|lights?|lighting|fixtures?|outlets?|sockets?|switch\w*|a\/?c|air\s*condition\w*|radiators?|pipes?|sprinklers?|smoke|detectors?|cameras?|intercoms?|cabinets?|doors?|windows?|tiles?|floors?|mount\w*|shelf|shelves|tvs?|televisions?)\b/i;

// A closet door, a cabinet door, a bedroom door: none of them is the apartment
// door, and pricing one as it put $1,395 on a $150 cabinet door. The same for
// a door that only says where something is ("the wall next to the front door"),
// and for the hinges on a closet or a cabinet.
const INSIDE = "(?:closets?|cabinets?|bed\\s*rooms?|bdrms?|bath\\s*rooms?|baths?|kitchens?|living\\s*rooms?|dining\\s*rooms?|bi\\W?folds?|vanit(?:y|ies)|interior|inside|inner|refrigerators?|fridge|freezer|oven|stove|dishwasher|shower|breaker(?:\\s*(?:box|panel))?|panel|screen|storm|pantry|linen|medicine|mail\\s*box)";
const AN_INSIDE = `\\b${INSIDE}(?:'?s)?[\\s,:/#()\\u2013-]*(?:\\b(?:replac\\w*|repair\\w*|install\\w*|new|the|broken|damaged?|missing|no\\.?|number|\\d(?:st|nd|rd|th)?|first|second|third|rooms?)[\\s,:/#()\\u2013-]*)*$`;
const NOT_THE_DOOR = new RegExp(`${AN_INSIDE}|\\b(?:near|next\\s*to|beside|behind|by|above|over|around|adjacent\\s*to|close\\s*to|across\\s*from)\\s+(?:the\\s+|a\\s+|his\\s+|her\\s+)?(?:new\\s+|old\\s+|existing\\s+|front\\s+|entrance\\s+|apartment\\s+|main\\s+)*$`, "i");
const OF_AN_INSIDE = new RegExp(`^\\s*(?:of|on|to|for|from|in)\\s+(?:the\\s+|a\\s+|his\\s+|her\\s+)?(?:\\w+\\s+)?${INSIDE}\\b(?!\\s*(?:apartments?|apts?\\b|units?\\b|homes?\\b))`, "i");      // ("entrance door in 2 bedroom apartment" is that apartment's own)
// "replace door, bedroom 2", "replace door - bedroom": the room behind it, and nothing more
const IN_ITS_ROOM = new RegExp(`^\\s*[-\\u2013,:(]*\\s*(?:(?:the|master|first|second|third|\\d(?:st|nd|rd|th))\\s+)?${INSIDE}\\s*(?:#|no\\.?\\s|\\()?\\s*\\d{0,2}\\s*\\)?\\s*(?:[.;,)]|$)`, "i"), THE_FRONT = /\b(?:front|entrance|entry|apartment|apt|main|unit|lobby|basement)\s+$/i;
// "bathroom entrance door", "hallway door"
const BY_ITS_ROOM = new RegExp(`\\b(?:bed|bath|living|dining)\\s*rooms?\\s+(?:entrance|entry)\\s+$|\\bkitchens?\\s+(?:entrance|entry)\\s+$|\\bhall\\s*ways?\\s+$`, "i");

// whether every door in a sentence is one of those
const allInside = (s: string): boolean => {
  const doors = [...s.matchAll(/\bdoors?\b/gi)].map((m) => [s.slice(0, m.index), s.slice((m.index as number) + m[0].length)]);
  return doors.length > 0 && doors.every(([before, after]) => !THE_FRONT.test(before) && (new RegExp(AN_INSIDE, "i").test(before) || OF_AN_INSIDE.test(after) || IN_ITS_ROOM.test(after)));
};
// whether a PO asks for one of those doors: a list with no price for it says so
const asksInsideDoor = (text: string): boolean => splitAt(flatten(text), SENTENCE).some(({ s }) => /\b(?:replac|install|new\b|broken|bust|damag|missing|crack|repair|fix)/i.test(s)
  && [...s.matchAll(/\bdoors?\b(?!\s*(?:handle|knob|lock|hinge|closer|frame|stop|saddle|strike|chain|bell|chime|buzzer|viewer|peep|sweep))/gi)].some((m) => !/\bpaint\w*\s+(?:(?:the|a|all|both|closet|cabinet|bed\s*room|bath\s*room|kitchen)\s+)*$/i.test(s.slice(0, m.index)) && (
    new RegExp(AN_INSIDE, "i").test(s.slice(0, m.index)) || OF_AN_INSIDE.test(s.slice((m.index as number) + m[0].length)) || (!THE_FRONT.test(s.slice(0, m.index)) && IN_ITS_ROOM.test(s.slice((m.index as number) + m[0].length))))));

// (sheet rock by the sheet: qty is the sheets it says, feet the square feet to be put in sheets once all of the text is read, wall
// every square foot said of it, which is what the plaster behind it covers.
// where: the words round it, which say the room. out: it only comes out)
interface Hit { key: string; qty: number; said: boolean; at: number; scrape?: boolean; feet?: number; wall?: number; where?: string; out?: boolean; unsure?: boolean }

// what is asked of a door, or a door named and nothing more: "super will open
// the door", "entrance door code 1234" and "door is fine" are not orders for one
const DOOR_ASKED = /\b(?:replac|install|provid|suppl|furnish|chang(?:e|ing)|swap|missing|brok|bust|damag|crack|holes?\b|bent|dent|rust|rott|split|warp|kick|burn|fell|fallen|destroy|defect|deteriorat|vandal|unsafe|new\b|off\b|needs?\b(?!\s+(?:(?:to|be|some|a|an|new|fresh|coats?|of|scrap\w*|sand\w*|prim\w*|and)\s+)*(?:re-?\s?)?paint))/i;
const DOOR_ALONE = /^(?:[^a-z]|\b(?:the|an?|and|or|for|to|of|x|qty|each|ea|one|two|three|four|pre|hqs|hsq|nspire|inspection|failures?|failed|repairs?|items?|work|front|entrance|entry|apartment|apt|main|unit|building|lobby|basement|exit|fire|rated|metal|steel|wood|hollow|solid|core|interior|exterior|left|right|lh|rh|hand(?:ed)?|swing|inch(?:es)?|in|door|doors|replacement)\b)+$/i;

// On a Fairstead or Boulevard job the front door is a new door only when the
// PO wants one: one that sticks, or needs its peephole or a weather strip,
// waits for a person instead of going out at the price of a door.
const AND_REPLACE = /^\s*(?:please\s+)?(?:(?:it|door)\s+)?(?:(?:needs?|must|should|has|have|requires?|to|be|a|get)\s+)*(?:replac\w*|new)\b\s*(?:it|one|door|the\s+door|asap|as\s+needed|if\s+needed|immediately)?\s*$/i;   // "does not close, needs to be replaced"
const onlyFixing = (clause: string, next: string): boolean => !AND_REPLACE.test(next) && (DOOR_FIX.test(clause.toLowerCase()) || (HAS_A_PART.test(clause) && !NEW_DOOR.test(clause)));

// every sentence that says something about a door is about one that sticks, or is to be opened
// (…and so is "Front door" over "Replace lock on front door": the door is where the lock goes)
const ITS_HARDWARE = /\b(?:mortise|locks?|locksets?|levers?|handles?|knobs?|closers?|hinges?|strikes?|strikers?|peep\s*holes?|viewers?|chains?|cylinders?|saddles?|sweeps?)\b/i;
const A_FRONT_DOOR = /\b(?:front|entrance|entry|apartment|apt|main|unit)\s+(?:(?:entrance|entry|metal|steel)\s+)*doors?\b/i;
// ("Repair front door", "HQS repair: front door" say what it needs. "HQS repairs: door" is a heading with a door under it)
const REPAIR_IT = /(?:^\W*(?:please\s+)?repair\s+(?:(?:the|a|front|entrance|entry|apartment|apt|main|unit|building|lobby|basement|exit|fire|metal|steel)\s+)*|\brepairs?\b[^a-z]+(?:the\s+)?(?:front|entrance|entry|apartment|apt)\s+(?:(?:entrance|entry|metal|steel)\s+)*)doors?\b|^\W*(?:(?:the|a|front|entrance|entry|apartment|apt|main|unit|metal|steel)\s+)*doors?\s+repairs?\W*$/i;
// …and an order to repair it is what is wanted, however broken it is ("Front door damaged" over the row "Door repair"). One that is gone can't be repaired
const REPAIR_ORDER = /^\W*(?:please\s+)?(?:repair|fix)\w*\s+(?:(?:the|a|broken|damaged|cracked|front|entrance|entry|apartment|apt|main|unit|metal|steel)\s+)*doors?\b|\bdoors?\b[^.;]*\bneeds?\s+(?:to\s+be\s+)?(?:repair|fix)|\bdoors?\b(?:(?!\b(?:replac|install|new\b|beyond\b|past\s+repair))[^.;])*[\s,:/\u2010-\u2015-](?:repair|fix)(?:\s+(?:it|this|that|door|needed|asap|as\s+(?:needed|necessary)|if\s+needed|immediately))*\W*$|^\W*(?:(?:the|a|front|entrance|entry|apartment|apt|main|unit|metal|steel)\s+)*doors?\s+repairs?\W*$/i;
const A_NEW_DOOR = /\b(?:replac|install|new\b|missing|provid|suppl|chang|swap)/i;
const doorOnlyFixed = (texts: string[]): "" | "fixed" | "repair" => {
  // (each row a sentence of its own: the "Bathroom faucet leaking" under "Front door" says nothing about that door)
  const said = texts.flatMap((t) => (t || "").split("\n")).flatMap((t) => splitAt(flatten(t), SENTENCE).flatMap((c) => jobsIn(c.s.toLowerCase()))).filter((s) => (/\bdoors?\b/i.test(s) || ITS_HARDWARE.test(s)) && (!DOOR_ALONE.test(s) || REPAIR_IT.test(s) || NEW_DOOR.test(s)));
  // (a line of the PO that wraps: "Front door sticks, replace" and "front door" on the next)
  if (texts.some((t) => NEW_DOOR.test(flatten(t || "")))) return "";
  // ("Replace bathroom door" beside "Front door sticks" says nothing about the front one)
  const its = said.some((s) => A_FRONT_DOOR.test(s)) ? said.filter((s) => !allInside(s)) : said;
  if (!its.length || its.some((s) => NEW_DOOR.test(s))) return "";
  const fixed = (s: string): boolean => DOOR_FIX.test(s) || ITS_HARDWARE.test(s);
  return its.some((s) => REPAIR_ORDER.test(s)) && its.every((s) => fixed(s) || !A_NEW_DOOR.test(s)) ? "repair" : its.every(fixed) ? "fixed" : "";
};
const noBareDoor = (text: string): string => text.split(/[.;\n]+/).filter((s) => s.trim() && !DOOR_ALONE.test(s.trim())).join(". ");

const WITH_ITS = /\s+(?:complete\s+)?(?:with|including|incl\.?)\s.*$/i;
const PAINTED_DOOR = /\b(?:re\s?)?paint\w*\s+(?:(?:the|a|an|all|both|front|entrance|entry|apartment|apt|main|unit|lobby|basement|exit|fire|steel|metal)\s+)*doors?\b|\bdoors?\s+(?:(?:needs?|has|have|must|should|is|to|be|being|new|a|coat|of|rust\w*|peel\w*|chip\w*|flak\w*|scrap\w*|sand\w*|prim\w*|and)\s+)+(?:(?:re\s?)?paint|scrap(?:e|ed|ing)\b|sand(?:ed|ing)?\b|prim(?:e|ed|ing)\b)|\bdoors?\s+(?:re\s?)?paint(?:ing)?\s*$/i;
const SOME_PAINT = /\b(?:re\s?)?paint|\bprim(?:e|ed|ing)\b|\btouch\s*up\b/i;
const NEW_AND_PAINTED = /\b(?:replac\w*|install\w*|provid\w*|suppl\w*|furnish\w*)\s*(?:(?:,|&|\/|\band\b|\bthen\b)\s*)+(?:\b(?:scrap\w*|sand\w*|prim\w*|re\s?paint\w*|paint\w*)\s*(?:(?:,|&|\/|\band\b)\s*)*)+(?:(?:the|a|an|new|old|existing|both|all|front|entrance|entry|apartment|apt|main|unit|lobby|basement|exit|fire|metal|steel)\s+)*$/i;
// "Paint two bedroom apartment", "Vacant unit needs to be painted, 2BR 1BA", "Unit turnover. Paint all walls. 2 bedroom."
const sizeInDigits = (t: string): string => t.replace(/\b(one|two|three|four)\s+(?=(?:bed\s*room|br|bdrm)\s+(?:\S+\s+ba\w*(?:\s*rooms?)?\s+)?(?:apartment|apt|unit)\b)/gi, (m: string, w: string) => `${["one", "two", "three", "four"].indexOf(w.toLowerCase()) + 1} `);
const SIZE_ALONE = /^\W*(?:(?:it|is|a|size|vacant)\W+)*\d\s*(?:(?:bed\s*room|br|bdrm)|(?:bed\s*rooms|bdrms|br|bed)(?=\W*\d\s*ba))\b(?:\W*\d(?:\s\d)?\s*ba(?:th)?s?(?:\s*rooms?)?)?\W*(?:apartment|apt|unit)?\W*$/i;
const WHOLE_APT = /\bpaint\w*\s+(?:(?:the|whole|entire|full|complete|vacant|all|of)\s+)*(?:apartments?|apts?|units?)\b(?!\s+(?:(?:front|entrance|entry|main)\s+)?doors?)|\b(?:whole|entire|full|vacant)\s+(?:apartments?|apts?|units?)\b|\b(?:apartments?|apts?|units?)\s+(?:needs?\s+)?(?:to\s+be\s+)?(?:re\s*)?paint|\bturn\s*over\b|\ball\s+(?:the\s+)?walls\b/i;
const NOT_ONE_BEFORE = "|handle|saddle|stopper|jamb|track";       // "door handle" was a door too

// ("Replace sheetrock in bathroom. 3 sheets needed", or the row "3 sheets" under it: that is how many of it)
const THEN_SHEETS = /(\b(?:sheet\s*rock|dry\s*wall|gypsum|blue\s*board)\b[^.;]{0,80})[.;]\s*(?:approx\w*\.\s*)?(?=(?:(?:approx\w*|about|around|total|qty|quantity|needs?|requires?|will|use|uses)[\s:]+){0,3}\(?\d{1,2}\)?\s+(?:(?:new|full|whole)\s+)*sheets?\b(?:\s+(?:is|are|will|be|needed|required|total|only|in|all|approx\w*))*\s*(?:[.;]|$))/gi;
// ("Remove sheetrock in bathroom, install cement board on tub walls. 3 sheets needed": those may be the cement board's)
const NAMES_ANOTHER = new RegExp(`\\b${ANOTHER_BOARD}`, "i");
const withItsSheets = (t: string): string => t.replace(THEN_SHEETS, (m, its: string, at: number, all: string) => (NAMES_ANOTHER.test(all.slice(Math.max(all.lastIndexOf(".", at), all.lastIndexOf(";", at)) + 1, at + its.length)) ? m : `${its}, `));
// All that one text says of their sheet rock, as one line. The same number of sheets, or of square feet, said again is the same sheet rock
// ("remove 3 sheets of sheetrock. Install 3 sheets of sheetrock"). So are square feet beside sheets, and what comes out beside what goes in:
// the sheets count, and the ones that go in. Another room, the ceiling after the wall, or another apartment is more of it
const COMES_OUT = /\b(?:remov|demo|tear|torn|cut|rip|strip|tak|haul|dispos)\w*/i, GOES_IN = /\b(?:install|replac|hang|hung|put|new\b|provid|furnish|suppl)\w*/i;
const HOME_NO = /\b(?:apt|apartment|unit|bldg|building)\b[\s.:#]*(?=[a-z]?\d)[a-z0-9-]+/gi;
const FLOOR_NO = /\b(\d{1,2})(?:st|nd|rd|th)\s+(?:floors?|fl|level)\b|\b(?:floor|fl|level)\.?\s*#?\s*(\d{1,2})\b(?!\s*(?:smooth|finish|skim|tap(?:e|ing)|drywall|dry\s*wall|sheet))|\b(first|second|third|fourth|fifth|sixth|top|ground)\s+(?:floors?|fl|level)\b/gi, NTH = ["", "first", "second", "third", "fourth", "fifth", "sixth"];
const floorsIn = (t: string): string[] => [...t.matchAll(FLOOR_NO)].map((m) => m[1] || m[2] || String(Math.max(0, NTH.indexOf(m[3].toLowerCase())) || m[3].toLowerCase()));
const oneSpot = (a: string, b: string): boolean => {
  const [x, y] = [a, b].map((t) => (t.match(HOME_NO) || []).map((w) => w.toLowerCase().replace(/[^a-z0-9]/g, ""))), [f, g] = [a, b].map(floorsIn);
  return samePlace(a, b) && !otherRoom(a, b) && !(x.length && y.length && !x.some((w) => y.includes(w))) && !(f.length && g.length && !f.some((w) => g.includes(w)));
};
const oneRock = (hits: Hit[]): Hit => {
  const apart: Hit[] = [], sum = (f: (x: Hit) => number | undefined): number => apart.reduce((k, x) => k + (f(x) || 0), 0);
  for (const h of hits.filter((x) => x.said)) {
    const where = h.where || "", out = COMES_OUT.test(where) && !GOES_IN.test(where), at = apart.findIndex((x) => oneSpot(x.where || "", where) && (!!x.out !== out || !x.qty !== !h.qty || (x.qty ? x.qty === h.qty : x.feet === h.feet)));
    if (at < 0) { apart.push({ ...h, out }); continue; }
    const x = apart[at], its = !!x.out !== out ? (x.out ? h : x) : !x.qty && h.qty ? h : x;
    apart[at] = { ...its, out: !!x.out && out, wall: Math.max(x.wall || 0, h.wall || 0), where: `${x.where} ${where}` };
  }
  const feet = sum((x) => x.feet);
  return { ...hits[0], qty: sum((x) => x.qty) + (feet ? sheetsFor(feet) : 0) || 1, said: apart.length > 0, at: Math.min(...hits.map((x) => x.at)), scrape: hits.some((x) => x.scrape), feet, wall: sum((x) => x.wall),
    unsure: apart.length > 0 && hits.some((h) => !h.said && apart.every((x) => !oneSpot(x.where || "", h.where || ""))) };
};

// (theirs: a Fairstead or Boulevard job. wet: how many rooms its paint and plaster are in, 0 when the PO doesn't tie them to one)
function readList(text: string, opts: PriceMatchOpts & { book: PriceItem[]; theirs?: boolean; wet?: number; painted?: number; unpainted?: boolean }): PriceLineOut[] {
  const book = opts.book;
  const bundle = opts.bundle ?? true;
  // "Court Ordered Repairs:" is a heading on the partner's POs, not repair
  // work, and "Security/Doors" is one the inspection software prints
  // ("4 bedroom 1.5 bath": the point in it ends no sentence. On their jobs a new line does)
  // (another partner's rows come as lines of one text: "Paint bathroom and front door", then "Smoke detector missing")
  const told = opts.theirs || opts.before ? text || "" : noPaintedDoor((text || "").replace(/\n(?=\s*[a-z])/g, " "));
  const asSaid = (opts.theirs && !opts.before ? sizeInDigits : (t: string) => t)(flatten(unbracketed(opts.theirs ? told.replace(/\s*\n\s*/g, "; ") : told)).replace(/\bcourt\s*ordered\s*(?:repairs?|work)\s*[:\-]\s*|\bsecurity\s*\/\s*doors\b/gi, "").replace(/\b(\d)\.5\s*(?=ba(?:ths?)?(?:\s*rooms?)?\b)/gi, "$1 ")
    .replace(/\b(\d\s*(?:bed\s*rooms?|br|bdrms?))\s*,\s*(?=\d\s*ba(?:th)?s?(?:\s*rooms?)?\s+(?:apartment|apt|unit)\b)/gi, "$1 ").replace(TWO_DOOR, " ").replace(/\bnext\s+door\b(?:\s+to\b)?/gi, "next to")
    .replace(/,\s*(lobby|basement)\b(?=\s*(?:[.;,]|$))/gi, (m, where: string) => (opts.before ? m : ` ${where}`))      // "electrical strike, lobby": where it is
    .replace(/\b\d{2,3}\s*(?:"|''|in(?:ch(?:es)?)?\.?)?\s*[x×]\s*\d{2,3}\b(?:\s*(?:"|''|in(?:ch(?:es)?)?\b\.?))?(?=[^.;\n]*\bdoors?\b)/gi, " ")).trim();      // "new 36x80 door" is one door, not eighty
  const raw = opts.before ? asSaid : noPaintedDoor(book.some(bySheet) ? withItsSheets(noApprox(asSaid)) : asSaid);
  if (!raw.trim()) return [];
  // (theirs, read the new way: "paint 2BR/1BA", "paint whole apartment, 1 bedroom" is the apartment, at its price)
  const now = !!opts.theirs && !opts.before, wholeApt = now && /paint/i.test(raw) && WHOLE_APT.test(raw);
  // they don't do two coats — one is what an apartment is quoted at, unless the
  // PO itself asks for two and is paying for two
  const twoCoat = /\b(?:2|two)\s*coats?\b/i.test(raw);
  const coats: 1 | 2 = opts.coats ?? (twoCoat ? 2 : 1);
  const byKey = new Map(book.map((p) => [p.key, p]));
  const hits: Hit[] = [];

  for (const sent of splitAt(raw, SENTENCE)) {
    // every measurement in the sentence, each spendable by one line only
    const measures = [...sent.s.matchAll(MEASURE)].map((m) => ({ v: n(m[1]), at: m.index as number, used: false }));
    const hours = [...sent.s.matchAll(HOURS)].map((m) => ({ v: n(m[1]), at: m.index as number, used: false }));
    const rooms = [...sent.s.matchAll(ROOMS)].map((m) => ({ v: n(m[1]), at: m.index as number, used: false }));
    // clause boundaries: the guards below read the clause a hit lands in, but
    // matching runs across the whole sentence so wording like "strip and wax"
    // still finds itself
    const ranges: { a: number; b: number; s: string }[] = splitAt(sent.s, CLAUSE).map((c) => ({ a: c.at, b: c.at + c.s.length, s: c.s }));
    const clOf = (pos: number) => { const i = ranges.findIndex((r) => pos >= r.a && pos <= r.b); return i < 0 ? Math.max(0, ranges.length - 1) : i; };

    // where each line item shows up in this sentence — once per clause
    const found: { key: string; at: number; end: number; hit: string; cl: number; own: boolean }[] = [];
    for (const p of book) {
      let re: RegExp;
      try { re = new RegExp(opts.before ? p.words.replace(NOT_ONE_BEFORE, "") : p.words, "gi"); } catch { continue; } // unusable wording is simply skipped
      const seenCl = new Set<number>();
      let m: RegExpExecArray | null;
      while ((m = re.exec(sent.s))) {
        if (m.index === re.lastIndex) re.lastIndex++;
        const cl = clOf(m.index);
        // ("bedroom door hinges" are the bedroom's: the word door between them changes nothing)
        if (!opts.before && /^(?:door|hinge_)/.test(p.key)) {
          const lead = sent.s.slice(0, m.index), on = p.key === "door" ? lead : lead.replace(/\bdoors?\s+(?:(?:is|are|has|a|the|its|off|came|coming|fell|from|loose|broken|missing|damaged|bent|new)\s+)*$/i, "");
          // (another partner's hinges stay as they were: the list has one price for all of them)
          if (p.key === "door" && !THE_FRONT.test(lead) && IN_ITS_ROOM.test(sent.s.slice(m.index + m[0].length))) continue;
          if ((p.key === "door" || opts.theirs) && (NOT_THE_DOOR.test(on) || BY_ITS_ROOM.test(on) || OF_AN_INSIDE.test(sent.s.slice(m.index + m[0].length)))) continue;
          // (the hinges of a gate are nobody's front door)
          if (opts.theirs && p.key !== "door" && /\bgates?\b/i.test(sent.s) && !/\bdoors?\b/i.test(sent.s)) continue;
        }
        if (seenCl.has(cl)) continue; // a clause names a thing once
        seenCl.add(cl);
        found.push({ key: p.key, at: m.index, end: m.index + m[0].length, hit: m[0], cl, own: p.key.startsWith("own:") });
      }
    }
    // two lines claiming the same words is one piece of work: the longer
    // wording wins, and their own line item wins a tie against the sheet
    const shadowed = new Set<number>();
    found.forEach((a, i) => found.forEach((b, j) => {
      if (i === j || shadowed.has(i) || shadowed.has(j)) return;
      if (a.at >= b.end || b.at >= a.end) return; // no overlap
      const alen = a.end - a.at, blen = b.end - b.at;
      // the sheet's own pairs (hinges, strikes, panic bar) share wording on
      // purpose and are settled by the clause rules below — leave them be
      const bothSheet = !a.own && !b.own;
      if (alen > blen) shadowed.add(j);
      else if (alen === blen && !bothSheet && (a.own !== b.own ? a.own : i < j)) shadowed.add(j);
    }));

    const pend: { key: string; at: number; hit: string; unit: string; qty: number; cl: number; scrape: boolean; sheets?: number }[] = [], counted = new Set<number>();
    for (let ci = 0; ci < ranges.length; ci++) {
      const cl = ranges[ci];
      const inClause = found.filter((f, i) => f.cl === ci && !shadowed.has(i));
      const has = (k: string) => inClause.some((x) => x.key === k);
      const drop = new Set<string>();
      // a door named next to its hardware is where the hardware goes
      // ("install new apartment door with mortise lock" is a door and a lock)
      const withALock = now && WITH_ITS.test(cl.s) && NEW_DOOR.test(cl.s.replace(WITH_ITS, " "));
      // ("replace and paint front door": a new one, painted)
      const both = !opts.before && !HAS_A_PART.test(cl.s) && PAINTED_DOOR.test(cl.s) && NEW_AND_PAINTED.test(sent.s.slice(0, inClause.find((x) => x.key === "door")?.at));
      if (has("door") && !withALock && !both && (ON_A_DOOR.test(cl.s) || (!opts.before && (HAS_A_PART.test(cl.s) || PAINTED_DOOR.test(cl.s) || (SOME_PAINT.test(cl.s) && !DOOR_ASKED.test(cl.s))) && !NEW_DOOR.test(cl.s)) || (opts.theirs && (onlyFixing(cl.s, ranges[ci + 1]?.s || "") || !(DOOR_ASKED.test(cl.s) || DOOR_ALONE.test(cl.s) || AND_REPLACE.test(ranges[ci + 1]?.s || ""))
        || (!NEW_DOOR.test(cl.s) && ON_THE.test(sent.s.slice(0, inClause.find((x) => x.key === "door")?.at))))))) drop.add("door");
      // a clause that only ever said "wall" or "ceiling" bills the plaster job
      // when something is being done to the surface — and never when what is
      // wrong is the fan hanging off it
      if (has("plaster") && !PLASTER_SAID.test(cl.s) && (!SURFACE_WORK.test(cl.s) || ON_A_SURFACE.test(cl.s))) drop.add("plaster");
      // one location wins, also when it is switched off in Settings: that work
      // waits for a person, and never goes out at the lobby's dearer price
      // ("lobby front door hinges and electric strike broken": both are the lobby's)
      // (…and "paint lobby, replace front door hinges" are the apartment's)
      const where = now && !/lobby|basement|cellar|apartment|\bapt\b|\bunit\b|\bfront\b/i.test(cl.s) ? `${sent.s.slice(0, cl.a)} ${cl.s} ${sent.s.match(IN_THE_LOBBY)?.[0] || ""}` : cl.s;
      if (has("hinge_lobby") || has("hinge_apt")) drop.add(/lobby/i.test(where) ? "hinge_apt" : "hinge_lobby");
      if (has("strike_lobby") || has("strike_bsmt")) drop.add(/lobby/i.test(where) ? "strike_bsmt" : "strike_lobby");
      // the panic bar is one line — with the lever handle when the PO says so
      if (has("panic") || has("panic_lever")) {
        if (/lever/i.test(cl.s)) { drop.add("panic"); drop.add("lever"); } else drop.add("panic_lever");
      }
      for (const [win, lose] of BEATS) if (has(win) && !drop.has(win)) drop.add(lose);
      // an apartment size only prices a whole apartment when the clause is
      // about painting one — "paint 2 bedrooms and the living room" isn't
      // ("cycle painting" is always the whole apartment)
      const paintSized = (wholeApt && SIZE_ALONE.test(cl.s) && !/\b(?:kitchen|living|dining|hall\s*way|foyer)/i.test(sent.s)) || (now && /paint/i.test(cl.s) && /\d\s*(?:br|bdrms?|bed\s*rooms?)\s*[/,&]?\s*\d\s*ba\b/i.test(cl.s)) || /paint|coat/i.test(cl.s) && !(opts.theirs && /\b(?:bed\s*rooms?|br|bdrms?)\s+(?:in|at|of|for)\s+(?:the\s+)?(?:apt|apartment|unit)\b/i.test(cl.s)) && (/\b(?:apartments?|apt\b|units?)\b(?!\s+(?:(?:front|entrance|entry|main)\s+)?doors?\b)|\d\s*(?:\.\d)?\s*bath\b/i.test(cl.s) || (!!opts.theirs && /\bcycle\b/i.test(cl.s)));

      for (const x of inClause) {
        if (drop.has(x.key)) continue;
        if (/^paint_\d/.test(x.key) && !paintSized) continue;
        const p = byKey.get(x.key)!;
        let qty = 0, sheets: number | undefined;
        if (bySheet(p)) {
          const say = sheetsSaid(sent.s, x.at, x.at + x.hit.length, cl.b);
          sheets = counted.has(say.at) ? 0 : say.n && (roomByRoom(sent.s) || say.n);
          if (sheets) counted.add(say.at);
        }
        else if (p.unit !== "SF" && p.unit !== "HOUR" && p.unit !== "ROOM") {
          const before = sent.s.slice(cl.a, x.at);
          const b = before.match(opts.before ? COUNT_THEN : COUNT_BEFORE), lead = b ? before.slice(0, (b.index ?? 0) + (/^\D/.test(b[0]) ? 1 : 0)) : "";
          if (b && !NOT_A_COUNT.test(lead) && (opts.before || !/\b(?:item|section|stair(?:way|case|well)?|level|line|step|phase)\s*#?\s*$/i.test(lead))) qty = n(b[1]);
          if (!qty) {
            const after = sent.s.slice(x.at + x.hit.length, x.at + x.hit.length + 24);
            const a = after.match(/^\s*(?:[x×]|qty\.?|=|\()\s*(\d{1,2})\b/i) || after.match(/^\s*(\d{1,2})\s*(?:ea\b|each|pcs?\b|pieces?|units?)/i);
            if (a) qty = n(a[1]);
          }
        }
        // whether the PO said scrape is read off the clause, not off the word
        // that happened to match first — "kitchen ceiling scrape plaster" is a
        // scrape job even though "ceiling" is what the reader saw first
        pend.push({ key: x.key, at: x.at, hit: x.hit, unit: sheets === undefined ? p.unit : "SF", qty, cl: ci, scrape: SCRAPED.test(cl.s), ...(sheets === undefined ? {} : { sheets }) });
      }
    }
    // each measurement in the sentence belongs to the work nearest it, and is
    // spent once — so one "150 sq ft" can't be billed on two different lines
    for (const [unit, pool] of [["SF", measures], ["HOUR", hours], ["ROOM", rooms]] as const) {
      const want = pend.filter((x) => x.unit === unit);
      // work in the same clause as the measurement gets first claim on it
      const pairs = pool.flatMap((mm, mi) => want.map((w, wi) => ({ mi, wi, d: Math.abs(mm.at - w.at), far: clOf(mm.at) === w.cl ? 0 : 1 })));
      pairs.sort((a, b) => a.far - b.far || a.d - b.d);
      const takenW = new Set<number>();
      for (const pr of pairs) {
        if (pool[pr.mi].used || takenW.has(pr.wi)) continue;
        pool[pr.mi].used = true; takenW.add(pr.wi);
        want[pr.wi].qty = pool[pr.mi].v;
      }
      // "plaster 200 sq ft and 150 sq ft" is 350 — a measurement nobody claimed
      // belongs to the work in its own clause
      for (const mm of pool) {
        if (mm.used) continue;
        const mine = want.filter((w) => w.cl === clOf(mm.at));
        // its own clause if there is one piece of work there, otherwise the
        // nearest work in the same sentence
        const owner = mine.length === 1 ? mine[0]
          : want.length > 0 ? want.reduce((a, b) => (Math.abs(b.at - mm.at) < Math.abs(a.at - mm.at) ? b : a)) : null;
        if (owner) { owner.qty += mm.v; mm.used = true; }
      }
    }
    // it only says "scrape and plaster" when the PO said scrape — a plaster
    // line that came along behind sheetrock never claims it
    // ("4 sheets of sheetrock, 120 sq ft" is those 4 sheets)
    const where = (c: string): string => (c.search(ROOM_WORDS) < 0 ? `${c} ${(sent.s.match(ROOM_WORDS) || []).join(" ")}` : c).replace(/\d+\s+(?=(?:\w+\s+){0,2}(?:sheets?|boards?|panels?|pieces?|pcs?|sq|sf)\b)/gi, " ");
    hits.push(...pend.map((x): Hit => (x.sheets === undefined ? { key: x.key, qty: x.qty || 1, said: x.qty > 0, at: sent.at + x.at, scrape: x.scrape }
      : { key: x.key, qty: x.sheets, said: x.sheets > 0 || x.qty > 0, at: sent.at + x.at, scrape: x.scrape, feet: x.sheets ? 0 : x.qty, wall: x.qty, where: where(ranges[x.cl]?.s || sent.s) })));
  }

  // the same work named more than once: counts the PO gave add up; when it
  // never gave one, it stays a single line of 1
  const merged = new Map<string, Hit>(), rock = hits.filter((h) => h.feet !== undefined);
  for (const h of rock.length ? [...hits.filter((x) => !rock.includes(x)), oneRock(rock)] : hits) {
    const had = merged.get(h.key);
    if (!had) { merged.set(h.key, { ...h }); continue; }
    if (h.said && had.said) had.qty = Math.round((had.qty + h.qty) * 100) / 100;
    else if (h.said) { had.qty = h.qty; had.said = true; }
    had.at = Math.min(had.at, h.at);
    had.scrape = had.scrape || h.scrape;
  }
  // plaster work brings its own primer and paint by the room — a whole-
  // apartment repaint price on top of that is just noise
  // (on their jobs both are on the list: the apartment at its price, the plaster by the foot)
  if (!now && ["plaster", "wall_repair", "popcorn", "sheetrock"].some((k) => merged.has(k)))
    for (const k of [...merged.keys()]) if (/^paint_\d/.test(k)) merged.delete(k);
  // an apartment price covers the painting; the by-the-room line would double it
  const sized = [...merged.keys()].some((k) => /^paint_\d/.test(k));
  if (sized) merged.delete("paint_sf");

  // "3 rooms" anywhere in the PO says how many rooms the work covers; failing
  // that, the rooms it names by hand do; failing that, one
  // (on their jobs, only the rooms the paint is in: "repair floors in the living
  // room, kitchen, bathroom. Paint the hallway and one bedroom" is two)
  // (…and the painting may be in more of them than the plaster is: "plaster bathroom ceiling. Paint bedroom window sill")
  const outright = n([...raw.matchAll(ROOMS)][0]?.[1] || ""), roomsSaid = outright || opts.wet || Math.max(1, roomsNamed(raw, !opts.before)), roomsPainted = outright || opts.painted || roomsSaid;
  // the prep that goes with wet trades, right behind the work that needs it
  if (bundle) {
    for (const b of BUNDLES) {
      const trig = merged.get(b.key);
      if (!trig || (opts.noPrep && (b.key === "sheetrock" || b.key === "popcorn"))) continue;
      b.adds.forEach((add, i) => {
        if ((add === "paint_sf" && (sized || opts.unpainted)) || !byKey.has(add)) return;      // (switched off in Settings: that line is never written)
        const addUnit = byKey.get(add)?.unit;
        // prep measured the same way as the work covers the same amount of it;
        // measured differently (rooms behind square feet), the PO's own room
        // count decides, and one room is the safe default
        const qty = trig.wall !== undefined && addUnit === "SF" ? trig.wall || 1 : addUnit === byKey.get(b.key)?.unit ? trig.qty
          : addUnit === "ROOM" ? (add === "paint_sf" ? roomsPainted : roomsSaid) : 1;
        const had = merged.get(add);
        if (!had) merged.set(add, { key: add, qty, said: false, at: trig.at + (i + 1) / 100 });
        else if (!had.said) had.qty = Math.max(had.qty, qty);
      });
    }
  }

  // any room-priced line the PO didn't count for itself covers the rooms the
  // PO named — "prime and paint the kitchen, bathroom and hallway" is three
  for (const h of merged.values()) if (!h.said && byKey.get(h.key)?.unit === "ROOM") h.qty = h.key === "paint_sf" ? roomsPainted : roomsSaid;

  return [...merged.values()]
    .sort((a, b) => a.at - b.at)
    .map((h) => {
      const p = byKey.get(h.key)!;
      let price = p.price2 !== undefined && coats === 2 ? p.price2 : p.price;
      // Plaster is $6 by the owner's word (the printed sheet's $5 is an old
      // price). Scrape wording still means the repair job and never bills
      // below the wall-repair rate — and a plaster price raised by hand in
      // Settings wins over everything.
      const scraped = (h.scrape || SCRAPED.test(text)) && h.key === "plaster";
      if (scraped) price = Math.max(price, byKey.get("wall_repair")?.price ?? 0);
      // A PO that says scrape is asking for the scraping too, so the line says
      // so. The scrape words may sit in a different sentence than the plaster
      // ("Bathroom to be repaired… / Plaster, 130 SF") — repair talk anywhere
      // on the PO means the old surface comes off first, so the lead reads
      // the whole description, not just the clause the plaster sat in.
      const lead = scraped
        ? `Scrape and ${/^[A-Z][a-z]/.test(p.description) ? p.description[0].toLowerCase() + p.description.slice(1) : p.description}`
        : p.description;
      return { key: h.key, description: lead, qty: h.qty, unit: p.unit, unit_price: price, ...(h.feet ? { feet: h.feet } : {}), ...(h.unsure ? { unsure: true } : {}) };
    });
}

// The wording cleanup RUN_ME.sql applies to the database, for rows the SQL
// has not reached yet: "Wall repair" reads "Scrape and plaster" and the
// "— N coat(s)" tails come off. Papers built from an old job read the new
// way immediately, and a job heals in place the first time it is opened.
export const cleanLineWording = <T extends { description: string }>(items: T[]): { items: T[]; changed: boolean } => {
  let changed = false;
  const out = items.map((it) => {
    let d = it.description === "Wall repair" ? "Scrape and plaster" : it.description;
    d = d.replace(/\s*—\s*[12]\s*coats?\s*$/i, "");
    if (d === it.description) return it;
    changed = true;
    return { ...it, description: d };
  });
  return { items: changed ? out : items, changed };
};

// A PO says its work more than once: the description, the scope, the rows.
// Each is priced on its own and the biggest count per line wins, so a
// description that repeats the rows with a heading in front ("Court ordered
// repairs: paint 3 rooms" over a "Paint 3 rooms" row) never doubles anything.
// Within ONE text the counts still add ("plaster 200 sq ft and 150 sq ft").
//
// On a Fairstead or Boulevard job their own sheet is read first, and what it
// had no line for goes on to the list everybody shares.
export function priceLinesForTexts(texts1: string[], opts1: PriceMatchOpts = {}): PriceLineOut[] {
  const book = opts1.book || FOR_OTHERS, own = !opts1.before && book.some((p) => p.sheet), listed = own ? theirWords(book) : (x: string) => x;
  const all = texts1.map(listed), about = opts1.about?.map(listed), light = about || all, said = opts1.before ? all : all.map((x) => sameDoor(x, light, own)), opts = opts1.before || !about ? opts1 : { ...opts1, about: about.map((x) => sameDoor(x, light, own)) };
  // (what a person types is no PO, but sheet rock that is only painted is a wall there too)
  const aWall = own && book.some(bySheet) ? plainWalls : (x: string): string => x, alone = (opts.alone || []).map(aWall), typed = opts.typed ? [aWall(opts.typed)] : [], texts = alone.length || typed.length ? [...said, ...typed, ...alone] : said;
  const theirs = book.some((p) => p.sheet), sheet: SheetRead = theirs ? readPartnerSheet(texts, book, opts.about, alone.length, typed.length) : { lines: [], rest: opts.before ? texts : texts.map(askedFor), wet: [] };
  // (apart: what a person typed is known, and the PO's own texts are read as if it wasn't there)
  const apart = opts.typed !== undefined, po = said.length, bare = !opts.before && noPaint(texts), poBare = apart && bare ? noPaint(said) : bare;
  const shared = { ...opts, theirs, unpainted: bare, book: book.filter((p) => !p.sheet) };
  const merged = new Map<string, PriceLineOut>(sheet.lines.map((l) => [l.key, l])), inRooms = new Map<string, Map<string, number>>(), each: string[][] = [];
  for (const [i, t] of sheet.rest.entries()) {
    // ("Plaster/Paint" under "paint peeling in bedroom, bathroom and hallway": the primer is in those rooms too)
    const its = [...(sheet.painted?.[i]?.values() || [])].reduce((x, y) => x + y, 0);
    const read = readList(t, { ...shared, unpainted: i < po ? poBare : bare, noPrep: sheet.noPrep?.[i], painted: its, wet: sheet.wet[i] || (theirs && texts.length > 1 && onlyTrades(texts[i]) ? Math.max(...(apart && i < po ? sheet.wet.slice(0, po) : sheet.wet)) : 0) });
    each.push(read.map((l) => l.key));
    for (const l of read) {
      const had = merged.get(l.key), by = inRooms.get(l.key) || new Map<string, number>();
      if (l.unit === "ROOM") { for (const [room, k] of (l.key === "paint_sf" && its ? sheet.painted : sheet.wetIn)?.[i] || []) by.set(i < po ? room : room.replace("somewhere", "typed"), Math.max(by.get(room) || 0, k)); inRooms.set(l.key, by); }
      if (!had) { merged.set(l.key, { ...l }); continue; }
      if (l.feet && l.qty > had.qty) had.feet = l.feet;
      if (l.qty > had.qty) had.unsure = l.unsure;
      // ("paint bedroom" on the PO and "paint bathroom" typed under it are two rooms; the bedroom said twice is one)
      had.qty = Math.max(had.qty, l.qty, [...by].reduce((n, [room, k]) => n + (room === "somewhere" && by.size > 1 ? 0 : k), 0));
      if (/^Scrape and /.test(l.description)) had.description = l.description;
    }
  }
  // "cycle painting (1 bed apt)" and the row "cycle painting" are the one apartment, at its price
  if (texts.length > 1 && [...merged.keys()].some((k) => /^paint_\d/.test(k))) merged.delete("paint_sf");
  // "Replace lobby door hinges" over the row "Replace door hinges" is one set of hinges, the lobby's
  if (!opts.before) for (const [less, more] of TWINS) {
    const x = merged.get(less), y = merged.get(more);
    // (and a person who types the lobby's beside the PO's own hinges means both)
    if (x && y && !each.some((ks) => ks.includes(less) && ks.includes(more)) && (!apart || each.every((ks, i) => i < po || (!ks.includes(less) && !ks.includes(more))))) { y.qty = Math.max(x.qty, y.qty); merged.delete(less); }
  }
  // "Tenant locked out, need door opened" over the row "Door": that row is the door in the sentence, and nobody asked for a new one
  const heard = apart ? said : texts;
  const fixed = theirs && !opts.before && merged.has("door") && !heard.some((x) => DOOR_ALONE.test(x) && /replacement/i.test(x)) ? doorOnlyFixed([...heard, ...(opts.about || [])]) : "";
  if (fixed && !each.slice(heard.length).some((ks) => ks.includes("door")) && (fixed === "repair" || each.slice(0, heard.length).every((ks, i) => !ks.includes("door") || DOOR_ALONE.test(texts[i]) || !readList(noBareDoor(sheet.rest[i]), { ...shared, bundle: false }).some((l) => l.key === "door")))) merged.delete("door");
  // ("HQS repair front door" over the row "Replace front door" is one new door)
  if (merged.has("door") && merged.has("hqs_front_fix") && heard.some((x) => NEW_DOOR.test(x) && A_FRONT_DOOR.test(x)) && heard.every((x, i) => !each[i].includes("hqs_front_fix") || DOOR_ALONE.test(x))) merged.delete("hqs_front_fix");
  // the description's "repair wall 80 sq ft" and the row's "Plaster/Paint" are one plaster job: the words that carry the feet
  const [a, b] = [merged.get("plaster"), merged.get("wall_repair")];
  if ((theirs || (a && b && a.qty > 1 && a.qty === b.qty)) && a && b && texts.length > 1 && !each.slice(said.length).some((ks) => ks.some((k) => ONE_PLASTER.includes(k))) && !sheet.rest.some((t, i) => { const ks = readList(t, { ...shared, bundle: false, wet: sheet.wet[i] }).map((l) => l.key); return ks.includes("plaster") && ks.includes("wall_repair"); })) merged.delete(a.qty > b.qty ? "wall_repair" : "plaster");
  return [...merged.values()];
}
// ("Bedroom door peeling" says nothing about the kitchen's door)
const WHICH: Record<string, string> = { "1st": "1", "2nd": "2", "3rd": "3", "4th": "4", first: "1", second: "2", third: "3", fourth: "4" };
const placesIn = (text: string): { room: string; which: string }[] => [...text.toLowerCase().matchAll(/\b(?:(1st|2nd|3rd|4th|first|second|third|fourth|master|small|big|large|back|rear|left|right|middle)\s+)?(bath|kitchen|bed|living|dining|hall)(?:\s*rooms?|\s*ways?)?(?:\s*#?\s*(\d)\b)?/g)]
  .map((m) => ({ room: m[2], which: m[3] || (m[1] && (WHICH[m[1]] || m[1])) || "" }));
const otherRoom = (a: string, b: string): boolean => { const x = placesIn(a), y = placesIn(b); return x.length > 0 && y.length > 0 && !x.some((r) => y.some((s) => s.room === r.room && (!s.which || !r.which || s.which === r.which))); };
// "Second bedroom 4 walls" typed on a job whose PO names a bedroom and no second one: a room of its own, for a person to price
const BED_OR_BATH = /\b(?:(1st|2nd|3rd|4th|first|second|third|fourth|master|small)\s+)?(bath|bed)\s*rooms?\b(?:\s*#?\s*([1-4])\b(?!\s*(?:x\b|walls?\b|ceilings?\b)))?/gi;
const roomNames = (t: string): string[] => [...t.matchAll(BED_OR_BATH)].map((m) => { const w = m[3] || (m[1] || "").toLowerCase(); return `${m[2].toLowerCase()}|${WHICH[w] || w}`; });
// (so is what a person calls more than that: "2 more bedroom walls", "another bedroom wall")
const aNewRoom = (it: JobLine, about: string[]): boolean => {
  if (it.po) return false;
  if (/\b(?:more|another|additional|extra)\b/i.test(it.description)) return true;
  const names = (x: RegExp): boolean => about.some((t) => x.test(t));
  if (/\bdining/i.test(it.description) && !/\bliving/i.test(it.description) && names(/\bliving|\bl\.?r\b/i) && !names(/\b(?:dining|d\.?r\b)[^.;\n]*\b(?:walls?|ceilings?)\b|\b(?:walls?|ceilings?)\b[^.;\n]*\b(?:dining|d\.?r\b)/i)) return true;
  const on = new Set(about.flatMap(roomNames)), its = roomNames(it.description).filter((x) => !/\|1?$/.test(x));
  return its.some((x) => !on.has(x) && [...on].some((y) => y.split("|")[0] === x.split("|")[0]));
};
// On a Fairstead or Boulevard PO, the work neither list has a line for
export const unpricedWork = (texts: string[], book: PriceItem[]): { what: string; noun: string }[] => {
  if (!book.some((p) => p.sheet)) return [];
  const shared = book.filter((p) => !p.sheet);
  // (a room's own door or its hinges are nobody's apartment door, so they go on in words; the paint on that door is in the paint line)
  const all = texts.map(theirWords(book));
  return (readPartnerSheet(all.map((x) => sameDoor(x, all, true)), book).left || []).filter((x) => readList(x.what, { book: shared, theirs: true, bundle: false }).every((l) => x.trim || (x.held && /^(?:door|hinge_)/.test(l.key))));
};
export const priceLinesFor = (text: string, opts: PriceMatchOpts = {}): PriceLineOut[] => priceLinesForTexts([text], opts);

// which price-list lines a description already stands for — so work a PO
// priced in its own words never gets a second, list-priced copy beside it
export const keysIn = (description: string, book?: PriceItem[], about?: string[]): string[] =>
  priceLinesFor(description, { book, bundle: false, ...(about?.length ? { about } : {}) }).map((l) => l.key);

// Which single line item a description already stands for — used to tell
// whether work is already on a job. Only an unambiguous answer counts: a
// description that reads as two different lines ("move out clean and paint
// touch-up") claims neither, so nothing gets silently swallowed.
export const soleKey = (description: string, book?: PriceItem[], about?: string[]): string | null => {
  const ks = keysIn(description, book, about);
  return ks.length === 1 ? ks[0] : null;
};

// ---- laying the price list over a job's lines ----
// Shared by the phone upload, "Price from list", the re-read, and the email
// intake, so a PO becomes the same lines whichever way it came in.
// (key: the price-list line it is. own: its price is the PO's or a person's, and the list never changes it.
// over: a person typed its words, over this line of the list. counted: a person typed its count.
// po: on a Fairstead or Boulevard job, what the PO said there, so the job always reads the way the PO did, whatever is done to its lines)
export interface JobLine { description: string; qty: number; unit: string; unit_price: number; key?: string; base?: string; own?: boolean; over?: string; counted?: boolean; po?: string }
export const PLACEHOLDER = 1;                       // "$1.00" on a PO means "price me", not a price
export const realPrice = (n: unknown) => Number(n) > PLACEHOLDER;
const WET = ["plaster", "wall_repair", "popcorn", "sheetrock"];
const plain = (d: string) => d.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/s$/, "");
const sameText = (a: string, b: string) => plain(a) === plain(b);
// Which price-list line a job's line is. One the portal wrote remembers its
// own; one typed by hand or read off a PO is the line it matches word for
// word, else the one line its wording (or its wording before a wrapped line
// was added to it) reads as, in light of the PO it is on (about).
// (on a Fairstead or Boulevard job the PO comes before the list's own names: a
// row that says "Floor tiles" under "Replace bathroom floor tiles" is the bathroom's)
const lineKey = (it: JobLine, bk: PriceItem[], about?: Light): string | null => {
  const po = inLightOf(it, about);
  return it.key || (po && bk.some((p) => p.sheet) ? soleKey(it.description, bk, po) : null)
    || bk.find((p) => sameText(p.description, it.description))?.key || soleKey(it.description, bk, po) || (it.base ? soleKey(it.base, bk, typeof about === "function" ? po : about) : null);
};
// "Touch up paint", "Plaster": a trade and no room, typed on the job by a person. The line above it is not where it goes
// ("Replace kitchen faucet" is no kitchen to paint), so it is read by itself, and tells nothing about the PO's own lines
const byItself = (it: JobLine): boolean => !it.key && !it.po && !it.over && noRoomSaid(it.description);
// What a line is read in light of: the PO, or on a job whose lines remember the PO, what lightOn says of that line
type Light = string[] | undefined | ((it: JobLine) => string[] | undefined);
const inLightOf = (it: JobLine, about: Light): string[] | undefined => (typeof about === "function" ? about(it) : byItself(it) ? undefined : about);
// The keys the lines on a job carry, for telling whose job it is: a line under
// Fairstead's and Boulevard's own name counts as theirs, typed or read off a
// letter. (Their own name, at their own price: "Electrician" alone is anybody's word.)
export const jobKeys = (items: { description: string; unit_price: number; key?: string; unit?: string }[], list: PriceItem[]): (string | undefined)[] =>
  // (sheet rock by the sheet is theirs alone, at the price for a sheet)
  items.map((it) => (it.key === "sheetrock" && normUnit(it.unit || "") === "SHEET" && [...list, ...PRICE_BOOK].some((p) => p.key === SHEET_ROCK && same(p.price, Number(it.unit_price))) ? SHEET_ROCK : it.key) || list.find((p) => p.sheet && sameText(p.description, it.description) && (/[,:]/.test(p.description) || same(p.price, Number(it.unit_price))))?.key);
const ROOM_WORK = [...WET, "primer", "paint_sf"];
const BY_THE_WALL = ["plaster", "wall_repair", "primer", "paint_sf"];      // what a wall at one price already has in it

// ---- the lines the portal wrote itself, and what a person made of them ----
// A line is as the portal left it when its price is one the list has had, and
// its count is the one the PO's words gave. A price or a count somebody
// changed, or square feet somebody measured, makes the line theirs.
const ONE_PLASTER = ["plaster", "wall_repair"];
const FORMER: Record<string, number[]> = { plaster: [5], primer: [125] };       // what the list said before
const same = (a: number, b: number): boolean => Math.abs(a - b) < 0.005;
const listPrices = (k: string, bk: PriceItem[]): number[] => [
  ...[bk, PRICE_BOOK].flatMap((b) => b.filter((p) => p.key === k || (k === "plaster" && p.key === "wall_repair")).flatMap((p) => [p.price, p.price2, p.others])), ...(FORMER[k] || []),
].filter((x): x is number => x !== undefined);
const measured = (it: JobLine): boolean => !["EACH", "ROOM", ...(it.key === "sheetrock" ? ["SHEET"] : [])].includes(normUnit(it.unit || "")) && Number(it.qty) > 1;
// sheet rock in square feet, on a job that has it by the sheet: the sheets that takes. One whose count a person has to say is left as it is
const inSheets = (it: JobLine): JobLine => { const k = sheetsOn(it); return k === null || normUnit(it.unit || "") === "SHEET" ? it : { ...it, unit: "SHEET", qty: k }; };
// by the sheet or by the hour, never by the foot: a count that is neither is for a person to say
const byTheHour = (p: { key: string; unit: string } | undefined): boolean => /^(?:fb|hqs)_/.test(p?.key || "") && normUnit(p?.unit || "") === "HOUR";
const unclear = (it: JobLine, p: { key: string; unit: string } | undefined): boolean => {
  const u = normUnit(it.unit || ""), k = Number(it.qty) || 0;
  return bySheet(p) ? sheetsOn(it) === null : byTheHour(p) && k > 1 && u !== "HOUR" && (u !== "EACH" || k > MOST_OF_ONE);
};
const asLeft = (it: JobLine, onJob: JobLine[], was: PriceLineOut[], about: string[], bk: PriceItem[]): boolean => {
  if (!it.key || it.own || it.over || it.counted || measured(it) || !listPrices(it.key, bk).some((x) => same(x, Number(it.unit_price)))) return false;
  const said = was.find((l) => l.key === it.key)?.qty ?? 1, qty = Number(it.qty) || 0;
  // (a row in the PO's own words has the count off the PO, and keeps it. So have walls and rooms: a count that is a person's is marked)
  // (sheet rock from before it went by the sheet stands at 1, however many sheets the PO names. By the sheet, a count that is a person's is marked,
  // and so it is on any job with a wall or a room at the sheet's own price: "Primer" for 1 room beside that room is what the portal put there)
  const marked = onJob.some((x) => isFlat(x.key) && realPrice(x.unit_price));
  return qty === said || isFlat(it.key) || (marked && normUnit(it.unit || "") === "ROOM") || (bySheet(bk.find((p) => p.key === it.key)) && (normUnit(it.unit || "") === "SHEET" || qty === 1)) || (normUnit(it.unit || "") === "EACH" && afterName(it.description, it.key, bk) === null) || (normUnit(it.unit || "") === "ROOM" && [false, true].some((now) => qty === roomsIn(about.join(". "), now))) || (qty < said && onJob.filter((x) => x.key === it.key).length > 1);
};
// the list's own name for a line, now or before, at the start of these words;
// what comes after it ("…(master bedroom)") is a person's, null when the words are not the list's
const afterName = (d: string, k: string, bk: PriceItem[]): string | null => {
  for (const name of [bk, PRICE_BOOK].flatMap((b) => b.filter((p) => p.key === k || (k === "sheetrock" && p.key === SHEET_ROCK)).map((p) => p.description)).sort((a, b) => b.length - a.length)) {
    const m = d.match(new RegExp(`^[^a-z0-9]*(?:scrape\\s+and\\s+)?${(name.match(/[a-z0-9]+/gi) || []).join("[^a-z0-9]*")}s?(?![a-z0-9])`, "i"));
    if (m) return d.slice(m[0].length).trimEnd();
  }
  return null;
};

const wordsOf = (t: string): string[] => ((t || "").toLowerCase().match(/[a-z0-9.]+/g) || []).map((w) => w.replace(/\.+$/, "").replace(/(.{3})s$/, "$1")).filter(Boolean);
// a line of the list that still has the PO's words on it, not the list's name: "Paint bathroom" is the list's "Paint", and
// says a room besides. ("Primer", with whatever comes after it, is never read as a painting order. And after a name nobody
// writes on a PO, "Apartment / basement door, supply & install (master bedroom)", a room is a note somebody added)
const BY_THE_ROOM = ["plaster", "wall_repair", "popcorn", "sheetrock", "paint_sf"];
const poWords = (it: JobLine, bk: PriceItem[], theirs: boolean): boolean => { const more = afterName(it.description, it.key as string, bk); return more === null || (theirs && BY_THE_ROOM.includes(it.key as string) && more.search(ROOM_WORDS) >= 0); };
// words that don't tell one piece of work from another
const SAYS_LITTLE = /^(?:repair|fix|replace|room|bath|bed|living|bathroom|bedroom|kitchen|hall|hallway|work|apartment|apt|unit)$/;
// ---- a line somebody typed on a job whose lines remember the PO ----
// There the PO's own lines are the ones with its words (po), and the portal's stand under the list's own names. Any other
// line is a person's: it is read in light of the PO and of what else was typed, it tells the PO's lines nothing, and the
// button neither takes it off nor puts another in its place, however often it is pressed. (One typed over a line of the
// list, with a price on it, is on the job already, whatever they call it: that one is not read at all.)
const remembers = (items: JobLine[]): boolean => items.some((it) => !!it.po);
const typedIn = (it: JobLine, bk: PriceItem[]): boolean => !it.po && !!it.description.trim() && !isTaxLine(it.description) && (!it.key || (poWords(it, bk, true) && !(it.over && realPrice(it.unit_price))));
interface Typed { typed: string; alone: string[] }        // in one piece as it stands on the job, and each trade with no room by itself
const typedWords = (items: JobLine[], about: string[], bk: PriceItem[]): Typed => {
  const own = items.filter((it) => typedIn(it, bk) || (!!it.po && !!it.over && !it.key));
  // ("Bathroom: door broken", which the portal itself wrote for the PO's "door broken": whose door that is, is still for a person to say)
  const open = own.some((it) => !it.key) ? unpricedWork(about, bk).map((x) => x.what) : [];
  const said = own.filter((it) => it.key || !open.includes(it.description)).map((it) => it.description);
  return { typed: said.filter((d) => !noRoomSaid(d)).join("\n"), alone: said.filter(noRoomSaid) };
};
const lightOn = (about: string[], own: Typed | undefined, bk: PriceItem[]): Light => {
  const beside = own?.typed ? [...about, own.typed] : about;
  return own ? (it) => (!typedIn(it, bk) ? about : noRoomSaid(it.description) ? undefined : beside) : about;
};
// (what tells whose prices the job takes: the PO, and what was typed beside it)
export const saidOnJob = (texts: string[], items: JobLine[], bk: PriceItem[]): string =>
  [...texts, ...(remembers(items) ? items.filter((it) => typedIn(it, bk) && !noRoomSaid(it.description)).map((it) => it.description) : [])].join(". ");

// What "Price from list", and opening a job, read: the PO's words, and the
// words on its lines. A line the portal wrote under the list's own name stays
// out, so "Primer" can never read as a fresh painting order, and so does one a
// person typed over: it is on the job already, whatever they call it.
export const buttonTexts = (description: string, items: JobLine[], bk: PriceItem[], who: JobAbout): string[] => {
  const theirs = onPartnerSheet({ ...who, keys: jobKeys(items, bk) }), lines = items.filter((it) => it.description.trim() && !isTaxLine(it.description));
  // the PO's own words on a line that was priced ("replace the 2 closet doors", at the apartment door's price;
  // "Paint bathroom", which says whose door "Replace door" on the next line is)
  const row = (it: JobLine): boolean => !!it.po || (!!it.key && (theirs || it.key === "door") && !(it.over && realPrice(it.unit_price)) && poWords(it, bk, theirs));
  if (!theirs) {
    // (words the PO has already are not said twice: "Replace 2 doors" over the line "Replace 2 doors" is two)
    const has = new Set(wordsOf(description)), words = (xs: JobLine[]): string[] => xs.map((it) => it.po || it.description);
    return [[description, ...words(lines.filter((it) => !it.key && !wordsOf(it.description).every((w) => has.has(w))))].filter(Boolean).join(". "), words(lines.filter((it) => !!it.key && row(it))).join(". ")].map((x) => (x || "").trim()).filter(Boolean);
  }
  // Theirs in the order they stand on the job. When the lines remember the PO, its rows are all there is to it: they are
  // read the way they were when it came in, and what a person typed beside them is read after them (typedWords)
  const all = (rows: string[]): string[] => [...new Set([description || "", rows.join("\n")].map((x) => x.trim()))].filter(Boolean);
  if (remembers(lines)) return all(lines.flatMap((it) => it.po || []));
  // ("Bathroom: door broken", which the portal itself wrote for the PO's "door broken": whose door that is, is still for a person to say)
  const its = all([]), open = lines.some((it) => !it.key && !realPrice(it.unit_price)) ? unpricedWork(its, bookFor(bk, { ...who, text: its.join(". "), keys: jobKeys(items, bk) })).map((x) => x.what) : [];
  return all(lines.filter((it) => row(it) || (!it.key && !byItself(it) && !open.includes(it.description))).map((it) => it.description));
};

// A job can hold a line the old list wrote for work that reads differently
// now: plaster, primer and paint where Fairstead's and Boulevard's sheet has a
// wall at one price, the apartment door where it was a closet's or a cabinet's.
// The two never sit side by side, or the job is billed twice. "Price from
// list" takes the old one off, but only as the portal left it: a line somebody
// changed stays, and the job goes on being priced its way. Opening a job
// swaps nothing.
// "…door is broken. Jane Doe: 212-555-0100"
const PHONE = "\\(?\\b\\d{3}\\)?[\\s.\\u2010-\\u2015-]*\\d{3}[\\s.\\u2010-\\u2015-]*\\d{4}\\b";
const noPeople = (t: string): string => t.replace(new RegExp(`(?:\\b[A-Z][\\w'.-]*\\s+){1,3}(?:[A-Z][\\w'.-]*)?\\s*[:,#-]*\\s*${PHONE}`, "g"), " ").replace(new RegExp(PHONE, "g"), " ").replace(/\s+/g, " ").replace(/^[\s,:;-]+|[\s,:;-]+$/g, "");
const roomOf = (key: string): string => key.split("_")[1];
// a line of their sheet whose own name read as this one, before that sheet: "Closet door, replace" was the apartment door
const wasRead = (l: { key: string; description: string }, k: string, bk: PriceItem[]): boolean =>
  bk.some((p) => p.key === l.key && p.sheet) && priceLinesForTexts([l.description], { book: bk.filter((p) => !p.sheet), bundle: false, before: true }).some((x) => x.key === k);
const partOf = (key: string): string => key.split("_")[2];        // "wall", "ceiling" or "room"
// Two prices for one thing: the whole room and a part of it, or a wall and that wall's hole. A room's wall and its ceiling are two things
const sameThing = (a: string, b: string): boolean => a !== b && isFlat(a) && isFlat(b) && roomOf(a) === roomOf(b) && (partOf(a) === partOf(b) || partOf(a) === "room" || partOf(b) === "room");
// Every wall is billed, but no job has that many ("120" is its square feet), and a room has one ceiling: those are a person's to price
const tooMany = (key: string, qty: number, bk: PriceItem[]): boolean => {
  const price = (k: string) => bk.find((p) => p.key === k)?.price ?? PRICE_BOOK.find((p) => p.key === k)?.price ?? Infinity;
  return isFlat(key) && (partOf(key) === "wall" ? qty > MOST_OF_ONE : qty > 1 && qty * price(key) > price(`hqs_${roomOf(key)}_room`));
};
// what is priced by the wall or by the room already, on this job
const flatLines = (items: JobLine[], bk: PriceItem[], about?: Light): string[] =>
  items.filter((it) => realPrice(it.unit_price)).map((it) => lineKey(it, bk, about) || "").filter(isFlat);
function makeWay(about: string[], onJob: JobLine[], bk: PriceItem[], opts: { bundle?: boolean; refresh?: boolean; opening?: boolean }, own?: Typed, light: Light = about): { lines: PriceLineOut[]; existing: JobLine[] } {
  const onAJob = !!opts.refresh || !!opts.opening;
  const shared = bk.filter((p) => !p.sheet), theirs = shared.length < bk.length;
  const alone = own ? own.alone : theirs && onAJob ? onJob.filter((it) => it.description.trim() && !isTaxLine(it.description) && byItself(it)).map((it) => it.description) : [];
  const read = (book: PriceItem[], more: PriceMatchOpts = {}) => priceLinesForTexts(about, { book, bundle: opts.bundle ?? true, alone, ...(own ? { typed: own.typed } : {}), ...more });
  const has = (ls: PriceLineOut[], k: string | null) => ls.some((l) => l.key === k);
  // what these words became before Fairstead's and Boulevard's sheet, and the doors inside an apartment, were read apart
  // (the PO's words alone, when it is known which they are)
  const then: PriceMatchOpts = { before: true, ...(own ? { alone: [], typed: "" } : {}) }, was = opts.refresh ? read(shared, then) : [];
  // (it read the rows as one long sentence: "Paint 3 bedrooms Replace closet doors" was three doors)
  const ran = opts.refresh && theirs && about.some((x) => x.includes("\n")) ? priceLinesForTexts(about.map((x) => x.replace(/\s*\n\s*/g, " ")), { book: shared, bundle: opts.bundle ?? true, alone, ...then }) : was;
  const left = (it: JobLine) => !(own && typedIn(it, bk)) && (asLeft(it, onJob, was, about, bk) || (ran !== was && asLeft(it, onJob, ran, about, bk)));
  const itsCount = (it: JobLine): boolean => [was, ran].some((ls) => (ls.find((l) => l.key === it.key)?.qty ?? 1) === Number(it.qty));
  // "HQS Inspection Failure" kept as a line at no price is only a heading
  const work = onJob.filter((it) => realPrice(it.unit_price) || !isHqsHeading(it.description));
  let existing = theirs && opts.refresh && work.length ? work : onJob;
  let lines: PriceLineOut[], anew = new Set<string>();           // the rooms whose one price makes way for their own walls

  // ---- walls, ceilings and rooms ----
  if (!theirs) {
    lines = read(bk);
    // (put on while the job had the wrong partner: at this one's prices those walls are plaster, primer and paint)
    if (opts.refresh && lines.some((l) => BY_THE_WALL.includes(l.key))) existing = existing.filter((it) => !(isFlat(it.key) && !it.own && !it.over && !it.counted && listPrices(it.key as string, bk).some((x) => same(x, Number(it.unit_price)))));
  }
  else {
    // (a line known to be a person's own says nothing about how the PO's are priced)
    const priced = flatLines(existing, bk, light), mine = (it: JobLine): boolean => !!own && typedIn(it, bk), wet = existing.filter((it) => !mine(it) && ROOM_WORK.includes(lineKey(it, bk, light) || ""));
    const swap = !!opts.refresh && wet.every(left), asked1 = (it: JobLine): boolean => !onAJob && !it.key && !realPrice(it.unit_price);
    // (on a PO that is only coming in, its row "Replace sheetrock" has no price yet, and says nothing of how the rest of it is priced.
    // Where no wall and no room has the sheet's price, it is read as it always was: "HQS. Paint walls, ceilings, doors, 3 bedroom apt" is 3 rooms)
    const itsWay = wet.length > 0 && !swap && !priced.length, byTheRoom = itsWay ? bk.filter((p) => !isFlat(p.key)) : bk;
    lines = read(wet.some((it) => !asked1(it)) ? byTheRoom : bk);
    if (itsWay && !lines.some((l) => isFlat(l.key))) lines = read(byTheRoom);
    // (priced a person's way: only what the old list had for it goes beside it, and what was typed asks for)
    const asked = opts.refresh && wet.length && !swap ? existing.filter(mine).flatMap((it) => priceLinesFor(it.description, { book: bk, about: inLightOf(it, light) })) : [];
    if (opts.refresh && wet.length && !swap) lines = lines.filter((l) => !ROOM_WORK.includes(l.key) || has(was, l.key) || has(asked, l.key));
    // (a job priced by the wall already takes no plaster, primer or paint beside it either)
    if (priced.length && (onAJob || !lines.some((l) => l.key === "sheetrock" || l.key === "popcorn"))) lines = lines.filter((l) => !BY_THE_WALL.includes(l.key) || existing.some((it) => it.key === l.key));
    if (lines.some((l) => isFlat(l.key))) {
      // a room already on the job at one of its flat prices isn't billed a second way: the whole room never
      // stands beside its own wall. But where the portal put the room's one price on the job, and the PO names
      // its walls or its ceiling, the button reads that room afresh, and those are what is billed
      const flatOf = (it: JobLine): string => { const k = lineKey(it, bk, light) || ""; return isFlat(k) ? k : ""; };
      // (the whole room was taken off by hand and a part of it typed instead: that part is what is billed, and the room stays off)
      if (own?.typed && opts.refresh) for (const room of new Set(existing.filter((it) => mine(it) && !it.key && !realPrice(it.unit_price)).map(flatOf).filter(Boolean).map(roomOf))) {
        const whole = `hqs_${room}_room`, ofIt = (l: { key: string }): boolean => isFlat(l.key) && roomOf(l.key) === room;
        if (!has(lines, whole) || existing.some((it) => !mine(it) && flatOf(it) && roomOf(flatOf(it)) === room)) continue;
        const parts = priceLinesForTexts([own.typed], { book: bk, bundle: opts.bundle ?? true, about }).filter(ofIt);
        if (parts.length && !has(parts, whole)) lines = [...lines.filter((l) => !ofIt(l)), ...parts];
      }
      const inRoom = (room: string, withPrice: boolean) => existing.filter((it) => realPrice(it.unit_price) === withPrice && flatOf(it) && roomOf(flatOf(it)) === room);
      const afresh = new Set(opts.refresh ? lines.filter((l) => isFlat(l.key)).map((l) => roomOf(l.key)).filter((room) => { const on = inRoom(room, true); return on.length > 0 && on.every(left) && (inRoom(room, false).some((it) => !it.key) || (on.some((it) => partOf(flatOf(it)) === "room") && !has(lines, `hqs_${room}_room`))); }) : []);
      lines = lines.filter((l) => !isFlat(l.key) || priced.includes(l.key) || afresh.has(roomOf(l.key)) || !priced.some((k) => sameThing(k, l.key)));
      anew = afresh;
      const byItsWalls = [...afresh].filter((room) => inRoom(room, true).some((it) => partOf(flatOf(it)) === "room" && !has(lines, flatOf(it))));
      existing = existing.filter((it) => !realPrice(it.unit_price) || !flatOf(it) || !afresh.has(roomOf(flatOf(it))) || has(lines, flatOf(it)));
      // ("Bedroom 1 wall damaged. Bedroom 2 walls and ceiling peeling", put on as a wall and a bedroom: with that bedroom's walls they are 3)
      for (const l of lines) if (isFlat(l.key) && byItsWalls.includes(roomOf(l.key))) {
        const [first, ...more] = existing.filter((it) => realPrice(it.unit_price) && flatOf(it) === l.key), rest = l.qty - more.reduce((n, it) => n + (Number(it.qty) || 0), 0);
        if (first && rest > Number(first.qty)) existing = existing.map((it) => (it === first ? { ...it, qty: rest } : it));
      }
      // ("Paint bedroom. Replace sheetrock in bedroom": the plaster, the primer and the paint the portal once put behind that sheet rock are in the
      // bedroom's price, so what the PO reads as now is all there is of them)
      const behindRock = swap && priced.length > 0 && ["sheetrock", "popcorn"].some((k) => has(lines, k) && wet.some((it) => it.key === k) && (k === "popcorn" || wet.some((it) => ONE_PLASTER.includes(it.key || "")))) && ["primer", "paint_sf"].every((k) => wet.some((it) => it.key === k));
      existing = existing.filter((it) => {
        // (typed, measured or priced by a person: they stay. So does "Primer" where the PO is priced by the wall already, or never asked for it)
        if (wet.includes(it)) return has(lines, asked1(it) ? lineKey(it, bk, light) : it.key || null) || (onAJob && !swap) || (!!own && !behindRock && (priced.length > 0 || !has(was, it.key || null)));
        // (what a person typed stays on the job, at no price of its own when the room has its price)
        if (mine(it)) return true;
        // "bathroom wall" and "bathroom ceiling" typed in with no price, and the two together are the whole bathroom's line
        const k = opts.refresh && !it.key && !realPrice(it.unit_price) && !measured(it) ? lineKey(it, bk, light) : null;
        // (the whole bathroom has its price on the job already: what is typed under it stays, at none of its own)
        return !k || !isFlat(k) || has(lines, k) || !lines.some((l) => l.key === `hqs_${roomOf(k)}_room`) || priced.includes(`hqs_${roomOf(k)}_room`);
      });
      // ("Bedroom 4 walls" and "Replace sheetrock in bathroom" were primer and paint in two rooms: with those walls at their own price it is the one)
      if (swap && (!priced.length || behindRock)) existing = existing.map((it) => {
        const l = wet.includes(it) && normUnit(it.unit || "") === "ROOM" ? lines.find((x) => x.key === it.key) : undefined;
        return l && l.qty < Number(it.qty) && existing.filter((x) => x.key === it.key).length === 1 ? { ...it, qty: l.qty } : it;
      });
    }
  }

  // ---- so does the price for mold: what the old list wrote for it makes way, and beside what a person made of it the mold waits ----
  const mold = lines.find((l) => l.key === "fb_mold" && !existing.some((it) => it.key === l.key)), forMold = existing.filter((it) => ROOM_WORK.includes(it.key || "") && realPrice(it.unit_price) && !lines.some((l) => l.key === it.key));
  if (opts.refresh && mold && forMold.length) {
    if (forMold.every(left)) existing = existing.filter((it) => !forMold.includes(it)); else lines = lines.filter((l) => l !== mold);
  }

  // ---- an apartment's price covers its painting ----
  // the primer and paint by the room that the portal wrote go; priced by a person, they are the painting
  const sized = (l: PriceLineOut) => /^paint_\d/.test(l.key);
  if (lines.some(sized)) {
    const byRoom = existing.filter((it) => ["primer", "paint_sf"].includes(lineKey(it, bk, light) || "") && realPrice(it.unit_price));
    if (byRoom.some((it) => lineKey(it, bk, light) === "paint_sf")) {
      if (opts.refresh && byRoom.every(left)) existing = existing.filter((it) => !byRoom.includes(it) || has(lines, it.key || null));
      // ("Touch up paint, $120" typed beside the apartment's price is work of its own, and that price stays)
      else if (!existing.some((it) => /^paint_\d/.test(it.key || "") && realPrice(it.unit_price))) lines = lines.filter((l) => !sized(l));
    }
  }
  if (existing.some((it) => /^paint_\d/.test(it.key || "") && realPrice(it.unit_price))) lines = lines.filter((l) => l.key !== "paint_sf");
  if (!opts.refresh) return { lines, existing };

  // "Plaster" and "Scrape and plaster" are one plaster job: the line of it the portal added itself goes, the PO's own words stay
  const once = ONE_PLASTER.filter((k) => has(lines, k)), both = existing.filter((it) => ONE_PLASTER.includes(it.key || ""));
  if (once.length === 1 && ONE_PLASTER.every((k) => both.some((it) => it.key === k)) && both.every(left)) {
    const extra = both.filter((it) => afterName(it.description, it.key || "", bk) === ""), go = extra.length < both.length ? extra : extra.slice(1);
    existing = existing.filter((it) => !go.includes(it)).map((it) => (both.includes(it) ? { ...it, key: once[0] } : it));
  }

  // ---- everything else the old list wrote ----
  let missing = false;
  // (the old list wrote sheet rock in square feet: sheets that the PO doesn't ask for were typed by a person, and stay with the plaster and paint they brought)
  const typedRock = bk.some(bySheet) && !has(lines, "sheetrock") && existing.some((it) => it.key === "sheetrock" && normUnit(it.unit || "") === "SHEET" && realPrice(it.unit_price));
  for (const k of [...new Set(existing.map((it) => it.key || ""))]) {
    if (typedRock && ROOM_WORK.includes(k)) continue;
    const now = lines.find((l) => l.key === k), mine = existing.filter((it) => it.key === k);
    // (a row that kept the PO's words was priced by itself: "Replace hallway closet door", over an electric strike, was the apartment door)
    const alone = (d: string): boolean => /^(?:door$|hinge_)/.test(k) && about.some((x) => x.includes(d)) && afterName(d, k, bk) === null && priceLinesForTexts([d], { book: shared, bundle: false, before: true }).some((l) => l.key === k);
    if (!has(was, k) && !has(ran, k) && !mine.some((it) => alone(it.po || it.description))) continue;      // not off the PO's words: a person asked for it
    if (now) {
      // "Door replacement" and "Front door replacement" under "Bedroom door is broken": the first is the bedroom's now
      const other = (it: JobLine): string | null => (mine.length > 1 && left(it) && afterName(it.description, k, bk) === null ? soleKey(it.description, bk, about) : null);
      existing = existing.map((it) => { const o = mine.includes(it) ? other(it) : null; if (!o || o === k || !has(lines, o)) return it; const { key: _k, ...words } = it; void _k; return { ...words, qty: 1, unit_price: 0 }; });
      // "2 closet doors and 1 apartment door" was three apartment doors: a count nobody touched comes down to the one
      // (on a job that remembers the PO the count came in right, and a line taken off beside it changes nothing about it)
      if (!own && mine.length === 1 && now.qty < Number(mine[0].qty) && left(mine[0]) && (itsCount(mine[0]) || normUnit(mine[0].unit || "") === "ROOM")) existing = existing.map((it) => (it === mine[0] ? { ...it, qty: now.qty } : it));
      continue;
    }
    if (k.startsWith("paint_") && lines.some(sized)) continue;
    // "Plaster" and "Scrape and plaster" are one plaster job: a second line of it the portal added itself goes, the PO's own words stay
    if (ONE_PLASTER.includes(k) && ONE_PLASTER.some((x) => existing.some((it) => it.key === x && x !== k))) {
      existing = existing.filter((it) => !mine.includes(it) || !left(it) || afterName(it.description, k, bk) !== "");
      continue;
    }
    // the new lines for the same work: their own names read as this one, the old way
    const instead = lines.filter((l) => wasRead(l, k, bk));
    // (the new lines are on the job already, at their price: what is left under the old name is work of its own)
    // (a door the PO never asked for, still at the price from before their list came in, goes all the same)
    if (instead.length && !(k === "door" && theirs && mine.every((it) => left(it) && !bk.some((p) => p.key === k && same(p.price, Number(it.unit_price))))) && instead.every((l) => existing.some((o) => o.key === l.key && !mine.includes(o) && realPrice(o.unit_price)))) continue;
    // (…but never the walls of a room whose own price just made way for them)
    if (!mine.every(left)) { lines = lines.filter((l) => !instead.includes(l) || (isFlat(l.key) && anew.has(roomOf(l.key)))); continue; }
    existing = existing.flatMap((it) => {
      if (!mine.includes(it)) return [it];
      const tail = afterName(it.description, k, bk);
      if (tail === null) {
        // the PO's own words stay on the job, to take their own price; words that ask for two things already have their lines
        // (and so do words the portal has under its own name on the next line)
        const ks = keysIn(it.description, bk, about).map((x) => twinOf(x, lines)), onIts = (x: string) => existing.some((o) => o !== it && o.key === x && realPrice(o.unit_price));
        if (ks.length && ks.every((x) => has(lines, x) && (ks.length > 1 || onIts(x)))) return [];
        const { key: _k, ...words } = it; void _k;
        return [{ ...words, qty: itsCount(it) ? 1 : it.qty, unit_price: 0 }];
      }
      if (tail && instead.length === 1) lines = lines.map((l) => (l.key === instead[0].key ? { ...l, description: `${l.description}${tail}` } : l));
      if (!instead.length) missing = true;
      return [];
    });
  }
  // the line went, and nothing on the job says any more what the work is: the PO's words for it, never the tenant's name or phone
  if (missing && about[0] && !existing.some((it) => !realPrice(it.unit_price)) && lines.every((l) => has(was, l.key))) {
    const open = unpricedWork(about, bk).map((x) => x.what), words = open.length || existing.length || lines.length ? open : [noPeople(about[0]).slice(0, 300)];
    existing = [...existing, ...(open.length || theirs ? words : [noPeople(about[0]).slice(0, 300)]).filter(Boolean).map((d) => ({ description: d, qty: 1, unit: normUnit(unitFor(d)), unit_price: 0 }))];
  }
  return { lines, existing };
}

// "Front door broken" on one row and "Replace front door" on the next are one
// door. The row that asks for it has the price, as long as the rows that ask
// come to all the PO is counted for; the other one only says what is wrong.
const saidAgain = (rows: JobLine[], lines: PriceLineOut[], bk: PriceItem[], said: string[], light: Light): JobLine[] => {
  const seen = (it: JobLine): string[] | undefined => (typeof light === "function" ? light(it) : said);
  // (a row that stands under the list's own name by now still says what the PO said)
  const words = (it: JobLine): string => (it.po && it.key && !it.over && afterName(it.description, it.key, bk) !== null ? it.po.split("\n").find(asksForWork) || it.description : it.description);
  const asks = rows.filter((it) => !isTaxLine(it.description) && asksForWork(words(it))).flatMap((it) => {
    const d = words(it), about = seen(it), ks = keysIn(d, bk, about).map((k) => twinOf(k, lines)), n = priceLinesFor(d, { book: bk, bundle: false, about })[0]?.qty || 1;
    return ks.length === 1 && normUnit(lines.find((l) => l.key === ks[0])?.unit || "") === "EACH" ? [{ d, k: ks[0], n: Math.max(Number(it.qty) || 1, n) }] : [];
  });
  const on = (k: string): number => lines.find((l) => l.key === k)?.qty || 0, asksFor = (k: string): number => asks.filter((x) => x.k === k).reduce((s, x) => s + x.n, 0);
  return !asks.length ? [] : rows.filter((it) => {
    if (it.key || realPrice(it.unit_price) || Number(it.qty) > 1 || isTaxLine(it.description)) return false;
    const mine = keysIn(it.description, bk, seen(it));
    // ("2 closet doors broken" over "Replace door": the row with the count has them both, so here the other one says it again)
    if (asksForWork(it.description)) return mine.length === 1 && asksFor(mine[0]) < on(mine[0]) && rows.some((o) => !o.key && !realPrice(o.unit_price) && !asksForWork(o.description) && !isTaxLine(o.description) && saysNoMore(it.description, o.description)
      && keysIn(o.description, bk, seen(o)).join() === mine[0] && Math.max(Number(o.qty) || 1, priceLinesFor(o.description, { book: bk, bundle: false, about: seen(o) })[0]?.qty || 1) >= on(mine[0]));
    // ("Cabinet drawers broken" over "Replace kitchen cabinet": the new one has its drawers)
    // ("Sparks from kitchen outlet" over "Replace outlet cover in kitchen": nobody has fixed the sparks)
    // ("Closet door broken" over "Replace door": that door is the closet's, though its row doesn't say so)
    const asked = (a: { d: string; k: string }): string => (mine[0] === a.k && isInsideDoor(a.k) ? `${a.d} (${bk.find((p) => p.key === a.k)?.description || ""})` : a.d);
    return mine.length < 2 && asks.some((a) => (mine.length ? sameWork(mine[0], a.k) : !onlyAPart(it.description, a.d)) && saysNoMore(a.k === "fb_cabinet" ? cabinetOnly(it.description) : it.description, asked(a))
      && asksFor(a.k) >= on(a.k));
  });
};

// The work a person typed other words over is off the job by their hand: it never comes back
// beside what they made of its line ("Replace bathroom faucet", over the PO's kitchen faucet)
const notTypedOver = (lines: PriceLineOut[], onJob: JobLine[], bk: PriceItem[], about: Light): PriceLineOut[] => {
  const gone = onJob.filter((it) => it.over && it.over !== it.key).map((it) => it.over as string);
  if (!gone.length) return lines;
  const here = new Set(onJob.map((it) => lineKey(it, bk, about)));
  return lines.filter((l) => here.has(l.key) || !gone.some((k) => l.key === k || (ONE_PLASTER.includes(k) && ONE_PLASTER.includes(l.key)) || (!lines.some((x) => x.key === k) && wasRead(l, k, bk))));
};
// a line typed over to be another of the list's, and one whose price box was cleared, take that line's price, though the PO never says it
const byItsKey = (it: JobLine, lines: PriceLineOut[], bk: PriceItem[], opts: { refresh?: boolean }): JobLine => {
  if (!it.key || !it.over || it.own || lines.some((l) => l.key === it.key) || (realPrice(it.unit_price) && !(opts.refresh && it.key !== it.over))) return it;
  const l = priceLinesFor(it.description, { book: bk, bundle: false }).find((x) => x.key === it.key) || bk.find((p) => p.key === it.key), price = l ? ("unit_price" in l ? l.unit_price : l.price) : 0;
  // ("Electrician" typed over a door before it went by the hour: 1 of them is 1 hour)
  const as = l && bySheet(l) ? inSheets(it) : l && byTheHour(l) && normUnit(it.unit || "") === "EACH" && Number(it.qty) <= MOST_OF_ONE ? { ...it, unit: "HOUR" } : it;
  return price && normUnit(l?.unit || "") === normUnit(as.unit || "") && !(oneEach(as.unit) && Number(as.qty) > MOST_OF_ONE) ? { ...as, unit_price: price } : it;
};

export function mergePricedLines(text: string | string[], onJob: JobLine[], bk: PriceItem[],
  opts: { bundle?: boolean; refresh?: boolean; opening?: boolean; fillOnly?: boolean; prepOnly?: boolean } = {}): JobLine[] {
  const about = Array.isArray(text) ? text : [text], onAJob = !!opts.refresh || !!opts.opening;
  const own = onAJob && bk.some((p) => p.sheet) && remembers(onJob) ? typedWords(onJob, about, bk) : undefined, light = lightOn(about, own, bk), seen = (it: JobLine): string[] | undefined => (typeof light === "function" ? light(it) : about);
  const way = makeWay(about, onJob, bk, opts, own, light), lines = notTypedOver(way.lines, way.existing, bk, light), again = saidAgain(way.existing, lines, bk, about, light);
  // (off a PO that row goes; on a job it is somebody's line, so it stays, at no price)
  const existing = onAJob ? way.existing : way.existing.filter((it) => !again.includes(it));
  if (lines.length === 0) return onAJob ? existing.map((it) => byItsKey(it, lines, bk, opts)) : existing;
  // on a PO that priced its own rows, the work a priced row NAMES is paid for
  // in that row: "bedroom wall scrape plaster paint $800" already has its
  // painting (and the primer under it), so no prep goes beside it
  const paidFor = new Set<string>();
  let allIn = false;
  if (opts.fillOnly) {
    for (const it of existing) {
      if (!realPrice(it.unit_price) || isTaxLine(it.description)) continue;
      const ks = keysIn(it.description, bk);
      ks.forEach((k) => paidFor.add(k));
      if (ks.includes("paint_sf") && ks.some((k) => WET.includes(k))) allIn = true;
    }
  }
  // what each line already on the job stands for. A line the portal wrote
  // remembers its own price-list line; one typed by hand or read off a PO is
  // matched only when it reads as exactly one line and nothing else, so
  // nothing gets silently swallowed or doubled.
  // On a job already here, a line a person priced bills everything it names
  // ("scrape, plaster and paint the ceiling, $650"), and a bare name is the
  // part itself ("Smoke detector, $333"): none of it goes on a second time.
  const ofSheet = (k: string): boolean => bk.some((p) => p.key === k && p.sheet), theirs = bk.some((p) => p.sheet);
  const standsFor = (it: JobLine): string[] => {
    const its = lineKey(it, bk, light), here = (x: string) => lines.some((l) => l.key === x);
    let k = its && !it.key && ofSheet(its) && !here(its) ? lines.find((l) => ofSheet(l.key) && kinOf(l.key) === kinOf(its))?.key || its : its;
    // "Kitchen cabinet" under "kitchen cabinet doors broken" is that door, "Door hinges" under the lobby's the lobby's
    if (k && !it.key && !here(k)) k = k === "fb_cabinet" ? lines.find((l) => /^hqs_kitchen_cabinet_/.test(l.key))?.key || k : twinOf(k, lines);
    // ("Replace 2 doors", a bathroom's by the row above it, on a PO that comes to the apartment's: the one line is this row's)
    if (k && !it.key && !here(k) && isInsideDoor(k) && here("door") && soleKey(it.description, bk) === "door"
      // ("Front door broken" is that door already: whose "Replace broken door" is, is for a person to say)
      && !existing.some((o) => o !== it && !again.includes(o) && lineKey(o, bk, light) === "door")) k = "door";
    // "Smoke detector", "Bathroom faucet": a row that names the part and no more is the line the PO has for it
    if (!k && !it.key && theirs && !realPrice(it.unit_price) && it.description.length < 60 && onlyNames(it.description)) {
      const named = [...new Set(["Replace #", "# broken", "# leaking", "# peeling", "# missing"].flatMap((x) => keysIn(x.replace("#", it.description), bk, seen(it))))].filter(here);
      if (named.length === 1) k = named[0];
    }
    if (!onAJob || it.key || !realPrice(it.unit_price)) return k ? [k] : [];
    const po = inLightOf(it, light), ks = new Set([...(k ? [k] : []), ...keysIn(it.description, bk, po)]);
    if (!ks.size) for (const d of [`Replace ${it.description}`, `${it.description} broken`, `${it.description} leaking`, `${it.description} peeling`]) keysIn(d, bk, po).forEach((x) => ks.add(x));
    if (ONE_PLASTER.some((k) => ks.has(k))) ONE_PLASTER.forEach((k) => ks.add(k));
    return [...ks];
  };
  const rowsOf = new Map<string, number[]>();     // the lines on the job for each of the list's
  // (plaster on the job is plaster, "Plaster" or "Scrape and plaster": the other one never goes beside it)
  const plastered = onAJob && existing.some((it) => ONE_PLASTER.includes(it.key || "") && realPrice(it.unit_price));
  // (a row of the PO's that waits for a person takes no price because of what was typed beside it)
  const poAlone = own && (own.typed || own.alone.length) && existing.some((it) => !!it.po && !it.key && !realPrice(it.unit_price)) ? priceLinesForTexts(about, { book: bk, bundle: opts.bundle ?? true }).map((l) => l.key) : undefined;
  existing.forEach((it, i) => {
    if (isTaxLine(it.description) || again.includes(it)) return; // paperwork: covers no work
    for (const k of standsFor(it)) if (!poAlone || !it.po || it.key || realPrice(it.unit_price) || poAlone.includes(k)) rowsOf.set(k, [...(rowsOf.get(k) || []), i]);
  });
  // (…and the row that says it the other way is that same line)
  for (const [x, y] of [ONE_PLASTER, [...ONE_PLASTER].reverse()]) if (!onAJob && lines.some((l) => l.key === x) && !lines.some((l) => l.key === y) && !rowsOf.has(x) && rowsOf.has(y)) rowsOf.set(x, rowsOf.get(y) || []);
  const out: JobLine[] = [...existing], gone = new Set<number>();
  // (the rooms whose one price made way for their walls just now)
  const byItsWalls = onAJob ? onJob.filter((it) => isFlat(it.key) && realPrice(it.unit_price) && !existing.some((x) => x.key === it.key)).map((it) => roomOf(it.key as string)) : [];
  // (and the portal's plaster, primer or paint, gone or fewer just now: the walls they stood for come on in their place)
  const madeWay = onAJob && onJob.some((it) => ROOM_WORK.includes(it.key || "") && realPrice(it.unit_price) && !existing.some((x) => x.key === it.key && Number(x.qty) >= Number(it.qty)));
  const hasPrice = existing.some((it) => realPrice(it.unit_price) && !isTaxLine(it.description));
  let wetNow = false;                             // plaster typed in with no price, and priced just now
  for (const l of lines) {
    const rows = rowsOf.get(l.key) || [], isPrep = l.key === "primer" || l.key === "paint_sf";
    if (!rows.length) {
      // A PO that priced its own table is the agreement — nothing new goes
      // beside it, EXCEPT the prep a wet trade always carries: plaster is
      // never billed without its primer and paint.
      if (opts.fillOnly && !(opts.prepOnly && isPrep)) continue;
      if (opts.fillOnly && isPrep && (allIn || paidFor.has(l.key))) continue;
      // a job already here, only being opened: nothing goes beside a price
      // that is on it, but the primer and paint for plaster typed in since.
      // Fairstead's and Boulevard's own lines come by the button alone
      if (opts.opening && (ofSheet(l.key) || (hasPrice && !(isPrep && wetNow)))) continue;
      if (plastered && ONE_PLASTER.includes(l.key)) continue;
      // ("Replace closet door", priced as the living room's, once the line that named the living room is off the job: the same door)
      // (by the PO's words for it, which stay the same when the line takes the list's name. The walls of a room whose price made way for them
      // come, wherever the words for them stand. So do those the portal's plaster, primer and paint stood for: "bedroom 4 walls" beside the
      // line's own row, "Replace sheetrock", is not what that line is. A wall or a ceiling somebody took off stays off, like any other line)
      const its = (it: JobLine): string[] => (it.po || it.description).split("\n").flatMap((d) => { const ks = keysIn(d, bk, seen(it)); return ks.length < 2 || ks.every((k) => isFlat(k) && roomOf(k) === roomOf(ks[0])) ? ks : []; });
      if (onAJob && !(isFlat(l.key) && byItsWalls.includes(roomOf(l.key))) && existing.some((it) => { if (!it.key || it.key === l.key || !realPrice(it.unit_price)) return false; const ks = its(it); return ks.includes(l.key) && !(isFlat(l.key) && madeWay && ks.includes(it.key)); })) continue;
      out.push({ description: l.description, qty: l.qty, unit: l.unit, unit_price: l.unit_price, key: l.key });
      rowsOf.set(l.key, [out.length - 1]);
      continue;
    }
    // a line that says nothing but the trade's own name follows the list's
    // wording — that is how "Plaster" picks up its "Scrape and" on a repair
    // job. A PO's own sentence matches neither name and keeps its words.
    // (on Fairstead's and Boulevard's own lines the PO's words say which
    // bedroom, so they stay even on a line the portal priced)
    const names = [bk, PRICE_BOOK].map((b) => b.find((p) => p.key === l.key)?.description || "");
    // (and what a person typed stays as they typed it)
    const takesName = (it: JobLine): boolean => (!!it.key && !it.over && !ofSheet(l.key) && !(own && typedIn(it, bk))) || [l.description, ...names].some((d) => sameText(it.description, d));
    // One price for the whole building, however many rows, floors or halls name it: only another building is another price.
    // A count or a price that is a person's, or the PO's own, stays. A row there is no price left for goes (what it said is
    // remembered with the line that stays), but on a job a line at no price is somebody's, and is left for them
    if (byTheBuilding(l.key)) {
      const kept = (it: JobLine): boolean => realPrice(it.unit_price) && (!opts.refresh || !it.key || !!it.own || !!it.counted);
      const says = (it: JobLine): number => priceLinesFor(it.po && it.key ? it.po : it.description, { book: bk, bundle: false, about: inLightOf(it, light) }).find((x) => x.key === l.key)?.qty || 1;
      const count = (at: number[]): number => at.reduce((n, i) => n + (Number(out[i].qty) || 0), 0);
      // (a building a person typed on a line of its own is another one: the portal's own line stays beside it, with no more
      // than it has, and a line at no price waits for a person)
      const typed = opts.refresh ? count(rows.filter((i) => !out[i].key && realPrice(out[i].unit_price))) : 0;
      const has = (i: number): number => (typed && realPrice(out[i].unit_price) ? Math.min(says(out[i]), Math.max(1, Number(out[i].qty) || 1)) : says(out[i]));
      const free = rows.filter((i) => !kept(out[i]) && !(opts.opening && Number(out[i].qty) > 1)).map((i) => ({ i, n: has(i), on: realPrice(out[i].unit_price) ? 1 : 0 })).sort((a, b) => b.on - a.on || b.n - a.n || a.i - b.i);
      let left = l.qty - count(rows.filter((i) => kept(out[i]))) + typed;
      const takes = free.filter((x) => (left - (x.on ? 0 : typed) >= x.n ? ((left -= x.n), true) : false)), spare = free.filter((x) => !takes.includes(x));
      if (takes.length) takes[0].n += Math.max(0, left - typed);
      for (const { i } of spare) if (!onAJob || realPrice(out[i].unit_price)) gone.add(i);
      for (const { i, n } of takes) {
        const it = out[i], all = takesName(it) || (gone.size > 0 && spare.some((x) => gone.has(x.i)) && (!onAJob || (!!it.key && !it.over)));
        out[i] = { ...it, ...(all && onAJob && it.key && !it.po && poWords(it, bk, theirs) ? { po: it.description } : {}), description: all ? l.description : it.description, unit: l.unit, unit_price: l.unit_price, qty: n, key: l.key };
      }
      if (opts.refresh) for (const i of rows) if (kept(out[i]) && out[i].key && !out[i].own) out[i] = { ...out[i], unit_price: l.unit_price };
      continue;
    }
    const unit = normUnit(l.unit), hourly = ofSheet(l.key) && unit === "HOUR", sheets = bySheet(l), neither = (it: JobLine): boolean => unclear(it, l);
    // (a line from before the sheets and the hours counted stands at 1, and the PO says "4 sheets" or "3 hours": as many as it says)
    // (beside one that a person typed and that has no price, the portal's one line is still all that the PO says)
    const saysOf = (it: JobLine): PriceLineOut | undefined => (rows.length === 1 ? l : priceLinesFor(it.po || it.description, { book: bk, bundle: false, about: inLightOf(it, light) }).find((x) => x.key === l.key));
    const alone1 = !!own && rows.length > 1 && rows.filter((i) => realPrice(out[i].unit_price)).length === 1 && rows.every((i) => realPrice(out[i].unit_price) || typedIn(out[i], bk));
    const itsPo = alone1 ? priceLinesForTexts(about, { book: bk, bundle: false }).find((x) => x.key === l.key) : undefined;
    const asSaid = (it: JobLine): number => (itsPo || saysOf(it))?.qty || 1;
    const from1 = (it: JobLine, old: string): boolean => !!opts.refresh && !!it.key && !it.own && !it.counted && realPrice(it.unit_price) && Number(it.qty) === 1 && normUnit(it.unit || "") === old;
    // (one a person put to 0 stays at 0)
    if (sheets) for (const i of rows) if (!(Number(out[i].qty) > 0)) out[i] = opts.refresh && out[i].key && !out[i].own ? { ...out[i], unit: l.unit } : out[i];
      else if (!realPrice(out[i].unit_price) || (opts.refresh && out[i].key && !out[i].own)) out[i] = from1(out[i], "SF") && !(itsPo || saysOf(out[i]))?.feet ? { ...inSheets(out[i]), qty: asSaid(out[i]) } : inSheets(out[i]);
    const priced = rows.filter((i) => realPrice(out[i].unit_price)), open = rows.filter((i) => !priced.includes(i));
    // a line the portal put there follows the list; a price the PO stated
    // stays the PO's, because that one is the agreement: re-pricing only
    // touches lines the portal itself wrote, and only their wording and price
    for (const i of priced) {
      const it = out[i];
      // (what the PO said there is remembered: the next time the button is pressed it reads the same job)
      if (opts.refresh && it.key && !it.own) {
        if (neither(it)) continue;
        // (their sheet rock on a job that is another partner's now goes back to square feet: the PO's, or 1 until it is measured)
        // (sheets at that partner's own price are somebody's count, and stay)
        const inFeet = l.key === "sheetrock" && unit === "SF" && normUnit(it.unit || "") === "SHEET" && !it.over && !listPrices(l.key, bk).some((x) => same(x, Number(it.unit_price)));
        out[i] = { ...it, ...(takesName(it) && !it.po && poWords(it, bk, theirs) ? { po: it.description } : {}), description: takesName(it) ? l.description : it.description, unit_price: l.unit_price, ...(hourly ? { unit: l.unit, qty: from1(it, "EACH") ? asSaid(it) : it.qty } : inFeet ? { unit: l.unit, qty: l.qty } : {}) };
      }
      // a hand-typed "Plaster" that someone also priced by hand still takes
      // the list's wording ("Scrape and plaster") — the typed price stays
      // ("Sheet rock, per sheet" is no name for 60 square feet)
      else if (opts.refresh && !it.key && takesName(it)) out[i] = { ...it, description: sheets && normUnit(it.unit || "") !== "SHEET" ? it.description : l.description, key: l.key, ...(same(Number(it.unit_price), l.unit_price) ? {} : { own: true }) };
    }
    // The first line with no price takes the list's. With a price for this
    // work on the job already, one with no price is only the PO saying it
    // again, unless the PO asks for more of them than are priced, or somebody
    // put a count of its own on it.
    let more = ofSheet(l.key) && priced.length ? l.qty - priced.reduce((s, i) => s + (Number(out[i].qty) || 0), 0) : 0;
    let walls = more;                              // (how many more of a room's walls there are than the job has by now)
    // (hours are no rows: beside an electrician who has a price, a line with hours of its own, or one for another room, is more of them. A remark about that one is not)
    // (and beside the 1 that is only the portal's guess they may be all the hours there are, so that is for a person to say)
    const hoursKnown = hourly && (priced.some((i) => Number(out[i].qty) > 1 || !!out[i].counted || !!out[i].own || !out[i].key) || about.some((t) => ONE_HOUR.test(t)));
    const moreHours = (it: JobLine): boolean => (Number(it.qty) > 1 && hoursKnown) || (placesIn(it.description).length > 0 && priced.every((i) => otherRoom(out[i].po || out[i].description, it.description)));
    const itsOwn = (row: JobLine): boolean => Number(row.qty) > 1 || (theirs && !!row.counted && Number(row.qty) > 0);      // (on their jobs a 1 that a person typed is their count)
    const many = (row: JobLine): number => (itsOwn(row) ? Number(row.qty) : priceLinesFor(row.description, { book: bk, bundle: false, about: inLightOf(row, light) }).find((x) => x.key === l.key)?.qty || 1);
    // ("Plaster" typed beside the "Scrape and plaster" that is on the job says it again, until it has feet of its own)
    if (plastered && ONE_PLASTER.includes(l.key) && !priced.length && open.every((i) => !out[i].key && Number(out[i].qty) <= 1)) continue;
    const fill = !priced.length ? open.slice(0, 1) : open.filter((i) => (isFlat(l.key) && onAJob && aNewRoom(out[i], about) ? false : hourly && onAJob ? moreHours(out[i]) : Number(out[i].qty) > 1 && i < priced[0] ? true : more >= 1 ? ((more -= many(out[i])), true) : false));
    // (square feet, or a count no job has, typed on a job for something with one
    // price for the piece or the room: it waits for a person)
    const feet = (it: JobLine): boolean => onAJob && oneEach(l.unit) && Number(it.qty) > 1 && (measured(it) || Number(it.qty) > MOST_OF_ONE);
    for (const at of fill) {
      const it = out[at];
      if (feet(it) || (neither(it) && (onAJob || !hourly))) continue;
      // (more hours than a day has, typed on a line of its own: opening the job never bills them, a person who presses the button does)
      if (opts.opening && hourly && Number(it.qty) > MOST_OF_ONE) continue;
      // (a door the PO asks for that was left without a price when it came in waits for a person: opening the job never makes it the apartment's)
      if (opts.opening && l.key === "door" && it.po) continue;
      if (WET.includes(l.key)) wetNow = true;
      // a wall at one flat price never multiplies the square feet someone
      // measured: that line waits for a person
      if (isFlat(l.key)) {
        // ("Bedroom 4 walls" beside the 2 that are on the job: 4 in all, not 6)
        const count = itsOwn(it) ? Number(it.qty) : priced.length ? Math.min(many(it), Math.max(1, walls)) : l.qty;
        walls -= count;
        // (a line just typed has the unit the page gave it, "SF" for the word "wall": only a count of its own can be square feet)
        if (count !== l.qty && ((itsOwn(it) && normUnit(it.unit || "") !== "EACH") || tooMany(l.key, count, bk))) continue;
        out[at] = { ...it, description: takesName(it) ? l.description : it.description, unit: l.unit, unit_price: l.unit_price, qty: count, key: l.key };
        continue;
      }
      // …and the same for anything of theirs with one price for the job: 60 square
      // feet of bathroom tiles is one bathroom, never sixty. A PO's row becomes
      // that one; a line somebody typed the feet on waits for them
      if (ofSheet(l.key) && ((unit === "EACH" && measured(it)) || neither(it))) {
        if (!onAJob) out[at] = { ...it, unit: l.unit, unit_price: l.unit_price, qty: l.qty, key: l.key };
        continue;
      }
      let qty = itsOwn(it) ? it.qty : priced.length ? many(it) : l.qty;
      // "closet door, bedroom 1" and "closet door, bedroom 2" on rows of their
      // own are the two doors the PO asks for: each row bills its own, never
      // the whole count on the first and another on the next
      const rest = !priced.length ? open.slice(1) : [];
      if (rest.length) {
        qty = it.counted ? many(it) : Math.max(many(it), l.qty - rest.reduce((s, i) => s + many(out[i]), 0));
        for (const i of rest) if (!(unit === "EACH" && measured(out[i])) && !feet(out[i]) && !neither(out[i])) out[i] = { ...out[i], unit: l.unit, unit_price: l.unit_price, qty: many(out[i]), key: l.key };
      }
      out[at] = { ...it, description: takesName(it) ? l.description : it.description, unit: ofSheet(l.key) || sheets ? l.unit : it.unit || l.unit, unit_price: l.unit_price, qty, key: it.key || l.key };
    }
    // (a job that is only opened: a line that got no price stays the way it was typed)
    if (sheets && opts.opening) for (const i of rows) if (!realPrice(out[i].unit_price)) out[i] = existing[i];
  }
  // (an empty line somebody just added to a job is theirs to fill in)
  const stay = out.filter((_, i) => !gone.has(i));
  return onAJob ? stay.map((it) => byItsKey(it, lines, bk, opts)) : stay.filter((it) => it.description.trim());
}

// ---- "Price from list" on a job already here ----
// The lines go in marked with their place, so a line that was kept is known
// from one that was added, whatever was done to its words, count or price.
export interface PricedJob {
  items: JobLine[];
  changed: boolean;      // something on the job is different now
  added: number; gone: number; repriced: number;
  byFoot: string[];      // left at no price: square feet on something with one price
  waiting: string[];     // left at no price: the list has nothing for it, or a person has to look
  covered: string[];     // left at no price: an HQS wall or room on the job has it in its price already
  building: string[];    // left at no price: the whole building has its one price on the job already
  once: string[];        // that one price, on a line that said more than one
  short: string[];       // a number the PO gives for sure, over a line that stands below it: '2 on the job for "Bedroom wall", 4 on the PO'
  guessed: string[];     // walls, sheets or hours that came or changed just now, where the PO isn't clear on how many: '2 went on for "Bedroom wall"'
  sheets: string[];      // sheet rock put in sheets, and what it was: "120 sq ft of sheet rock went on as 4 sheets"
  unsure: string[];      // left at no price: sheet rock whose count is neither sheets nor square feet
  byHour: string[];      // …and work by the hour whose count is no hours
  byHand: number;        // priced by a person, at another price than the list's
}
type Marked = JobLine & { at?: number };
// A line the button takes off leaves the PO's words with the next one that stays: "Paint bathroom" said whose door
// "Replace door" under it is, and the next time the job is read it still does. And on a job from before the lines kept
// them, every line has the words it was read by from the first press on, so the next one reads the same job
const leaveWords = (after: Marked[], before: JobLine[], read: string, bk: PriceItem[]): Marked[] => {
  const marked = remembers(before), all = `\n${read}\n`, its = new Map<Marked, string[]>();
  const theirOwn = (it: JobLine): boolean => marked && !it.po && (!it.key || typedIn(it, bk));
  const words = (it: JobLine): string => { const d = it.po || (theirOwn(it) ? "" : it.description); return d && all.includes(`\n${d}\n`) ? d : ""; };
  let gone: string[] = [], last: Marked | undefined;
  before.forEach((was, at) => {
    const it = after.find((x) => x.at === at), d = words(was);
    if (!it) { if (d) gone.push(d); return; }
    if (theirOwn(was)) return;      // (a person's own line: the PO's words never go on it)
    if (d || gone.length) its.set(it, [...gone, it.over && !it.key ? it.po || "" : d].filter(Boolean));
    gone = []; last = it;
  });
  const to = last || after.find((it) => it.key);
  if (to && gone.length) its.set(to, [...(its.get(to) || []), ...gone]);
  return after.map((it) => { const po = its.get(it)?.join("\n"); return po ? { ...it, po } : it; });
};
export function priceJob(texts: string[], before: JobLine[], bk: PriceItem[], opts: { refresh?: boolean; opening?: boolean }): PricedJob {
  const priced = mergePricedLines(texts, before.map((it, at): Marked => ({ ...it, at })), bk, opts) as Marked[];
  const after = bk.some((p) => p.sheet) && ((opts.refresh && !remembers(before)) || before.some((_, at) => !priced.some((it) => it.at === at))) ? leaveWords(priced, before, texts[texts.length - 1] || "", bk) : priced;
  const items = after.map(({ at: _at, ...it }) => { void _at; return it; });
  const kept = after.filter((it) => it.at !== undefined), was = (it: Marked): JobLine => before[it.at as number];
  const moved = kept.filter((it) => !same(Number(it.unit_price) || 0, Number(was(it).unit_price) || 0) || Number(it.qty) !== Number(was(it).qty));
  const added = after.length - kept.length, gone = before.length - kept.length;
  const open = items.filter((it) => Number(it.qty) > 0 && it.description.trim() && !realPrice(it.unit_price) && !isTaxLine(it.description));
  const light = lightOn(texts, bk.some((p) => p.sheet) && remembers(before) ? typedWords(items, texts, bk) : undefined, bk), keyOf = (it: JobLine): string | null => lineKey(it, bk, light);
  const onList = (it: JobLine) => { const k = keyOf(it); return bk.find((p) => p.key === k); };
  const flats = flatLines(items, bk, light), names = (xs: JobLine[]) => xs.map((it) => it.description.trim());
  // ("Bedroom 4 walls" beside 4 that have their price. One wall more may be another wall: that one is for a person)
  const wallsOn = (it: JobLine, k: string): boolean => {
    // (4 in the quantity box beside "Bedroom walls" is four of them. More than any job has is its square feet)
    const words = priceLinesFor(it.description, { book: bk, bundle: false, about: inLightOf(it, light) }).find((x) => x.key === k)?.qty || 1, box = Number(it.qty) || 0;
    const said = partOf(k) === "wall" ? Math.max(words, box <= MOST_OF_ONE ? box : 0) : 1;
    return said > 1 && !aNewRoom(it, texts) && items.reduce((s, x) => s + (x.key === k && realPrice(x.unit_price) ? Number(x.qty) || 0 : 0), 0) >= said;
  };
  // ("Bedroom walls and ceiling": the walls and the ceiling, and both have their price)
  const allOn = (it: JobLine): boolean => {
    const ls = flats.length ? priceLinesFor(it.description, { book: bk, bundle: false, about: inLightOf(it, light) }) : [];
    return ls.length > 1 && !aNewRoom(it, texts) && ls.every((l) => isFlat(l.key) && items.reduce((s, x) => s + (x.key === l.key && realPrice(x.unit_price) ? Number(x.qty) || 0 : 0), 0) >= l.qty);
  };
  const covered = open.filter((it) => { const k = keyOf(it) || ""; return (!k && allOn(it)) || (BY_THE_WALL.includes(k) && flats.length > 0) || (isFlat(k) && (flats.includes(`hqs_${roomOf(k)}_room`) || wallsOn(it, k))); });
  const building = open.filter((it) => { const k = keyOf(it) || ""; return byTheBuilding(k) && items.some((x) => x.key === k && realPrice(x.unit_price)); });
  const [unsure, byHour] = [true, false].map((rock) => open.filter((it) => { const p = onList(it); return !!p && bySheet(p) === rock && unclear(it, p); }));
  const feetWere = (it: Marked): number => (bySheet(bk.find((p) => p.key === it.key)) && normUnit(it.unit) === "SHEET" && normUnit(was(it).unit || "") === "SF" ? Number(was(it).qty) || 0 : 0);
  // (an upload says it in the notes. Here it is said when the line comes or changes. A 1 beside words somebody typed is in the box they typed by)
  const came = after.filter((it) => realPrice(it.unit_price) && !it.own && !it.counted && (it.at === undefined || moved.includes(it) || normUnit(it.unit || "") !== normUnit(was(it).unit || "")));
  const byCount = [...new Set(came.filter((it) => /^hqs_[a-z]+_wall/.test(it.key || "") || (["SHEET", "HOUR"].includes(normUnit(it.unit)) && bk.some((p) => p.key === it.key && (p.sheet || bySheet(p))) && !(it.at !== undefined && remembers(before) && typedIn(was(it), bk)))).map((it) => it.key as string))];
  const typed = byCount.length && remembers(before) ? typedWords(before, texts, bk) : undefined, reads = byCount.length ? priceLinesForTexts(texts, { book: bk, ...(typed || { alone: before.filter(byItself).map((it) => it.description) }) }) : [];
  const guessed = byCount.flatMap((k) => {
    const on = items.filter((it) => it.key === k && !it.own && realPrice(it.unit_price)), n = on.reduce((t, it) => t + (Number(it.qty) || 0), 0), l = reads.find((x) => x.key === k), said = [...texts, ...on.map((it) => it.description)];
    const guess = !on.some((it) => it.counted) && ((!!l?.unsure && (n <= l.qty || on.some((it) => Number(it.qty) === 1 && normUnit(it.unit) === "SHEET" && !ONE_SHEET.test(it.po || it.description)))) || (!/_wall/.test(k) && n === on.length && !l?.feet && !said.some((t) => (k === "sheetrock" ? ONE_SHEET : ONE_HOUR).test(t))));
    return guess ? [`${n} went on for "${(bk.find((p) => p.key === k)?.description || on[0].description).split(":")[0]}"`] : [];
  });
  // (the button never changes a count. Where the PO gives a number for sure, and one line nobody touched stands below it, it says so)
  const short = !opts.refresh || !bk.some((p) => p.sheet) || !remembers(before) ? [] : priceLinesForTexts(texts, { book: bk }).flatMap((l) => {
    const on = items.filter((it) => it.key === l.key && realPrice(it.unit_price));
    if (!(/^hqs_[a-z]+_wall/.test(l.key) || ["SHEET", "HOUR"].includes(normUnit(l.unit))) || l.unsure || on.length !== 1 || on[0].own || on[0].over || on[0].counted || !on[0].po || Number(on[0].qty) >= l.qty || normUnit(on[0].unit || "") !== normUnit(l.unit)) return [];
    return [`${on[0].qty} on the job for "${l.description.split(":")[0]}", ${l.qty} on the PO`];
  });
  const byFoot = open.filter((it) => { const p = onList(it); return !covered.includes(it) && !!p && oneEach(p.unit) && Number(it.qty) > 1 && (measured(it) || Number(it.qty) > MOST_OF_ONE); });
  return {
    items, added, gone, repriced: moved.length,
    changed: added > 0 || gone > 0 || moved.length > 0 || kept.some((it) => it.description !== was(it).description || (it.unit || "") !== (was(it).unit || "")),
    byFoot: names(byFoot), covered: names(covered), building: names(building), unsure: names(unsure), byHour: names(byHour), waiting: names(open.filter((it) => ![byFoot, covered, building, unsure, byHour].some((xs) => xs.includes(it)))),
    once: names(kept.filter((it) => byTheBuilding(it.key) && realPrice(it.unit_price) && Number(it.qty) === 1 && Number(was(it).qty) > 1)), guessed, short,
    sheets: kept.filter((it) => feetWere(it) > 1).map((it) => `${feetWere(it)} sq ft of sheet rock went on as ${it.qty} sheet${Number(it.qty) === 1 ? "" : "s"}`),
    byHand: items.filter((it) => { const k = realPrice(it.unit_price) && (!it.key || it.own) && !isTaxLine(it.description) ? keyOf(it) : null; return !!k && (!listPrices(k, bk).some((x) => same(x, Number(it.unit_price))) || (bySheet(bk.find((p) => p.key === k)) && normUnit(it.unit || "") !== "SHEET")); }).length,
  };
}
// What it did, in words. Nothing is said that did not happen, and a line left
// for a person is named, with what to do about it.
export function pricedSays(r: PricedJob, opening = false): string {
  const line = (n: number) => `${n} line${n === 1 ? "" : "s"}`;
  const short = (d: string) => { const x = d.split(/[:;\n]/)[0].replace(/\s+/g, " ").trim(); return x.length > 40 ? `${x.slice(0, 40).trim()}\u2026` : x; };
  const list = (xs: string[]) => `${xs.slice(0, 2).map(short).join(", ")}${xs.length > 2 ? ` and ${xs.length - 2} more` : ""}`;
  const did = opening ? (r.changed ? "Priced off the quantities on the job. Check the lines before invoicing." : "")
    : r.gone && r.added ? `${line(r.gone)} swapped for ${line(r.added)} from the price list. Check them before invoicing.`
      : r.gone ? `${line(r.gone)} taken off: the price list has that work on another line. Check them before invoicing.`
        : r.added || r.repriced ? `${[r.added ? `${line(r.added)} added` : "", r.repriced ? `${r.repriced} re-priced` : ""].filter(Boolean).join(" \u00b7 ")} from the price list. Check them before invoicing.`
          : [r.byFoot, r.waiting, r.covered, r.building, r.unsure, r.byHour, r.short].some((xs) => xs.length) ? "The rest already matches the price list."
            : `Already matching the price list. ${r.changed ? "Only the wording was brought up to date." : "Nothing to change."}`;
  const left = [
    r.sheets.length ? `${r.sheets.join(", ")} (a sheet is 4 by 8 feet).` : "",
    r.short.length ? `Check the number: ${r.short.join(" and ")}.` : "",
    r.guessed.length ? `The PO isn't clear on how many: ${r.guessed.join(" and ")}. Put in the real number.` : "",
    r.once.length ? `${list(r.once)} is one price for the whole building, so it went on once. If it is more than one building, change the quantity.` : "",
    r.building.length ? `${list(r.building)} ${r.building.length === 1 ? "has" : "have"} no price of ${r.building.length === 1 ? "its" : "their"} own: the one price for the whole building is on the job already.` : "",
    r.unsure.length ? `Left for you: ${list(r.unsure)}. Is that sheets or square feet? Set its unit to SHEET or SF and tap Price from list again.` : "",
    r.byHour.length ? `Left for you: ${list(r.byHour)}. That goes by the hour. Set its unit to HOUR with how many hours and tap Price from list again.` : "",
    r.byFoot.length ? `Left for you: ${list(r.byFoot)}. That has one price for the piece or the room, not for the square foot. Set its unit to EACH or ROOM with how many there are and tap Price from list again, or type its price.` : "",
    r.covered.length ? `${list(r.covered)} ${r.covered.length === 1 ? "has" : "have"} no price of ${r.covered.length === 1 ? "its" : "their"} own: the HQS price on the job already covers that.` : "",
    r.waiting.length ? `Still needs a price from you: ${list(r.waiting)}.` : "",
    !opening && r.byHand ? `${r.byHand === 1 ? "A price" : `${r.byHand} prices`} typed by hand ${r.byHand === 1 ? "was" : "were"} left alone.` : "",
  ];
  return [did, ...left].filter(Boolean).join(" ");
}
// the same lines, whichever copy of the job they came from (the database hands their parts back in another order)
export const sameLines = (a: JobLine[], b: JobLine[]): boolean => a.length === b.length && a.every((x, i) =>
  x.description === b[i].description && (x.unit || "") === (b[i].unit || "") && (x.key || "") === (b[i].key || "") && (Number(x.qty) || 0) === (Number(b[i].qty) || 0) && (Number(x.unit_price) || 0) === (Number(b[i].unit_price) || 0));
// A letter of ours read back in: a line under one of Fairstead's and Boulevard's
// own names is that line, in its own unit, so nothing is priced beside it again
export const asListed = (items: JobLine[], list: PriceItem[]): JobLine[] => {
  const keys = jobKeys(items, list);
  return items.map((it, i) => {
    const p = it.key ? undefined : list.find((x) => x.sheet && x.key === keys[i]);
    // (sheet rock on it in square feet, at whatever price, stays in square feet)
    return p ? { ...it, key: p.key === SHEET_ROCK ? "sheetrock" : p.key, unit: p.key === SHEET_ROCK && normUnit(it.unit) === "SF" ? "SF" : normUnit(p.unit), ...(same(p.price, Number(it.unit_price)) ? {} : { own: true }) } : it;
  });
};
// ---- a line of the list that a person typed on ----
// Its price or its count is theirs from then on. So are its words, and the line goes on
// standing for the work it was put on the job for (over), so that work is never billed a
// second time beside it. Words that say another line of the list ("Closet door in bedroom"
// over the apartment door) make it that one, and a price that was still the list's own
// follows the next time the list is read. Words for work the list doesn't have ("Haul away
// debris" over "Primer") make it a line of its own.
const bySize = (k: string): boolean => /^paint_\d/.test(k), prep = (k: string): boolean => isFlat(k) || bySize(k) || [...ONE_PLASTER, "primer", "paint_sf"].includes(k);
const NOT_ON_IT = /\b(?:haul\w*|debris|garbage|trash|rubbish|junk|demo\w*|dispos\w*|dump\w*|furniture|belongings|labor|permits?|fees?|clean\w*|deliver\w*|overtime|travel|mobiliz\w*)\b/i;
const FRONT_ONE = /\b(?:front|entr(?:ance|y)|apartment|apt|unit|basement|main)\b/i;
const nowSays = <T extends JobLine>(it: T, old: JobLine, bk: PriceItem[], about: string[]): T => {
  const k = (it.over || it.key) as string, now = it.key || k, words = it.description, of = (x: string) => bk.find((p) => p.key === x) || PRICE_BOOK.find((p) => p.key === x);
  const said = it.po || (old.key && poWords(old, bk, true) ? old.description : ""), stays: T = { ...it, over: k, ...(said ? { po: said } : {}) }, { key: _k, ...bare } = stays, unit = normUnit(it.unit || ""), itsUnit = normUnit(of(now)?.unit || "") === unit; void _k;
  if (!words.trim()) return stays;
  if (afterName(words, k, bk) !== null || keysIn(words, bk, about).includes(k)) return { ...stays, key: k };
  // (a wall or an apartment at one price, and its plaster, primer and paint, are one job said two ways)
  const sameJob = (x: string): boolean => x === now || (isFlat(x) && isFlat(now) ? roomOf(x) === roomOf(now) : prep(x) && prep(now) && !(bySize(x) && bySize(now)))
    || (isFlat(now) && WET.includes(x)) || (x === "door" && /door/.test(now) && !FRONT_ONE.test(words)) || (TWINS.some((t) => t.includes(x) && t.includes(now)) && !/\b(?:lobby|front|entrance|basement|main)\b/i.test(words));
  const alone = keysIn(words, bk), says = alone.length ? alone : keysIn(`Replace ${words}`, bk);
  if (says.some(sameJob)) return stays;
  const p = says.length === 1 ? of(says[0]) : undefined;
  if (p && (normUnit(p.unit) === unit || (itsUnit && !measured(it) && (Number(it.qty) <= 1 || unit === "SHEET" || bySheet(p))) || (itsUnit && (byTheHour(p) || byTheHour(of(now)))))) return { ...stays, key: p.key, unit: normUnit(p.unit) };
  // ("Sheetrock" over 120 square feet of plaster: those feet)
  if (p && bySheet(p) && unit === "SF") return { ...stays, key: p.key };
  // (neither list's: the thing it names isn't in the words that were there)
  const was = new Set(wordsOf(`${of(k)?.description || ""} ${of(now)?.description || ""} ${old.description}`)), open = unpricedWork([words], PRICE_BOOK), shared = wordsOf(words).some((w) => w.length > 3 && !SAYS_LITTLE.test(w) && was.has(w));
  const other = says.length > 0 || keysIn(words, PRICE_BOOK).some((x) => !sameJob(x)) || open.some((x) => !was.has(wordsOf(x.noun).pop() || "")) || (NOT_ON_IT.test(words) && !shared);
  return !it.key || other ? { ...(bare as T), ...(itsUnit ? { unit: normUnit(unitFor(words)) } : {}) } : stays;
};
export const typedOn = <T extends JobLine>(it: T, old: JobLine, bk: PriceItem[], about: string[]): T => {
  // (a line that is no line of the list says what it says: its new words are what is read)
  // (and the count on it is theirs: on a job by the sheet or the hour, a 1 stays a 1)
  if (!it.key && !it.over) {
    const x = bk.some((p) => p.sheet) && Number(it.qty) !== Number(old.qty) ? { ...it, counted: true } : it;
    return !x.po || x.description === old.description ? x : { ...x, po: x.po.split("\n").map((d) => (d.replace(/ x\d+\b/, "") === old.description ? x.description : d)).join("\n") };
  }
  const rock = bk.find(bySheet), wasIn = normUnit(old.unit || "") === "SHEET", isRock = (x: JobLine): boolean => x.key === "sheetrock", hours = (x: JobLine): boolean => normUnit(x.unit || "") === "HOUR" && byTheHour(bk.find((p) => p.key === x.key));
  let line = it.description === old.description ? it : nowSays(it, old, bk, about);
  if (line.key && Number(it.qty) !== Number(old.qty)) line = { ...line, counted: true };
  // (the price for a sheet stays with the sheets, and the one for an hour with the hours: other work of the list typed over them has its own, and so
  // have they, typed over other work. How many is what the new words say, or the square feet of the PO's that those sheets came from, or 1. Words
  // the list doesn't know leave the line as it was)
  if (line.key !== old.key && !line.own && ((rock && (isRock(old) ? wasIn : isRock(line))) || hours(old) || hours(line))) {
    const p = bk.find((x) => x.key === line.key), { counted: _c, ...l } = line; void _c;
    const reads = (d: string): PriceLineOut[] => priceLinesFor(d, { book: bk, bundle: false, about }), says = reads(l.description).find((x) => x.key === l.key)?.qty || 1;
    const feet = isRock(old) && normUnit(p?.unit || "") === "SF" ? reads(l.po || old.description).find((x) => bySheet(x))?.feet || 0 : 0;
    const qty = isRock(l) ? Math.max(says, sheetsOn(it) ?? 1) : says > 1 || !feet || sheetsFor(feet) !== Number(old.qty) ? says : feet;
    line = (p ? { ...l, qty, unit: normUnit(p.unit), unit_price: p.price } : { ...line, unit: it.unit }) as T;
  }
  const { own: _own, ...rest } = line; void _own;
  // (and it never multiplies square feet, whichever of the two boxes was typed in. A few sheets whose unit alone was touched stay that many, and so does
  // the small count a person typed before they typed the price for a sheet beside it: "4", then "100")
  const few = Number(it.qty) <= MOST_OF_ONE && (wasIn ? Number(it.qty) === Number(old.qty) : !!old.counted && Number(it.qty) === Number(old.qty) && Number(it.unit_price) !== Number(old.unit_price));
  if (rock && isRock(line) && normUnit(line.unit || "") !== "SHEET" && same(rock.price, Number(line.unit_price)) && !(line.own && same(Number(it.unit_price), Number(old.unit_price))) && (wasIn || sheetsOn(it) !== null))
    return (sheetsOn(it) === null || few ? { ...rest, unit: "SHEET" } : inSheets(rest)) as T;
  // (SHEET typed over the unit of a line still at the list's price for a foot: the price for a sheet goes with it)
  if (Number(it.unit_price) === Number(old.unit_price)) return rock && isRock(line) && !line.own && !wasIn && normUnit(line.unit || "") === "SHEET" && realPrice(line.unit_price) ? { ...line, unit_price: rock.price } : line;
  // (the price box cleared hands the line back to the list)
  return (realPrice(it.unit_price) && line.key ? { ...rest, own: true } : rest) as T;
};
// A person took a line off. "Bathroom", or "Paint bathroom", also said whose door "Replace door" on the next row is: that
// row keeps the room, or the button would read it as the apartment's own door. (The work that went is off the job for good.
// A row of the PO's that was only kept there, like the "Bathroom ceiling scrape plaster paint" that became plaster, primer
// and paint on lines of their own, is still asked for, so all of it goes on)
export const lineOff = <T extends JobLine>(had: JobLine[], items: T[], bk: PriceItem[], about: string[]): T[] => {
  if (items.length !== had.length - 1) return items;
  const at = had.findIndex((it, i) => !items[i] || it.description !== items[i].description || (it.po || "") !== (items[i].po || "") || (it.key || "") !== (items[i].key || ""));
  const off = had[at], said = (off?.po || "").split("\n").filter(Boolean);
  const its = (d: string): boolean => d.replace(/ x\d+\b/, "") === off.description || keysIn(d, bk, about).some((k) => [off.key, off.over].some((x) => !!x && sameWork(k, x)));
  const known = said.some(its), words = said.map((d) => (!known || its(d) ? [...new Set(d.match(ROOM_WORDS) || [])].join(", ") : d)), rooms = [...new Set(words.filter(Boolean))].join("\n"), next = items.findIndex((it, i) => i >= at && !!it.po);
  const to = next >= 0 ? next : items.reduce((last, it, i) => (it.po ? i : last), -1);
  // (a PO in one long row is remembered by the first of its lines: when that one goes, the next of the portal's own remembers it,
  // or what a person types from here on would be taken for the PO's)
  if (to < 0) {
    const ours = items.map((it, i) => (it.key && !typedIn(it, bk) ? i : -1)).filter((i) => i >= 0), heir = ours.find((i) => i >= at) ?? ours[0];
    return !said.length || heir === undefined ? items : items.map((it, i) => (i === heir ? { ...it, po: rooms || " " } : it));
  }
  return !rooms ? items : items.map((it, i) => (i === to ? { ...it, po: i >= at ? `${rooms}\n${it.po}` : `${it.po}\n${rooms}` } : it));
};
// a line that is sheet rock, by its place on the list or, with none, by its words
export const isRockLine = (it: { key?: string; description: string }): boolean => it.key === "sheetrock" || (!it.key && ROCK_AGAIN.test(it.description));
// more of one thing than any apartment has: square feet typed in the wrong box
export const MOST_OF_ONE = 12;
export const ASK_ABOVE = 4;                         // (more than this, and the office is asked if it is really that many)
// one price for the piece or for the room, never for the square foot
const oneEach = (unit: string): boolean => ["EACH", "ROOM"].includes(normUnit(unit));
export const soldByThePiece = (key: string | undefined, bk: PriceItem[]): boolean => !!key && bk.some((p) => p.key === key && oneEach(p.unit));

// ---- the lines on a job, held to the way the work is billed ----
// Paint and primer are by the room, plaster and sheetrock by the square
// foot, a door by the door — whatever unit a PO's row printed. A line that
// changes unit takes the list's price (a square-foot price by the room is
// nonsense); a line that keeps its unit keeps a real price it carries. The
// wet trades bring their primer and paint, by the room; an apartment-size
// paint price covers the painting, so the by-the-room paint line goes.
// Invoice numbers and the money already billed are not this file's business.
// asks: what the PO as a whole asks for, when that is known: a row that reads as something else by itself waits for a person
// said: the PO's texts apart, when there is more than one, to tell its own sentence from its rows
export function normalizeJobLines(items: JobLine[], text: string, bk: PriceItem[], asks?: Set<string>, said: string[] = [text]): { items: JobLine[]; changed: boolean } {
  const byKey = new Map(bk.map((p) => [p.key, p]));
  const about = said, theirs = bk.some((p) => p.sheet), flats = theirs ? flatLines(items, bk, about) : [];
  const keyOf = (it: JobLine): string | null => lineKey(it, bk, about);
  // a line with no price that a person has to look at: plaster or a wall typed
  // in beside the price that covers it, more walls than any job has, or
  // square feet on something with one price for the job
  const waits = (it: JobLine, k: string | null): boolean => {
    if (!theirs || !k || it.key || realPrice(it.unit_price)) return false;
    return (!!asks && !asks.has(k)) || (flats.length > 0 && (BY_THE_WALL.includes(k) || flats.some((f) => sameThing(f, k))))
      || tooMany(k, Number(it.qty) || 0, bk) || (!!byKey.get(k)?.sheet && byKey.get(k)?.unit === "EACH" && measured(it)) || unclear(it, byKey.get(k));
  };
  const rooms = roomsToDo([text, items.map((it) => it.description).join("\n")], bk);
  let changed = false;
  let out: JobLine[] = items.map((it) => {
    // a sales-tax line is paperwork: it never takes a price-list key, a unit or a price
    if (isTaxLine(it.description)) return it;
    const k = keyOf(it);
    const p = k ? byKey.get(k) : undefined;
    if (!k || !p || (p.unit === "HOUR" && !p.sheet) || waits(it, k)) return it;
    // a price the PO itself states (a row with no key of the list's own) is
    // the agreement, whatever it is measured in: "Paint 450 SF at $1.50"
    // stays that, never one room at the list's price
    // (an HQS wall at the PO's own price is one wall, not one square foot, and
    // so are two of anything of theirs that comes back on our letter at the list's price)
    if (realPrice(it.unit_price) && !it.key) return { ...it, key: k, ...(same(p.price, Number(it.unit_price)) ? {} : { own: true }), ...(p.sheet && p.unit === "EACH" && ((isFlat(k) && Number(it.qty) <= 1) || Math.abs(Number(it.unit_price) - p.price) < 0.005) ? { unit: "EACH" } : {}) };
    if (bySheet(p)) {
      const as = inSheets(it);
      if (normUnit(as.unit || "") !== "SHEET" || (as === it && it.key && realPrice(it.unit_price))) return it;
      changed = true;
      return { ...as, key: k, unit_price: p.price > 0 ? p.price : it.unit_price };
    }
    const u = normUnit(it.unit || "");
    const want = ["SF", "ROOM", "HOUR"].includes(p.unit) ? p.unit : "EACH";
    if (u === want || (want === "SF" && u === "LF")) {
      // the right unit already; a line at no price takes the list's
      if (!realPrice(it.unit_price) && p.price > 0) { changed = true; return { ...it, key: k, unit_price: theirs && p.price2 !== undefined && /\b(?:2|two)\s*coats?\b/i.test(text) ? p.price2 : p.price }; }
      return it.key ? it : { ...it, key: k };
    }
    changed = true;
    const qty = Number(it.qty) || 0;
    // square feet on a by-the-room line is not a room count: the rooms the PO names are
    const fixedQty = want === "ROOM" ? (qty > 0 && qty <= 20 && u !== "SF" ? qty : rooms) : qty > 0 ? qty : 1;
    return { ...it, key: k, unit: want, qty: fixedQty, unit_price: p.price > 0 ? p.price : it.unit_price };
  });
  const keys = new Set(out.filter((it) => !waits(it, keyOf(it))).map(keyOf).filter((k): k is string => !!k));
  // what every line NAMES, priced rows included: a row reading "scrape
  // plaster paint" at the PO's price has its painting in that price
  const named = new Set<string>();
  let allIn = false;
  for (const it of out) {
    // (a line off Fairstead's and Boulevard's own sheet is the whole job at its price: no prep behind it)
    if (it.key && byKey.get(it.key)?.sheet) continue;
    if (waits(it, keyOf(it))) continue;
    const ks = keysIn(it.description, bk, theirs ? about : undefined);
    ks.forEach((k) => named.add(k));
    if (realPrice(it.unit_price) && ks.includes("paint_sf") && ks.some((k) => WET.includes(k))) allIn = true;
  }
  const wet = WET.some((k) => keys.has(k) || named.has(k));
  const sized = [...keys, ...named].some((k) => /^paint_\d/.test(k));
  if (wet && !allIn) {
    for (const add of ["primer", "paint_sf"]) {
      const p = byKey.get(add);
      if (!p || keys.has(add) || named.has(add) || (add === "paint_sf" && (sized || noPaint([text])))) continue;
      // (new sheet rock in a room whose walls have their price: that has the primer and the paint in it)
      if (asks && flats.length && !asks.has(add)) continue;
      out.push({ description: p.description, qty: rooms, unit: "ROOM", unit_price: p.price, key: add });
      keys.add(add);
      changed = true;
    }
  }
  // an apartment price covers the painting: the by-the-room paint line the
  // list put there goes; a document's own priced row (as it came in, before
  // a key was put on it above) was asked for and stays
  const asked = new Set(items.map((it, i) => (realPrice(it.unit_price) && !it.key ? i : -1)).filter((i) => i >= 0));
  if (sized && out.some((it, i) => keyOf(it) === "paint_sf" && !asked.has(i))) {
    out = out.filter((it, i) => keyOf(it) !== "paint_sf" || asked.has(i));
    changed = true;
  }
  return { items: out, changed };
}

// how many sheets of sheet rock a text counts in all, however it splits them up ("2 sheets of sheetrock in bathroom and 3 sheets in kitchen"),
// and the square feet it gives beside them. Only for telling a person to look: no money comes from either
const ALL_SHEETS = new RegExp(`(^|[^\\w#./-])${SO_MANY_SHEETS}\\s+${OF_A_KIND}sheets?\\b${OF_IT}`, "gi");
const sheetsCounted = (t: string): number => (!ROCK_AGAIN.test(t) ? 0 : [...t.matchAll(ALL_SHEETS)].reduce((k, m) => k + (ofAnother(t.slice(0, (m.index as number) + m[1].length)) ? 0 : n(m[2]) || ONE_TO_TEN.indexOf(m[2].toLowerCase()) + 1), 0));
const FEET_OF_ROCK = /(\d{2,4})\s*(?:sq\.?\s*(?:ft|feet)\b\.?|sqft\b|sf\b|square\s+f(?:oo|ee)t\b)\s*(?:of\s+)?(?:(?:new|damaged|water|wet)\s+)*(?:sheet\s*rock|dry\s*wall)|(?:sheet\s*rock|dry\s*wall)\s*[-:,(]?\s*(\d{2,4})\s*(?:sq\.?\s*(?:ft|feet)\b|sqft\b|sf\b|square\s+f(?:oo|ee)t\b)/gi;
const ONE_SHEET = /\b(?:1|one|a)\s+(?:(?:full|new|whole)\s+)*(?:sheet\b(?!\s*of\s+(?:ply|wood|metal|cement|vinyl|tile|glass|paper|lino))|(?:board|panel|piece|pc|slab)s?\s+(?:of\s+)?(?:new\s+)?(?:sheet\s*rock|dry\s*wall|gypsum|blue\s*board))/i;
// ("electrician 1 hour" says how many. "Call tenant 1 hour before arrival" doesn't)
const ONE_HOUR = /\belectricians?\b[^.;\n]{0,60}\b(?:1|one|an)[\s-]+(?:hour|hr)\b(?!\.?\s*(?:\w+\s+)?(?:notice|before|prior|ahead|advance|away|late|ago|window|access|respon|from|after|delay|outage))|\b(?:1|one|an)[\s-]+(?:hour|hr)\b[^.;\n]{0,12}\belectrician/i;
// the same rooms and the same surface, or one of the two doesn't say
const samePlace = (a: string, b: string): boolean => [ROOM_WORDS, /\b(?:walls?|ceilings?|floors?)\b/gi].every((re) => {
  const [x, y] = [a, b].map((t) => (t.match(re) || []).map((w) => w.toLowerCase().replace(/\s+|s$/g, "")));
  return !x.length || !y.length || x.every((w) => y.includes(w)) || y.every((w) => x.includes(w));
});
// The lines a PO's read turns into: its rows as lines, and whatever the price
// list already answers — plaster brings its primer and paint with it — filled
// in, priced. A price the PO itself states is never touched: that one is the
// agreement. A PO that totals a dollar hasn't told us the money — the priced
// lines have.
export function linesFromPoRead(f: { desc: string; scope: string; rows: { description: string; qty: number; unit_price: number; uom?: string; base?: string }[]; taxPct?: number; partner?: string; billBlock?: string; punit?: string },
  unreadable: boolean, amount: number, list: PriceItem[]): { items: JobLine[]; amount: number; warnings: string[] } {
  // Whose job it is decides whose prices it gets. Our own letter coming back
  // signed names no partner, and then the lines on it say whose it is.
  const who = { partner: f.partner, bill_to: f.billBlock };
  const bk = bookFor(list, { ...who, unit: f.punit, text: [f.desc, f.scope, ...f.rows.map((r) => r.description)].join(". "), keys: jobKeys(f.rows, list) });
  // and a "row" that is only a date or a form label is not work at all
  // (nor is "HQS Inspection Failure", unless the PO puts its price there)
  const junkRow = (d: string, price: number) => (isHqsHeading(d) && !realPrice(price)) || /^\s*(?:access|scheduled?|start|work|due|order(?:ed)?)\s*date\b/i.test(d) || /^\s*date\b/i.test(d) || !/[A-Za-z]{3}/.test(d);
  // A PO's Sales Tax, Subtotal and Total rows are its paperwork, not work: the
  // invoice adds the tax once, under the total. Kept as a line, the tax was
  // billed twice (lib/paperwork.ts). Taken off once, here, so none of what
  // follows (the placeholder test, the lines, the words the list prices) ever
  // sees them.
  const work = f.rows.filter((r) => !junkRow(r.description, r.unit_price));
  const rows = splitPaperwork(work.length || (f.desc || f.scope || "").trim() ? work : f.rows.filter((r) => isHqsHeading(r.description))).work;
  // a PO whose printed total is the $1 placeholder has priced nothing — any
  // row that arrives with a price on it there is a misread (a date, a line
  // number), never an agreement. Rows that each say $1 are the same
  // placeholder however they add up ($3 for three rooms is not a price).
  const rowsPlaceholder = rows.length > 0 && rows.every((r) => Number(r.unit_price) > 0 && Number(r.unit_price) <= PLACEHOLDER);
  const placeholderPo = (amount > 0 && amount <= PLACEHOLDER) || rowsPlaceholder;
  // the same words must only be priced once — a PO often repeats its
  // description as its scope, and counting both doubles every quantity
  // (each text is priced on its own and the biggest count wins, so a
  // description that repeats the rows never doubles them)
  // (on their own jobs each row is a sentence: one row's bedroom is not the next
  // one's. And 2 in the Qty box beside "bedroom wall" is two walls. More than a room has, or the apartment's own number, is not)
  const theirs = bk.some((p) => p.sheet), aWall = (r: { description: string; qty: number; uom?: string }): boolean => theirs && r.qty > 1 && normUnit(r.uom || "") === "EACH" && /\bwalls?\b/i.test(r.description);
  const homes = [f.punit || "", ...[f.desc, f.scope, ...f.rows.map((r) => r.description)].flatMap((x) => (x || "").match(/\b(?:apt|apartment|unit)\b[\s.:#-]*\w+/gi) || [])];
  // (…and beside "wall and ceiling" it counts that ceiling too: 2 is the one wall and the ceiling, 5 four walls and the ceiling)
  const withCeiling = (d: string): boolean => /\bwalls?\b/i.test(d) && /\bceilings?\b/.test(wellSpelled(d)), wallsOf = (r: { description: string; qty: number }): number => (withCeiling(r.description) ? r.qty - 1 : r.qty);
  const fewWalls = (r: { description: string; qty: number }): boolean => Number.isInteger(r.qty) && wallsOf(r) <= 4 && !homes.some((x) => new RegExp(`(?:^|\\D)0*${r.qty}\\s?[a-z]?$`, "i").test(x.trim()));
  // ("Paint sheetrock", 4 SHEETS: nothing says that any of them is new, so none is billed, and 4 is not how many rooms there are)
  const onlyPainted = (d: string): boolean => theirs && ROCK_AGAIN.test(d) && !ROCK_AGAIN.test(plainWalls(d)), noSheets = (r: { description: string; uom?: string }): boolean => normUnit(r.uom || "") === "SHEET" && onlyPainted(r.description);
  // (4 in the Qty box, and SHEET, HOUR or SF beside it, on a row that names more than one trade: those are its sheets, its hours or its square feet)
  const inBox = (r: { description: string; qty: number; uom?: string }): string => {
    const u = normUnit(r.uom || ""), k = Number(r.qty) || 0, d = r.description;
    if (!theirs || !r.uom || k <= 1 || d.search(MEASURE) >= 0) return d;
    if (u === "HOUR") return /\d\s*(?:hours?|hrs?)\b/i.test(d) ? d : d.replace(/\belectricians?\b/i, `$& ${k} hours`);
    return (u !== "SHEET" && u !== "SF") || onlyPainted(d) || /\d\s*sheets?\b/i.test(d) ? d : d.replace(ROCK_AGAIN, u === "SF" ? `$& ${k} sq ft` : `${k} sheets of $&`);
  };
  const aRow = (r: { description: string; qty: number; uom?: string }): string => (inBox(r) !== r.description ? inBox(r) : asRow(r)), asRow = (r: { description: string; qty: number; uom?: string }): string =>
    (theirs && Number.isInteger(r.qty) && r.qty > 1 && r.qty <= 12 && normUnit(r.uom || "") === "EACH" && (!aWall(r) || fewWalls(r))
      ? (withCeiling(r.description) ? (wallsOf(r) > 1 ? r.description.replace(/\b(walls?)\b/i, `$1 x${wallsOf(r)}`) : r.description)
        : /\b(?:walls?|ceilings?)\b/i.test(r.description) ? r.description.replace(/\b(walls?|ceilings?)\b/i, `$1 x${r.qty}`)
        : !/\d/.test(r.description) && onlyTrades(r.description.replace(/\b(?:bath|bed)\s*rooms?\b/gi, " ")) ? r.description.replace(/\b(bath|bed)\s*rooms?\b/i, `${r.qty} $1rooms`).replace(/\b(bath|bed)\s*room\b/gi, "$1rooms") : r.description)
      : r.description);
  // (another partner's rows run on, a wrapped line being one sentence, but a row that is a line of the list is one by itself)
  const listed = (r: { description: string }): boolean => bk.some((p) => sameText(p.description, r.description));
  // ("Paint bathroom and front door", or just "Front door", then "Kitchen faucet broken": nobody said that door is broken)
  const A_BARE_THING = /^\s*(?:\w+\s+){0,3}?(?:detectors?|alarms?|faucets?|sinks?|cabinets?|vanity|outlets?|windows?|walls?|ceilings?|floors?|tiles?|toilets?|tubs?|bathtubs?|radiators?|lights?|fixtures?|mirrors?)\s*$/i;
  const byItself = (a: string, b: string): boolean => /^\s*[A-Z]/.test(b) && !/(?:,|-|\/|&|\b(?:and|or|of|the|a|in|on|at|to|for|with|from|by))\s*$/i.test(a) && (((/\bpaint[^.;]*\bdoors?\s*$/i.test(a) || (DOOR_ALONE.test(a) && /\bdoors?\s*$/i.test(a))) && (ITS_OWN_ITEM.test(b.trim().toLowerCase()) || A_BARE_THING.test(b))) || !/[a-z]/i.test(askedFor(a).replace(/\b(?:the|a|an|and)\b/gi, "")) || !/[a-z]/i.test(askedFor(b).replace(/\b(?:the|a|an|and)\b/gi, "")) || (/^\s*(?:please\s+)?(?:re-?\s?)?(?:replac|install|repair|provid|suppl|remov|clean|fix|paint|plaster|scrap|new\b|(?:\w+\s+){0,2}(?:doors?|locks?|closers?)\b)/i.test(b) && !(onlyTrades(a) || onlyTrades(b))));
  const inRows = theirs ? rows.map(aRow).join("\n") : rows.map((r, i) => `${i ? (listed(r) || listed(rows[i - 1]) || byItself(rows[i - 1].description, r.description) ? ". " : " ") : ""}${r.description}`).join("");
  const said = [...new Set([f.desc, f.scope, inRows].map((x) => (x || "").trim()).filter(Boolean))];
  // an HQS wall, ceiling or room comes out as the sheet's own line, counted
  // over the whole PO, so the row that says it again is not kept beside it
  const flat = bk.some((p) => isFlat(p.key)) && priceLinesForTexts(said, { book: bk }).some((l) => isFlat(l.key));
  const doubled = (d: string): boolean => {
    const alone = keysIn(d, bk), ks = theirs ? keysIn(d, bk, said) : alone;
    if (alone.length > 1 || ks.length > 1) return true;
    // ("Plaster/Paint" under a wall or a landing that has its price is that painting again)
    return theirs && ((flat && [...alone, ...ks].some((k) => isFlat(k) || BY_THE_WALL.includes(k))) || (!ks.length && onlyTrades(d)));
  };
  // ("Sheetrock", 3 in the Qty box and no unit: 3 sheets. More than any job has of them, or a row that says square feet, is square feet.
  // So is a Qty box that only says the PO's square feet again: "10 sq ft of sheetrock" with a 10 in it)
  const isRockRow = (r: { description: string }): boolean => keysIn(r.description, bk, said).includes("sheetrock"), feetAgain = (k: number): boolean => said.some((t) => ROCK_AGAIN.test(t) && [...t.matchAll(MEASURE)].some((m) => n(m[1]) === k));
  const unitOf = (r: { description: string; qty: number; uom?: string }): string => (r.qty > 1 && bk.some(bySheet) && normUnit(r.uom || "") === "EACH" && feetAgain(r.qty) && isRockRow(r) ? "SF"
    : !r.uom && r.qty > 1 && r.qty <= MOST_OF_ONE && bk.some(bySheet) && r.description.search(MEASURE) < 0 && isRockRow(r) ? "SHEET"
    // ("Electrician 2 hours" with a 40 in the Qty box that nobody says is hours: the hours are the ones in the words)
    : !r.uom && theirs && r.qty > MOST_OF_ONE && /\belectrician/i.test(r.description) && /\d\s*(?:hours?|hrs?)\b/i.test(r.description) ? "EACH" : normUnit(r.uom || unitFor(r.description)));
  const seed: JobLine[] = unreadable ? []
    : rows.length > 0
      ? rows
        .map((r) => ({ description: r.description, ...(noSheets(r) && !realPrice(r.unit_price) ? { qty: 1, unit: normUnit(unitFor(r.description)) } : { qty: r.qty, unit: unitOf(r) }), unit_price: placeholderPo ? 0 : r.unit_price, ...(r.base ? { base: r.base } : {}), ...(theirs ? { po: r.description } : {}) }))
        // a placeholder row that names more than one trade ("scrape plaster
        // paint") is dropped: keeping it would leave a dollar line sitting
        // beside the three real lines it stands for
        .filter((it) => realPrice(it.unit_price) || !doubled(it.description))
      : (f.desc || f.scope) && !(flat && doubled(f.desc || f.scope)) ? [{ description: (f.desc || f.scope).slice(0, 300), qty: 1, unit: unitFor(f.desc || f.scope), unit_price: 0 }] : [];
  // when the PO priced its own lines, that IS the deal — fill the gaps but
  // never add prep work it didn't ask for
  const poPriced = seed.some((it) => realPrice(it.unit_price));
  const reads = theirs ? priceLinesForTexts(said, { book: bk }) : [], asks = theirs ? new Set(reads.map((l) => l.key)) : undefined;
  let priced = normalizeJobLines(mergePricedLines(said, seed, bk, { fillOnly: poPriced, prepOnly: poPriced }), said.join(". "), bk, asks, said).items
    // a placeholder the list had no answer for is work still to be priced —
    // showing it as a dollar would put "$1.00" on a proposal
    .map((it) => (Number(it.unit_price) === PLACEHOLDER ? { ...it, unit_price: 0 } : it));
  // (a hallway the PO itself priced, for one building or for more: its count is the PO's own)
  if (poPriced) priced = priced.map((it) => (byTheBuilding(it.key) && rows.some((r) => r.description === it.description && realPrice(r.unit_price)) ? { ...it, counted: true } : it));
  // beside work that has its price, what no list has one for goes on the job
  // too, at no price, so it isn't missed (a line that waits already says it,
  // and a PO with its own prices is the whole deal)
  if (theirs && !unreadable && !poPriced && priced.some((it) => realPrice(it.unit_price))) for (const x of unpricedWork(said, bk)) {
    // (on the job already, in the same words or as the row that names it)
    const its = wordsOf(x.what), says = (it: JobLine): boolean => {
      const w = wordsOf(it.description);
      const same = its.every((y) => w.includes(y)) && w.every((y) => its.includes(y));
      // ("Replace kitchen sink and faucet" has the faucet's price: the sink still waits)
      if (realPrice(it.unit_price)) return same && !bk.some((p) => p.key === it.key && p.sheet && !p.description.toLowerCase().includes(x.noun));
      return same || (it.description.toLowerCase().includes(x.noun) && !otherRoom(x.what, it.description)) || (w.some((y) => !SAYS_LITTLE.test(y)) && w.every((y) => its.includes(y)));
    };
    // (…or in the row that asks for that very thing to be done)
    if (!asksForWork(x.what) && priced.some((it) => realPrice(it.unit_price) && asksForWork(it.description) && saysNoMore(x.what, it.description) && saysNoMore(it.description, x.what) && keysIn(`Replace ${x.what}`, bk, said).includes(it.key || ""))) continue;
    if (!priced.some(says)) priced.push({ description: x.what, qty: 1, unit: normUnit(unitFor(x.what)), unit_price: 0 });
  }
  // The PO's rows stand in the PO's own order, each with its words, and one that is on no line of its own ("Prime and paint
  // living room" is Primer and Paint now) stays with the next that is: it says whose door "Replace closet door" under it was
  if (theirs && !unreadable && rows.length) {
    const its = new Map<JobLine, string[]>();
    let before: string[] = [], last = priced[0];
    for (const r of rows) {
      const it = priced.find((x) => !its.has(x) && x.po === r.description);
      if (!it) { before.push(aRow(r)); continue; }
      its.set(it, [...before, aRow(r)]); last = it; before = [];
    }
    const inOrder = [...its.keys()];
    if (last && before.length) its.set(last, [...(its.get(last) || []), ...before]);
    priced = [...inOrder, ...priced.filter((x) => !inOrder.includes(x))].map((it) => { const { po: _po, ...line } = it, po = its.get(it)?.join("\n"); void _po; return po ? { ...line, po } : line; });
  }
  // (…and a PO that is a description and no rows is remembered by that)
  else if (theirs && !unreadable && priced.length && (f.desc || f.scope || "").trim()) priced = priced.map((it, i) => (i ? it : { ...it, po: (f.desc || f.scope).slice(0, 600).trim() }));
  const sub = (xs: JobLine[]) => xs.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.unit_price) || 0), 0);
  const lineSub = sub(priced);
  // the PO priced its rows and the list still added to them (the primer and
  // paint that go with plaster, a row the PO left at nothing): the papers
  // would bill more than the PO's own figure, so the office is told, in
  // words without money on them (notes are read by everyone)
  const warnings: string[] = [];
  // (a row left at $1 beside them is no price of the PO's)
  if (poPriced && Math.abs(lineSub - sub(seed.filter((it) => realPrice(it.unit_price)))) > 0.5) warnings.push("The price list added to or priced work beyond the PO's own rows: check the lines against the PO before invoicing");
  // each row of a PO is billed, and together they came to more than the whole of it reads as ("Paint bedroom", "Paint bedroom ceiling"): worth a look
  // (a 2 in the Qty box is the PO's own count, and no sign of that)
  const counted = rows.length > 1 && !poPriced ? priceLinesForTexts(said, { book: bk }) : [], said1 = (it: JobLine): number => (rows.some((r) => Number(r.qty) > 1 && r.description === it.description) ? 1 : Number(it.qty) || 0);
  // (sheet rock in the bathroom, and sheet rock in the kitchen, are two jobs)
  const twice = priced.find((it, i) => it.key && ["EACH", "ROOM", "HOUR", "SHEET"].includes(normUnit(it.unit)) && counted.some((l) => l.key === it.key) && priced.some((o, j) => j < i && o.key === it.key && (normUnit(it.unit) !== "SHEET" || samePlace(o.po || o.description, it.po || it.description)))
    && priced.filter((o) => o.key === it.key).reduce((n, o) => n + said1(o), 0) > (counted.find((l) => l.key === it.key)?.qty || 0))
    // ("Plaster bathroom ceiling 40 sq ft", "Scrape and plaster bathroom ceiling 40 sq ft": the same feet in the same place)
    || (poPriced ? undefined : priced.find((it, i) => it.key && ((normUnit(it.unit) === "SF" && Number(it.qty) > 1) || (it.key === "sheetrock" && normUnit(it.unit) === "SHEET")) && priced.some((o, j) => j < i && normUnit(o.unit) === normUnit(it.unit) && Number(o.qty) === Number(it.qty) && (o.key === it.key || [o, it].every((x) => ONE_PLASTER.includes(x.key || ""))) && samePlace(o.po || o.description, it.po || it.description))));
  if (twice) warnings.push(`Two rows of the PO may be the same work ("${noPeople(twice.description).replace(/\s+/g, " ").trim().slice(0, 60)}"): both are on the job, so check that before invoicing`);
  // (one price for the whole building, over rows that count floors or halls: a person knows how many buildings that is)
  for (const p of bk.filter((x) => byTheBuilding(x.key))) {
    const on = priced.filter((it) => it.key === p.key), halls = on.length && !on.some((it) => it.own) ? rows.filter((r) => keysIn(r.description, bk, said).includes(p.key)) : [];
    if (on.length && !on.some((it) => it.own) && said.some(moreBuildings)) warnings.push(`"${p.description}" is one price for each building, and ${on.reduce((n, it) => n + (Number(it.qty) || 0), 0)} went on: check how many buildings the PO means`);
    else if (halls.length > on.length || halls.some((r) => Number(r.qty) > 1)) warnings.push(`"${p.description}" is one price for the whole building, however many floors: if the PO means more than one building, change the quantity`);
  }
  // sheets of sheet rock and hours of an electrician: how the PO's square feet came to that many, or that the PO never said
  const goesBy = (unit: string): JobLine[] => priced.filter((it) => !it.own && realPrice(it.unit_price) && normUnit(it.unit) === unit && bk.some((p) => p.key === it.key && (p.sheet || bySheet(p))));
  const rock = goesBy("SHEET"), rockFeet = !rock.length ? 0 : Math.max(reads.find((l) => bySheet(l))?.feet || 0, seed.reduce((n, it) => n + (normUnit(it.unit) === "SF" && Number(it.qty) > 1 && keysIn(it.description, bk, said).includes("sheetrock") ? Number(it.qty) : 0), 0));
  const many = (xs: JobLine[]): number => xs.reduce((n, it) => n + (Number(it.qty) || 0), 0), feetSaid = rockFeet ? 0 : said.reduce((k, t) => Math.max(k, [...t.matchAll(FEET_OF_ROCK)].reduce((s, m) => s + n(m[1] || m[2]), 0)), 0);
  if (rockFeet) warnings.push(sheetsFor(rockFeet) === many(rock) ? `${rockFeet} sq ft of sheet rock is on the job as ${many(rock)} sheet${many(rock) === 1 ? "" : "s"} (a sheet is 4 by 8 feet)` : `The PO's ${rockFeet} sq ft of sheet rock went on the job in sheets (a sheet is 4 by 8 feet)`);
  // (one room's square feet, or its sheets, tell nothing of the next one's)
  // (nor when the PO's own columns say "1 SHEET" or "1 HOUR", as our letters do)
  const inBoxes = (u: string, key: string | undefined): number => rows.reduce((k, r) => k + (r.uom && normUnit(r.uom) === u && keysIn(r.description, bk, said).some((x) => x === key) ? Number(r.qty) || 0 : 0), 0);
  const uncounted = reads.some((l) => bySheet(l) && l.unsure && l.qty >= many(rock)) || rows.length > 1 && rock.some((it) => Number(it.qty) === 1 && rows.some((r) => r.description === it.description && !(r.uom && normUnit(r.uom) === "SHEET") && r.description.search(MEASURE) < 0 && !ONE_SHEET.test(r.description) && Number(r.qty) <= 1));
  if (rock.length && (uncounted || (!rockFeet && many(rock) === rock.length && inBoxes("SHEET", rock[0].key) !== many(rock))) && !said.some((t) => ONE_SHEET.test(t))) warnings.push("Sheet rock goes by the sheet, and the PO doesn't say how many: put in the real number");
  else if (rock.length && ((feetSaid > 0 && sheetsFor(feetSaid) !== many(rock)) || Math.max(0, ...said.map(sheetsCounted)) > many(rock))) warnings.push(`The PO says how much sheet rock in more than one place, and ${many(rock)} sheet${many(rock) === 1 ? "" : "s"} went on: check that it is the right number`);
  if (!poPriced && rows.some((r) => noSheets(r) && Number(r.qty) > many(rock))) warnings.push("The PO counts sheets of sheet rock that it only wants painted or plastered, so none of those went on: add them if they are to be new");
  const byHours = goesBy("HOUR");
  if (byHours.length && many(byHours) === byHours.length && inBoxes("HOUR", byHours[0].key) !== many(byHours) && !said.some((x) => ONE_HOUR.test(x))) warnings.push(`"${bk.find((p) => p.key === byHours[0].key)?.description}" goes by the hour, and the PO doesn't say how many: put in the real number`);
  // ("bedroom walls" on an HQS PO: every wall is billed, and the PO doesn't make clear how many. Or its Qty box has a number that can't be walls)
  const boxed = rows.filter((r) => aWall(r) && (!fewWalls(r) || (withCeiling(r.description) && r.qty > 2 && r.qty !== 5))).map((r) => ({ n: r.qty, keys: keysIn(r.description, bk, said) }));
  const walls = reads.filter((l) => /^hqs_[a-z]+_wall/.test(l.key)).flatMap((l) => {
    const on = priced.filter((it) => it.key === l.key && !it.own && realPrice(it.unit_price)), n = on.reduce((k, it) => k + it.qty, 0);
    return n && (l.unsure || boxed.some((r) => r.n !== n && r.keys.includes(l.key))) ? [`${n} went on for "${l.description.split(":")[0]}"`] : [];
  });
  if (walls.length) warnings.push(`Walls are billed one by one, and the PO isn't clear on how many there are: ${walls.join(" and ")}. Put in the real number`);
  // ("electrician 2 hours to replace light fixture": the fixture has a price of its own as well)
  const wired = byHours.length ? priced.find((it) => realPrice(it.unit_price) && /^chime$|_(?:gfi|outlet|fan|wiring|bulb|breaker|detector|switch|light)/.test(it.key || "")) : undefined;
  if (wired) warnings.push(`"${bk.find((p) => p.key === wired.key)?.description || wired.description}" has its own price: if the electrician's hours are for that, take one of the two off`);
  const newCabinet = theirs && priced.some((it) => it.key === "fb_cabinet");
  if (newCabinet && !priced.some((it) => /^hqs_kitchen_cabinet_/.test(it.key || "")) && said.some(partsApart))
    warnings.push("The PO names a cabinet's doors, drawers or pulls as well as a new cabinet: the new cabinet is on the job, so add the others by hand if they are another cabinet's");
  // (the row "Closet door" under "Paint closet door" is painted, and no door to add)
  if ([f.desc, f.scope, ...(theirs ? [inRows] : rows.map((r) => r.description))].map((x) => sameDoor(x || "", said, theirs)).some((x) => asksInsideDoor(newCabinet ? noCabinetDoor(askedFor(x || "")) : askedFor(x || ""))) && !priced.some((it) => isInsideDoor(it.key) || ((!it.key || it.own || !realPrice(it.unit_price) || it.key.startsWith("own:")) && asksInsideDoor(`${it.description} missing`))))
    warnings.push("The PO asks for a door inside the apartment, and the price list has no line for it: add that one by hand");
  // a line of their own beside one of the sheet's that says the same thing may be the one job, twice
  // (a whole room's price has its walls and its ceiling in it)
  const names = (x: JobLine): string[] => (isFlat(x.key) ? bk.filter((p) => isFlat(p.key) && roomOf(p.key) === roomOf(x.key || "")).map((p) => p.description) : bk.some((p) => p.key === x.key && p.sheet) ? [x.description] : []);
  const twin = priced.find((it) => it.key?.startsWith("own:") && new RegExp(bk.find((p) => p.key === it.key)?.words || "$^", "i").test(priced.flatMap(names).join("\n")));
  if (twin) warnings.push(`"${twin.description}" may be the same work as another line on the job: check that before invoicing`);
  const keepPrinted = amount > PLACEHOLDER && !placeholderPo;
  return { items: priced, amount: keepPrinted || lineSub <= 0 ? amount : Math.round(lineSub * (1 + (f.taxPct ?? 8.875) / 100) * 100) / 100, warnings };
}
