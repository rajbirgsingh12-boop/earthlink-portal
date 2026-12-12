"use client";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { sb } from "@/lib/supabase";
import { useProfile } from "@/lib/profile";
import { cached, onCacheUser, remember } from "@/lib/cache";
import { askFileName } from "@/lib/format";
import { prettyDate } from "@/lib/docs";
import { matches } from "@/lib/search";
import { CREW_JOB_COLS, siteOf } from "@/lib/pactCrew";
import PageHeader from "@/components/PageHeader";
import { Toast, useFlash } from "@/components/Toast";
// the form's words only: pdf-lib is fetched when a PDF is actually made, and the
// PO reader (lib/pactIntake) when a PO is uploaded, not when the page opens
import { ACKNOWLEDGMENT, WORK_STATUSES, WORK_TYPES, workOrderFileName, type WorkOrder, type WorkStatus } from "@/lib/workOrderPdf";
// the same helpers a PO coming in uses to make the job's work order on its own
import { blankWorkOrder, isDay, keepWorkOrderOnJob, logoBytes, pdfBlob, plain, poKey, poOfJob, printable, readWoJob, workOrderFromJob, type WoJob } from "@/lib/workOrderAuto";

// The partner's maintenance work order, typed in instead of filled in by hand.
// The PACT partners (Blvd and the rest) hand us a paper "Maintenance Work
// Order" for a ticket; this is the same form in the same order (the job, the
// kind of work, what's wrong, anything extra, where it stands, the tenant's
// sign-off), laid out cleaner and printed on our letterhead. Pick the PO, or
// upload it here, and the job fills itself in, the kinds of work its own words
// name ticked; what nobody typed stays blank on the paper, never a guess. The
// PDF keeps its boxes fillable, so a blank can still be typed on later, and
// the tenant signs on the line, on paper or on the phone.
//
// A PO uploaded anywhere (here, Billing or Schedule) goes in through the one
// intake and comes with its work order already made from it and kept on the
// job (lib/workOrderAuto); this page is where the rest gets filled in. Billing's
// ⋯ → Work order opens a job here (?job=<id>). A work order made from a job
// keeps a copy on that job, in the folder of papers the portal made (the
// invoice package never picks those up), as long as the form still names that
// job's PO; downloading it again replaces that copy. Admin 1 and Admin 2 both
// make these, so nothing here shows a price: the page itself reads the jobs
// with the crew's columns only. A PO uploaded here is the one exception to
// what reaches the phone: it goes through the same intake as on Billing and
// Schedule, which reads the jobs' amounts to tell a twin from a new job and
// prices a new one from the saved list. None of that is shown here or put on
// the paper. The copies sit in their own work-orders folder there, and
// Billing shows that folder to Admin 2 as well, since a work order carries no
// prices.

// the job as this page reads it: CREW_JOB_COLS, never the money
interface Job extends WoJob { start_date?: string | null; created_at?: string | null }
// the job the form came from: a copy of the PDF goes back onto it
type Linked = { id: string; po: string };
// what the last pick (or upload) filled in, field by field: a box still holding
// it is the job's, and the next pick may replace it; a box someone typed into is
// theirs. The same goes for the ticks: `types` holds the ones the PO's words
// ticked, so one ticked or taken off by hand stays the way it was left (a
// draft from before the ticks were filled in has none, so all its ticks are
// the user's)
type AutoKey = "partner" | "poNumber" | "building" | "apartment" | "description" | "dateCompleted";
type Auto = Partial<Record<AutoKey, string>> & { types?: string[] };
type Draft = { form: WorkOrder; link: Linked | null; auto: Auto };

// what this page keeps on the phone between opens (lib/cache)
const CACHE = { jobs: "wo:jobs", draft: "wo:draft" } as const;
// the remembered draft lands before the first frame in the browser (a plain effect on the server, which has no frame)
const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;
// (the dashes in words from elsewhere become plain punctuation: lib/workOrderAuto's plain)
const poLabel = (po: string) => (po ? `PO ${po}` : "the job");
const blank = blankWorkOrder;
// a draft read back off the phone, held to the form's own shape: an older or
// broken copy can only ever come back as blanks
const cleanForm = (raw: unknown): WorkOrder => {
  const out = blank();
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const o = out as unknown as Record<string, unknown>;
  for (const k of Object.keys(o)) if (typeof o[k] === "string" && typeof r[k] === "string") o[k] = r[k];
  const ticked = Array.isArray(r.types) ? (r.types as unknown[]) : [];
  out.types = WORK_TYPES.filter((t) => ticked.includes(t));
  if (out.additional !== "Yes" && out.additional !== "No") out.additional = "";
  if (!(WORK_STATUSES as readonly string[]).includes(out.status)) out.status = "";
  if (!isDay(out.dateCompleted)) out.dateCompleted = "";
  if (!isDay(out.signedDate)) out.signedDate = "";
  return out;
};
const cleanDraft = (raw: unknown): Draft | null => {
  if (!raw || typeof raw !== "object") return null;
  const d = raw as { form?: unknown; link?: unknown; auto?: unknown };
  const l = d.link as Partial<Linked> | null | undefined;
  const link = l && typeof l.id === "string" && l.id ? { id: l.id, po: typeof l.po === "string" ? l.po : "" } : null;
  const auto: Auto = {};
  const a = (d.auto && typeof d.auto === "object" ? d.auto : {}) as Record<string, unknown>;
  for (const k of ["partner", "poNumber", "building", "apartment", "description", "dateCompleted"] as AutoKey[]) if (typeof a[k] === "string") auto[k] = a[k] as string;
  if (Array.isArray(a.types)) auto.types = WORK_TYPES.filter((t) => (a.types as unknown[]).includes(t));
  return { form: cleanForm(d.form), link, auto };
};
const sameForm = (a: WorkOrder, b: WorkOrder) => JSON.stringify(a) === JSON.stringify(b);
// A job laid over the form (lib/workOrderAuto says what a job gives: its own
// details, the kinds of work its description names, the day it was completed
// only off a job marked done with its finish day). Where the job has nothing,
// a box the last fill filled empties and a box typed by hand stays. When the
// form already names this job's PO, a box corrected by hand stays as well:
// coming back to the same job never takes a correction away. The
// description is only replaced while it is still the job's words (or empty).
// The last fill's ticks are its to replace; a tick put on or taken off by hand
// stays. `fresh`: a blank form for this job instead, nothing kept.
const fillFrom = (j: WoJob, w: WorkOrder, auto: Auto, fresh: boolean): { form: WorkOrder; auto: Auto } => {
  const got = workOrderFromJob(j);
  const next: Auto = {
    partner: got.partner, poNumber: got.poNumber, building: got.building,
    apartment: got.apartment, description: got.description, dateCompleted: got.dateCompleted,
  };
  if (fresh) return { form: got, auto: { ...next, types: got.types } };
  const same = !!w.poNumber.trim() && poKey(w.poNumber) === poKey(got.poNumber);
  const field = (was: string, k: AutoKey) => {
    const hand = was !== (auto[k] ?? "");
    return same && hand && was.trim() ? was : next[k] || (hand ? was : "");
  };
  const wasAuto = auto.types || [];
  const handOn = w.types.filter((t) => !wasAuto.includes(t));
  const handOff = wasAuto.filter((t) => !w.types.includes(t));
  return {
    form: {
      ...w,
      partner: field(w.partner, "partner"),
      poNumber: field(w.poNumber, "poNumber"),
      building: field(w.building, "building"),
      apartment: field(w.apartment, "apartment"),
      dateCompleted: field(w.dateCompleted, "dateCompleted"),
      description: !w.description.trim() || w.description === (auto.description ?? "") ? next.description || "" : w.description,
      // in the paper's order
      types: WORK_TYPES.filter((t) => handOn.includes(t) || (got.types.includes(t) && !handOff.includes(t))),
    },
    // (a tick put on by hand that the words also name stays the user's)
    auto: { ...next, types: got.types.filter((t) => !handOn.includes(t)) },
  };
};
// the download itself, the way every paper on the portal saves
const saveBlob = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
};
// the intake's words for a NYCHA release dropped in by mistake, as every tab says them
const RELEASE_MSG = "That's a NYCHA release. Upload it on the Releases tab: + Add release, then From release PDFs. PACT only takes partner POs and proposal letters.";
const NEEDS_UPDATE = "can't be saved until the database update is run (Settings → System check)";
// the intake's own words when it says nothing was made; the update hint when the database is behind
const intakeError = (m: string) => (/nothing was created/i.test(m) ? `${plain(m)}${/relation|column|schema/i.test(m) ? ". Run the database update first (Settings → System check)" : ""}`
  : /relation|column|schema/i.test(m) ? `The PO ${NEEDS_UPDATE}` : plain(m));

// a section of the form: its number and name the way the partner's paper has them
function Section({ n, title, sub, children }: { n?: string; title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className="card card-pad mb-3">
      <h2 className="font-display text-base font-bold uppercase tracking-wide">
        {n && <span className="mr-1.5 text-work">{n}.</span>}{title}
      </h2>
      {sub && <div className="text-[12px] text-inksoft">{sub}</div>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

export default function WorkOrderPage() {
  // who is signed in: the remembered copy paints the form at once, the
  // database's answer confirms it a moment later. No money is on this page, so
  // nothing waits for the confirmed role; the database refuses a write the
  // remembered role couldn't make anyway.
  const { hint, fresh } = useProfile();
  const role = (fresh || hint)?.role || "";
  const canUse = role === "admin" || role === "office";
  const { msg, flash: show, action, flashWithUndo, dismiss } = useFlash();
  const flash = (m: string) => show(plain(m));

  const [w, setW] = useState<WorkOrder>(blank);
  const [link, setLink] = useState<Linked | null>(null);
  const [auto, setAuto] = useState<Auto>({});
  // the draft has been looked for: until then nothing is written over it
  const restored = useRef(false);
  const set = <K extends keyof WorkOrder>(k: K, v: WorkOrder[K]) => setW((p) => ({ ...p, [k]: v }));

  // the PACT jobs to fill in from, newest first, canceled ones left out
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [jobsNote, setJobsNote] = useState("");
  const gotJobs = useRef(false); // the database has answered on this visit: a remembered copy never paints over it
  const [q, setQ] = useState("");

  // what is being made: the PDF ("dl") or a PO being read in ("po")
  const [busy, setBusy] = useState<"" | "dl" | "po">("");
  const busyNow = useRef(false); // a double tap on Download makes one PDF, and a second PO waits for the first
  const poRef = useRef<HTMLInputElement>(null);
  // the form as it is now, for a PO that finishes reading after more was typed
  const now = useRef<{ w: WorkOrder; link: Linked | null; auto: Auto }>({ w: blank(), link: null, auto: {} });
  useEffect(() => { now.current = { w, link, auto }; }, [w, link, auto]);
  // the draft is back (or there was none): a job opened by link lands on top of it
  const [ready, setReady] = useState(false);

  // the draft and the remembered jobs paint the moment the signed-in user is
  // known (at once on a tab-to-tab move, one session read after a cold open)
  useBeforePaint(() => onCacheUser(() => {
    const d = cleanDraft(cached<unknown>(CACHE.draft));
    if (d) { setW(d.form); setLink(d.link); setAuto(d.auto); }
    restored.current = true;
    setReady(true);
    const cj = cached<Job[]>(CACHE.jobs);
    if (cj && !gotJobs.current) setJobs(cj);
  }), []);
  // what's typed is kept on the phone as it's typed (a beat after the last
  // key), so a call or a closed tab never loses a half-done work order
  useEffect(() => {
    if (!restored.current) return;
    const t = setTimeout(() => remember(CACHE.draft, { form: w, link, auto } as Draft), 400);
    return () => clearTimeout(t);
  }, [w, link, auto]);
  // and at once when the page is left or the phone puts it away, so the last
  // key (or a Start over) inside that beat is not lost
  useEffect(() => {
    const save = () => { if (restored.current) remember(CACHE.draft, { form: now.current.w, link: now.current.link, auto: now.current.auto } as Draft); };
    const hidden = () => { if (document.visibilityState === "hidden") save(); };
    window.addEventListener("pagehide", save);
    document.addEventListener("visibilitychange", hidden);
    return () => { window.removeEventListener("pagehide", save); document.removeEventListener("visibilitychange", hidden); save(); };
  }, []);

  const loadJobs = async () => {
    const { data, error } = await sb().from("pact_jobs").select(CREW_JOB_COLS).order("created_at", { ascending: false });
    if (error) {
      setJobsNote(/relation|column|schema/i.test(error.message) ? "The POs can't load until the database update is run (Settings → System check)" : "Couldn't load the POs. Check your signal and try again.");
      setJobs((prev) => prev || []);
      return;
    }
    const rows = ((data || []) as unknown as Job[]).filter((j) => !j.canceled);
    gotJobs.current = true;
    remember(CACHE.jobs, rows);
    setJobsNote("");
    setJobs(rows);
  };
  useEffect(() => { if (canUse) void loadJobs(); }, [canUse]); // eslint-disable-line react-hooks/exhaustive-deps

  const found = useMemo(() => {
    const t = q.trim();
    if (!t || !jobs) return [];
    return jobs.filter((j) => matches(t, poOfJob(j), j.partner, j.address, j.development, j.property_unit, j.description));
  }, [jobs, q]);

  // A job picked from the list, uploaded or opened by link: its own details go
  // in over the form (fillFrom says what stays), never a made-up date, and the
  // form is linked to it. A form holding work for another PO is put aside
  // rather than mixed in: one tenant's name and sign-off must never print on
  // another apartment's paper. That one gets a fresh form for this PO, and
  // Undo brings the other one back. Says with what words, and that something
  // was put aside when it was.
  const take = (j: WoJob, said: string) => {
    const was = now.current;
    const po = poOfJob(j);
    const other = !!was.w.poNumber.trim() && poKey(was.w.poNumber) !== poKey(po);
    const got = fillFrom(j, was.w, was.auto, other);
    setW(got.form); setAuto(got.auto);
    setLink({ id: j.id, po });
    setQ("");
    if (other) flashWithUndo(plain(`${said}${/[.!?]$/.test(said) ? "" : "."} The work order for ${poLabel(plain(was.w.poNumber.trim()))} was put aside.`), () => { setW(was.w); setLink(was.link); setAuto(was.auto); });
    else flash(said);
  };
  const pick = (j: Job) => take(j, `Filled in from ${poLabel(poOfJob(j))}`);

  // A partner's PO uploaded here goes in through the same door as on the
  // Billing and Schedule tabs (lib/pactIntake): one PO is one job, so a PO
  // already here opens its job rather than making a twin. A new job comes with
  // its work order already made from the PO and kept on it; the form fills in
  // from the job so the rest can be typed and downloaded over that copy. The
  // reader and the price list are fetched only now, not when the page opens.
  const uploadPo = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    ev.target.value = "";
    if (!file || !canUse || busyNow.current) return;
    // our own proposal letters (Word) go in on the Billing tab; a work order is made from the partner's PO
    if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") { flash("Upload the partner's PO as a PDF"); return; }
    busyNow.current = true; setBusy("po");
    try {
      const [{ intakePoFile }, { loadPrices }] = await Promise.all([import("@/lib/pactIntake"), import("@/lib/priceBook")]);
      // the partner price list, as on the Schedule tab: when the saved list
      // can't be read the standard sheet prices a new job, and the flash says so
      const book = { std: false };
      const out = await intakePoFile(file, async () => { const { items, ok } = await loadPrices(); book.std = !ok; return items; });
      if (out.kind === "release") { flash(RELEASE_MSG); return; }
      if (out.kind === "error") { flash(intakeError(out.message)); return; }
      const read = out.po ? `PO ${plain(out.po)}` : "";
      if (out.kind === "dupe" && out.canceled) {
        flash(`${read || "That PO"} is already here, but canceled. Nothing was made. Restore it on the Billing tab (⋯ → Restore) to use it again.`);
        return;
      }
      if (out.kind === "made" && out.unreadable) {
        void loadJobs();
        // a scan with no text: the job has no number or place yet, so there is nothing to fill in from
        flash(`${out.attachError ? "No text could be read from that PDF, and it didn't attach" : "No text could be read from that PDF"} (scanned copy?). The job is on the Billing tab with no name yet, so type its PO number in there, then pick it here.`);
        return;
      }
      // the job as it is now (the crew's columns only), and the list it is picked from
      const [{ job }] = await Promise.all([readWoJob(out.id), loadJobs()]);
      const kept = out.workOrder === "kept";
      // said only when this upload made a job and the standard sheet priced it
      const priceNote = out.kind === "made" && book.std ? " ⚠ Your saved price list couldn't be read, so the standard sheet priced it. Check the prices on the Billing tab." : "";
      if (!job) {
        flash(`${read || "The PO"} is in${kept ? ", with its work order kept on the job" : ""}, but the job couldn't be opened here just now. Find it above to fill it in.${priceNote}`);
        return;
      }
      const label = poOfJob(job) ? `PO ${poOfJob(job)}` : read;
      const attach = out.kind === "made" && out.attachError ? " The PO's own PDF didn't attach, so add it on the Billing tab." : "";
      // a PO sent again with a new access day moves the job there (lib/pactIntake), as the other tabs say
      const moved = out.kind === "dupe" && out.moved ? ` The new PO moves it to ${out.movedTo && isDay(out.movedTo) ? prettyDate(out.movedTo) : "a new day"}.` : "";
      take(job, out.kind === "dupe"
        ? `${label || "That PO"} is already here.${moved} Filled in from it${kept ? ", and its work order is now kept on the job" : ""}.`
        : kept
          ? `Work order made from ${label || "the PO"} and kept on the job. Fill in the rest, then Download.${attach}${priceNote}`
          : `${label || "The PO"} read. Fill in the rest, then Download to keep it on the job.${attach}${priceNote}`);
    } catch (err) {
      flash(`Couldn't read that PO. Try again (${err instanceof Error ? plain(err.message.slice(0, 80)) : "unknown error"})`);
    } finally { busyNow.current = false; setBusy(""); }
  };

  // ?job=<id> (Billing's ⋯ → Work order): that job, filled in and linked like
  // an upload, once the draft is back so it lands on top of it. The address
  // then loses the ?job=, so a reload shows the form as it is instead of
  // filling it in again. A read that didn't get through keeps it, for a retry.
  const jobParamDone = useRef(false);
  useEffect(() => {
    if (jobParamDone.current || !ready || !canUse) return;
    jobParamDone.current = true;
    const params = new URLSearchParams(window.location.search);
    const id = params.get("job") || "";
    if (!id) return;
    void (async () => {
      const { job, error } = await readWoJob(id);
      // (no such job, or a link whose id was cut short: either way there is nothing to open)
      const gone = !job && /\(or no\) rows|0 rows|not found|invalid input syntax/i.test(error);
      if (!job && !gone) { flash("Couldn't open that job. Check your signal and try again."); return; }
      params.delete("job");
      const rest = params.toString();
      window.history.replaceState(window.history.state, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`);
      if (!job) { flash("That job is no longer here, it was deleted"); return; }
      const label = poOfJob(job) ? `PO ${poOfJob(job)}` : "That job";
      if (job.canceled) { flash(`${label} is canceled, so nothing was filled in. Restore it on the Billing tab (⋯ → Restore) to use it again.`); return; }
      take(job, `Filled in from ${poOfJob(job) ? label : "the job"}`);
    })();
  }, [ready, canUse]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleType = (t: string) => setW((p) => ({
    ...p,
    // the ticks stay in the paper's order, whatever order they were tapped in
    types: p.types.includes(t) ? p.types.filter((x) => x !== t) : WORK_TYPES.filter((x) => x === t || p.types.includes(x)),
  }));

  const empty = sameForm(w, blank()) && !link;
  const startOver = () => {
    const was = { w, link, auto };
    setW(blank()); setLink(null); setAuto({}); setQ("");
    flashWithUndo("Started over", () => { setW(was.w); setLink(was.link); setAuto(was.auto); });
  };

  // The copy goes back onto the job only while the form still names that
  // job's PO. A form typed over by hand for another PO (yesterday's draft
  // used again for a PO that isn't in the portal) would otherwise be filed
  // on the job it was first filled in from.
  // A job with no PO number is held by the building it gave instead: its PO
  // box and the form's are both empty whatever else is typed. (A job that
  // gave no building either, a scan with no text, holds as it is.)
  const sameText = (a: string, b: string) => plain(a).trim().replace(/\s+/g, " ").toLowerCase() === plain(b).trim().replace(/\s+/g, " ").toLowerCase();
  const holds = (l: Linked | null, f: WorkOrder, a: Auto) => !!l && poKey(f.poNumber) === poKey(l.po) && (!!poKey(l.po) || !a.building || sameText(f.building, a.building));
  const linkHolds = holds(link, w, auto);
  // what was changed when it no longer holds
  const heldBy = (l: Linked) => (poKey(l.po) ? "PO number" : "building");
  // where the copy can be seen: on Billing, in that job's files, for both admins
  const keptWords = (po: string) => `a copy is kept on ${poLabel(po)}`;

  const download = async () => {
    if (!canUse || busyNow.current) return;
    const printed = printable(w);
    const def = plain(workOrderFileName(printed));
    const name = askFileName(def);
    if (!name) return;
    const from = link;
    const job = holds(from, printed, auto) ? from : null;
    busyNow.current = true; setBusy("dl");
    try {
      const [{ buildWorkOrderPdf }, logo] = await Promise.all([import("@/lib/workOrderPdf"), logoBytes()]);
      const blob = pdfBlob(await buildWorkOrderPdf(printed, logo));
      saveBlob(blob, plain(name));
      // kept under the usual name (the one a PO coming in keeps its work order
      // under too), and in place of the copy already on the job, even one kept
      // under another name before the apartment was typed in: the job has one
      const tail = !from ? ""
        : !job ? ` · not kept on ${poLabel(from.po)}: the ${heldBy(from)} was changed`
          : (await keepWorkOrderOnJob(job.id, blob, def)) === "kept" ? ` · ${keptWords(job.po)}` : " · the copy couldn't be kept on the job";
      flash(`Work order downloaded${tail}`);
    } catch (err) {
      flash(`Couldn't make the work order (${err instanceof Error ? err.message.slice(0, 60) : "unknown error"})`);
    } finally { busyNow.current = false; setBusy(""); }
  };

  // until the sign-in is known (the remembered one counts): the header and the form's shape
  if (!role) return (
    <div>
      <PageHeader title="Work Order" />
      <div aria-busy="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className="card card-pad mb-3">
            <div className="skeleton h-4 w-44" />
            <div className="mt-3 grid gap-2 sm:grid-cols-2"><div className="skeleton h-11" /><div className="skeleton h-11" /></div>
          </div>
        ))}
      </div>
    </div>
  );
  if (!canUse) return (
    <div>
      <PageHeader title="Work Order" />
      <div className="text-[13px] text-inksoft">Work orders are made by the office.</div>
    </div>
  );

  const dl = (cls = "") => (
    <button type="button" className={`btn btn-primary${cls ? ` ${cls}` : ""}${busy === "dl" ? " btn-busy" : ""}`} aria-busy={busy === "dl" || undefined} disabled={!!busy} onClick={download}>⬇ Download PDF</button>
  );
  // a date box, with a way to take the day back off
  const dayField = (id: string, label: string, k: "dateCompleted" | "signedDate") => (
    <div>
      <label htmlFor={id} className="section-label mb-1">{label}</label>
      <div className="flex items-center gap-2">
        <input id={id} type="date" className="field min-w-0 font-mono" value={w[k]} onChange={(e) => set(k, e.target.value)} />
        {w[k] && <button type="button" className="btn btn-ghost btn-sm shrink-0" onClick={() => set(k, "")}>Clear</button>}
      </div>
    </div>
  );
  const text = (id: string, label: string, k: "partner" | "poNumber" | "building" | "apartment" | "tenantName" | "workerName", extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label htmlFor={id} className="section-label mb-1">{label}</label>
      <input id={id} autoComplete="off" {...extra} className={`field ${extra.className || ""}`} value={w[k]} onChange={(e) => set(k, e.target.value)} />
    </div>
  );
  // a PO's one line in the list: its number, where, whose
  const rowCls = "row-btn flex items-center justify-between gap-2 border-b border-rulesoft px-3 py-2.5 text-[13px] last:border-b-0";
  const poLine = (j: Job) => (
    <span className="min-w-0 truncate">
      <span className="font-mono font-semibold">{poOfJob(j) ? `PO ${poOfJob(j)}` : "No PO #"}</span>
      {siteOf(j) && <span className="ml-1.5">{plain(siteOf(j))}</span>}
      {j.partner && <span className="ml-1.5 text-[11px] text-inksoft">{plain(j.partner)}</span>}
    </span>
  );

  return (
    <div>
      {!!busy && <div className="busy-bar" aria-busy="true" aria-label="Working" />}
      <PageHeader title="Work Order" sub="Type it in, then download the PDF. Its boxes stay fillable."
        primary={dl()}
        menu={[{ glyph: "↺", label: "Start over", onSelect: startOver, disabled: empty || !!busy }]}>
        <Link className="btn btn-ghost" href="/pact">🏢 Billing</Link>
      </PageHeader>

      <Section title="Fill in from a PO" sub="Pick the job, or upload its PO, and its details go in. Anything it doesn't have stays blank. An uploaded PO goes in as a job, the same as on Billing.">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="wo-find" className="sr-only">Find a PO</label>
          <input id="wo-find" className="field min-w-[12rem] flex-1" type="search" enterKeyHint="search" autoComplete="off" placeholder="PO #, address or partner" value={q} onChange={(e) => setQ(e.target.value)} />
          <button type="button" className={`btn btn-ghost shrink-0${busy === "po" ? " btn-busy" : ""}`} aria-busy={busy === "po" || undefined} disabled={!!busy}
            title="The partner's PO as a PDF: the job and its work order are made from it" onClick={() => poRef.current?.click()}>📄 Upload a PO</button>
          <input ref={poRef} type="file" accept="application/pdf,.pdf" className="hidden" tabIndex={-1} aria-hidden onChange={uploadPo} />
        </div>
        {q.trim() && (
          <div className="popover static max-h-72 overflow-y-auto" data-po-results>
            {found.slice(0, 12).map((j) => (
              <button key={j.id} type="button" className={rowCls} onClick={() => pick(j)}>
                {poLine(j)}
                <span className="shrink-0 text-[11px] text-inksoft">{j.work_done ? "done ✓ · " : ""}fill in →</span>
              </button>
            ))}
            {jobs === null && <div className="px-3 py-2.5 text-[13px] text-inksoft">Loading the POs…</div>}
            {jobs !== null && found.length === 0 && <div className="px-3 py-2.5 text-[13px] text-inksoft">{jobsNote || `No PO matches “${q.trim()}”.`}</div>}
            {found.length > 12 && <div className="px-3 py-2 text-[12px] text-inksoft">{found.length - 12} more: type more of the number</div>}
          </div>
        )}
        {link && (
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-[12px] text-inksoft">
            {linkHolds
              ? <span>From {poLabel(link.po)} · a copy of the PDF is kept on that job.</span>
              : <span className="text-carbon">From {poLabel(link.po)}, but the {heldBy(link)} below has changed · the PDF will only download, with no copy on that job.</span>}
            <button type="button" className="btn-link" onClick={() => { setLink(null); flash("Unlinked. The PDF will only download"); }}>Unlink</button>
          </div>
        )}
      </Section>

      <Section title="The job">
        <div className="grid gap-3 sm:grid-cols-2">
          {text("wo-partner", "PACT partner", "partner", { placeholder: "Who sent the PO" })}
          {text("wo-po", "PO number", "poNumber", { className: "font-mono", placeholder: "PO #" })}
          {dayField("wo-done", "Date completed", "dateCompleted")}
          {text("wo-building", "Building", "building", { placeholder: "Street address" })}
          {text("wo-apt", "Apartment", "apartment", { autoCapitalize: "characters", placeholder: "Apt" })}
          <div>
            <label htmlFor="wo-phone" className="section-label mb-1">Tenant phone</label>
            <input id="wo-phone" type="tel" inputMode="tel" autoComplete="off" className="field font-mono" value={w.tenantPhone} onChange={(e) => set("tenantPhone", e.target.value)} />
          </div>
        </div>
      </Section>

      <Section n="1" title="Type of maintenance work" sub="Check all that apply">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="group" aria-label="Type of maintenance work">
          {WORK_TYPES.map((t) => {
            const on = w.types.includes(t);
            return (
              <button key={t} type="button" aria-pressed={on} onClick={() => toggleType(t)}
                className={`flex min-h-[44px] items-center gap-2.5 rounded-sm border-[1.5px] px-3 py-2 text-left text-[14px] leading-tight transition-colors ${on ? "border-work bg-work/5" : "border-rule bg-white active:bg-paper"}`}>
                <span aria-hidden className={`grid h-5 w-5 shrink-0 place-items-center rounded-[2px] border-[1.5px] ${on ? "border-work bg-work text-white" : "border-inksoft bg-white"}`}>
                  {on && <svg viewBox="0 0 16 16" className="h-3.5 w-3.5"><path d="M3 8.5l3.2 3.1L13 4.6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>}
                </span>
                <span className="min-w-0">{t}</span>
              </button>
            );
          })}
        </div>
        <div className="mt-3">
          <label htmlFor="wo-other" className="section-label mb-1">Other</label>
          <input id="wo-other" className="field" autoComplete="off" placeholder="Any other kind of work" value={w.other} onChange={(e) => set("other", e.target.value)} />
        </div>
      </Section>

      <Section n="2" title="Description of work required">
        <label htmlFor="wo-desc" className="section-label mb-1">Describe the problem or maintenance request</label>
        <textarea id="wo-desc" className="field resize-y" rows={4} value={w.description} onChange={(e) => set("description", e.target.value)} />
      </Section>

      <Section n="3" title="Additional work required">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span id="wo-more" className="text-[14px]">Is any additional work needed?</span>
          <div className="seg" role="radiogroup" aria-labelledby="wo-more">
            {(["Yes", "No"] as const).map((v) => (
              <button key={v} type="button" role="radio" aria-checked={w.additional === v} className="seg-item min-w-[72px]"
                onClick={() => set("additional", w.additional === v ? "" : v)}>{v}</button>
            ))}
          </div>
        </div>
        {w.additional === "Yes" && (
          <div className="anim-open mt-3">
            <label htmlFor="wo-why" className="section-label mb-1">If yes, please explain</label>
            <textarea id="wo-why" className="field resize-y" rows={3} value={w.additionalWhy} onChange={(e) => set("additionalWhy", e.target.value)} />
          </div>
        )}
      </Section>

      <Section n="4" title="Work order status" sub="Pick the one that fits now. A second tap clears it.">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5" role="radiogroup" aria-label="Work order status">
          {WORK_STATUSES.map((s: WorkStatus) => {
            const on = w.status === s;
            return (
              <button key={s} type="button" role="radio" aria-checked={on} onClick={() => set("status", on ? "" : s)}
                className={`min-h-[44px] rounded-sm border-[1.5px] px-2 py-2 font-display text-[13px] font-semibold uppercase leading-tight tracking-wider transition-colors last:col-span-2 sm:last:col-span-1 ${on ? "border-ink bg-ink text-white" : "border-rule bg-white text-ink active:bg-paper"}`}>
                {s}
              </button>
            );
          })}
        </div>
        <div className="mt-3">
          <label htmlFor="wo-notes" className="section-label mb-1">Maintenance notes / comments</label>
          <textarea id="wo-notes" className="field resize-y" rows={3} value={w.notes} onChange={(e) => set("notes", e.target.value)} />
        </div>
      </Section>

      <Section n="5" title="Tenant acknowledgment">
        <p className="text-[13px] text-inksoft">{ACKNOWLEDGMENT}</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {text("wo-tenant", "Tenant name", "tenantName", { autoCapitalize: "words" })}
          {dayField("wo-signed", "Date", "signedDate")}
          {text("wo-worker", "Maintenance worker name", "workerName", { autoCapitalize: "words" })}
        </div>
        <div className="mt-2 text-[12px] text-inksoft">The tenant signs on the signature line of the PDF, on paper or on the phone with Markup.</div>
      </Section>

      {/* the same button again, under the thumb at the end of the form */}
      {dl("btn-lg w-full")}
      <Toast msg={msg} action={action} onDismiss={dismiss} />
    </div>
  );
}
