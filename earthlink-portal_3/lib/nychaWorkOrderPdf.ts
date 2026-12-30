// The NYCHA work order: the paper the crew takes to the development and the
// super signs. Until now the office typed one up by hand for a PO ("Delivery
// invoice": what was delivered, tested and working, received by, signature).
// This is that paper for any NYCHA PO, work or delivery, set in our letterhead
// like the PACT work order (lib/workOrderPdf) and made from the release and
// the proposal it came from.
//
// It carries no prices, no hours and no line in dollars: what was done and
// what was handed over, nothing else. Every box is a real PDF form box, so a
// blank can still be typed in later on a phone or written in by hand. Only the
// signature is not a box: NYCHA signs on the line, never the portal for them.
//
// Always one page. The writing shrinks to fit its box; a long list of items
// takes two columns, and past what two columns hold the last row says how many
// more are listed on the PO. Pure: what goes on it in, bytes out.
import type { PDFFont } from "pdf-lib";
import { COMPANY } from "./company";
import { LOGO_RGB, type Rgb } from "./logoColors";
import { SMALLEST, fitBox, forgetMeasured, linesOf, manyLines, needs, oneLine } from "./workOrderPdf";
import type { PaperItem } from "./nychaPo";

export interface NychaPaper {
  poNumber: string;       // "2442583-494", or "" while NYCHA's PO is waited for
  proposal: string;       // "PROP-2026-270", or ""
  workOrder: string;      // NYCHA's own work order number, or ""
  dateCompleted: string;  // as it is printed, "Dec 28, 2026", or ""
  development: string;
  address: string;
  person?: string;        // who NYCHA's PO says to deliver to
  work: string;
  items: PaperItem[];
  listed?: boolean;       // those are the PO's own lines, so NYCHA's PO has all of them
  remarks: string;
}
export const NYCHA_SIGN_OFF = "I confirm that the work or delivery listed above was completed at the location shown.";
export const NYCHA_CHECKS = ["Work completed", "Items delivered", "Tested and working properly"] as const;

// "Work Order 2442583-494 Chelsea.pdf"; waiting for its number, the proposal's
const titled = (s: string) => (/[a-z]/.test(s) ? s : s.toLowerCase().replace(/(^|[\s\-/'.(])([a-z])/g, (_m, p: string, c: string) => `${p}${c.toUpperCase()}`));
const fileSafe = (s: string) => oneLine(s).replace(/[#?%&]+/g, "").replace(/[\\/:*"<>|]/g, "-").replace(/\s+/g, " ").trim();
export const nychaPaperName = (w: Pick<NychaPaper, "poNumber" | "proposal" | "development">): string => {
  const parts = ["Work Order", fileSafe(w.poNumber || w.proposal), fileSafe(titled(w.development))].filter(Boolean).join(" ");
  return `${parts.slice(0, 76).trim()}.pdf`;
};

const { ink: INK, muted: MUTED, brown: BROWN, teal: TEAL, green: GREEN, tan: TAN, cream: BAND, hair: HAIR } = LOGO_RGB;
const WHITE: Rgb = [1, 1, 1];
const EDGE: Rgb = [(TAN[0] + HAIR[0]) / 2, (TAN[1] + HAIR[1]) / 2, (TAN[2] + HAIR[2]) / 2];
// the page and its margins are the PACT paper's (its measuring counts on them)
const M = 54, RIGHT = 558, W = RIGHT - M, FLOOR = 86;

// how the items sit: rows down, one column or two, and what the last row says when they don't all fit
const BLANK_ROWS = 5, MOST_ROWS = 12;
export const layItems = (items: PaperItem[], listed = true): { rows: number; cols: 1 | 2; cells: PaperItem[] } => {
  if (items.length <= MOST_ROWS) return { rows: Math.max(BLANK_ROWS, items.length + (items.length > 0 && items.length < BLANK_ROWS ? 1 : 0)), cols: 1, cells: items };
  const room = MOST_ROWS * 2;
  if (items.length <= room) return { rows: Math.ceil(items.length / 2), cols: 2, cells: items };
  const left = items.length - (room - 1);
  return { rows: MOST_ROWS, cols: 2, cells: [...items.slice(0, room - 1), { qty: "", unit: "", what: `and ${left} more${listed ? ", as listed on the PO" : ""}` }] };
};

export async function buildNychaWorkOrderPdf(w: NychaPaper, logo?: Uint8Array): Promise<Uint8Array> {
  try {
    // measured first at its easiest spacing, then drawn with the room that is left
    // shared between the two writing boxes; a full page closes its gaps up
    let tight = 0;
    let at = await render(w, 0, tight, false, logo);
    while (at.bottom < FLOOR && tight < 1) { tight = Math.min(1, tight + 0.25); at = await render(w, 0, tight, false, logo); }
    // a lot written: more room for it before it prints too small to read easily
    const work = manyLines(w.work);
    if (work) while (tight < 1 && needs(at.helv, work, 8) > at.workBox + Math.max(0, at.bottom - FLOOR) * 0.7) { tight = Math.min(1, tight + 0.25); at = await render(w, 0, tight, false, logo); }
    const { doc } = await render(w, Math.max(0, at.bottom - FLOOR), tight, true, logo);
    return doc.save({ updateFieldAppearances: false });
  } finally { forgetMeasured(); }
}

async function render(w: NychaPaper, spare: number, tight: number, final: boolean, logo?: Uint8Array) {
  const { PDFDocument, PDFHexString, StandardFonts, TextAlignment, drawCheckMark, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const L = COMPANY.letterhead;
  doc.setTitle(nychaPaperName(w).replace(/\.pdf$/i, ""));
  doc.setAuthor(L.name);
  const helv = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const form = doc.getForm();
  const C = (c: Rgb) => rgb(c[0], c[1], c[2]);
  const page = doc.addPage([612, 792]);
  const space = (roomy: number, snug: number) => roomy + (snug - roomy) * tight;
  const putAt = (t: string, x: number, y0: number, size = 9.5, font: PDFFont = helv, color: Rgb = INK) => page.drawText(t, { x, y: y0, size, font, color: C(color) });
  const putR = (t: string, xr: number, y0: number, size: number, font: PDFFont, color: Rgb) => putAt(t, xr - font.widthOfTextAtSize(t, size), y0, size, font, color);
  const rule = (y0: number, x0 = M, x1 = RIGHT, thickness = 0.6, color: Rgb = HAIR) => page.drawLine({ start: { x: x0, y: y0 }, end: { x: x1, y: y0 }, thickness, color: C(color) });

  // ---- the boxes, as on the PACT paper: drawn on the page, the form field lying clear over them ----
  const CLEAR = { backgroundColor: undefined, borderColor: undefined, borderWidth: 0 };
  const fitLine = (v: string, width: number, most = 10.5) => {
    let size = most;
    while (size > 4 && helv.widthOfTextAtSize(v, size) > width) size -= 0.5;
    if (helv.widthOfTextAtSize(v, size) <= width) return size;
    return Math.max(0.01, Math.floor((width / helv.widthOfTextAtSize(v, 1)) * 100) / 100);
  };
  const textField = (name: string, value: string, x: number, y0: number, width: number, height: number, o: { right?: boolean; most?: number } = {}) => {
    const v = oneLine(value);
    const tf = form.createTextField(name);
    tf.addToPage(page, { x, y: y0, width, height, font: helv, textColor: C(INK), ...CLEAR });
    if (o.right) tf.setAlignment(TextAlignment.Right);
    tf.setFontSize(v ? fitLine(v, width - 2, o.most) : o.most ?? 10.5);
    if (v) tf.setText(v);
  };
  // an item's words on its line: small when it is long, and past what can still
  // be read, cut at a word (the PO has the rest of it)
  const EASY = 6.5;
  const shortened = (value: string, width: number) => {
    const v = oneLine(value), wide = (t: string) => helv.widthOfTextAtSize(t, EASY) > width - 2;
    if (!wide(v)) return v;
    const words = v.split(" ");
    while (words.length > 1 && wide(`${words.join(" ")}...`)) words.pop();
    return `${words.join(" ").replace(/[,;:.\s]+$/, "")}...`;
  };
  const lineField = (name: string, value: string, x: number, under: number, width: number, right = false) => {
    rule(under, x, x + width, 0.75, EDGE);
    textField(name, value, x, under + 0.75, width, 15, { right });
  };
  const area = (name: string, v: string, top: number, height: number) => {
    page.drawRectangle({ x: M, y: top - height, width: W, height, color: C(WHITE), borderColor: C(EDGE), borderWidth: 0.6 });
    const tf = form.createTextField(name);
    tf.enableMultiline();
    tf.addToPage(page, { x: M + 3, y: top - height + 3, width: W - 6, height: height - 6, font: helv, textColor: C(INK), ...CLEAR });
    const size = v ? fitBox(helv, v, height) || SMALLEST : 10;
    tf.setFontSize(size);
    if (!v) return;
    const lines = final ? linesOf(helv, v, size) : null;
    if (!lines) { tf.setText(v); return; }
    tf.setText(lines.join("\n"));
    tf.updateAppearances(helv);
    tf.acroField.setValue(PDFHexString.fromText(v));
  };
  const SQ = 10;
  const tick = (name: string, x: number, y0: number) => {
    page.drawRectangle({ x, y: y0, width: SQ, height: SQ, color: C(WHITE), borderColor: C(EDGE), borderWidth: 0.9 });
    const cb = form.createCheckBox(name);
    cb.addToPage(page, { x, y: y0, width: SQ, height: SQ, textColor: C(INK), ...CLEAR });
    cb.updateAppearances((_f, wd) => {
      const { width, height } = wd.getRectangle();
      return { on: drawCheckMark({ x: width / 2, y: height / 2, size: Math.min(width, height) / 2, thickness: 1.5, color: C(INK) }), off: [] };
    });
  };

  // ---- letterhead ----
  let y = 750;
  const ctr = (t: string, size: number, font: PDFFont, color: Rgb) => putAt(t, (612 - font.widthOfTextAtSize(t, size)) / 2, y, size, font, color);
  if (logo) {
    try {
      const img = await doc.embedPng(logo);
      const h = 30, lw = (img.width / img.height) * h;
      page.drawImage(img, { x: (612 - lw) / 2, y: y - h + 8, width: lw, height: h });
      y -= h + 7;
    } catch { /* an unreadable logo: the letterhead in text only */ }
  }
  ctr(L.name, 14.5, bold, BROWN);
  y -= 15;
  ctr(L.address, 8.5, helv, MUTED);
  y -= 11.5;
  ctr(L.phones.replace(/^Phone:\s*/, "").replace(/\s*\|\s*/g, "  ·  "), 8.5, helv, MUTED);
  y -= 11.5;
  ctr(L.emails.replace(/^Email:\s*/, "").replace(/\s*\|\s*Office Email:\s*/, "  ·  "), 8.5, helv, MUTED);
  y -= 10;
  page.drawRectangle({ x: M, y: y - 1.25, width: W / 2, height: 2.5, color: C(TEAL) });
  page.drawRectangle({ x: M + W / 2, y: y - 1.25, width: W / 2, height: 2.5, color: C(GREEN) });

  // ---- the title, with NYCHA's numbers and the day beside it ----
  const top = y, META_W = 128;
  const meta = (label: string, name: string, value: string, under: number) => {
    lineField(name, value, RIGHT - META_W, under, META_W, true);
    putR(label, RIGHT - META_W - 8, under + 3, 7.5, bold, TAN);
  };
  meta("PO NUMBER", "PO Number", w.poNumber, top - 21);
  meta("NYCHA WORK ORDER #", "NYCHA Work Order", w.workOrder, top - 41);
  meta("DATE COMPLETED", "Date Completed", w.dateCompleted, top - 61);
  putAt("WORK ORDER FOR NYCHA", M, top - 19, 8.5, bold, TEAL);
  putAt("COMPLETION SIGN OFF", M, top - 41, 20, bold, BROWN);
  const from = oneLine(w.proposal), who = oneLine(w.person || "");
  // (a long name is let go before it runs into the numbers beside it)
  const beneath = [["Work done or items delivered", from && `Proposal ${from}`, who && `For ${who}`], [from && `Proposal ${from}`, who && `For ${who}`], [from && `Proposal ${from}`]].map((x) => x.filter(Boolean).join("  ·  "));
  putAt(beneath.find((t) => helv.widthOfTextAtSize(t, 8.5) <= W - META_W - 100) || "", M, top - 57, 8.5, helv, MUTED);
  y = top - 71;

  // ---- where, in a band ----
  const BAND_H = 42;
  page.drawRectangle({ x: M, y: y - BAND_H, width: W, height: BAND_H, color: C(BAND) });
  let bx = M + 10;
  for (const [label, name, value, bw] of [["DEVELOPMENT", "Development", w.development, 186], ["ADDRESS", "Address", w.address, 284]] as [string, string, string, number][]) {
    putAt(label, bx, y - 12, 7.5, bold, TAN);
    page.drawRectangle({ x: bx, y: y - 36, width: bw, height: 20, color: C(WHITE), borderColor: C(EDGE), borderWidth: 0.6 });
    textField(name, value, bx + 3, y - 35, bw - 6, 18);
    bx += bw + 14;
  }
  y -= BAND_H;

  const heading = (n: number, title: string, help: string) => {
    y -= space(18, 13);
    putAt(`${n}.  ${title}`, M, y, 9, bold, TEAL);
    if (help) putR(help, RIGHT, y, 8.5, helv, MUTED);
    rule(y - 5);
    y -= space(13, 9);
  };

  // 1. what the work is
  heading(1, "DESCRIPTION OF WORK", "What was done or delivered");
  const workBox = space(48, 34) + spare * 0.7;
  area("Description of Work", manyLines(w.work), y, workBox);
  y -= workBox;

  // 2. what was put in or handed over
  heading(2, "ITEMS AND MATERIALS", "Installed or delivered");
  const { rows, cols, cells } = layItems(w.items, w.listed);
  const ROW = rows <= BLANK_ROWS + 1 ? space(17, 15) : rows <= 9 ? space(15, 13.5) : 13;
  const GAP = 16, CW = cols === 1 ? W : (W - GAP) / 2, QTY = cols === 1 ? 46 : 32, UNIT = cols === 1 ? 52 : 36;
  y -= 2;
  for (let c = 0; c < cols; c += 1) {
    const x = M + c * (CW + GAP);
    putAt("QTY", x + 1, y - 6, 7, bold, TAN);
    putAt("UNIT", x + QTY + 6, y - 6, 7, bold, TAN);
    putAt("DESCRIPTION", x + QTY + UNIT + 12, y - 6, 7, bold, TAN);
  }
  y -= 9;
  for (let c = 0; c < cols; c += 1) {
    const x = M + c * (CW + GAP);
    for (let r = 0; r < rows; r += 1) {
      const it = cells[c * rows + r] || { qty: "", unit: "", what: "" }, n = c * rows + r + 1, under = y - (r + 1) * ROW;
      const most = ROW < 14 ? 8.5 : 9.5;
      rule(under, x, x + QTY, 0.6, EDGE);
      rule(under, x + QTY + 5, x + QTY + 5 + UNIT, 0.6, EDGE);
      rule(under, x + QTY + UNIT + 10, x + CW, 0.6, EDGE);
      textField(`Quantity ${n}`, it.qty, x, under + 0.5, QTY, ROW - 1.5, { most });
      textField(`Unit ${n}`, it.unit, x + QTY + 5, under + 0.5, UNIT, ROW - 1.5, { most });
      textField(`Item ${n}`, shortened(it.what, CW - QTY - UNIT - 11), x + QTY + UNIT + 11, under + 0.5, CW - QTY - UNIT - 11, ROW - 1.5, { most });
    }
  }
  y -= rows * ROW;

  // 3. how it stands, ticked on the job
  heading(3, "STATUS", "Check all that apply");
  let tx = M;
  for (const t of NYCHA_CHECKS) {
    tick(t, tx, y - SQ);
    putAt(t, tx + SQ + 6, y - SQ + 1.8);
    tx += SQ + 6 + helv.widthOfTextAtSize(t, 9.5) + 34;
  }
  y -= SQ;

  // 4. anything to add
  heading(4, "REMARKS", "");
  const remarksBox = space(28, 22) + spare * 0.3;
  area("Remarks", manyLines(w.remarks), y, remarksBox);
  y -= remarksBox;

  // 5. NYCHA's word that it was done
  heading(5, "NYCHA SIGN OFF", "");
  putAt(NYCHA_SIGN_OFF, M, y - 8, 9, helv, MUTED);
  const SPLIT = 300, COL2 = M + SPLIT + 24;
  let under = y - 8 - space(25, 21);
  lineField("Received By", "", M, under, SPLIT);
  putAt("RECEIVED BY (NYCHA NAME AND TITLE)", M, under - 10, 7.5, bold, TAN);
  lineField("Date Signed", "", COL2, under, RIGHT - COL2);
  putAt("DATE", COL2, under - 10, 7.5, bold, TAN);
  under -= space(36, 31);
  rule(under, M, M + SPLIT, 0.9, EDGE);
  putAt("NYCHA SIGNATURE", M, under - 10, 7.5, bold, TAN);
  lineField("Earth Link Crew", "", COL2, under, RIGHT - COL2);
  putAt("EARTH LINK CREW", COL2, under - 10, 7.5, bold, TAN);
  const bottom = under - 12;

  rule(72);
  putAt(L.footer, (612 - helv.widthOfTextAtSize(L.footer, 8)) / 2, 58, 8, helv, MUTED);
  if (final) form.updateFieldAppearances(helv);
  return { doc, bottom, helv, workBox };
}
