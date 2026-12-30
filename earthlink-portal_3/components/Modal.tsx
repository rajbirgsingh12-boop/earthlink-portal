"use client";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import CardToolbar from "./CardToolbar";
import { oneTap } from "@/lib/secondTap";
import type { ActionItem } from "./ActionMenu";

// A working dialog: title row with a 44px ✕, body, optional footer toolbar.
// On a phone it rises from the bottom as a sheet. NOT for print previews:
// those go through PrintShell, which has its own chrome.
// the dialogs open right now, bottom to top
const OPEN: symbol[] = [];
// how many dialogs hold the page still, and the page's own overflow from
// before the first of them opened: only the last one to close puts it back
let held = 0;
let pageOverflow = "";

export default function Modal({ title, onClose, footer, children, wide = false, dismissOnBackdrop = true, dirty = false, still = false, primary, secondary, menu }: {
  title: string;
  onClose: () => void;
  footer?: React.ReactNode; // a hand-built footer; without one, primary/secondary/menu draw the standard toolbar
  children: React.ReactNode;
  wide?: boolean;
  dismissOnBackdrop?: boolean; // a tap on the dark backdrop closes (the default); off for a dialog mid-work
  dirty?: boolean; // unsaved changes: backdrop, Escape and ✕ ask "Close without saving?" first
  still?: boolean; // opened to be read first: no field is picked, so a phone's keyboard stays down
  primary?: React.ReactNode;
  secondary?: React.ReactNode;
  menu?: ActionItem[];
}) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement | null>(null);
  const body = useRef<HTMLDivElement | null>(null);
  // where focus was before the dialog opened, read on the first render (an
  // autoFocus field inside takes focus during the commit, before any effect)
  const [before] = useState<HTMLElement | null>(() => (typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)));
  const tryClose = useCallback(() => {
    if (dirty && !window.confirm("Close without saving?")) return;
    onClose();
  }, [dirty, onClose]);
  // the latest close, for the Escape key: the page hands a new onClose on
  // every render, and the key's place in OPEN must not move with it
  const closeRef = useRef(tryClose);
  closeRef.current = tryClose;
  useEffect(() => {
    // an Escape a menu inside has already used (defaultPrevented) is not ours,
    // and with one dialog over another (a photo over the Documents list) only
    // the one on top answers it. Registered once per dialog, so OPEN keeps the
    // order the dialogs opened in
    const me = Symbol("modal");
    OPEN.push(me);
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented && OPEN[OPEN.length - 1] === me) { e.preventDefault(); closeRef.current(); } };
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); const at = OPEN.indexOf(me); if (at >= 0) OPEN.splice(at, 1); };
  }, []);
  useEffect(() => {
    // focus moves in (an autoFocus field if the page gave one, else the first
    // field, else the panel) and goes back where it was on close; the page
    // behind stops scrolling while the dialog is up
    if (!panel.current?.contains(document.activeElement)) {
      const first = still ? null : body.current?.querySelector<HTMLElement>("input:not([type=hidden]), select, textarea, button")
        || panel.current?.querySelector<HTMLElement>("input:not([type=hidden]), select, textarea, button:not([aria-label='Close'])");
      (first || panel.current)?.focus({ preventScroll: true });
    }
    // (two dialogs can close in one go, the photo with the Documents list
    // under it: the count, not each one's own copy, says when the page scrolls)
    if (held === 0) pageOverflow = document.body.style.overflow;
    held += 1;
    document.body.style.overflow = "hidden";
    return () => {
      held = Math.max(0, held - 1);
      if (held === 0) document.body.style.overflow = pageOverflow;
      before?.focus?.({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    // the phone's keyboard covers the bottom of the screen without shrinking
    // the page: --kb says how much, and the sheet (globals.css) sizes itself to
    // what is left, so its footer stays in reach while a field is being typed in
    const vv = window.visualViewport;
    if (!vv) return;
    const f = () => document.documentElement.style.setProperty("--kb", Math.max(0, window.innerHeight - vv.height - vv.offsetTop) + "px");
    vv.addEventListener("resize", f);
    vv.addEventListener("scroll", f);
    f();
    return () => { vv.removeEventListener("resize", f); vv.removeEventListener("scroll", f); document.documentElement.style.setProperty("--kb", "0px"); };
  }, []);
  // the second half of a double tap: not on the button that came up under the
  // finger, and not on what was behind once it is closed
  useEffect(() => { oneTap(); return oneTap; }, []);
  const toolbar = !footer && (primary || secondary || (menu && menu.length > 0));
  return (
    <div className="overlay sheet" onClick={(e) => { if (e.target === e.currentTarget && dismissOnBackdrop) tryClose(); }}>
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId}
        className={`panel mx-auto ${wide ? "max-w-3xl" : "max-w-xl"} card border-t-4 border-t-ink bg-white outline-none`}>
        <div className="flex items-center justify-between gap-3 border-b border-rulesoft py-2 pl-4 pr-2">
          <h2 id={titleId} className="font-display text-lg font-bold uppercase tracking-wide">{title}</h2>
          <button type="button" aria-label="Close" className="btn-icon btn-icon-quiet text-lg" onClick={tryClose}>✕</button>
        </div>
        {/* panel-body: on a phone this is the sheet's scroller (globals.css); the title and the footer stay put */}
        <div ref={body} className="panel-body p-4">{children}</div>
        {footer && <div className="border-t border-rulesoft px-4 py-3">{footer}</div>}
        {toolbar && <div className="border-t border-rulesoft px-4 py-3"><CardToolbar align="end" primary={primary} secondary={secondary} menu={menu} /></div>}
      </div>
    </div>
  );
}
