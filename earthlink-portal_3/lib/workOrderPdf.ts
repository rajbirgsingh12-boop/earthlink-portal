// The PACT maintenance work order. The partners (Blvd and the others) hand the
// crew a paper "maintenance work order" to fill in at the apartment; this is
// the same form, the same five parts in the same order, set in our letterhead
// and the logo's colors like the invoice and the proposal, and typed in on the
// portal instead of written by hand.
//
// Every box on it stays a real PDF form box. What was typed on the portal is
// already in them, and whatever was left blank can still be filled in later on
// a phone or in any PDF app, or printed and written in by hand. The one place
// that is not a box is the tenant's signature: the tenant signs on that line,
// on the paper or on the screen, never the portal for them.
//
// It is always one page. A long description or long notes print smaller to fit
// their box, and so does a long name or address on its line; nothing runs
// onto a second page and nothing is cut off. Pure: what was typed in, bytes
// out. The page fetches the logo and saves the file.
import type { PDFFont } from "pdf-lib";
import { COMPANY } from "./company";
import { LOGO_RGB, type Rgb } from "./logoColors";
import { pdfSafeText } from "./photoPdf";

// the kinds of work on the partner's form, in the form's own order
export const WORK_TYPES = [
  "Plumbing", "Electrical", "Doors / Locks", "Cabinets", "Painting",
  "Plaster / Drywall", "Carpentry", "General Repairs", "Cleaning", "Preventive Maintenance",
] as const;
export const WORK_STATUSES = ["Pending", "In Progress", "Completed", "On Hold", "Requires Follow-Up"] as const;
export type WorkStatus = (typeof WORK_STATUSES)[number];
// the tenant's line, word for word as the partner's form prints it
export const ACKNOWLEDGMENT =
  "I acknowledge that the maintenance work listed above has been performed or that the maintenance worker has accessed the unit to address the reported issue.";

export interface WorkOrder {
  partner: string;
  poNumber: string;
  dateCompleted: string;   // as it is printed, e.g. "Dec 8, 2026", or ""
  building: string;
  apartment: string;
  tenantPhone: string;
  types: string[];         // names from WORK_TYPES
  other: string;           // the "Other:" line
  description: string;
  additional: "" | "Yes" | "No";
  additionalWhy: string;
  status: "" | WorkStatus;
  notes: string;
  tenantName: string;
  signedDate: string;      // as it is printed, or ""
  workerName: string;
}

export const BLANK_WORK_ORDER: WorkOrder = {
  partner: "", poNumber: "", dateCompleted: "", building: "", apartment: "", tenantPhone: "",
  types: [], other: "", description: "", additional: "", additionalWhy: "",
  status: "", notes: "", tenantName: "", signedDate: "", workerName: "",
};

// A phone turns a typed "--" into a long dash. Our papers print the plain
// hyphen, so every long dash that comes in goes out as one.
const plainDash = (s: string) => s.replace(/[\u2013\u2014]/g, "-");
// one line, as Helvetica can print it (this and the measuring below are also what the NYCHA paper, lib/nychaWorkOrderPdf, is set with)
export const oneLine = (s: string) => plainDash(pdfSafeText(s || "")).replace(/ {2,}/g, " ").trim();
// several lines: pdfSafeText makes a line break a space, so each line goes
// through on its own and the breaks that were typed stay where they were. A
// run of empty lines (a phone's stray returns) closes to one: it would only
// take room from the words
export const manyLines = (s: string) =>
  (s || "").split(/\r\n|\r|\n/).map((ln) => plainDash(pdfSafeText(ln)).replace(/\s+$/, "")).join("\n").replace(/\n{3,}/g, "\n\n").replace(/^\n+|\n+$/g, "");
// the PO number by itself: it is sometimes typed with "PO#" on the front, and
// the box it goes in already says PO NUMBER
const poOf = (po: string) => oneLine(po).replace(/^P\.?O\.?\s*(?:#|No\.?)?\s*(?=\d)/i, "");

// "Work Order 816 Ashford Street 2E.pdf": the street (a building typed with its
// city after a comma loses the city) and the apartment; with no building, the
// PO; with neither, just "Work Order.pdf". What a file name can't carry comes
// out the way it does for the invoice and the photos: "#?%&" dropped (a web
// address ends at them, so the copy kept on the job drops them too), slashes,
// colons and quotes turned into "-".
const fileSafe = (s: string) =>
  plainDash(s || "").replace(/[#?%&]+/g, "").replace(/[\\/:*"<>|]/g, "-").replace(/\s+/g, " ").trim();
export const workOrderFileName = (w: WorkOrder): string => {
  const street = fileSafe((w.building || "").split(",")[0]);
  const po = fileSafe(poOf(w.poNumber));
  const where = street ? [street, fileSafe(w.apartment)].filter(Boolean).join(" ") : po ? `PO ${po}` : "";
  // (a cut that lands in the middle of an emoji drops the half that is left)
  const cut = where.slice(0, 80 - "Work Order .pdf".length).replace(/[\ud800-\udbff]$/, "").trim();
  return cut ? `Work Order ${cut}.pdf` : "Work Order.pdf";
};

const { ink: INK, muted: MUTED, brown: BROWN, teal: TEAL, green: GREEN, tan: TAN, cream: BAND, hair: HAIR } = LOGO_RGB;
const WHITE: Rgb = [1, 1, 1];
// the edge of a box and the line under a blank: halfway between the copper of
// the labels and the hairline, dark enough to print, light enough that what is
// written on it reads first
const EDGE: Rgb = [(TAN[0] + HAIR[0]) / 2, (TAN[1] + HAIR[1]) / 2, (TAN[2] + HAIR[2]) / 2];
// the lowest anything may print: clear air above the footer rule at 72
const FLOOR = 86;
// the page's margins: an inch less a quarter on each side
const M = 54, RIGHT = 558, W = RIGHT - M;
// the smallest the writing in a box should print before the page makes room
const EASY = 7;

// ---- how much the three writing boxes hold ----
// The writing boxes run the full width, their text 4pt in from the edge (the
// field sits 3 in, its text 1 more). Their lines break the way pdf-lib
// breaks them when it draws the box: the longest piece that ends before a
// space and is narrower than the box. That is counted here without pdf-lib's
// own way of measuring the whole rest of the text again for every word,
// which takes most of a minute on a page-long description: a longer piece is
// never narrower, so the place to break is found by halving. A word wider
// than the box can't be broken, so that size doesn't fit at all.
const IN = 4, TEXT_W = W - 2 * IN;
// the lines themselves, or null when a word is wider than the box at that size
export const linesOf = (font: PDFFont, v: string, size: number): string[] | null => {
  const out: string[] = [];
  for (const para of v.split("\n")) {
    let rest: string | undefined = para;
    while (rest !== undefined) {
      let at: number = rest.length;
      if (font.widthOfTextAtSize(rest, size) >= TEXT_W) {
        // the spaces it may break at (never the very first character)
        const cuts: number[] = [];
        for (let i = 1; i < rest.length; i++) if (/\s/.test(rest[i])) cuts.push(i);
        // cuts[lo] still fits (or there is none), cuts[hi] doesn't
        let lo = -1, hi = cuts.length;
        while (hi - lo > 1) {
          const mid = (lo + hi) >> 1;
          if (font.widthOfTextAtSize(rest.slice(0, cuts[mid]), size) < TEXT_W) lo = mid; else hi = mid;
        }
        if (lo < 0) return null;
        at = cuts[lo];
      }
      out.push(rest.slice(0, at));
      rest = rest.slice(at) ? rest.slice(at).trim() : undefined;
    }
  }
  return out;
};
const lineCount = (font: PDFFont, v: string, size: number): number => linesOf(font, v, size)?.length ?? Infinity;
// the height a box needs to hold its text at a size: pdf-lib's line height
// for every line, the last line's tails, and the edges. The room is shared
// out many times over while a page settles, always over the same three
// texts, so each text is measured once a size per work order (the store is
// emptied when the PDF is done).
const measured = new Map<string, number>();
export const forgetMeasured = () => measured.clear();
export const needs = (font: PDFFont, v: string, size: number) => {
  if (!v) return 0;
  const key = `${font.name} ${size} ${v}`;
  const known = measured.get(key);
  if (known !== undefined) return known;
  const h = font.heightAtSize(size);
  const n = lineCount(font, v, size) * (h + h * 0.2) + (h - font.heightAtSize(size, { descender: false })) + 2 * IN;
  measured.set(key, n);
  return n;
};
// The sizes the writing can print at, largest first: by half points from 10
// down to 3, then finer below that. Small print can still be read, zoomed in
// on the PDF if it comes to that; writing cut off at the foot of its box
// can't be read at all, so a box goes on getting smaller until all of it
// fits. At the very smallest a box holds hundreds of lines.
const SIZES: number[] = [];
for (let s = 100; s >= 30; s -= 5) SIZES.push(s / 10);
for (let s = 275; s >= 100; s -= 25) SIZES.push(s / 100);
for (let s = 9; s >= 2; s -= 1) SIZES.push(s / 10);
export const SMALLEST = SIZES[SIZES.length - 1];
// The largest of those sizes that `fits`, or 0 when not even the smallest
// does (so a box that can't hold its writing always ranks below one that
// can). Writing only gets easier to fit as it gets smaller, so the size is
// found by halving rather than trying every one.
const largest = (fits: (size: number) => boolean): number => {
  if (fits(SIZES[0])) return SIZES[0];
  let lo = 0, hi = SIZES.length - 1;
  if (!fits(SIZES[hi])) return 0;
  // SIZES[lo] doesn't fit, SIZES[hi] does
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (fits(SIZES[mid])) hi = mid; else lo = mid;
  }
  return SIZES[hi];
};
// the largest size a box of this height holds all of its writing at, or 0
export const fitBox = (font: PDFFont, v: string, height: number) => largest((size) => needs(font, v, size) <= height);
// the largest size a text's longest word fits the width at (a long web
// address can't be broken): no amount of height prints it any larger
const widest = (font: PDFFont, v: string) => largest((size) => needs(font, v, size) < Infinity);
// what goes in the three boxes: the description, the explanation under a Yes,
// and the notes, each with the line breaks that were typed
const writingOf = (wo: WorkOrder) => [manyLines(wo.description), manyLines(wo.additionalWhy), manyLines(wo.notes)];
// The three writing boxes: their own heights, plus their share of the room
// left on the page (the description the most, it is what the form is for).
// A box with more written in it than its height holds borrows from the other
// two, down to what their own writing needs and never below a line of room,
// at the largest size all three can then print at. When everything fits,
// every box keeps its own height.
const shareRoom = (font: PDFFont, texts: string[], spare: number): number[] => {
  const writing = [
    { v: texts[0], h: 40 + spare * 0.45, min: 30 },
    { v: texts[1], h: 24 + spare * 0.2, min: 20 },
    { v: texts[2], h: 30 + spare * 0.35, min: 22 },
  ];
  for (const b of writing) b.h = Math.max(b.min, b.h);
  const total = writing.reduce((a, b) => a + b.h, 0);
  // a box held small by its width is sized at that size, so it doesn't hold the other two down with it
  const caps = writing.map((b) => widest(font, b.v));
  const reqAt = (size: number) => writing.map((b, i) => Math.max(b.min, needs(font, b.v, Math.min(size, caps[i] || size))));
  const size = largest((s) => reqAt(s).reduce((a, r) => a + r, 0) <= total);
  if (size) {
    const req = reqAt(size);
    const used = req.reduce((a, r) => a + r, 0);
    // what is left goes back to the boxes that gave, in proportion to what each gave
    const gave = writing.reduce((a, b, i) => a + Math.max(0, b.h - req[i]), 0);
    return writing.map((b, i) => (req[i] >= b.h || gave <= 0 ? req[i] : req[i] + (b.h - req[i]) * ((total - used) / gave)));
  }
  // More written than the page can hold even at the smallest size (hundreds
  // of lines): each box keeps a line of room and the rest goes to the boxes
  // in proportion to what they hold.
  const over = writing.map((b) => Math.min(total, Math.max(b.min, needs(font, b.v, SMALLEST))) - b.min);
  const room = total - writing.reduce((a, b) => a + b.min, 0);
  const want = over.reduce((a, o) => a + o, 0);
  return writing.map((b, i) => b.min + (want > 0 ? over[i] * (room / want) : 0));
};
// the smallest size the writing will print at, with the boxes at these heights
const printSize = (font: PDFFont, texts: string[], heights: number[]) =>
  Math.min(10, ...texts.map((v, i) => {
    const size = v ? fitBox(font, v, heights[i]) : 10;
    // (a box already as large as its width lets it print doesn't count against the page)
    return size && size >= widest(font, v) ? 10 : size;
  }));

export async function buildWorkOrderPdf(w: WorkOrder, logo?: Uint8Array): Promise<Uint8Array> {
  try { return await buildIt(w, logo); } finally { measured.clear(); }
}
async function buildIt(w: WorkOrder, logo?: Uint8Array): Promise<Uint8Array> {
  // Drawn first only to measure where the page ends with the three writing
  // boxes at their own heights; the real drawing shares whatever room is left
  // above the footer among them. So the page always ends at the same place,
  // full but never over, with the logo or without it.
  const roomy = await render(w, 0, 0, false, logo);
  const texts = writingOf(w);
  let tight = 0;
  let spare = roomy.bottom - FLOOR;
  // A lot written: rather than print it smaller than reads easily, the gaps
  // between the parts close up, a step at a time and only as far as it
  // takes, and the room that frees goes to the writing. A work order with an
  // everyday amount written never moves. Nor does one whose writing is held
  // small by its width (a long web address in the notes): more height
  // wouldn't print it any larger. When even closing them all the way can't
  // bring the writing up to an easy size, they close as far as it takes to
  // print it as large as it can be.
  if (printSize(roomy.helv, texts, shareRoom(roomy.helv, texts, spare)) < EASY) {
    const snug = await render(w, 0, 1, false, logo);
    const room = (t: number) => roomy.bottom + (snug.bottom - roomy.bottom) * t - FLOOR;
    const sizeAt = (t: number) => printSize(roomy.helv, texts, shareRoom(roomy.helv, texts, room(t)));
    const best = sizeAt(1);
    const aim = Math.min(EASY, best);
    tight = 1;
    if (best > 0) for (let t = 0; t < 1; t += 0.125) if (sizeAt(t) >= aim) { tight = t; break; }
    spare = room(tight);
  }
  const { doc } = await render(w, spare, tight, true, logo);
  // every box's look was made in render(), in the one Helvetica the page
  // uses; saving must not make them over again with a second copy of it
  return doc.save({ updateFieldAppearances: false });
}

// `spare`: the room to share among the writing boxes. `tight`: 0 for the
// page's own spacing, up to 1 for its gaps closed up as far as they go.
// `final`: false for a drawing that is only measured, so the boxes' looks are
// left unmade.
async function render(wo: WorkOrder, spare: number, tight: number, final: boolean, logo?: Uint8Array) {
  const { PDFDocument, PDFHexString, PDFName, StandardFonts, TextAlignment, drawCheckMark, drawEllipse, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const L = COMPANY.letterhead;
  doc.setTitle(workOrderFileName(wo).replace(/\.pdf$/i, ""));
  doc.setAuthor(L.name);
  const helv = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const form = doc.getForm();
  const C = (c: Rgb) => rgb(c[0], c[1], c[2]);
  const page = doc.addPage([612, 792]);
  // a gap that closes up when the writing needs the room: `roomy` as the page
  // is usually spaced, `snug` closed up all the way
  const space = (roomy: number, snug: number) => roomy + (snug - roomy) * tight;

  const putAt = (t: string, x: number, yy: number, size = 9.5, font: PDFFont = helv, color: Rgb = INK) =>
    page.drawText(t, { x, y: yy, size, font, color: C(color) });
  const putR = (t: string, xr: number, yy: number, size: number, font: PDFFont, color: Rgb) =>
    putAt(t, xr - font.widthOfTextAtSize(t, size), yy, size, font, color);
  const rule = (yy: number, x0 = M, x1 = RIGHT, thickness = 0.6, color: Rgb = HAIR) =>
    page.drawLine({ start: { x: x0, y: yy }, end: { x: x1, y: yy }, thickness, color: C(color) });
  const wrap = (t: string, width: number, size: number, font: PDFFont = helv): string[] => {
    const out: string[] = [];
    let cur = "";
    for (const word of t.split(/\s+/).filter(Boolean)) {
      const next = cur ? `${cur} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) > width && cur) { out.push(cur); cur = word; } else cur = next;
    }
    if (cur) out.push(cur);
    return out;
  };

  // ---- the boxes to type in ----
  // Each box is drawn on the page itself (a white box, a line to write on, a
  // square, a circle) and the form field lies over it with nothing of its own:
  // no white, no border. So the paper looks the same printed blank, typed on
  // the portal, or filled in later in a PDF app.
  const CLEAR = { backgroundColor: undefined, borderColor: undefined, borderWidth: 0 };
  // the largest size from 10.5 down that fits the width, by half points; a
  // value too long even at 4 prints at the size that just fits, so its end is
  // never cut off at the edge of the box
  const fitLine = (v: string, width: number) => {
    let size = 10.5;
    while (size > 4 && helv.widthOfTextAtSize(v, size) > width) size -= 0.5;
    if (helv.widthOfTextAtSize(v, size) <= width) return size;
    // (rounded down to a hundredth, which still fits, and kept above nothing:
    // a size of 0 would have pdf-lib pick one of its own)
    return Math.max(0.01, Math.floor((width / helv.widthOfTextAtSize(v, 1)) * 100) / 100);
  };
  const writing = writingOf(wo);
  const [hDesc, hWhy, hNotes] = shareRoom(helv, writing, spare);
  // (a field's text sits 1pt in from its edges)
  const textField = (name: string, v: string, x: number, yy: number, width: number, height: number, right = false) => {
    const tf = form.createTextField(name);
    tf.addToPage(page, { x, y: yy, width, height, font: helv, textColor: C(INK), ...CLEAR });
    if (right) tf.setAlignment(TextAlignment.Right);
    // the size goes in after the field is on the page: its look exists only then.
    // A blank keeps an everyday size for whoever types in it later.
    tf.setFontSize(v ? fitLine(v, width - 2) : 10.5);
    if (v) tf.setText(v);
  };
  // a blank on a line: `under` is the line
  const lineField = (name: string, value: string, x: number, under: number, width: number, right = false) => {
    rule(under, x, x + width, 0.75, EDGE);
    textField(name, oneLine(value), x, under + 0.75, width, 15, right);
  };
  // a full-width white box with a few lines of writing in it: `top` is its top
  const area = (name: string, v: string, top: number, height: number) => {
    page.drawRectangle({ x: M, y: top - height, width: W, height, color: C(WHITE), borderColor: C(EDGE), borderWidth: 0.6 });
    const tf = form.createTextField(name);
    tf.enableMultiline();
    tf.addToPage(page, { x: M + 3, y: top - height + 3, width: W - 6, height: height - 6, font: helv, textColor: C(INK), ...CLEAR });
    // (the writing was measured to fit when the room was shared; only more
    // than the page holds even at the smallest size has no size that fits)
    const size = v ? fitBox(helv, v, height) || SMALLEST : 10;
    tf.setFontSize(size);
    if (!v) return;
    // The box's look is drawn here from lines already broken the quick way:
    // left to pdf-lib, a page-long paragraph is measured over again for every
    // word and the phone sits frozen. The field then gets the words back as
    // they were typed, so editing the PDF starts from them.
    const lines = final ? linesOf(helv, v, size) : null;
    if (!lines) { tf.setText(v); return; }
    tf.setText(lines.join("\n"));
    tf.updateAppearances(helv);
    tf.acroField.setValue(PDFHexString.fromText(v));
  };
  // pdf-lib's own tick and dot come in a box or a ring of their own in black;
  // the squares and circles here are drawn on the page in the form's colors,
  // so the fields keep only the mark: nothing when blank, the tick or the dot
  // when chosen
  const SQ = 10;
  const tick = (name: string, on: boolean, x: number, yy: number) => {
    page.drawRectangle({ x, y: yy, width: SQ, height: SQ, color: C(WHITE), borderColor: C(EDGE), borderWidth: 0.9 });
    const cb = form.createCheckBox(name);
    cb.addToPage(page, { x, y: yy, width: SQ, height: SQ, textColor: C(INK), ...CLEAR });
    cb.updateAppearances((_f, wd) => {
      const { width, height } = wd.getRectangle();
      return { on: drawCheckMark({ x: width / 2, y: height / 2, size: Math.min(width, height) / 2, thickness: 1.5, color: C(INK) }), off: [] };
    });
    if (on) cb.check();
  };
  // one choice among several: a circle and its word at each x, on baseline `base`
  const choice = (name: string, options: readonly string[], chosen: string, xs: number[], base: number) => {
    const rg = form.createRadioGroup(name);
    options.forEach((opt, i) => {
      page.drawEllipse({ x: xs[i] + SQ / 2, y: base + 3.3, xScale: SQ / 2, yScale: SQ / 2, color: C(WHITE), borderColor: C(EDGE), borderWidth: 0.9 });
      rg.addOptionToPage(opt, page, { x: xs[i], y: base + 3.3 - SQ / 2, width: SQ, height: SQ, textColor: C(INK), borderWidth: 0 });
      putAt(opt, xs[i] + SQ + 5, base);
    });
    // a round button can't be given "no color" when it is made, so its white
    // face and black ring come off afterwards
    for (const wd of rg.acroField.getWidgets()) {
      const mk = wd.getOrCreateAppearanceCharacteristics();
      mk.dict.delete(PDFName.of("BG"));
      mk.dict.delete(PDFName.of("BC"));
    }
    rg.updateAppearances((_f, wd) => {
      const { width, height } = wd.getRectangle();
      const r = Math.min(width, height) / 4;
      return { on: drawEllipse({ x: width / 2, y: height / 2, xScale: r, yScale: r, color: C(INK), borderColor: undefined, borderWidth: 0 }), off: [] };
    });
    if (chosen && options.includes(chosen)) rg.select(chosen);
  };

  // ---- letterhead: centered, as on the invoice and the proposal ----
  let y = 750;
  const ctr = (t: string, size: number, font: PDFFont, color: Rgb) =>
    putAt(t, (612 - font.widthOfTextAtSize(t, size)) / 2, y, size, font, color);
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
  // the globe's two halves, ocean then land
  page.drawRectangle({ x: M, y: y - 1.25, width: W / 2, height: 2.5, color: C(TEAL) });
  page.drawRectangle({ x: M + W / 2, y: y - 1.25, width: W / 2, height: 2.5, color: C(GREEN) });

  // ---- the title, with the PO and the day the work was done beside it ----
  const top = y;
  const META_W = 128;
  const meta = (label: string, name: string, value: string, under: number) => {
    lineField(name, value, RIGHT - META_W, under, META_W, true);
    putR(label, RIGHT - META_W - 8, under + 3, 7.5, bold, TAN);
  };
  meta("PO NUMBER", "PO Number", poOf(wo.poNumber), top - 21);
  meta("DATE COMPLETED", "Date Completed", wo.dateCompleted, top - 42);
  // whose form this is, small over the title; the line is kept either way, so
  // a work order with no partner is laid out the same
  const partner = oneLine(wo.partner).toUpperCase();
  if (partner) {
    const room = RIGHT - META_W - 8 - bold.widthOfTextAtSize("DATE COMPLETED", 7.5) - 24 - M;
    let size = 8.5;
    while (size > 6.5 && bold.widthOfTextAtSize(partner, size) > room) size -= 0.5;
    let p = partner;
    if (bold.widthOfTextAtSize(p, size) > room) {
      while (p.length > 1 && bold.widthOfTextAtSize(`${p}...`, size) > room) p = p.slice(0, -1);
      p = `${p.replace(/\s+$/, "")}...`;
    }
    putAt(p, M, top - 19, size, bold, TEAL);
  }
  putAt("MAINTENANCE WORK ORDER", M, top - 40, 18, bold, BROWN);
  y = top - 52;

  // ---- where: the building, the apartment and the tenant's phone, in a band ----
  const BAND_H = 42;
  page.drawRectangle({ x: M, y: y - BAND_H, width: W, height: BAND_H, color: C(BAND) });
  const where: [string, string, string, number][] = [
    ["BUILDING", "Building", wo.building, 250],
    ["APARTMENT", "Apartment", wo.apartment, 80],
    ["TENANT PHONE", "Tenant Phone", wo.tenantPhone, 126],
  ];
  let bx = M + 10;
  for (const [label, name, value, bw] of where) {
    putAt(label, bx, y - 12, 7.5, bold, TAN);
    page.drawRectangle({ x: bx, y: y - 36, width: bw, height: 20, color: C(WHITE), borderColor: C(EDGE), borderWidth: 0.6 });
    textField(name, oneLine(value), bx + 3, y - 35, bw - 6, 18);
    bx += bw + 14;
  }
  y -= BAND_H;

  // ---- the five parts of the partner's form, numbered as it numbers them ----
  const heading = (n: number, title: string, help: string) => {
    y -= space(18, 14);
    putAt(`${n}.  ${title}`, M, y, 9, bold, TEAL);
    if (help) putR(help, RIGHT, y, 8.5, helv, MUTED);
    rule(y - 5);
    y -= space(15, 12);
  };
  const ROW = space(17, 15);

  // 1. the kinds of work, three across in the form's order, "Other" last
  heading(1, "TYPE OF MAINTENANCE WORK", "Check all that apply");
  const picked = new Set((wo.types || []).map((t) => t.trim().toLowerCase()));
  const COL = W / 3;
  const cell = (i: number) => ({ x: M + (i % 3) * COL, b: y - SQ - Math.floor(i / 3) * ROW });
  WORK_TYPES.forEach((t, i) => {
    const { x, b } = cell(i);
    tick(`Type ${t}`, picked.has(t.toLowerCase()), x, b);
    putAt(t, x + SQ + 6, b + 1.5);
  });
  // "Other" ticks itself when something is written on its line
  const other = oneLine(wo.other);
  const oc = cell(WORK_TYPES.length);
  tick("Type Other", Boolean(other) || picked.has("other"), oc.x, oc.b);
  putAt("Other:", oc.x + SQ + 6, oc.b + 1.5);
  const olx = oc.x + SQ + 6 + helv.widthOfTextAtSize("Other:", 9.5) + 6;
  lineField("Other Work", other, olx, oc.b - 2.5, RIGHT - olx);
  y = oc.b - 3;

  // 2. what is wrong
  heading(2, "DESCRIPTION OF WORK REQUIRED", "The problem or maintenance request");
  area("Description of Work", writing[0], y, hDesc);
  y -= hDesc;

  // 3. anything more to do
  heading(3, "ADDITIONAL WORK REQUIRED", "");
  // the small label over a writing box, and the box's top, below the choices' line
  const LABEL = space(18, 16), BOX = space(22, 20);
  let base = y - 9;
  const ASK = "Is any additional work needed?";
  putAt(ASK, M, base);
  const yesX = M + helv.widthOfTextAtSize(ASK, 9.5) + 22;
  choice("Additional Work", ["Yes", "No"], wo.additional, [yesX, yesX + SQ + 5 + helv.widthOfTextAtSize("Yes", 9.5) + 22], base);
  putAt("IF YES, PLEASE EXPLAIN", M, base - LABEL, 7.5, bold, TAN);
  area("Additional Work Explained", writing[1], base - BOX, hWhy);
  y = base - BOX - hWhy;

  // 4. where the job stands: the five choices spread edge to edge
  heading(4, "WORK ORDER STATUS", "Select the current status");
  base = y - 9;
  const spans = WORK_STATUSES.map((s) => SQ + 5 + helv.widthOfTextAtSize(s, 9.5));
  const gap = (W - spans.reduce((a, b) => a + b, 0)) / (spans.length - 1);
  const xs: number[] = [];
  spans.reduce((x, s) => { xs.push(x); return x + s + gap; }, M);
  choice("Status", WORK_STATUSES, wo.status, xs, base);
  putAt("MAINTENANCE NOTES / COMMENTS", M, base - LABEL, 7.5, bold, TAN);
  area("Maintenance Notes", writing[2], base - BOX, hNotes);
  y = base - BOX - hNotes;

  // 5. the tenant's word that the work was done, or the unit was entered
  heading(5, "TENANT ACKNOWLEDGMENT", "");
  const ack = wrap(ACKNOWLEDGMENT, W, 9);
  ack.forEach((ln, i) => putAt(ln, M, y - 8 - i * 11.5, 9, helv, MUTED));
  const SPLIT = 300, COL2 = M + SPLIT + 24;
  let under = y - 8 - (ack.length - 1) * 11.5 - space(24, 20);
  lineField("Tenant Name", wo.tenantName, M, under, SPLIT);
  putAt("TENANT NAME", M, under - 10, 7.5, bold, TAN);
  lineField("Date Signed", wo.signedDate, COL2, under, RIGHT - COL2);
  putAt("DATE", COL2, under - 10, 7.5, bold, TAN);
  under -= space(36, 32);
  // the tenant signs here: a line, not a box, so no one types a signature
  rule(under, M, M + SPLIT, 0.9, EDGE);
  putAt("TENANT SIGNATURE", M, under - 10, 7.5, bold, TAN);
  lineField("Maintenance Worker", wo.workerName, COL2, under, RIGHT - COL2);
  putAt("MAINTENANCE WORKER NAME", COL2, under - 10, 7.5, bold, TAN);
  const bottom = under - 12;

  // ---- the line along the foot ----
  rule(72);
  putAt(L.footer, (612 - helv.widthOfTextAtSize(L.footer, 8)) / 2, 58, 8, helv, MUTED);

  if (final) form.updateFieldAppearances(helv);
  return { doc, bottom, helv };
}
