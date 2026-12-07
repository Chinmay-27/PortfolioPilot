import { db } from "../db";
import { fetchHistory, HISTORY_PROXIES, historySymbol, istDate } from "../brief/market";
import { analyseHolding, loadFactorHistory, LOOKBACK, type DriverProfile } from "./drivers";

export type StoredProfile = DriverProfile & {
  /** The series actually analysed (differs from symbol when a proxy is used). */
  historySymbol: string;
  proxyReason: string | null;
};

/** Driver profiles for the given holdings, computed at most once per day. */
export async function getDriverProfiles(symbols: string[]) {
  const today = istDate(Date.now());
  const rows = db.prepare("SELECT * FROM driver_profiles").all() as {
    symbol: string;
    computed_date: string;
    data: string;
  }[];
  const cached = new Map(rows.map((r) => [r.symbol, r]));
  const profiles = new Map<string, StoredProfile>();

  const stale = symbols.filter((s) => cached.get(s)?.computed_date !== today);
  if (stale.length > 0) {
    const factors = await loadFactorHistory();
    await Promise.all(
      stale.map(async (symbol) => {
        const source = historySymbol(symbol);
        const bars = await fetchHistory(source, LOOKBACK);
        const profile = bars && analyseHolding(symbol, bars, factors);
        if (!profile) return;
        const stored: StoredProfile = {
          ...profile,
          historySymbol: source,
          proxyReason: HISTORY_PROXIES[symbol]?.reason ?? null,
        };
        db.prepare(
          `INSERT INTO driver_profiles (symbol, computed_date, data) VALUES (?, ?, ?)
           ON CONFLICT (symbol) DO UPDATE SET computed_date = excluded.computed_date, data = excluded.data`,
        ).run(symbol, today, JSON.stringify(stored));
        profiles.set(symbol, stored);
      }),
    );
  }

  // Fresh results first; otherwise fall back to the last stored profile.
  for (const s of symbols) {
    if (!profiles.has(s) && cached.has(s)) profiles.set(s, JSON.parse(cached.get(s)!.data));
  }
  return profiles;
}

/** How much a holding has typically moved per 1% move in Nifty. */
export function niftyBeta(profile: StoredProfile | undefined) {
  return profile?.factors.find((f) => f.key === "nifty")?.beta ?? null;
}
