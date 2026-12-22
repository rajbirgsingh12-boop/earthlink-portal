"use client";
// The two numbers of Settings → Pictures (lib/photoLimits), read and saved
// from the browser. They sit in the storage beside the price list, saved the
// same way: a new file each time, then the older ones go.
import { sb } from "./supabase";
import { cached, remember } from "./cache";
import { cleanLimits, DEFAULT_LIMITS, LIMITS_FOLDER, limitsName, limitsStamp, type PhotoLimits } from "./photoLimits";

const KEY = "photo:limits";
// (a login that can't read the folder, a foreman's, gets an empty list: the usual numbers)
async function read(): Promise<{ limits: PhotoLimits; ok: boolean; files: string[] }> {
  try {
    const { data: listed, error } = await sb().storage.from("docs").list(LIMITS_FOLDER, { limit: 100, sortBy: { column: "name", order: "desc" } });
    if (error || !Array.isArray(listed)) return { limits: DEFAULT_LIMITS, ok: false, files: [] };
    const files = listed.map((f) => f.name).filter((n) => limitsStamp(n) > 0).sort((a, b) => limitsStamp(b) - limitsStamp(a));
    if (!files.length) return { limits: DEFAULT_LIMITS, ok: true, files };
    const { data, error: de } = await sb().storage.from("docs").download(`${LIMITS_FOLDER}/${files[0]}`);
    if (de || !data) return { limits: DEFAULT_LIMITS, ok: false, files };
    // (a file that makes no sense is the usual numbers, and the next save takes its place)
    const text = await data.text(), raw = (() => { try { return JSON.parse(text); } catch { return null; } })();
    return { limits: cleanLimits(raw), ok: true, files };
  } catch { return { limits: DEFAULT_LIMITS, ok: false, files: [] }; }
}

let mem: { at: number; got: Promise<PhotoLimits> } | null = null;
const last = (): PhotoLimits => cleanLimits(cached<PhotoLimits>(KEY));
// The numbers, for a picture about to be made small. Read once every five
// minutes. A bad signal never holds a picture up: after two and a half
// seconds, or when they can't be read, the last ones this phone saw are used.
export function photoLimits(): Promise<PhotoLimits> {
  if (!mem || Date.now() - mem.at > 5 * 60_000) {
    const got = read().then(({ limits, ok }) => {
      if (!ok) { mem = null; return last(); }
      remember(KEY, limits);
      return limits;
    });
    mem = { at: Date.now(), got };
  }
  return Promise.race([mem.got, new Promise<PhotoLimits>((r) => setTimeout(() => r(last()), 2500))]);
}
// for the Settings page: `ok` false, they couldn't be read just now
export const loadLimits = async (): Promise<{ limits: PhotoLimits; ok: boolean }> => { const { limits, ok } = await read(); return { limits, ok }; };

// saved for everyone; what went wrong, or null
export async function saveLimits(l: PhotoLimits): Promise<string | null> {
  const limits = cleanLimits(l);
  const { ok, files } = await read();
  if (!ok) return "Couldn't read what's saved just now, so nothing was changed. Try again in a moment.";
  // the new name always sorts above what is there
  const stamp = Math.max(Date.now(), ...files.map((f) => limitsStamp(f) + 1));
  const { error } = await sb().storage.from("docs").upload(`${LIMITS_FOLDER}/${limitsName(stamp)}`, new Blob([JSON.stringify(limits)], { type: "application/json" }), { contentType: "application/json" });
  if (error) return error.message;
  mem = { at: Date.now(), got: Promise.resolve(limits) };
  remember(KEY, limits);
  if (files.length) { try { await sb().storage.from("docs").remove(files.map((f) => `${LIMITS_FOLDER}/${f}`)); } catch { /* leftovers are harmless: the newest wins */ } }
  return null;
}
