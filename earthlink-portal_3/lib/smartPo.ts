// The smart PO reader: Claude reads the PO PDF itself and fills a fixed form.
// The rule-based reader (parsePactPo) still runs first — it is the cross-check
// (the PO number and the money must agree with what is printed) and the
// fallback when there is no API key, the call fails, or the answer doesn't
// add up. Server-only: needs ANTHROPIC_API_KEY.
import { z } from "zod";
import { isoDate, type PactPoFields } from "./parsePactPo";
import { splitPaperwork, taxRateOf, addsUp, fitsTotal } from "./paperwork";
import { HQS_SAID } from "./partnerSheet";

export const PoSchema = z.object({
  po_number: z.string().describe("The purchase order number exactly as printed, digits and dashes only, no 'PO' prefix. Empty if none."),
  po_date: z.string().describe("Date ordered as MM/DD/YYYY. Empty if none."),
  partner: z.string().describe("The company that issued the PO — the management company / owner LLC at the top or in Bill To. Not Earth Link."),
  bill_to: z.string().describe("The Bill To block as one line, parts separated by ', '. Empty if none."),
  service_address: z.string().describe("The job site street address with city, state and zip, as one line, parts separated by ', ' — WITHOUT the apartment. This is the Ship To block on partner POs."),
  apartment: z.string().describe("The apartment / unit the work is in, e.g. '3A'. When the PO names more than one, use the one its Unit code (like 0884-03A → 3A) points to. Empty if none."),
  contact: z.string().describe("The partner's contact person and/or phone for this job, if printed. Never Earth Link's own phone or email. Empty if none."),
  description: z.string().describe("What the work is, in the PO's own words: the Description field plus the work-row wording, joined, without labels, dates or form headings."),
  access_date: z.string().describe("The day the work is set for ('Access date', 'Scheduled'), as YYYY-MM-DD. Empty if the PO names none."),
  po_status: z.string().describe("A status stamp printed on the PO such as 'NOT APPROVED' or 'APPROVED'. Empty if none."),
  rows: z.array(z.object({
    description: z.string(),
    qty: z.number(),
    uom: z.string().describe("Unit of measure as printed (EACH, SF, LF, HOUR…) or empty."),
    unit_price: z.number(),
    property: z.string().describe("Property code column, if any."),
    unit: z.string().describe("Unit code column, if any."),
  })).describe("The priced work rows of the table, one per row, with wrapped lines joined into the row they belong to. Work only: never a Sales Tax, Tax, Subtotal or Total line, even when the PO prints it inside the table."),
  total: z.number().describe("The grand total printed on the PO (with its sales tax, when the PO adds tax). 0 if none."),
  warnings: z.array(z.string()).describe("Anything a person should double-check, in plain words: two apartments named, a total that doesn't add up, unreadable text. Empty when clean."),
});
export type SmartPo = z.infer<typeof PoSchema>;

export const SMART_PO_SYSTEM = `You read purchase orders (POs) that property-management partners send to Earth Link General Construction, a NYC contractor doing apartment repairs (plaster, paint, doors, floors, kitchens). Fill the form from the PO exactly as printed. Rules:
- Earth Link is the vendor ("To:" / "Vendor") — its address, phone and email are never the partner's. The partner is whoever issued the PO: the LLC or management company printed at the top and in Bill To (e.g. "boulevard together TENANT LLC", "Fairstead").
- Bill To and Ship To are often printed side by side as two columns. Bill To is the partner's office; Ship To is the job site (service address). Keep the apartment out of the address line and put it in "apartment".
- A Unit code like "0884-03A" means building 884, apartment 3A. When the address block names two apartments, the Unit code decides — and say so in warnings.
- "Access date" / "Scheduled" is the day the work is set for. "Date Required" and "Date Ordered" are not. The access date is a date, never a work row.
- The description is the "Description:" field plus its continuation lines, plus the work-row wording (which often repeats it, wrapped onto several lines) — joined into one plain sentence, without labels, dates, form headings or HPD ticket boilerplate stripped only if it is a label.
- When the PO calls the job HQS, pre-HQS, HSQ or NSPIRE (an inspection failure), that word stays at the start of the description: the price list goes by it.
- Money: read the rows and the total as printed. A PO priced at $1.00 (rows and total) is a placeholder — report 1 and do not invent prices. A "NOT APPROVED" stamp is normal for these partners; just report it.
- Sales tax, subtotal, total and balance lines are never rows, even when the PO prints them inside its table: Earth Link's invoice adds the sales tax itself, under the total.
- Never guess a field that is not on the page: leave it empty.`;

export type SmartRead = { fields: PactPoFields & { taxPct?: number }; readBy: "claude" | "rules"; note?: string };

const digits = (s: string) => String(s || "").replace(/\D/g, "");
const cents = (v: number) => Math.round((Number(v) || 0) * 100) / 100;

// Does Claude's answer come from this page at all? Only a made-up PO number,
// or an answer with nothing in it, sends the read back to the rules — Claude
// reads these POs better than the rules do, so everything else it says is
// kept, and anything odd about the money becomes a note on the job.
export function smartAgrees(s: SmartPo, text: string): string | null {
  const t = text.replace(/\s+/g, " ");
  if (!s.po_number.trim()) return "no PO number";
  if (!digits(t).includes(digits(s.po_number)) && !t.includes(s.po_number.trim())) return `PO number ${s.po_number} isn't printed on the page`;
  if (!s.partner.trim() && !s.service_address.trim() && !s.description.trim()) return "no partner, address or description";
  return null;
}
// things worth a note, never a rejection
export function smartNotes(s: SmartPo): string[] {
  const out: string[] = [];
  // the work rows against the total: a Sales Tax row the read carried is the
  // tax, not work, and a total with the PO's tax on it adds up
  const split = splitPaperwork(s.rows);
  const rate = taxRateOf(split.tax, split.workSum, { total: s.total });
  if (split.work.length > 0 && s.total > 1 && !addsUp(split.workSum, split.taxSum, s.total, rate)) out.push("The rows don't add up to the PO's printed total: check the money on Billing");
  if (s.rows.some((r) => r.qty < 0 || r.unit_price < 0)) out.push("A row has a negative quantity or price: check it");
  return out;
}

// Claude's answer laid over the rule read: Claude's field wins where it has
// one, the rules fill whatever it left empty.
export function mergeSmart(rules: PactPoFields & { taxPct?: number }, s: SmartPo): PactPoFields & { taxPct?: number } {
  const pick = (a: string, b: string) => (a && a.trim() ? a.trim() : b || "");
  // A Sales Tax (or Subtotal, Total) row Claude reported from inside the PO's
  // table is the PO's paperwork. It never becomes a work line: the invoice
  // adds the tax once, under the total. What it charged tells the job its rate.
  const all = s.rows.map((r) => ({ description: r.description.trim(), qty: Number(r.qty) || 0, unit_price: cents(r.unit_price), property: r.property || "", unit: r.unit || "", uom: r.uom || undefined }));
  const split = splitPaperwork(all);
  const rows = split.work.length ? split.work : rules.rows;
  const rowSum = rows.reduce((a, r) => a + cents(cents(r.unit_price) * (Number(r.qty) || 0)), 0);
  const taxRows = split.work.length ? split.taxSum : 0;
  const amount = s.total > 0 ? cents(s.total) : rules.amount || cents(rowSum + taxRows);
  // the PO's own rate: from the tax row Claude carried, or else the rules
  // read's, and either one only when it reproduces the PO's printed total
  const ownRate = split.work.length ? taxRateOf(split.tax, rowSum, { total: s.total > 0 ? s.total : undefined }) : undefined;
  const rulesRate = rules.taxPct !== undefined && (!(amount > 1) || fitsTotal(rowSum, rules.taxPct, amount)) ? rules.taxPct : undefined;
  const taxPct = ownRate ?? rulesRate;
  // a date in any shape Claude might write it — "2026-09-10", "9/10/2026"
  const accessDate = (/^\d{4}-\d{2}-\d{2}$/.test(s.access_date) ? s.access_date : "") || isoDate(s.access_date) || rules.accessDate || "";
  const warnings = [...new Set([...(rules.warnings || []), ...s.warnings.map((w) => w.trim()).filter(Boolean), ...smartNotes(s)])];
  return {
    ...rules,
    taxPct: undefined,
    po: pick(s.po_number, rules.po),
    poDate: pick(s.po_date, rules.poDate),
    partner: pick(s.partner, rules.partner),
    billBlock: pick(s.bill_to, rules.billBlock),
    address: pick(s.service_address, rules.address),
    punit: pick(s.apartment, rules.punit),
    contact: pick(s.contact, rules.contact),
    desc: ((d: string) => (HQS_SAID.test(`${rules.desc} ${rules.scope}`) && !HQS_SAID.test(d) ? `HQS: ${d}` : d))(pick(s.description, rules.desc)),
    rows, amount,
    rowsAddUp: rows.length === 0 || amount <= 1 || addsUp(rowSum, taxRows, amount, taxPct),
    readable: true,
    ...(taxPct !== undefined ? { taxPct } : {}),
    ...(accessDate ? { accessDate } : {}),
    ...(pick(s.po_status, rules.poStatus || "") ? { poStatus: pick(s.po_status, rules.poStatus || "").toUpperCase() } : {}),
    ...(warnings.length ? { warnings } : {}),
  };
}

export const smartConfigured = () => !!process.env.ANTHROPIC_API_KEY;
// A key made for one workspace needs nothing more. A key that spans
// workspaces has to say which one each request acts in — ANTHROPIC_WORKSPACE_ID.
export const smartWorkspace = () => (process.env.ANTHROPIC_WORKSPACE_ID || "").trim();
export async function smartClient(timeoutMs: number) {
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const ws = smartWorkspace();
  return new Anthropic({ timeout: timeoutMs, maxRetries: 0, ...(ws ? { defaultHeaders: { "anthropic-workspace-id": ws } } : {}) });
}
// what went wrong, in plain words — with what to do about it when it is the
// key, and the API's own words otherwise
export function smartErrorNote(e: unknown): string {
  const err = e as { status?: number; error?: { error?: { message?: string } }; message?: string } | null;
  const apiMsg = String(err?.error?.error?.message || "");
  const msg = apiMsg || (e instanceof Error ? e.message : "") || "unknown error";
  const aboutWorkspace = /workspace/i.test(msg);
  // the workspace id in Vercel is set and the API still won't have it: the id is the problem
  if (aboutWorkspace && smartWorkspace()) return "the workspace id in Vercel (ANTHROPIC_WORKSPACE_ID) was refused — check it against Settings → Workspaces in the Claude Console";
  if (err?.status === 401) return "Claude's key was refused — make a new key in the Claude Console and put it in Vercel as ANTHROPIC_API_KEY";
  if (err?.status === 403) return "Claude's key isn't allowed to do this — check the key's workspace and role in the Claude Console";
  if (err?.status === 429) return "Claude is busy right now (rate limit) — try again in a minute";
  if (aboutWorkspace) return "Claude's key isn't tied to a workspace — in the Claude Console make the key for one workspace, or add ANTHROPIC_WORKSPACE_ID in Vercel";
  if (/took too long/.test(msg)) return "the smart reader took too long";
  return `Claude couldn't read it (${msg.replace(/\s+/g, " ").slice(0, 140)})`;
}

// Only a partner purchase order is ever shown to Claude — never a NYCHA
// release, a payroll sheet, an invoice, a balance sheet, a photo. This is
// the gate every path goes through before the smart reader is even asked.
export const looksLikePactPo = (text: string): boolean => {
  const t = text || "";
  if (t.trim().length < 20) return false;
  if (/Blanket\s+Release/i.test(t) && /NYCHA|Supply\s+Management/i.test(t)) return false;
  if (/certified\s+payroll|WH-347|social\s+security|gross\s+wages|statement\s+of\s+compliance/i.test(t)) return false;
  if (/balance\s+sheet|profit\s+(?:and|&)\s+loss|income\s+statement|form\s+w-?[29]\b|1099/i.test(t)) return false;
  return /purchase\s*order|\bP\.?\s*O\.?\s*(?:no|#|number|:)|work\s*order/i.test(t);
};

// the call itself — swapped out in tests. Time-boxed: the server has 60
// seconds for the whole request, so a slow read gives way to the rules
// read rather than taking the PO down with it.
export const SMART_TIMEOUT_MS = 40_000;
export async function askClaude(pdf: Uint8Array, timeoutMs: number = SMART_TIMEOUT_MS): Promise<SmartPo | null> {
  const { zodOutputFormat } = await import("@anthropic-ai/sdk/helpers/zod");
  const client = await smartClient(timeoutMs);
  const res = await client.messages.parse({
    model: "claude-opus-5",
    max_tokens: 8000,
    // a one-page PO reads in a few seconds at high effort — well inside the
    // server's time limit, and worth it: this read becomes the job
    output_config: { effort: "high", format: zodOutputFormat(PoSchema) },
    system: SMART_PO_SYSTEM,
    messages: [{
      role: "user",
      content: [
        { type: "document", source: { type: "base64", media_type: "application/pdf", data: Buffer.from(pdf).toString("base64") } },
        { type: "text", text: "Fill the form from this purchase order." },
      ],
    }],
  });
  if (res.stop_reason === "refusal") return null;
  return res.parsed_output ?? null;
}

// The whole thing: rules first, Claude on top when it is switched on and its
// answer agrees with the page. Never throws — a failed smart read is a rules read.
export async function readPoSmart(
  pdf: Uint8Array, text: string, rules: PactPoFields & { taxPct?: number },
  ask: (pdf: Uint8Array, timeoutMs: number) => Promise<SmartPo | null> = askClaude,
  timeoutMs: number = SMART_TIMEOUT_MS,
): Promise<SmartRead> {
  if (!smartConfigured()) return { fields: rules, readBy: "rules" };
  if (!looksLikePactPo(text)) return { fields: rules, readBy: "rules", note: "not a partner PO — the smart reader is only shown POs" };
  if (timeoutMs < 8_000) return { fields: rules, readBy: "rules", note: "no time left in this request — use Re-read the PO to read it with Claude" };
  try {
    // the reader's own clock, so a hung call can never outlive the request
    const s = await Promise.race<SmartPo | null>([
      ask(pdf, timeoutMs),
      new Promise<null>((_, rej) => setTimeout(() => rej(new Error("the smart reader took too long")), timeoutMs + 2_000)),
    ]);
    if (!s) return { fields: rules, readBy: "rules", note: "the smart reader declined — used the rules read" };
    const why = smartAgrees(s, text);
    if (why) return { fields: rules, readBy: "rules", note: `the smart read didn't match the page (${why}) — used the rules read` };
    return { fields: mergeSmart(rules, s), readBy: "claude" };
  } catch (e) {
    return { fields: rules, readBy: "rules", note: `${smartErrorNote(e)} — used the rules read` };
  }
}
