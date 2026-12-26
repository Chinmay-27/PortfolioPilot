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
/** An older report's number is used with a newer direction-only report only if this close in time. */
const NUMBER_RECENT_MS = 3 * 3_600_000;
/** Anything bigger is more likely a misread number than a real overnight move. */
const MAX_ABS_PCT = 3;

const UP = "up|higher|gain(?:s|ed|ing)?|ris(?:es|ing)|rose|advanc(?:es|ed|ing)|jump(?:s|ed)|surg(?:es|ed)|climb(?:s|ed)|firm(?:s|ed)";
const DOWN =
  "down|lower|f(?:alls|ell|alling)|declin(?:es|ed|ing)|slip(?:s|ped)|slid|drop(?:s|ped)|dip(?:s|ped)|eas(?:es|ed)|" +
  "los(?:es|t)|shed(?:s)?|tumbl(?:es|ed)|plung(?:es|ed)|s(?:inks|ank)";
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

const GIFT = /\b(?:gift|sgx)\s*nifty\b/i;
/** Another market or asset: numbers after it describe that, not GIFT Nifty. */
const OTHER_MARKET =
  /\b(?:nikkei|hang\s*seng|kospi|topix|shanghai|taiex|asx|straits|dow|nasdaq|s&p|wall\s+street|ftse|dax|cac|asian?|european?|crude|brent|oil|gold|silver|rupee|dollar|yen|treasury|yields?|sensex|bank\s*nifty|(?<!(?:gift|sgx)\s*)nifty)\b/i;
const US = /\bU\.?S\.?\b/;

/** The text up to the first other market it names. */
function upToOtherMarket(text: string) {
  const at = [OTHER_MARKET, US].map((re) => text.search(re)).filter((i) => i >= 0);
  return at.length ? text.slice(0, Math.min(...at)) : text;
}

/**
 * What each mention of GIFT Nifty (also its old name, SGX Nifty) says. Numbers are read only from
 * the mention onwards and stop at the next market named ("GIFT Nifty up 50 points, while the Dow
 * fell 1.5%"); they may run into the next clause ("gap-down start; trades 0.4% lower") when that
 * clause names no other market. Direction words are read only in the clause itself.
 */
function mentions(text: string) {
  const clauses = text.split(/(?<=[.;!?])\s+|\s+[|–]\s+|\s+-\s+/);
  return clauses.flatMap((c, i) => {
    const start = c.search(GIFT);
    if (start < 0) return [];
    const fromMention = c.slice(start);
    const scope = upToOtherMarket(fromMention);
    const next = clauses[i + 1] ?? "";
    const canContinue = scope === fromMention && next && !GIFT.test(next) && upToOtherMarket(next) === next;
    const before = c.slice(0, start);
    return [{
      clause: (upToOtherMarket(before) === before ? before : "") + scope,
      numbers: canContinue ? `${scope} ${next}` : scope,
    }];
  });
}

function read({ clause, numbers }: { clause: string; numbers: string }, niftyLevel: number) {
  // The first amount after the mention, whether in percent or points.
  const matches = PATTERNS.flatMap((p) => {
    const m = numbers.match(p.re);
    return m ? [{ p, m }] : [];
  }).sort((a, b) => a.m.index! - b.m.index!);
  for (const { p, m } of matches) {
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
 * The most recent GIFT Nifty reading in the headlines. When it gives only a direction, an older
 * reading's number is used if it was published within a few hours and points the same way; an
 * evening "up 60 points" doesn't outweigh a morning "signals a negative start".
 * `niftyLevel` converts a move in points into percent.
 */
export function readGiftNifty(headlines: HeadlineText[], niftyLevel: number, now = Date.now()): GiftNifty | null {
  const found: (GiftNifty & { publishedAt: number })[] = [];
  for (const h of [...headlines].sort((a, b) => b.publishedAt - a.publishedAt)) {
    if (now - h.publishedAt > MAX_AGE_MS) continue;
    for (const m of mentions(`${h.title}. ${h.summary}`)) {
      const r = read(m, niftyLevel);
      if (r) found.push({ headlineId: h.id, text: (r.changePct !== null ? m.numbers : m.clause).trim(), publishedAt: h.publishedAt, ...r });
    }
  }
  const newest = found[0];
  if (!newest) return null;
  const chosen =
    newest.changePct !== null
      ? newest
      : (found.find(
          (f) => f.changePct !== null && f.direction === newest.direction && newest.publishedAt - f.publishedAt <= NUMBER_RECENT_MS,
        ) ?? newest);
  return { headlineId: chosen.headlineId, text: chosen.text, direction: chosen.direction, changePct: chosen.changePct };
}
