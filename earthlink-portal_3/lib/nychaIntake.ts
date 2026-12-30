// A NYCHA PO coming in on the POs tab: the release PDF NYCHA sends, or just
// its number, typed on the proposal it answers. The same rules as the Releases
// tab's own PDF import: one release to a number on a contract ("007" is "7"),
// and a paid one is settled business nobody's upload may touch. Two things are
// different here. The PO is tied to the proposal it came from and its work
// order is made (lib/nychaPoAuto). And it is not dated as invoiced: the
// Releases tab makes the invoice package the moment a single PDF is saved;
// here the work hasn't been done yet.
//
// Nothing here touches the screen; the tab says what happened. If the check
// for a PO that is already here can't be read, nothing is saved, so a bad
// signal can never make a second one.
import { sb } from "./supabase";
import { contractKey } from "./matchRelease";
import { parseReleasePdfText, type ParsedRelease } from "./parseRelease";
import { shelfName, type WoMade } from "./workOrderAuto";
import { REL_COLS, createRelease, filesOf, hoursOf, listFiles, onOthers, readPo, retie, setLines, settlePo, sheetItems, tie, writeRelease, type Tied } from "./nychaPoAuto";
import { isBlank, isoOf, linesOf, linesSaid, poNumberOf, readWords, relKey, relVariants, sameJob, sameMoney, sameName, sheetDev, sheetWhere, workOf, writeWords, type PoContract, type PoRelease, type PoSheet } from "./nychaPo";

export type PoIn =
  | { kind: "made" | "updated"; id: string; contractId: string; po: string; place: string; work: string; lines: number; proposal: string; matched: boolean; over: boolean; off: string; others: string[]; paper: WoMade; bare: boolean; wasCanceled: boolean; note: string }
  | { kind: "paid"; id: string; po: string }
  | { kind: "pact" }                          // a partner's PO: PACT Billing's
  | { kind: "proposal"; number: string }      // our own walk sheet
  | { kind: "error"; message: string };

const SIGNAL = "Check your signal and try again.";
const text = (v: unknown) => (v === null || v === undefined ? "" : String(v)).trim();
// every contract row that is this contract: its own number, or the same digits
// written another way ("2215867-2"), the plain one first
async function contractsFor(num: string): Promise<PoContract[] | null> {
  const { data, error } = await sb().from("contracts").select("id,number,name").order("number");
  if (error) return null;
  const all = (data || []) as PoContract[], key = contractKey(num);
  return all.filter((c) => c.number === num || (!!key && contractKey(c.number) === key)).sort((a, b) => Number(b.number === num) - Number(a.number === num));
}
async function contractFor(num: string): Promise<{ contract: PoContract; twins: string[] } | null> {
  const found = await contractsFor(num);
  if (!found) return null;
  if (found.length) return { contract: found[0], twins: found.map((c) => c.id) };
  const { data } = await sb().from("contracts").insert({ number: num, name: num }).select().single();
  if (data) { const c = data as PoContract; return { contract: c, twins: [c.id] }; }
  const again = await contractsFor(num); // another phone made it in the same moment
  return again && again.length ? { contract: again[0], twins: again.map((c) => c.id) } : null;
}
// the release with this number on the contract: a paid one answers first, a canceled one last
async function releaseOf(contractIds: string[], rel: string): Promise<PoRelease | null | "error"> {
  const { data, error } = await sb().from("releases").select(REL_COLS).in("contract_id", contractIds).in("rel_number", relVariants(rel));
  if (error) return "error";
  const rank = (r: PoRelease) => (r.received ? 0 : r.canceled ? 2 : 1);
  return ((data || []) as unknown as PoRelease[]).sort((a, b) => rank(a) - rank(b))[0] || null;
}
const NEW_ROW = { date_completed: "", pre_check: "", payroll_done: false, received: false, canceled: false, assigned_to: null };

// NYCHA's PDF, kept on the release. A file under a release can't be written
// over in storage, so the same name again (a corrected PO) goes up in a place
// of its own and takes the old one's spot on the list.
async function keepPdf(releaseId: string, file: File): Promise<boolean> {
  try {
    const before = await filesOf(releaseId);
    if (!before) return false;
    const safe = shelfName(file.name);
    const plainPath = `${releaseId}/${safe}`;
    const put = (path: string) => sb().storage.from("docs").upload(path, file, { contentType: "application/pdf" });
    let path = plainPath;
    let { error } = before.some((a) => a.path === plainPath || a.name === file.name) ? { error: { message: "taken" } } : await put(path);
    if (error) { path = `${releaseId}/po/${Date.now().toString(36)}/${safe}`; ({ error } = await put(path)); }
    if (error) return false;
    const now = (await filesOf(releaseId)) || before;
    const old = now.filter((a) => a.name === file.name && a.path !== path);
    const on = await listFiles(releaseId, { attachments: [...now.filter((a) => a.name !== file.name && a.path !== path), { name: file.name, path }] }, path);
    if (!on) { if (on === false) await sb().storage.from("docs").remove([path]).catch(() => null); return false; }
    if (old.length) await sb().storage.from("docs").remove(old.map((a) => a.path)).catch(() => null);
    return true;
  } catch { return false; }
}

async function readPages(file: File): Promise<string[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const out: string[] = [];
  for (let pg = 1; pg <= doc.numPages; pg += 1) {
    const tc = await (await doc.getPage(pg)).getTextContent();
    out.push(tc.items.map((it) => ("str" in it ? it.str : "")).join(" ") + "\n");
  }
  await doc.destroy().catch(() => null);
  return out;
}

// One file can hold several POs, in any order. Every page of NYCHA's says whose
// it is, which version of it, and which page of how many ("Blanket Release
// 2442583-494, 0 Page 2 of 5"), so the pages are dealt out by that. One that
// doesn't say goes with the page before it (in front, with the first), and is
// read only while that PO has pages missing: it can be a cover or our own walk
// sheet. A partner's PO is never read into it: it has a total of its own.
export interface Part { po: string; text: string; pages: number[]; first: boolean; whole: boolean; of: number }
const HEAD = /Blanket\s+Release\s+(\d{5,})\s*-\s*(\d+)\s*,\s*(\d+)\s+Page\s+(\d+)\s+of\s+(\d+)/i, OWN = /(?:Contract\/PO\s+Number|Blanket\s+Release)\s*(\d{5,})\s*-\s*(\d+)/i, FIRST = /Contract\/PO\s+Number\s*\d{5,}\s*-\s*\d+/i, PARTNER = /Purchase Order No/i;
export function splitPages(pages: string[]): Part[] {
  type Page = { i: number; n: number; text: string };
  const groups: { po: string; rev: string; of: number; own: Page[]; loose: Page[] }[] = [], front: Page[] = [];
  let last: (typeof groups)[number] | null = null;
  pages.forEach((p, i) => {
    const h = p.match(HEAD), m = h || p.match(OWN);
    if (!m) { (last ? last.loose : front).push({ i, n: 0, text: p }); return; }
    const po = `${m[1]}-${relKey(m[2])}`, rev = h ? h[3] : "", n = h ? Number(h[4]) : 0;
    let g = groups.find((x) => x.po === po && (!rev || !x.rev || x.rev === rev));
    if (!g) { g = { po, rev, of: 0, own: [], loose: [] }; groups.push(g); }
    g.rev = g.rev || rev; g.of = Math.max(g.of, h ? Number(h[5]) : 0);
    if (!n || !g.own.some((x) => x.n === n && x.text === p)) g.own.push({ i, n, text: p }); // (the same PO twice in one file is one PO)
    last = g;
  });
  if (!groups.length) return [{ po: "", text: pages.join(""), pages: pages.map((_, i) => i), first: false, whole: false, of: 0 }];
  groups[0].loose.unshift(...front);
  return groups.map((g) => {
    if (g.own.every((x) => x.n)) g.own.sort((a, b) => a.n - b.n || a.i - b.i);
    const whole = g.of > 0 && Array.from({ length: g.of }, (_, k) => k + 1).every((k) => g.own.some((x) => x.n === k));
    const all = whole ? g.own : [...g.own, ...g.loose.filter((x) => !PARTNER.test(x.text))];
    return { po: g.po, text: all.map((x) => x.text).join(""), pages: all.map((x) => x.i), first: g.own.some((x) => FIRST.test(x.text)), whole, of: g.of };
  });
}
// that PO's own pages as a file of its own; the whole file when it can't be cut
async function cut(file: File, pages: number[], name: string): Promise<File> {
  try {
    const { PDFDocument } = await import("pdf-lib");
    const src = await PDFDocument.load(await file.arrayBuffer()), out = await PDFDocument.create();
    for (const pg of await out.copyPages(src, pages)) out.addPage(pg);
    const bytes = await out.save(), ab = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(ab).set(bytes);
    return new File([ab], name, { type: "application/pdf" });
  } catch { return file; }
}
// (`back`: the number of a release that was canceled until just now)
export async function intakeReleasePdf(file: File, back = ""): Promise<PoIn[]> {
  let pages: string[] = [];
  try { pages = await readPages(file); } catch { return [{ kind: "error", message: `Couldn't open ${file.name}. Is it a PDF?` }]; }
  const parts = splitPages(pages), bad = (message: string): PoIn => ({ kind: "error", message });
  // pages without their first one: whose lines they are can't be read, or the
  // number was read wrong off one of them (a scan), and then neither is sure
  const lost = parts.filter((p) => p.po && !p.first), out: PoIn[] = [];
  const twinOf = (p: Part) => (p.first && p.of > 0 && !p.whole ? lost.find((x) => x.po.split("-")[0] === p.po.split("-")[0]) : undefined), told = new Set(parts.map(twinOf));
  for (const p of parts) {
    const twin = twinOf(p);
    if (told.has(p)) continue; // (said with the other one)
    if (lost.includes(p)) out.push(bad(`Page 1 of PO ${p.po} isn't in ${file.name}, so nothing was saved for it. Upload the whole PDF.`));
    else if (twin) out.push(bad(`The pages of ${file.name} have two PO numbers on them, ${p.po} and ${twin.po}, so nothing was saved. Upload the PDF NYCHA sent.`));
    else out.push(await intakeOne(p.text, parts.length > 1 ? await cut(file, p.pages, `Release ${p.po}.pdf`) : file, back));
  }
  const used = new Set(parts.flatMap((p) => p.pages));
  if (pages.some((p, i) => !used.has(i) && PARTNER.test(p))) out.push({ kind: "pact" }); // (a partner's PO came along in the same file)
  return out;
}
async function intakeOne(raw: string, file: File, back: string): Promise<PoIn> {
  let parsed: ParsedRelease | null = null;
  try { parsed = parseReleasePdfText(raw); } catch { /* said below */ }
  const ours = raw.match(/PROP-\d{4}-\d+/);
  if (!parsed || !parsed.contract || !parsed.rel) {
    if (/Purchase Order No/i.test(raw)) return { kind: "pact" };
    if (ours) return { kind: "proposal", number: ours[0] };
    return { kind: "error", message: raw.trim() ? `${file.name} doesn't read like a NYCHA PO: no contract and release number on it.` : `${file.name} is a picture of a page, so there is nothing to read. Upload the PDF NYCHA sent.` };
  }
  try { return await savePo(parsed, file, back); } catch { return { kind: "error", message: `Something went wrong saving ${poNumberOf(parsed.contract, parsed.rel)}. ${SIGNAL}` }; }
}

async function savePo(p: ParsedRelease, file: File, back = ""): Promise<PoIn> {
  const po = poNumberOf(p.contract, p.rel);
  const where = await contractFor(p.contract.trim());
  if (!where) return { kind: "error", message: `Couldn't look up contract ${p.contract}. Nothing was saved. ${SIGNAL}` };
  const prior = await releaseOf(where.twins, p.rel);
  if (prior === "error") return { kind: "error", message: `Couldn't check whether PO ${po} is already here. Nothing was saved. ${SIGNAL}` };
  if (prior?.received) return { kind: "paid", id: prior.id, po };
  // NYCHA changed it since: the copy from before that can't put the old lines back
  const has = Number(readWords(prior?.notes).rev) || 0;
  if (p.rev < has) return { kind: "error", message: `That is an older copy of PO ${po} (${p.rev ? `revision ${p.rev}` : "the first one"}). The PO has revision ${has} already, so nothing was changed.` };
  const hours = hoursOf(p.items);
  const waited = !!prior && isBlank(prior); // the office kept a row ready for this number: the PO only comes in now
  let id = prior?.id || "";
  // Its lines come to its total, as they do on every PO that is all there. When
  // they don't, a page is missing or didn't read, and what the PO has already
  // is not taken off it: all of it when the PDF has no total, its lines when
  // those do come to the total.
  const adds = p.whole && p.items.length > 0 && sameMoney(p.items.reduce((s, it) => s + it.amount, 0), p.total);
  let stays = false;
  if (prior && !waited && !adds) {
    const { data, error } = await sb().from("release_items").select("amount").eq("release_id", id);
    if (error) return { kind: "error", message: `Couldn't read what is on PO ${po} already. Nothing was saved. ${SIGNAL}` };
    const have = (data || []) as { amount: unknown }[];
    stays = p.whole ? have.length > 0 && sameMoney(have.reduce((s, x) => s + (Number(x.amount) || 0), 0), p.total) : have.length > 0 || Number(prior.amount) > 0;
  }
  if (prior) {
    // what NYCHA's PDF says wins; what it doesn't say (or the office wrote) stays
    const patch: Record<string, unknown> = { ...(stays && !p.whole ? {} : { amount: p.total }), ...(stays ? {} : { labor_hours: p.laborHours, labor_breakdown: hours.labor_breakdown }) };
    if (p.workOrders[0]) patch.ticket = p.workOrders[0];
    if (p.development) patch.location = p.development;
    if (p.street && !text(prior.address) && !text(prior.buildings)) { patch.address = p.street; patch.buildings = p.street; }
    if (prior.canceled) patch.canceled = false;
    if (waited) patch.created_at = new Date().toISOString();
    if (!(await writeRelease(id, patch))) return { kind: "error", message: `Couldn't save PO ${po}. ${SIGNAL}` };
  } else {
    const made = await createRelease({
      contract_id: where.contract.id, rel_number: relKey(p.rel), location: p.development, address: p.street, buildings: p.street,
      ticket: p.workOrders[0] || "", amount: p.total, labor_hours: p.laborHours, labor_breakdown: hours.labor_breakdown, ...NEW_ROW,
    });
    if (!made) return { kind: "error", message: `Couldn't save PO ${po}. ${SIGNAL}` };
    id = made.id;
  }
  const linesIn = stays ? "in" : await setLines(id, p.items);
  const pdfIn = await keepPdf(id, file);
  const done = await settlePo(id, { ordered: isoOf(p.orderDate), shipTo: p.street, person: p.person, nycha: linesIn === "in" && adds, back: (!!back && relKey(p.rel) === relKey(back)) || !!prior?.canceled, ...(linesIn === "in" && !stays && p.items.length ? { lines: "nycha" as const, rev: p.rev } : {}) });
  const missed = [linesIn === "failed" && "its lines didn't save", linesIn === "twice" && "its old lines are still on it next to the new ones, so an invoice would count both", !pdfIn && "the PDF didn't go up"].filter(Boolean).join(" and ");
  const note = [
    done.odd && `NYCHA's lines aren't the ones on ${done.proposal}, so look that it is the right proposal`,
    missed && `${missed}. Upload it again when the signal is better.`,
    adds || (stays && p.whole) ? "" : !p.whole ? `There is no total on this PDF, so pages are missing. ${stays ? "The PO's lines stay as they were" : "Its lines may not be all of them"}. Upload the whole PDF.`
      : p.items.length ? "Its lines don't add up to its total. Check them with Line items on the Releases tab." : "No lines could be read off it. Add them with Line items on the Releases tab.",
  ].filter(Boolean).join(" ");
  return {
    kind: prior && !waited ? "updated" : "made", id, contractId: prior?.contract_id || where.contract.id, po, place: p.development, work: done.work || linesSaid(p.items), lines: p.items.length,
    proposal: done.proposal, matched: done.matched, over: done.over, off: done.off, others: done.others, paper: done.paper, bare: done.bare, wasCanceled: !!prior?.canceled, note,
  };
}

// ---- just the number, no PDF yet ----
export type NumberIn =
  | { kind: "made"; id: string; po: string; paper: WoMade }                                        // the PO, made from the proposal
  | { kind: "tied"; id: string; po: string; lines: Tied["lines"]; off: string; paper: WoMade; paid: boolean } // it was here already (`off`: the proposal it had, waiting again)
  | { kind: "error"; message: string };
// What the portal has under that number already, for a person to look at before
// anything is written: a slip of the finger is another development's PO. Null
// when there is nothing, or only a row kept ready for that number. `from`: the
// other proposal it goes with (`swap`: its lines are that one's, and go with it;
// `back`: that one waits for its own PO again). `own`: it has lines of its own,
// NYCHA's, and they stay.
export interface Here { id: string; po: string; place: string; work: string; paid: boolean; canceled: boolean; from: string; swap: boolean; back: boolean; own: boolean; sure: boolean }
export async function whatIsAt(sheet: PoSheet, contract: PoContract, typed: string): Promise<Here | null | "error"> {
  const twins = await contractsFor(contract.number);
  const prior = twins ? await releaseOf(Array.from(new Set([contract.id, ...twins.map((c) => c.id)])), relKey(typed)) : "error";
  if (!prior || prior === "error") return prior;
  if (isBlank(prior)) return null;
  const po = await readPo(prior.id);
  if (!po) return "error";
  const from = po.sheet && po.sheet.id !== sheet.id ? po.sheet.number : "";
  return {
    id: prior.id, po: poNumberOf(contract.number, prior.rel_number), place: text(prior.location), work: workOf(prior, po.sheet) || linesSaid(po.lines), paid: !!prior.received, canceled: !!prior.canceled && !prior.received,
    from, swap: sameName(linesOf(prior), from), back: !!from && !sameJob(po.sheet!, sheet), own: po.lines.length > 0 && !linesOf(prior),
    sure: !from && !prior.received && !prior.canceled && sameMoney(prior.amount, sheet.total) && sheetDev(sheet, prior.location) === "same",
  };
}
// the proposal goes with a PO that is here already; a paid one only gets its name
export async function tieToPo(sheet: PoSheet, here: Here): Promise<NumberIn> {
  const failed: NumberIn = { kind: "error", message: `Couldn't tie the proposal to PO ${here.po}. ${SIGNAL}` };
  const po = await readPo(here.id);
  if (!po) return failed;
  const paid = !!po.release.received, had = po.sheet && po.sheet.id !== sheet.id ? po.sheet : null;
  if (paid && had) return { kind: "error", message: `PO ${here.po} is paid, and it goes with ${had.number}. Check the number.` };
  if (!paid && po.release.canceled && !(await writeRelease(here.id, { canceled: false }))) return failed;
  const waits = had && !sameJob(had, sheet) && !(await onOthers(po.release, po.tie === "number" ? { ...had, release_number: "" } : had)).length;
  const got = had ? await retie(po.release, had, po.tie, sheet) : await tie(po.release, sheet);
  return got ? { kind: "tied", id: here.id, po: here.po, lines: got.lines, off: waits ? had.number : "", paper: paid ? "already" : (await settlePo(here.id)).paper, paid } : failed;
}
export async function poFromSheet(sheet: PoSheet, contract: PoContract, typed: string): Promise<NumberIn> {
  const rel = relKey(typed), po = poNumberOf(contract.number, rel);
  const prior = await releaseOf([contract.id], rel);
  if (prior === "error") return { kind: "error", message: `Couldn't check whether PO ${po} is already here. Nothing was saved. ${SIGNAL}` };
  if (prior && !isBlank(prior)) return { kind: "error", message: `PO ${po} just came in from somewhere else. Try again.` };
  const got = await sheetItems(sheet.id, contract.id);
  if (!got) return { kind: "error", message: `Couldn't read the proposal's lines. Nothing was saved. ${SIGNAL}` };
  if (!got.items.length) return { kind: "error", message: "That proposal has no quantities yet. Fill them in on the Proposals tab first." };
  if (got.missing) return { kind: "error", message: `${got.missing} line${got.missing === 1 ? "" : "s"} on that proposal ${got.missing === 1 ? "isn't" : "aren't"} in the contract's price book any more. Open it on the Proposals tab and check its lines first.` };
  const place = sheetWhere(sheet);
  const row = { notes: writeWords(prior?.notes, { madeFrom: sheet.number, place }), location: text(sheet.development), address: place, buildings: place, ticket: "", amount: got.items.reduce((s, it) => s + it.amount, 0), ...hoursOf(got.items), ...NEW_ROW };
  const made = !prior ? await createRelease({ contract_id: contract.id, rel_number: rel, ...row })
    : (await writeRelease(prior.id, { ...row, created_at: new Date().toISOString() })) ? { ...prior, ...row } : null;
  if (!made) return { kind: "error", message: `Couldn't save PO ${po}. ${SIGNAL}` };
  // (tapped again, it finds the PO here and finishes it)
  if ((await setLines(made.id, got.items)) === "failed") return { kind: "error", message: `PO ${po} is saved, but its lines didn't go in. Check your signal and tap Make the PO again.` };
  if (!(await tie(made, sheet))) return { kind: "error", message: `PO ${po} is saved, but the proposal isn't tied to it yet. Check your signal and tap Make the PO again.` };
  return { kind: "made", id: made.id, po, paper: (await settlePo(made.id)).paper };
}
