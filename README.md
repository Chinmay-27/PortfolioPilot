# PortfolioPilot

A local portfolio manager for Indian stocks (NSE/BSE). Track buys, sells and dividends; see live value, P&L, day change and XIRR.

## Run it

```bash
npm install
npm run dev        # http://localhost:3000
```

Requires Node 22.13+ (uses the built-in `node:sqlite`). Your data lives in `data/portfolio.db` on your machine (git-ignored). Back up that file to keep your history.

### Running it day to day (macOS)

`scripts/install-jobs.sh` installs three launchd jobs for your user (safe to re-run):

| Job | When | What |
| --- | --- | --- |
| `com.portfoliopilot.server` | Always | Production server on :3000 (`scripts/serve.sh`), restarted if it stops |
| `com.portfoliopilot.morning-brief` | Daily 08:20, rechecked 08:35, 08:50, 09:05 | Generates the brief (`scripts/morning-brief.sh`); a recheck does nothing if the brief is complete, retries the AI verdict if only that failed |
| `com.portfoliopilot.close-review` | Weekdays 16:05 | Grades the brief and shows a notification (`scripts/close-review.sh`) |

The scheduled scripts call the app with `BRIEF_TRIGGER_TOKEN` from `.env`. Logs are in `data/logs/`. After changing code, run `scripts/rebuild.sh` to build and restart the server. A job missed while the Mac sleeps runs when it wakes; one missed while it's off is skipped. macOS may start a job during a few-second background wake and put the Mac back to sleep mid-run: the morning script holds it awake while it runs (this works with the lid open; a closed lid on battery sleeps regardless) and the rechecks pick up anything left unfinished. For a dependable 08:20 run, schedule a wake: `sudo pmset repeat wakeorpoweron MTWRFSU 08:18:00`.

## Groww sync (optional, read-only)

Put your Groww Trade API key and secret in `.env` (git-ignored):

```
GROWW_API_KEY=...
GROWW_API_SECRET=...
```

Holdings (quantity + average price) are then pulled from Groww every 5 minutes while you use the dashboard, or on **Refresh**. Only the read-only holdings endpoint is called — the app never places orders.

Groww requires approving API access **once a day** at https://groww.in/trade-api/api-keys (sessions expire at 6:00 AM IST). If the sync fails, the dashboard shows a link and keeps the last snapshot.

The API doesn't provide trade history, so XIRR and realised P&L still come from the Transactions page. To fill it, download your order history from Groww, save it as CSV and use **Import trade history** there. Columns are matched loosely, so other brokers' CSVs work too; trades already recorded are skipped, and nothing is imported if the file would sell shares it never bought.

## Morning brief

The **Brief** page builds a pre-market outlook for a long-term investor: Nifty's expected open and range, what it likely means for each holding, whether anything needs action, and the relevant headlines.

1. **Data** (`src/lib/brief/market.ts`, `news.ts`): global indices, US futures, Asia, India VIX, rupee, crude, gold/silver from Yahoo Finance; headlines from Economic Times and Mint RSS.
2. **Rules** (`analysis.ts`): range = ±1 day of India VIX; trend vs 50/200-day averages; expected move per holding. The opening gap comes from, in order:
   - **GIFT Nifty** as reported in the pre-market headlines (`gift.ts`). There's no free GIFT Nifty feed, so its move is read from the news text; a direction without a number overrules overseas cues that point the other way.
   - A **fitted factor** × average(last US session plus S&P futures since its close, Asia's opening gap), refitted weekly on 2 years of history by minimising the average miss (`calibration.ts`). Overseas cues explain little of Nifty's open, so the factor is small (about 0.3) and the brief shows its typical miss next to "always guess flat".
   - The old 0.5 × average(US futures, Asia now) rule, as a fallback. All three are saved so the track record can compare them.
   - Gold and silver ETFs: the metal's move in rupees **since the last Indian close**, scaled by how much the ETF has followed it over the last 60 days.
   - Stocks: the Nifty estimate × the stock's measured sensitivity, with a range of ±1 day of its unexplained volatility, flagged when it's in the day's news.
3. **Verdict** (`verdict.ts`): your local Claude Code (`claude -p --safe-mode`, no tools) turns those numbers into a structured call. No API key needed — it uses your Claude login. If it fails, the brief still saves the numbers.
4. **Scoring** (`store.ts`): after each close, the call is graded against Nifty's actual move, and each holding's predicted move against its actual one. Only predictions made before the open are graded: regenerating after the open saves a separate update beside the pre-market brief, and a brief first made after the open isn't counted. `/brief/track` shows hit rates, which opening estimate misses least, and accuracy per holding.

The brief also warns when holdings haven't synced from Groww since the previous close, since it may then be using out-of-date holdings.

5. **Signals** (`src/lib/signals.ts`): Buy more / Hold / Sell per holding over 20 trading days from trend and momentum rules, shown only when a 5-year backtest on that holding beat simply holding; no Buy above 25% weight.
6. **Events** (`src/lib/events.ts`, `/events`): results, dividends, RBI/Fed decisions, CPI and other scheduled events for the next 30 days, found daily by Claude Code with web search (each with a source link), plus manual entries.

7. **Insights** (`src/lib/insights/`, `/insights`): 3 years of daily returns per holding regressed on market, sector, commodity and currency moves to find its drivers; unusual days (beyond what the drivers explain) are researched via Claude Code web search and grouped by cause, with what happened over the next 5 and 20 days.

8. **Plan** (`src/lib/allocation.ts`, `/plan`): a target mix across large-cap index, mid/small-cap index, individual stocks, gold and silver, with drift warnings and a calculator that splits new money toward the targets in whole ETF units, without selling. It never picks individual stocks.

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
| `src/lib/import.ts` | CSV trade-history parser |
| `src/app/actions.ts` | Server Actions: transactions, dividends, import, targets |

## Known limitations

- Stock splits and bonus issues aren't adjusted automatically. Record a bonus as a BUY at ₹0; for a split, delete and re-enter at split-adjusted quantity/price.
- The same stock bought on NSE and BSE shows as two holdings.
