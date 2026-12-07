/** Market headlines from public RSS feeds. */

import { classifyHolding } from "./analysis";

const FEEDS = [
  { source: "Economic Times", url: "https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms" },
  { source: "Economic Times", url: "https://economictimes.indiatimes.com/markets/commodities/rssfeeds/1808152121.cms" },
  { source: "Mint", url: "https://www.livemint.com/rss/markets" },
];

/** Only keep headlines from roughly the last trading day. */
const MAX_AGE_MS = 36 * 3_600_000;

export type Headline = {
  id: number;
  source: string;
  title: string;
  summary: string;
  link: string;
  publishedAt: number;
  /** Portfolio symbols this headline mentions. */
  symbols: string[];
};

const ENTITIES: Record<string, string> = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " " };

function clean(raw: string | undefined) {
  if (!raw) return "";
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(#\d+|\w+);/g, (m, e: string) =>
      e.startsWith("#") ? String.fromCharCode(Number(e.slice(1))) : (ENTITIES[e] ?? m),
    )
    .replace(/\s+/g, " ")
    .trim();
}

function tag(item: string, name: string) {
  return item.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`))?.[1];
}

async function fetchFeed(feed: (typeof FEEDS)[number]) {
  try {
    const res = await fetch(feed.url, {
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return [];
    const xml = await res.text();
    return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, item]) => ({
      source: feed.source,
      title: clean(tag(item, "title")),
      summary: clean(tag(item, "description")).slice(0, 300),
      link: clean(tag(item, "link")),
      publishedAt: Date.parse(clean(tag(item, "pubDate"))),
    }));
  } catch {
    return [];
  }
}

/**
 * Words that identify a holding in a headline: the company name without
 * suffixes ("Tata Steel"), the ticker if distinctive, or the commodity for ETFs.
 */
export function holdingKeywords(symbol: string, name: string | null) {
  const ticker = symbol.replace(/\.(NS|BO)$/, "");
  const driver = classifyHolding(symbol, name);
  if (driver === "gold") return ["gold"];
  if (driver === "silver") return ["silver"];
  if (driver === "index") return [];
  const core = (name ?? "")
    .replace(/\b(limited|ltd|corporation|corp|company|co|india|industries)\b\.?/gi, "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .join(" ");
  return [core, ticker].filter((k) => k.length >= 3);
}

export async function collectNews(holdings: { symbol: string; name: string | null }[], now = Date.now()) {
  const items = (await Promise.all(FEEDS.map(fetchFeed))).flat();
  const matchers = holdings.map((h) => ({
    symbol: h.symbol,
    patterns: holdingKeywords(h.symbol, h.name).map(
      (k) => new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i"),
    ),
  }));

  const seen = new Set<string>();
  return items
    .filter((i) => i.title && Number.isFinite(i.publishedAt) && now - i.publishedAt < MAX_AGE_MS)
    .filter((i) => !seen.has(i.title.toLowerCase()) && seen.add(i.title.toLowerCase()))
    .sort((a, b) => b.publishedAt - a.publishedAt)
    .map((i, idx): Headline => ({
      ...i,
      id: idx + 1,
      symbols: matchers
        .filter((m) => m.patterns.some((p) => p.test(`${i.title} ${i.summary}`)))
        .map((m) => m.symbol),
    }));
}
