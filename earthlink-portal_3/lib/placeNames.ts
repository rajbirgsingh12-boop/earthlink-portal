// Pictures going onto a job or a release: never turned away for their name, and never there twice.
import { isImageName } from "./media";
import { sb } from "./supabase";

// The storage keeps one file a name and turns a second away. So a picture whose name is taken goes up under a free one:
// "kitchen.png", made a JPEG, beside "kitchen.jpg" is "kitchen (2).jpg". One that is there already, name and weight the same
// (a pick tried again after a bad signal), is `there`: nothing to send. One picked twice at once (a zip and its pictures) has
// the one name both times, and the second is its `twin`: sent only if the first one didn't get through.
// Papers keep their names: the same PO picked again is not a second PO. `dir`: where they go; `paths`: what is on the job already
export async function placeNames(files: File[], dir: string, paths: string[]): Promise<{ file: File; there: boolean; twin?: boolean }[]> {
  // (size: its bytes, -1 when that isn't known; now: it is out of this very pick)
  const taken = new Map<string, { name: string; size: number; now: boolean }>();
  for (const name of paths.map((p) => p.replace(dir, ""))) taken.set(name.toLowerCase(), { name, size: -1, now: false });
  if (files.some((f) => isImageName(f.name) && taken.has(f.name.toLowerCase()))) {
    const { data } = await sb().storage.from("docs").list(dir.replace(/\/$/, ""), { limit: 1000 }).catch(() => ({ data: null }));
    for (const o of data || []) taken.set(o.name.toLowerCase(), { name: o.name, size: Number(o.metadata?.size) || -1, now: false });
  }
  return files.map((f) => {
    if (!isImageName(f.name)) return { file: f, there: false };
    // (two scans or bitmaps of one size on paper weigh the same to the byte, whatever is on them)
    const weighs = !/\.(?:tiff?|bmp)$/i.test(f.name);
    let name = f.name, same;
    for (let n = 2; taken.has(name.toLowerCase()); n++) {
      const had = taken.get(name.toLowerCase());
      if (weighs && had?.size === f.size) { same = had; name = had.name; break; } // (spelled the way it is stored)
      name = f.name.replace(/(\.\w+)$/, ` (${n})$1`);
    }
    if (!same) taken.set(name.toLowerCase(), { name, size: f.size, now: true });
    return { file: name === f.name ? f : new File([f], name, { type: f.type }), there: !!same && !same.now, twin: !!same?.now };
  });
}
