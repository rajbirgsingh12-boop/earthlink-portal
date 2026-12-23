// Server-only: the pictures the crew texts in, made small once they are on
// their job and the answer is out. They come from the phone company, never
// through a browser, so lib/shrinkImage can't: this does the same with the
// same steps and the same limit (Settings → Pictures). After, not before: a
// phone cuts one send into several texts a second apart, and each has to find
// the others on the job at once. A picture is written over where it is, same
// name and same kind, so nothing that lists it changes. A video, a scan, a
// picture that moves, one this can't open and one there was no time for stay
// as they came.
import { MOVING, type Batch, type Db, type Photo } from "./photoStore";
import { bestUnder, cleanLimits, DEFAULT_LIMITS, LIGHT, LIMITS_FOLDER, limitsStamp, MB, STEPS, type PhotoLimits } from "./photoLimits";

const env = (k: string) => process.env[k] || "";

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

// (loaded when the first picture comes in: a server without it still takes them, as they came.
// Its own cache would hold on to every picture it opened, a few hundred MB for a heavy one)
const tool = async () => { const sharp = (await import("sharp")).default; sharp.cache(false); return sharp; };
// one picture at a time, whichever text it came with: a small server has one processor and little memory
let line: Promise<unknown> = Promise.resolve();
const inTurn = <T>(draw: () => Promise<T>): Promise<T> => { const turn = line.then(draw, draw); line = turn.catch(() => null); return turn; };
const KINDS: Record<string, string> = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
// one picture under `cap` bytes, or as light as it got by `until`; null: it stays as it came
async function smaller(bytes: ArrayBuffer, cap: number, until: number): Promise<{ bytes: ArrayBuffer; type: string } | null> {
  if (Date.now() > until) return null;
  const sharp = await tool();
  // (some phones write JPEGs that bend the rules and still open everywhere: only one cut off halfway is left alone)
  const open = () => sharp(bytes, { failOn: "truncated" });
  const { width = 0, height = 0, orientation = 1, format = "", pages = 1 } = await open().metadata();
  if (!width || !height || pages > 1 || !KINDS[format]) return null;
  const size = bytes.byteLength, jpeg = format === "jpeg", inside = Math.max(width, height) <= STEPS[0].side;
  // (a photo is kept light, and the right way up without a "turn me" mark a PDF would miss; a screenshot only has to be under the limit)
  const upright = !jpeg || orientation <= 1;
  if (size <= cap && upright && (!jpeg || (inside && size < LIGHT))) return null;
  const best = await bestUnder(cap, inside ? size : 0, async (side, q) => {
    if (Date.now() > until) return null;
    const pic = open().rotate().resize({ width: side, height: side, fit: "inside", withoutEnlargement: true });
    const quality = Math.round(q * 100);
    const b = await (jpeg ? pic.jpeg({ quality }) : format === "png" ? pic.png({ palette: true, quality, effort: 4 }) : pic.webp({ quality })).toBuffer();
    return { size: b.length, b };
  });
  if (!best || (best.size >= size && upright)) return null;
  const { b } = best;
  return { bytes: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, type: KINDS[format] };
}

// Where a picture is now: a text right behind it may have moved it to the other
// pile or to another job (AFTER, a job number). "": thrown away, or taken off its
// job. Null: that can't be read just now, or a move of it never ended.
export interface Texted { name: string; path: string; bytes: ArrayBuffer }     // path: where it was stored when it came in
const plain = (name: string) => name.replace(/^(before|after|noaccess)_/i, "");
async function whereNow(db: Db, rows: string, p: Texted): Promise<string | null> {
  const has = (r: Batch) => (r.photos || []).filter((x) => plain(x.name) === plain(p.name)).pop()?.path;
  for (let i = 0; i < 40; i++) {
    const got = await db.get<Batch>(`texted_photos?${rows}&select=photos,how,status`);
    if (!got.ok) return null;
    if (got.rows.some((r) => r.how === MOVING)) { await new Promise((r) => setTimeout(r, 250)); continue; }
    // (thrown away is said of a picture that waits: one that is on a job by then is the job's)
    const on = got.rows.filter((r) => r.status !== "gone" || !/^inbox\//.test(has(r) || "")).map(has).filter(Boolean).pop();
    if (on && /^inbox\//.test(on)) return on;
    if (!on && (/^inbox\//.test(p.path) || got.rows.some((r) => r.status === "gone" && has(r)))) return "";
    // on a job: only as long as the job has it too. (A second text about a door that was reported already is on the job, and on no row)
    const path = on || p.path, [, pact, rel] = path.match(/^(?:pact\/([^/]+)|([^/]+))\//) || [];
    const job = await db.get<{ attachments?: Photo[] | null }>(`${pact ? "pact_jobs" : "releases"}?id=eq.${pact || rel}&select=attachments`);
    return !job.ok ? null : (job.rows[0]?.attachments || []).some((x) => x?.path === path) ? path : "";
  }
  return null;
}
// The pictures of one text, as they came in, one after the other: the texts
// that come in meanwhile go first. `rows`: the filter that finds the rows they
// are written on. `until`: the time to stop drawing
export async function shrinkTexted(db: Db, sent: Texted[], rows: string, until: number): Promise<void> {
  const cap = (await limitsServer()).each * MB;
  for (const p of sent) {
    try {
      const small = await inTurn(() => smaller(p.bytes, cap, until));
      for (let i = 0; small && i < 4; i++) {
        const path = await whereNow(db, rows, p);
        if (!path) break; // (taken away since, or not to be read just now)
        const ok = await db.upload(path, small.bytes, small.type);
        const now = (await whereNow(db, rows, p)) ?? path;
        // (moved or thrown away while it was being written: the copy left behind goes, and the small one follows to where the picture is)
        if (now !== path) await db.remove([path]);
        else if (ok) break;
      }
    } catch { /* it stays as it came */ }
  }
}

// can this server make pictures small? (Settings → System check asks)
export async function canShrink(): Promise<boolean> {
  try {
    const b = await (await tool())({ create: { width: 8, height: 8, channels: 3, background: "#ffffff" } }).jpeg().toBuffer();
    return b.length > 0;
  } catch { return false; }
}
