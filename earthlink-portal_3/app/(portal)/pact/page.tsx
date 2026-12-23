"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { matches } from "@/lib/search";
import Link from "next/link";
import { useRouter } from "next/navigation";
// pdf-lib is heavy — loaded only when a package PDF is actually built
import { sb } from "@/lib/supabase";
import { goneFromTexted } from "@/lib/textedGone";
import { useProfile } from "@/lib/profile";
import { cached, remember, onCacheUser } from "@/lib/cache";
import { fmt, parseNum, askFileName } from "@/lib/format";
import { prettyDate, localISO, type Org } from "@/lib/docs";
import Stamp from "@/components/Stamp";
import PrintShell from "@/components/PrintShell";
import { RowActions } from "@/components/ActionMenu";
import PageHeader from "@/components/PageHeader";
import CardToolbar from "@/components/CardToolbar";
import MediaFolders from "@/components/MediaFolders";
import { isImageName, isMediaName, isVideoName, pileOf } from "@/lib/media";
import Modal from "@/components/Modal";
import Disclosure from "@/components/Disclosure";
import MeasurePanel from "@/components/MeasurePanel";
import WorkLines from "@/components/WorkLines";
import Letterhead from "@/components/Letterhead";
import Toast, { useFlash } from "@/components/Toast";
import { scrollTo, stagger } from "@/lib/motion";
import { applyMeasure, sheetsWord } from "@/lib/measure";
import { useLive } from "@/lib/useLive";
import { findDupe, borrowPartner, DUPE_COLS } from "@/lib/po";
import { INVOICE_FLOOR, insertJob, subtotalOf, intakePoFile, claimInvoiceNo, noMoney } from "@/lib/pactIntake";
import { COMPANY } from "@/lib/company";
import { workLines, splitPaperwork, hasPaperwork, paperworkRepair, isBilled, exactTotal } from "@/lib/paperwork";
import { useNumBuffer } from "@/lib/numBuffer";
import { placeNames } from "@/lib/placeNames";
import { bigWords, fitPictures, fitsPdf, overWhy, shrinkAll, shrinkImage } from "@/lib/shrinkImage";
import { photoLimits } from "@/lib/photoLimitsSaved";
import { MB, mbWords } from "@/lib/photoLimits";
import { parsePactPoText, type PactPoFields, type PoItem } from "@/lib/parsePactPo";
import { priceLinesFor, normUnit, loadPrices, attnFrom, DEFAULT_ATTN, type PriceItem, type PriceStore, cleanLineWording, unitFor, mergePricedLines, linesFromPoRead, bookFor, PRICE_BOOK, buttonTexts, saidOnJob, jobKeys, priceJob, pricedSays, sameLines, asListed, soldByThePiece, MOST_OF_ONE, ASK_ABOVE, typedOn, lineOff, bySheet, sheetsFor, unitOn, isRockLine } from "@/lib/priceBook";
import { isFlat, byTheBuilding, onPartnerSheet, SHEET_ROCK } from "@/lib/partnerSheet";

// the remembered rows go in before the first paint (on the server there is no paint to beat)
const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;

// `base` is a PO row's wording before its wrapped line was added — a wrap can
// name a second trade ("…and paint"), and then the row no longer reads as the
// one price-list line it is. Kept so the list still recognises it.
// `own` is a price a person put on a line of the list: the list never changes it.
interface Item { description: string; qty: number; unit: string; unit_price: number; key?: string; base?: string; own?: boolean; over?: string; counted?: boolean; po?: string; }
interface Job {
  id: string; partner: string; development: string; job_number: string; description: string;
  amount: number; approved: boolean; work_done: boolean; invoice_sent: string | null;
  received: boolean; paid_date: string | null; canceled: boolean;
  attachments?: { name: string; path: string }[] | null; notes: string; created_at: string;
  po_number?: string; po_date?: string; address?: string; property_unit?: string;
  contact?: string; bill_to?: string; items?: Item[] | null; invoice_number?: string; tax_pct?: number | null;
  proposal_sent?: string | null;
  start_date?: string | null; finish_date?: string | null;
  // RUN_ME section 15: the auto lines' subtotal at upload, and whether the
  // lines have since been priced for real (the calendar drops priced jobs)
  list_subtotal?: number | null; priced?: boolean | null;
}
const BLANK = { partner: "", development: "", job_number: "", description: "", amount: "" };

export default function Pact() {
  const router = useRouter();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [org, setOrg] = useState<Org | null>(null);
  // Admin 1 (admin) sees everything. Admin 2 (office) works the field side —
  // POs in, photos, square feet — and never sees a price, an amount, an
  // invoice or a proposal. Accountants can look but not edit.
  // The profile remembered on this phone (hint) only decides WHEN the list
  // paints; every right, and every dollar, comes from the database's own
  // answer on this load (fresh), so a copy that is out of date can hide money
  // for a moment but never show it.
  const { hint, fresh: confirmed } = useProfile();
  const role = confirmed?.role || "";
  const paintRole = hint?.role || role;
  const canInvoice = role === "admin";
  const canEdit = role === "admin" || role === "office";
  // prices, totals and the sales tax are Admin 1's alone
  const canPrice = role === "admin";
  const [q, setQ] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [draft, setDraft] = useState({ ...BLANK });
  const [openId, setOpenId] = useState<string | null>(null);
  const [attachJob, setAttachJob] = useState<Job | null>(null);
  const [measureJob, setMeasureJob] = useState<Job | null>(null); // "Sq ft from photos" is open for this job
  const [invJob, setInvJob] = useState<Job | null>(null);
  // which jobs show their details panel — per job, so opening one job's
  // details never flips another's, and closing a job doesn't forget it
  const [detailsOpen, setDetailsOpen] = useState<Record<string, boolean>>({});
  const showDetailsFor = (id: string) => setDetailsOpen((p) => ({ ...p, [id]: true }));
  // a row opens and closes from its title. The card is brought into view when
  // its body would run off the bottom of the phone, and back when it closes.
  const toggleOpen = (j: Job) => {
    const card = () => document.querySelector(`[data-job-card="${j.id}"]`);
    if (openId === j.id) {
      (document.activeElement as HTMLElement | null)?.blur?.();
      setOpenId(null);
      requestAnimationFrame(() => scrollTo(card(), "nearest"));
      return;
    }
    setOpenId(j.id);
    setTimeout(() => {
      const el = card();
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.bottom > window.innerHeight) scrollTo(el, r.height > window.innerHeight ? "start" : "nearest");
    }, 60);
  };
  // a stamp's date, short: the year is on the job, not in a list
  const shortDay = (iso?: string | null) => (iso ? new Date(iso + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");
  // one flag for "something is running" (every button is off, the busy bar
  // shows) and the name of the button whose work it is: that one spins over
  // its own words, so nothing reflows and the eye knows what is working
  const [busy, setBusyFlag] = useState(false);
  const [doing, setDoing] = useState("");
  const setBusy = (on: boolean, key?: string) => { setBusyFlag(on); setDoing(on ? (d) => key ?? d : ""); };
  const spin = (key: string) => (doing === key ? " btn-busy" : "");
  const busyOn = (key: string) => ({ "aria-busy": doing === key || undefined, disabled: busy });
  // the first fetch: skeleton rows until it answers, the empty words only after
  const [loaded, setLoaded] = useState(false);
  const { msg, flash, progress, setProgress, action, flashWithUndo, dismiss } = useFlash();
  const fileRef = useRef<HTMLInputElement>(null);
  // one camera input serves every job card — snapPhotos aims it first
  const photoRef = useRef<HTMLInputElement>(null);
  const [photoTarget, setPhotoTarget] = useState<{ id: string; kind: "before" | "after" } | null>(null);
  const snapPhotos = (j: Job, kind: "before" | "after") => { setPhotoTarget({ id: j.id, kind }); photoRef.current?.click(); };
  const poRef = useRef<HTMLInputElement>(null);
  const num = useNumBuffer();
  // what the office reads when a save fails: never the database's own words
  // or a file path (the console keeps those)
  const upgradeHint = (m: string, what = "Couldn't save") => {
    console.warn(m);
    // the database's one PO, one job refusal (RUN_ME section 13): name the PO, not the signal
    const twin = /PO (.+?) is already a job/i.exec(m);
    if (twin) return `PO ${twin[1]} is already a job. One PO is one job: open that one`;
    if (/proposal_sent/i.test(m)) return "Proposals sent can't be tracked until the database update is run (Settings → System check)";
    if (/relation|column|schema/i.test(m)) return "This can't be saved until the database update is run (Settings → System check)";
    return `${what}. Check your signal and try again.`;
  };
  const today = () => localISO();
  const isImg = (n: string) => /\.(jpe?g|png|webp|heic|heif|gif)$/i.test(n);
  const itemsOf = (j: Job): Item[] => (Array.isArray(j.items) ? j.items : []);
  // a job with a line to bill — an invoice number is only ever given out for one of these
  const hasLines = (j: Job) => cleanLineWording(workLines(itemsOf(j))).items.some((it) => Number(it.qty) > 0 && it.description.trim());
  const atFocus = useRef(""); // what a text box held when it was tapped into — a blur that changed nothing writes nothing
  // the job's short name: the street and the apartment, nothing else. The
  // borough, the state and the zip are on the invoice, not in a list you
  // scroll on a phone.
  const shortSite = (j: Job): string => {
    const street = (j.address || "").split(",")[0].replace(/\s{2,}/g, " ").trim();
    const apt = j.property_unit ? `Apt ${j.property_unit}` : "";
    return [street || j.development || j.partner, apt].filter(Boolean).join(" · ");
  };
  // and its short description: the first thing it says, not the whole scope
  const shortWork = (j: Job): string => {
    const d = (j.description || "").replace(/\s+/g, " ").trim();
    // (no regex lookbehind — Safari before 16.4 fails to load the whole page on it)
    const first = (d.match(/^[^.;]*[.;]?/)?.[0] || d).trim() || d;
    return first.length > 90 ? `${first.slice(0, 90).trim()}…` : first;
  };
  // private work is taxable — NYC sales tax by default, editable per job
  const taxRate = (j: Job) => (j.tax_pct === null || j.tax_pct === undefined ? 8.875 : Number(j.tax_pct));
  // the work lines only: a Sales Tax line left on a job is never billed, and never taxed again
  const invSubtotal = (j: Job) => workLines(itemsOf(j)).reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.unit_price) || 0), 0);
  const invTax = (j: Job) => invSubtotal(j) * taxRate(j) / 100;
  const invTotal = (j: Job) => invSubtotal(j) + invTax(j);

  // ---------- the partner price list ----------
  // the line items as Settings has them now — re-read rather than remembered,
  // so a price changed on another phone is used on the very next PO (a folder
  // of proposals still only reads it once). The copy kept on this phone is only
  // a fallback for when the read fails.
  const [book, setBook] = useState<{ items: PriceItem[]; at: number } | null>(null);
  // who proposals are addressed to, as set in Settings — a partner's PO prints
  // their office, not the person at it
  const [attnSaved, setAttnSaved] = useState<{ name: string; title: string }>(DEFAULT_ATTN);
  // a good read of the list: on the page now, and remembered for the next open
  // (`at` 0 means "read it again before pricing", the way the mount read is used)
  const keepBook = (items: PriceItem[], store: PriceStore, at: number) => {
    const attn = attnFrom(store);
    setAttnSaved(attn); remember("pact:attn", attn);
    setBook({ items, at }); remember("pact:prices", items);
  };
  useEffect(() => { loadPrices().then(({ store, ok, items }) => { if (ok) keepBook(items, store, 0); }).catch(() => null); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // the database's list has landed on this visit: from here on what the page shows is what is remembered
  const freshRows = useRef(false);
  // the jobs as the database last had them, for a save that never landed
  const stored = useRef<Record<string, Job>>({});
  const load = async (quiet = false): Promise<boolean> => {
    const { data, error } = await sb().from("pact_jobs").select("*").order("created_at", { ascending: false });
    setLoaded(true);
    if (error) { if (!quiet) flash(upgradeHint(error.message, "Couldn't load the POs")); return false; }
    const rows = (data || []) as Job[];
    freshRows.current = true;
    remember("pact:jobs", rows);
    setJobs(rows);
    stored.current = Object.fromEntries(rows.map((r) => [r.id, r]));
    return true;
  };
  // What this phone showed last time paints at once (as soon as the signed-in
  // user is named; before the first paint when they already are) and the fetch
  // replaces it one round trip later. The company details and the price list
  // come back the same way. Nothing here decides who sees money: that is the
  // fresh role above, and the cache is the user's own.
  useBeforePaint(() => onCacheUser(() => {
    if (freshRows.current) return;
    const rows = cached<Job[]>("pact:jobs");
    if (rows && rows.length) { setJobs(rows); setLoaded(true); }
    const o = cached<Org>("org");
    if (o) setOrg((prev) => prev || o);
    const attn = cached<{ name: string; title: string }>("pact:attn");
    if (attn) setAttnSaved(attn);
    const items = cached<PriceItem[]>("pact:prices");
    if (items && items.length) setBook((prev) => prev || { items, at: 0 });
  }), []);
  useEffect(() => {
    load();
    sb().from("org").select("*").single().then(({ data }) => { if (data) { setOrg(data as Org); remember("org", data); } });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // after every write the list on screen is what paints next time (a run of keystrokes is one write)
  useEffect(() => {
    if (!freshRows.current) return;
    const t = setTimeout(() => remember("pact:jobs", jobs), 600);
    return () => clearTimeout(t);
  }, [jobs]);
  // ?job=<id> (the "Open the job" button on a From-the-crew notice): that job, open and in view
  const jobParamDone = useRef(false);
  useEffect(() => {
    if (jobParamDone.current || jobs.length === 0 || !paintRole) return;
    jobParamDone.current = true;
    const id = new URLSearchParams(window.location.search).get("job") || "";
    if (!id || !jobs.some((j) => j.id === id)) return;
    setOpenId(id);
    showDetailsFor(id);
    setTimeout(() => scrollTo(document.querySelector(`[data-job-card="${id}"]`), "center"), 250);
  }, [jobs, paintRole]); // eslint-disable-line react-hooks/exhaustive-deps

  // live: PACT jobs changing anywhere refresh the list without a reload
  useLive(["pact_jobs"], () => load(), { skipWhileTyping: true });

  // invoice numbers, the job insert and the PO reader live in lib/pactIntake —
  // the Schedule tab takes POs in through the same door
  // `keepItems`: the lines on screen stay as they are (a save that finishes
  // after the next edit began must not put older lines back in front of it)
  const saving = useRef<Record<string, Promise<unknown>>>({}); // every save of a job still on its way, the tax rate and the PO's details too
  const patch = (j: Job, p: Partial<Job>, keepItems = false): Promise<void> => {
    const run = save(j, p, keepItems), all = Promise.allSettled([saving.current[j.id], run]);
    saving.current[j.id] = all;
    void all.then(() => { if (saving.current[j.id] === all) delete saving.current[j.id]; });
    return run;
  };
  const save = async (j: Job, p: Partial<Job>, keepItems: boolean) => {
    const { items: _items, ...others } = p; void _items;
    const local = keepItems ? others : p;
    setJobs((prev) => prev.map((x) => (x.id === j.id ? { ...x, ...local } : x)));
    setInvJob((prev) => (prev && prev.id === j.id ? { ...prev, ...local } : prev));
    let { error } = await sb().from("pact_jobs").update(p).eq("id", j.id);
    if (error && "list_subtotal" in p && /list_subtotal/i.test(error.message)) { // before RUN_ME section 15
      const { list_subtotal: _skip, ...rest } = p; void _skip;
      ({ error } = await sb().from("pact_jobs").update(rest).eq("id", j.id));
    }
    if (!error) { if (stored.current[j.id]) stored.current[j.id] = { ...stored.current[j.id], ...p }; return; }
    // The list as it is saved comes back. With no signal to read it either, what
    // this save was changing goes back to what is saved (unless somebody is typing
    // on the job): left on the screen it would look saved, and typing it again
    // would change nothing and save nothing. What was put on the job after this
    // has a save of its own on the way, and stays on the screen
    const back = stored.current[j.id], mine = Object.keys(p) as (keyof Job)[];
    const since = () => { const page = jobsNow.current.find((x) => x.id === j.id); return mine.filter((k) => page && JSON.stringify(page[k]) !== JSON.stringify(p[k])).map((k) => [k, page?.[k]]); };
    const newer = since(), read = await load(true);
    if (read || (back && !beforeEdit.current[j.id])) {
      const old = Object.fromEntries(read ? newer : [...mine.map((k) => [k, back[k]]), ...since()]) as Partial<Job>;
      setJobs((prev) => prev.map((x) => (x.id === j.id ? { ...x, ...old } : x)));
    }
    flash(upgradeHint(error.message));
  };

  // One job's writes go one after another: a save, or a repair, waits for the
  // one before it to land, so nothing written first can be written over by
  // an older copy arriving late (the database's triggers judge each in turn).
  const jobQueue = useRef<Record<string, Promise<unknown>>>({});
  const inOrder = <T,>(id: string, run: () => Promise<T>): Promise<T> => {
    const next = (jobQueue.current[id] || Promise.resolve()).catch(() => null).then(run);
    jobQueue.current[id] = next;
    void next.finally(() => { if (jobQueue.current[id] === next) delete jobQueue.current[id]; }).catch(() => null);
    return next;
  };
  // what the queue's own writes put on a job, for the saves queued behind them
  // (the copy a save was handed was taken before those writes landed)
  const written = useRef<Record<string, Partial<Job>>>({});

  // ---------- a sales-tax line on a job's work lines ----------
  // The invoice adds the tax once, under the total. A job that still carries a
  // "Sales Tax" (or Subtotal, Total) line from an older PO read was billing its
  // tax twice. The line comes off here, against the database's own row: no
  // work line changes, the money moves only where it was worked out from the
  // lines, and an invoiced or paid job is left for a person to look at
  // (lib/paperwork.ts paperworkRepair). It always hands back the database's
  // own row as it now stands, fixed or not, so nothing after it carries on
  // from an older copy. `keepItems` leaves the lines on screen alone (a save
  // in progress is about to write its own).
  const repairPaperwork = async (id: string, keepItems = false): Promise<{ job: Job | null; fixed: boolean; tax: boolean }> => {
    const { data } = await sb().from("pact_jobs").select("*").eq("id", id).single();
    if (!data) return { job: null, fixed: false, tax: false };
    const row = data as Job;
    const r = paperworkRepair(row);
    if (!r.patch) return { job: row, fixed: false, tax: false };
    let { error } = await sb().from("pact_jobs").update(r.patch).eq("id", id);
    if (error && "list_subtotal" in r.patch && /list_subtotal/i.test(error.message)) { // before RUN_ME section 15
      const { list_subtotal: _skip, ...rest } = r.patch; void _skip;
      ({ error } = await sb().from("pact_jobs").update(rest).eq("id", id));
    }
    if (error) return { job: row, fixed: false, tax: false };
    const job = { ...row, ...r.patch } as Job;
    stored.current[id] = job;
    const { items: _i, ...rest } = r.patch; void _i;
    setJobs((prev) => prev.map((x) => (x.id === id ? { ...x, ...(keepItems ? rest : r.patch) } : x)));
    return { job, fixed: true, tax: r.taxLines > 0 };
  };
  // the invoiced and paid jobs that still carry such a line: named to Admin 1
  // at the top of the page until Admin 1 says they have been looked at
  const [taxSeen, setTaxSeen] = useState<string[] | null>(null);
  useEffect(() => onCacheUser(() => setTaxSeen(cached<string[]>("pact:taxLineSeen") || [])), []);
  // (a tax line only: a leftover Total line never added any tax)
  const taxBilled = canPrice && taxSeen ? jobs.filter((j) => isBilled(j) && !j.canceled && splitPaperwork(itemsOf(j)).tax.length > 0 && !taxSeen.includes(j.id)) : [];
  const taxBilledNames = taxBilled.map((x) => (x.po_number || x.job_number ? `PO ${x.po_number || x.job_number}` : (x.address || "").split(",")[0].trim() || "a job with no PO number")).join(", ");
  // once a visit, when the database's own list is in: every job still carrying
  // such a line is put right (Admin 1 only: it moves money)
  const paperSwept = useRef(false);
  useEffect(() => {
    if (!loaded || !freshRows.current || role !== "admin" || paperSwept.current) return;
    paperSwept.current = true;
    const todo = jobs.filter((j) => hasPaperwork(j.items));
    if (todo.length === 0) return;
    (async () => {
      let taxFixed = 0, totalsFixed = 0;
      for (const j of todo) {
        const r = await inOrder(j.id, () => repairPaperwork(j.id));
        if (r.fixed && r.tax) taxFixed += 1;
        else if (r.fixed) totalsFixed += 1;
      }
      const jobsWord = (n: number) => `${n} job${n === 1 ? "" : "s"}`;
      const says: string[] = [];
      if (taxFixed) says.push(`Took the sales tax line off ${jobsWord(taxFixed)}. Tax is added once, under the total.`);
      if (totalsFixed) says.push(`Took a leftover Total line off ${jobsWord(totalsFixed)}.`);
      if (says.length) flash(says.join(" "));
    })();
  }, [loaded, role, jobs]); // eslint-disable-line react-hooks/exhaustive-deps

  // delete = gone for good (after a confirm) — the job, its photos and documents
  const deleteJob = async (j: Job) => {
    const label = [j.po_number || j.job_number, j.partner].filter(Boolean).join(" · ");
    if (!window.confirm(`Delete PO ${label}? The job and its photos/documents disappear for good. This can't be undone.`)) return;
    await deleteJobNow(j);
  };
  const deleteJobNow = async (j: Job): Promise<boolean> => {
    // the row goes first — if its delete fails the files are untouched; and the
    // file list comes fresh from the database, not this device's possibly-stale copy
    const { data: freshRow } = await sb().from("pact_jobs").select("attachments").eq("id", j.id).single();
    const paths = (((freshRow as { attachments?: { path: string }[] } | null)?.attachments) || j.attachments || []).map((a) => a.path);
    const { error } = await sb().from("pact_jobs").delete().eq("id", j.id);
    if (error) { flash(upgradeHint(error.message)); return false; }
    // its crew comes off the Schedule too (the database cascades this once
    // RUN_ME section 14 is in; before that the column isn't there — ignored)
    await sb().from("schedule_days").delete().eq("pact_job_id", j.id);
    let cleanupFailed = false;
    if (paths.length > 0) {
      const { error: se } = await sb().storage.from("docs").remove(paths);
      cleanupFailed = !!se;
    }
    if (openId === j.id) setOpenId(null);
    if (attachJob?.id === j.id) setAttachJob(null);
    if (invJob?.id === j.id) setInvJob(null);
    setJobs((prev) => prev.filter((x) => x.id !== j.id));
    flash(cleanupFailed ? "PO deleted. Some of its files couldn't be cleaned up, so they still count toward storage." : "PO deleted");
    return true;
  };

  // ---------- PO upload: the job builds itself from the partner's PO ----------
  // The PDF is read on the SERVER (same engine every time, no phone-browser
  // quirks); if the server can't be reached, the browser reads it as a backup.
  // Either way the upload always completes — worst case a blank job with the
  // PDF attached and a note to type the details.
  // Their partner's purchase orders price every line at $1.00 — that is the
  // form's placeholder, not an agreement. A dollar is not a price.
  const PLACEHOLDER = 1;
  const realPrice = (n: unknown) => Number(n) > PLACEHOLDER;
  // "8G" is an apartment; "13-02" and "0807-08G" are the partner's own property
  // codes, and calling one of those an apartment on a letter is just wrong
  const isPropertyCode = (v: string) => /^\d+\s*-\s*\w+$/.test(v);
  const unitLabel = (u: string) => {
    const v = (u || "").trim();
    if (!v) return "";
    return `${isPropertyCode(v) ? "Unit" : "Apartment"} ${v.toUpperCase()}`;
  };
  const aptOnly = (u: string) => {
    const v = (u || "").trim();
    return !v || isPropertyCode(v) ? "" : `Apartment ${v.toUpperCase()}`;
  };
  // the person the PO names at the office, if it names one at all
  const poPerson = (j: Job) => {
    const seg = (j.contact || "").split("·").map((x) => x.trim());
    const named = seg[0] && !/\d[\d\s().-]{6,}/.test(seg[0]) ? seg[0] : "";
    return { name: named, title: named ? seg[1] || "" : "" };
  };
  // `from`: the list as saved, the last good copy (this visit's, or the one
  // kept on this phone) when it can't be read, or with neither the standard sheet
  const readBook = async (): Promise<{ items: PriceItem[]; from: "saved" | "copy" | "standard" }> => {
    if (book && Date.now() - book.at < 30_000) return { items: book.items, from: "saved" };
    const { items, ok, store } = await loadPrices();
    if (!ok) return book ? { items: book.items, from: "copy" } : { items, from: "standard" };
    keepBook(items, store, Date.now());
    return { items, from: "saved" };
  };
  const OLD_COPY = "Couldn't read your saved line items just now, so these are the prices this phone had last. Check them before sending anything.";
  // say so rather than quietly pricing with their own line items missing
  const bookSays = (from: "saved" | "copy" | "standard"): string =>
    from === "saved" ? "" : from === "copy" ? OLD_COPY : "Couldn't read your saved line items. Using the standard sheet, so check the prices before sending anything.";
  const priceBook = async (): Promise<PriceItem[]> => {
    const { items, from } = await readBook();
    if (from !== "saved") flash(bookSays(from));
    return items;
  };

  // Work lines for this text, from the price list. Anything the PO already
  // priced stays exactly as the PO wrote it — the list only fills the gaps,
  // and work the PO named in its own words never gets a second copy beside it.
  // the merge itself lives in lib/priceBook.ts so the email intake prices a
  // PO the same way the phone does. Whose job it is decides whose prices it
  // gets: Fairstead and Boulevard have their own list, and an HQS sheet
  const bookOf = (j: Job, text: string, list: PriceItem[]): PriceItem[] =>
    bookFor(list, { partner: j.partner, bill_to: j.bill_to, unit: j.property_unit, text, keys: jobKeys(itemsOf(j), list) });
  // (the unit a line typed on it starts with: sheet rock is by the sheet on theirs)
  const unitOfJob = (j: Job) => (words: string): string => unitOn(words, onPartnerSheet({ partner: j.partner, bill_to: j.bill_to, keys: jobKeys(itemsOf(j), PRICE_BOOK) }));
  // the job as the page has it right now, for an Undo tapped seconds later
  const jobsNow = useRef(jobs);
  jobsNow.current = jobs;
  const busyNow = useRef(busy);
  busyNow.current = busy;
  // a save still on its way to the database lands first
  const landed = (id: string): Promise<unknown> => Promise.allSettled([jobQueue.current[id], saving.current[id]]);

  // "Price from list" on a job already here
  const fillFromList = async (j: Job, auto = false) => {
    if (!auto) {
      setBusy(true, `price:${j.id}`);
      (document.activeElement as HTMLElement | null)?.blur?.(); // (a number just typed is saved by leaving its box)
    }
    try {
      await landed(j.id);
      const { items: list, from } = await readBook();
      // their own prices can't be read and this phone has no copy of them:
      // nothing is priced from the standard sheet behind their back
      if (from === "standard") {
        autoPriced.current.delete(j.id);
        flash("Couldn't read your price list, so nothing was priced. Check your signal and try again.");
        return;
      }
      // Price against the database's copy, never this page's. A tab that sat
      // open while the other admin entered lines holds an old array — saving
      // from it would wipe their work, which is exactly what happened once.
      const { data: row } = await sb().from("pact_jobs").select("*").eq("id", j.id).single();
      if (!row) {
        autoPriced.current.delete(j.id);
        flash("Couldn't read this job just now, so nothing was priced. Check your signal and try again.");
        return;
      }
      const live = { ...j, ...(row as Job) }, before = itemsOf(live);
      stored.current[j.id] = live;
      // What gets priced: the PO's words PLUS every line a person typed in by
      // hand — Admin 2 writing "Plaster" over 130 SF is asking for the plaster
      // job, primer and paint included, and that stays true when someone
      // typed the $6 in themselves (lib/priceBook buttonTexts). A price a
      // person put on a line is never changed by this, see the merge: only
      // its wording and what belongs beside it.
      const texts = buttonTexts(live.description || "", before, list, live);
      // the lines as they are, priced — never a line's unit or quantity changed
      // here: a job someone entered by hand stays the way they entered it (the
      // by-the-room rules run when a PO is first read in, lib/priceBook linesFromPoRead).
      // Opening a job only fills what has no price yet: a new price on the
      // list, or a new line on it, reaches a job already here by the button.
      // Only the button takes lines off: old ones the partner's own sheet has its own line for.
      const done = priceJob(texts, before, bookOf(live, saidOnJob(texts, before, list), list), auto ? { opening: true } : { refresh: true });
      const says = [pricedSays(done, auto), from === "copy" ? OLD_COPY : ""].filter(Boolean).join(" ");
      if (!done.changed) {
        if (!auto) flash(says);
        return;
      }
      // the invoice already went out at the old total: that never changes without a yes
      if (isBilled(live) && (auto || !window.confirm("This job is already marked invoiced or paid. Pricing it from the list changes its lines and its total. Go ahead?"))) return;
      const next = done.items as Item[];
      // opening a job: a line typed, added or saved while this was being worked
      // out stays, and the pricing waits for the next opening
      if (auto) {
        const page = jobsNow.current.find((x) => x.id === j.id);
        if (beforeEdit.current[j.id] || j.id in jobQueue.current || (page && !sameLines(itemsOf(page), itemsOf(j)))) { autoPriced.current.delete(j.id); return; }
      }
      // Lines that still added up to the list's own total are still the list's own
      // after this: the "original price" moves along, so the job is not PRICED by it
      // and spends no invoice number. A job somebody priced stays PRICED.
      const own = live.list_subtotal === null || live.list_subtotal === undefined ? auto : Math.abs(subtotalOf(before) - Number(live.list_subtotal)) < 0.005;
      setItems(live, next, true, own);
      if (auto) flash(says); else flashWithUndo(says, () => putBack(live, next));
    } finally { if (!auto) setBusy(false); }
  };
  // Undo, seconds after "Price from list": the lines as they were, and the
  // job's total with them (it may have been typed by hand). What was changed
  // since, here or on the other admin's phone, is never written over: this
  // looks at the job as it is saved now, and at what this page has on it. The
  // boxes are off while it works, as they are for the button.
  const putBack = async (was: Job, wrote: Item[]) => {
    const free = !busyNow.current;
    if (free) setBusy(true, `price:${was.id}`);
    try {
      (document.activeElement as HTMLElement | null)?.blur?.();
      await landed(was.id);
      const { data: row } = await sb().from("pact_jobs").select("*").eq("id", was.id).single();
      if (!row) { flashWithUndo("Couldn't read this job just now, so nothing was put back. Check your signal and try again.", () => putBack(was, wrote)); return; }
      const now = row as Job, page = jobsNow.current.find((x) => x.id === was.id);
      if (beforeEdit.current[was.id] || was.id in jobQueue.current || !sameLines(itemsOf(now), wrote) || (page && !sameLines(itemsOf(page), wrote))) { flash("A line was changed after that, so the lines were left as they are now."); return; }
      const sum = (its: Item[], pct: number) => exactTotal(workLines(its)) * (1 + pct / 100);
      const rate = taxRate(was), total = Number(now.amount) || 0, asWas = Number(was.amount) || 0;
      // (a total typed by hand comes back whatever the tax is now, unless another was typed since)
      const typed = Math.abs(asWas - sum(itemsOf(was), rate)) > 0.01 && Math.abs(total - sum(wrote, taxRate(now))) <= 0.01;
      // the tax or the total was changed since: the lines come back, and the total follows them
      const moved = !typed && (taxRate(now) !== rate || (Math.abs(total - sum(wrote, rate)) > 0.005 && Math.abs(total - asWas) > 0.005));
      const follows = sum(itemsOf(was), taxRate(now)), own = Math.abs(total - sum(wrote, taxRate(now))) <= 0.01;
      const amount = !moved ? was.amount : follows > 0 || own ? follows : now.amount;
      const money: Partial<Job> = { amount, ...(was.list_subtotal === undefined ? {} : { list_subtotal: was.list_subtotal }) };
      await inOrder(was.id, async () => {
        written.current[was.id] = { ...(written.current[was.id] || {}), ...money };
        await patch(now, { items: itemsOf(was), ...money });
      });
    } catch { /* the save says what went wrong */ } finally {
      if (!jobQueue.current[was.id]) delete written.current[was.id];
      if (free) setBusy(false);
    }
  };

  // Opening a job pulls its CURRENT row before anything else happens — a page
  // that sat open on one phone while the other admin worked holds yesterday's
  // lines, and any save from that copy would erase today's. Once the fresh
  // row is in hand: Admin 2 entered the square feet out in the field, so for
  // Admin 1 the prices fill themselves in from the list — no button to
  // remember. A line that already carries a real price is never touched.
  const autoPriced = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!openId) return;
    let closed = false;
    const first = jobsNow.current.find((x) => x.id === openId);
    (async () => {
      await landed(openId);
      const { data } = await sb().from("pact_jobs").select("*").eq("id", openId).single();
      if (closed || !data) return;
      let fresh = data as Job;
      stored.current[openId] = fresh;
      // a line typed on, added or saved since the tap that opened the job stays on the page
      const page = jobsNow.current.find((x) => x.id === openId);
      if (beforeEdit.current[openId] || openId in jobQueue.current || (first && page && !sameLines(itemsOf(first), itemsOf(page)) && !sameLines(itemsOf(page), itemsOf(fresh)))) return;
      // a sales-tax line left on the work lines comes off first (Admin 1),
      // before anything below saves the lines again
      if (role === "admin" && hasPaperwork(fresh.items)) {
        const id = fresh.id;
        const r = await inOrder(id, () => repairPaperwork(id));
        if (closed) return;
        if (r.job) fresh = r.job; // the row as it stands now, never the first read
      }
      // old wording on the lines heals here, against the row just fetched —
      // so the jobs already in the portal pick up the cleanup one by one
      // even before RUN_ME.sql sweeps the rest
      const cleaned = cleanLineWording(itemsOf(fresh));
      // (a leftover tax line is never written back by this heal: it waits for its own
      // repair. And what an invoice went out for keeps its words: the papers print the new ones)
      if (cleaned.changed && (role === "admin" || role === "office") && !isBilled(fresh) && !hasPaperwork(cleaned.items)) {
        fresh = { ...fresh, items: cleaned.items };
        sb().from("pact_jobs").update({ items: cleaned.items }).eq("id", fresh.id).then(() => null);
      }
      setJobs((prev) => prev.map((x) => (x.id === openId ? { ...x, ...fresh } : x)));
      // (what an invoice went out for is never changed by opening it, nor a canceled job, which has no lines on show)
      if (role !== "admin" || isBilled(fresh) || fresh.canceled || autoPriced.current.has(openId)) return;
      // (a total typed by hand, with nothing priced under it, waits for the button: that one has an Undo.
      // A PO's $1 a row is no total)
      if (Number(fresh.amount) > itemsOf(fresh).length && !exactTotal(workLines(itemsOf(fresh)))) return;
      const needs = itemsOf(fresh).some((it) => Number(it.qty) > 0 && it.description.trim() && !realPrice(it.unit_price));
      if (!needs) return;
      autoPriced.current.add(openId);
      await fillFromList(fresh, true);
    })();
    return () => { closed = true; };
  }, [openId, role]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- test POs: three jobs to try the whole flow on, gone in one tap ----------
  // Marked in their notes and partner, so "Delete test POs" finds exactly
  // them and nothing else. Their lines come from the price list the way a
  // read-in PO's would: plaster by the square foot with its primer and paint
  // by the room, baseboard by the linear foot, an apartment at the apartment price.
  const TEST_MARK = "🧪 Test PO";
  const isTestJob = (j: Job) => (j.notes || "").includes(TEST_MARK) || (j.partner || "").startsWith("TEST ");
  const addTestPos = async () => {
    if (!canPrice) return;
    setBusy(true);
    try {
      const bk = await priceBook();
      const day = today();
      const samples = [
        { po: "900001", address: "908 Ashford St, Brooklyn, NY 11207", apt: "4D", description: "Wall cracking: bedroom wall scrape plaster paint, bathroom wall scrape plaster paint", extra: [] as Item[] },
        { po: "900002", address: "2156 Linden Blvd, Brooklyn, NY 11207", apt: "12D", description: "Remove existing baseboard throughout the apartment and install new; prime and paint the kitchen and hallway", extra: [{ description: "Remove and replace baseboard", qty: 1, unit: "LF", unit_price: 0 }] as Item[] },
        { po: "900003", address: "1355 E 18th St, Brooklyn, NY 11230", apt: "5M", description: "Paint 2 bedroom 1 bath apartment", extra: [] as Item[] },
      ];
      let made = 0;
      for (const t of samples) {
        if (jobs.some((j) => (j.po_number || j.job_number) === t.po)) continue;
        const lines = [...t.extra, ...(priceLinesFor(t.description, { book: bookFor(bk, { partner: "TEST Boulevard", text: t.description, unit: t.apt }) }) as Item[])];
        const sub = lines.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.unit_price) || 0), 0);
        const { data, error } = await insertJob({
          partner: "TEST Boulevard", development: "", job_number: t.po, po_number: t.po, description: t.description, address: t.address, property_unit: t.apt,
          start_date: day, items: lines, amount: Math.round(sub * 1.08875 * 100) / 100, list_subtotal: sub,
          notes: `${TEST_MARK} made ${prettyDate(day)} to try the portal on: put a crew on it, text them, send photos, then tap "Delete test POs" on Billing`,
        });
        if (error || !data) { flash(upgradeHint(error?.message || "", "Couldn't make the test POs")); break; }
        made += 1;
      }
      if (made) { await load(); flash(`${made} test PO${made === 1 ? "" : "s"} added (900001 to 900003, today). Put a crew on them from the PACT Schedule; Delete test POs takes them off.`); }
      else flash("The test POs are already here (900001 to 900003)");
    } finally { setBusy(false); }
  };
  const deleteTestPos = async () => {
    const mine = jobs.filter(isTestJob);
    if (!mine.length) { flash("No test POs here"); return; }
    if (!window.confirm(`Delete the ${mine.length} test PO${mine.length === 1 ? "" : "s"} (${mine.map((j) => j.po_number || j.job_number).join(", ")}) with their photos, documents and crew? Nothing else is touched.`)) return;
    setBusy(true);
    try { for (const j of mine) await deleteJobNow(j); } finally { setBusy(false); }
  };

  // a paper the portal made, filed on the job — never merged back into a package, never re-read as the PO
  const isMade = (a: { path?: string; name?: string }) => /\/made\//.test(a.path || "");
  // of those, Admin 2 sees only the photos PDF ("PO 116843 photos.pdf", the
  // name lib/photoPdf photoPdfName gives it) and the work orders (the Work
  // Order page files them under made/work-orders/, and they carry no prices):
  // the invoice and the proposal letters carry prices. So do the ones
  // uploaded by hand: a Word letter
  // (Upload PO or proposal, a folder of proposals) is always our own
  // proposal, a partner's PO comes as a PDF; and a file named as a proposal
  // or an invoice
  const pricedPaper = (a: { path?: string; name?: string }) =>
    isMade(a) ? !(/^PO .+ photos\.pdf$/.test(a.name || "") || /\/made\/work-orders\//.test(a.path || "")) : /\.(docx?|rtf|odt)$/i.test(a.name || "") || /(^|[^a-z])(proposals?|invoices?)([^a-z]|$)/i.test(a.name || "");
  const seesPaper = (a: { path?: string; name?: string }) => canPrice || !pricedPaper(a);

  // ---------- a job's photos, ready for a PDF ----------
  // Fetched one at a time and redrawn by the browser before they go in: that
  // bakes the phone's orientation into the pixels (pdf-lib ignores the EXIF
  // tag, so a portrait shot would print sideways), turns HEIC, WEBP or GIF into
  // a JPEG where the browser can read them, and makes each one small, so the
  // phone holds one small copy of each instead of several large ones. Together
  // they stay under `room` bytes: the PDF has to go through by email.
  // `ok` false: this browser can't read it, so the PDF can't hold it.
  // With many of them it says how far it is (`say`; the callers clear it)
  type PdfPic = { a: { name: string; path: string }; file: File; ok: boolean };
  const photosForPdf = async (list: { name: string; path: string }[], room: number, limit: number, say = true): Promise<{ pics: PdfPic[]; missed: string[] }> => {
    const pics: PdfPic[] = [];
    const missed: string[] = [];
    if (list.length === 0) return { pics, missed };
    const cap = (await photoLimits()).each * MB;
    const { data, error } = await sb().storage.from("docs").createSignedUrls(list.map((a) => a.path), 3600);
    if (error || !data) throw new Error(error?.message || "couldn't reach the photos");
    for (const [i, a] of list.entries()) {
      if (say && list.length > 8) setProgress(`Adding the photos… ${i + 1} of ${list.length}`);
      const url = data.find((d) => d.path === a.path)?.signedUrl;
      const res = url ? await fetch(url).catch(() => null) : null;
      const raw = res && res.ok ? await res.blob().catch(() => null) : null;
      if (!raw || !raw.size) { missed.push(a.name); continue; }
      const file = await shrinkImage(new File([raw], a.name, { type: raw.type }), { cap, always: true });
      pics.push({ a, file, ok: await fitsPdf(file) });
    }
    const able = pics.filter((p) => p.ok);
    (await fitPictures(able.map((p) => p.file), room, limit)).forEach((file, i) => { able[i].file = file; });
    return { pics, missed };
  };
  // what a picture's page adds to a PDF beside the picture itself
  const PIC_PAGE = 1_500;
  // " · 2 pictures couldn't go in: …", or nothing
  const leftOut = (names: string[], what = "picture") =>
    names.length ? ` · ${names.length} ${what}${names.length === 1 ? "" : "s"} couldn't go in: ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` and ${names.length - 3} more` : ""}` : "";
  // "6.3 MB", or that it wouldn't go under the limit, and why. `own`: what the pages that aren't photos weigh
  const sizeWords = (bytes: number, limitMb: number, own = 0): string =>
    bytes <= limitMb * MB ? mbWords(bytes) : `${mbWords(bytes, true)}, over the ${limitMb} MB limit: ${overWhy(limitMb * MB, "the PDFs on the job weigh", own)}`;

  // ---------- the job's photos as one PDF to send ----------
  const makePhotoPdf = async (j: Job) => {
    const imgs = (j.attachments || []).filter((a) => isImg(a.name) && seesPaper(a));
    if (imgs.length === 0) { flash("No photos on this job yet"); return; }
    setBusy(true, `photopdf:${j.id}`);
    try {
      const { buildPhotoPdf, photoPdfName } = await import("@/lib/photoPdf");
      const job = { po: j.po_number || j.job_number || "", partner: j.partner || "", address: j.address || "", apt: j.property_unit || "", description: j.description || "", date: prettyDate(today()) };
      const logo = await logoBytes();
      const limit = (await photoLimits()).file;
      // (what the page with the job and the logo takes comes off the room for the photos)
      const bare = (await buildPhotoPdf(job, [], logo)).bytes.length;
      const { pics, missed } = await photosForPdf(imgs, limit * MB - bare - imgs.length * PIC_PAGE, limit * MB);
      if (pics.length === 0) throw new Error("none of the photos would download");
      const photos: { name: string; bytes: Uint8Array; type?: string }[] = [];
      for (const p of pics) photos.push({ name: p.a.name, bytes: new Uint8Array(await p.file.arrayBuffer()), type: p.file.type || undefined });
      const made = await buildPhotoPdf(job, photos, logo);
      photos.length = 0; // the pictures are in the PDF now; let the phone free them
      // one Blob of the PDF serves both the download and the copy kept on the job
      const b = made.bytes;
      const pdf = new Blob([b.byteOffset === 0 && b.byteLength === b.buffer.byteLength ? (b.buffer as ArrayBuffer) : (b.slice().buffer as ArrayBuffer)], { type: "application/pdf" });
      const name = photoPdfName(job);
      saveBytes(pdf, name, "application/pdf");
      const kept = await keepOnJob(j, pdf, name, "application/pdf");
      const pages = `${made.pages} page${made.pages === 1 ? "" : "s"}, ${sizeWords(b.byteLength, limit)}`;
      const names = leftOut([...missed, ...made.skipped]);
      flash(kept ? `Photos PDF saved (${pages}) · a copy is kept on the job${names}` : `Photos PDF downloaded (${pages}) · the copy couldn't be kept on the job${names}`);
    } catch (err) {
      flash(`Couldn't build the photos PDF (${err instanceof Error ? err.message.slice(0, 80) : "unknown"})`);
    } finally { setProgress(""); setBusy(false); }
  };

  // ---------- the proposal letter ----------
  const logoBytes = async (): Promise<Uint8Array | undefined> => {
    try {
      const r = await fetch("/logo.png");
      return r.ok ? new Uint8Array(await r.arrayBuffer()) : undefined;
    } catch { return undefined; }
  };

  // bytes, or a Blob already made of them (the photos PDF hands the same one to keepOnJob)
  const saveBytes = (bytes: Uint8Array | Blob, name: string, type: string) => {
    let blob: Blob;
    if (bytes instanceof Blob) blob = bytes;
    else { const ab = new ArrayBuffer(bytes.byteLength); new Uint8Array(ab).set(bytes); blob = new Blob([ab], { type }); }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  // the job's proposal letter — the same shape the reader here understands,
  // so a signed copy coming back makes the invoice without retyping anything
  // everything the proposal letter says, for the view and the file alike
  const proposalFields = async (j: Job) => {
    let lines = cleanLineWording(workLines(itemsOf(j))).items
      .filter((it) => it.description.trim() && Number(it.qty) > 0)
      .map((it) => ({ description: it.description, qty: Number(it.qty), unit: it.unit, unit_price: Number(it.unit_price) || 0 }));
    if (lines.length === 0) {
      const words = j.description || "";
      const seeded = mergePricedLines(words, [], bookOf(j, words, await priceBook())) as Item[];
      lines = seeded.map((it) => ({ description: it.description, qty: Number(it.qty) || 1, unit: it.unit, unit_price: Number(it.unit_price) || 0 }));
    }
    return {
      poNumber: j.po_number || j.job_number || "",
      date: prettyDate(today()),
      // whoever the PO named at the office, otherwise whoever Settings says
      // these go to. A "Contact info" name with a phone beside it is the super
      // who lets the crew in — not who a proposal is addressed to.
      attn: poPerson(j).name || attnSaved.name || "",
      attnTitle: poPerson(j).name ? poPerson(j).title : attnSaved.title || "",
      // the partner's office, the way their own letters print it: the address
      // on one line, with no company name above it — the letter is going TO a
      // person, and the company is named on the purchase order already
      billTo: (() => {
        const seen = new Set<string>();
        const same = (a: string, b: string) => a.toLowerCase().replace(/[^a-z0-9]/g, "") === b.toLowerCase().replace(/[^a-z0-9]/g, "");
        const attnName = (j.contact || "").split("·")[0].replace(/\s*\d[\d\s().-]{6,}$/, "").trim();
        const attnRole = (j.contact || "").split("·")[1]?.trim() || "";
        const parts = (j.bill_to || "").split(/,\s*/).map((x) => (x || "").trim()).filter(Boolean)
          .filter((x) => !same(x, j.partner || "") && !same(x, attnName) && !same(x, attnRole))
          .filter((x) => { const k = x.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
        return parts.length > 0 ? [parts.join(", ")] : [];
      })(),
      // their own letters print the street and the apartment. The partner's
      // property code ("13-02") is their internal filing, not part of an address
      serviceAddress: [j.address, aptOnly(j.property_unit || "")].filter(Boolean).join(", "),
      lines,
      taxPct: taxRate(j),
    };
  };

  const proposalBytes = async (j: Job): Promise<{ bytes: Uint8Array; name: string } | null> => {
    const { buildProposalDocx, proposalFileName } = await import("@/lib/proposalDoc");
    const fields = await proposalFields(j);
    // a letter with nothing priced on it isn't a proposal
    if (!fields.lines.some((l) => l.description.trim() && l.qty > 0 && l.unit_price > 0)) return null;
    return { bytes: buildProposalDocx(fields, await logoBytes()), name: proposalFileName(fields) };
  };

  const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

  // The proposal as a PDF — what actually gets sent. It looks the same wherever
  // it is opened, and a signed copy still reads straight back in here.
  const proposalPdfBytes = async (j: Job): Promise<{ bytes: Uint8Array; name: string } | null> => {
    const { buildProposalPdf, proposalPdfName } = await import("@/lib/proposalPdf");
    const fields = await proposalFields(j);
    if (!fields.lines.some((l) => l.description.trim() && l.qty > 0 && l.unit_price > 0)) return null;
    return { bytes: await buildProposalPdf(fields, await logoBytes()), name: proposalPdfName(fields) };
  };

  const makeProposalPdf = async (j: Job) => {
    setBusy(true);
    try {
      const made = await proposalPdfBytes(j);
      if (!made) { flash("Nothing priced on this job yet: fill the work lines in first"); return; }
      const { bytes, name: def } = made;
      const name = askFileName(def);
      if (!name) return;
      saveBytes(bytes, name, "application/pdf");
      await keepOnJob(j, bytes, def, "application/pdf");
      await stampProposalSent(j);
      flash("Proposal saved as a PDF. A copy is kept on the job, and the signed one reads straight back in here.");
    } catch (err) {
      flash(`Couldn't build the proposal (${err instanceof Error ? err.message.slice(0, 60) : "unknown"})`);
    } finally { setBusy(false); }
  };

  const makeProposal = async (j: Job) => {
    setBusy(true);
    try {
      const made = await proposalBytes(j);
      if (!made) { flash("Nothing priced on this job yet: fill the work lines in first"); return; }
      const { bytes, name: def } = made;
      const name = askFileName(def);
      if (!name) return;
      saveBytes(bytes, name, DOCX);
      await keepOnJob(j, bytes, def, DOCX);
      await stampProposalSent(j);
      flash("Proposal saved. A copy is kept on the job, and the signed one reads straight back in here.");
    } catch (err) {
      flash(`Couldn't build the proposal (${err instanceof Error ? err.message.slice(0, 60) : "unknown"})`);
    } finally { setBusy(false); }
  };

  // One PO in, both papers out: the proposal to send now and the invoice for
  // when the work is done. Each saves on its own tap so no browser blocks the
  // second file, and "both" saves them back to back.
  // the one-shot card saves straight off — no name to type, same as the invoice
  const saveProposalPdfFor = async (j: Job, quiet = false): Promise<boolean> => {
    if (!quiet) setBusy(true);
    try {
      const made = await proposalPdfBytes(j);
      if (!made) { flash("Nothing priced on this job yet: fill the work lines in first"); return false; }
      const { bytes, name } = made;
      saveBytes(bytes, name, "application/pdf");
      await keepOnJob(j, bytes, name, "application/pdf");
      await stampProposalSent(j);
      if (!quiet) flash("Proposal saved as a PDF. A copy is kept on the job.");
      return true;
    } catch (err) {
      flash(`Couldn't build the proposal (${err instanceof Error ? err.message.slice(0, 60) : "unknown"})`);
      return false;
    } finally { if (!quiet) setBusy(false); }
  };

  const saveProposalFor = async (j: Job, quiet = false): Promise<boolean> => {
    if (!quiet) setBusy(true);
    try {
      const made = await proposalBytes(j);
      if (!made) { flash("Nothing priced on this job yet: fill the work lines in first"); return false; }
      const { bytes, name } = made;
      saveBytes(bytes, name, DOCX);
      await keepOnJob(j, bytes, name, DOCX);
      await stampProposalSent(j);
      if (!quiet) flash("Proposal saved. A copy is kept on the job.");
      return true;
    } catch (err) {
      flash(`Couldn't build the proposal (${err instanceof Error ? err.message.slice(0, 60) : "unknown"})`);
      return false;
    } finally { if (!quiet) setBusy(false); }
  };

  // what it weighs and what couldn't go in, in words; null: it didn't build, and that is said here
  const saveInvoiceFor = async (j0: Job): Promise<string | null> => {
    let j = j0;
    try {
      const theOrg = await companyOrg();
      if (!theOrg) { flash("Company details haven't loaded. Check your signal and try again."); return null; }
      if (!hasLines(j)) { flash("Couldn't build the invoice: the job needs at least one priced work line"); return null; }
      // the invoice number is given out the moment an invoice is built, if the
      // job has none yet — the same number the zip package carries later
      const no = await claimInvoiceNo(j.id, j.invoice_number);
      if (no !== (j.invoice_number || "")) { j = { ...j, invoice_number: no }; setJobs((prev) => prev.map((x) => (x.id === j.id ? { ...x, invoice_number: no } : x))); }
      const made = await buildPackageBytes(j, theOrg);
      if (!made) { flash("Couldn't build the invoice: the job needs at least one priced work line"); return null; }
      saveBytes(made.bytes, invoiceFileName(j), "application/pdf");
      await keepOnJob(j, made.bytes, invoiceFileName(j), "application/pdf");
      return `The invoice is ${sizeWords(made.bytes.length, made.limit, made.own)}${leftOut(made.missed, "file")}`;
    } catch (err) {
      flash(`Couldn't build the invoice (${err instanceof Error ? err.message.slice(0, 60) : "unknown"})`);
      return null;
    }
  };

  const saveBoth = async (j: Job) => {
    setBusy(true, `both:${j.id}`);
    try {
      const p = await saveProposalPdfFor(j, true);
      await new Promise((r) => setTimeout(r, 600)); // let the first download land
      const invoice = await saveInvoiceFor(j);
      // whatever actually happened is what gets said
      if (p && invoice) flash(`Proposal and invoice both saved. ${invoice}`);
      else if (p) flash("Proposal saved. The invoice didn't build (see the message above).");
      else if (invoice) flash(`Invoice saved. The proposal didn't build. ${invoice}`);
    } finally { setProgress(""); setBusy(false); }
  };

  // every proposal from a folder import, in one zip
  const downloadFolderProposals = async () => {
    if (!folderResult || folderResult.made.length === 0 || busy) return;
    const fname = askFileName(`proposals_${today()}.zip`);
    if (!fname) return;
    setBusy(true, "zip:prop");
    try {
      const { zipSync } = await import("fflate");
      const files: Record<string, Uint8Array> = {};
      let done = 0;
      for (const j of folderResult.made) {
        setProgress(`Writing proposals… ${++done} of ${folderResult.made.length}`);
        const live = jobs.find((x) => x.id === j.id) || j;
        try {
          const made = await proposalBytes(live);
          if (!made) continue;
          const { bytes, name } = made;
          let nm = name;
          for (let n = 2; files[nm]; n++) nm = name.replace(/\.docx$/i, ` (${n}).docx`);
          files[nm] = bytes;
          await keepOnJob(live, bytes, name, DOCX);
          await stampProposalSent(live);
        } catch { /* one bad letter must not stop the rest */ }
      }
      if (Object.keys(files).length === 0) { flash("Couldn't build any of them. Open one and check its work lines."); return; }
      saveBytes(zipSync(files, { level: 1 }), fname, "application/zip");
      flash(`${Object.keys(files).length} proposal${Object.keys(files).length === 1 ? "" : "s"} saved`);
    } finally { setProgress(""); setBusy(false); }
  };

  // read it on screen before it goes anywhere
  const [viewJob, setViewJob] = useState<{ job: Job; f: Awaited<ReturnType<typeof proposalFields>> } | null>(null);
  const viewProposal = async (j: Job) => {
    setBusy(true);
    try { setViewJob({ job: j, f: await proposalFields(j) }); }
    catch (err) { flash(`Couldn't build the proposal (${err instanceof Error ? err.message.slice(0, 60) : "unknown"})`); }
    finally { setBusy(false); }
  };

  // the empty one to fill in by hand
  const blankProposal = async () => {
    setBusy(true);
    try {
      const { buildProposalDocx, BLANK_PROPOSAL } = await import("@/lib/proposalDoc");
      const name = askFileName("proposal template.docx");
      if (!name) return;
      saveBytes(buildProposalDocx({ ...BLANK_PROPOSAL, date: prettyDate(today()) }, await logoBytes()), name,
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
      flash("Template saved. Fill it in, keep the layout, and uploading it back here builds the job.");
    } catch (err) {
      flash(`Couldn't build the template (${err instanceof Error ? err.message.slice(0, 60) : "unknown"})`);
    } finally { setBusy(false); }
  };

  // what a PO's read turns into on the job — the same lines the email intake makes
  const linesFromPo = async (f: PactPoFields, unreadable: boolean, amount: number): Promise<{ items: Item[]; amount: number; warnings: string[] }> =>
    linesFromPoRead(f, unreadable, amount, await priceBook()) as { items: Item[]; amount: number; warnings: string[] };

  // ---------- re-read a job's PO from its attached PDF ----------
  // The job is rebuilt from the PDF the way a fresh upload would build it —
  // through the server's reader (Claude when it is switched on), then the
  // price list. Everything the PO says is replaced; photos and the PDF stay.
  const smartOn = async (): Promise<boolean> => {
    try { return !!((await (await fetch("/api/parse-po")).json()) as { smart?: boolean }).smart; } catch { return false; }
  };
  const rereadJob = async (j: Job, quiet = false): Promise<"claude" | "rules" | "none"> => {
    // the PO's own PDF, never a paper the portal made (the photos PDF, the kept invoice)
    const pdf = (j.attachments || []).find((a) => /\.pdf$/i.test(a.name) && !isMade(a));
    if (!pdf) { if (!quiet) flash("No PO PDF on this job to re-read"); return "none"; }
    const { data: signed, error: se } = await sb().storage.from("docs").createSignedUrl(pdf.path, 600);
    if (se || !signed) { if (!quiet) flash("Couldn't fetch the PO PDF. Check your signal and try again."); return "none"; }
    const res0 = await fetch(signed.signedUrl).catch(() => null);
    if (!res0 || !res0.ok) { if (!quiet) flash("Couldn't download the PDF"); return "none"; }
    const bytes = await res0.blob();
    const { data: { session } } = await sb().auth.getSession();
    const res = await fetch("/api/parse-po", {
      method: "POST",
      headers: { "Content-Type": "application/pdf", ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
      body: bytes,
    });
    if (!res.ok) { if (!quiet) flash(`The reader couldn't be reached (${res.status}). Try again.`); return "none"; }
    const out = (await res.json()) as { fields: PactPoFields & { taxPct?: number }; readBy?: "claude" | "rules"; note?: string };
    const f = out.fields;
    const unreadable = !f.po && !f.partner && !f.desc;
    if (unreadable) { if (!quiet) flash("The PDF couldn't be read. Nothing changed."); return "none"; }
    const amount = f.amount;
    const { items, amount: amountOut, warnings: listNotes } = await linesFromPo(f, false, amount);
    const stamp = `${out.readBy === "claude" ? "🔁 Re-read by Claude" : "🔁 Re-read by the rules"} ${prettyDate(localISO(new Date()))}${out.note ? ` (${out.note})` : ""}`;
    // (the notes are read by everyone with the card open: words, never money)
    const flags = [...(f.warnings || []), ...(listNotes || [])].map((w) => `⚠ ${noMoney(w)}`);
    const notes = `${(j.notes || "").trim()}${(j.notes || "").trim() ? "\n" : ""}${stamp}${flags.length ? `\n${flags.join("\n")}` : ""}`;
    const patchRow: Partial<Job> = {
      description: (f.desc || f.scope).slice(0, 600), amount: amountOut, items,
      po_date: f.poDate, address: f.address, property_unit: f.punit, contact: f.contact, bill_to: f.billBlock, notes,
      ...(f.partner ? { partner: f.partner } : {}),
      ...(f.po ? { po_number: f.po, job_number: f.po } : {}),
      ...(f.taxPct !== undefined ? { tax_pct: f.taxPct } : {}),
      // (a new day here moves the job's crew rows with it — RUN_ME section 14's trigger)
      ...(f.accessDate && !j.work_done ? { start_date: f.accessDate } : {}),
      // the auto price starts over — this read's lines are the new "original"
      list_subtotal: subtotalOf(items),
    };
    let { error } = await sb().from("pact_jobs").update(patchRow).eq("id", j.id);
    if (error && /list_subtotal/i.test(error.message)) { // before RUN_ME section 15
      delete patchRow.list_subtotal;
      ({ error } = await sb().from("pact_jobs").update(patchRow).eq("id", j.id));
    }
    if (error) { if (!quiet) flash(upgradeHint(error.message)); return "none"; }
    // a crew row that carried the old wording (the crew text reads the row's copy first) follows the job,
    // matched on what it says (a doubled space or a trailing one must not leave it behind)
    if (patchRow.description && patchRow.description !== (j.description || "")) {
      const squash = (s: string) => (s || "").replace(/\s+/g, " ").trim();
      const { data: crewRows } = await sb().from("schedule_days").select("id,description").eq("pact_job_id", j.id);
      const stale = ((crewRows || []) as { id: string; description?: string | null }[]).filter((r) => squash(r.description || "") === squash(j.description || "")).map((r) => r.id);
      if (stale.length) await sb().from("schedule_days").update({ description: patchRow.description }).in("id", stale).then(() => null, () => null);
    }
    setJobs((prev) => prev.map((x) => (x.id === j.id ? { ...x, ...patchRow } : x)));
    if (!quiet) flash(`PO ${f.po || ""} re-read ${out.readBy === "claude" ? "by Claude" : "by the rules"} · ${items.length} line${items.length === 1 ? "" : "s"}`);
    return out.readBy === "claude" ? "claude" : "rules";
  };

  // ---------- one-time clean-up of what the old email intake made ----------
  // Jobs that came in by email and nobody has touched go. A job someone has
  // put photos on, or priced for real, stays — that work is worth more than
  // a tidy list. "Real" money means at least $100 on the job, so a $13 line
  // the reader invented doesn't count as priced.
  const isEmailJob = (j: Job) => (j.notes || "").startsWith("📧");
  const hasPhotos = (j: Job) => (j.attachments || []).some((a) => isImg(a.name));
  const hasRealPrices = (j: Job) => Number(j.amount || 0) >= 100
    || workLines(j.items).some((it) => (Number(it.qty) || 0) * (Number(it.unit_price) || 0) >= 100);
  const emailJobsToClean = () => jobs.filter((j) => isEmailJob(j) && !hasPhotos(j) && !hasRealPrices(j));
  const cleanupEmailJobs = async () => {
    const gone = emailJobsToClean();
    const kept = jobs.filter((j) => isEmailJob(j) && !gone.includes(j));
    if (gone.length === 0) { flash("Nothing to clean up"); return; }
    const name = (j: Job) => `PO ${j.po_number || j.job_number || "?"}${j.address ? ` · ${j.address.split(",")[0]}` : ""}`;
    const why = (j: Job) => [hasPhotos(j) && "photos", hasRealPrices(j) && `${fmt(Number(j.amount) || 0)}`].filter(Boolean).join(" + ");
    const msg = `Delete ${gone.length} email import${gone.length === 1 ? "" : "s"} nobody has worked on?\n\n${gone.slice(0, 12).map(name).join("\n")}${gone.length > 12 ? `\n…and ${gone.length - 12} more` : ""}`
      + (kept.length ? `\n\nKEPT (photos or real prices): ${kept.slice(0, 8).map((j) => `${name(j)} (${why(j)})`).join("; ")}${kept.length > 8 ? "…" : ""}` : "")
      + "\n\nThe deleted jobs and their files disappear for good. Hand-made and phone-uploaded jobs are not touched.";
    if (!window.confirm(msg)) return;
    setBusy(true);
    let done = 0;
    for (const j of gone) if (await deleteJobNow(j)) done += 1;
    setBusy(false);
    flash(`${done} of ${gone.length} deleted · ${kept.length} kept for their photos or prices`);
  };

  // ---------- invoice numbers in a straight line ----------
  // Invoices count up by one. Deleting jobs (the email imports, say) leaves a
  // hole — 620, then 631 — and every invoice after it sits ten too high. This
  // closes the hole: every invoice above the last number before it moves down,
  // in order, so the sequence reads 620, 621, 622… again. An invoice already
  // marked sent or paid keeps its number unless the owner says otherwise —
  // the partner has that number on their side.
  const renumberInvoices = async () => {
    type Row = { id: string; invoice_number?: string | null; invoice_sent?: string | null; received?: boolean; canceled?: boolean; po_number?: string; job_number?: string; address?: string; created_at?: string; attachments?: { name: string; path: string }[] | null };
    const { data, error } = await sb().from("pact_jobs").select("id,invoice_number,invoice_sent,received,canceled,po_number,job_number,address,created_at,attachments");
    if (error) { flash(upgradeHint(error.message)); return; }
    const rows = ((data || []) as Row[])
      .map((r) => ({ r, n: /^\d+$/.test(String(r.invoice_number || "").trim()) ? parseInt(String(r.invoice_number).trim(), 10) : NaN }))
      // only the portal's own run counts — an old hand-typed "12" is not a hole
      .filter((x) => Number.isFinite(x.n) && x.n > INVOICE_FLOOR)
      .sort((a, b) => a.n - b.n || String(a.r.created_at || "").localeCompare(String(b.r.created_at || "")));
    // two jobs on one number: sort that out by hand first — moving numbers
    // around a duplicate could hand two jobs the same one for good
    const twin = rows.find((x, i) => i > 0 && rows[i - 1].n === x.n);
    if (twin) { flash(`Two jobs share invoice #${twin.n}. Give one of them its own number first (PO details → Invoice #).`); return; }
    // the last number before the first hole — offered as the starting point,
    // and the owner confirms it: an older hole from some long-deleted job must
    // never pull already-sent invoices down with it
    let gapAt = -1;
    for (let i = 0; i + 1 < rows.length; i++) if (rows[i + 1].n > rows[i].n + 1) { gapAt = i; break; }
    if (gapAt < 0) { flash("Invoice numbers already go up by one. Nothing to fix."); return; }
    const typed = window.prompt(`Continue the numbers from which invoice? Everything above it moves down to follow on; it and everything before it stay as they are.`, String(rows[gapAt].n));
    if (typed === null) return;
    const last = /^\d+$/.test(typed.trim()) ? parseInt(typed.trim(), 10) : NaN;
    if (!Number.isFinite(last) || last <= INVOICE_FLOOR) { flash(`"${typed}" isn't an invoice number in the portal's run (above ${INVOICE_FLOOR})`); return; }
    const above = rows.filter((x) => x.n > last);
    if (above.length === 0) { flash(`Nothing above #${last} to move`); return; }
    if (above[0].n === last + 1 && !above.some((x, i) => i > 0 && x.n > above[i - 1].n + 1)) { flash(`The numbers after #${last} already go up by one`); return; }
    const label = (x: { r: Row; n: number }) => `PO ${x.r.po_number || x.r.job_number || "?"}${x.r.address ? ` · ${x.r.address.split(",")[0]}` : ""}${x.r.canceled ? " (canceled)" : ""}`;
    const sent = above.filter((x) => x.r.invoice_sent || x.r.received);
    let keep = new Set<string>();
    if (sent.length > 0) {
      const also = window.confirm(`${sent.length} of the invoices after #${last} ${sent.length === 1 ? "was" : "were"} already marked sent or paid:\n\n${sent.slice(0, 10).map((x) => `#${x.n}  ${label(x)}`).join("\n")}${sent.length > 10 ? "\n…" : ""}\n\nOK renumbers those too (tell the partner the new number). Cancel leaves those as they are and renumbers only the rest.`);
      if (!also) keep = new Set(sent.map((x) => x.r.id));
    }
    const kept = new Set(above.filter((x) => keep.has(x.r.id)).map((x) => x.n));
    const plan: { x: { r: Row; n: number }; to: number }[] = [];
    let next = last;
    for (const x of above) {
      if (keep.has(x.r.id)) continue;
      do { next += 1; } while (kept.has(next));
      if (next !== x.n) plan.push({ x, to: next });
    }
    const nextNew = Math.max(INVOICE_FLOOR, next, ...kept) + 1;
    if (plan.length === 0) { flash(`Nothing to move. The next new invoice is #${nextNew}.`); return; }
    const msg = `Close the hole after #${last}? ${plan.length} invoice${plan.length === 1 ? "" : "s"} move${plan.length === 1 ? "s" : ""} down:\n\n${plan.slice(0, 14).map((p) => `#${p.x.n} → #${p.to}  ${label(p.x)}`).join("\n")}${plan.length > 14 ? `\n…and ${plan.length - 14} more` : ""}\n\nThe next new invoice will be #${nextNew}. Invoice PDFs already saved on these jobs are removed. Download them again with the new number.`;
    if (!window.confirm(msg)) return;
    setBusy(true);
    let done = 0, stopped = "";
    // in order of the old numbers: each new number sits below every old number
    // still to come, so no two jobs ever hold the same one, even for a moment
    for (const p of plan) {
      const { error: e } = await sb().from("pact_jobs").update({ invoice_number: String(p.to) }).eq("id", p.x.r.id);
      if (e) { console.warn(e.message); stopped = `Stopped at #${p.x.n}`; break; }
      done += 1;
      // the invoice PDF the portal shelved carries the old number in its name —
      // off the shelf it goes; the next download makes a fresh one. The list is
      // read again right here: another phone may have added photos since the
      // click, and those stay. Only the portal's own shelf is touched, never a
      // file someone uploaded.
      const { data: cur } = await sb().from("pact_jobs").select("attachments").eq("id", p.x.r.id).single();
      const atts = ((cur as { attachments?: { name: string; path: string }[] } | null)?.attachments) || [];
      const stale = atts.filter((a) => /\/made\/invoice /i.test(a.path));
      if (stale.length) {
        try { await sb().storage.from("docs").remove(stale.map((a) => a.path)); } catch { /* best effort */ }
        await sb().from("pact_jobs").update({ attachments: atts.filter((a) => !stale.includes(a)) }).eq("id", p.x.r.id);
      }
    }
    setBusy(false);
    await load();
    // one message, and the truth: a run that stopped short says so, and
    // doesn't claim a next number it can't know
    flash(stopped
      ? `${stopped}. ${done} of ${plan.length} moved. Run Renumber invoices… again to finish.`
      : `${done} invoice${done === 1 ? "" : "s"} renumbered. The next new one is #${nextNew}.`);
  };

  const handlePo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setOneShot(null); // whatever was offered for the last PO no longer applies
    setBusy(true, "po");
    try {
      // (a list that couldn't be read is said with the last words, not in a message the next one covers)
      let old = "";
      const out = await intakePoFile(file, async () => { const { items, from } = await readBook(); old = bookSays(from); return items; });
      setBusy(false);
      if (out.kind === "release") { flash("That's a NYCHA release. Upload it on the Releases tab: + Add release, then From release PDFs. PACT only takes partner POs and proposal letters."); return; }
      // the intake's own words when it says nothing was made — the hint alone would hide that
      if (out.kind === "error") { flash(/nothing was created/i.test(out.message) ? out.message : upgradeHint(out.message)); return; }
      await load();
      setOpenId(out.id); showDetailsFor(out.id);
      // the work order the intake made from the PO and kept on the job, said last
      const woMade = (m: string) => (out.workOrder === "kept" ? `${m.replace(/\.$/, "")} · work order made` : m);
      if (out.kind === "dupe") {
        const label = out.po ? `PO ${out.po}` : "That proposal";
        // a work order typed up or made earlier is never written over, so one made from the shorter wording is pointed out
        const behind = out.workOrder === "already" ? " · the work order on the job still has the old wording: open Work order from the job menu and download it again" : "";
        // (a job that only gained its work order did get something new: said that way, not as "nothing new")
        flash(out.moved
          ? woMade(`${label} is already here. The new PO moves it to ${prettyDate(out.movedTo!)}.`)
          : out.grew
            ? `${woMade(`${label} is already here. Picked up the PO's full wording (${canPrice ? "tap Price from list to refresh the lines" : "ask Admin 1 to price the new wording"}).`)}${behind}`
            : out.workOrder === "kept"
              ? `${label} is already here. Opened it and added its work order.`
              : `${label} is already here${out.canceled ? " (canceled)" : ""}. Opened it, nothing new was created.`);
        return;
      }
      // the finished job, with the lines the price list filled in — and if
      // that read comes back empty, the job we just made is still the truth
      const { data: fresh } = await sb().from("pact_jobs").select("*").eq("id", out.id).single();
      const ready = (fresh as Job | null)?.id ? (fresh as Job) : (out.job as unknown as Job);
      if (!out.unreadable) setOneShot({ id: ready.id, job: ready, note: out.po ? `PO ${out.po}` : "PO read" });
      // one line: what came in, how it was read, and the day it landed on (the card above says what to check)
      flash(woMade(out.attachError
        ? "PO created, but the PDF didn't attach. Open the job, then ⋯ → Documents to add it."
        : out.unreadable
          ? out.isDocx
            ? "File attached, but the proposal couldn't be read. Type the partner, address and description below."
            : `PDF attached, but no text could be read (scanned copy?${out.how ? ` · ${out.how}` : ""}). Type the partner, address and description below.`
          : `PO ${out.po || "imported"}${out.isDocx ? " (our letter)" : out.readBy === "claude" ? " read by Claude" : ` ⚠ read by the rules${out.readNote ? ` (${out.readNote})` : ""}`} · ${out.accessDate ? `on the Schedule for ${prettyDate(out.accessDate)}` : "no date on the PO"}${out.flags.length ? ` · ⚠ ${out.flags[0]}` : ""}`) + (old && !out.unreadable ? ` ⚠ ${old}` : ""));
    } catch (err) {
      setBusy(false);
      console.warn(err);
      flash("Couldn't finish the upload. Try again.");
    }
  };

  // one PO per tap: a second tap (or Enter) while the insert runs does nothing
  const [adding, setAdding] = useState(false);
  const addJob = async () => {
    if (adding) return;
    setAdding(true);
    try {
      if (!draft.partner.trim() || !draft.description.trim()) { flash("Type a partner and a description first"); return; }
      // a typed PO number that's already a job opens that job instead
      if (draft.job_number.trim()) {
        const { data: all, error: le } = await sb().from("pact_jobs").select(DUPE_COLS).limit(5000);
        if (le) { flash("Couldn't check for duplicates. Nothing was created, try again."); return; }
        const dupe = findDupe((all || []) as Job[], { po: draft.job_number });
        if (dupe) {
          setAddOpen(false); await load();
          setOpenId(dupe.id); showDetailsFor(dupe.id);
          flash(`PO ${draft.job_number.trim()} is already here${dupe.canceled ? " (canceled)" : ""}. Opened it, nothing new was created.`);
          return;
        }
      }
      const { error } = await insertJob({
        partner: draft.partner.trim(), development: draft.development.trim(), job_number: draft.job_number.trim(),
        description: draft.description.trim(), amount: parseNum(draft.amount),
        // no invoice number yet — it is given out when the job is priced
        // no lines yet — a baseline of 0, so a line typed later at no price leaves it unpriced
        list_subtotal: 0,
      });
      if (error) { flash(upgradeHint(error.message)); return; }
      setDraft({ ...BLANK }); setAddOpen(false); load();
    } finally { setAdding(false); }
  };

  // ---------- invoice items ----------
  // baseline: the lines were priced by the list on its own (opening a job
  // fills the gaps) — that total is still the "original price", so the job is
  // not PRICED by it (RUN_ME section 15)
  // The office fixing how many rooms the list guessed, before the work is
  // done, is not pricing the job: every line still carries the list's own
  // price. Such a save moves the list's baseline along with it, so the job
  // does not flip to PRICED and spend an invoice number nobody asked for.
  const roomCountFix = (j: Job, was: Item[], items: Item[]): boolean => {
    if (j.work_done || j.list_subtotal === null || j.list_subtotal === undefined) return false;
    if (was.length !== items.length) return false;
    const bk = book?.items || PRICE_BOOK;
    let moved = false;
    for (let i = 0; i < items.length; i++) {
      const a = was[i], b = items[i];
      if (a.description !== b.description || (a.unit || "") !== (b.unit || "") || Number(a.unit_price) !== Number(b.unit_price) || (a.key || "") !== (b.key || "")) return false;
      if (Number(a.qty) === Number(b.qty)) continue;
      // (how many walls, sheets, hours or buildings the PO means is the same guess: its note asks for the real number)
      const unit = normUnit(b.unit || ""), listed = b.key ? bk.find((p) => p.key === (unit === "SHEET" && b.key === "sheetrock" ? SHEET_ROCK : b.key)) : undefined;
      const guess = unit === "ROOM" || (!!listed?.sheet && normUnit(listed.unit) === unit && (unit === "SHEET" || unit === "HOUR" || ((isFlat(b.key) || byTheBuilding(b.key)) && Number(b.qty) <= MOST_OF_ONE)));
      if (!guess || !listed || Number(b.unit_price) !== listed.price) return false;
      moved = true;
    }
    return moved;
  };
  // The Qty box writes every keystroke into the page's copy of the job, so by
  // the time the save comes that copy already carries the new count. The lines
  // from before the first keystroke are kept here, per job, and that is what
  // the save compares against; the save clears it.
  const beforeEdit = useRef<Record<string, Item[]>>({});
  const shortOf = (it: Item): string => it.description.split(/[,:;\n]/)[0].trim() || "This line";
  const setItems = (j: Job, items0: Item[], persist = false, baseline = false) => {
    // A Sales Tax, Subtotal or Total line is never a work line: the invoice
    // adds the tax once, under the total. Typed in, or left over from an old
    // PO read, it comes off when the lines are saved. An invoiced or paid job
    // keeps its lines as they were billed: a person looks at those (the
    // notice at the top of the page names them).
    const billedJob = isBilled(j);
    const split = persist && !billedJob ? splitPaperwork(items0) : null;
    let items = split ? split.work : items0;
    // The office measuring a wall and typing its square feet over a line that is
    // one price for the whole wall, or for a room of paint, would bill that price
    // 40 times over, and the office sees no dollars to notice it by: asked, not guessed at
    if (persist && !canPrice) {
      const list = book?.items || PRICE_BOOK, had = beforeEdit.current[j.id] ?? itemsOf(j);
      let feet = false;                               // (what went back may have been square feet)
      const fixed = items.map((it, i) => {
        const n = Number(it.qty), twins = had.filter((x) => x.key === it.key && x.description === it.description);
        // (with a line taken off or put back the others stand in new places: found by their words, and one put back is no count just typed)
        const w = had.length !== items.length ? twins.find((x) => Number(x.qty) === n) || twins[0] : had[i]?.key === it.key ? had[i] : had.find((x) => x.key === it.key);
        // (more hours than a day has; a count of buildings is asked about in commitLines, whoever types it)
        const hourly = list.some((p) => p.key === it.key && p.sheet && normUnit(p.unit) === "HOUR");
        if (!w || n <= (hourly ? MOST_OF_ONE : ASK_ABOVE) || n === Number(w.qty) || byTheBuilding(it.key) || !(hourly || soldByThePiece(it.key, list))) return it;
        const room = normUnit(it.unit || "") === "ROOM", what = shortOf(it);
        const ask = hourly ? `priced by the hour. Are there really ${n} hours?` : `priced by the ${room ? "room" : "piece"}, not by the square foot. Are there really ${n} ${room ? "rooms" : "of them"}?`;
        if (window.confirm(`${what}: ${ask} Cancel puts back ${Number(w.qty) || 1}.`)) return it;
        if (!hourly) feet = true;
        return { ...it, qty: Number(w.qty) || 1, unit: w.unit, counted: w.counted };
      });
      if (fixed.some((it, i) => it !== items[i])) flash(`The quantity went back.${feet ? " Put the square feet in the notes." : ""}`);
      items = fixed;
    }
    if (!persist && !beforeEdit.current[j.id]) beforeEdit.current[j.id] = itemsOf(j);
    setJobs((prev) => prev.map((x) => (x.id === j.id ? { ...x, items } : x)));
    setInvJob((prev) => (prev && prev.id === j.id ? { ...prev, items } : prev));
    if (!persist) return;
    const was0 = beforeEdit.current[j.id] ?? itemsOf(j);
    delete beforeEdit.current[j.id];
    if (split && split.work.length !== items0.length) {
      flash(split.tax.length === 0 ? "A Subtotal or Total line is worked out under the lines, so it was taken off the work lines."
        : canPrice ? "Sales tax is added once, under the total, from the Sales tax % box. The tax line was taken off the work lines."
          : "Sales tax is added once, under the total. The tax line was taken off the work lines.");
    }
    void inOrder(j.id, async () => {
      let jj: Job = { ...j, ...(written.current[j.id] || {}) }, was = was0;
      // A leftover line SAVED on the job comes off the stored row first, in a
      // write of its own (its baseline and the rate it names move with it, as
      // the repair does), so this save is judged on its own: taking that line
      // off never prices the job or spends an invoice number, and whatever
      // this save changes is judged the way it always was.
      if (!billedJob && hasPaperwork(was0)) {
        const r = await repairPaperwork(j.id, true);
        if (r.job) {
          const { items: _i, ...stored } = r.job; void _i;
          written.current[j.id] = { ...(written.current[j.id] || {}), ...stored };
          jj = { ...jj, ...stored };
        }
        was = workLines(was0);
      }
      // tapping in and out of a line, with nothing changed, writes nothing
      const same = JSON.stringify(was) === JSON.stringify(items);
      if (same && !baseline) return;
      if (!baseline && roomCountFix(jj, was, items)) baseline = true;
      // the money is the work lines' alone (an invoiced job's lines can still
      // hold the tax line it was billed with). An invoiced or paid job's
      // total moves only when its work's money does: what went out stays.
      const sub = exactTotal(workLines(items));
      const moneyMoved = sub !== exactTotal(workLines(was));
      const amount = sub * (1 + taxRate(jj) / 100); // billed total includes tax
      // unpriced lines must not wipe a hand-typed job amount; a total that came
      // from the lines goes with the last price on them
      const had = exactTotal(workLines(was)), fromLines = had > 0 && Math.abs((Number(jj.amount) || 0) - had * (1 + taxRate(jj) / 100)) < 0.01;
      const money: Partial<Job> = sub > 0 ? (!billedJob || moneyMoved ? { amount } : {}) : fromLines && !billedJob ? { amount: 0 } : {};
      const p: Partial<Job> = { items, ...money, ...(baseline ? { list_subtotal: subtotalOf(items) } : {}) };
      const { items: _p, ...others } = p; void _p;
      written.current[j.id] = { ...(written.current[j.id] || {}), ...others };
      await patch(jj, p, true);
    }).catch(() => null).then(() => { if (!jobQueue.current[j.id]) delete written.current[j.id]; });
  };

  // Lines saved from the editor. What a person types over a line of the list, its
  // words, its count or its price, is theirs (typedOn in lib/priceBook), and
  // "Price from list" leaves it alone from then on
  const commitLines = (j: Job, items: Item[]) => {
    const had = beforeEdit.current[j.id] ?? itemsOf(j), list = book?.items || PRICE_BOOK;
    const texts = buttonTexts(j.description || "", had, list, j), theirs = bookOf(j, saidOnJob(texts, had, list), list);
    if (had.length !== items.length) { setItems(j, lineOff(had, items, theirs, texts), true); return; }
    // Two counts are asked about whoever types them, because an old habit bills many times over. Sheet rock on a Fairstead or
    // Boulevard job goes by the sheet, and square feet typed there would bill a sheet for every one of them (more than a job has:
    // the office, who sees no dollars, is asked sooner. And any number that stood in square feet until now). Their building
    // hallway is one price however many floors
    const says: string[] = [], inSheets = (x: Item): boolean => normUnit(x.unit || "") === "SHEET";
    const next = items.map((it, i) => {
      const w = had[i], n = Number(it.qty), k = sheetsFor(n), typed = n !== Number(w.qty);
      let ok = it;
      if (theirs.some(bySheet) && inSheets(it) && isRockLine(it) && (typed || !inSheets(w)) && n > (normUnit(w.unit || "") === "SF" && !typed ? 1 : canPrice ? MOST_OF_ONE : ASK_ABOVE)
        && !window.confirm(`Sheet rock on this job goes by the sheet. OK if it is really ${sheetsWord(n)}. Cancel if it is ${n} square feet: that is ${sheetsWord(k)}.`)) {
        ok = { ...it, qty: k };
        says.push(`${n} sq ft of sheet rock went on as ${sheetsWord(k)}.`);
      } else if (byTheBuilding(it.key) && typed && n > 1
        && !window.confirm(`${shortOf(it)}: one price for the whole building, however many floors. Are there really ${n} buildings? Cancel puts back ${Number(w.qty) || 1}.`)) {
        ok = { ...it, qty: Number(w.qty) || 1 };
        says.push("The quantity went back.");
      }
      const out = typedOn(ok, w, theirs, texts);
      // (the unit typed over it, or square feet beside the price for a sheet: they are put in sheets)
      const m = Number(out.qty), changed = m !== Number(ok.qty);
      if (inSheets(out) && !inSheets(ok)) says.push(!changed ? (inSheets(w) ? "Sheet rock on this job goes by the sheet, so its unit stays SHEET." : "Sheet rock on this job goes by the sheet.")
        : `Sheet rock on this job goes by the sheet, so ${normUnit(ok.unit || "") === "SF" && m === k ? `${n} sq ft went on as ${sheetsWord(m)} (a sheet is 4 by 8 feet).` : `${sheetsWord(m)} went on: check that number.`}`);
      // (other work typed over sheets or hours doesn't keep their count)
      else if (changed) says.push(`The quantity is ${m} with the new words: check that number.`);
      return out;
    });
    if (says.length) flash(says.join(" "));
    setItems(j, next, true);
  };

  // A paper the portal made gets kept on the job, next to the PO and the
  // photos — so what was quoted and what was billed can be looked up later.
  // Making it again replaces that copy rather than piling up new ones.
  // Says whether the copy is on the job afterwards; the caller's download has happened either way.
  const keepOnJob = async (j: Job, bytes: Uint8Array | Blob, name: string, type: string): Promise<boolean> => {
    try {
      // "#" (and friends) end a web address, so the shelf name drops them —
      // the file the user downloads keeps the name they expect. Papers the
      // portal wrote live under their own folder so the invoice package can
      // tell them apart from the PO and the photos and never swallow itself.
      const safe = name.replace(/[#?%&]+/g, "").replace(/\s{2,}/g, " ").trim();
      const path = `pact/${j.id}/made/${safe}`;
      let blob: Blob;
      if (bytes instanceof Blob) blob = bytes;
      else { const ab = new ArrayBuffer(bytes.byteLength); new Uint8Array(ab).set(bytes); blob = new Blob([ab], { type }); }
      const { error } = await sb().storage.from("docs").upload(path, blob, { upsert: true, contentType: type });
      if (error) return false; // the download still happened — keeping a copy is a bonus, never a blocker
      const { data: cur } = await sb().from("pact_jobs").select("attachments").eq("id", j.id).single();
      const existing = (cur as { attachments?: { name: string; path: string }[] } | null)?.attachments
        || jobs.find((x) => x.id === j.id)?.attachments || [];
      if (existing.some((a) => a.path === path)) return true; // already listed, and now replaced on the shelf
      const list = [...existing, { name, path }];
      const { error: listErr } = await sb().from("pact_jobs").update({ attachments: list }).eq("id", j.id);
      setJobs((prev) => prev.map((x) => (x.id === j.id ? { ...x, attachments: list } : x)));
      setAttachJob((prev) => (prev && prev.id === j.id ? { ...prev, attachments: list } : prev));
      return !listErr;
    } catch { return false; /* keeping the copy is best effort */ }
  };

  // a proposal going out is a date on the job, like an invoice going out
  const stampProposalSent = async (j: Job): Promise<void> => {
    if (j.proposal_sent) return;
    const { error } = await sb().from("pact_jobs").update({ proposal_sent: today() }).eq("id", j.id);
    if (error) { if (/column|schema cache/i.test(error.message)) flash("Proposals sent can't be tracked until the database update is run (Settings → System check)"); return; }
    setJobs((prev) => prev.map((x) => (x.id === j.id ? { ...x, proposal_sent: today() } : x)));
  };

  // ---------- attachments & photos ----------
  // why a file didn't go up, in plain words. The storage takes 50 MB a file:
  // a longer video is too big, not a bad signal
  const upFail = (f: File, m: string) => {
    if (/bucket/i.test(m)) return "Storage isn't set up yet (Settings → System check)";
    if (/exceed|too large|413|payload/i.test(m) || f.size > 50 * 1024 * 1024) {
      console.warn(m);
      return /^video\//i.test(f.type) || isVideoName(f.name) ? "That video is too big to upload (over 50 MB). Send a shorter one." : "That file is too big to upload (over 50 MB).";
    }
    return upgradeHint(m, "Couldn't upload");
  };
  // `folder`: a pile's own folder on the job ("before/", "after/"), for the 📷 Before and After buttons.
  // A file that won't go up is named and the rest carry on: what did go up is on the job.
  // `said`: the pictures as they were picked, to name one that is still over the limit, and what to say of the ones that went, when all is well
  const attachFiles = async (j: Job, list0: File[], folder = "", said?: { picked: File[]; cap: number; fine?: (went: File[]) => string }): Promise<{ name: string; path: string }[]> => {
    if (list0.length === 0) return [];
    setBusy(true);
    const dir = `pact/${j.id}/${folder}`;
    const placed = await placeNames(list0, dir, ((jobs.find((x) => x.id === j.id) || j).attachments || []).map((a) => a.path));
    const files = placed.map((x) => x.file);
    const added: { name: string; path: string }[] = [];
    const missed: string[] = [];
    const went: number[] = [];
    let why = "";
    for (const [i, file] of files.entries()) {
      const path = `${dir}${file.name}`;
      if ((placed[i].twin || placed[i].there) && added.some((a) => a.path === path)) continue; // (picked twice, in a zip and beside it: once is enough)
      // (over the storage's 50 MB a file: said before a long upload, not after it. A signal that drops is thrown, not answered)
      const { error } = placed[i].there ? { error: null } : file.size > 50 * 1024 * 1024 ? { error: { message: "too large" } } : await sb().storage.from("docs").upload(path, file, { upsert: true }).catch((e: unknown) => ({ error: { message: String(e) } }));
      if (error) {
        if (!missed.includes(file.name)) missed.push(file.name);
        const w = upFail(file, error.message);
        if (!why || /too big/.test(w)) why = w; // a file too big says so over a bad signal
        continue;
      }
      if (!added.some((a) => a.path === path)) added.push({ name: file.name, path });
      went.push(i);
      if (placed[i].twin && missed.includes(file.name)) missed.splice(missed.indexOf(file.name), 1); // (the same picture got through after all)
    }
    // one file: why it didn't go up; several: which ones, then why
    const missedMsg = !missed.length ? "" : files.length === 1 ? why
      : `${missed.slice(0, 3).join(", ")}${missed.length > 3 ? ` and ${missed.length - 3} more` : ""} didn't go up. ${why}`;
    const words = [missedMsg, said ? bigWords(went.map((i) => said.picked[i]), went.map((i) => files[i]), said.cap) : ""].filter(Boolean).join(" ") || said?.fine?.(went.map((i) => said.picked[i]));
    if (added.length === 0) { setBusy(false); flash(missedMsg); return []; }
    // merge against the freshest row so multi-photo batches and other devices never lose files
    const { data: cur } = await sb().from("pact_jobs").select("attachments").eq("id", j.id).single();
    const existing = (cur as { attachments?: { name: string; path: string }[] } | null)?.attachments
      || jobs.find((x) => x.id === j.id)?.attachments || [];
    const list = [...existing.filter((a) => !added.some((b) => b.path === a.path)), ...added];
    const { error: e2 } = await sb().from("pact_jobs").update({ attachments: list }).eq("id", j.id);
    if (e2) {
      // the list didn't take them: the new files come off storage again (a file already on the list was only replaced)
      const fresh = added.filter((a) => !existing.some((e) => e.path === a.path)).map((a) => a.path);
      if (fresh.length) await sb().storage.from("docs").remove(fresh).catch(() => null);
      flash(`${upgradeHint(e2.message, "Couldn't save the file list")}${missedMsg ? ` ${missedMsg}` : ""}`);
    } else {
      setJobs((prev) => prev.map((x) => (x.id === j.id ? { ...x, attachments: list } : x)));
      setAttachJob((prev) => (prev && prev.id === j.id ? { ...prev, attachments: list } : prev));
      setMeasureJob((prev) => (prev && prev.id === j.id ? { ...prev, attachments: list } : prev));
      if (words) flash(words);
    }
    setBusy(false);
    return e2 ? [] : added;
  };
  // the measured square feet, onto the job: the chosen square-foot line takes
  // the number (or a Plaster line is added, priced from the list for Admin 1),
  // and the job's notes say what was measured from what
  const applyMeasured = async (j0: Job, lineIndex: number | null, sqft: number, note: string): Promise<boolean> => {
    const j = jobs.find((x) => x.id === j0.id) || j0;
    // an HQS job's walls are billed at one flat price each: the square feet go
    // on the notes, never as a Plaster line beside the wall they measured
    if (lineIndex !== null || !itemsOf(j).some((it) => isFlat(it.key))) {
      const needsPrice = lineIndex === null;   // a new Plaster line; an existing line keeps its own price
      const price = needsPrice ? ((await priceBook()).find((p) => p.key === "plaster")?.price || 0) : 0;
      setItems(j, applyMeasure(itemsOf(j), lineIndex, sqft, price) as Item[], true);
    }
    const notes = `${(j.notes || "").trim()}${(j.notes || "").trim() ? "\n" : ""}${note}`;
    const { error } = await sb().from("pact_jobs").update({ notes }).eq("id", j.id);
    if (error) { flash(upgradeHint(error.message, "Couldn't save the note")); return false; }
    setJobs((prev) => prev.map((x) => (x.id === j.id ? { ...x, notes } : x)));
    return true;
  };
  // "Upload files": pictures are shrunk like camera shots, a photos zip (the
  // one "⬇ Photos" makes) is opened back up into its pictures — their
  // before_/after_ names survive the round trip, so they land in the right
  // rows — and anything else (a PO, a letter) is attached as it is
  const uploadFiles = async (j: Job, files: File[]) => {
    setBusy(true, "upload");
    try {
      const cap = (await photoLimits()).each * MB;
      const picked: File[] = [], zipped = new Set<File>();
      for (const f of files) {
        if (/\.zip$/i.test(f.name)) {
          try {
            const { unzipSync } = await import("fflate");
            const entries = unzipSync(new Uint8Array(await f.arrayBuffer()));
            for (const [name, bytes] of Object.entries(entries)) {
              const base = name.split("/").pop() || "";
              if (!base || !isImg(base) || bytes.length === 0) continue; // folders, junk, non-pictures
              const ab = new ArrayBuffer(bytes.byteLength); new Uint8Array(ab).set(bytes);
              const pic = new File([ab], base, { type: /png$/i.test(base) ? "image/png" : "image/jpeg" });
              picked.push(pic); zipped.add(pic);
            }
          } catch { flash(`${f.name} isn't a zip this phone can open`); }
          continue;
        }
        picked.push(f);
      }
      if (picked.length === 0) { flash("Nothing to attach in that: no pictures or documents found"); return; }
      await attachFiles(j, await shrinkAll(picked, cap), "", { picked, cap, fine: (went) => { const n = went.filter((f) => zipped.has(f)).length; return n ? `${n} picture${n === 1 ? "" : "s"} unpacked from the zip and attached` : ""; } });
    } finally { setBusy(false); }
  };
  const addPhotos = async (j: Job, files: File[], kind: "before" | "after") => {
    const stamp = new Date().toISOString().slice(0, 19).replace("T", "_").replace(/:/g, "");
    setBusy(true, `photo:${j.id}:${kind}`);
    // (a video goes up as it is; pictures are shrunk like camera shots)
    const cap = (await photoLimits()).each * MB;
    const shrunk = await shrinkAll(files, cap);
    await attachFiles(j, shrunk.map((f, i) => {
      const ext = (f.name.match(/\.\w+$/) || [/^video\//i.test(f.type) ? ".mp4" : ".jpg"])[0];
      return new File([f], `${kind}_${stamp}${files.length > 1 ? `_${i + 1}` : ""}${ext}`, { type: f.type });
    }), `${kind}/`, { picked: files, cap });
  };
  // (the window opens on the tap itself: a phone blocks one opened after a wait)
  const openAttachment = async (path: string) => {
    const w = window.open("", "_blank");
    const { data, error } = await sb().storage.from("docs").createSignedUrl(path, 3600);
    if (error || !data) { w?.close(); flash("Couldn't open that file"); return; }
    if (w) w.location.href = data.signedUrl; else window.location.href = data.signedUrl;
  };
  // deleting a photo or a file always asks first: there is no undo on the shelf
  const removeAttachment = async (j: Job, path: string, name = path): Promise<boolean> => {
    // (read the way the folders label their tiles: lib/media)
    const what = isImageName(name) ? "photo" : isVideoName(name) ? "video" : "file";
    if (!window.confirm(`Delete this ${what}? It comes off the job for good.`)) return false;
    // fresh list: another phone may have attached files since this render;
    // and the row updates first, so a failed write never orphans the entry
    const { data: cur } = await sb().from("pact_jobs").select("attachments").eq("id", j.id).single();
    const list = (((cur as { attachments?: { name: string; path: string }[] } | null)?.attachments) || (jobs.find((x) => x.id === j.id) || j).attachments || []).filter((a) => a.path !== path);
    const { error } = await sb().from("pact_jobs").update({ attachments: list }).eq("id", j.id);
    if (error) { flash(upgradeHint(error.message, `Couldn't delete the ${what}`)); return false; }
    await sb().storage.from("docs").remove([path]);
    goneFromTexted({ pact_job_id: j.id }, [path]);
    setJobs((prev) => prev.map((x) => (x.id === j.id ? { ...x, attachments: list } : x)));
    setAttachJob((prev) => (prev && prev.id === j.id ? { ...prev, attachments: list } : prev));
    return true;
  };

  // ---------- a whole folder of proposals in, all their invoices out ----------
  const folderRef = useRef<HTMLInputElement>(null);
  const [folderResult, setFolderResult] = useState<{ made: Job[]; skipped: number; failed: number } | null>(null);
  // the PO that just came in — held by id, so the card and the papers always
  // read the job as it is now, edits and all
  const [oneShot, setOneShot] = useState<{ id: string; job: Job; note: string } | null>(null);
  const handleProposalFolder = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).filter((f) => /\.docx$/i.test(f.name));
    e.target.value = "";
    if (files.length === 0) { flash("No Word proposals (.docx) in that folder"); return; }
    setBusy(true);
    try {
      const { parsePactProposalDocx } = await import("@/lib/parsePactProposal");
      // one read up front: dupes and the partner lookup. No invoice numbers
      // here — those are given out as the invoices are made (below)
      const { data: priorRows, error: le } = await sb().from("pact_jobs").select(`partner,bill_to,${DUPE_COLS}`).limit(5000);
      if (le) { flash("Couldn't check for duplicates. Nothing was created, try again."); return; }
      const prior = (priorRows || []) as (Job & { partner: string; bill_to?: string })[];
      const list = book?.items || PRICE_BOOK;
      const made: Job[] = [];
      let skipped = 0, failed = 0, done = 0;
      for (const f of files) {
        done += 1;
        setProgress(`Reading proposals… ${done} of ${files.length}`);
        try {
          const parsed = parsePactProposalDocx(await f.arrayBuffer());
          if (!parsed.readable || parsed.rows.length === 0) { failed += 1; continue; }
          // already a job — on file, or made a moment ago from this same folder
          const probe = { po: parsed.po, address: parsed.address, property_unit: parsed.punit, amount: parsed.amount };
          if (findDupe(prior, probe) || findDupe(made, probe)) { skipped += 1; continue; }
          const partner = borrowPartner(parsed, prior);
          const seed: Item[] = asListed(workLines(parsed.rows).map((r) => ({ description: r.description, qty: r.qty, unit: r.uom || unitFor(r.description), unit_price: r.unit_price, ...(r.base ? { base: r.base } : {}) })), list);
          const { data: job, error } = await insertJob({
            partner, development: "", job_number: parsed.po, description: parsed.desc, amount: parsed.amount,
            po_number: parsed.po, po_date: parsed.poDate, address: parsed.address, property_unit: parsed.punit,
            contact: parsed.contact, bill_to: parsed.billBlock, items: seed,
            ...(parsed.taxPct !== undefined ? { tax_pct: parsed.taxPct } : {}),
            // the letter's own lines are this job's baseline — the same as uploading it one at a time
            list_subtotal: subtotalOf(seed),
          });
          if (error || !job) { failed += 1; continue; }
          const path = `pact/${(job as Job).id}/${f.name}`;
          const { error: ue } = await sb().storage.from("docs").upload(path, f, { upsert: true });
          if (!ue) await sb().from("pact_jobs").update({ attachments: [{ name: f.name, path }] }).eq("id", (job as Job).id);
          made.push({ ...(job as Job), attachments: ue ? [] : [{ name: f.name, path }] });
        } catch { failed += 1; }
      }
      await load();
      setFolderResult({ made, skipped, failed });
      flash(`${made.length} proposal${made.length === 1 ? "" : "s"} added${skipped ? `, ${skipped} already here` : ""}${failed ? `, ${failed} couldn't be read` : ""}`);
    } finally {
      setProgress("");
      setBusy(false);
    }
  };

  const downloadFolderInvoices = async () => {
    if (!folderResult || folderResult.made.length === 0 || busy) return;
    let theOrg = org;
    if (!theOrg) {
      const { data } = await sb().from("org").select("*").single();
      if (data) { theOrg = data as Org; setOrg(theOrg); }
    }
    if (!theOrg) { flash("Company details haven't loaded. Check your signal and try again."); return; }
    setBusy(true, "zip:inv");
    try {
      const files: Record<string, Uint8Array> = {};
      const missed: string[] = [], heavy: string[] = [];
      let done = 0;
      for (const j0 of folderResult.made) {
        setProgress(`Making invoices… ${++done} of ${folderResult.made.length}`);
        // whatever was corrected since the import is what gets billed — and
        // the invoice number is given out right here, in this order
        const j1 = jobs.find((x) => x.id === j0.id) || j0;
        if (!hasLines(j1)) continue; // nothing to bill — no number spent on it
        const j = { ...j1, invoice_number: await claimInvoiceNo(j1.id, j1.invoice_number) };
        const pack = await buildPackageBytes(j, theOrg, false);
        if (!pack) continue;
        const { bytes } = pack;
        missed.push(...pack.missed);
        if (bytes.length > pack.limit * MB) heavy.push(`the one for PO ${j.po_number || j.job_number || ""} is ${sizeWords(bytes.length, pack.limit, pack.own)}`);
        let base = `invoice # ${j.invoice_number || ""} PO ${j.po_number || j.job_number || ""} ${[j.address, j.property_unit && `Apt ${j.property_unit}`].filter(Boolean).join(" ")}`
          .trim().replace(/[\\/:*?"<>|]/g, "-").replace(/\s{2,}/g, " ").slice(0, 110);
        let name = `${base}.pdf`;
        for (let n = 2; files[name]; n++) name = `${base}_${n}.pdf`;
        files[name] = bytes;
        await keepOnJob(j, bytes, invoiceFileName(j), "application/pdf");
      }
      if (Object.keys(files).length === 0) { flash("No invoices could be built"); setProgress(""); setBusy(false); return; }
      const { zipSync } = await import("fflate");
      const zipped = zipSync(files, { level: 1 });
      const ab = new ArrayBuffer(zipped.byteLength);
      new Uint8Array(ab).set(zipped);
      const fname = askFileName(`invoices_${localISO()}.zip`);
      if (fname) {
        const url = URL.createObjectURL(new Blob([ab], { type: "application/zip" }));
        const a = document.createElement("a");
        a.href = url; a.download = fname; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
        await sb().from("pact_jobs").update({ invoice_sent: today() }).in("id", folderResult.made.map((j) => j.id));
        flash(`${Object.keys(files).length} invoices downloaded in one zip${heavy.length ? ` · ${heavy[0]}${heavy.length > 1 ? ` (${heavy.length - 1} more are over it too)` : ""}` : ""}${leftOut(missed, "file")}`);
        setFolderResult(null);
        load();
      }
    } catch {
      flash("Couldn't build the zip. Check your signal and try again.");
    }
    setProgress("");
    setBusy(false);
  };

  // one job's full package as PDF bytes: invoice page, PO pages, photos, all of
  // it under the limit in Settings → Pictures. `missed`: what couldn't go in.
  // `own`: what the pages before the photos weigh
  type Package = { bytes: Uint8Array; missed: string[]; limit: number; own: number };
  const buildPackageBytes = async (j: Job, org2: Org, say = true): Promise<Package | null> => {
    const { PDFDocument, StandardFonts } = await import("pdf-lib");
    const items = cleanLineWording(workLines(itemsOf(j))).items.filter((it) => Number(it.qty) > 0 && it.description.trim());
    if (items.length === 0) return null;
      const pkg = await PDFDocument.create();
      const bold = await pkg.embedFont(StandardFonts.HelveticaBold);
      // --- the invoice page(s): the same look as the proposal letter (lib/invoicePdf) ---
      // strip the partner name off the bill-to block only when it really starts with it —
      // a hand-edited partner otherwise chops the address at a random offset
      const billRest = (j.bill_to || "").startsWith(j.partner || "") && j.partner
        ? (j.bill_to || "").slice(j.partner.length)
        : (j.bill_to || "");
      // "White Plains, NY 10606" is one place — splitting on every comma cut the
      // city off its state and zip, and the four-line cap then dropped them
      // entirely. An invoice missing the city is an invoice nobody can pay.
      const billParts: string[] = [];
      for (const part of billRest.trim().split(/,\s*/).map((x) => x.trim()).filter(Boolean)) {
        if (billParts.length > 0 && /^[A-Z]{2}\b\s*\d{5}(?:-\d{4})?$/.test(part)) billParts[billParts.length - 1] += `, ${part}`;
        else billParts.push(part);
      }
      const { drawInvoicePages } = await import("@/lib/invoicePdf");
      await drawInvoicePages(pkg, {
        invoiceNumber: j.invoice_number || j.po_number || "",
        poNumber: j.po_number || j.job_number || "",
        date: prettyDate(today()),
        billTo: [j.partner, ...billParts].filter(Boolean).slice(0, 6) as string[],
        jobSite: [j.address || "", unitLabel(j.property_unit || "")].filter(Boolean),
        lines: items,
        taxPct: taxRate(j),
        payTo: org2.company || "",
      }, await logoBytes());
      // --- the PO pdf(s) --- (never a package this job already produced)
      const atts = (j.attachments || []).filter((a) => !isMade(a));
      const missed: string[] = []; // (named when the package is saved: a page that isn't there is never a surprise)
      for (const a of atts.filter((x) => /\.pdf$/i.test(x.name))) {
        try {
          const { data } = await sb().storage.from("docs").createSignedUrl(a.path, 600);
          if (!data) { missed.push(a.name); continue; }
          const bytes = await (await fetch(data.signedUrl)).arrayBuffer();
          const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
          const pages = await pkg.copyPages(src, src.getPageIndices());
          pages.forEach((p) => pkg.addPage(p));
        } catch { missed.push(a.name); }
      }
      // --- photos: before then after, one per page, small enough that the whole package stays under the limit ---
      const limit = (await photoLimits()).file;
      const photos = (["before", "after"] as const).flatMap((kind) => atts.filter((x) => isImg(x.name) && pileOf(x) === kind));
      const own = photos.length ? (await pkg.save()).length : 0;
      const { pdfSafeText } = await import("@/lib/photoPdf");
      const got = await photosForPdf(photos, limit * MB - own - photos.length * PIC_PAGE, limit * MB, say).catch(() => ({ pics: [], missed: photos.map((a) => a.name) }));
      missed.push(...got.missed);
      for (const { a, file, ok } of got.pics) {
        try {
          if (!ok) throw new Error("not a picture this browser can read");
          const bytes = new Uint8Array(await file.arrayBuffer());
          const img = bytes[0] === 0x89 ? await pkg.embedPng(bytes) : await pkg.embedJpg(bytes);
          const p = pkg.addPage([612, 792]);
          // (a Mac names its screenshots with a space the PDF's letters don't have)
          p.drawText(pdfSafeText(`${pileOf(a).toUpperCase()} · ${a.name}`), { x: 48, y: 760, size: 11, font: bold });
          const maxW = 516, maxH = 680;
          const scale = Math.min(maxW / img.width, maxH / img.height, 1);
          p.drawImage(img, { x: (612 - img.width * scale) / 2, y: 740 - img.height * scale, width: img.width * scale, height: img.height * scale });
        } catch { missed.push(a.name); }
      }
      const bytes = await pkg.save();
      return { bytes, missed, limit, own: photos.length ? own : bytes.length };
  };

  // ---------- the submitted package: invoice + PO + before/after, one PDF ----------
  // the letterhead needs the company details — if the one fetch at page-open
  // failed (bad signal), try again now instead of being a dead button
  const companyOrg = async (): Promise<Org | null> => {
    if (org) return org;
    const { data } = await sb().from("org").select("*").single();
    if (!data) return null;
    setOrg(data as Org);
    remember("org", data);
    return data as Org;
  };

  // "invoice # <invoice number> PO <PO number> <address>" — easy to spot in downloads
  const invoiceFileName = (j: Job) =>
    `invoice # ${j.invoice_number || ""} PO ${j.po_number || j.job_number || ""} ${[j.address, j.property_unit && `Apt ${j.property_unit}`].filter(Boolean).join(" ")}`
      .trim().replace(/[\\/:*?"<>|]/g, "-").replace(/\s{2,}/g, " ").slice(0, 120) + ".pdf";

  const buildPackage = async (j0: Job) => {
    let j = j0;
    const theOrg = await companyOrg();
    if (!theOrg) { flash("Company details haven't loaded. Check your signal and try again."); return; }
    setBusy(true);
    try {
      if (!hasLines(j)) { flash("Fill in the invoice lines first (open the job → Papers → Edit invoice)"); return; }
      // the invoice number is given out the moment an invoice is built, if the job has none yet
      const no = await claimInvoiceNo(j.id, j.invoice_number);
      if (no !== (j.invoice_number || "")) { j = { ...j, invoice_number: no }; setJobs((prev) => prev.map((x) => (x.id === j.id ? { ...x, invoice_number: no } : x))); }
      const made = await buildPackageBytes(j, theOrg);
      if (!made) { flash("Fill in the invoice lines first (open the job → Papers → Edit invoice)"); return; }
      const out = made.bytes;
      const blob = new Blob([out.buffer as ArrayBuffer], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const aEl = document.createElement("a");
      setProgress(""); // (every photo is in: the name is asked with nothing left on the screen)
      const fname = askFileName(invoiceFileName(j));
      if (!fname) { URL.revokeObjectURL(url); return; }
      aEl.href = url; aEl.download = fname; aEl.click();
      await keepOnJob(j, out, invoiceFileName(j), "application/pdf");
      // revoking right away can abort the download on iPhone — give it a minute
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      if (!j.invoice_sent) patch(j, { invoice_sent: today() });
      flash(`Package downloaded: invoice, PO and photos in one PDF (${sizeWords(out.length, made.limit, made.own)})${leftOut(made.missed, "file")}`);
    } catch {
      flash("Couldn't build the package");
    } finally { setProgress(""); setBusy(false); }
  };

  const live = jobs.filter((j) => !j.canceled);
  const rec = live.filter((j) => j.received).reduce((s, j) => s + Number(j.amount), 0);
  const tot = live.reduce((s, j) => s + Number(j.amount), 0);
  const days = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso + "T00:00:00").getTime()) / 86400000));
  const partners = [...new Set(jobs.map((j) => j.partner).filter(Boolean))];
  const list = jobs.filter((j) => matches(q, j.partner, j.development, j.job_number, j.po_number, j.address, j.description));
  const pipeline = (j: Job): [string, boolean][] => [
    ["PROPOSAL", !!j.proposal_sent], ["APPROVED", j.approved], ["WORK DONE", j.work_done],
    ...(canInvoice ? ([["INVOICED", !!j.invoice_sent], ["PAID", j.received]] as [string, boolean][]) : []),
  ];

  // the list's shape, shimmering, while the first fetch is in flight
  const skeletonRows = [0, 1, 2].map((i) => (
    <div key={`sk${i}`} className="p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="skeleton h-4 w-32" />
        <div className="skeleton h-4 w-16" />
      </div>
      <div className="skeleton mt-2 h-4 w-48" />
    </div>
  ));

  // Until a role is known (the remembered one will do for the list's shape),
  // only the page's shape renders. The money waits for the fresh role above:
  // it must not flash at an account that isn't allowed to see it.
  if (!paintRole) {
    return (
      <div>
        <PageHeader title="PACT Billing" sub="POs, proposals, invoices" />
        <div className="card divide-y divide-rulesoft">{skeletonRows}</div>
      </div>
    );
  }

  const testPosHere = jobs.some(isTestJob);
  const emailLeft = emailJobsToClean().length;
  // a row's thumbnail in the Documents dialog: a tap opens it big, the ✕ deletes it
  return (
    <div>
      <PageHeader title="PACT Billing" sub="POs, proposals, invoices"
        primary={canEdit ? <button type="button" className={`btn btn-primary${spin("po")}`} onClick={() => poRef.current?.click()} {...busyOn("po")}>📄 Upload PO or proposal</button> : undefined}
        menu={[
          // hints are one short line (38 characters at most) so no item ever wraps
          { label: "Upload a folder of proposals", glyph: "📄", hidden: !canInvoice, disabled: busy, title: "One job per letter, invoices in a zip", onSelect: () => folderRef.current?.click() },
          { label: "Proposal template (Word)", glyph: "⬇", hidden: !canInvoice, disabled: busy, title: "Blank letter, fill in and upload back", onSelect: blankProposal },
          { label: "+ Type one in", glyph: "✎", hidden: !canEdit, onSelect: () => setAddOpen(!addOpen) },
          { label: "Renumber invoices…", hidden: !canInvoice, disabled: busy, title: "Closes gaps after deleted jobs", onSelect: renumberInvoices },
          { label: "Add test POs", hidden: !canPrice || testPosHere, disabled: busy, title: "Three throwaway POs to try texting", onSelect: addTestPos },
          // deleteTestPos and cleanupEmailJobs ask their own window.confirm, naming what goes
          { label: "Delete test POs", hidden: !canPrice || !testPosHere, disabled: busy, destructive: true, title: "Takes the test POs off, nothing else", onSelect: deleteTestPos },
          { label: `Clean up old email imports… (${emailLeft})`, hidden: !canPrice || emailLeft === 0, disabled: busy, destructive: true, title: "Deletes untouched email imports", onSelect: cleanupEmailJobs },
        ]}>
        <Link className="btn btn-ghost" href="/pact/schedule">📅 PACT Schedule</Link>
      </PageHeader>
      {taxBilled.length > 0 && (
        <div className="notice mb-3 flex flex-wrap items-center gap-2" data-tax-billed>
          <span className="min-w-0 flex-1">Invoiced with a sales tax line among the work lines, so the tax may have gone out twice. Check what was billed: {taxBilledNames}.</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => {
            const next = [...(taxSeen || []), ...taxBilled.map((x) => x.id)];
            setTaxSeen(next); remember("pact:taxLineSeen", next);
          }}>Got it</button>
        </div>
      )}
      <input ref={poRef} type="file" accept="application/pdf,.pdf,.docx" className="hidden" onChange={handlePo} />
      {/* a folder (or multi-select) of proposal letters, read in one go */}
      {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
      <input ref={folderRef} type="file" multiple {...({ webkitdirectory: "" } as any)} className="hidden" onChange={handleProposalFolder} />
      {oneShot && canInvoice && (() => {
        // always the job as it stands right now — edits included. The copy
        // taken at upload only stands in while the list is still loading; a
        // deleted job closes the card outright (deleteJob clears it).
        const j = jobs.find((x) => x.id === oneShot.id) || oneShot.job;
        const billable = workLines(itemsOf(j)).filter((it) => it.description.trim() && Number(it.qty) > 0);
        const priced = billable.some((it) => Number(it.unit_price) > 0);
        return (
          <div className="card card-pad page-enter mb-3 border-work">
            <div className="font-display text-base font-bold uppercase">{oneShot.note} · {billable.length > 0 ? "papers ready" : "read, but nothing priced yet"}</div>
            <div className="mt-1 text-[12px] text-inksoft">
              {j.address || "This job"}{j.property_unit ? ` · Apt ${j.property_unit}` : ""}
              {" · "}{billable.length} work line{billable.length === 1 ? "" : "s"}
              {canPrice && Number(j.amount) > 0 ? ` · ${fmt(Number(j.amount))}` : ""}
              {canInvoice && j.invoice_number ? ` · invoice # ${j.invoice_number}` : ""}
              {billable.length === 0
                ? ". Nothing on the price list matched this one: add the work lines below, then come back here."
                : priced ? ". Check the lines below. The crew is picked on the Schedule tab."
                  : ". The lines have no prices yet: fill them in below first."}
            </div>
            <CardToolbar className="mt-3"
              primary={billable.length > 0 ? (
                <button type="button" className={`btn btn-primary${spin(`both:${j.id}`)}`} {...busyOn(`both:${j.id}`)} onClick={() => saveBoth(j)}>⬇ Proposal + invoice</button>
              ) : undefined}
              secondary={<button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setOneShot(null)}>Done</button>} />
          </div>
        );
      })()}

      {folderResult && (
        <div className="card card-pad page-enter mb-3 border-work">
          <div className="font-display text-base font-bold uppercase">{folderResult.made.length} proposal{folderResult.made.length === 1 ? "" : "s"} added</div>
          <div className="mt-1 text-[12px] text-inksoft">
            {folderResult.skipped > 0 && `${folderResult.skipped} skipped (already here). `}
            {folderResult.failed > 0 && `${folderResult.failed} couldn't be read. Upload those one at a time. `}
            {canInvoice && "Invoice numbers are given out as the invoices are made."}
          </div>
          <CardToolbar className="mt-3"
            primary={canInvoice ? (
              <button type="button" className={`btn btn-primary${spin("zip:inv")}`} onClick={downloadFolderInvoices} aria-busy={doing === "zip:inv" || undefined} disabled={busy || folderResult.made.length === 0}>⬇ All {folderResult.made.length} invoices (zip)</button>
            ) : undefined}
            secondary={<>
              {canInvoice && <button type="button" className={`btn btn-ghost${spin("zip:prop")}`} onClick={downloadFolderProposals} aria-busy={doing === "zip:prop" || undefined} disabled={busy || folderResult.made.length === 0}>⬇ All {folderResult.made.length} proposals (zip)</button>}
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setFolderResult(null)}>Done</button>
            </>} />
        </div>
      )}

      {jobs.length > 0 && canInvoice && (
        <div className="mb-3 grid grid-cols-3 gap-2">
          {([["PACT total", fmt(tot), "text-ink"], ["Paid", fmt(rec), "text-ok"], ["Outstanding", fmt(tot - rec), "text-work"]] as [string, string, string][]).map(([l, v, cls]) => (
            <div key={l} className="card card-tight">
              <div className="section-label">{l}</div>
              <div className={`truncate font-mono text-[15px] font-semibold tabular-nums ${cls}`}>{v}</div>
            </div>
          ))}
        </div>
      )}

      <input type="search" enterKeyHint="search" autoComplete="off" className="field mb-3" placeholder="Search PO #, partner, address…" aria-label="Search POs" value={q} onChange={(e) => setQ(e.target.value)} />

      {addOpen && canEdit && (
        <form className="card card-pad anim-open mb-3 border-work" onSubmit={(e) => { e.preventDefault(); addJob(); }}>
          <div className="mb-2 font-display text-base font-bold uppercase">New PO by hand</div>
          <div className="grid grid-cols-2 gap-2.5 md:grid-cols-5">
            <div><label className="section-label mb-1" htmlFor="newpo-partner">PACT partner</label>
              <input id="newpo-partner" className="field" list="partners" autoFocus value={draft.partner} onChange={(e) => setDraft({ ...draft, partner: e.target.value })} />
              <datalist id="partners">{partners.map((p) => <option key={p} value={p} />)}</datalist></div>
            <div><label className="section-label mb-1" htmlFor="newpo-po">PO #</label>
              <input id="newpo-po" className="field" value={draft.job_number} onChange={(e) => setDraft({ ...draft, job_number: e.target.value })} /></div>
            {canPrice && <div><label className="section-label mb-1" htmlFor="newpo-amount">Amount</label>
              <input id="newpo-amount" className="field" inputMode="decimal" value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: e.target.value })} /></div>}
            <div className="col-span-2 md:col-span-1"><label className="section-label mb-1" htmlFor="newpo-desc">Description</label>
              <input id="newpo-desc" className="field" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></div>
            <div><label className="section-label mb-1" htmlFor="newpo-dev">Development</label>
              <input id="newpo-dev" className="field" enterKeyHint="done" value={draft.development} onChange={(e) => setDraft({ ...draft, development: e.target.value })} /></div>
          </div>
          <div className="mt-3 flex gap-2">
            <button type="submit" className={`btn btn-primary${adding ? " btn-busy" : ""}`} aria-busy={adding || undefined} disabled={adding}>Add PO</button>
            <button type="button" className="btn btn-ghost" onClick={() => setAddOpen(false)}>Cancel</button>
          </div>
        </form>
      )}

      {!loaded ? (
        <div className="card divide-y divide-rulesoft">{skeletonRows}</div>
      ) : list.length === 0 ? (
        <div className="empty">{jobs.length === 0 ? "No POs yet. Upload a partner PO and the job builds itself from it." : `Nothing matches “${q.trim()}”. Try a PO number, a partner or a street.`}</div>
      ) : (
      <div className="card divide-y divide-rulesoft">
        {list.map((j, i) => (
          <div key={j.id} className={`anim-up card-pad ${openId === j.id ? "" : "transition-colors hover:bg-paper"} ${j.canceled ? "opacity-50" : ""}`} style={stagger(i)} data-job-card={j.id}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" className="flex min-w-0 flex-1 items-start gap-2 text-left" aria-expanded={openId === j.id} onClick={() => toggleOpen(j)}>
                <span aria-hidden className={`mt-1 text-[11px] text-inksoft transition-transform duration-150 ${openId === j.id ? "rotate-90" : ""}`}>▸</span>
                <span className="min-w-0 flex-1">
                  <span className={`block text-[14px] font-semibold ${j.canceled ? "line-through" : ""}`}>
                    {shortSite(j)}
                    {(j.po_number || j.job_number) ? <span className="ml-1.5 font-mono text-xs text-inksoft">PO {j.po_number || j.job_number}</span> : null}
                  </span>
                  <span className="block truncate text-[13px] text-inksoft md:max-w-[640px]">{[j.partner, shortWork(j)].filter(Boolean).join(" · ")}</span>
                  {!j.canceled && (() => {
                    const stages = pipeline(j);
                    const current = stages.findIndex(([, done]) => !done);
                    return (
                      <span className="mt-1 flex flex-wrap items-center gap-1">
                        {stages.map(([l, done], i) => (
                          <span key={l} className={`chip-outline ${done ? "border-ok bg-ok/10 text-ok" : i === current ? "border-work text-work" : "border-rulesoft text-rule"}`}>{l}</span>
                        ))}
                        {j.proposal_sent && !j.approved && <span className="chip-outline ml-1 border-work text-work">{days(j.proposal_sent)}D SINCE PROPOSAL</span>}
                        {canInvoice && j.work_done && !j.invoice_sent && <span className="chip-outline ml-1 border-work text-work" data-ready-to-invoice>READY TO INVOICE</span>}
                        {canInvoice && j.invoice_sent && !j.received && <span className="chip-outline ml-1 border-inksoft text-inksoft">{days(j.invoice_sent)}D UNPAID</span>}
                      </span>
                    );
                  })()}
                </span>
              </button>
              <div className="flex shrink-0 items-center gap-2">
                {canPrice && <span className="font-mono text-sm font-semibold tabular-nums">{fmt(Number(j.amount) || invTotal(j))}</span>}
                {/* (the count is what the Documents list shows this role: Admin 2's leaves out the priced papers) */}
                {(j.attachments || []).some(seesPaper) && <button type="button" className="btn-icon btn-icon-quiet chip w-auto min-w-[44px] px-1.5" aria-label="Documents and photos" onClick={() => setAttachJob(j)}>📎 {(j.attachments || []).filter(seesPaper).length}</button>}
                <RowActions items={[
                  { label: "Documents", glyph: "📎", onSelect: () => setAttachJob(j) },
                  { label: "Open on Schedule", glyph: "📅", href: `/pact/schedule?job=${j.id}` },
                  // the partner's maintenance work order, filled in from this job on the Work Order tab (no prices on it)
                  { label: "Work order", glyph: "📄", hidden: !canEdit || !!j.canceled, onSelect: () => router.push(`/pact/work-order?job=${j.id}`) },
                  { label: "Restore", glyph: "↺", hidden: !canEdit || !j.canceled, onSelect: () => patch(j, { canceled: false }) },
                  // deleteJob asks its own window.confirm — no second prompt here
                  { label: "Delete PO…", hidden: !canEdit, destructive: true, onSelect: () => deleteJob(j) },
                ]} />
              </div>
            </div>
            {openId === j.id && !j.canceled && (() => {
              const beforeN = (j.attachments || []).filter((a) => isMediaName(a.name) && pileOf(a) === "before").length;
              const afterN = (j.attachments || []).filter((a) => isMediaName(a.name) && pileOf(a) === "after").length;
              const photoN = (j.attachments || []).filter((a) => isImg(a.name) && seesPaper(a)).length;
              const canReread = canPrice && (j.attachments || []).some((a) => /\.pdf$/i.test(a.name) && !isMade(a));
              return (
              <div className="anim-open mt-3 border-t border-rulesoft pt-3">
                <div className="mb-2.5 flex flex-wrap items-center gap-2">
                  {canEdit && <button type="button" className={`btn btn-ghost btn-sm${spin(`photo:${j.id}:before`)}`} onClick={() => snapPhotos(j, "before")} {...busyOn(`photo:${j.id}:before`)}>📷 Before{beforeN > 0 ? ` · ${beforeN}` : ""}</button>}
                  {canEdit && <button type="button" className={`btn btn-ghost btn-sm${spin(`photo:${j.id}:after`)}`} onClick={() => snapPhotos(j, "after")} {...busyOn(`photo:${j.id}:after`)}>📷 After{afterN > 0 ? ` · ${afterN}` : ""}</button>}
                  {photoN > 0 && <button type="button" className={`btn btn-ghost btn-sm${spin(`photopdf:${j.id}`)}`} onClick={() => makePhotoPdf(j)} {...busyOn(`photopdf:${j.id}`)} title="Before and after pictures on one PDF, with the job on top, to send out" data-photo-pdf>⬇ Photos (PDF)</button>}
                  {canReread && (
                    <button type="button" className={`btn btn-ghost btn-sm${spin(`reread:${j.id}`)}`} {...busyOn(`reread:${j.id}`)} title="Rebuilds this job from its PDF: the reader, then the price list. Photos and documents stay"
                      onClick={async () => {
                        if (!window.confirm("Re-read this PO? The partner, address, description, work lines and amount are replaced with what the PDF says. Photos and documents stay.")) return;
                        setBusy(true, `reread:${j.id}`); await rereadJob(j); setBusy(false);
                      }}>Re-read the PO</button>
                  )}
                </div>
                {canEdit && (
                <div className="mb-2.5 flex flex-wrap gap-2">
                  <button type="button" className="btn-stamp" title={j.proposal_sent ? "Tap to clear" : "Tap when the proposal has gone out"} onClick={() => patch(j, j.proposal_sent ? { proposal_sent: null } : { proposal_sent: today() })}><Stamp label={j.proposal_sent ? `PROPOSAL SENT · ${shortDay(j.proposal_sent)}` : "MARK PROPOSAL SENT"} tone={j.proposal_sent ? "ok" : "mute"} /></button>
                  <button type="button" className="btn-stamp" title={j.approved ? "Tap to clear" : "Tap when the partner approves"} onClick={() => patch(j, { approved: !j.approved })}><Stamp label={j.approved ? "APPROVED ✓" : "MARK APPROVED"} tone={j.approved ? "ok" : "mute"} /></button>
                  <button type="button" className="btn-stamp" title={j.work_done ? "Tap to clear" : "Tap when the work is done"} onClick={() => patch(j, { work_done: !j.work_done })}><Stamp label={j.work_done ? "WORK DONE ✓" : "MARK WORK DONE"} tone={j.work_done ? "ok" : "mute"} /></button>
                  {canInvoice && <button type="button" className="btn-stamp" title={j.received ? "Tap to clear" : "Tap when the payment comes in"} onClick={() => patch(j, j.received ? { received: false, paid_date: null } : { received: true, paid_date: today() })}><Stamp label={j.received ? `PAID${j.paid_date ? ` · ${shortDay(j.paid_date)}` : ""}` : "MARK PAID"} tone={j.received ? "ok" : "mute"} /></button>}
                </div>
                )}
                <Disclosure label="PO details" sublabel="partner, PO #, contact" open={!!detailsOpen[j.id]}
                  onToggle={() => setDetailsOpen((p) => ({ ...p, [j.id]: !p[j.id] }))}>
                <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
                  {([["partner", "Partner"], ["address", "Job address"], ["po_number", "PO #"], ...(canInvoice ? [["invoice_number", "Invoice #"]] : []), ["property_unit", "Apt / unit"], ["contact", "Contact"], ["description", "Work description"]] as ["partner" | "address" | "po_number" | "invoice_number" | "property_unit" | "contact" | "description", string][]).map(([k, label]) => (
                    <div key={k} className={k === "description" || k === "address" ? "col-span-2" : ""}><label className="section-label mb-1" htmlFor={`${j.id}-${k}`}>{label}</label>
                      <input id={`${j.id}-${k}`} className="field" value={j[k] || ""} readOnly={!canEdit} onChange={(e) => canEdit && setJobs((prev) => prev.map((x) => (x.id === j.id ? { ...x, [k]: e.target.value } : x)))}
                        onFocus={(e) => { atFocus.current = e.target.value; }}
                        onBlur={(e) => { const v = k === "invoice_number" ? e.target.value.trim() : e.target.value; if (canEdit && v !== atFocus.current) patch(j, { [k]: v } as Partial<Job>); }} /></div>
                  ))}
                </div>
                </Disclosure>
                {/* the PO seeds one line — add more when the job runs past what's listed (excess materials etc.) */}
                <div className="mt-3">
                  <div className="section-label mb-1.5">Work lines · what gets billed for this job</div>
                  {!canEdit && workLines(itemsOf(j)).map((it, i) => (
                    <div key={i} className="mb-1 flex flex-wrap items-center gap-2 text-[13px]">
                      <span className="flex-1">{it.description || "(no wording)"}</span>
                      <span className="font-mono text-inksoft">{it.qty} {it.unit}</span>
                    </div>
                  ))}
                  {!canEdit && workLines(itemsOf(j)).length === 0 && <div className="empty">No lines yet.</div>}
                  {/* (while "Price from list" works, the boxes are off: a number typed then would land on another line) */}
                  {canEdit && (
                    <fieldset className="min-w-0" disabled={doing === `price:${j.id}`}>
                    <WorkLines items={itemsOf(j)} canPrice={canPrice} bufferKey={`${j.id}:wl`} unitOf={unitOfJob(j)}
                      onChange={(next) => setItems(j, next)} onCommit={(next) => commitLines(j, next)}
                      flashWithUndo={flashWithUndo}
                      taxPct={canPrice ? taxRate(j) : undefined}
                      onTax={canPrice ? (n2) => {
                        // the billed amount follows the rate — otherwise the
                        // job keeps yesterday's total at today's tax
                        const sub = invSubtotal(j);
                        patch(j, sub > 0 ? { tax_pct: n2, amount: sub * (1 + n2 / 100) } : { tax_pct: n2 });
                      } : undefined}
                      extra={canPrice ? <button type="button" className={`btn btn-ghost btn-sm${spin(`price:${j.id}`)}`} {...busyOn(`price:${j.id}`)} title="Fills the lines and prices from the partner's price list. Plaster brings its primer and paint; an HQS wall or room is one price" onClick={() => fillFromList(j)}>Price from list</button> : undefined} />
                    </fieldset>
                  )}
                </div>
                <CardToolbar className="mt-3" align="end" sticky
                  primary={<button type="button" className="btn btn-primary" onClick={() => toggleOpen(j)}>Done</button>}
                  menuLabel="Papers"
                  menu={canInvoice ? [
                    // hints are one short line (38 characters at most) so no item ever wraps
                    { label: "Proposal + invoice", glyph: "⬇", disabled: busy, title: "Both PDFs in one tap", onSelect: () => saveBoth(j) },
                    { label: "View proposal", disabled: busy, title: "Read the letter on screen", onSelect: () => viewProposal(j) },
                    { label: "Proposal (PDF)", glyph: "⬇", disabled: busy, title: "The letter to send", onSelect: () => makeProposalPdf(j) },
                    { label: "Proposal (Word)", glyph: "⬇", disabled: busy, title: "The letter, editable", onSelect: () => makeProposal(j) },
                    { label: "Invoice package (PDF)", glyph: "⬇", disabled: busy, title: "Invoice, PO and photos in one PDF", onSelect: () => buildPackage(j) },
                    { label: "Edit invoice", title: "Lines, tax and total", onSelect: () => setInvJob(j) },
                  ] : []} />
              </div>
              );
            })()}
          </div>
        ))}
      </div>
      )}

      {/* ---------- invoice editor ---------- */}
      {invJob && canInvoice && (() => {
        const j = jobs.find((x) => x.id === invJob.id) || invJob;
        // every line as it stands, so a line being typed never vanishes under
        // the cursor; a sales-tax line comes off when the lines are saved
        const items = itemsOf(j);
        return (
          <Modal wide title={`Invoice · PO ${j.po_number || j.job_number}`} onClose={() => setInvJob(null)}
            primary={<button type="button" className="btn btn-primary" onClick={() => {
              (document.activeElement as HTMLElement | null)?.blur?.();
              setInvJob(null);
            }}>Done</button>}
            secondary={<button type="button" className="btn btn-ghost" disabled={busy} onClick={() => { setInvJob(null); buildPackage(j); }}>⬇ Invoice package (PDF)</button>}>
              <div className="mb-3 text-[13px] text-inksoft">{j.partner} · {j.address}{j.property_unit ? ` · Apt ${j.property_unit}` : ""}</div>
              {/* (off while "Price from list" works, as on the job card) */}
              <fieldset className="min-w-0" disabled={doing === `price:${j.id}`}>
              <div className="mb-3 grid grid-cols-2 gap-2.5 md:grid-cols-4">
                <div><div className="section-label mb-1">Invoice #</div>
                  <input className="field" aria-label="Invoice #" value={j.invoice_number || ""} placeholder="when priced"
                    onChange={(e) => { setJobs((prev) => prev.map((x) => (x.id === j.id ? { ...x, invoice_number: e.target.value } : x))); setInvJob((prev) => (prev && prev.id === j.id ? { ...prev, invoice_number: e.target.value } : prev)); }}
                    onFocus={(e) => { atFocus.current = e.target.value; }}
                    onBlur={(e) => { const v = e.target.value.trim(); if (v !== atFocus.current) patch(j, { invoice_number: v }); }} /></div>
                <div><div className="section-label mb-1">Subtotal</div>
                  <div className="field flex items-center bg-paper font-mono">{fmt(invSubtotal(j))}</div></div>
                <div><div className="section-label mb-1">Sales tax %</div>
                  <input className="field w-24 px-1.5 py-1.5 text-right font-mono" inputMode="decimal" aria-label="Sales tax %"
                    {...num(`${j.id}:tax`, taxRate(j),
                      (n) => setJobs((prev) => prev.map((x) => (x.id === j.id ? { ...x, tax_pct: n } : x))),
                      (n) => { const j2 = { ...j, tax_pct: n }; const sub = invSubtotal(j2); patch(j2, sub > 0 ? { tax_pct: n, amount: sub * (1 + n / 100) } : { tax_pct: n }); },
                      { showZero: true })} /></div>
                <div><div className="section-label mb-1">Total (with tax)</div>
                  <div className="field flex items-center bg-paper font-mono font-semibold">{fmt(invTotal(j))}</div></div>
              </div>
              <WorkLines items={items} canPrice bufferKey={`${j.id}:inv`} unitOf={unitOfJob(j)}
                onChange={(next) => setItems(j, next)} onCommit={(next) => commitLines(j, next)} flashWithUndo={flashWithUndo} />
              </fieldset>
          </Modal>
        );
      })()}

      {/* ---------- the proposal letter, read on screen before it goes anywhere ---------- */}
      {viewJob && canInvoice && (() => {
        const { job: j, f } = viewJob;
        const sub = f.lines.reduce((t, l) => t + l.qty * l.unit_price, 0);
        const tax = Math.round(sub * f.taxPct) / 100;
        return (
          <PrintShell title={`proposal ${f.poNumber || ""} ${(f.serviceAddress || "").split(",")[0]}`.trim()} onClose={() => setViewJob(null)} sheetClass="text-logo-ink"
            toolbar={<>
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => saveProposalPdfFor(j)}>⬇ Proposal (PDF)</button>
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => saveProposalFor(j)}>⬇ Proposal (Word)</button>
            </>}>
            {/* the name of what's on screen stays in view as the letter scrolls; never printed */}
            <div className="no-print sticky top-0 z-10 -mx-8 -mt-8 mb-4 border-b border-rulesoft bg-white/95 px-8 py-2 font-display text-[13px] font-bold uppercase tracking-wide">Proposal · PO {f.poNumber}</div>
            {/* centered, matching the letter the PDF and Word file print */}
            <Letterhead />
            {/* this is the letter they are about to send — it reads the same
                as the PDF and the Word file, down to the sign-off */}
            <div className="mt-5 flex items-end justify-between pb-2">
              <div className="font-display text-2xl font-bold uppercase tracking-wide text-logo-brown">Proposal</div>
              <div className="text-right text-[12px] leading-tight">
                {f.poNumber && <div><span className="text-[11px] font-bold uppercase tracking-widest text-logo-tan">PO # </span><b>{f.poNumber}</b></div>}
                <div><span className="text-[11px] font-bold uppercase tracking-widest text-logo-tan">Date </span><b>{f.date}</b></div>
              </div>
            </div>
            <div className="mt-4 text-[13px] leading-relaxed">
              {f.attn && <div className="font-semibold">ATTN: {f.attn}</div>}
              {f.attnTitle && <div className="text-logo-muted">{f.attnTitle}</div>}
              {f.billTo.map((b, i) => <div key={i} className="text-logo-muted">{b}</div>)}
              <div className="mt-3">Dear {(f.attn || "").split(/[\s,]+/)[0] || "Sir or Madam"},</div>
              <div className="mt-2">
                {COMPANY.letterhead.name} is pleased to submit this proposal for the following work
                {(f.serviceAddress || "").split(",")[0].trim() ? ` at ${(f.serviceAddress || "").split(",")[0].trim()}` : ""}.
              </div>
            </div>
            <div className="mt-3 bg-logo-cream px-3 py-2 text-[13px]">
              <span className="text-[11px] font-bold uppercase tracking-widest text-logo-tan">Service Address: </span>
              <b>{f.serviceAddress || ""}</b>
            </div>
            <div className="mt-4 font-display text-[13px] font-bold uppercase tracking-widest text-logo-teal">Scope of Work</div>
            <table className="mt-1 w-full border-collapse text-[12px]">
              <thead><tr className="border-b-2 border-logo-brown bg-logo-cream text-left font-display text-[11px] uppercase tracking-widest text-logo-tan">
                <th className="p-1.5">Description</th>
                <th className="p-1.5 text-center">Qty</th>
                <th className="p-1.5 text-right">Unit price</th>
                <th className="p-1.5 text-right">Amount</th>
              </tr></thead>
              <tbody>
                {f.lines.map((l, i) => (
                  <tr key={i} className="align-top border-b border-logo-hair [&>td]:py-2">
                    <td className="p-1.5">{l.description}</td>
                    <td className="p-1.5 text-center font-mono text-logo-muted">{l.qty}{l.unit && l.unit.toUpperCase() !== "EACH" ? ` ${l.unit.toUpperCase()}` : ""}</td>
                    <td className="p-1.5 text-right font-mono text-logo-muted">{fmt(l.unit_price)}</td>
                    <td className="p-1.5 text-right font-mono font-semibold">{fmt(l.qty * l.unit_price)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-3 flex flex-col items-end gap-0.5 text-[13px] text-logo-muted">
              <div>Total Cost (labor and materials): <span className="font-mono text-logo-ink">{fmt(sub)}</span></div>
              <div>Sales Tax ({f.taxPct}%): <span className="font-mono text-logo-ink">{fmt(tax)}</span></div>
            </div>
            <div className="mt-2 flex items-center justify-end gap-4 bg-logo-brown px-3 py-2 text-white">
              <div className="font-display text-[13px] font-bold uppercase tracking-widest">Grand Total</div>
              <div className="font-mono text-base font-bold">{fmt(sub + tax)}</div>
            </div>
            <div className="mt-4 text-[13px]">Please sign and return a copy of this proposal to authorize the work.</div>
            <div className="mt-8 flex gap-6 text-[11px] font-bold uppercase tracking-widest text-logo-tan">
              <div className="flex-1 border-t border-logo-hair pt-1">Accepted by</div>
              <div className="flex-1 border-t border-logo-hair pt-1">Date</div>
            </div>
            <div className="mt-6 text-[13px]">
              <div>Best regards,</div>
              <div className="mt-2 font-semibold">{COMPANY.letterhead.signer}</div>
              <div className="text-[12px] text-logo-muted">{COMPANY.letterhead.signerTitle}  ·  {COMPANY.letterhead.name}</div>
            </div>
            <div className="mt-6 border-t border-logo-hair pt-2 text-center text-[11px] text-logo-muted">{COMPANY.letterhead.footer}</div>
          </PrintShell>
        );
      })()}

      {measureJob && (() => {
        const j = jobs.find((x) => x.id === measureJob.id) || measureJob;
        return (
          <MeasurePanel job={{ id: j.id, label: `PO ${j.po_number || j.job_number || ""}`, attachments: j.attachments || [], items: itemsOf(j) }}
            onAttach={(files) => attachFiles(j, files)} onApply={(li, sq, note) => applyMeasured(j, li, sq, note)}
            onClose={() => setMeasureJob(null)} flash={flash} />
        );
      })()}

      {/* ---------- documents & photos ---------- */}
      {attachJob && (() => {
        // the job as it is now: a live refresh (or the server moving a crew
        // file from before/ to after/) shows here at once, as in the measure panel
        const aj = jobs.find((x) => x.id === attachJob.id) || attachJob;
        // (what this login may see: Admin 2 never a priced paper, a picture of one included)
        const seen = (aj.attachments || []).filter(seesPaper);
        const mediaN = seen.filter((a) => isMediaName(a.name)).length;
        // the PDF is of pictures: a job with only videos has nothing to put in it
        const photoN = seen.filter((a) => isImg(a.name)).length;
        return (
        <Modal title={`Documents · PO ${aj.po_number || aj.job_number || ""}`} onClose={() => setAttachJob(null)}
          primary={canEdit ? <button type="button" className={`btn btn-primary${spin("upload")}`} onClick={() => fileRef.current?.click()} {...busyOn("upload")} title="Pictures, a photos zip or a document, several at once">Upload files</button> : undefined}
          secondary={canEdit ? <>
            <button type="button" className={`btn btn-ghost${spin(`photo:${aj.id}:before`)}`} onClick={() => snapPhotos(aj, "before")} {...busyOn(`photo:${aj.id}:before`)}>📷 Before</button>
            <button type="button" className={`btn btn-ghost${spin(`photo:${aj.id}:after`)}`} onClick={() => snapPhotos(aj, "after")} {...busyOn(`photo:${aj.id}:after`)}>📷 After</button>
          </> : undefined}
          menu={photoN > 0 ? [
            { label: "Photos (PDF)", glyph: "⬇", disabled: busy, title: "Before and after photos on one PDF", onSelect: () => makePhotoPdf(aj) },
          ] : undefined}>
            <MediaFolders items={seen} canEdit={canEdit} flash={flash}
              zipName={`PO ${aj.po_number || aj.job_number || ""}`.trim()}
              onDelete={(a) => removeAttachment(aj, a.path, a.name)} />
            {mediaN === 0 && <div className="empty mb-3 py-3">No photos or videos yet. The crew&apos;s land in the Before and After folders by themselves.</div>}
            {seen.filter((a) => !isMediaName(a.name)).map((a) => (
              <div key={a.path} className="mb-1.5 flex items-center gap-1">
                <button type="button" className="row-btn rounded-sm border border-rulesoft p-2.5 text-sm hover:border-work active:border-work" onClick={() => openAttachment(a.path)}>📄 {a.name}</button>
                {canEdit && <button type="button" className="btn-icon btn-icon-quiet text-alert" aria-label="Delete file" onClick={() => removeAttachment(aj, a.path, a.name)}>✕</button>}
              </div>
            ))}
        </Modal>
        );
      })()}
      <input ref={fileRef} type="file" multiple className="hidden" onChange={(e) => { const fs = Array.from(e.target.files || []); if (fs.length && attachJob) uploadFiles(attachJob, fs); e.target.value = ""; }} />
      {/* no capture= here on purpose: the phone offers the camera AND the photo
          library, so pictures someone else took (or downloaded) can go up too */}
      <input ref={photoRef} type="file" accept="image/*,video/*" multiple className="hidden"
        onChange={(e) => { const fs = Array.from(e.target.files || []); const t = photoTarget; const j = t ? jobs.find((x) => x.id === t.id) : null; if (fs.length && t && j) addPhotos(j, fs, t.kind); e.target.value = ""; }} />

      <Toast msg={msg} progress={progress} action={action} onDismiss={dismiss} />
      {busy && <div className="busy-bar" aria-busy="true" aria-label="Working" />}
    </div>
  );
}
