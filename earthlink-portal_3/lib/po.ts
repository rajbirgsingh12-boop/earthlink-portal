// One PO is one job. "8388", "PO 8388", "#8388", "PO-08388" and "8388 " are
// the same PO, so every door a PO can come through — the phone, the email
// intake, a typed job, a folder — matches on this stripped form. And when
// the number was misread or missing, the same place for the same money is
// still the same job.

import { onPartnerSheet } from "./partnerSheet";

export const normPo = (v: string | null | undefined): string =>
  String(v || "").toLowerCase()
    // every label in front of the number goes: "Purchase Order No: 4471" → "4471"
    .replace(/^\s*(?:(?:purchase\s*order|p\.?\s*o\.?|work\s*order|w\.?o\.?|order|no\.?|number|#)\s*[:#.\-–]*\s*)+/i, "")
    .replace(/[^a-z0-9]/g, "")
    .replace(/^0+(?=[a-z0-9])/, "");

export const samePo = (a: string | null | undefined, b: string | null | undefined): boolean => {
  const x = normPo(a), y = normPo(b);
  return !!x && x === y;
};

// "756 Stanley Avenue, Brooklyn" and "756 stanley ave" are one address
export const normAddr = (v: string | null | undefined): string =>
  String(v || "").toLowerCase()
    .replace(/\b(?:apartment|apt\.?|unit|#)\s*[\w-]+/g, "")
    .replace(/\bavenue\b/g, "ave").replace(/\bstreet\b/g, "st").replace(/\bboulevard\b/g, "blvd")
    .replace(/\broad\b/g, "rd").replace(/\bplace\b/g, "pl").replace(/\bdrive\b/g, "dr").replace(/\bcourt\b/g, "ct")
    .replace(/\bparkway\b/g, "pkwy").replace(/\bterrace\b/g, "ter").replace(/\blane\b/g, "ln")
    .replace(/\b(?:east|e)\b/g, "e").replace(/\b(?:west|w)\b/g, "w").replace(/\b(?:north|n)\b/g, "n").replace(/\b(?:south|s)\b/g, "s")
    .replace(/[^a-z0-9]/g, "");

export type PoLike = {
  po_number?: string | null; job_number?: string | null;
  address?: string | null; property_unit?: string | null; amount?: number | string | null; canceled?: boolean | null;
};
export type PoProbe = { po?: string | null; address?: string | null; property_unit?: string | null; amount?: number | null };

export const sameSite = (a: PoLike, b: PoProbe): boolean => {
  const x = normAddr(a.address), y = normAddr(b.address);
  if (x.length < 6 || y.length < 6) return false;
  if (!(x === y || x.startsWith(y) || y.startsWith(x))) return false;
  if (normAddr(a.property_unit) !== normAddr(b.property_unit)) return false;
  const am = Number(a.amount || 0), bm = Number(b.amount || 0);
  return bm > 0 && Math.abs(am - bm) < 0.02;
};

// the job this PO already is, if any — a live job before a canceled one
export function findDupe<T extends PoLike>(rows: T[], probe: PoProbe): T | undefined {
  const ordered = [...rows.filter((r) => !r.canceled), ...rows.filter((r) => !!r.canceled)];
  if (probe.po && normPo(probe.po)) {
    const byPo = ordered.find((r) => samePo(r.po_number, probe.po) || samePo(r.job_number, probe.po));
    if (byPo) return byPo;
  }
  if (probe.address) return ordered.find((r) => sameSite(r, probe));
  return undefined;
}

// the columns findDupe needs — one select shared by every path
export const DUPE_COLS = "id,po_number,job_number,address,property_unit,amount,canceled,attachments,description,start_date,work_done,notes";

// ---------- whose letter it is ----------
// One of our own letters names the person at the office, not always the
// company. A company said in the letter's own Bill To comes first; then the one
// partner every earlier job billed to that office had. Two partners share an
// office, so there the earlier jobs at the same building say whose it is, and
// when they can't, the box stays empty for a person: whose job it is decides
// whose prices it gets.
export type BilledJob = { partner?: string | null; bill_to?: string | null; address?: string | null };
const inWords = (v: string | null | undefined): string => ` ${String(v || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
export function borrowPartner(letter: { billBlock: string; address?: string }, prior: BilledJob[]): string {
  const jobs = prior.filter((p) => (p.partner || "").trim() && !/^\s*test\b/i.test(p.partner || ""));
  // "Boulevard Together LLC" and "BOULEVARD TOGETHER TENANT LLC" are one partner
  const who = (p: BilledJob): string => (onPartnerSheet({ partner: p.partner }) ? (/st\w{1,3}d/i.test(p.partner || "") ? "fairstead" : "boulevard")
    : inWords(p.partner).replace(/ (?:llc|inc|corp|co|lp|the)(?= )/g, "").trim());
  // the way most of its jobs write it
  const most = (xs: BilledJob[]): string => {
    const n = new Map<string, number>();
    for (const x of xs) n.set((x.partner || "").trim(), (n.get((x.partner || "").trim()) || 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "";
  };
  const only = (xs: BilledJob[]): string => (new Set(xs.map(who)).size === 1 ? most(xs) : "");
  const block = inWords(letter.billBlock);
  const lines = letter.billBlock.split(/[\n,]/).map((l) => l.replace(/^\s*(?:c\s*\/\s*o|care\s+of|attn\b\.?:?|attention\b:?)\s*/i, "").trim()).filter((l) => onPartnerSheet({ partner: l }));
  const saidAll = jobs.filter((p) => inWords(p.partner).length > 5 && block.includes(inWords(p.partner))).sort((a, b) => inWords(b.partner).length - inWords(a.partner).length);
  if (new Set([...saidAll.map(who), ...lines.map((l) => who({ partner: l }))]).size > 1) return "";
  if (saidAll[0]) return (saidAll[0].partner || "").trim();
  const line = lines[0];
  // (a full company name stays as the letter writes it; a nickname, or a line with a person and a street in it, takes the name its jobs have)
  if (line) return /\b(?:llc|inc|corp|lp)\b\.?$/i.test(line) && !/\d/.test(line) ? line : most(jobs.filter((p) => who(p) === who({ partner: line }))) || (/\d/.test(line) ? "" : line);
  // (whole-number match: "10 Bank Street" must not hit "110 Bank Street", and "10 Bank St" is it too)
  const street = (letter.billBlock.match(/\d+\s+[A-Za-z .]+/)?.[0] || "").trim().replace(/([a-z])\s+(?:st|street|ave|avenue|rd|road|blvd|boulevard|pl|place|dr|drive|ln|lane)\.?$/i, "$1");
  if (!street) return "";
  const re = new RegExp(`(^|[^0-9])${street.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9])`, "i");
  const there = jobs.filter((p) => re.test(p.bill_to || ""));
  const site = normAddr((letter.address || "").split(",")[0]);
  // (a company can be named after its building: "75 Lewis Avenue LLC")
  return only(there) || (site.length >= 6 ? only(there.filter((p) => normAddr((p.address || "").split(",")[0]) === site || normAddr(p.partner || "").startsWith(site))) : "");
}
