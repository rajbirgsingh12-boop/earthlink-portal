"use client";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { sb } from "@/lib/supabase";
import { useProfile } from "@/lib/profile";
import { useLive } from "@/lib/useLive";
import { cached, onCacheUser, remember } from "@/lib/cache";
import { addDays, localISO, prettyDate } from "@/lib/docs";
import { matches } from "@/lib/search";
import { SECOND_TAP } from "@/lib/secondTap";
import { stagger } from "@/lib/motion";
import { isImageName, pileOf } from "@/lib/media";
import { MB } from "@/lib/photoLimits";
import { photoLimits } from "@/lib/photoLimitsSaved";
import { bigWords, shrinkAll } from "@/lib/shrinkImage";
import type { Contract } from "@/lib/types";
import { keepOld, keepTyped, keptOld, keptTyped, saveBox, type BoxKey, type Typed, type Typing } from "@/lib/nychaBoxes";
import { NO_PROPOSAL, PAPER_FOLDER, SIGNED_FOLDER, buildPos, dayOf, isStale, isoOf, linesOf, noPrices, poNumberOf, readPoNumber, sameName, type PoCard, type PoFile, type PoRelease, type PoSheet, type PoWords } from "@/lib/nychaPo";
import { loadOne, loadPaid, loadPoOf, loadPos, type Loaded } from "@/lib/nychaPoLoad";
import { goByNycha, goBySheet, keepPaper, keepSigned, makePaper, paperOf, readPo, refreshPaper, releasesChanged, retie, rowOf, saveWords, sheetItems, sheetsChanged, signFromPhoto, takeSigned, tie, untie, type SignedIn } from "@/lib/nychaPoAuto";
import type { Here, PoIn } from "@/lib/nychaIntake";
import type { ActionItem } from "@/components/ActionMenu";
import { RowActions } from "@/components/ActionMenu";
import ContractPicker from "@/components/ContractPicker";
import Modal from "@/components/Modal";
import NychaPoSheet, { type Changed } from "@/components/NychaPoSheet";
import PageHeader from "@/components/PageHeader";
import { Toast, useFlash } from "@/components/Toast";

// NYCHA's POs, one card each, carried from the proposal to the money. It is the
// PACT side's PO system for the NYCHA contracts, made from the two things that
// work starts with there: the releases (NYCHA's own POs) and the proposals for
// the work (our walk sheets). Nothing is typed in twice and nothing new is
// stored: a release anywhere in the portal is a PO here, a proposal with no PO
// yet waits under Waiting, and when its PO comes the two are one card.
//
// No prices, on this tab or on its paper: the office asked for the work alone.
// So the work is what a card says first, and what a PO pays stays on Releases,
// Proposals and Invoice Package.
//
// Every PO has its work order, the paper the crew takes along and NYCHA signs:
// made on its own from the PO and its proposal, and kept with the PO. The
// invoice, the package and the Statement of Services stay on their own tabs and
// bill exactly what they billed before (lib/nychaPo says why).
//
// Admin and office only: it writes releases and proposals, the way their own
// tabs do.
type Tab = "todo" | "waiting" | "done" | "paid";
const TABS: [Tab, string][] = [["todo", "To do"], ["waiting", "Waiting"], ["done", "Done"], ["paid", "Paid"]];
const EMPTY: Record<Tab, string> = {
  todo: "Nothing to do. Upload the PO NYCHA sent, or enter its number on a proposal under Waiting.",
  waiting: "No proposals are waiting for a PO.",
  done: "No finished work is waiting to be paid.",
  paid: "No paid POs yet.",
};
const STAGE_WORDS: Record<Tab, string> = { todo: "To do", waiting: "Waiting for PO", done: "Done", paid: "Paid" };
const MORE = 60; // cards drawn at a time
const SIGNAL = "Check your signal and try again.";
const AGAIN = "Check your signal, or close the portal and open it again."; // (a part of the page that didn't come: no signal, or a newer version is out)
const CACHE = "pos:all";
const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;

const saveBlob = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
};
const shortDay = (iso: string, today: string) =>
  iso === today ? "today" : iso === addDays(today, 1) ? "tomorrow" : new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
// "Made Dec 12, 18 days ago": how long NYCHA has had a proposal
const madeWords = (iso: string, today: string) => {
  const n = daysSince(iso, today), day = new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(iso.slice(0, 4) === today.slice(0, 4) || n < 200 ? {} : { year: "numeric" }) });
  return n < 1 ? "Made today" : n === 1 ? "Made yesterday" : `Made ${day}, ${n} days ago`;
};
// The day it was finished the way the office wrote it: "2026-12-28" and
// "12/28/26" are days, "8/30-8/31/25" nearly is, "completed by housing" says it itself
const doneWords = (v: unknown) => { const s = String(v ?? "").trim(), iso = isoOf(s); return iso ? `Done ${prettyDate(iso)}` : !s || /\d/.test(s) ? `Done ${s}`.trim() : s.charAt(0).toUpperCase() + s.slice(1); };
// the day a crew's photo was sent, here: the time in its name is the world's clock, five hours on ("after_2026-12-29_011500_...")
const photoDay = (name: string): string => {
  const m = name.match(/(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})(\d{2})/);
  return m ? localISO(new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6])))) : name.match(/\d{4}-\d{2}-\d{2}/)?.[0] || "";
};
const daysSince = (iso: string, today: string) => Math.round((Date.parse(`${today}T12:00:00`) - Date.parse(`${iso}T12:00:00`)) / 86_400_000);
// the next day a crew could go: tomorrow, or Monday
const nextWorkDay = (today: string) => { let d = addDays(today, 1); while ([0, 6].includes(new Date(`${d}T00:00:00`).getDay())) d = addDays(d, 1); return d; };
// what the phone keeps between opens: the photos' long lists stay out of it
const slim = (d: Loaded): Loaded => ({ ...d, releases: d.releases.map((r) => ({ ...r, attachments: (r.attachments || []).filter((a) => a?.path?.includes(SIGNED_FOLDER) || a?.path?.includes(PAPER_FOLDER)) })) });

export default function NychaPos() {
  const { hint, fresh } = useProfile();
  const role = (fresh || hint)?.role || "";
  const canUse = role === "admin" || role === "office";
  const { msg, flash, progress, setProgress, action, flashWithUndo, dismiss } = useFlash();
  const today = localISO();
  const router = useRouter();

  // ---------- the list ----------
  const [data, setData] = useState<Loaded | null>(null);
  const [trouble, setTrouble] = useState(false); // nothing to show and the database didn't answer
  const [settled, setSettled] = useState(false); // the database has answered on this visit
  const run = useRef(0), readAt = useRef(0);
  const load = useCallback(async (): Promise<Loaded | null> => {
    const mine = (run.current += 1);
    const got = await loadPos(localISO()).catch(() => null);
    if (mine !== run.current) return got; // a newer read is on its way
    if (!got) { setTrouble(true); return null; }
    readAt.current = Date.now();
    setTrouble(false); setSettled(true); setData(got);
    remember(CACHE, slim(got));
    return got;
  }, []);
  useBeforePaint(() => onCacheUser(() => { const c = cached<Loaded>(CACHE); if (c && Array.isArray(c.releases)) setData((d) => d || c); }), []);
  useEffect(() => { if (canUse) void load(); }, [canUse, load]);
  // a phone that slept with the tab open heard of nothing meanwhile
  useEffect(() => {
    const wake = () => { if (canUse && document.visibilityState === "visible" && readAt.current && Date.now() - readAt.current > 20_000) void load(); };
    document.addEventListener("visibilitychange", wake);
    return () => document.removeEventListener("visibilitychange", wake);
  }, [canUse, load]);
  useLive(["releases", "proposals", "schedule_days", "contracts"], () => { void load(); if (tab === "paid" || q.trim()) void readPaid(true); }, { enabled: canUse, delay: 1500, skipWhileTyping: true });
  const patch = (id: string, p: Partial<PoRelease>) => {
    const on = (r: PoRelease) => (r.id === id ? { ...r, ...p } : r);
    setData((d) => (d ? { ...d, releases: d.releases.map(on) } : d));
    setPaid((d) => (d ? { ...d, rows: d.rows.map(on) } : d));
    setExtra((e) => (e && e.id === id ? { ...e, ...p } : e));
  };
  const patchSheet = (id: string, p: Partial<PoSheet>) => setData((d) => (d ? { ...d, sheets: d.sheets.map((s) => (s.id === id ? { ...s, ...p } : s)) } : d));

  const [tab, setTab] = useState<Tab>("todo");
  const [contract, setContract] = useState(""); // "" is all of them
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(MORE);
  const [older, setOlder] = useState(false);
  const [turned, setTurned] = useState(false); // the proposals NYCHA said no to, asked for
  useEffect(() => { setLimit(MORE); setOlder(false); setTurned(false); }, [tab, contract, q]);
  // The place somebody is at stands in the address, so coming back from the SOS
  // form or a release is coming back to the same list. (?tab=waiting is a link in, too.)
  const placed = useRef(false);
  useBeforePaint(() => {
    const p = new URLSearchParams(window.location.search), t = p.get("tab") || "";
    if (TABS.some(([k]) => k === t)) setTab(t as Tab);
    setContract(p.get("contract") || ""); setQ(p.get("q") || "");
    placed.current = true;
  }, []);
  useEffect(() => {
    if (!placed.current || window.location.pathname !== "/pos") return;
    const p = new URLSearchParams(window.location.search), was = p.toString();
    for (const [k, v] of [["tab", tab === "todo" ? "" : tab], ["contract", contract], ["q", q.trim()]]) if (v) p.set(k, v); else p.delete(k);
    const now = p.toString();
    try { if (now !== was) window.history.replaceState(window.history.state, "", now ? `/pos?${now}` : "/pos"); } catch { /* (Safari takes so many a minute: the next one says it) */ }
  }, [tab, contract, q]);

  // (an address kept from before two contracts were merged: all of them, not an empty list)
  useEffect(() => { if (settled && contract && data && !data.contracts.some((c) => c.id === contract)) setContract(""); }, [settled, contract, data]);

  // paid POs, read when they are asked for: the Paid tab, or a search
  const [paid, setPaid] = useState<{ key: string; rows: PoRelease[]; more: boolean } | null>(null);
  const [paidBusy, setPaidBusy] = useState(false);
  const search = q.trim();
  const paidKey = `${contract}|${search}`;
  const wantsPaid = canUse && !!data && (tab === "paid" || search.length > 1);
  const paidRun = useRef(0);
  const readPaid = useCallback(async (again: boolean, more = false) => {
    if (!data) return;
    const mine = (paidRun.current += 1);
    const kept = more && paid && paid.key === paidKey ? paid.rows : [];
    if (!again) setPaidBusy(true);
    const got = await loadPaid({ contract: data.contracts.find((c) => c.id === contract) || null, contracts: data.contracts, q: search, from: kept.length }).catch(() => null);
    if (mine !== paidRun.current) return;
    setPaidBusy(false);
    if (!got) { if (!again) flash(`Couldn't read the paid POs. ${SIGNAL}`); return; }
    setPaid({ key: paidKey, rows: [...kept, ...got.rows.filter((r) => !kept.some((k) => k.id === r.id))], more: got.more });
  }, [data, paid, paidKey, contract, search, flash]);
  const readPaidNow = useRef(readPaid); readPaidNow.current = readPaid;
  useEffect(() => {
    if (!wantsPaid) return;
    const t = setTimeout(() => void readPaidNow.current(false), search ? 350 : 0);
    return () => clearTimeout(t);
  }, [wantsPaid, paidKey, search]);

  const cards = useMemo(() => (data ? buildPos({ ...data, today }) : []), [data, today]);
  const paidOn = (c: PoCard) => c.release?.paid_date || "";
  const paidCards = useMemo(() => (data && paid && paid.key === paidKey ? buildPos({ contracts: data.contracts, releases: paid.rows, sheets: data.sheets, days: data.days, today }).filter((c) => c.release?.received).sort((a, b) => paidOn(b).localeCompare(paidOn(a))) : []), [data, paid, paidKey, today]);
  const mine = useMemo(() => (contract ? cards.filter((c) => c.contract?.id === contract) : cards), [cards, contract]);
  const count = (t: Tab) => mine.filter((c) => c.stage === t && !c.down && !isStale(c, today)).length;
  const hits = (c: PoCard) => matches(search, c.number, c.number.replace("-", ""), c.contract?.name, c.place, c.address, c.release?.buildings, c.work, c.sheet?.number, c.release?.ticket, c.words.items.join(" "), c.words.rest);
  // a search looks through all of it, whatever tab is up
  const found = search ? [...mine.filter(hits), ...paidCards] : tab === "paid" ? paidCards : mine.filter((c) => c.stage === tab && !c.down);
  // to do: the next crew day first, then the newest. Done: the ones whose SOS
  // isn't made, then the longest wait for NYCHA's money, then the ones nobody wrote one on
  const crewDay = (c: PoCard) => (c.day && c.day >= today ? c.day : "9"), rank = (c: PoCard) => (c.sosDue ? 0 : c.words.sos ? 1 : 2);
  if (!search && tab === "todo") found.sort((a, b) => crewDay(a).localeCompare(crewDay(b)));
  if (!search && tab === "done") found.sort((a, b) => rank(a) - rank(b) || a.words.sos.localeCompare(b.words.sos));
  const downs = !search && tab === "waiting" ? mine.filter((c) => c.down) : [];
  const recent = search ? found : found.filter((c) => !isStale(c, today)), old = search ? [] : found.filter((c) => isStale(c, today));
  const shown = [...recent, ...(older ? old : []), ...(turned ? downs : [])];

  // ---------- one PO, opened ----------
  const [openKey, setOpenKey] = useState("");
  const [extra, setExtra] = useState<PoRelease | null>(null); // opened by a link, and not in the list (a paid one)
  const extraCard = useMemo(() => (data && extra ? buildPos({ contracts: data.contracts, releases: [{ ...extra, canceled: false }], sheets: data.sheets, days: data.days, today, blank: true }).find((c) => c.release) || null : null), [data, extra, today]);
  const open = openKey ? cards.find((c) => c.key === openKey) || paidCards.find((c) => c.key === openKey) || (extraCard?.key === openKey ? extraCard : null) : null;
  // it left the list while it was open (paid, canceled, deleted): it stays closed, and doesn't pop up on the tab it went to
  const seen = useRef("");
  useEffect(() => { if (open) seen.current = openKey; else { if (openKey && seen.current === openKey) setOpenKey(""); seen.current = ""; } }, [open, openKey]);
  // typed in a PO and not saved yet (no signal): still there when it is opened again, on this visit or the next
  const typed = useRef(new Map<string, Typed>());
  const [, redraw] = useState(0);
  useBeforePaint(() => onCacheUser(() => { typed.current = new Map([...Array.from(keptTyped()), ...Array.from(typed.current)]); keptOld().forEach((id) => printed.current.add(id)); redraw((n) => n + 1); }), []);
  const line = useRef<Promise<unknown>>(Promise.resolve()), flush = useRef<(() => void) | null>(null); // the boxes' saves, in a row, and what sends the open sheet's
  const clashes = useRef(new Set<string>()); // POs where somebody else changed a box meanwhile, and nobody has said whose stays
  const [round, setRound] = useState(0);     // the opened one's lines may be other ones now
  // changed something its work order prints, so the one kept on it is old. The
  // phone knows until the new one is on the PO (the portal can be closed any
  // moment), and what is typed while that one is made marks it again.
  const printed = useRef(new Set<string>()), making = useRef(new Set<string>());
  const keepMarks = () => keepOld(Array.from(new Set([...Array.from(printed.current), ...Array.from(making.current)])));
  const paperOld = (id: string) => { printed.current.add(id); keepMarks(); };
  const paperNew = (id: string) => { printed.current.delete(id); keepMarks(); };
  const remake = async (id: string, f: () => Promise<boolean>): Promise<boolean> => {
    const was = printed.current.delete(id);
    if (was) making.current.add(id);
    let ok = false;
    try { ok = await f(); return ok; } finally { making.current.delete(id); if (was && !ok) printed.current.add(id); keepMarks(); }
  };
  const [toWrite, setToWrite] = useState(false); // opened to write the work, not to look at it
  const show = (key: string, write = false) => { setToWrite(write); setOpenKey(key); };
  // links in: ?po=<release id>, ?sheet=<proposal id>
  const linkDone = useRef(false);
  useEffect(() => {
    if (linkDone.current || !data || !settled || !canUse) return;
    linkDone.current = true;
    const params = new URLSearchParams(window.location.search);
    const po = params.get("po") || "", sheet = params.get("sheet") || "";
    if (!po && !sheet) return;
    params.delete("po"); params.delete("sheet");
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${params.toString() ? `?${params}` : ""}`);
    if (sheet) void openSheet(sheet); else void openPo(po);
  }, [data, settled, canUse]); // eslint-disable-line react-hooks/exhaustive-deps
  // "Open its PO" on a proposal: its card, or the PO it went to, paid or not
  const openSheet = async (id: string) => {
    const c = cards.find((x) => x.key === id) || cards.find((x) => x.sheet?.id === id && x.tie !== "looks") || cards.find((x) => x.sheet?.id === id);
    if (c) { setTab(c.stage); show(c.key); return; }
    const s = data?.sheets.find((x) => x.id === id), r = s ? await loadPoOf(s).catch(() => "error" as const) : null;
    if (r === "error") { flash(`Couldn't look for its PO. ${SIGNAL}`); return; }
    if (r) { await openPo(r.id); return; }
    flash(!s ? "That proposal isn't on a contract yet, so no PO can come for it" : Number(s.total) > 0 ? `${s.number} has no PO here and isn't waiting for one` : `${s.number} has no quantities yet. Once they are in, it waits here for its PO.`);
  };
  const openPo = async (id: string) => {
    const c = cards.find((x) => x.key === id);
    if (c) { setTab(c.stage); show(id); return; }
    const r = await loadOne(id).catch(() => "error" as const);
    if (r === "error") { flash(`Couldn't open that PO. ${SIGNAL}`); return; }
    if (!r) { flash("That PO is no longer here, it was deleted"); return; }
    if (r.canceled) { flash(`PO ${poNumberOf(data?.contracts.find((x) => x.id === r.contract_id)?.number, r.rel_number)} was canceled. Bring it back on the Releases tab.`); return; }
    if (r.received) setTab("paid");
    setExtra(r); show(id);
  };

  // ---------- what can be done with one ----------
  const [busy, setBusy] = useState(""); // "<card>:<what>", or "upload"
  const at = (c: PoCard, what: string) => busy === `${c.key}:${what}`;
  // (what is still in the boxes goes on the PO first, so no button works on it without the last words typed)
  // A second tap on ✓ Paid: the list moves up when the first one is saved, and it
  // lands on the next PO's button. So the buttons stay off a moment longer, until
  // anybody can have seen the list move.
  const [moved, setMoved] = useState(false), still = useRef<ReturnType<typeof setTimeout>>();
  const shift = () => { setMoved(true); clearTimeout(still.current); still.current = setTimeout(() => setMoved(false), SECOND_TAP); };
  const working = async (key: string, f: () => Promise<void>) => { if (busy) return; setBusy(key); try { flush.current?.(); await line.current; await f(); } catch { flash(`That didn't go through. ${SIGNAL}`); } finally { setBusy(""); setProgress(""); } };
  const poName = (c: PoCard) => (c.number ? `PO ${c.number}` : c.sheet?.number || "The proposal");
  // a write that lands on nothing: somebody deleted the row under this screen
  const write = async (table: "releases" | "proposals", id: string, p: Record<string, unknown>): Promise<string> => {
    const { data: hit, error } = await sb().from(table).update(p).eq("id", id).select("id");
    if (table === "releases") releasesChanged(); else sheetsChanged();
    return error ? SIGNAL : (hit || []).length === 0 ? "It is no longer here." : "";
  };

  // words typed on it that aren't saved: one more try, and nothing goes on without them
  const notYet = async (c: PoCard): Promise<boolean> => {
    if (c.stage === "paid" || !typed.current.has(c.key)) return false;
    if (c.key !== openKey) { leftNow.current(); await line.current; }
    if (!typed.current.has(c.key)) return false;
    flash(`What you typed on ${poName(c)} isn't saved yet. ${clashes.current.has(c.key) ? "Open it and pick whose words stay." : SIGNAL}`);
    return true;
  };

  const workOrder = (c: PoCard) => {
    // (whose work it is hasn't been said: on paper it would be a fact, in the crew's hands)
    if (c.tie === "looks" && c.stage !== "paid" && c.workFrom === "proposal" && !typed.current.get(c.key)?.work) { show(c.key); flash(`Is ${poName(c)} from ${c.sheet!.number}? Say yes or no, then its work order has the right work on it.`); return; }
    void makeOrder(c);
  };
  const makeOrder = (c: PoCard) => working(`${c.key}:paper`, async () => {
    if (await notYet(c)) return;
    const { release, sheet } = c;
    // true: the one on the PO is as new as its words, or there is none to keep
    const make = async (): Promise<boolean> => {
      let paper, bare = false;
      if (release) {
        const po = await readPo(release.id);
        if (!po) { flash(`Couldn't read ${poName(c)}. ${SIGNAL}`); return false; }
        const on = paperOf({ release: po.release, sheet: po.sheet || (c.tie === "looks" ? null : sheet), contract: po.contract, lines: po.lines, work: c.workFrom === "crew" ? c.work : "" });
        bare = !on.work && !on.items.length && !(po.release.attachments || []).some((a) => a?.path?.includes(PAPER_FOLDER)); // nothing on it but the number: to fill in by hand, not to keep (in place of one with the old words it is)
        paper = await makePaper(on);
      } else {
        const got = await sheetItems(sheet!.id, c.contract!.id);
        if (!got) { flash(`Couldn't read the proposal. ${SIGNAL}`); return false; }
        paper = await makePaper(paperOf({ sheet, contract: c.contract?.number, lines: got.items }));
      }
      saveBlob(paper.blob, paper.name);
      if (!release || release.received || bare) { flash("Work order downloaded"); return true; }
      const kept = (await keepPaper(release.id, paper.blob, paper.name)) === "kept";
      flash(kept ? "Work order downloaded · a copy is kept on the PO" : "Work order downloaded · the copy couldn't be kept on the PO");
      if (kept) void load(); else paperOld(release.id);
      return kept;
    };
    try { await (release ? remake(release.id, make) : make()); } catch (e) { flash(`Couldn't make the work order (${e instanceof Error ? e.message.slice(0, 60) : "unknown error"})`); }
  });
  const blankPaper = () => working("blank", async () => {
    try { const p = await makePaper(paperOf({ lines: [] })); saveBlob(p.blob, p.name); flash("Blank work order downloaded"); } catch { flash(`Couldn't make the work order. ${SIGNAL}`); }
  });

  // the day it was done: the last day a crew was on it. With no crew day it is asked, never taken to be today: the SOS prints it.
  const doneDay = (c: PoCard, by = today) => { const past = (data?.days || []).filter((d) => d.release_id === c.release?.id && d.day <= by).map((d) => d.day).sort(); return past[past.length - 1] || ""; };
  const [dayAsk, setDayAsk] = useState<{ card: PoCard; day: string } | null>(null);
  const setRelease = async (c: PoCard, p: Partial<PoRelease>, said: string, back: Partial<PoRelease>) => {
    const id = c.release!.id;
    const why = await write("releases", id, p as Record<string, unknown>).catch(() => SIGNAL);
    if (why) { flash(`Couldn't save that on ${poName(c)}. ${why}`); return; }
    patch(id, p); shift();
    flashWithUndo(said, () => { void write("releases", id, back as Record<string, unknown>).catch(() => SIGNAL).then((w) => { if (w) flash(`Couldn't undo that. ${w}`); else { patch(id, back); shift(); void load(); } }); });
    void load();
  };
  // (this card can be from before somebody else said so: what they said stays)
  const saidBy = async (c: PoCard, there: (r: PoRelease) => string): Promise<boolean> => {
    const r = await rowOf(c.release!.id), words = r ? there(r) : `Couldn't save that on ${poName(c)}. ${SIGNAL}`;
    if (words) { flash(words); void load(); }
    return !words;
  };
  const finish = (c: PoCard, d: string) => working(`${c.key}:done`, async () => { if (await saidBy(c, (r) => ((r.date_completed || "").trim() && !(c.release!.date_completed || "").trim() ? `${poName(c)} is marked already: ${doneWords(r.date_completed)}` : ""))) await setRelease(c, { date_completed: d }, `${poName(c)} is done (${prettyDate(d)})`, { date_completed: c.release!.date_completed || "" }); });
  const markDone = (c: PoCard) => { const d = doneDay(c); if (d) void finish(c, d); else setDayAsk({ card: c, day: "" }); };
  const doneOn = (d: string) => { if (!dayAsk || !d || busy) return; const { card } = dayAsk; setDayAsk(null); void finish(card, d); };
  // words and a column together: the words are read again first, so nothing written on it meanwhile is lost
  const both = async (id: string, words: Partial<PoWords>, cols: Partial<PoRelease> | null): Promise<string> => {
    const got = await saveWords(id, words).catch(() => null);
    const why = !got ? SIGNAL : cols ? await write("releases", id, cols as Record<string, unknown>).catch(() => SIGNAL) : "";
    if (got) patch(id, { notes: got.notes, ...(why ? {} : cols || {}) });
    return why;
  };
  const setBoth = async (c: PoCard, words: Partial<PoWords>, cols: Partial<PoRelease> | null, said: string, back: [Partial<PoWords>, Partial<PoRelease> | null]) => {
    const id = c.release!.id, why = await both(id, words, cols);
    if (why) { flash(`Couldn't save that on ${poName(c)}. ${why}`); return; }
    shift();
    flashWithUndo(said, () => { void both(id, ...back).then((w) => { shift(); if (w) flash(`Couldn't undo that. ${w}`); else void load(); }); });
    void load();
  };
  // (its payroll can be done, or an old invoice sent, with the work still open: said by hand, that wins)
  const notDone = (c: PoCard) => working(`${c.key}:done`, async () => { await setBoth(c, { open: true }, { date_completed: "" }, `${poName(c)} is back under To do`, [{ open: c.words.open }, { date_completed: c.release!.date_completed || "" }]); });
  const markSos = (c: PoCard, day: string) => working(`${c.key}:sos`, async () => { await setBoth(c, { sos: day }, null, day ? `The SOS for ${poName(c)} is made` : `${poName(c)} still needs its SOS`, [{ sos: c.words.sos }, null]); });
  // (from the opened PO it closes at the tap, so nobody goes on typing in one that is on its way out)
  const markPaid = (c: PoCard) => { if (!busy && c.key === openKey) setOpenKey(""); return working(`${c.key}:paid`, async () => { if (await notYet(c)) return; if (printed.current.has(c.release!.id)) await reprint(c); if (await saidBy(c, (r) => (r.received ? `${poName(c)} is marked paid already` : ""))) await setRelease(c, { received: true, paid_date: today }, `${poName(c)} is paid`, { received: false, paid_date: c.release!.paid_date || null }); }); };
  const notPaid = (c: PoCard) => working(`${c.key}:paid`, async () => { await setRelease(c, { received: false, paid_date: null }, `${poName(c)} isn't paid any more`, { received: true, paid_date: c.release!.paid_date || null }); void readPaid(true); });

  // ---------- a proposal waiting for its PO ----------
  const [ask, setAsk] = useState<{ card: PoCard; value: string; why: string; here: Here | null } | null>(null);
  // whose lines a PO holds once a proposal is tied to it
  const lineWords = (whose: "own" | "sheet" | "none") => (whose === "own" ? ", and the PO's own lines stay on the invoice" : whose === "sheet" ? ", and its lines are on the PO" : ". The PO has no lines yet, so upload NYCHA's PDF and they go in");
  const askNumber = (c: PoCard) => setAsk({ card: c, value: c.number ? c.number.split("-").pop() || "" : "", why: "", here: null });
  const enterNumber = () => {
    if (!ask || busy) return;
    const { card, value } = ask, own = card.contract!;
    const n = readPoNumber(value, own.number);
    if (!n) { setAsk({ ...ask, why: "Type the release number, like 494, or the whole PO number, like 2442583-494." }); return; }
    if (n.contract && n.contract !== poNumberOf(own.number, "")) { setAsk({ ...ask, why: `That PO is on contract ${n.contract}. This proposal is on ${poNumberOf(own.number, "")}.` }); return; }
    void working("number", async () => {
      const intake = await import("@/lib/nychaIntake").catch(() => null);
      if (!intake) { setAsk((a) => (a ? { ...a, why: `Couldn't start. Nothing was saved. ${AGAIN}` } : a)); return; }
      const { poFromSheet, tieToPo, whatIsAt } = intake;
      // a PO under that number here already is looked at first: a slip of the finger is another development's
      let here = ask.here;
      if (!here) {
        const at = await whatIsAt(card.sheet!, own, n.rel).catch(() => "error" as const);
        if (at === "error") { setAsk((a) => (a ? { ...a, why: `Couldn't check whether that PO is already here. Nothing was saved. ${SIGNAL}` } : a)); return; }
        if (at?.from && at.paid) { setAsk((a) => (a ? { ...a, why: `PO ${at.po} is paid, and it goes with ${at.from}. Check the number.` } : a)); return; }
        if (at && !at.sure) { setAsk((a) => (a ? { ...a, here: at } : a)); return; }
        here = at;
      }
      const got = await (here ? tieToPo(card.sheet!, here) : poFromSheet(card.sheet!, own, n.rel)).catch(() => null);
      if (!got || got.kind === "error") { setAsk((a) => (a ? { ...a, why: got ? got.message : `Couldn't save it. ${SIGNAL}` } : a)); void load(); return; }
      setAsk(null); setOpenKey("");
      const list = await load();
      flash(got.kind === "made" ? `PO ${got.po} made from ${card.sheet!.number}${got.paper === "kept" ? " · work order made" : ""}`
        : got.paid ? `PO ${got.po} was here already and is paid. The proposal is tied to it.`
          : `PO ${got.po} was here already. The proposal is tied to it${lineWords(got.lines)}.${got.off ? ` ${got.off} waits for its own PO again.` : ""}`);
      if (got.kind === "made" || !got.paid) { setTab(tabOf(list, got.id)); show(got.id); }
    });
  };
  // where a PO is now (one uploaded for work that is done stays under Done)
  const tabOf = (list: Loaded | null, id: string): Tab => (list ? buildPos({ ...list, today }) : now.current.cards).find((c) => c.key === id)?.stage || "todo";
  const setStatus = async (c: PoCard, status: string, said: string) => {
    const s = c.sheet!, typedOn = (s.release_number || "").trim();
    // (a number left on a proposal NYCHA turned down would still bill it, if that PO came for something else)
    const off = status === "declined" && typedOn ? { release_number: "" } : {}, now = { status, ...off }, was = { status: s.status || "draft", ...(typedOn && status === "declined" ? { release_number: typedOn } : {}) };
    const why = await write("proposals", s.id, now).catch(() => SIGNAL);
    if (why) { flash(`Couldn't save that on ${s.number}. ${why}`); return; }
    setOpenKey("");
    patchSheet(s.id, now); shift();
    flashWithUndo(said, () => { void write("proposals", s.id, was).catch(() => SIGNAL).then((w) => { if (w) flash(`Couldn't undo that. ${w}`); else void load(); }); });
  };

  // ---------- NYCHA's signed copy ----------
  const signRef = useRef<HTMLInputElement>(null);
  const signFor = useRef<PoCard | null>(null);
  // the crew often texts it in, and then it is among the PO's photos already
  const [signAsk, setSignAsk] = useState<{ card: PoCard; photos: PoFile[]; urls: Record<string, string> } | null>(null);
  const addSigned = (c: PoCard) => {
    signFor.current = c;
    const photos = (c.release?.attachments || []).filter((a) => a && isImageName(a.name) && !a.path.includes(SIGNED_FOLDER) && pileOf(a) !== "noaccess").slice(-24).reverse();
    if (!photos.length) { signRef.current?.click(); return; }
    setSignAsk({ card: c, photos, urls: {} });
    void sb().storage.from("docs").createSignedUrls(photos.map((p) => p.path), 3600).then(({ data: got }) => {
      const urls = Object.fromEntries((got || []).filter((d) => d.signedUrl && d.path).map((d) => [d.path as string, d.signedUrl]));
      setSignAsk((s) => (s && s.card.key === c.key ? { ...s, urls } : s));
    }, () => null);
  };
  const signedIn = (c: PoCard, got: SignedIn | null, more = "") => {
    if (!got) { flash(`Couldn't add the signed copy. ${SIGNAL}`); return; }
    patch(c.release!.id, { attachments: got.attachments, ...(got.done || got.had ? { date_completed: got.done || got.had } : {}) }); shift();
    flashWithUndo([`Signed copy added to ${poName(c)}${got.done ? `, done ${prettyDate(got.done)}` : ""}.`, more].filter(Boolean).join(" "), () => {
      setDayAsk(null);
      void takeSigned(c.release!.id, got).catch(() => null).then((left) => { flash(left ? `The signed copy is off ${poName(c)}` : `Couldn't undo that. ${SIGNAL}`); void load(); });
    });
    if (!got.done && !got.had) setDayAsk({ card: c, day: "" });
    void load();
  };
  const signedPhoto = (c: PoCard, photo: PoFile) => {
    setSignAsk(null);
    // (the crew's last day before it was sent, which is often that evening or the next morning)
    const sent = photoDay(photo.name);
    void working(`${c.key}:signed`, async () => signedIn(c, await signFromPhoto(c.release!, photo, c.number, doneDay(c, sent || today) || sent).catch(() => null)));
  };
  const signedPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files || []); e.target.value = "";
    const c = signFor.current;
    if (!c?.release || !picked.length) return;
    if (picked.some((f) => f.size > 50 * MB)) { flash("That file is too big to upload (over 50 MB)."); return; }
    void working(`${c.key}:signed`, async () => {
      setProgress("Adding the signed copy");
      const cap = (await photoLimits()).each * MB;
      const small = await shrinkAll(picked, cap);
      signedIn(c, await keepSigned(c.release!, small, c.number, doneDay(c)), bigWords(picked, small, cap));
    });
  };

  // ---------- NYCHA's PO, uploaded ----------
  const upRef = useRef<HTMLInputElement>(null);
  const [results, setResults] = useState<{ file: string; out: PoIn }[] | null>(null);
  const outWords = (o: PoIn): string => {
    if (o.kind === "error") return o.message;
    if (o.kind === "made" || o.kind === "updated") return [o.kind === "made" ? "New" : "Updated", o.proposal && (o.matched ? `matched with ${o.proposal} by its lines and total` : `from ${o.proposal}`), o.over && "the proposal said something else, so the invoice goes by the PO", o.off, o.others.length > 0 && `${o.others.join(" and ")} had this number too and ${o.others.length > 1 ? "wait" : "waits"} again`, o.paper === "kept" && "work order made", o.bare && "write what the work is and its work order is made", o.wasCanceled && "it was canceled and is back", o.note].filter(Boolean).join(" · ");
    if (o.kind === "paid") return "Already paid, so nothing was changed";
    if (o.kind === "pact") return "A partner's PO. Upload it on PACT Billing.";
    return o.kind === "proposal" ? `Our own proposal ${o.number}, not NYCHA's PO` : "";
  };
  const uploaded = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []); e.target.value = "";
    if (!files.length) return;
    void working("upload", async () => {
      const intake = await import("@/lib/nychaIntake").catch(() => null);
      if (!intake) { flash(`Couldn't start reading. Nothing was saved. ${AGAIN}`); return; }
      const { intakeReleasePdf } = intake;
      const outs: { file: string; out: PoIn }[] = [];
      for (const [i, f] of files.entries()) {
        setProgress(files.length === 1 ? "Reading the PO" : `Reading ${i + 1} of ${files.length}`);
        for (const out of await intakeReleasePdf(f).catch((): PoIn[] => [{ kind: "error", message: `Couldn't read ${f.name}. ${SIGNAL}` }])) outs.push({ file: f.name, out });
      }
      const landed = outs.filter((x) => x.out.kind === "made" || x.out.kind === "updated");
      const list = landed.length ? await load() : null;
      if (outs.length > 1) { setResults(outs); return; }
      const o = outs[0].out;
      if (o.kind === "made" || o.kind === "updated") { setTab(tabOf(list, o.id)); setContract(""); setQ(""); show(o.id); flash(`PO ${o.po}: ${outWords(o).replace(/^[NU]/, (x) => x.toLowerCase())}`); }
      else if (o.kind === "paid") flash(`PO ${o.po} is already paid, so nothing was changed`);
      else flash(outWords(o));
    });
  };

  // ---------- the boxes of an opened PO ----------
  const boxOf = (c: PoCard, quiet = false) => async (k: BoxKey, v: string, was: string): Promise<boolean | { theirs: string }> => {
    const got = await saveBox(c.release!, c.sheet, k, v, was).catch(() => null);
    clashes.current.delete(c.key);
    if (!got) { if (!quiet) flash(`That didn't save on ${poName(c)}. ${SIGNAL}`); return false; }
    if ("theirs" in got) { clashes.current.add(c.key); if (!quiet) flash(`Somebody else changed that on ${poName(c)} since. Pick whose stays.`); void load(); return got; }
    patch(c.release!.id, got.patch);
    if (k !== "notes") paperOld(c.release!.id);
    return true;
  };
  const onType = (id: string) => (k: BoxKey, t: Typing | null) => {
    const had = typed.current.has(id), all = { ...(typed.current.get(id) || {}) };
    if (t) all[k] = t; else delete all[k];
    const some = Object.keys(all).length > 0;
    if (some) typed.current.set(id, all); else typed.current.delete(id);
    keepTyped(id, some ? all : null);
    if (had !== some) redraw((n) => n + 1);
  };
  const reprint = async (c: PoCard) => {
    const id = c.release!.id;
    if (!(await remake(id, async () => (await refreshPaper(id, c.workFrom === "crew" ? c.work : "")) !== "failed"))) { paperOld(id); flash(`The work order kept on ${poName(c)} is still the old one. Tap Work order to make it again.`); }
    void load();
  };
  // what a bad signal kept off a PO is tried again when the tab opens, and when the signal is back
  const now = useRef({ cards, openKey }); now.current = { cards, openKey };
  const leftOver = () => {
    line.current = line.current.catch(() => null).then(async () => {
      for (const [id, boxes] of Array.from(typed.current)) {
        const c = now.current.cards.find((x) => x.key === id);
        if (id === now.current.openKey || !c?.release || c.release.received) continue; // (an open one does its own)
        for (const [k, t] of Object.entries(boxes) as [BoxKey, Typing][]) {
          if ((await boxOf(c, true)(k, t.v, t.was)) === true && typed.current.get(id)?.[k]?.v === t.v) onType(id)(k, null);
        }
        if (!typed.current.has(id)) { flash(`What you typed on ${poName(c)} is saved now`); await reprint(c); }
      }
      // a work order that was still to be made again when the page was left
      for (const id of Array.from(printed.current)) {
        const c = now.current.cards.find((x) => x.key === id);
        if (id === now.current.openKey || typed.current.has(id)) continue;
        if (c?.release && !c.release.received) await reprint(c); else paperNew(id);
      }
    }).catch(() => null);
  };
  // left by a link or the back button: it is made on the way out
  const wayOut = useRef(() => {}); wayOut.current = () => {
    for (const id of Array.from(printed.current)) {
      const c = now.current.cards.find((x) => x.key === id);
      void remake(id, async () => (await refreshPaper(id, c?.workFrom === "crew" ? c.work : "")) !== "failed").catch(() => null);
    }
  };
  useEffect(() => { const saves = line, go = wayOut; return () => { setTimeout(() => void saves.current.catch(() => null).then(() => go.current()), 0); }; }, []);
  const leftNow = useRef(leftOver); leftNow.current = leftOver;
  useEffect(() => {
    if (!settled) return;
    const go = () => leftNow.current();
    go();
    window.addEventListener("online", go);
    return () => window.removeEventListener("online", go);
  }, [settled]);
  // to another page from an opened PO: once its boxes are saved, so that page has the words and nothing is left behind
  const leave = (c: PoCard, href: string) => void working(`${c.key}:go`, async () => { if (!(await notYet(c))) router.push(href); });
  // closed: the work order kept on it follows what was changed
  const closeSheet = (c: PoCard) => (saves: Promise<Changed>) => {
    setOpenKey(""); setExtra(null);
    void saves.then(async (changed) => {
      const id = c.release?.id;
      if (!id) return;
      // words that were there and got written over or wiped: one tap puts them back
      const over = (Object.entries(changed) as [BoxKey, { was: string; now: string }][]).filter(([, x]) => x.was.trim() && x.was.trim() !== x.now.trim());
      if (over.length && !typed.current.has(id)) flashWithUndo(`Saved on ${poName(c)}`, () => void (async () => {
        let ok = true;
        for (const [k, x] of over) ok = (await boxOf(c, true)(k, x.was, x.now)) === true && ok;
        flash(ok ? `${poName(c)} is back to what it said` : `Couldn't undo all of it on ${poName(c)}. Open it and look.`);
        await reprint(c);
      })());
      if (printed.current.has(id)) await reprint(c);
    });
  };
  // its proposal: yes to the one it looks like, another, or none
  const tied = (c: PoCard, f: () => Promise<string | null>) => working(`${c.key}:tie`, async () => {
    const said = await f().catch(() => null);
    if (said === null) flash(`Couldn't save that. ${SIGNAL}`);
    else { paperOld(c.release!.id); flash(said); }
    await load(); setRound((n) => n + 1);
  });
  const pick = (c: PoCard) => (sheetId: string, bare: boolean) => {
    const r = c.release!, was = c.sheet, to = sheetId ? data?.sheets.find((s) => s.id === sheetId) : null, had = c.tie !== "looks" && was && was.id !== sheetId ? was : null;
    if (sheetId && !to) return;
    const swap = !!had && sameName(linesOf(r), had.number);
    const ask = swap ? `The lines on PO ${c.number} came from proposal ${had!.number}. ${to ? `Put ${to.number}'s on it instead?` : "Take the proposal off, and its lines with it?"}`
      : had && c.tie === "number" ? `The invoice for PO ${c.number} goes by proposal ${had.number}${bare ? ", and the PO has no lines of its own. Take it off anyway?" : ". Take it off, so the invoice goes by the PO's own lines?"}` : "";
    if (ask && !window.confirm(ask)) return;
    void tied(c, async () => {
      if (!to) return (await (was ? untie(r, was, c.tie) : saveWords(r.id, { proposal: NO_PROPOSAL }))) ? `PO ${c.number} has no proposal${swap ? " and no lines now. Upload NYCHA's PDF and they go in" : ""}` : null;
      const got = await retie(r, was, c.tie, to);
      return got ? `${to.number} is on PO ${c.number}${lineWords(got.lines)}` : null;
    });
  };
  const yesTie = (c: PoCard) => () => void tied(c, async () => ((await tie(c.release!, c.sheet!)) ? `${c.sheet!.number} is on PO ${c.number}` : null));
  const nychaLines = (c: PoCard) => () => void tied(c, async () => { const got = await goByNycha(c.release!, c.sheet!); return got ? `The invoice for PO ${c.number} goes by the PO's own lines now${got.length ? `. ${got.join(" and ")} had its number too and ${got.length > 1 ? "wait" : "waits"} again` : ""}` : null; });
  const sheetLines = (c: PoCard) => () => void tied(c, async () => {
    const got = await sheetItems(c.sheet!.id, c.release!.contract_id);
    if (got && (got.missing || !got.items.length)) return `${c.sheet!.number} has ${got.items.length ? "lines that aren't in the price book any more" : "no quantities"}. Open it on the Proposals tab and check its lines.`;
    return got && (await goBySheet(c.release!, c.sheet!)) ? `PO ${c.number} has the lines of ${c.sheet!.number} as they are now` : null;
  });
  const openFile = async (f: PoFile) => {
    const w = window.open("", "_blank");
    const { data: d, error } = await sb().storage.from("docs").createSignedUrl(f.path, 3600);
    if (error || !d) { w?.close(); flash(`Couldn't open that file. ${SIGNAL}`); return; }
    if (w) w.location.href = d.signedUrl; else window.location.href = d.signedUrl;
  };

  // ---------- the buttons a PO has where it stands ----------
  const btn = (c: PoCard, what: string, label: string, f: () => void, main = false) => (
    <button type="button" className={`btn ${main ? "btn-primary" : "btn-ghost"}${at(c, what) ? " btn-busy" : ""}`} aria-busy={at(c, what) || undefined} disabled={!!busy || moved} onClick={f}>{label}</button>
  );
  const buttons = (c: PoCard, opened = false): { main: React.ReactNode; second: React.ReactNode; menu: ActionItem[] } => {
    const paper = (main = false) => btn(c, "paper", "⬇ Work order", () => workOrder(c), main);
    if (c.stage === "waiting") {
      const s = c.sheet!;
      if (c.down) return { main: btn(c, "back", "Bring back", () => void setStatus(c, "draft", `${s.number} is waiting for its PO again`)), second: null, menu: [{ glyph: "📋", label: "Open the proposal", href: `/proposals?sheet=${s.id}` }] };
      return {
        main: btn(c, "number", "Enter PO number", () => askNumber(c), true), second: paper(),
        menu: [
          { glyph: "📋", label: "Open the proposal", href: `/proposals?sheet=${s.id}` },
          { glyph: "✕", label: "NYCHA said no", destructive: true, onSelect: () => void setStatus(c, "declined", `${s.number} is under Turned down`) },
        ],
      };
    }
    const id = c.release!.id, sosForm = `/releases?release=${id}&sos=1`;
    const to = (href: string): Pick<ActionItem, "href" | "onSelect"> => (opened ? { onSelect: () => leave(c, href) } : { href });
    const sos: ActionItem = { glyph: "📄", label: "SOS form", ...to(sosForm) };
    const onSchedule: ActionItem = { glyph: "📅", label: c.day && c.day >= today ? "See it on the schedule" : "Put it on the schedule", ...to(`/schedule?day=${c.day && c.day >= today ? c.day : nextWorkDay(today)}&release=${id}`) };
    const signed: ActionItem = { glyph: "✍️", label: c.signed ? "Add another signed copy" : "Add the signed copy", onSelect: () => addSigned(c) };
    const release: ActionItem = { glyph: "📄", label: "Open on Releases", ...to(`/releases?release=${id}`) };
    // nothing says what the work is: that comes before its paper
    const write = !c.work && !c.words.items.length && !opened, blank: ActionItem = { glyph: "⬇", label: "Work order", title: "To fill in by hand", hidden: !write, onSelect: () => workOrder(c) };
    if (c.stage === "todo") return { main: write ? btn(c, "write", "Write the work", () => show(c.key, true), true) : paper(true), second: btn(c, "done", "✓ Done", () => markDone(c)), menu: [blank, onSchedule, signed, { ...sos, glyph: "🧾" }, release] };
    // done: its Statement of Services goes to NYCHA, and then the money is waited for
    // (finished before this tab: its SOS went out the old way, if it did, and what is left is the money)
    const made = !!c.words.sos, early = !made && !c.sosDue, back: ActionItem = { glyph: "↺", label: "Not done yet", onSelect: () => void notDone(c) };
    if (c.stage === "done") return {
      main: made || early ? btn(c, "paid", "✓ Paid", () => void markPaid(c), true) : moved ? btn(c, "form", "SOS form", () => {}, true)
        : <Link href={sosForm} className="btn btn-primary" onClick={(e) => { if (opened && typed.current.has(c.key)) { e.preventDefault(); leave(c, sosForm); } }}>SOS form</Link>, second: paper(),
      menu: made ? [signed, { ...sos, glyph: "🧾" }, { glyph: "↺", label: "SOS not made yet", onSelect: () => void markSos(c, "") }, back, onSchedule, release]
        : [signed, { ...sos, glyph: "🧾", hidden: !early }, { glyph: "✓", label: "SOS made already", onSelect: () => void markSos(c, today) }, { glyph: "✓", label: "Paid", hidden: early, onSelect: () => void markPaid(c) }, back, onSchedule, release],
    };
    return { main: null, second: paper(), menu: [{ glyph: "↺", label: "Not paid yet", onSelect: () => void notPaid(c) }, release] };
  };

  // ---------- the screen ----------
  const title = "NYCHA POs";
  const skeleton = (
    <div className="grid grid-cols-1 gap-2.5" role="status" aria-busy="true" aria-label="Loading">
      {[0, 1, 2].map((i) => (
        <div key={i} className="card card-pad">
          <div className="flex justify-between"><div className="skeleton h-3 w-28" /><div className="skeleton h-3 w-24" /></div>
          <div className="skeleton mt-2.5 h-4 w-3/4" /><div className="skeleton mt-2 h-3 w-1/2" />
          <div className="mt-3 flex gap-2"><div className="skeleton h-11 flex-1" /><div className="skeleton h-11 flex-1" /></div>
        </div>
      ))}
    </div>
  );
  if (!role) return <div><PageHeader title={title} />{skeleton}</div>;
  if (!canUse) return <div><PageHeader title={title} /><div className="text-[13px] text-inksoft">NYCHA POs are kept by the office.</div></div>;

  const chip = (words: string, tone = "border-rule text-inksoft") => <span key={words} className={`chip-outline ${tone}`}>{words}</span>;
  const sosWords = (c: PoCard) => {
    const n = daysSince(c.words.sos, today);
    return chip(n < 1 ? "SOS made today" : n === 1 ? "SOS made yesterday" : `SOS made ${n} days ago`, n >= 30 ? "border-alert text-alert" : "border-work text-work");
  };
  const chips = (c: PoCard) => [
    typed.current.has(c.key) && c.key !== openKey && c.stage !== "paid" ? chip("⚠ Not saved yet", "border-alert text-alert") : null,
    c.down ? chip("Turned down") : null,
    search && !c.down ? chip(STAGE_WORDS[c.stage], c.stage === "done" || c.stage === "paid" ? "border-ok text-ok" : "border-work text-work") : null,
    c.stage === "waiting" && !c.down && dayOf(c.at) ? chip(madeWords(dayOf(c.at), today)) : null,
    c.stage === "waiting" && c.numberKnown ? chip("PO not uploaded", "border-work text-work") : null,
    c.stage === "todo" ? chip(c.day && c.day >= today ? `Crew ${shortDay(c.day, today)}` : c.day ? `Last crew ${shortDay(c.day, today)}` : data?.noDays ? "Schedule not read" : "Not scheduled", c.day && c.day >= today ? "border-work text-work" : undefined) : null,
    c.stage === "done" ? chip(doneWords(c.release!.date_completed)) : null,
    c.stage === "done" && c.words.sos ? sosWords(c) : c.sosDue ? chip("No SOS yet", "border-work text-work") : null,
    c.was ? chip(`PO ${c.was} was canceled`, "border-alert text-alert") : null,
    c.like ? chip(`Looks like PO ${c.like}, paid`) : null,
    c.maybe.length ? chip("Which proposal?", "border-work text-work") : null,
    c.stage === "paid" && c.release!.paid_date ? chip(`Paid ${prettyDate(c.release!.paid_date)}`) : null,
    c.signed ? chip("✓ Signed", "border-ok text-ok") : null,
    c.differs ? chip("⚠ Proposal and PO differ", "border-alert text-alert") : null,
    c.release && c.sheet ? chip(c.tie === "looks" ? `${c.sheet.number}?` : c.sheet.number) : null,
  ];
  const cardOf = (c: PoCard, i: number) => {
    const b = buttons(c);
    return (
      <div key={c.key} data-po={c.key} className="card anim-up" style={stagger(i)}>
        <button type="button" className="row-btn p-3.5 pb-2.5" onClick={() => { if (!moved) show(c.key); }}>
          <span className="flex items-baseline justify-between gap-3 text-[13px]">
            <span className="shrink-0 font-mono font-semibold">{c.number || c.sheet?.number}</span>
            <span className="min-w-0 truncate font-semibold">{c.place || "No development"}</span>
          </span>
          {(c.work || c.stage === "todo" || c.stage === "waiting") && <span className={`mt-1 line-clamp-3 text-[15px] leading-snug ${c.work ? "font-semibold" : "text-inksoft"}`} data-work>{noPrices(c.work) || "Nothing written about the work yet"}</span>}
          {c.address && c.address !== c.place && <span className="mt-0.5 block truncate text-[12px] text-inksoft">{c.address}</span>}
          <span className="mt-1.5 flex flex-wrap gap-1.5">{chips(c)}</span>
        </button>
        <div className="flex items-center gap-2 px-3.5 pb-3">
          <div className="flex min-w-0 flex-1 gap-2 sm:flex-none [&>*]:min-w-0 [&>*]:flex-1 [&>*]:whitespace-nowrap [&>*]:px-2 [&>*]:text-[13px] sm:[&>*]:px-4">{b.main}{b.second}</div>
          <RowActions items={b.menu} />
        </div>
      </div>
    );
  };
  const openButtons = open ? buttons(open, true) : null;
  const askCard = ask?.card;

  return (
    <div>
      {!!busy && <div className="busy-bar" aria-busy="true" aria-label="Working" />}
      <PageHeader title={title} sub="Every release is a PO. Proposals wait here until theirs comes."
        primary={<button type="button" className={`btn btn-primary${busy === "upload" ? " btn-busy" : ""}`} aria-busy={busy === "upload" || undefined} disabled={!!busy} onClick={() => upRef.current?.click()}>⬆ Upload NYCHA PO</button>} />
      <input ref={upRef} type="file" accept="application/pdf,.pdf" multiple className="hidden" tabIndex={-1} aria-hidden onChange={uploaded} />
      <input ref={signRef} type="file" accept="image/*,application/pdf,.pdf" multiple className="hidden" tabIndex={-1} aria-hidden onChange={signedPicked} />

      <div className="seg mb-3 flex w-full sm:w-auto sm:max-w-md" role="tablist" aria-label="Where the POs stand">
        {TABS.map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={!search && tab === k} className="seg-item flex-1 !px-1.5" onClick={() => { setTab(k); setQ(""); }}>
            {l}{k !== "paid" && data ? <span className="ml-1 font-mono text-[11px] font-normal">{count(k)}</span> : null}
          </button>
        ))}
      </div>
      <div className="mb-3 grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2 sm:grid-cols-2">
        <ContractPicker contracts={(data?.contracts || []) as Contract[]} value={contract} onChange={setContract} extra={[{ id: "", label: "All contracts" }]} />
        <input type="search" enterKeyHint="search" autoComplete="off" aria-label="Search the POs" className="field" placeholder="Search the POs" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {!data ? (trouble ? (
        <div className="empty">Couldn&apos;t load the POs. {SIGNAL}<div className="mt-2"><button type="button" className="btn btn-ghost btn-sm" onClick={() => { setTrouble(false); void load(); }}>Try again</button></div></div>
      ) : skeleton) : (
        <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
          {shown.slice(0, limit).map(cardOf)}
        </div>
      )}
      {data && shown.length === 0 && !downs.length && !(wantsPaid && (paidBusy || paid?.key !== paidKey)) && (
        <div className="empty">{search ? `Nothing matches “${search}”.` : old.length ? `${EMPTY[tab].split(". ")[0].replace(/\.$/, "")}. There are ${old.length} older ones.` : EMPTY[tab]}</div>
      )}
      {data && wantsPaid && (paidBusy || paid?.key !== paidKey) && <div className="py-3 text-center text-[13px] text-inksoft" role="status">{search ? "Looking in the paid ones too" : "Loading"}</div>}
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        {shown.length > limit && <button type="button" className="btn btn-ghost" onClick={() => setLimit(limit + MORE)}>Show {Math.min(MORE, shown.length - limit)} more</button>}
        {data && !older && old.length > 0 && shown.length <= limit && <button type="button" className="btn btn-ghost" onClick={() => setOlder(true)}>Show older ({old.length})</button>}
        {downs.length > 0 && !turned && <button type="button" className="btn btn-ghost" onClick={() => setTurned(true)}>Turned down ({downs.length})</button>}
        {data && !search && tab === "todo" && <button type="button" className={`btn btn-ghost${busy === "blank" ? " btn-busy" : ""}`} disabled={!!busy} onClick={() => void blankPaper()}>⬇ Blank work order</button>}
        {wantsPaid && paid?.key === paidKey && paid.more && shown.length <= limit && <button type="button" className={`btn btn-ghost${paidBusy ? " btn-busy" : ""}`} disabled={paidBusy} onClick={() => { setLimit(limit + MORE); void readPaid(false, true); }}>Show more paid</button>}
      </div>

      {open && openButtons && (
        <NychaPoSheet key={open.key} card={open} today={today} round={round} readOnly={!!open.release?.received} write={toWrite}
          sheets={(data?.sheets || []).filter((s) => s.contract_id === open.contract?.id && (s.id === open.sheet?.id || !(s.release_number || "").trim()))}
          days={(data?.days || []).filter((d) => d.release_id === open.release?.id)}
          typed={typed.current.get(open.key) || {}} line={line} flush={flush} onType={onType(open.key)} save={boxOf(open)}
          onPick={pick(open)} onTie={yesTie(open)} onNycha={nychaLines(open)} onSheet={sheetLines(open)} onLeave={(href) => leave(open, href)} onOpenFile={(f) => void openFile(f)} onClose={closeSheet(open)}
          primary={openButtons.main || openButtons.second} secondary={openButtons.main ? openButtons.second : undefined} menu={openButtons.menu} />
      )}
      {ask && askCard && (
        <Modal title="Enter PO number" onClose={() => { if (busy !== "number") setAsk(null); }}
          primary={<button type="button" className={`btn btn-primary${busy === "number" ? " btn-busy" : ""}`} aria-busy={busy === "number" || undefined} disabled={!!busy || !ask.value.trim()} onClick={enterNumber}>{ask.here ? "Yes, that's it" : "Make the PO"}</button>}
          secondary={<button type="button" className="btn btn-ghost" disabled={busy === "number"} onClick={() => (ask.here ? setAsk({ ...ask, here: null }) : setAsk(null))}>{ask.here ? "No, change it" : "Cancel"}</button>}>
          <div className="mb-3 text-sm text-inksoft">{[askCard.sheet?.number, askCard.place, noPrices(askCard.work)].filter(Boolean).join(" · ")}</div>
          <form onSubmit={(e) => { e.preventDefault(); enterNumber(); }}>
            <label className="section-label mb-1" htmlFor="po-number">NYCHA&apos;s PO or release number</label>
            <input id="po-number" className="field font-mono" autoFocus autoComplete="off" enterKeyHint="done" placeholder={`${poNumberOf(askCard.contract?.number, "")}-494`} value={ask.value} onChange={(e) => setAsk({ ...ask, value: e.target.value, why: "", here: null })} />
          </form>
          {ask.why && <div className="notice-alert mt-2" role="alert">{ask.why}</div>}
          {ask.here ? (
            <div className="notice-work mt-2" role="status" data-here>
              PO {ask.here.po} is here already{ask.here.paid ? ", and paid" : ask.here.canceled ? ", but canceled" : ""}: <b>{[ask.here.place || "no development", ask.here.work].filter(Boolean).join(", ")}</b>{ask.here.from ? `, from proposal ${ask.here.from}. Is it from this one instead?${ask.here.back ? ` ${ask.here.from} goes back to waiting.` : ""}${ask.here.swap ? " This one's lines go on the PO." : ""}` : ". Is this proposal for it?"}{ask.here.canceled ? " A yes brings it back." : ""}{ask.here.own ? " The PO's own lines stay on it." : ""}
            </div>
          ) : <div className="mt-2 text-[12px] text-inksoft">The PO is made from this proposal&apos;s lines, with its work order. When NYCHA&apos;s PDF comes, upload it and the PO takes NYCHA&apos;s own lines.</div>}
        </Modal>
      )}
      {dayAsk && (
        <Modal title="What day was it finished?" onClose={() => setDayAsk(null)}
          primary={<button type="button" className="btn btn-primary" disabled={!!busy || !dayAsk.day || dayAsk.day > today} onClick={() => doneOn(dayAsk.day)}>Save</button>}
          secondary={<button type="button" className="btn btn-ghost" onClick={() => setDayAsk(null)}>Cancel</button>}>
          <div className="mb-3 text-sm text-inksoft">{[poName(dayAsk.card), dayAsk.card.place].filter(Boolean).join(" · ")}. {dayAsk.card.day > today ? `A crew is on the schedule for it ${shortDay(dayAsk.card.day, today)}, and none before that.` : data?.noDays ? "The crew's days couldn't be read." : "No crew day is on the schedule for it."} The SOS prints this day.</div>
          <div className="mb-3 flex gap-2">
            <button type="button" className="btn flex-1" disabled={!!busy} onClick={() => doneOn(today)}>Today</button>
            <button type="button" className="btn flex-1" disabled={!!busy} onClick={() => doneOn(addDays(today, -1))}>Yesterday</button>
          </div>
          <label className="section-label mb-1" htmlFor="done-day">Another day</label>
          <input id="done-day" type="date" max={today} className="field min-w-0 font-mono" value={dayAsk.day} onChange={(e) => setDayAsk({ ...dayAsk, day: e.target.value })} />
        </Modal>
      )}
      {results && (
        <Modal title={`${results.length} POs and files`} onClose={() => setResults(null)} primary={<button type="button" className="btn btn-primary" onClick={() => setResults(null)}>OK</button>}>
          <div className="divide-y divide-rulesoft">
            {results.map(({ file, out }, i) => (
              <div key={i} className="py-2.5 text-[13px]" data-result={out.kind}>
                {"po" in out
                  ? <button type="button" className="btn-link font-mono font-semibold" onClick={() => { setResults(null); void openPo(out.id); }}>PO {out.po}</button>
                  : <span className="font-semibold">{file}</span>}
                {"place" in out && out.place && <span className="ml-1.5">{out.place}</span>}
                {"work" in out && out.work && <div className="font-semibold">{out.work}</div>}
                <div className={out.kind === "error" ? "text-alert" : "text-inksoft"}>{outWords(out)}</div>
                {(out.kind === "made" || out.kind === "updated") && !!cards.find((c) => c.key === out.id)?.maybe.length && <div className="text-work">Open it to say which proposal it is from.</div>}
              </div>
            ))}
          </div>
        </Modal>
      )}
      {signAsk && (
        <Modal title="Signed copy" onClose={() => setSignAsk(null)}
          primary={<button type="button" className="btn btn-primary" onClick={() => { setSignAsk(null); signRef.current?.click(); }}>Choose a file</button>}
          secondary={<button type="button" className="btn btn-ghost" onClick={() => setSignAsk(null)}>Cancel</button>}>
          <div className="mb-2 text-sm">Did the crew text it? Tap it if it is one of the photos on {poName(signAsk.card)}.</div>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {signAsk.photos.map((p) => (
              <button key={p.path} type="button" className="block overflow-hidden rounded-sm border border-rule" aria-label={`Use ${p.name}`} onClick={() => signedPhoto(signAsk.card, p)}>
                {signAsk.urls[p.path]
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={signAsk.urls[p.path]} alt="" className="h-28 w-full object-cover" />
                  : <span className="skeleton block h-28 w-full" />}
              </button>
            ))}
          </div>
        </Modal>
      )}
      <Toast msg={msg} progress={progress} action={action} onDismiss={dismiss} />
    </div>
  );
}
