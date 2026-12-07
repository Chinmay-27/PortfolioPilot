# PortfolioPilot

A local portfolio manager for Indian stocks (NSE/BSE). Track buys, sells and dividends; see live value, P&L, day change and XIRR.

## Run it

```bash
npm install
npm run dev        # http://localhost:3000
```

Requires Node 22.13+ (uses the built-in `node:sqlite`). Your data lives in `data/portfolio.db` on your machine (git-ignored). Back up that file to keep your history.

## Groww sync (optional, read-only)

Put your Groww Trade API key and secret in `.env` (git-ignored):

```
GROWW_API_KEY=...
GROWW_API_SECRET=...
```

Holdings (quantity + average price) are then pulled from Groww every 5 minutes while you use the dashboard, or on **Refresh**. Only the read-only holdings endpoint is called — the app never places orders.

Groww requires approving API access **once a day** at https://groww.in/trade-api/api-keys (sessions expire at 6:00 AM IST). If the sync fails, the dashboard shows a link and keeps the last snapshot.

The API doesn't provide trade history, so XIRR and realised P&L still come from the Transactions page.

## Morning brief

The **Brief** page builds a pre-market outlook for a long-term investor: Nifty's expected open and range, what it likely means for each holding, whether anything needs action, and the relevant headlines.

1. **Data** (`src/lib/brief/market.ts`, `news.ts`): global indices, US futures, Asia, India VIX, rupee, crude, gold/silver from Yahoo Finance; headlines from Economic Times and Mint RSS.
2. **Rules** (`analysis.ts`): gap estimate = 0.5 × average(US futures, Asia today); range = ±1 day of India VIX; trend vs 50/200-day averages; gold/silver converted to rupees; expected move per holding.
3. **Verdict** (`verdict.ts`): your local Claude Code (`claude -p --safe-mode`, no tools) turns those numbers into a structured call. No API key needed — it uses your Claude login. If it fails, the brief still saves the numbers.
4. **Scoring** (`store.ts`): after each close, the call is graded against Nifty's actual move, building a track record.

Set `BRIEF_MODEL` (default `sonnet`) or `CLAUDE_BIN` in `.env` to change the model or the `claude` path.

## How it works

- **Prices**: Yahoo Finance chart API (`RELIANCE.NS`, `TCS.BO`), no API key. Cached for 60s; "Refresh prices" forces a refetch. Prices may be delayed.
- **Cost basis**: FIFO lot matching, brokerage/taxes included in cost (buys) and deducted from proceeds (sells).
- **XIRR**: buys are outflows, sells and dividends inflows, current market value is a final inflow today. Hidden until a position has 30+ days of history.
- **Dividends**: enter the net amount credited to your bank.

| Path | What |
| --- | --- |
| `src/lib/portfolio.ts` | FIFO positions, realised P&L |
| `src/lib/xirr.ts` | XIRR solver (Newton + bisection fallback) |
| `src/lib/quotes.ts` | Yahoo Finance quotes + cache |
| `src/lib/groww.ts` | Groww holdings sync (token caching, snapshot) |
| `src/lib/data.ts` | Reads for pages, dashboard aggregation |
| `src/app/actions.ts` | Server Actions: add/delete transactions and dividends |

## Known limitations

- Stock splits and bonus issues aren't adjusted automatically. Record a bonus as a BUY at ₹0; for a split, delete and re-enter at split-adjusted quantity/price.
- The same stock bought on NSE and BSE shows as two holdings.
