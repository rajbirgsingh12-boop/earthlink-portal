// What the POs tab reads: every open release of every contract, the proposals'
// headers and the crew's days, in the same light columns everywhere. Paid POs
// are years of history, so they are only read when somebody asks for them.
// Reads only; lib/nychaPoAuto and lib/nychaIntake do the writing.
import { sb } from "./supabase";
import { addDays } from "./docs";
import { REL_COLS, SHEET_COLS } from "./nychaPoAuto";
import { linesSaid, poNumberOf, readPoNumber, readWords, relKey, relVariants, sameName, sheetTaken, workOf, type PoContract, type PoDay, type PoLine, type PoRelease, type PoSheet } from "./nychaPo";

export interface Loaded { contracts: PoContract[]; releases: PoRelease[]; sheets: PoSheet[]; days: PoDay[]; others: PoRelease[]; said: Record<string, string>; noDays?: boolean } // noDays: the crew's days couldn't be read, so nothing is said about them

const PAGE = 1000; // the most rows the database hands over at once
type Answer = { data: unknown; error: { message: string } | null };
const text = (v: unknown) => (v === null || v === undefined ? "" : String(v)).trim();
// every row of a question, a thousand at a time; null when any of it couldn't
// be read, so a bad signal never shows half a list as if it were all of it. A
// database from before one of the columns answers the wide question instead.
async function every<T>(cols: string, ask: (cols: string, from: number, to: number) => unknown): Promise<T[] | null> {
  const out: T[] = [];
  let use = cols;
  for (let from = 0; ; from += PAGE) {
    let got = (await ask(use, from, from + PAGE - 1)) as Answer;
    if (got.error && use !== "*" && /column|schema cache/i.test(got.error.message)) { use = "*"; got = (await ask(use, from, from + PAGE - 1)) as Answer; }
    if (got.error) return null;
    const rows = (got.data || []) as T[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}
const chunks = <T,>(list: T[], n: number): T[][] => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

// how far back a crew's day still says something about an open PO
const DAYS_BACK = 120;
const FEW = "id,contract_id,rel_number,location,amount,notes,received,canceled,created_at";

export async function loadPos(today: string): Promise<Loaded | null> {
  const crews = () => every<PoDay>("release_id,day,employee_id,description", (cols, a, b) => sb().from("schedule_days").select(cols).not("release_id", "is", null).gte("day", addDays(today, -DAYS_BACK)).order("id").range(a, b));
  const [c, releases, sheets, some, canceled] = await Promise.all([
    sb().from("contracts").select("id,number,name").order("number"),
    every<PoRelease>(REL_COLS, (cols, a, b) => sb().from("releases").select(cols).not("received", "is", true).not("canceled", "is", true).order("id").range(a, b)),
    every<PoSheet>(SHEET_COLS, (cols, a, b) => sb().from("proposals").select(cols).not("contract_id", "is", null).order("id").range(a, b)),
    crews(),
    every<PoRelease>(FEW, (cols, a, b) => sb().from("releases").select(cols).is("canceled", true).order("id").range(a, b)), // whose proposals wait again
  ]);
  if (c.error || !releases || !sheets) return null;
  const days = some || (await crews());
  const [others, said] = await Promise.all([answered(releases, sheets), ownLines(releases, days || [], today)]);
  // (the crew's days and the POs already paid only add to the list: without them it is still right)
  const more = new Map([...(others || []), ...(canceled || [])].map((r) => [r.id, r]));
  return { contracts: (c.data || []) as PoContract[], releases, sheets, days: days || [], others: Array.from(more.values()), said, ...(days ? {} : { noDays: true }) };
}

// An open PO nobody wrote the work on: what its own lines say, so its card says
// something. Only the ones of this half year (the old ones are out of the way).
async function ownLines(open: PoRelease[], days: PoDay[], today: string): Promise<Record<string, string>> {
  const told = new Set(days.filter((d) => text(d.description)).map((d) => d.release_id));
  const ask = open.filter((r) => !told.has(r.id) && !workOf(r) && text(r.created_at).slice(0, 10) >= addDays(today, -180)).map((r) => r.id);
  const got = await Promise.all(chunks(ask, 80).map((some) => every<PoLine & { release_id: string }>("release_id,line,description,qty,uom", (cols, a, b) => sb().from("release_items").select(cols).in("release_id", some).order("id").range(a, b))));
  const by = new Map<string, PoLine[]>();
  for (const l of got.flatMap((x) => x || [])) by.set(l.release_id, [...(by.get(l.release_id) || []), l]);
  return Object.fromEntries(Array.from(by, ([id, l]) => [id, linesSaid(l.sort((a, b) => (Number(a.line) || 0) - (Number(b.line) || 0)))]).filter(([, w]) => w));
}

// A proposal nothing open answers may have been answered by a PO that is paid
// or canceled by now: those are looked for by the number typed on it, and by
// its total, so work that is long done never sits under "Waiting for PO".
async function answered(open: PoRelease[], sheets: PoSheet[]): Promise<PoRelease[] | null> {
  const here = new Set(open.map((r) => `${r.contract_id}|${relKey(r.rel_number)}`));
  const waiting = sheets.filter((s) => !sheetTaken(s) && text(s.status) !== "declined" && s.contract_id && Number(s.total) > 0);
  const numbers = Array.from(new Set(waiting.filter((s) => text(s.release_number) && !here.has(`${s.contract_id}|${relKey(s.release_number)}`)).flatMap((s) => relVariants(s.release_number))));
  const totals = Array.from(new Set(waiting.filter((s) => !text(s.release_number)).map((s) => Math.round(Number(s.total) * 100) / 100)));
  const asks = [
    ...chunks(numbers, 100).map((some) => every<PoRelease>(FEW, (cols, a, b) => sb().from("releases").select(cols).in("rel_number", some).order("id").range(a, b))),
    ...chunks(totals, 100).map((some) => every<PoRelease>(FEW, (cols, a, b) => sb().from("releases").select(cols).in("amount", some).order("id").range(a, b))),
  ];
  const got = await Promise.all(asks);
  if (got.some((x) => !x)) return null;
  return Array.from(new Map((got.flat() as PoRelease[]).map((r) => [r.id, r])).values());
}

// Paid POs, a page at a time, the last ones paid first (an old PO marked paid
// today is looked for at the top). A search is asked of the database:
// a PO number however it is written, or words from its development or address.
export const PAID_PAGE = 60;
export async function loadPaid(o: { contract: PoContract | null; contracts: PoContract[]; q: string; from: number }): Promise<{ rows: PoRelease[]; more: boolean } | null> {
  const words = o.q.replace(/[,()*%"\\:]/g, " ").replace(/\s+/g, " ").trim();
  const n = readPoNumber(words, o.contract?.number || "");
  const typed = n && n.contract ? o.contracts.filter((c) => poNumberOf(c.number, "") === n.contract).map((c) => c.id) : [];
  const ask = async (cols: string, byDay = true): Promise<Answer> => {
    let query = sb().from("releases").select(cols).is("received", true).not("canceled", "is", true);
    if (o.contract) query = query.eq("contract_id", o.contract.id);
    else if (typed.length) query = query.in("contract_id", typed);
    if (n && n.contract) query = query.in("rel_number", relVariants(n.rel));
    else if (words) query = query.or(["rel_number", "location", "address", "buildings", "ticket", "notes"].map((k) => `${k}.ilike.*${words}*`).join(","));
    if (byDay) query = query.order("paid_date", { ascending: false, nullsFirst: false });
    return (await query.order("created_at", { ascending: false }).order("id").range(o.from, o.from + PAID_PAGE)) as unknown as Answer;
  };
  const old = (a: Answer) => !!a.error && /column|schema cache/i.test(a.error.message);
  let got = await ask(REL_COLS);
  if (old(got)) got = await ask("*");
  if (old(got)) got = await ask("*", false);
  if (got.error) return null;
  const rows = (got.data || []) as PoRelease[];
  return { rows: rows.slice(0, PAID_PAGE), more: rows.length > PAID_PAGE };
}
// the PO a proposal went to, open, paid or canceled: the one with the number
// that was typed on it, or the one whose notes name it
export async function loadPoOf(sheet: PoSheet): Promise<PoRelease | null | "error"> {
  const typed = text(sheet.release_number), all = () => sb().from("releases").select("id,contract_id,rel_number,received,canceled,notes").eq("contract_id", String(sheet.contract_id || ""));
  const { data, error } = await (typed ? all().in("rel_number", relVariants(typed)) : all().ilike("notes", `%${sheet.number}%`));
  if (error) return "error";
  const rows = ((data || []) as unknown as PoRelease[]).filter((r) => typed || sameName(readWords(r.notes).proposal, sheet.number));
  return rows.find((r) => !r.canceled) || rows[0] || null;
}
// one PO by its id, paid or not (a link into the tab)
export async function loadOne(id: string): Promise<PoRelease | null | "error"> {
  let got = (await sb().from("releases").select(REL_COLS).eq("id", id).maybeSingle()) as unknown as Answer;
  if (got.error && /column|schema cache/i.test(got.error.message)) got = (await sb().from("releases").select("*").eq("id", id).maybeSingle()) as unknown as Answer;
  if (got.error) return /invalid input syntax/i.test(got.error.message) ? null : "error";
  return (got.data as PoRelease | null) || null;
}
