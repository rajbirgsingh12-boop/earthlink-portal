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
// the form's words and its blank copy only: the PDF itself (and pdf-lib under
// it) is fetched when Download is tapped, not when the page opens
import { ACKNOWLEDGMENT, BLANK_WORK_ORDER, WORK_STATUSES, WORK_TYPES, workOrderFileName, type WorkOrder, type WorkStatus } from "@/lib/workOrderPdf";

// The partner's maintenance work order, typed in instead of filled in by hand.
// The PACT partners (Blvd and the rest) hand us a paper "Maintenance Work
// Order" for a ticket; this is the same form in the same order (the job, the
// kind of work, what's wrong, anything extra, where it stands, the tenant's
// sign-off), laid out cleaner and printed on our letterhead. Pick the PO and
// the job fills itself in; what nobody typed stays blank on the paper, never a
// guess. The PDF keeps its boxes fillable, so a blank can still be typed on
// later, and the tenant signs on the line, on paper or on the phone. A work
// order made from a job keeps a copy on that job, in the folder of papers the
// portal made (the invoice package never picks those up), as long as the
// form still names that job's PO. Admin 1 and Admin 2 both make these, so
// nothing here reads a price: the jobs come in with the crew's columns only.
// The copies sit in their own work-orders folder there, and Billing shows that
// folder to Admin 2 as well, since a work order carries no prices.

// the job as this page reads it: CREW_JOB_COLS, never the money
interface Job {
  id: string; partner?: string | null; po_number?: string | null; job_number?: string | null;
  address?: string | null; development?: string | null; property_unit?: string | null;
  description?: string | null; start_date?: string | null; finish_date?: string | null;
  work_done?: boolean | null; canceled?: boolean | null; created_at?: string | null;
}
// the job the form came from: a copy of the PDF goes back onto it
type Linked = { id: string; po: string };
// what the last pick filled in, field by field: a box still holding it is the
// job's, and the next pick may replace it; a box someone typed into is theirs
type AutoKey = "partner" | "poNumber" | "building" | "apartment" | "description" | "dateCompleted";
type Auto = Partial<Record<AutoKey, string>>;
type Draft = { form: WorkOrder; link: Linked | null; auto: Auto };

// what this page keeps on the phone between opens (lib/cache)
const CACHE = { jobs: "wo:jobs", draft: "wo:draft" } as const;
// the remembered draft lands before the first frame in the browser (a plain effect on the server, which has no frame)
const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;
// words from another part of the app (the PO reader, the intake) and words typed
// on a phone that turns "--" into a dash: on screen and on paper the dashes
// become plain punctuation. One line at a time, so a typed line break stays put
const plain = (s: string) => s.replace(/[ \t]+[\u2014\u2013][ \t]+/g, ": ").replace(/[\u2014\u2013]/g, "-");
const poOf = (j: Job) => plain((j.po_number || j.job_number || "").trim());
const poLabel = (po: string) => (po ? `PO ${po}` : "the job");
// a PO number as one key, so "PO# 7838", "po 7838" and "7838" are the same PO
const poKey = (s: string) => (s || "").toUpperCase().replace(/[^A-Z0-9]+/g, "").replace(/^PO(?:NO|NUMBER)?(?=\d)/, "");
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
// a fresh blank: its own list of ticks, never the shared one
const blank = (): WorkOrder => ({ ...BLANK_WORK_ORDER, types: [] });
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
  return { form: cleanForm(d.form), link, auto };
};
const sameForm = (a: WorkOrder, b: WorkOrder) => JSON.stringify(a) === JSON.stringify(b);
// the copy that goes on paper: the days written out ("Dec 8, 2026") only when
// one was picked, an explanation only under a Yes, and no dashes anywhere
const printable = (w: WorkOrder): WorkOrder => {
  const out: WorkOrder = { ...w, types: [...w.types] };
  const o = out as unknown as Record<string, unknown>;
  for (const k of Object.keys(o)) if (typeof o[k] === "string") o[k] = plain(o[k] as string).trim();
  out.dateCompleted = isDay(w.dateCompleted) ? prettyDate(w.dateCompleted) : "";
  out.signedDate = isDay(w.signedDate) ? prettyDate(w.signedDate) : "";
  if (w.additional !== "Yes") out.additionalWhy = "";
  return out;
};
const pdfBlob = (bytes: Uint8Array) => { const ab = new ArrayBuffer(bytes.byteLength); new Uint8Array(ab).set(bytes); return new Blob([ab], { type: "application/pdf" }); };
const logoBytes = async (): Promise<Uint8Array | undefined> => {
  try {
    const r = await fetch("/logo.png");
    return r.ok ? new Uint8Array(await r.arrayBuffer()) : undefined;
  } catch { return undefined; }
};
// the download itself, the way every paper on the portal saves
const saveBlob = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
};
// The work order kept on the job it came from, next to the PO and the photos,
// in the job's "made" folder with the other papers the portal wrote (the
// invoice package leaves that folder alone). Making it again replaces that
// copy rather than piling up new ones. If the job's list of files can't be
// read just now, nothing is written: a list put back from an old copy would
// drop whatever was added since. Says whether the copy is on the job; the
// download has happened either way.
//
// The name it is kept under: storage takes only plain letters, digits and a
// few marks in a file's place, so a phone's curly apostrophe or an accent
// ("St. Mary’s", "Café") would fail the copy every time for that building.
// The curly quote becomes a plain one, an accent comes off its letter, and
// anything else outside that set becomes a space; "#?%&" go too (a web
// address ends at them) and a slash would make a folder. The file the user
// downloads keeps its own name, and so does the job's list of files.
const shelfName = (name: string) => {
  const s = name
    .replace(/[‘’‚‛′]/g, "'")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9_!.*'() $=@;:+,-]+/g, " ")
    .replace(/\s{2,}/g, " ").replace(/\s+(?=\.pdf$)/i, "").trim();
  return /[A-Za-z0-9]/.test(s.replace(/\.pdf$/i, "")) ? s : "Work Order.pdf";
};
const keepOnJob = async (jobId: string, blob: Blob, name: string): Promise<boolean> => {
  try {
    const path = `pact/${jobId}/made/work-orders/${shelfName(name)}`;
    const { error } = await sb().storage.from("docs").upload(path, blob, { upsert: true, contentType: "application/pdf" });
    if (error) return false;
    // the job's file list (names and places, never a dollar)
    const { data: cur, error: readErr } = await sb().from("pact_jobs").select("attachments").eq("id", jobId).single();
    if (readErr || !cur) return false;
    const existing = (cur as { attachments?: { name: string; path: string }[] | null }).attachments || [];
    if (existing.some((a) => a.path === path)) return true; // already listed, and now replaced on the shelf
    const { error: listErr } = await sb().from("pact_jobs").update({ attachments: [...existing, { name, path }] }).eq("id", jobId);
    return !listErr;
  } catch { return false; /* keeping the copy is a bonus, never a blocker */ }
};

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

  const [busy, setBusy] = useState(false);
  const busyNow = useRef(false); // a double tap on Download makes one PDF

  // the draft and the remembered jobs paint the moment the signed-in user is
  // known (at once on a tab-to-tab move, one session read after a cold open)
  useBeforePaint(() => onCacheUser(() => {
    const d = cleanDraft(cached<unknown>(CACHE.draft));
    if (d) { setW(d.form); setLink(d.link); setAuto(d.auto); }
    restored.current = true;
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
    return jobs.filter((j) => matches(t, poOf(j), j.partner, j.address, j.development, j.property_unit, j.description));
  }, [jobs, q]);

  // A PO picked: the job's own details go in. Where the job has nothing, a box
  // the last pick filled empties and a box typed by hand stays. The
  // description is only replaced while it is still the job's words (or
  // empty), and the day it was completed only comes from a job marked done
  // with its finish day: never a made-up date.
  const pick = (j: Job) => {
    const po = poOf(j);
    const done = j.work_done && isDay((j.finish_date || "").slice(0, 10)) ? (j.finish_date || "").slice(0, 10) : "";
    const next: Auto = {
      partner: plain((j.partner || "").trim()),
      poNumber: po,
      building: plain(((j.address || "").trim() || (j.development || "").trim())),
      apartment: plain((j.property_unit || "").trim()),
      description: plain((j.description || "").trim()),
      dateCompleted: done,
    };
    const field = (was: string, k: AutoKey) => next[k] || (was === (auto[k] ?? "") ? "" : was);
    setW((p) => ({
      ...p,
      partner: field(p.partner, "partner"),
      poNumber: field(p.poNumber, "poNumber"),
      building: field(p.building, "building"),
      apartment: field(p.apartment, "apartment"),
      dateCompleted: field(p.dateCompleted, "dateCompleted"),
      description: !p.description.trim() || p.description === (auto.description ?? "") ? next.description || "" : p.description,
    }));
    setAuto(next);
    setLink({ id: j.id, po });
    setQ("");
    flash(`Filled in from ${poLabel(po)}`);
  };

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
  const linkHolds = !!link && poKey(w.poNumber) === poKey(link.po);
  // where the copy can be seen: on Billing, in that job's files, for both admins
  const keptWords = (po: string) => `a copy is kept on ${poLabel(po)}`;

  const download = async () => {
    if (!canUse || busyNow.current) return;
    const printed = printable(w);
    const def = plain(workOrderFileName(printed));
    const name = askFileName(def);
    if (!name) return;
    const from = link;
    const job = from && poKey(printed.poNumber) === poKey(from.po) ? from : null;
    busyNow.current = true; setBusy(true);
    try {
      const [{ buildWorkOrderPdf }, logo] = await Promise.all([import("@/lib/workOrderPdf"), logoBytes()]);
      const blob = pdfBlob(await buildWorkOrderPdf(printed, logo));
      saveBlob(blob, plain(name));
      // kept under the usual name, so making it again replaces the copy on the job
      const tail = !from ? ""
        : !job ? ` · not kept on ${poLabel(from.po)}: the PO number was changed`
          : (await keepOnJob(job.id, blob, def)) ? ` · ${keptWords(job.po)}` : " · the copy couldn't be kept on the job";
      flash(`Work order downloaded${tail}`);
    } catch (err) {
      flash(`Couldn't make the work order (${err instanceof Error ? err.message.slice(0, 60) : "unknown error"})`);
    } finally { busyNow.current = false; setBusy(false); }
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
    <button type="button" className={`btn btn-primary${cls ? ` ${cls}` : ""}${busy ? " btn-busy" : ""}`} aria-busy={busy || undefined} disabled={busy} onClick={download}>⬇ Download PDF</button>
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
      <span className="font-mono font-semibold">{poOf(j) ? `PO ${poOf(j)}` : "No PO #"}</span>
      {siteOf(j) && <span className="ml-1.5">{plain(siteOf(j))}</span>}
      {j.partner && <span className="ml-1.5 text-[11px] text-inksoft">{plain(j.partner)}</span>}
    </span>
  );

  return (
    <div>
      {busy && <div className="busy-bar" aria-busy="true" aria-label="Working" />}
      <PageHeader title="Work Order" sub="Type it in, then download the PDF. Its boxes stay fillable."
        primary={dl()}
        menu={[{ glyph: "↺", label: "Start over", onSelect: startOver, disabled: empty || busy }]}>
        <Link className="btn btn-ghost" href="/pact">🏢 Billing</Link>
      </PageHeader>

      <Section title="Fill in from a PO" sub="Pick the job and its details go in. Anything it doesn't have stays blank.">
        <label htmlFor="wo-find" className="sr-only">Find a PO</label>
        <input id="wo-find" className="field" type="search" enterKeyHint="search" autoComplete="off" placeholder="PO #, address or partner" value={q} onChange={(e) => setQ(e.target.value)} />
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
              ? <span>From {poLabel(link.po)} · "a copy of the PDF is kept on that job."</span>
              : <span className="text-carbon">From {poLabel(link.po)}, but the PO number below has changed · the PDF will only download, with no copy on that job.</span>}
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
