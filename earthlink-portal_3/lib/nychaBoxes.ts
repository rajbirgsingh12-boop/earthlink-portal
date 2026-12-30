"use client";
// The boxes of an opened NYCHA PO, and how what is typed in them gets onto it.
// Two phones can have the same PO open, and a phone can show one from hours
// ago. So a box is saved with what it said when the typing began, and the PO is
// read again first: the lines and notes of two people go in together, and where
// only one of two can stay, somebody else's words are said, never written over.
//
// What hasn't saved is kept on the phone, so a closed tab or a dead spot never
// loses it. It is tried again the next time.
import { cached, forget, remember } from "./cache";
import { isoOf, keepNew, mergeItems, readWords, sheetWhere, sheetWork, siteWords, whereOf, type PoRelease, type PoSheet } from "./nychaPo";
import { rowOf, saveWords, writeRelease } from "./nychaPoAuto";

export type BoxKey = "work" | "items" | "address" | "ticket" | "done" | "notes";
export interface Typing { v: string; was: string } // what is in the box, and what it said when the typing began
export type Typed = Partial<Record<BoxKey, Typing>>;
// saved, with what changed on the PO; what somebody else put there since; or null, it didn't save
export type Boxed = { patch: Partial<PoRelease> } | { theirs: string } | null;

const line = (v: unknown) => (v === null || v === undefined ? "" : String(v)).replace(/\s+/g, " ").trim();
const alike = (a: unknown, b: unknown) => line(a) === line(b);

export async function saveBox(r: PoRelease, sheet: PoSheet | null, k: BoxKey, v: string, was: string): Promise<Boxed> {
  const val = v.trim();
  let theirs = "";
  if (k === "work" || k === "items" || k === "notes") {
    const got = await saveWords(r.id, (now) => {
      if (k === "items") return { items: mergeItems(was, val, now.items) };
      if (k === "notes") return { rest: keepNew(was, val, now.rest) };
      if (now.work && !alike(now.work, was) && !alike(now.work, val)) { theirs = now.work; return null; }
      // the proposal's own words, or the Buildings column's, typed back: they stay theirs
      return { work: val === (sheetWork(sheet) || siteWords(r).work) ? "" : val };
    });
    return got ? { patch: { notes: got.notes } } : theirs ? { theirs } : null;
  }
  const now = await rowOf(r.id);
  if (!now) return null;
  theirs = k === "ticket" ? line(now.ticket) : k === "done" ? isoOf(now.date_completed) : whereOf(now) || sheetWhere(sheet);
  if (theirs && !alike(theirs, was) && !alike(theirs, val)) return { theirs };
  // the address is kept twice (the Releases list shows one, the crew's texts the other): both follow, unless they said different things, or Buildings says the work
  const site = siteWords(now), both = !site.work && (!site.where || alike(site.where, theirs));
  const patch: Partial<PoRelease> = k === "ticket" ? { ticket: val } : k === "done" ? { date_completed: val } : { address: val, ...(both ? { buildings: val } : {}) };
  // (typed here: what stood there is written down first, so nothing takes this one for a proposal's or an import's and puts another in its place)
  const noted = k === "address" && !alike(val, now.address) && !readWords(now.notes).place ? await saveWords(r.id, { place: line(now.address) || "none" }) : undefined;
  if (noted === null || !(await writeRelease(r.id, patch as Record<string, unknown>))) return null;
  return { patch: noted ? { ...patch, notes: noted.notes } : patch };
}

const KEPT = "pos:typed", OLD = "pos:old", MOST = 30; // POs with something unsaved: the latest ones
type Kept = Record<string, Typed>;
export const keptTyped = (): Map<string, Typed> => new Map(Object.entries(cached<Kept>(KEPT) || {}));
export const keepTyped = (id: string, t: Typed | null) => {
  const { [id]: _was, ...rest } = cached<Kept>(KEPT) || {};
  void _was;
  const all = [...Object.entries(rest), ...(t ? [[id, t] as [string, Typed]] : [])].slice(-MOST);
  if (all.length) remember(KEPT, Object.fromEntries(all)); else forget(KEPT);
};
// the POs whose work order still says what they said before
export const keptOld = (): string[] => cached<string[]>(OLD) || [];
export const keepOld = (ids: string[]) => { if (ids.length) remember(OLD, ids.slice(-MOST)); else forget(OLD); };
