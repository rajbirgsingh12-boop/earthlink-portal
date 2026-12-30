"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { prettyDate } from "@/lib/docs";
import { isMediaName } from "@/lib/media";
import { sb } from "@/lib/supabase";
import type { BoxKey, Typed, Typing } from "@/lib/nychaBoxes";
import { billsTheSame, sheetItems, type Item as Line } from "@/lib/nychaPoAuto";
import { atOffice, isDollars, isoOf, noPrices, sameMoney, sheetWhere, sheetWork, signedCopies, type PoCard, type PoDay, type PoFile, type PoSheet } from "@/lib/nychaPo";
import type { ActionItem } from "./ActionMenu";
import Disclosure from "./Disclosure";
import Modal from "./Modal";

// One NYCHA PO, opened: what the work is, what was delivered, where, the PO's
// own lines, the proposal it came from, the crew's days and its papers. Every
// box saves itself when it is left, when a button is tapped, and when the sheet
// goes away, whichever way it goes. A box the signal kept from saving keeps
// what was typed (the page holds it, and the phone), so opening the PO again
// shows it and tries again. A proposal still waiting for its PO opens here too,
// to be read: it is written on the Proposals tab. No prices here, on a line or
// anywhere else: the office asked for the work alone.
// what a box said when the PO was opened, and what it was saved as since
export type Changed = Partial<Record<BoxKey, { was: string; now: string }>>;

const day = (iso: string) => (iso ? prettyDate(iso) : "");
const weekday = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

export default function NychaPoSheet({ card, sheets, days, today, round, typed, line, flush, readOnly, write = false, save, onType, onPick, onTie, onNycha, onSheet, onLeave, onOpenFile, onClose, primary, secondary, menu }: {
  card: PoCard;
  sheets: PoSheet[];                 // the proposals on this contract it could have come from
  days: PoDay[];                     // the crew's days on it
  today: string;
  round: number;                     // goes up when its lines may be other ones now
  typed: Typed;                      // what was typed before and hasn't saved
  line: React.MutableRefObject<Promise<unknown>>;      // the saves, one after another: every button waits for them
  flush: React.MutableRefObject<(() => void) | null>;  // save what is in the boxes: a button was tapped
  readOnly: boolean;                 // a paid PO: settled
  write?: boolean;                   // opened to write the work: straight into that box
  // was: what the box said before it was typed in. Not saved because somebody else changed it since: what they put
  save: (k: BoxKey, v: string, was: string) => Promise<boolean | { theirs: string }>;
  onType: (k: BoxKey, t: Typing | null) => void;
  onPick: (sheetId: string, bare: boolean) => void; // another proposal, or "" for none (bare: the PO has no lines)
  onTie: () => void;                 // "that's the one", of a proposal that only looks like it
  onNycha: () => void;               // the PO's own lines on the invoice instead of the proposal's
  onSheet: () => void;               // the PO was made from the proposal and one of them changed since: its lines as they are now
  onLeave: (href: string) => void;   // to another page, once the boxes are saved
  onOpenFile: (f: PoFile) => void;
  onClose: (saves: Promise<Changed>) => void; // closes at once; the last saves finish behind it, and say what they wrote over
  primary?: React.ReactNode;
  secondary?: React.ReactNode;
  menu?: ActionItem[];
}) {
  const r = card.release, s = card.sheet;
  const base = useMemo((): Record<BoxKey, string> => ({
    work: card.workFrom === "lines" ? "" : card.work, items: card.words.items.join("\n"), address: card.address, ticket: (r?.ticket || "").trim(), done: isoOf(r?.date_completed), notes: card.words.rest,
  }), [card, r]);
  // what is typed and not saved yet, each with what its box said when the typing
  // began. In a ref, so a save that starts in the same tap finds the last letter
  const draft = useRef<Typed>(readOnly ? {} : { ...typed });
  const [, redraw] = useState(0);
  const said = useRef(base); said.current = base;
  const [saving, setSaving] = useState<BoxKey | "">("");
  const [clash, setClash] = useState<Partial<Record<BoxKey, string>>>({}); // what somebody else put in a box meanwhile
  const changed = useRef<Changed>({});
  const set = (k: BoxKey, t: Typing | null) => { if (t) draft.current[k] = t; else delete draft.current[k]; onType(k, t); redraw((n) => n + 1); };
  const type = (k: BoxKey, v: string) => set(k, { v, was: draft.current[k]?.was ?? said.current[k] });
  const value = (k: BoxKey) => draft.current[k]?.v ?? base[k];
  const calm = (k: BoxKey) => setClash(({ [k]: _gone, ...rest }) => { void _gone; return rest; });
  // one save at a time, in the order they were typed: several boxes share the PO's notes
  const put = (k: BoxKey) => {
    if (readOnly || !draft.current[k]) return;
    line.current = line.current.catch(() => null).then(async () => {
      const t = draft.current[k]; // (as it is when its turn comes)
      if (!t) return;
      if (t.v.trim() === said.current[k].trim() || t.v.trim() === t.was.trim()) { set(k, null); calm(k); return; }
      setSaving(k);
      const got = await save(k, t.v, t.was).catch(() => false as const);
      setSaving("");
      if (got === true) {
        changed.current[k] = { was: changed.current[k]?.was ?? t.was, now: t.v };
        const on = draft.current[k]; // (typed on since: that stays, and saves with the next leave)
        set(k, on && on.v !== t.v ? { v: on.v, was: t.v } : null);
        calm(k);
      } else if (got) setClash((c) => ({ ...c, [k]: got.theirs }));
    });
  };
  const all = useRef(() => {}); all.current = () => { for (const k of Object.keys(draft.current) as BoxKey[]) put(k); };
  const shut = useRef(false); // closed: the page waits for its last saves and says what they wrote over
  useEffect(() => {
    const go = () => all.current(), hidden = () => { if (document.visibilityState === "hidden") go(); };
    flush.current = go;
    go(); // (typed before and not saved: tried again)
    window.addEventListener("pagehide", go); document.addEventListener("visibilitychange", hidden);
    return () => { window.removeEventListener("pagehide", go); document.removeEventListener("visibilitychange", hidden); if (flush.current === go) flush.current = null; if (!shut.current) go(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => { shut.current = true; all.current(); onClose(line.current.then(() => changed.current)); };
  // a link out of the sheet: with something unsaved it waits
  const out = (href: string) => (e: React.MouseEvent) => { if (Object.keys(draft.current).length) { e.preventDefault(); onLeave(href); } };

  // the PO's lines; for a proposal, what it bills off the price book
  const [lines, setLines] = useState<Line[] | null | "bad">(null);
  const rid = r?.id || "", sid = r ? "" : s?.id || "", cid = card.contract?.id || "";
  // a proposal that carries the number is what the invoice goes by, at today's
  // price book: said when that isn't this PO's own lines and total
  const [other, setOther] = useState(false);
  const carries = card.tie === "number" && r && !r.received && s ? s.id : "";
  useEffect(() => {
    let on = true;
    setOther(false);
    if (carries && Array.isArray(lines)) void billsTheSame(r!, s!, lines).then((same) => { if (on) setOther(same === false); }).catch(() => null);
    return () => { on = false; };
  }, [carries, lines, card.amount]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let on = true;
    void (async () => {
      if (rid) {
        const { data, error } = await sb().from("release_items").select("line,code,description,qty,uom,unit_price,amount").eq("release_id", rid).order("line");
        if (on) setLines(error ? "bad" : ((data || []) as Line[]));
      } else if (sid && cid) {
        const got = await sheetItems(sid, cid);
        if (on) setLines(got ? got.items : "bad");
      }
    })().catch(() => { if (on) setLines("bad"); });
    return () => { on = false; };
  }, [rid, sid, cid, round, card.amount, card.words.ordered]);

  const bare = !!r && Array.isArray(lines) && !lines.length;
  const files = (r?.attachments || []).filter((a) => a && !isMediaName(a.name));
  const signed = r ? signedCopies(r) : [];
  const papers = [...signed.filter((a) => isMediaName(a.name)), ...files];
  const crewDays = useMemo(() => {
    const by = new Map<string, Set<string>>();
    for (const d of days) by.set(d.day, (by.get(d.day) || new Set<string>()).add(d.employee_id || Math.random().toString()));
    return Array.from(by, ([d, who]) => ({ d, n: who.size })).sort((a, b) => b.d.localeCompare(a.d));
  }, [days]);
  // the likeliest first: the same total, then the newest
  const picks = useMemo(() => [...sheets].sort((a, b) => Number(sameMoney(b.total, card.amount)) - Number(sameMoney(a.total, card.amount)) || String(b.created_at || "").localeCompare(String(a.created_at || ""))), [sheets, card.amount]);

  const office = !!r && !readOnly && atOffice(r) && value("address").trim() === base.address.trim();

  const label = (id: string, words: string, k: BoxKey) => (
    <div className="mb-1 flex items-baseline justify-between gap-2">
      <label htmlFor={id} className="section-label">{words}</label>
      {(saving === k || value(k) !== base[k]) && <span className="text-[11px] text-inksoft">{saving === k ? "Saving" : "Not saved yet"}</span>}
    </div>
  );
  // somebody else wrote in it since: whose words stay is asked, never decided
  const theirs = (k: BoxKey) => clash[k] !== undefined && !!draft.current[k] && (
    <div className="notice-work mt-1.5" role="alert" data-clash={k}>
      <div className="whitespace-pre-wrap break-words">This was changed since: “{k === "done" ? day(clash[k]!) : clash[k]}”</div>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className="btn btn-sm" onClick={() => { set(k, null); calm(k); }}>Keep that</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => { set(k, { v: value(k), was: clash[k]! }); calm(k); put(k); }}>Use mine</button>
      </div>
    </div>
  );
  const box = (k: BoxKey) => ({ value: value(k), disabled: readOnly, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => type(k, e.target.value), onBlur: () => put(k) });
  const facts = [card.contract?.name && card.contract.name !== card.contract.number ? card.contract.name : "", card.words.ordered && `Ordered ${day(card.words.ordered)}`, !r && s?.created_at && `Made ${day(isoOf(s.created_at))}`, !r && s?.nycha_staff && `For ${s.nycha_staff}`].filter(Boolean).join(" · ");
  // where the proposal says the work is, when the PO says somewhere else
  const at = s && card.tie !== "looks" && (s.address || "").trim() ? sheetWhere(s) : "", proposed = at && !readOnly && at !== value("address").trim() ? at : "";
  // an invoice adds up the lines, whatever the PO's amount says
  const off = !!r && Array.isArray(lines) && lines.length > 0 && !carries && card.amount > 0 && !sameMoney(lines.reduce((t, l) => t + (Number(l.qty) * Number(l.unit_price) || Number(l.amount) || 0), 0), card.amount);
  // a proposal in the list to pick from: what it is and where, and whether it is the same job by its total
  const named = (p: PoSheet) => [p.development, sheetWhere(p), sheetWork(p), sameMoney(p.total, card.amount) && "same total as this PO", p.created_at && day(isoOf(p.created_at))].filter(Boolean).join(" · ");

  return (
    <Modal wide still title={card.number ? `PO ${card.number}` : s?.number || "Proposal"} onClose={close} primary={primary} secondary={secondary} menu={menu}>
      <div className="text-base font-semibold">{card.place || "No development"}</div>
      {facts && <div className="text-[12px] text-inksoft">{facts}</div>}
      {card.words.person && <div className="break-words text-[12px] text-inksoft">For {card.words.person}</div>}

      {(card.differs || other) && s && (card.ours ? !off && (
        <div className="notice-alert mt-3" data-differs>
          <div>⚠ This PO was made from proposal {s.number}, and the two don&apos;t match any more.</div>
          {!readOnly && <button type="button" className="btn btn-ghost btn-sm mt-2" onClick={onSheet}>Use the proposal&apos;s lines</button>}
        </div>
      ) : (
        <div className="notice-alert mt-3" data-differs>
          <div>⚠ The invoice and the SOS go by proposal {s.number}, and it doesn&apos;t match this PO.{bare ? " The PO has no lines of its own yet. Upload NYCHA's PDF and they go in." : ""}</div>
          {!readOnly && !bare && Array.isArray(lines) && <button type="button" className="btn btn-ghost btn-sm mt-2" onClick={onNycha}>Use the PO&apos;s lines</button>}
        </div>
      ))}
      {card.tie === "looks" && s && !readOnly && (
        <div className="notice-work mt-3" data-looks>
          <div>This looks like proposal {s.number}: same contract, same total{sheetWork(s) ? `, ${sheetWork(s)}` : ""}. Is that the one?</div>
          <div className="mt-2 flex gap-2">
            <button type="button" className="btn btn-sm" onClick={onTie}>Yes</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onPick("", bare)}>No</button>
          </div>
        </div>
      )}

      {r && !readOnly && card.maybe.length > 0 && (
        <div className="notice-work mt-3" data-maybe>
          <div className="font-semibold">Which proposal is this PO from?</div>
          <div className="mt-2 grid grid-cols-1 gap-1.5">
            {card.maybe.slice(0, 4).map((p) => (
              <button key={p.id} type="button" className="row-btn rounded-sm border border-rule bg-white px-3 py-2.5 text-[13px] hover:border-work" onClick={() => onPick(p.id, bare)}>
                <span className="block font-mono font-semibold">{p.number}</span>
                <span className="block">{named(p)}</span>
              </button>
            ))}
            <button type="button" className="btn btn-ghost btn-sm justify-self-start" onClick={() => onPick("", bare)}>{card.maybe.length > 1 ? "None of these" : "Not this one"}</button>
          </div>
        </div>
      )}
      {r ? (
        <div className="mt-3 grid grid-cols-1 gap-3">
          <div>
            {label("po-work", "The work", "work")}
            <textarea id="po-work" rows={3} className="field" placeholder="What the work is, in plain words" autoFocus={write} {...box("work")} />
            {theirs("work")}
            {card.workFrom === "lines" && <div className="mt-1 text-[12px] text-inksoft">The PO&apos;s own lines: {card.work}</div>}
          </div>
          <div>
            {label("po-items", "Items delivered or installed", "items")}
            <textarea id="po-items" rows={3} className="field" placeholder={"2 Water Station\n2 Hose"} {...box("items")} />
            <div className="mt-1 text-[12px] text-inksoft">One to a line, the number first. Left empty, the work order lists the PO&apos;s own items.</div>
          </div>
          <div>
            {label("po-address", "Address", "address")}
            <input id="po-address" className="field" autoComplete="off" placeholder="Building, apartment" {...box("address")} />
            {theirs("address")}
            {!!proposed && <button type="button" className="btn btn-ghost btn-sm mt-1.5 max-w-full" onClick={() => { type("address", proposed); put("address"); }}><span className="truncate">Use the proposal&apos;s: {proposed}</span></button>}
            {office ? <div className="mt-1 text-[12px] text-work">That is the development&apos;s office, off NYCHA&apos;s PDF. Put the building and apartment. Until then the work order leaves it blank.</div>
              : !!card.words.shipTo && card.words.shipTo !== value("address").trim() && <div className="mt-1 text-[12px] text-inksoft">NYCHA&apos;s ship to: {card.words.shipTo}</div>}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              {label("po-ticket", "NYCHA work order #", "ticket")}
              <input id="po-ticket" className="field font-mono" autoComplete="off" {...box("ticket")} />
              {theirs("ticket")}
            </div>
            <div>
              {label("po-done", "Date completed", "done")}
              {/* a picked day saves at once: a date box on a phone is often never "left" */}
              <input id="po-done" type="date" className="field min-w-0 font-mono" disabled={readOnly} value={value("done")} onChange={(e) => { type("done", e.target.value); put("done"); }} />
              {theirs("done")}
              {!!r.date_completed && !base.done && <div className="mt-1 text-[12px] text-inksoft">Written as {r.date_completed}</div>}
            </div>
          </div>
          <div>
            {label("po-notes", "Notes", "notes")}
            <textarea id="po-notes" rows={2} className="field" placeholder="For the office. Not printed." {...box("notes")} />
          </div>
        </div>
      ) : s && (
        <div className="mt-3 grid grid-cols-1 gap-3">
          <div><div className="section-label mb-1">The work</div><div className={`text-[15px] ${sheetWork(s) ? "font-semibold" : "text-inksoft"}`}>{sheetWork(s) || "Nothing written on the proposal yet"}</div></div>
          {sheetWhere(s) && <div><div className="section-label mb-1">Address</div><div className="text-sm">{sheetWhere(s)}</div></div>}
          <Link href={`/proposals?sheet=${s.id}`} className="btn btn-ghost btn-sm justify-self-start">Open the proposal</Link>
        </div>
      )}

      {off && !readOnly && <div className="notice-alert mt-3" data-off>⚠ The lines on this PO don&apos;t add up to its total, and the invoice goes by the lines. Upload NYCHA&apos;s PDF again, or fix them with Line items on the Releases tab.</div>}
      <div className="mt-3 divide-y divide-rulesoft border-t border-rulesoft">
        <Disclosure label={r ? "Lines on the PO" : "Lines"} count={Array.isArray(lines) ? lines.length : undefined} defaultOpen={!r}>
          {lines === null ? <div className="pb-3 text-[13px] text-inksoft">Loading</div>
            : lines === "bad" ? <div className="pb-3 text-[13px] text-inksoft">Couldn&apos;t read the lines. Check your signal and open it again.</div>
              : lines.length === 0 ? <div className="pb-3 text-[13px] text-inksoft">No lines yet.{r ? " Upload the PO's PDF and they go in." : ""}</div>
                : (
                  <div className="divide-y divide-rulesoft pb-2">
                    {lines.map((l, i) => (
                      <div key={`${l.code}${i}`} className="py-2 text-[13px]">
                        {noPrices(l.description || "") || l.code}
                        {/* (how many of a line in dollars is money too) */}
                        <span className="block font-mono text-[11px] text-inksoft">{[l.code, !isDollars(l.uom) && `${l.qty} ${l.uom}`].filter(Boolean).join(" · ")}</span>
                      </div>
                    ))}
                  </div>
                )}
        </Disclosure>
        {r && (
          <Disclosure label="Proposal" sublabel={s && card.tie !== "looks" ? s.number : "None"}>
            <div className="grid grid-cols-1 gap-2 pb-3">
              {s && card.tie !== "looks" && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                  <span className="min-w-0">{[s.development, sheetWhere(s), sheetWork(s)].filter(Boolean).join(" · ")}</span>
                  <Link href={`/proposals?sheet=${s.id}`} className="btn btn-ghost btn-sm" onClick={out(`/proposals?sheet=${s.id}`)}>Open it</Link>
                </div>
              )}
              {!readOnly && (
                <div>
                  <label htmlFor="po-proposal" className="section-label mb-1">Which proposal is it from</label>
                  <select id="po-proposal" className="field" value={s && card.tie !== "looks" ? s.id : ""} onChange={(e) => onPick(e.target.value, bare)}>
                    <option value="">None</option>
                    {picks.map((p) => <option key={p.id} value={p.id}>{[p.number, named(p)].filter(Boolean).join(" · ")}</option>)}
                  </select>
                </div>
              )}
            </div>
          </Disclosure>
        )}
        {r && crewDays.length > 0 && (
          <Disclosure label="Crew days" count={crewDays.length}>
            <div className="flex flex-wrap gap-2 pb-3">
              {crewDays.map(({ d, n }) => <Link key={d} href={`/schedule?day=${d}&release=${r.id}`} className="btn btn-ghost btn-sm" onClick={out(`/schedule?day=${d}&release=${r.id}`)}>{weekday(d)}{d === today ? " (today)" : ""} · {n}</Link>)}
            </div>
          </Disclosure>
        )}
        {r && (
          <Disclosure label="Papers" count={papers.length} defaultOpen={papers.length > 0}>
            <div className="grid grid-cols-1 gap-1.5 pb-2">
              {papers.map((a) => <button key={a.path} type="button" className="row-btn rounded-sm border border-rulesoft px-3 py-2.5 text-[13px] hover:border-work" onClick={() => onOpenFile(a)}>{signed.includes(a) ? "✓ " : ""}{a.name}</button>)}
              {papers.length === 0 && <div className="text-[13px] text-inksoft">No papers yet. The work order goes here when it&apos;s made.</div>}
            </div>
          </Disclosure>
        )}
      </div>
    </Modal>
  );
}
