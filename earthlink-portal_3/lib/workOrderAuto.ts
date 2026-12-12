// The partner's work order, typed up from a PACT job without anyone typing it.
// The Work Order tab fills its form from a job with these, and a PO coming in
// (lib/pactIntake, from the Billing, Schedule or Work Order tab) uses the same
// ones to make the job's work order on its own and keep it on the job, next to
// the PO. Only what the job itself says goes on it: the partner, the PO, the
// building and the apartment, the PO's own words for the work, and the kinds
// of work those words name outright. The day it was completed only comes from
// a job marked done with its finish day. Everything else stays blank for the
// crew and the tenant, never a guess. Nothing here reads or writes a price: a
// work order carries none, and Admin 2 makes these too.
//
// pdf-lib is fetched only when a PDF is actually built (lib/workOrderPdf loads
// it then), and the intake fetches this file only once a PO is in, so the tabs
// that take POs in carry neither on their first load.
import { sb } from "./supabase";
import { prettyDate } from "./docs";
import { CREW_JOB_COLS } from "./pactCrew";
import { BLANK_WORK_ORDER, WORK_TYPES, workOrderFileName, type WorkOrder } from "./workOrderPdf";

// a job as a work order reads it: the crew's columns (CREW_JOB_COLS), never the money
export interface WoJob {
  id: string; partner?: string | null; po_number?: string | null; job_number?: string | null;
  address?: string | null; development?: string | null; property_unit?: string | null;
  description?: string | null; finish_date?: string | null; work_done?: boolean | null; canceled?: boolean | null;
}
// what became of a work order made on its own: on the job now, one was there
// already, or it couldn't be kept (the job itself is never the worse for it)
export type WoMade = "kept" | "already" | "failed";

// words from another part of the app (the PO reader, the intake) and words typed
// on a phone that turns "--" into a dash: on screen and on paper the dashes
// become plain punctuation. One line at a time, so a typed line break stays put
export const plain = (s: string) => s.replace(/[ \t]+[\u2014\u2013][ \t]+/g, ": ").replace(/[\u2014\u2013]/g, "-");
export const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
// a PO number as one key, so "PO# 7838", "po 7838" and "7838" are the same PO
export const poKey = (s: string) => (s || "").toUpperCase().replace(/[^A-Z0-9]+/g, "").replace(/^PO(?:NO|NUMBER)?(?=\d)/, "");
// the job's PO number the way the office says it (a typed-in job carries it in job_number)
export const poOfJob = (j: Pick<WoJob, "po_number" | "job_number">) => plain(String(j.po_number || j.job_number || "").trim());
// a fresh blank: its own list of ticks, never the shared one
export const blankWorkOrder = (): WorkOrder => ({ ...BLANK_WORK_ORDER, types: [] });

// The kinds of work a PO's own words name. Only a kind the description says
// outright, as a whole word, is ticked: "Paint bathroom ceiling after leak" is
// painting and nothing else (a leak may or may not be the plumber's), and
// "repaint" or "doorbell" tick nothing. General Repairs is a judgment call and
// Other has its own line to write on, so neither is ever ticked from words.
// Read from the description alone, so an address on "Cabinet Street" or a
// partner's name can't tick anything.
const TYPE_WORDS: Partial<Record<(typeof WORK_TYPES)[number], string[]>> = {
  "Plumbing": ["plumbing", "plumber"],
  "Electrical": ["electric", "electrical", "electrician"],
  "Doors / Locks": ["door", "doors", "lock", "locks", "lockset", "cylinder"],
  "Cabinets": ["cabinet", "cabinets"],
  "Painting": ["paint", "painting", "painted"],
  "Plaster / Drywall": ["plaster", "plastering", "drywall", "sheetrock", "skim"],
  "Carpentry": ["carpentry", "carpenter"],
  "Cleaning": ["clean", "cleaning", "cleanup"],
  "Preventive Maintenance": ["preventive", "preventative"],
};
// a whole word: nothing but a non-letter (or the edge of the text) on either side
const TYPE_RES = WORK_TYPES.map((t) => {
  const words = TYPE_WORDS[t];
  return { t, re: words ? new RegExp(`(^|[^a-z])(?:${words.join("|")})([^a-z]|$)`) : null };
});
// the ticks, in the paper's order
export const typesFromWords = (description: string | null | undefined): string[] => {
  const text = String(description || "").toLowerCase();
  if (!text.trim()) return [];
  return TYPE_RES.filter(({ re }) => !!re && re.test(text)).map(({ t }) => t);
};

// The work order a job gives on its own: the job's details, the kinds of work
// its description names, and the day it was completed only when the job is
// marked done with a real finish day. Everything else blank.
export const workOrderFromJob = (j: WoJob): WorkOrder => {
  const s = (v: unknown) => (typeof v === "string" ? plain(v.trim()) : "");
  const finish = typeof j.finish_date === "string" ? j.finish_date.slice(0, 10) : "";
  return {
    ...blankWorkOrder(),
    partner: s(j.partner),
    poNumber: poOfJob(j),
    building: s(j.address) || s(j.development),
    apartment: s(j.property_unit),
    description: s(j.description),
    dateCompleted: j.work_done === true && isDay(finish) ? finish : "",
    types: typesFromWords(typeof j.description === "string" ? j.description : ""),
  };
};

// a day as it is written on paper ("Dec 8, 2026"), or nothing: a day that
// isn't a real one never prints as "Invalid Date" or a dash
const dayOnPaper = (iso: string) => {
  if (!isDay(iso)) return "";
  const out = prettyDate(iso);
  return /\d{4}$/.test(out) ? out : "";
};
// the copy that goes on paper: the days written out ("Dec 8, 2026") only when
// one was picked, an explanation only under a Yes, and no dashes anywhere
export const printable = (w: WorkOrder): WorkOrder => {
  const out: WorkOrder = { ...w, types: [...w.types] };
  const o = out as unknown as Record<string, unknown>;
  for (const k of Object.keys(o)) if (typeof o[k] === "string") o[k] = plain(o[k] as string).trim();
  out.dateCompleted = dayOnPaper(w.dateCompleted);
  out.signedDate = dayOnPaper(w.signedDate);
  if (w.additional !== "Yes") out.additionalWhy = "";
  return out;
};

export const pdfBlob = (bytes: Uint8Array) => { const ab = new ArrayBuffer(bytes.byteLength); new Uint8Array(ab).set(bytes); return new Blob([ab], { type: "application/pdf" }); };
export const logoBytes = async (): Promise<Uint8Array | undefined> => {
  try {
    const r = await fetch("/logo.png");
    return r.ok ? new Uint8Array(await r.arrayBuffer()) : undefined;
  } catch { return undefined; }
};

// The work order kept on its job, next to the PO and the photos, in the job's
// "made" folder with the other papers the portal wrote (the invoice package
// leaves that folder alone). Making it again replaces that copy rather than
// piling up new ones, even under a new name. If the job's list of files can't
// be read just now, nothing is written: a list put back from an old copy would
// drop whatever was added since.
//
// The name it is kept under: storage takes only plain letters, digits and a
// few marks in a file's place, so a phone's curly apostrophe or an accent
// ("St. Mary's" typed on a phone, "Cafe" with its accent) would fail the copy
// every time for that building. The curly quote becomes a plain one, an accent comes off its
// letter, and anything else outside that set becomes a space; "#?%&" go too (a
// web address ends at them) and a slash would make a folder. The file the user
// downloads keeps its own name, and so does the job's list of files.
export const shelfName = (name: string) => {
  const s = name
    .replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9_!.*'() $=@;:+,-]+/g, " ")
    .replace(/\s{2,}/g, " ").replace(/\s+(?=\.pdf$)/i, "").trim();
  return /[A-Za-z0-9]/.test(s.replace(/\.pdf$/i, "")) ? s : "Work Order.pdf";
};
// the job's work orders sit in their own folder of its made papers
const WO_FOLDER = "/made/work-orders/";
type Att = { name: string; path: string };
// the job's file list (names and places, never a dollar), or null when it can't be read
const filesOf = async (jobId: string): Promise<Att[] | null> => {
  const { data, error } = await sb().from("pact_jobs").select("attachments").eq("id", jobId).single();
  if (error || !data) return null;
  const atts = (data as { attachments?: unknown }).attachments;
  return Array.isArray(atts) ? (atts as Att[]).filter((a) => a && typeof a.path === "string") : [];
};
const hasWorkOrder = (atts: Att[]) => atts.some((a) => a.path.includes(WO_FOLDER));
// storage's answer when a file is already in that place and it was told not to replace it
const isTaken = (e: unknown) => {
  const x = (e || {}) as { statusCode?: unknown; status?: unknown; message?: unknown };
  return String(x.statusCode ?? x.status ?? "") === "409" || /exists|duplicate/i.test(String(x.message ?? ""));
};
// `onlyIfNone`: a job that already has a work order keeps it as it is (an old
// PO uploaded again gets one once, and never a second beside a typed-up one)
export async function keepWorkOrderOnJob(jobId: string, blob: Blob, name: string, opts: { onlyIfNone?: boolean } = {}): Promise<WoMade> {
  try {
    const path = `pact/${jobId}/made/work-orders/${shelfName(name)}`;
    // the job's list is read before anything goes on the shelf: a job that
    // was deleted (or can't be reached) gets no file that nothing lists
    const before = await filesOf(jobId);
    if (!before) return "failed";
    if (opts.onlyIfNone && hasWorkOrder(before)) return "already";
    // a file put up here that the list then can't take comes back off. One
    // the list named already was only replaced in place, and stays
    const wasListed = before.some((a) => a.path === path);
    const undo = async () => { if (!wasListed) { try { await sb().storage.from("docs").remove([path]); } catch { /* best effort */ } } };
    // A copy made only because there was none never writes over a file: one
    // already in that place is another phone's, kept in the same moment under
    // the same name (or a leftover), and it is the one that stays.
    const { error } = await sb().storage.from("docs").upload(path, blob, { upsert: !opts.onlyIfNone, contentType: "application/pdf" });
    const taken = !!error && !!opts.onlyIfNone && isTaken(error);
    if (error && !taken) return "failed";
    // read again now: photos or a PO may have landed on the job since
    const existing = await filesOf(jobId);
    if (!existing) { if (!taken) await undo(); return "failed"; }
    if (taken) {
      // the file there is listed like any other when nothing names it yet
      if (!hasWorkOrder(existing)) {
        const { error: listErr } = await sb().from("pact_jobs").update({ attachments: [...existing, { name, path }] }).eq("id", jobId);
        if (listErr) return "failed";
      }
      return "already";
    }
    // One work order per job: a copy kept under another name (the one the PO
    // made before the apartment was typed in, say) comes off the list, then
    // off the shelf, so the job never shows an out-of-date one beside it. A
    // copy made only because there was none leaves alone one another phone
    // kept meanwhile.
    const stale = opts.onlyIfNone ? [] : existing.filter((a) => a.path.includes(WO_FOLDER) && a.path !== path);
    const listed = existing.some((a) => a.path === path);
    if (listed && !stale.length) return "kept"; // already listed, and now replaced on the shelf
    const next = [...existing.filter((a) => !stale.includes(a)), ...(listed ? [] : [{ name, path }])];
    const { error: listErr } = await sb().from("pact_jobs").update({ attachments: next }).eq("id", jobId);
    if (listErr) { await undo(); return "failed"; }
    // (a copy the list no longer names harms nothing if it stays on the shelf)
    if (stale.length) { try { await sb().storage.from("docs").remove(stale.map((a) => a.path)); } catch { /* best effort */ } }
    return "kept";
  } catch { return "failed"; /* keeping the copy is a bonus, never a blocker */ }
}

// one job, read with the crew's columns only: what a work order may show
export async function readWoJob(id: string): Promise<{ job: WoJob | null; error: string }> {
  try {
    const { data, error } = await sb().from("pact_jobs").select(CREW_JOB_COLS).eq("id", id).single();
    // no such job is "not found", whatever words the server puts it in
    if (error) return { job: null, error: error.code === "PGRST116" ? "not found" : error.message };
    return data ? { job: data as unknown as WoJob, error: "" } : { job: null, error: "not found" };
  } catch (err) {
    return { job: null, error: err instanceof Error ? err.message : "unknown error" };
  }
}

// The job's work order, made from the job alone and kept on it under the name
// the Work Order tab would give it. A later Download from that tab replaces
// this copy instead of adding a second, under a new name too (the apartment
// typed in since, say). Never throws: whatever goes wrong, the
// answer is "failed" and the job is as it was.
export async function makeWorkOrderForJob(job: WoJob, opts: { onlyIfNone?: boolean } = {}): Promise<WoMade> {
  try {
    if (!job || typeof job.id !== "string" || !job.id) return "failed";
    // looked at before anything is drawn: a job that has one is left alone
    if (opts.onlyIfNone) {
      const atts = await filesOf(job.id);
      if (!atts) return "failed";
      if (hasWorkOrder(atts)) return "already";
    }
    const printed = printable(workOrderFromJob(job));
    const name = plain(workOrderFileName(printed));
    const [{ buildWorkOrderPdf }, logo] = await Promise.all([import("./workOrderPdf"), logoBytes()]);
    const blob = pdfBlob(await buildWorkOrderPdf(printed, logo));
    // (asked again just before it is kept: another phone may have made one meanwhile)
    return await keepWorkOrderOnJob(job.id, blob, name, opts);
  } catch { return "failed"; }
}
