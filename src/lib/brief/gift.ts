/**
 * GIFT Nifty (Nifty futures traded overnight at GIFT City) is the closest thing to a
 * live pre-open quote, but there's no free feed for it. Pre-market news almost always
 * reports it, so this reads its move from the headlines the brief already collects.
 */

export type GiftNifty = {
  headlineId: number;
  /** The sentence the reading came from, for showing and for the AI verdict. */
  text: string;
  direction: "up" | "flat" | "down";
  /** Implied Nifty move in percent, when the text gives a number. */
  changePct: number | null;
};

type HeadlineText = { id: number; title: string; summary: string; publishedAt: number };

/** Only pre-market reports from roughly the last night count. */
const MAX_AGE_MS = 15 * 3_600_000;
/** Anything bigger is more likely a misread number than a real overnight move. */
const MAX_ABS_PCT = 3;

const UP = "up|higher|gain(?:ed|s|ing)?|rose|rising|advanced|jumped|surged|climbed";
const DOWN = "down|lower|fell|falling|declined|slipped|dropped|lost|shed|tumbled";
const AMOUNT = String.raw`(?:by\s+)?(?:about\s+|nearly\s+|around\s+|over\s+|almost\s+|some\s+)?(\d+(?:\.\d+)?)`;

type Pattern = { re: RegExp; sign: (m: RegExpMatchArray) => number; unit: "pct" | "pts"; amountGroup?: number };

const PATTERNS: Pattern[] = [
  { re: new RegExp(`\\b(${UP}|${DOWN})\\s+${AMOUNT}\\s*(?:%|per\\s*cent)`, "i"), sign: (m) => verbSign(m[1]), unit: "pct" },
  { re: new RegExp(`\\b(${UP}|${DOWN})\\s+${AMOUNT}\\s*(?:pts|points)`, "i"), sign: (m) => verbSign(m[1]), unit: "pts" },
  { re: new RegExp(`${AMOUNT}\\s*(?:%|per\\s*cent)\\s+(${UP}|${DOWN})\\b`, "i"), sign: (m) => verbSign(m[2]), unit: "pct", amountGroup: 1 },
  { re: new RegExp(`${AMOUNT}\\s*(?:pts|points)\\s+(${UP}|${DOWN})\\b`, "i"), sign: (m) => verbSign(m[2]), unit: "pts", amountGroup: 1 },
  { re: new RegExp(`\\b(premium|discount)\\s+of\\s+${AMOUNT}\\s*(?:pts|points)`, "i"), sign: (m) => (/premium/i.test(m[1]) ? 1 : -1), unit: "pts" },
  { re: new RegExp(`\\bgap[-\\s](up|down)\\b[^.]{0,30}?${AMOUNT}\\s*(?:pts|points)`, "i"), sign: (m) => (/up/i.test(m[1]) ? 1 : -1), unit: "pts" },
];

const UP_WORDS = /\b(positive|higher|gap[-\s]up|green|upbeat|firm|strong)\b/i;
const DOWN_WORDS = /\b(negative|lower|gap[-\s]down|red|weak|subdued|cautious)\b/i;
const FLAT_WORDS = /\b(flat|muted|tepid)\b/i;

function verbSign(verb: string) {
  return new RegExp(`^(${UP})$`, "i").test(verb) ? 1 : -1;
}

/**
 * Clauses that mention GIFT Nifty (also its old name, SGX Nifty). Numbers are looked for in
 * the clause and the one after it ("gap-down start; trades 0.4% lower"); direction words only
 * in the clause itself, so "...positive start; Asian shares trade lower" isn't read as both.
 */
function mentions(text: string) {
  const clauses = text.split(/(?<=[.;!?])\s+|\s+[|–]\s+|\s+-\s+/);
  return clauses.flatMap((c, i) =>
    /\b(gift|sgx)\s*nifty\b/i.test(c) ? [{ clause: c, withNext: `${c} ${clauses[i + 1] ?? ""}` }] : [],
  );
}

function read({ clause, withNext }: { clause: string; withNext: string }, niftyLevel: number) {
  for (const p of PATTERNS) {
    const m = withNext.match(p.re);
    if (!m) continue;
    const amount = Number(m[p.amountGroup ?? 2]);
    const pct = p.sign(m) * (p.unit === "pct" ? amount : (amount / niftyLevel) * 100);
    if (Math.abs(pct) > MAX_ABS_PCT) continue;
    return { changePct: pct, direction: pct > 0 ? "up" : pct < 0 ? "down" : "flat" } as const;
  }
  if (UP_WORDS.test(clause) && !DOWN_WORDS.test(clause)) return { changePct: null, direction: "up" } as const;
  if (DOWN_WORDS.test(clause) && !UP_WORDS.test(clause)) return { changePct: null, direction: "down" } as const;
  if (FLAT_WORDS.test(clause)) return { changePct: null, direction: "flat" } as const;
  return null;
}

/**
 * The most recent GIFT Nifty reading in the headlines, preferring one with a number.
 * `niftyLevel` converts a move in points into percent.
 */
export function readGiftNifty(headlines: HeadlineText[], niftyLevel: number, now = Date.now()): GiftNifty | null {
  const found: GiftNifty[] = [];
  for (const h of [...headlines].sort((a, b) => b.publishedAt - a.publishedAt)) {
    if (now - h.publishedAt > MAX_AGE_MS) continue;
    for (const m of mentions(`${h.title}. ${h.summary}`)) {
      const r = read(m, niftyLevel);
      if (r) found.push({ headlineId: h.id, text: (r.changePct !== null ? m.withNext : m.clause).trim(), ...r });
    }
  }
  return found.find((f) => f.changePct !== null) ?? found[0] ?? null;
}
