// Small domain helpers shared by the demo analyzer and the seed.
// Stand-in for the engine's tldextract, rapidfuzz, and confusables code (Phase 2).

// Suffixes with two labels that this demo needs to tell apart from a registrable name.
const TWO_LABEL_SUFFIXES = new Set([
  "gov.ae",
  "co.ae",
  "net.ae",
  "org.ae",
  "ac.ae",
  "sch.ae",
  "mil.ae",
  "co.uk",
  "org.uk",
  "gov.uk",
  "com.au",
  "co.in",
  "com.sa",
  "gov.sa",
  "com.eg",
  "com.qa",
  "com.kw",
  "com.bh",
  "com.om",
  "com.pk",
  "com.tr",
  "co.za",
  "com.br",
]);

const GENERIC_TLDS = [
  "com net org info biz xyz top online site shop app dev io co me live club vip link",
  "click store tech pro cc tv gov edu int mil name mobi asia cloud page icu cfd sbs buzz",
  "work support help services finance pay bank money loan email world today life ltd",
  "group center website space fun press digital agency zone one",
  // Reserved names that can never be registered. Demo data uses them for fictional sites.
  "example test invalid",
];

const COUNTRY_TLDS = [
  "ae sa qa om kw bh eg jo lb iq ye sy ps ma dz tn ly sd uk us ca au nz in pk bd lk np",
  "cn jp kr hk tw sg my th vn ph id de fr it es pt nl be ch at se no dk fi ie pl cz sk",
  "hu ro bg gr tr ru ua by kz ir il za ng ke gh et tz ug br ar mx cl pe ve eu ws to gl",
  "gg im is li lu lv lt ee si hr rs ba mk al md ge am az uz tk ml ga cf gq pw su la ai",
  "ac sh st fm nu cx bz vc ag sc mu so",
];

export const KNOWN_TLDS: ReadonlySet<string> = new Set(
  [...GENERIC_TLDS, ...COUNTRY_TLDS].join(" ").split(" "),
);

export const RISKY_TLDS: ReadonlySet<string> = new Set(
  "xyz top click icu cfd sbs buzz online site live shop vip tk ml ga cf gq pw".split(
    " ",
  ),
);

export const SHORTENER_DOMAINS: ReadonlySet<string> = new Set([
  "bit.ly",
  "tinyurl.com",
  "t.co",
  "goo.gl",
  "is.gd",
  "cutt.ly",
  "rb.gy",
  "ow.ly",
  "rebrand.ly",
  "shorturl.at",
  "tiny.cc",
  "s.id",
]);

export interface DomainParts {
  host: string;
  // The part someone registers: label plus public suffix, for example fujairah.ae.
  registrable: string;
  label: string;
  suffix: string;
  // Labels to the left of the registrable part, for example ["fujairah", "ae"].
  subdomain: string[];
}

export function splitDomain(hostInput: string): DomainParts | null {
  const host = hostInput.toLowerCase().replace(/\.$/, "");
  const labels = host.split(".");
  if (labels.length < 2 || labels.some((label) => label.length === 0)) {
    return null;
  }
  const lastTwo = labels.slice(-2).join(".");
  const suffixSize =
    TWO_LABEL_SUFFIXES.has(lastTwo) && labels.length >= 3 ? 2 : 1;
  const suffix = labels.slice(-suffixSize).join(".");
  const label = labels[labels.length - suffixSize - 1];
  return {
    host,
    registrable: `${label}.${suffix}`,
    label,
    suffix,
    subdomain: labels.slice(0, labels.length - suffixSize - 1),
  };
}

// Damerau-Levenshtein distance (optimal string alignment): insert, delete, replace, swap neighbours.
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const rows = a.length + 1;
  const cols = b.length + 1;
  const d: number[][] = Array.from({ length: rows }, () =>
    new Array<number>(cols).fill(0),
  );
  for (let i = 0; i < rows; i++) d[i][0] = i;
  for (let j = 0; j < cols; j++) d[0][j] = j;
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
        d[i - 1][j - 1] + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

export function similarity(a: string, b: string): number {
  const longest = Math.max(a.length, b.length);
  if (longest === 0) return 1;
  return Math.round((1 - editDistance(a, b) / longest) * 100) / 100;
}

// Characters that look like a Latin letter, mapped to that letter.
const CONFUSABLES: Record<string, string> = {
  "0": "o",
  "1": "l",
  "3": "e",
  "5": "s",
  "\u0430": "a", // Cyrillic a
  "\u0435": "e",
  "\u043e": "o",
  "\u0440": "p",
  "\u0441": "c",
  "\u0445": "x",
  "\u0443": "y",
  "\u0456": "i",
  "\u0458": "j",
  "\u04bb": "h",
  "\u0501": "d",
  "\u03bf": "o", // Greek omicron
  "\u03b1": "a",
  "\u0131": "i", // dotless i
};

// A skeleton makes look-alike spellings equal: fuja1rah, fujalrah, and fuj-airah all become
// the skeleton of fujairah.
export function skeleton(label: string): string {
  let out = "";
  for (const char of label.toLowerCase()) out += CONFUSABLES[char] ?? char;
  return out
    .replace(/-/g, "")
    .replace(/rn/g, "m")
    .replace(/vv/g, "w")
    .replace(/[il]/g, "l");
}
