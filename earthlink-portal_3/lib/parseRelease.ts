// lib/parseRelease.ts
// Parses a NYCHA Blanket Release PDF (text extracted via pdfjs) into
// header info + line items. Validated against release 2442583-1
// (sum of parsed items matches PDF total to the penny).

export type ReleaseItem = {
  line: number;
  code: string;
  description: string;
  qty: number;
  uom: string;
  unit_price: number;
  amount: number;
};

export type ParsedRelease = {
  contract: string;
  rel: string;
  orderDate: string; // M/D/YYYY
  development: string; // first line of Ship To, e.g. "DANIEL WEBSTER"
  street: string; // the street under it, e.g. "370 Blake Avenue, Brooklyn, NY 11212" — "" when the block has none
  shipTo: string; // full ship-to blob for reference
  person: string; // who it is delivered to, "Dana Cruz, dana.cruz@nycha.nyc.gov", or ""
  workOrders: string[];
  total: number;
  whole: boolean; // the PDF has its total on it (it is on the last page), so no page is missing
  rev: number; // which version of the PO it is, from its Revision box: 0 is the first
  laborHours: number;
  items: ReleaseItem[];
};

const num = (s: string) => parseFloat(s.replace(/,/g, "")) || 0;

const cleanUom = (u: string) => {
  const x = u.replace(/\s+/g, "").toUpperCase();
  if (x.startsWith("SQUAR")) return "SQ FT";
  if (x.startsWith("LINEAR")) return "LIN FT";
  if (x.startsWith("DOLLA")) return "DOLLAR";
  return x; // EACH, HOUR
};

const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s\-/'.])([a-z])/g, (m, p, c) => `${p}${c.toUpperCase()}`).replace(/\bNy\b/g, "NY").replace(/\bNyc\b/g, "NYC");
// the city before ", NY": the two- and three-word ones the city has, else the one word
const CITY_RE = /((?:NEW YORK|STATEN ISLAND|LONG ISLAND CITY|FAR ROCKAWAY|FOREST HILLS|REGO PARK|JACKSON HEIGHTS|EAST ELMHURST|SOUTH OZONE PARK|OZONE PARK|RICHMOND HILL|KEW GARDENS|COLLEGE POINT|FRESH MEADOWS|ST\.? ALBANS|SPRINGFIELD GARDENS|ROCKAWAY BEACH|ROCKAWAY PARK|SOUTH RICHMOND HILL|HOWARD BEACH|CAMBRIA HEIGHTS|QUEENS VILLAGE|MIDDLE VILLAGE|OAKLAND GARDENS|LITTLE NECK|BELLE HARBOR|BREEZY POINT|[A-Z][A-Z.'-]*)),\s*N\.?Y\.?\s+(\d{5}(?:-\d{4})?)/i;
export const streetOf = (shipTo: string): string => {
  // the development's code sits at the head ("VAN DYKE-0216 …") and only
  // there — a phone number's "-4000" further along is not one
  const after = shipTo.replace(/^[A-Z0-9 .,'&-]+?-\s*\d{3,4}\b\s*/i, "");
  const cityM = after.match(CITY_RE);
  // the street runs up to the phone or the city line, whichever comes first
  const upTo = cityM && cityM.index !== undefined ? after.slice(0, cityM.index) : after;
  const head = (upTo.split(/\s+(?:TELEPHONE|TEL\.?|PHONE)\b|\s+#?\(?\d{3}\)?[ -]?\d{3}-\d{4}/i)[0] || "").trim();
  // the street starts at its number ("370 BLAKE AVENUE", "2-10 ASTORIA BLVD");
  // a name still in front of it is the development's, not the address
  const at = head.search(/(^|\s)\d+(?:-\d+)?[A-Z]?\s+[A-Z]/i);
  if (at < 0) return ""; // no street number — a name, not an address
  const street = head.slice(at).trim().replace(/[,\s]+$/, "");
  const city = cityM ? `${cityM[1]}, NY ${cityM[2]}` : "";
  return [titleCase(street), city ? titleCase(city) : ""].filter(Boolean).join(", ");
};

// "Deliver To: CRUZ, DANA (40) Dana.Cruz@nycha.nyc.gov", under every line,
// the way a person writes it
export const readPerson = (t: string): string => {
  const m = t.match(/Deliver To:\s*([A-Z][A-Z.' -]{0,40}),\s*([A-Z][A-Z.' -]{0,40}?)\s*\([\d,.]+\)\s*([\w.+-]+@[\w-]+(?:\.[\w-]+)+)?/i);
  if (!m) return "";
  const cap = (s: string) => s.trim().toLowerCase().replace(/(^|[\s.'-])([a-z])/g, (_x, a: string, b: string) => a + b.toUpperCase());
  return [`${cap(m[2])} ${cap(m[1])}`, (m[3] || "").toLowerCase()].filter(Boolean).join(", ");
};

export function parseReleasePdfText(rawText: string): ParsedRelease | null {
  // normalize whitespace, strip repeating page furniture (the page number
  // stands in the middle of the heading, so it goes first)
  let t = rawText.replace(/\s+/g, " ");
  t = t.replace(/Page \d+ of \d+/g, " ");
  t = t.replace(
    /NYCHA Blanket Release\s*[\d,\- ]+ Line Part Number \/ Description Quantity UOM Unit Price \(USD\) Amount \(USD\)/g,
    " "
  );
  t = t.replace(/NYCHA Blanket Release \d+-\d+, \d+(?= )/g, " ").replace(/\s+/g, " ");

  const hdr = t.match(/Contract\/PO Number\s*(\d+)-(\d+)/);
  const totalM = t.match(/Total:\s*\$?\s*([\d,]+\.\d{2})/);
  const revM = t.match(/Contract\/PO Number\s*\d+-\d+\s+Revision\s+(\d{1,3})\b/);
  if (!hdr && !totalM) return null;

  const od = t.match(/Order Date\s*(\d{1,2})-([A-Z]{3})-(\d{4})/i);
  const months: Record<string, number> = {
    JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6,
    JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12,
  };
  const orderDate = od
    ? `${months[od[2].toUpperCase()] || "?"}/${Number(od[1])}/${od[3]}`
    : "";

  const shipM = t.match(/Ship To:\s*(.*?)\s*Bill To:/);
  const shipTo = shipM ? shipM[1].trim() : "";
  // development = ship-to name before the "-0231" style dev code
  const devM = shipTo.match(/^([A-Z0-9 .,'&-]+?)\s*-\s*\d{3,4}\b/);
  const development = (devM ? devM[1] : shipTo.split(" 4")[0] || shipTo)
    .trim()
    .replace(/\s{2,}/g, " ");

  // "VAN DYKE-0216 370 BLAKE AVENUE TELEPHONE #(718) 495-4000 1440 BROOKLYN, NY 11212"
  // → "370 Blake Avenue, Brooklyn, NY 11212": what comes after the development
  // code up to the phone, plus the city line
  const street = streetOf(shipTo);

  const workOrders = [
    ...new Set(
      Array.from(t.matchAll(/Work [Oo]rder [Nn]umber\s*=\s*(\d+)/g)).map(
        (m) => m[1]
      )
    ),
  ];

  const UOM = "(EACH|HOUR|LINEAR\\s*FOOT|SQUARE?\\s*E?\\s*FOOT|DOLLAR?\\s*R?)";
  const NUM = "[\\d,]+(?:\\.\\d+)?";
  const items: Record<string, ReleaseItem> = {};

  // Case 1: normal lines — "1 062001351 15 EACH 2177.3 32,659.50 <description> 1-7 Ship To:"
  const re1 = new RegExp(
    // (?:^|[^\\d-]) instead of a lookbehind — Safari before 16.4 has none
    `(?:^|[^\\d-])(\\d{1,3}) (0\\d{8}) (${NUM}) ${UOM} (${NUM}) ([\\d,]+\\.\\d{2}) (.*?)(?= \\d{1,3}-\\d{1,2} Ship To:)`,
    "g"
  );
  for (const m of t.matchAll(re1)) {
    const [, ln, code, qty, uom, price, amt, desc] = m;
    items[ln] = {
      line: Number(ln),
      code,
      description: desc.trim(),
      qty: num(qty),
      uom: cleanUom(uom),
      unit_price: num(price),
      amount: num(amt),
    };
  }

  // Case 2: split lines — parent has qty+UOM but no price (e.g. Demolition split
  // across multiple ship-to sub-blocks). Sum the sub-block amounts.
  const re2 = new RegExp(
    `(?:^|[^\\d-])(\\d{1,3}) (0\\d{8}) (${NUM}) ${UOM} (?!${NUM} [\\d,]+\\.\\d{2})(.*?)(?= \\1-\\d{1,2} Ship To:)`,
    "g"
  );
  for (const m of t.matchAll(re2)) {
    const [, ln, code, qty, uom, desc] = m;
    if (items[ln]) continue;
    const subRe = new RegExp(
      // the prefix keeps split line "2" from swallowing sub-blocks of line "12"
      `(?:^|[^\\d-])${ln}-\\d{1,2} Ship To: Use the ship-to address at the top of page ?1 (${NUM}) ${UOM} (${NUM}) ([\\d,]+\\.\\d{2})`,
      "g"
    );
    let amount = 0;
    let unit_price = 0;
    for (const s of t.matchAll(subRe)) {
      amount += num(s[4]);
      unit_price = num(s[3]);
    }
    items[ln] = {
      line: Number(ln),
      code,
      description: desc.trim(),
      qty: num(qty),
      uom: cleanUom(uom),
      unit_price,
      amount,
    };
  }

  const list = Object.values(items).sort((a, b) => a.line - b.line);
  const laborHours = list
    .filter((i) => i.uom === "HOUR")
    .reduce((s, i) => s + i.qty, 0);
  const itemSum = list.reduce((s, i) => s + i.amount, 0);
  const total = totalM ? num(totalM[1]) : itemSum;

  return {
    contract: hdr ? hdr[1] : "",
    rel: hdr ? hdr[2] : "",
    orderDate,
    development,
    street,
    shipTo,
    person: readPerson(t),
    workOrders,
    total,
    whole: !!totalM,
    rev: revM ? Number(revM[1]) : 0,
    laborHours,
    items: list,
  };
}

// Quick identity read: who is this release PDF, without parsing every line item.
// The header carries "Contract/PO Number 2215867-2" — contract 2215867, release 2
// (the number in the file name is NYCHA's document id, not the release).
export function quickReleaseId(rawText: string): { contract: string; rel: string } | null {
  const t = rawText.replace(/\s+/g, " ");
  const m =
    t.match(/Contract\/PO Number\s*(\d+)\s*-\s*(\d+)/i) ||
    t.match(/Blanket Release\s*(\d+)\s*-\s*(\d+)/i);
  if (!m) return null;
  return { contract: m[1], rel: m[2].replace(/^0+(?=\d)/, "") };
}
