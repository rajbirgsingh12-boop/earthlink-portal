// Phone photos run 2 to 12 MB; job sites run on bad signal, and a file of them
// has to go through by email. Every picture is made small here, on the phone,
// before it goes anywhere: onto a job, into a photos PDF, an invoice package
// or a zip. (The ones the crew texts in never touch a browser: lib/shrinkServer.)
//
// 1400px @ 0.72 keeps before/after evidence perfectly readable, on a screen and
// printed. A picture still heavier than the limit (lib/photoLimits, the number
// in Settings) goes further down the steps there until it is under it.
import { bestUnder, DEFAULT_LIMITS, LIGHT, MB, mbWords, shareOf, STEPS } from "./photoLimits";
import { isImageName } from "./media";

// The picture, opened. Either way the browser applies the phone's EXIF
// orientation while opening it, so the pixels drawn below are already upright.
interface Shot { w: number; h: number; src: CanvasImageSource; close: () => void }
async function openPicture(file: Blob): Promise<Shot | null> {
  try {
    const b = await createImageBitmap(file);
    return { w: b.width, h: b.height, src: b, close: () => b.close() };
  } catch { /* an older phone without it, or a kind it opens only the other way */ }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight) throw new Error("empty");
    return { w: img.naturalWidth, h: img.naturalHeight, src: img, close: () => URL.revokeObjectURL(url) };
  } catch { URL.revokeObjectURL(url); return null; }
}
async function draw(shot: Shot, side: number, q: number): Promise<Blob | null> {
  const k = Math.min(1, side / Math.max(shot.w, shot.h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(shot.w * k));
  canvas.height = Math.max(1, Math.round(shot.h * k));
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#fff"; // a see-through PNG would come out on black
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = "high"; // cleaner, and a rough wall comes out a fifth lighter
    ctx.drawImage(shot.src, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", q));
  } catch { return null; } finally { canvas.width = 0; canvas.height = 0; } // (an iPhone holds a canvas's memory until it is emptied)
}

// (a TIFF is a scan, and can hold many pages: drawn, only the first would be left)
const isPicture = (f: File) => (/^image\//i.test(f.type) || (!/^(video|audio|text)\//i.test(f.type) && (isImageName(f.name) || /\.dng$/i.test(f.name))));
// (a file with no ending and no type may be one: the browser says so when it tries)
const drawable = (f: File) => (isPicture(f) || (!f.type && !/\.\w+$/.test(f.name))) && !/tiff?$/i.test(f.type) && !/\.tiff?$/i.test(f.name) && !/svg/i.test(f.type);
// A JPEG that can go into a PDF as it is: no bigger than the first step, and with no camera notes in it that may say to turn
// it. Every picture made small here is one, and drawing it again would only blur it and keep a phone waiting
async function readyJpeg(f: File): Promise<boolean> {
  const b = new DataView(await f.slice(0, 65_536).arrayBuffer());
  if (b.byteLength < 4 || b.getUint16(0) !== 0xffd8) return false;
  for (let i = 2; i + 9 < b.byteLength;) {
    const mark = b.getUint8(i + 1);
    if (b.getUint8(i) !== 0xff || mark === 0xe1) return false;
    if (mark >= 0xc0 && mark <= 0xc2) return Math.max(b.getUint16(i + 5), b.getUint16(i + 7)) <= STEPS[0].side && b.getUint8(i + 9) !== 4; // (4 colours: a printer's)
    i += 2 + b.getUint16(i + 2);
  }
  return false;
}
// One picture made small: under `cap` bytes whenever this browser can open it.
// What it can't open (a HEIC on a computer, a file that only says it is a
// picture) comes back as it was, and so does anything else, a scan included. A light one is left alone,
// and so is one that was made small before: again would only blur it.
// `always` redraws it even when that wouldn't save a byte: the orientation goes
// into the pixels, and HEIC, WEBP or GIF turn into a JPEG where the browser can
// read them. That is what a PDF needs, since pdf-lib takes only JPEG and PNG
// and ignores the orientation tag.
export async function shrinkImage(file: File, { cap = DEFAULT_LIMITS.each * MB, always = false }: { cap?: number; always?: boolean } = {}): Promise<File> {
  if (!drawable(file) || (always && file.size <= Math.min(cap, LIGHT) && await readyJpeg(file))) return file;
  // (a small GIF keeps moving)
  if (!always && (/gif$/i.test(file.type) || /\.gif$/i.test(file.name)) && file.size <= cap) return file;
  const shot = await openPicture(file);
  if (!shot) return file;
  try {
    const inside = Math.max(shot.w, shot.h) <= STEPS[0].side;
    const fine = !always && inside && file.size <= cap;
    if (fine && file.size < LIGHT) return file;
    const best = await bestUnder(cap, inside ? file.size : 0, (side, q) => draw(shot, side, q));
    if (!best || (!always && best.size >= file.size * (fine ? 0.85 : 1))) return file;
    return new File([best], `${file.name.replace(/\.\w+$/, "") || "photo"}.jpg`, { type: "image/jpeg" });
  } finally { shot.close(); }
}

// Several at once, two at a time: twenty photos opened together are a gigabyte
// on an iPhone, and the ones it had no memory for went up full size. Videos
// and papers pass through as they are.
export async function shrinkAll(files: File[], cap: number): Promise<File[]> {
  const out: File[] = new Array(files.length);
  let next = 0;
  const work = async () => { for (let i = next++; i < files.length; i = next++) out[i] = await shrinkImage(files[i], { cap }); };
  await Promise.all([work(), work()]);
  return out;
}

// Pictures going into one file: together under `room` bytes. The light ones are
// left as they are, the heavy ones go further down. One that won't (this
// browser can't open it) takes its room from the others. When the file stays over
// the `limit` whatever is done (a PO whose own pages fill it, a hundred photos),
// they are made worse only where that takes a third or more off the whole file.
export async function fitPictures(files: File[], room: number, limit: number): Promise<File[]> {
  const out = [...files];
  const stuck = new Set<number>();
  for (let pass = 0; pass < 6; pass++) {
    const left = room - [...stuck].reduce((s, i) => s + out[i].size, 0);
    if (left <= 0) break;
    const free = out.map((_, i) => i).filter((i) => !stuck.has(i));
    const cap = shareOf(free.map((i) => out[i].size), left);
    if (cap === Infinity) break;
    for (const i of free) {
      if (out[i].size <= cap) continue;
      out[i] = await shrinkImage(out[i], { cap });
      if (out[i].size > cap) stuck.add(i);
    }
  }
  const weigh = (list: File[]) => list.reduce((n, f) => n + f.size, 0), rest = limit - room;
  return weigh(out) <= room || rest + weigh(out) <= ((rest + weigh(files)) * 2) / 3 ? out : files;
}
// Why a file is over the limit all the same: what is in it besides photos (`others`, "the videos weigh"), pictures this
// device can't open to make them smaller, or just how many photos there are
export function overWhy(limit: number, others: string, weigh: number, pics: File[] = [], each = Infinity): string {
  const stuck = pics.filter((f) => f.size > each), heavy = stuck.reduce((n, f) => n + f.size, 0);
  if (Math.max(weigh, heavy) <= limit / 2) return "too many photos for one file";
  return weigh >= heavy ? `${others} ${mbWords(weigh)}` : `${stuck[0].name}${stuck.length > 1 ? ` and ${stuck.length - 1} more` : ""} can't be made smaller on this device`;
}

// can a PDF hold it? A JPEG or a PNG, by its first bytes, whatever its name says
export async function fitsPdf(f: Blob): Promise<boolean> {
  const b = new Uint8Array(await f.slice(0, 2).arrayBuffer());
  return (b[0] === 0xff && b[1] === 0xd8) || (b[0] === 0x89 && b[1] === 0x50);
}

// a JPEG that still has another ending (a folder of files keeps the names it
// came with) gets its own, so any computer opens it
export async function endingRight(f: File): Promise<File> {
  if (/\.jpe?g$/i.test(f.name)) return f;
  const b = new Uint8Array(await f.slice(0, 3).arrayBuffer());
  return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? new File([f], `${f.name.replace(/\.\w+$/, "") || "photo"}.jpg`, { type: "image/jpeg" }) : f;
}

// What to say when a picture is still over the limit after all that (a HEIC on
// a computer, a scan): it went up as it was. "" when there is none. `picked`:
// the files as they were chosen, for the name the person knows.
export function bigWords(picked: File[], out: File[], cap: number): string {
  const big = out.map((_, i) => i).filter((i) => out[i].size > cap && isPicture(out[i]));
  if (!big.length) return "";
  const first = picked[big[0]]?.name || out[big[0]].name;
  const one = big.length === 1;
  return `${one ? `${first} went up at its full ${mbWords(out[big[0]].size)}` : `${first} and ${big.length - 1} more went up at full size`}: this device can't make that kind of picture smaller. ${/hei[cf]/i.test(first) ? `Add ${one ? "it" : "them"} from the iPhone, or save` : "Save"} ${one ? "it as a JPEG" : "them as JPEGs"} first and ${one ? "it comes" : "they come"} out small.`;
}
