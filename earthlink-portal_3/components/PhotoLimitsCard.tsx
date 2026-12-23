"use client";
// Settings → Pictures: how small pictures are kept, in MB (lib/photoLimits).
// Every phone, computer and the texting number go by what is saved here.
import { useEffect, useState } from "react";
import { cleanLimits, DEFAULT_LIMITS, type PhotoLimits } from "@/lib/photoLimits";
import { loadLimits, saveLimits } from "@/lib/photoLimitsSaved";

export default function PhotoLimitsCard({ flash }: { flash: (m: string) => void }) {
  const [saved, setSaved] = useState<PhotoLimits | null>(null); // null: still reading, or it couldn't be read
  const [bad, setBad] = useState(false);
  const [draft, setDraft] = useState({ each: "", file: "" });
  const [saving, setSaving] = useState(false);
  const show = (l: PhotoLimits) => { setSaved(l); setDraft({ each: String(l.each), file: String(l.file) }); };
  const read = () => { setBad(false); return loadLimits().then(({ limits, ok }) => { if (ok) show(limits); else setBad(true); }); };
  useEffect(() => { void read(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // (an empty box is the usual number)
  const next = cleanLimits(draft);
  const dirty = !!saved && (next.each !== saved.each || next.file !== saved.file);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!saved || saving) return;
    if (!dirty) { show(saved); return; }
    setSaving(true);
    const err = await saveLimits(next);
    setSaving(false);
    if (err) { flash("Couldn't save the sizes. Nothing was changed. Try again in a moment."); return; }
    show(next);
    flash(`Saved. A picture stays under ${next.each} MB, and a file of them under ${next.file} MB`);
  };
  const box = (k: "each" | "file", label: string, hint: string) => (
    <label className="flex items-center justify-between gap-3" htmlFor={`pics-${k}`}>
      <span className="min-w-0"><span className="block text-[14px] font-semibold">{label}</span><span className="block text-[12px] text-inksoft">{hint}</span></span>
      <span className="flex shrink-0 items-center gap-1.5 text-[13px]">
        <input id={`pics-${k}`} className="field w-20 px-2 py-2 text-right font-mono" inputMode="decimal" autoComplete="off" disabled={!saved || saving}
          placeholder={String(DEFAULT_LIMITS[k])} value={draft[k]} onChange={(ev) => setDraft({ ...draft, [k]: ev.target.value })}
          onBlur={() => { if (saved && draft[k].trim() && !(parseFloat(draft[k].replace(",", ".")) > 0)) setDraft({ ...draft, [k]: String(saved[k]) }); }} />MB
      </span>
    </label>
  );
  return (
    <form className="card card-pad" onSubmit={save} aria-busy={(!saved && !bad) || undefined} data-photo-limits>
      <div className="mb-3 text-[12px] text-inksoft">
        Pictures are made small on their own before they go on a job: the ones you take or add, and the ones the crew texts in.
        Videos, POs and other papers are never changed.
      </div>
      <div className="grid gap-3">
        {box("each", "One picture, at most", "every picture that goes on a job")}
        {box("file", "One file of pictures, at most", "a photos PDF, an invoice package or a photo zip, so it goes through by email")}
      </div>
      {bad && (
        <div className="notice-alert mt-3">The saved sizes couldn&apos;t be read just now. <button type="button" className="btn-link" onClick={read}>Try again</button></div>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 text-[12px] text-inksoft">The usual is {DEFAULT_LIMITS.each} MB and {DEFAULT_LIMITS.file} MB. Lower means lighter files and softer pictures.</div>
        <button type="submit" className={`btn btn-primary${saving ? " btn-busy" : ""}`} aria-busy={saving || undefined} disabled={!dirty || saving}>Save sizes</button>
      </div>
    </form>
  );
}
