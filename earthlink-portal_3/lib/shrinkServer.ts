// Server-only: the pictures the crew texts in, made small before they are
// stored. They come from the phone company, never through a browser, so
// lib/shrinkImage can't: this does the same with the same steps and the same
// limit (Settings → Pictures). A video passes through, and so does a picture
// this can't open, or can't finish in time: a photo is never lost, or late,
// over its size.
import { bestUnder, cleanLimits, DEFAULT_LIMITS, LIGHT, LIMITS_FOLDER, limitsStamp, STEPS, type PhotoLimits } from "./photoLimits";

const env = (k: string) => process.env[k] || "";
const WAIT_MS = 3_500; // (the phone company waits 15 seconds for the whole answer)

// the numbers as Settings saved them; the usual ones when there are none, or they can't be read just now
export async function limitsServer(): Promise<PhotoLimits> {
  const url = env("NEXT_PUBLIC_SUPABASE_URL"), key = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return DEFAULT_LIMITS;
  const H = { apikey: key, Authorization: `Bearer ${key}` };
  try {
    const signal = AbortSignal.timeout(3_000);
    const listed = await fetch(`${url}/storage/v1/object/list/docs`, {
      method: "POST", headers: { ...H, "Content-Type": "application/json" }, signal, cache: "no-store",
      body: JSON.stringify({ prefix: LIMITS_FOLDER, limit: 100, sortBy: { column: "name", order: "desc" } }),
    });
    if (!listed.ok) return DEFAULT_LIMITS;
    const newest = ((await listed.json()) as { name?: string }[]).map((f) => f.name || "").filter((n) => limitsStamp(n) > 0).sort((a, b) => limitsStamp(b) - limitsStamp(a))[0];
    if (!newest) return DEFAULT_LIMITS;
    const file = await fetch(`${url}/storage/v1/object/docs/${LIMITS_FOLDER}/${newest}`, { headers: H, signal, cache: "no-store" });
    return file.ok ? cleanLimits(await file.json()) : DEFAULT_LIMITS;
  } catch { return DEFAULT_LIMITS; }
}

export interface Media { bytes: ArrayBuffer; type: string; ext: string }
// (loaded when the first picture comes in: a server without it still takes them, as they came)
const tool = async () => (await import("sharp")).default;
async function smaller(m: Media, cap: number): Promise<Media> {
  const sharp = await tool();
  // (some phones write JPEGs that bend the rules and still open everywhere: only one cut off halfway is left alone)
  const open = () => sharp(m.bytes, { failOn: "truncated" });
  const size = m.bytes.byteLength;
  const { width = 0, height = 0, orientation = 1, format } = await open().metadata();
  if (!width || !height) return m;
  // (light already, and the right way up without a "turn me" mark a PDF would miss)
  const inside = Math.max(width, height) <= STEPS[0].side, ready = (format === "jpeg" || format === "png") && orientation <= 1;
  if (ready && inside && size < LIGHT && size <= cap) return m;
  const best = await bestUnder(cap, inside ? size : 0, async (side, q) => {
    const b = await open().rotate().resize({ width: side, height: side, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" }).jpeg({ quality: Math.round(q * 100) }).toBuffer();
    return { size: b.length, b };
  });
  // (one that came lighter than any of these stays, unless it has to be turned upright or be a kind a PDF takes)
  if (!best || (best.size >= size && ready)) return m;
  const { b } = best;
  return { bytes: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, type: "image/jpeg", ext: "jpg" };
}
// one texted picture, under `cap` bytes whenever it can be
export async function shrinkTexted(m: Media, cap: number): Promise<Media> {
  if (/^video\//i.test(m.type) || !/^image\//i.test(m.type)) return m;
  if (/gif/i.test(m.type) && m.bytes.byteLength <= cap) return m; // (a small one keeps moving)
  let bell: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Media>((r) => { bell = setTimeout(() => r(m), WAIT_MS); });
  try { return await Promise.race([smaller(m, cap).catch(() => m), late]); } finally { clearTimeout(bell); }
}

// can this server make pictures small? (Settings → System check asks)
export async function canShrink(): Promise<boolean> {
  try {
    const b = await (await tool())({ create: { width: 8, height: 8, channels: 3, background: "#ffffff" } }).jpeg().toBuffer();
    return b.length > 0;
  } catch { return false; }
}
