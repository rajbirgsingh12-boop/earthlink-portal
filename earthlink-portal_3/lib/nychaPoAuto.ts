// What the portal does with a NYCHA PO on its own: finds the proposal it came
// from, types up its work order and keeps that on the release, next to
// NYCHA's own PDF. The POs tab does all of it by hand too, and a release saved
// on the Releases tab, or made from a proposal on the Proposals tab, gets the
// same through settlePo. Nothing here stands in the way of a save: whatever goes wrong,
// the release is there exactly as it would be without it.
//
// The rule about money is lib/nychaPo's: a proposal is tied to its PO by name,
// in the PO's notes, and the invoice and the Statement of Services print the
// PO's own lines, at the prices on them.
import { sb } from "./supabase";
import { forget } from "./cache";
import { prettyDate } from "./docs";
import { logoBytes, pdfBlob, plain, shelfName, type WoMade } from "./workOrderAuto";
import { buildNychaWorkOrderPdf, nychaPaperName, type NychaPaper } from "./nychaWorkOrderPdf";
import {
  NO_PROPOSAL, PAPER_FOLDER, SIGNED_FOLDER, atOffice, isHours, isIso, isoOf, linesOf, noPrices, nychaIn, officeOf, pairUp, paperItems, poNumberOf, qtyByCode, qtyOfMap, readWords, relKey, relVariants, sameJob, sameMoney, sameName, sameQty,
  sheetDev, sheetTaken, sheetWhere, unmarked, whereOf, workOf, writeWords,
  type PoCard, type PoFile, type PoLine, type PoRelease, type PoSheet, type PoWords,
} from "./nychaPo";
import { sameDev } from "./nychaSite";

// what a PO is read with: never the crew's hours or the invoice's lines
export const REL_COLS = "id,contract_id,rel_number,location,address,buildings,ticket,amount,notes,attachments,received,canceled,payroll_done,invoice_sent,paid_date,date_completed,created_at";
export const SHEET_COLS = "id,number,contract_id,status,job,development,address,apt,stairhall,release_number,nycha_staff,total,created_at";
// the Releases tab paints its remembered rows first: after a change made here they would be a beat behind
export const releasesChanged = () => forget("rel:rows:");
export const sheetsChanged = () => forget("prop:list");

const text = (v: unknown) => (v === null || v === undefined ? "" : String(v)).trim();
const missingColumn = (m: string) => /column|schema cache/i.test(m);
// a database from before the labor and address columns takes the rest
const stripNew = (o: Record<string, unknown>) => { const { labor_breakdown: _b, labor_hours: _h, address: _a, ...rest } = o; void _b; void _h; void _a; return rest; };
// (a write the database lets through on no row at all, the release deleted or
// the person not allowed, says no error: only a row that comes back is a save)
export const writeRelease = async (id: string, patch: Record<string, unknown>): Promise<boolean> => {
  let { data, error } = await sb().from("releases").update(patch).eq("id", id).select("id");
  if (error && missingColumn(error.message)) ({ data, error } = await sb().from("releases").update(stripNew(patch)).eq("id", id).select("id"));
  releasesChanged();
  return !error && (data || []).length > 0;
};
// one release's whole row, as it is now
type Row = PoRelease & { labor_hours?: unknown };
export const rowOf = async (id: string): Promise<Row | null> => {
  const { data, error } = await sb().from("releases").select("*").eq("id", id).maybeSingle();
  return error || !data ? null : (data as Row);
};
export const createRelease = async (row: Record<string, unknown>): Promise<PoRelease | null> => {
  let { data, error } = await sb().from("releases").insert(row).select().single();
  if (error && missingColumn(error.message)) ({ data, error } = await sb().from("releases").insert(stripNew(row)).select().single());
  releasesChanged();
  return error || !data ? null : (data as PoRelease);
};
export const paperDay = (v: string | null | undefined): string => {
  const s = text(v);
  if (!isIso(s.slice(0, 10))) return s; // typed by hand ("8/14/26"): printed the way it was written
  const out = prettyDate(s.slice(0, 10));
  return /\d{4}$/.test(out) ? out : "";
};

// ---- the paper ----
export const paperOf = (o: { release?: PoRelease | null; sheet?: PoSheet | null; contract?: string | null; lines: PoLine[]; work?: string }): NychaPaper => {
  const r = o.release, s = o.sheet, words = readWords(r?.notes);
  const typed = text(s?.release_number);
  return {
    poNumber: r ? poNumberOf(o.contract, r.rel_number) : typed ? poNumberOf(o.contract, typed) : "",
    proposal: text(s?.number),
    workOrder: plain(text(r?.ticket)),
    dateCompleted: paperDay(r?.date_completed),
    development: plain(text(r?.location) || text(s?.development)),
    address: plain((r && !atOffice(r) ? whereOf(r) : "") || sheetWhere(s)),
    person: plain(words.person.split(",")[0]),
    work: plain(noPrices(workOf(r, s) || o.work || "")),
    items: paperItems(words.items.map((x) => plain(noPrices(x))), o.lines.map((l) => ({ ...l, description: plain(text(l.description)) }))),
    listed: !words.items.length,
    remarks: "",
  };
};
export async function makePaper(w: NychaPaper): Promise<{ blob: Blob; name: string }> {
  const bytes = await buildNychaWorkOrderPdf(w, await logoBytes());
  return { blob: pdfBlob(bytes), name: nychaPaperName(w) };
}

export const filesOf = async (releaseId: string): Promise<PoFile[] | null> => {
  const { data, error } = await sb().from("releases").select("attachments").eq("id", releaseId).single();
  if (error || !data) return null;
  const list = (data as { attachments?: unknown }).attachments;
  return Array.isArray(list) ? (list as PoFile[]).filter((a) => a && typeof a.path === "string") : [];
};
const isPaper = (a: PoFile) => a.path.includes(PAPER_FOLDER);
// The list of a PO's files, written. When the answer is lost on the way the
// list may still have landed, so it is read again before anybody takes back the
// file it names: true when it is there, false when it isn't, null when nobody can say.
export const listFiles = async (releaseId: string, patch: { attachments: PoFile[]; date_completed?: string }, path: string): Promise<boolean | null> => {
  const { data, error } = await sb().from("releases").update(patch).eq("id", releaseId).select("id");
  releasesChanged();
  if (!error) return (data || []).length > 0;
  const now = await filesOf(releaseId).catch(() => null);
  return now ? now.some((a) => a.path === path) : null;
};
// a new place in storage every time: a file under a release can be put up and
// taken down but never written over (only pact/<job>/made/ allows that)
const stamp = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36).padStart(2, "0")}`;
// One work order to a PO: the new copy goes up, the list takes it in place of
// the old one, and only then the old one comes off the shelf. If the list
// can't be read or written the new file comes back off, and nothing changed.
export async function keepPaper(releaseId: string, blob: Blob, name: string, opts: { onlyIfNone?: boolean } = {}): Promise<WoMade> {
  try {
    const before = await filesOf(releaseId);
    if (!before) return "failed";
    if (opts.onlyIfNone && before.some(isPaper)) return "already";
    const path = `${releaseId}${PAPER_FOLDER}${stamp()}/${shelfName(name)}`;
    const { error } = await sb().storage.from("docs").upload(path, blob, { contentType: "application/pdf" });
    if (error) return "failed";
    const undo = async () => { try { await sb().storage.from("docs").remove([path]); } catch { /* best effort */ } };
    // read again: a photo or the PO itself may have landed on it meanwhile
    const now = await filesOf(releaseId);
    if (!now) { await undo(); return "failed"; }
    if (opts.onlyIfNone && now.some(isPaper)) { await undo(); return "already"; }
    const old = now.filter(isPaper);
    const on = await listFiles(releaseId, { attachments: [...now.filter((a) => !isPaper(a)), { name, path }] }, path);
    if (!on) { if (on === false) await undo(); return "failed"; }
    if (old.length) { try { await sb().storage.from("docs").remove(old.map((a) => a.path)); } catch { /* it harms nothing where it is */ } }
    return "kept";
  } catch { return "failed"; }
}

// ---- reading a PO whole ----
export interface WholePo { release: PoRelease; contract: string; lines: PoLine[]; sheets: PoSheet[]; sheet: PoSheet | null; tie: PoCard["tie"] }
export const readLines = async (releaseId: string): Promise<PoLine[] | null> => {
  const { data, error } = await sb().from("release_items").select("line,code,description,qty,uom").eq("release_id", releaseId).order("line");
  return error ? null : ((data || []) as PoLine[]);
};
export async function readPo(releaseId: string): Promise<WholePo | null> {
  const { data, error } = await sb().from("releases").select(REL_COLS).eq("id", releaseId).single();
  if (error || !data) return null;
  const release = data as unknown as PoRelease;
  // its proposal: the one carrying its number, or the one its notes name
  const said = readWords(release.notes).proposal, simple = (v: string) => /^[A-Za-z0-9-]+$/.test(v);
  const numbers = relVariants(release.rel_number).filter(simple);
  const either = [numbers.length ? `release_number.in.(${numbers.join(",")})` : "", simple(said) && said.toLowerCase() !== NO_PROPOSAL ? `number.eq.${said}` : ""].filter(Boolean).join(",");
  const [{ data: c }, lines, tied] = await Promise.all([
    sb().from("contracts").select("number").eq("id", release.contract_id).single(),
    readLines(releaseId),
    either ? sb().from("proposals").select(SHEET_COLS).eq("contract_id", release.contract_id).or(either) : Promise.resolve({ data: [], error: null }),
  ]);
  if (!lines || tied.error) return null; // half a PO is no PO: a paper without its items, or a second proposal tied to it
  const sheets = (tied.data || []) as unknown as PoSheet[], pair = pairUp([release], sheets).get(release.id);
  return { release, contract: text((c as { number?: string } | null)?.number), lines, sheets, sheet: pair?.sheet || null, tie: pair?.tie || "" };
}

// what the work is on a PO, in words. For the Statement of Services and the
// crew's texts, which start from them.
export async function poWork(releaseId: string): Promise<string> {
  try { const po = await readPo(releaseId); return po ? workOf(po.release, po.sheet) : ""; } catch { return ""; }
}

// ---- tying a proposal to its PO ----
// The words alone: the PO's notes name the proposal, and the proposal stops
// waiting ("In a release"). What NYCHA is billed stays NYCHA's own lines.
//
// All of a PO's words are one text, read and written whole. So on this phone
// they are saved one after another, each reading what the one before it wrote,
// and a text that another phone or the crew's own message changed in between is
// read again instead of written over. `change` may look at what is there now,
// and call it off (null).
const turns = new Map<string, Promise<unknown>>();
const inTurn = <T,>(id: string, f: () => Promise<T>): Promise<T> => {
  const mine = (turns.get(id) || Promise.resolve()).then(f), quiet = mine.then(() => null, () => null);
  turns.set(id, quiet);
  void quiet.then(() => { if (turns.get(id) === quiet) turns.delete(id); });
  return mine;
};
type Change = Partial<PoWords> | ((now: PoWords) => Partial<PoWords> | null);
export const saveWords = (releaseId: string, change: Change): Promise<{ notes: string } | null> => inTurn(releaseId, async () => {
  let last: string | null | undefined;
  for (let tries = 0; tries < 4; tries += 1) {
    const { data, error } = await sb().from("releases").select("notes").eq("id", releaseId).maybeSingle();
    if (error || !data) return null;
    const raw = (data as { notes?: string | null }).notes ?? null, was = raw || "";
    if (tries && raw === last) return null; // nobody changed it, and it still isn't taken: not this person's to write
    last = raw;
    const next = typeof change === "function" ? change(readWords(was)) : change;
    if (!next) return null;
    const notes = writeWords(was, next);
    if (notes === was) return { notes };
    const put = sb().from("releases").update({ notes }).eq("id", releaseId);
    // (a very long text doesn't fit in the question, and is written as it is)
    const { data: hit, error: e2 } = await (raw === null ? put.is("notes", null) : encodeURIComponent(was).length < 3000 ? put.eq("notes", was) : put).select("id");
    if (e2) return null;
    if ((hit || []).length) { releasesChanged(); return { notes }; }
  }
  return null;
});
const setSheet = async (id: string, patch: Record<string, unknown>): Promise<boolean> => {
  const { data, error } = await sb().from("proposals").update(patch).eq("id", id).select("id");
  sheetsChanged();
  return !error && (data || []).length > 0;
};
// ---- the lines ----
export type Item = { line: number; code: string; description: string; qty: number; uom: string; unit_price: number; amount: number };
export const hoursOf = (items: Item[]) => ({
  labor_hours: items.filter((it) => isHours(it.uom)).reduce((s, it) => s + it.qty, 0),
  labor_breakdown: items.filter((it) => isHours(it.uom)).map((it) => ({ cls: it.description.replace(/,?\s*Regular Hours/i, "").trim(), hours: it.qty })),
});
const sumOf = (items: Item[]) => items.reduce((s, it) => s + it.amount, 0);
// what a proposal bills, off the contract's price book (the quantities are the proposal's, the words and prices the book's)
export async function sheetItems(sheetId: string, contractId: string): Promise<{ items: Item[]; missing: number } | null> {
  const { data, error } = await sb().from("proposals").select("qty_map").eq("id", sheetId).single();
  if (error || !data) return null;
  const qty = (data as { qty_map?: Record<string, number> | null }).qty_map || {};
  const codes = Object.keys(qty).filter((k) => Number(qty[k]) > 0);
  if (!codes.length) return { items: [], missing: 0 };
  const { data: book, error: e2 } = await sb().from("contract_items").select("line,code,description,uom,unit_price").eq("contract_id", contractId).in("code", codes).order("line");
  if (e2) return null;
  const items = ((book || []) as { line: number; code: string; description: string; uom: string; unit_price: number }[]).map((b) => {
    const q = Number(qty[b.code]) || 0, price = Number(b.unit_price) || 0;
    return { line: Number(b.line) || 0, code: b.code, description: b.description || "", uom: b.uom || "EA", qty: q, unit_price: price, amount: q * price };
  });
  return { items, missing: codes.filter((c) => !items.some((it) => it.code === c)).length };
}
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const takeOut = async (ids: string[]): Promise<boolean> => {
  for (let i = 0; i < ids.length; i += 200) {
    let gone = false;
    for (let tries = 0; tries < 3 && !gone; tries += 1) {
      if (tries) await wait(700 * tries);
      const { error } = await sb().from("release_items").delete().in("id", ids.slice(i, i + 200));
      gone = !error;
    }
    if (!gone) return false;
  }
  return true;
};
// These lines take the place of the ones on the PO. The new ones go in before
// the old ones come out, so a dropped signal never leaves a PO with none. The
// invoice adds up every line that is there, so old ones that wouldn't come out
// ("twice") have to be said out loud; the next upload clears them.
export async function setLines(releaseId: string, items: Item[]): Promise<"in" | "failed" | "twice"> {
  if (!items.length) return "in";
  const { data: old, error } = await sb().from("release_items").select("id").eq("release_id", releaseId);
  if (error) return "failed";
  const { error: e2 } = await sb().from("release_items").insert(items.map((it) => ({ release_id: releaseId, line: it.line, code: it.code, description: it.description, qty: it.qty, uom: it.uom, unit_price: it.unit_price, amount: it.amount })));
  if (e2) return "failed";
  if (!(await takeOut(((old || []) as { id: string }[]).map((x) => x.id)))) return "twice";
  // two phones putting the same PO up in the same moment each leave a set: of
  // the lines that are the same the first ones stay, whichever phone looks
  const { data: now } = await sb().from("release_items").select("id,line,code,qty,unit_price").eq("release_id", releaseId).order("id");
  const rows = (now || []) as { id: string; line: number; code: string; qty: number; unit_price: number }[];
  if (rows.length > items.length) {
    const key = (x: { line: unknown; code: unknown; qty: unknown; unit_price: unknown }) => [Number(x.line) || 0, text(x.code), Number(x.qty) || 0, Number(x.unit_price) || 0].join("|");
    const left = new Map<string, number>();
    for (const it of items) left.set(key(it), (left.get(key(it)) || 0) + 1);
    const extra = rows.filter((r) => { const n = left.get(key(r)); if (n === undefined) return false; left.set(key(r), n - 1); return n < 1; });
    if (!(await takeOut(extra.map((x) => x.id))) || rows.length - extra.length > items.length) return "twice";
  }
  return "in";
}
// A proposal that carries the PO's number is what the invoice goes by: its
// quantities at today's price book. Is that the PO's own lines and total? Null
// when it can't be read.
export async function billsTheSame(release: PoRelease, sheet: PoSheet, lines: { code?: unknown; qty?: unknown }[]): Promise<boolean | null> {
  const got = await sheetItems(sheet.id, release.contract_id);
  if (!got) return null;
  if (!got.items.length) return true; // nothing on it: the PO's own lines are printed
  return sameMoney(sumOf(got.items), release.amount) && (!lines.length || sameQty(qtyByCode(got.items), qtyByCode(lines)));
}

// Tie them. The PO names the proposal in its notes ("notes"), and the proposal
// stops waiting. One that carries the PO's number already keeps it ("number");
// another number on it was a slip or is old news, and comes off: the PO that
// really has that number would be billed by this proposal.
// The PO takes what it is missing from the proposal: where the work is, and
// lines, when it has none and they come to its own amount. `lines` says whose
// lines are on it: its own, the proposal's, or none yet.
export interface Tied { how: "number" | "notes"; lines: "own" | "sheet" | "none" }
export async function tie(release: PoRelease, sheet: PoSheet): Promise<Tied | null> {
  const already = !!text(sheet.release_number) && relKey(sheet.release_number) === relKey(release.rel_number) && sheet.contract_id === release.contract_id;
  if (!(await saveWords(release.id, { proposal: already ? "" : sheet.number }))) return null;
  if (!(await setSheet(sheet.id, { status: "approved", ...(!already && text(sheet.release_number) ? { release_number: "" } : {}) }))) return null;
  const how = already ? "number" : "notes";
  await offCanceled(release, sheet);
  if (release.received) return { how, lines: "own" }; // settled: only the name
  await placeOnto(release.id, sheet);
  return { how, lines: await linesOnto(release, sheet) };
}
// a PO that came off the contract's Excel sheet, or whose lines never made it, has nothing to bill by
async function linesOnto(release: PoRelease, sheet: PoSheet): Promise<Tied["lines"]> {
  const [lines, r] = await Promise.all([readLines(release.id), rowOf(release.id)]);
  if (!lines || !r) return "own";
  if (lines.length) return linesOf(r) ? "sheet" : "own";
  const amount = Number(r.amount) || 0;
  if (amount > 0 && !sameMoney(amount, sheet.total)) return "none";
  const got = await sheetItems(sheet.id, sheet.contract_id || release.contract_id);
  if (!got || !got.items.length || got.missing || (amount > 0 && !sameMoney(amount, sumOf(got.items)))) return "none";
  return (await goBySheet(release, sheet)) ? "sheet" : "none";
}
const hoursIn = (lines: PoLine[]) => lines.filter((l) => isHours(l.uom)).reduce((s, l) => s + (Number(l.qty) || 0), 0);
// The proposal's own lines and total on a PO NYCHA's PDF isn't in for. `was`:
// the wrong proposal all of the PO came from, so its place goes too. Hours
// somebody typed stay: only the old lines' own are written over.
export async function goBySheet(release: PoRelease, sheet: PoSheet, was: PoSheet | null = null): Promise<boolean> {
  const [got, r, old] = await Promise.all([sheetItems(sheet.id, sheet.contract_id || release.contract_id), rowOf(release.id), readLines(release.id)]);
  if (!got || !got.items.length || got.missing || !r || !old || r.received) return false;
  const typed = Number(r.labor_hours) || 0, hours = !typed || typed === hoursIn(old) ? hoursOf(got.items) : {};
  if ((await setLines(release.id, got.items)) !== "in") return false;
  // (a box holding what the wrong one put there, or nothing)
  const put = oneLine(readWords(r.notes).place), from = sheetWhere(was), where = sheetWhere(sheet);
  const its = (v: unknown, of: string) => !text(v) || (!!of && oneLine(v) === oneLine(of)) || (!!put && oneLine(v) === put);
  const place = !was ? {} : {
    ...(its(r.location, text(was.development)) ? { location: text(sheet.development) } : {}),
    ...(its(r.address, from) ? { address: where } : {}), ...(its(r.buildings, from) ? { buildings: where } : {}),
  };
  if (!(await writeRelease(release.id, { amount: sumOf(got.items), ...hours, ...place }))) return false;
  return !!(await saveWords(release.id, was || readWords(r.notes).madeFrom ? { madeFrom: sheet.number, linesFrom: "" } : { linesFrom: sheet.number }));
}
// "Not that one", on a PO that was made from it: its lines go with it, and,
// when nothing else was known, its total and its place
async function clearSheet(r: Row, sheet: PoSheet, all: boolean): Promise<boolean> {
  const { data, error } = await sb().from("release_items").select("id,uom,qty,amount").eq("release_id", r.id);
  const lines = (data || []) as (PoLine & { id: string; amount?: unknown })[];
  if (error || !(await takeOut(lines.map((x) => x.id)))) return false;
  const its = (v: unknown, from: string) => !!from && oneLine(v) === oneLine(from), where = sheetWhere(sheet);
  const patch = {
    ...(Number(r.labor_hours) && Number(r.labor_hours) === hoursIn(lines) ? { labor_hours: 0, labor_breakdown: [] } : {}),
    ...(all && sameMoney(r.amount, lines.reduce((s, l) => s + (Number(l.amount) || 0), 0)) ? { amount: 0 } : {}),
    ...(all && its(r.location, text(sheet.development)) ? { location: "" } : {}), ...(its(r.address, where) ? { address: "" } : {}), ...(its(r.buildings, where) ? { buildings: "" } : {}),
  };
  return (!Object.keys(patch).length || (await writeRelease(r.id, patch))) && !!(await saveWords(r.id, { madeFrom: "", linesFrom: "" }));
}
// The address on NYCHA's PDF is its ship-to, the development's office. The
// proposal says where the work is, so a PO still showing the office (or no
// address) takes the proposal's: the crew's texts and the work order go by it.
// What another proposal put there goes too, or this one before it was corrected
// ([Place] in the notes is which). An address somebody typed is never written over.
const oneLine = (v: unknown) => text(v).replace(/\s+/g, " ");
// `added`: Add to release has just put it there.
async function placeOnto(releaseId: string, sheet: PoSheet, added = false): Promise<boolean> {
  const r = await rowOf(releaseId);
  if (!r || r.received) return false;
  const words = readWords(r.notes), ship = officeOf(r), put = oneLine(words.place), where = oneLine(sheetWhere(sheet));
  const is = oneLine(r.address), theirs = [ship, put, where && unmarked(words) ? is : ""].filter(Boolean), open = (v: unknown) => !text(v) || theirs.includes(oneLine(v));
  // (an apartment and nothing else doesn't take the place of NYCHA's office)
  const to = open(is) ? (text(sheet.address) ? where : ship || where) : is;
  const patch: Record<string, unknown> = {
    ...(!text(r.location) && text(sheet.development) ? { location: text(sheet.development) } : {}),
    ...(is !== to ? { address: to, ...(open(r.buildings) ? { buildings: to } : {}) } : {}),
  };
  const done = Object.keys(patch).length > 0 && (await writeRelease(releaseId, patch)), now = done && "address" in patch ? to : is;
  // whose it is now: one somebody typed keeps its note. (The same address on a PO whose PDF came in before the ship-to was kept can be NYCHA's)
  const mark = where && now === where ? (added || now !== is || ship || !nychaIn(r) ? where : put) : now === is ? put : "";
  if (mark !== put) await saveWords(releaseId, { place: mark, ...(ship ? { shipTo: ship } : {}) });
  return done;
}
// The wrong proposal taken off: its address goes with it, and NYCHA's own is
// back. (On a PO whose PDF came in before the ship-to was kept, the same address
// can be NYCHA's: there it stays.)
async function unplace(releaseId: string, sheet: PoSheet): Promise<void> {
  const r = await rowOf(releaseId);
  if (!r || r.received) return;
  const { shipTo: ship, place } = readWords(r.notes), where = oneLine(sheetWhere(sheet));
  const its = (v: unknown) => !!text(v) && ((!!place && oneLine(v) === oneLine(place)) || (oneLine(v) === where && (!!ship || !nychaIn(r))));
  if (!its(r.address)) return; // (typed: it stays, and so does the note of it)
  if ((await writeRelease(releaseId, { address: ship, ...(its(r.buildings) ? { buildings: ship } : {}) })) && place) await saveWords(releaseId, { place: "" });
}
// The release a proposal carried the number of till now is still here, with the
// lines it has. `bare`: it has none, and no other proposal, so there is nothing
// left to bill it by. With NYCHA's own lines on it the proposal's address goes too;
// with the proposal's lines or its name still there it stays, and whose it is is written down.
export interface Left { no: string; bare: boolean }
async function leftAt(release: PoRelease, sheet: PoSheet, number: unknown): Promise<Left | null> {
  const no = relKey(number);
  if (!no || no === relKey(release.rel_number)) return null;
  const { data } = await sb().from("releases").select(REL_COLS).eq("contract_id", release.contract_id).in("rel_number", relVariants(no));
  const one = ((data || []) as unknown as PoRelease[]).find((r) => !r.canceled && r.id !== release.id);
  if (!one) return null;
  const words = readWords(one.notes), where = oneLine(sheetWhere(sheet));
  if (nychaIn(one) && !words.madeFrom && !words.linesFrom && !sameName(words.proposal, sheet.number) && !text(one.invoice_sent)) await unplace(one.id, sheet);
  else if (!one.received && where && !words.place && oneLine(one.address) === where && (words.shipTo || !nychaIn(one))) await saveWords(one.id, { place: where });
  const lines = await readLines(one.id);
  if (!lines || lines.length) return { no, bare: false };
  const { data: more } = await sb().from("proposals").select("id").eq("contract_id", release.contract_id).in("release_number", relVariants(no)).limit(1);
  return { no, bare: !(more || []).length };
}
// The other POs a proposal is on: the one whose number it carries, and those that name it
export async function onOthers(release: PoRelease, sheet: PoSheet): Promise<string[]> {
  const from = () => sb().from("releases").select("id,rel_number,notes,canceled").eq("contract_id", release.contract_id).neq("id", release.id);
  const own = text(sheet.release_number), [named, carried] = await Promise.all([from().ilike("notes", `%${sheet.number}%`), own ? from().in("rel_number", relVariants(own)) : null]);
  const rows = (x: { data: unknown } | null) => ((x?.data || []) as Pick<PoRelease, "id" | "rel_number" | "notes" | "canceled">[]).filter((r) => !r.canceled);
  return Array.from(new Set([...rows(carried), ...rows(named).filter((x) => sameName(readWords(x.notes).proposal, sheet.number))].map((x) => relKey(x.rel_number))));
}
// It has its PO now. One of NYCHA's that was canceled before that lets go of it,
// words and address, so it isn't another job's if it ever comes back. (One that
// was made from this proposal is all of it: when NYCHA's PDF for that number
// comes, settlePo sees it is on another PO.)
async function offCanceled(release: PoRelease, sheet: PoSheet): Promise<void> {
  const { data } = await sb().from("releases").select("id,notes").eq("contract_id", release.contract_id).eq("canceled", true).eq("received", false).neq("id", release.id).ilike("notes", `%${sheet.number}%`);
  for (const r of (data || []) as Pick<PoRelease, "id" | "notes">[]) {
    const { proposal, madeFrom, linesFrom } = readWords(r.notes);
    if (sameName(proposal, sheet.number) && !madeFrom && !linesFrom) { await unplace(r.id, sheet); await saveWords(r.id, { proposal: "" }); }
  }
}
// it waits for its PO again, unless it is on another one still
async function waitAgain(release: PoRelease, sheet: PoSheet): Promise<"waits" | "elsewhere" | "failed"> {
  if ((await onOthers(release, sheet)).length) return "elsewhere";
  return (await setSheet(sheet.id, { status: "draft" })) ? "waits" : "failed"; // (what the rest of the portal calls one with no release yet)
}
// Every proposal carrying the PO's number lets go of it: the invoice would take
// the next one that has it. `mine` is the one the PO goes with. Another version
// of that same sheet only loses the number, and so does one NYCHA turned down;
// a proposal of its own waits for its PO again, and is named, so it is never
// just gone. Null when it couldn't be done.
async function dropNumber(release: PoRelease, mine: PoSheet, itKeeps = false): Promise<string[] | null> {
  let ask = sb().from("proposals").update({ release_number: "" }).eq("contract_id", release.contract_id).in("release_number", relVariants(release.rel_number));
  if (itKeeps) ask = ask.neq("id", mine.id);
  const { data, error } = await ask.select(SHEET_COLS);
  sheetsChanged();
  if (error) return null;
  const back: string[] = [];
  for (const s of (data || []) as unknown as PoSheet[]) {
    if (s.id === mine.id || text(s.status) === "declined" || sameJob(s, mine)) continue;
    if (!sheetTaken(s) || (await waitAgain(release, s)) === "waits") back.push(s.number);
  }
  return back;
}
export type TieKind = PoCard["tie"];
// The proposal comes off the PO: its number, its address, and its lines while
// they are all the PO has (`leave`: they are written over already). `to`: the
// one that takes its place. It waits for its own PO again, unless that is a
// newer version of the same sheet.
async function letGo(release: PoRelease, sheet: PoSheet, how: TieKind, leave = false, to: PoSheet | null = null): Promise<boolean> {
  if (how !== "number" && how !== "notes") return true;
  await unplace(release.id, sheet);
  if (!leave) {
    const r = await rowOf(release.id);
    if (!r || (sameName(linesOf(r), sheet.number) && !(await clearSheet(r, sheet, !!readWords(r.notes).madeFrom)))) return false;
  }
  if (how === "number" && !(await dropNumber(release, to || sheet, !!to))) return false;
  return (!!to && sameJob(sheet, to)) || (await waitAgain(release, how === "number" ? { ...sheet, release_number: "" } : sheet)) !== "failed";
}
// "Not this proposal": the PO goes without one, and the proposal waits again
export async function untie(release: PoRelease, sheet: PoSheet, how: TieKind): Promise<boolean> {
  return !!(await saveWords(release.id, { proposal: NO_PROPOSAL })) && letGo(release, sheet, how);
}
// Another proposal picked by hand: the one it had lets go first. A PO that was
// made from that one is made from this one now.
export async function retie(release: PoRelease, was: PoSheet | null, how: TieKind, to: PoSheet): Promise<Tied | null> {
  if (was && was.id !== to.id && (how === "number" || how === "notes")) {
    const r = await rowOf(release.id);
    if (!r) return null;
    const took = sameName(linesOf(r), was.number) && (await goBySheet(r, to, readWords(r.notes).madeFrom ? was : null));
    if (!(await letGo(release, was, how, took, to))) return null;
  }
  return tie(release, to);
}
// The proposal carries the PO's number but bills something else: from here on
// the PO only borrows its words, and the invoice and the SOS print the PO's own
// lines. With none on it there would be nothing left to bill by, so then the
// number stays (null). Else: the other proposals that had it too and wait again.
export async function goByNycha(release: PoRelease, sheet: PoSheet): Promise<string[] | null> {
  const lines = await readLines(release.id);
  if (!lines?.length || !(await saveWords(release.id, { proposal: sheet.number }))) return null;
  const back = await dropNumber(release, sheet);
  return back && (await setSheet(sheet.id, { status: "approved" })) ? back : null;
}
// Add to release, on one that is here with another amount and stays as it is:
// the proposal goes with it for its words. Its own lines are what it is billed
// by, whatever proposal carried its number; with no lines of its own, this one
// carries the number and is billed by ("sheet"). `back`: the proposals that were
// on it before and wait for their own PO again, and take their address along.
// `also`: the other releases it is on, `left`: the one it was on till now.
export async function tieAsIs(releaseId: string, sheet: PoSheet): Promise<{ how: "lines" | "sheet"; back: string[]; also: string[]; left: Left | null } | null> {
  const po = await readPo(releaseId);
  if (!po || (po.release.canceled && !(await writeRelease(releaseId, { canceled: false })))) return null;
  const how = po.lines.length ? "lines" : "sheet", number = how === "sheet" ? relKey(po.release.rel_number) : "", had = po.sheet;
  // (another number still on it would have that release billed by this proposal)
  if (!(await setSheet(sheet.id, { release_number: number }))) return null;
  if (had && had.id !== sheet.id && (po.tie === "number" || po.tie === "notes")) await unplace(releaseId, had);
  const back = (await tie(po.release, { ...sheet, contract_id: po.release.contract_id, release_number: number })) && (await dropNumber(po.release, sheet, !!number));
  if (!back) return null;
  if (had && had.id !== sheet.id && po.tie === "notes" && !sameJob(had, sheet) && (await waitAgain(po.release, had)) === "waits") back.push(had.number);
  const also = await onOthers(po.release, { ...sheet, release_number: number }), left = await leftAt(po.release, sheet, sheet.release_number);
  return { how, back: Array.from(new Set(back)), also, left: left && also.includes(left.no) ? null : left };
}

// The one proposal a PO that just came in was made from: the same contract,
// the same lines, the same total, not another development, and written before
// NYCHA's PO, not half a year before it. Two that fit are no answer. One that
// NYCHA had turned down is the answer when nothing else is: they came around.
const DAY = 86_400_000;
export async function findSheet(release: PoRelease, lines: PoLine[], ordered: string): Promise<PoSheet | null> {
  const amount = Number(release.amount) || 0;
  if (!(amount > 0) || !lines.length) return null;
  const { data, error } = await sb().from("proposals").select(`${SHEET_COLS},qty_map`).eq("contract_id", release.contract_id)
    .gte("total", amount - 0.05).lte("total", amount + 0.05).order("created_at", { ascending: false }).limit(60);
  if (error || !data) return null;
  const want = qtyByCode(lines);
  const came = Date.parse(ordered ? `${ordered}T23:59:59` : release.created_at || "") || Date.now();
  const fit = (data as unknown as (PoSheet & { qty_map?: Record<string, unknown> | null })[]).filter((s) => {
    if (text(s.release_number) || sheetTaken(s)) return false;
    if (sheetDev(s, release.location) === "different") return false;
    const made = Date.parse(s.created_at || "");
    if (made && (made > came + 14 * DAY || made < came - 180 * DAY)) return false;
    return sameQty(qtyOfMap(s.qty_map), want);
  });
  const live = fit.filter((s) => text(s.status) !== "declined"), pool = live.length ? live : fit;
  // Only when its Development box says so itself (an address proves nothing) and
  // no other PO could be the one just as well. The rest is asked on the PO.
  const one = pool.length === 1 && sameDev(pool[0].development, release.location) === "same" ? pool[0] : null;
  return one && !(await another(release, one, amount)) ? one : null;
}
// another PO that proposal fits: the same development and total, in since the
// proposal was made, and with none of its own. (Yes, too, when that can't be read.)
async function another(release: PoRelease, sheet: PoSheet, amount: number): Promise<boolean> {
  const { data, error } = await sb().from("releases").select("id,rel_number,location,date_completed,notes,canceled,created_at").eq("contract_id", release.contract_id)
    .gte("amount", amount - 0.05).lte("amount", amount + 0.05).neq("id", release.id).order("created_at", { ascending: false }).limit(200);
  if (error || !data) return true;
  const made = text(sheet.created_at).slice(0, 10), from = Date.parse(sheet.created_at || "") - 14 * DAY;
  const rest = (data as unknown as PoRelease[]).filter((r) => {
    const w = readWords(r.notes), done = isoOf(r.date_completed), came = Date.parse(w.ordered ? `${w.ordered}T23:59:59` : r.created_at || "");
    return !r.canceled && !w.proposal && !(came < from) && !(done && done < made) && sameDev(r.location, release.location) !== "different";
  });
  if (!rest.length) return false;
  const { data: own, error: bad } = await sb().from("proposals").select("release_number").eq("contract_id", release.contract_id).in("release_number", rest.flatMap((r) => relVariants(r.rel_number)));
  if (bad) return true;
  const has = new Set(((own || []) as { release_number?: string | null }[]).map((s) => relKey(s.release_number)));
  return rest.some((r) => !has.has(relKey(r.rel_number)));
}

// The paper made again after something printed on it changed. `work`: what the
// crew was told, for a PO nobody has written the work on and no proposal says.
// A paid PO is settled: its papers stay as they are.
export async function refreshPaper(releaseId: string, work = ""): Promise<WoMade> {
  try {
    const po = await readPo(releaseId);
    if (!po || po.release.received) return "failed";
    const { blob, name } = await makePaper(paperOf({ release: po.release, sheet: po.sheet, contract: po.contract, lines: po.lines, work }));
    return await keepPaper(releaseId, blob, name);
  } catch { return "failed"; }
}

// NYCHA's signed copy, put on the PO in a folder of its own, so what is signed
// is told apart from the crew's photos. The day the work was done goes on with
// it when nobody has said yet.
export interface SignedIn { added: PoFile[]; attachments: PoFile[]; done: string; had: string; open: boolean } // the day put on now, or the one that was there; open: it said "not done yet"
type Put = { ext: string; put: (path: string) => PromiseLike<{ error: unknown }> };
const endingOf = (name: string, type = "") => (name.match(/\.[a-z0-9]{2,5}$/i)?.[0] || (/pdf/i.test(type) ? ".pdf" : ".jpg")).toLowerCase();
export const keepSigned = (release: PoRelease, files: File[], po: string, doneOn: string): Promise<SignedIn | null> =>
  addSigned(release, files.map((f) => ({ ext: endingOf(f.name, f.type), put: (path) => sb().storage.from("docs").upload(path, f, f.type ? { contentType: f.type } : {}) })), po, doneOn);
// the crew texted it, so it is among the PO's photos already: a copy goes with the signed ones
export const signFromPhoto = (release: PoRelease, photo: PoFile, po: string, doneOn: string): Promise<SignedIn | null> =>
  addSigned(release, [{ ext: endingOf(photo.name), put: (path) => sb().storage.from("docs").copy(photo.path, path) }], po, doneOn);
async function addSigned(release: PoRelease, puts: Put[], po: string, doneOn: string): Promise<SignedIn | null> {
  const before = await filesOf(release.id);
  if (!before) return null;
  // (a number to each: two files with one name count as copies of one on the Releases tab)
  const had = before.filter((a) => a.path.includes(SIGNED_FOLDER)).length;
  const at = stamp(), added: PoFile[] = [];
  const undo = async () => { if (added.length) { try { await sb().storage.from("docs").remove(added.map((a) => a.path)); } catch { /* best effort */ } } };
  for (const [i, p] of puts.entries()) {
    const name = `Signed ${po}${had + i ? ` ${had + i + 1}` : ""}${p.ext}`;
    const path = `${release.id}${SIGNED_FOLDER}${at}/${shelfName(name)}`;
    const { error } = await Promise.resolve(p.put(path)).catch((e: unknown) => ({ error: e || true }));
    if (error) { await undo(); return null; }
    added.push({ name, path });
  }
  // (the list and the day as they are now: this screen may be from before somebody else's)
  const { data, error } = await sb().from("releases").select("attachments,date_completed,notes").eq("id", release.id).maybeSingle();
  if (error || !data || !added.length) { await undo(); return null; }
  const row = data as Pick<PoRelease, "attachments" | "date_completed" | "notes">, now = Array.isArray(row.attachments) ? row.attachments : [], open = readWords(row.notes).open;
  const attachments = [...now, ...added], day = text(row.date_completed) ? "" : doneOn;
  const on = await listFiles(release.id, { attachments, ...(day ? { date_completed: day } : {}) }, added[0].path);
  if (!on) { if (on === false) await undo(); return null; }
  if (open) await saveWords(release.id, { open: false }); // (NYCHA signed for it, so it is done after all)
  return { added, attachments, done: day, had: text(row.date_completed), open };
}
// The wrong picture tapped: that copy comes off again, and the day that came
// with it, unless somebody has put another one since. A crew's photo it was
// copied from stays where it was.
export async function takeSigned(releaseId: string, got: SignedIn): Promise<PoFile[] | null> {
  const { data, error } = await sb().from("releases").select("attachments,date_completed").eq("id", releaseId).maybeSingle();
  if (error || !data) return null;
  const row = data as Pick<PoRelease, "attachments" | "date_completed">, off = new Set(got.added.map((a) => a.path));
  const left = (Array.isArray(row.attachments) ? row.attachments : []).filter((a) => !off.has(a?.path));
  if (!(await writeRelease(releaseId, { attachments: left, ...(got.done && text(row.date_completed) === got.done ? { date_completed: "" } : {}) }))) return null;
  try { await sb().storage.from("docs").remove(Array.from(off)); } catch { /* it harms nothing where it is */ }
  if (got.open) await saveWords(releaseId, { open: true });
  return left;
}

export interface Settled { proposal: string; matched: boolean; moved: string; paper: WoMade; bare: boolean; work: string; over: boolean; off: string; odd: boolean; others: string[]; also: string[]; left: Left | null }
// A release that just came in, whichever tab it came in on: its proposal is
// found and tied when there is one and only one it can be, and its work order
// is made, once there is something to put on it (`bare`: nothing says what the
// work is yet). `ordered`, `shipTo` and `person` are what NYCHA's PDF said.
// `onlyIfNone`: a PO that has its paper keeps it. `nycha`: the lines on it are NYCHA's own as of
// just now, so a proposal that carries the number and bills something else
// steps back to lending its words (`over`: it did, `others`: who else was on it
// and waits again): NYCHA pays by its PO. And when NYCHA's first PDF for
// it names another development and another total, the number was typed on the
// wrong proposal: that one waits again (`off`: which). `lines`: whose lines were
// just put on it, NYCHA's (`rev`: off which version of its PDF) or the proposal's
// `made` names (`whole`: all of it is; `also`: the other releases that one is on;
// `was`: the number it carried before, `left`: the release with that number;
// `added`: Add to release put its address on as well).
// `matched`: the portal found the proposal itself, and `moved` is the address the
// PO has from it, so both can be said.
export async function settlePo(releaseId: string, opts: { ordered?: string; shipTo?: string; person?: string; onlyIfNone?: boolean; nycha?: boolean; back?: boolean; lines?: "nycha" | "sheet"; made?: string; whole?: boolean; was?: string; added?: boolean; rev?: number } = {}): Promise<Settled> {
  const out: Settled = { proposal: "", matched: false, moved: "", paper: "failed", bare: false, work: "", over: false, off: "", odd: false, others: [], also: [], left: null };
  try {
    let po = await readPo(releaseId);
    if (!po) return out;
    const made = opts.lines === "sheet" ? text(opts.made) : "";
    if (made) {
      // Add to release put this proposal's lines on it. Another one that has the
      // number still is what the invoice would print, if it is the newer of the
      // two: it lets go, and waits for its own PO again.
      const { data } = await sb().from("proposals").select(SHEET_COLS).eq("contract_id", po.release.contract_id).eq("number", made).maybeSingle();
      const mine = data as unknown as PoSheet | null;
      if (mine && relKey(mine.release_number) === relKey(po.release.rel_number)) {
        out.others = (await dropNumber(po.release, mine, true)) || [];
        out.also = await onOthers(po.release, mine);
        const left = await leftAt(po.release, mine, opts.was);
        out.left = left && out.also.includes(left.no) ? null : left;
        await offCanceled(po.release, mine);
        if (po.sheet?.id !== mine.id) po = (await readPo(releaseId)) || po;
      }
    }
    const stood = text(po.release.address);
    const said = readWords(po.release.notes), shipTo = oneLine(opts.shipTo), person = oneLine(opts.person), ordered = isIso(opts.ordered) ? text(opts.ordered) : "";
    const news: Partial<PoWords> = { ...(ordered && ordered !== said.ordered ? { ordered } : {}), ...(shipTo && shipTo !== said.shipTo ? { shipTo } : {}), ...(person && person !== said.person ? { person } : {}) };
    if (opts.lines) {
      const all = !!opts.whole || !!said.madeFrom, tags = { madeFrom: all ? made : "", linesFrom: all ? "" : made };
      if (tags.madeFrom !== said.madeFrom || tags.linesFrom !== said.linesFrom) Object.assign(news, tags);
      if (opts.lines === "nycha" && (Number(said.rev) || 0) !== (opts.rev || 0)) news.rev = String(opts.rev || "");
    }
    let changed = Object.keys(news).length > 0 && !!(await saveWords(releaseId, news));
    if (!changed && opts.lines && Object.keys(news).length) { await wait(800); changed = !!(await saveWords(releaseId, news)); } // (whose lines they are has to be right)
    // NYCHA's own lines are on it, and the proposal it was made from is on another PO by now: its address goes as well
    const gone = opts.lines === "nycha" && !po.sheet ? said.madeFrom || said.linesFrom : "";
    if (gone) {
      const { data } = await sb().from("proposals").select(SHEET_COLS).eq("contract_id", po.release.contract_id).eq("number", gone).maybeSingle();
      if (data) { await unplace(releaseId, data as unknown as PoSheet); changed = true; }
    }
    const named = said.proposal && po.sheet && po.tie === "number" && !sameName(said.proposal, po.sheet.number) ? said.proposal : "";
    if (named) {
      // Add to release put another proposal's number on it: the one its notes named waits again
      const { data } = await sb().from("proposals").select(SHEET_COLS).eq("contract_id", po.release.contract_id).eq("number", named).maybeSingle();
      if (data && (await saveWords(releaseId, { proposal: "" }))) { if (!sameJob(data as unknown as PoSheet, po.sheet!) && (await waitAgain(po.release, data as unknown as PoSheet)) === "waits" && !out.others.includes(named)) out.others.push(named); changed = true; }
    }
    // The number was typed on this proposal before NYCHA's PDF came, and the PDF
    // says something else. Another development, or a PO that was canceled since
    // (`back`: the number was typed wrong): then it isn't this proposal's. Nor is
    // it when that one went to another PO while this one was canceled.
    // Anything else is said, and looked at by the office.
    if (po.sheet && opts.nycha && (opts.back || (!said.ordered && ordered))) {
      const wrong = po.sheet, first = !said.ordered && !!ordered, far = sheetDev(wrong, po.release.location) === "different", other = !sameMoney(wrong.total, po.release.amount);
      const went = opts.back ? await onOthers(po.release, wrong) : [];
      if (went.length || (first && other && (far || opts.back))) {
        if ((await saveWords(releaseId, { proposal: "" })) && (await letGo(po.release, wrong, po.tie, true))) { out.off = went.length ? `${wrong.number} is on release ${went.join(" and ")} now, so it came off this one` : far ? `${wrong.number} is for another development, so it waits for its own PO again` : `${wrong.number} came off it, because NYCHA's PDF says something else`; changed = true; po = (await readPo(releaseId)) || po; }
      } else out.odd = first && other && !!(said.madeFrom || said.linesFrom);
    }
    if (po.sheet) {
      // its number was typed on the proposal before the PO came: it isn't waiting any more
      if (!sheetTaken(po.sheet) && text(po.sheet.release_number)) { await setSheet(po.sheet.id, { status: "approved" }); await offCanceled(po.release, po.sheet); }
      const same = opts.nycha && po.tie === "number" && po.lines.length ? await billsTheSame(po.release, po.sheet, po.lines) : null;
      const back = same === false ? await goByNycha(po.release, po.sheet) : null;
      if (back) { out.over = true; out.others = Array.from(new Set([...out.others, ...back])); changed = true; }
      if (await placeOnto(releaseId, po.sheet, opts.added)) changed = true;
    } else if ((!said.proposal || out.off) && !po.release.received && !po.release.canceled) {
      const found = await findSheet(po.release, po.lines, ordered);
      if (found && (await tie(po.release, found))) { changed = true; out.matched = true; }
    }
    if (changed) po = (await readPo(releaseId)) || po;
    out.proposal = text(po.sheet?.number);
    out.moved = text(po.release.address) !== stood ? text(po.release.address) : "";
    out.work = workOf(po.release, po.sheet);
    if (opts.onlyIfNone && (po.release.attachments || []).some(isPaper)) { out.paper = "already"; return out; }
    const paper = paperOf({ release: po.release, sheet: po.sheet, contract: po.contract, lines: po.lines });
    if (!paper.work && !paper.items.length) { out.bare = true; return out; }
    const { blob, name } = await makePaper(paper);
    out.paper = await keepPaper(releaseId, blob, name, { onlyIfNone: opts.onlyIfNone });
  } catch { /* the PO itself is saved; this was extra */ }
  return out;
}
