// Pictures going onto a job or a release: never turned away for their name, and never there twice.
import { isImageName } from "./media";
import { sb } from "./supabase";

// The storage keeps one file a name and turns a second away. So a picture whose name is taken goes up under a free one:
// "kitchen.png", made a JPEG, beside "kitchen.jpg" is "kitchen (2).jpg". One that is there already, name and weight the same
// (a pick tried again after a bad signal), is `there`: nothing to send. Papers keep their names: the same PO picked again is
// not a second PO. `dir`: where they go; `paths`: what is on the job already
export async function placeNames(files: File[], dir: string, paths: string[]): Promise<{ file: File; there: boolean }[]> {
  const taken = new Map(paths.map((p) => [p.replace(dir, "").toLowerCase(), -1])); // name → bytes, -1 not known
  if (files.some((f) => isImageName(f.name) && taken.has(f.name.toLowerCase()))) {
    const { data } = await sb().storage.from("docs").list(dir.replace(/\/$/, ""), { limit: 1000 }).catch(() => ({ data: null }));
    for (const o of data || []) taken.set(o.name.toLowerCase(), Number(o.metadata?.size) || -1);
  }
  return files.map((f) => {
    if (!isImageName(f.name)) return { file: f, there: false };
    let name = f.name, there = false;
    for (let n = 2; taken.has(name.toLowerCase()); n++) {
      there = taken.get(name.toLowerCase()) === f.size;
      if (there) break;
      name = f.name.replace(/(\.\w+)$/, ` (${n})$1`);
    }
    taken.set(name.toLowerCase(), f.size);
    return { file: name === f.name ? f : new File([f], name, { type: f.type }), there };
  });
}
