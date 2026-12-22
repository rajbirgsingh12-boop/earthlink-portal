// How small the portal keeps pictures: two numbers, in MB. `each` is the most
// one picture may weigh. `file` is the most a whole file of pictures may weigh
// (a photos PDF, an invoice package, a zip), so it goes through by email or on
// a partner's site. Settings → Pictures changes them; until then, the numbers
// below. Pure, for the browser and the server alike: lib/shrinkImage makes a
// picture small on the phone, lib/shrinkServer the ones the crew texts in.
//
// A MB here is 1,000,000 bytes, the smaller of the two ways it is counted, so
// "under 10 MB" is true on every phone, computer and website.
export const MB = 1_000_000;
export interface PhotoLimits { each: number; file: number }
export const DEFAULT_LIMITS: PhotoLimits = { each: 1, file: 10 };
// (the smallest and the biggest each may be set to)
export const LIMIT_RANGE = { each: [0.1, 10], file: [1, 50] } as const;
const within = (v: unknown, [lo, hi]: readonly [number, number], other: number): number => {
  const n = typeof v === "string" ? parseFloat(v.replace(",", ".")) : Number(v);
  return Number.isFinite(n) && n > 0 ? Math.min(hi, Math.max(lo, Math.round(n * 100) / 100)) : other;
};
// whatever was typed or saved, made safe: a number that isn't one is the usual
// one, and one picture may never weigh more than the whole file may
export function cleanLimits(raw: unknown): PhotoLimits {
  const r = (raw && typeof raw === "object" ? raw : {}) as { each?: unknown; file?: unknown };
  const file = within(r.file, LIMIT_RANGE.file, DEFAULT_LIMITS.file);
  return { each: Math.min(file, within(r.each, LIMIT_RANGE.each, DEFAULT_LIMITS.each)), file };
}

// Where Settings keeps them: a small file in the storage, a new name for every
// save (that bucket lets a file be added and deleted, never written over).
export const LIMITS_FOLDER = "settings";
export const limitsName = (stamp: number) => `pictures-${stamp}.json`;
export const limitsStamp = (name: string): number => Number((name || "").match(/^pictures-(\d+)\.json$/)?.[1] || 0);

// The way down, from how every picture is kept (sharp on a phone's screen and
// on a printed page) to the smallest that still shows the work: the longest
// side in pixels, and how hard the JPEG is pressed. `of` is about what a
// picture weighs at that step next to the first one.
export const STEPS: readonly { side: number; q: number; of: number }[] = [
  { side: 1400, q: 0.72, of: 1 },
  { side: 1400, q: 0.6, of: 0.78 },
  { side: 1200, q: 0.6, of: 0.58 },
  { side: 1000, q: 0.58, of: 0.42 },
  { side: 850, q: 0.55, of: 0.31 },
  { side: 720, q: 0.5, of: 0.21 },
  { side: 600, q: 0.45, of: 0.14 },
];
// a picture this light and no bigger than the first step stays as it came
export const LIGHT = 500_000;
// the step that should bring a picture weighing `size` at step `i` under the cap
const stepFor = (i: number, size: number, cap: number): number => {
  const want = STEPS[i].of * (cap / size);
  let n = i;
  while (n < STEPS.length - 1 && STEPS[n].of > want) n += 1;
  return n;
};
// One picture, the best-looking step that is under `cap`: from the first step
// (or, when its weight already says so, a lower one) straight to the step that
// should do, then back up while a better one fits as well. When none does, the
// lightest there is. `make` draws the picture at a step; `known`: what it weighs
// already, when it is no bigger than the first step (0: not known).
export async function bestUnder<T extends { size: number }>(cap: number, known: number, make: (side: number, q: number) => Promise<T | null>): Promise<T | null> {
  let fits: T | null = null, light: T | null = null;
  let heavy = -1; // the lowest step seen to be too heavy
  for (let i = known > cap ? stepFor(0, known, cap) : 0; ;) {
    const b = await make(STEPS[i].side, STEPS[i].q);
    if (!b || !b.size) break;
    if (!light || b.size < light.size) light = b;
    if (b.size <= cap) {
      fits = b;
      if (i - 1 <= heavy) break;
      i -= 1;
    } else {
      heavy = i;
      if (fits || i === STEPS.length - 1) break;
      i = Math.max(i + 1, stepFor(i, b.size, cap));
    }
  }
  return fits || light;
}

// Many pictures, `room` bytes for all of them: the most any one may weigh. The
// light ones keep what they are and leave their room to the heavy ones, so
// only the heaviest are pressed. Infinity: they fit as they are.
export function shareOf(sizes: number[], room: number): number {
  const s = [...sizes].sort((a, b) => a - b);
  let left = Math.max(0, room);
  for (let i = 0; i < s.length; i++) {
    const share = left / (s.length - i);
    if (s[i] > share) return Math.floor(share);
    left -= s[i];
  }
  return Infinity;
}

// "6.3 MB", "240 KB". Rounded down, so a file under 10 MB never reads "10 MB"; `up` for one that is over
export function mbWords(bytes: number, up = false): string {
  const round = up ? Math.ceil : Math.floor;
  if (bytes < 100_000) return `${Math.max(1, round(bytes / 1000))} KB`;
  return `${round(bytes / 100_000) / 10} MB`;
}
