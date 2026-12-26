# PortfolioPilot

A personal investing assistant for Indian markets that runs on your own Mac. It syncs your holdings from Groww, writes a pre-market brief every morning, grades that brief against what the market actually did, and helps you decide where new money should go.

- **Morning brief at 08:20.** It estimates Nifty's open and range and how each of your holdings is likely to move, and says whether anything needs action. Claude turns the numbers into a short, plain-language call.
- **Graded every day.** After the close, every prediction is scored automatically. A track record page shows what works and what doesn't.
- **Backtested, not guessed.** Each estimate comes from a model fitted on 2 years of market history and is tested on days it wasn't fitted on.
- **Private by default.** Your data stays in a SQLite file on your machine. Groww access is read-only, and Claude runs through your own Claude Code login, so there are no API keys to manage.

> PortfolioPilot is a personal tool, not financial advice. Its estimates are often wrong, and the track record page shows exactly how often.

New here? Start with the **[user guide](docs/GUIDE.md)** for a tour of each page and the daily routine.

---

## What's inside

| Page | What it shows |
| --- | --- |
| **Dashboard** | Current value, unrealised P&L, today's change, holdings, and events in the next 2 weeks |
| **Brief** | Expected Nifty open and day range, the expected move for each holding, action needed (yes/no), headlines, global cues |
| **Brief → Track record** | Hit rates, which opening-gap estimate misses least, accuracy per holding, and a day-by-day history |
| **Events** | Results dates, dividends, RBI and Fed decisions, and CPI releases for the next 30 days, each with a source link |
| **Insights** | What drives each holding (market, sector, commodity, currency), plus researched causes of its unusual days |
| **Plan** | Your target mix, drift warnings, a calculator that splits new money in whole ETF units, and your exposure to the rupee |

## How the morning brief works

```mermaid
flowchart LR
    A[Yahoo Finance<br/>indices, futures, VIX,<br/>rupee, gold, silver] --> C
    B[ET + Mint RSS<br/>headlines] --> C
    G[Groww<br/>holdings] --> C
    C[Models<br/>fitted weekly on<br/>2 years of history] --> D[Claude Code<br/>no tools: writes the call<br/>from the numbers only]
    D --> E[(SQLite<br/>brief saved 08:20)]
    E --> F[Grading at 16:05<br/>vs actual close]
    F --> H[Track record]
```

1. **Collect** (`src/lib/brief/market.ts`, `news.ts`). Global indices, S&P futures, Asian opens, India VIX, USD/INR, crude, gold and silver come from Yahoo Finance. Headlines come from Economic Times and Mint RSS feeds.
2. **Estimate** (`analysis.ts`, `calibration.ts`, `gift.ts`). The Nifty opening gap comes from the first of these that's available:
   - **GIFT Nifty**, read from pre-market headline text. There's no free feed for it, so a direction without a number only overrules other cues that point the opposite way.
   - **A fitted model:** `0.24 × average(US session + S&P futures since the US close, Asia's opening gap) − 0.87 × the rupee's overnight fall`. It's refitted weekly by minimising the average miss.
   - **The original 0.5 × cues rule**, kept as a fallback and for comparison.
3. **Holdings.** Gold and silver ETFs follow the metal's move in rupees since the last Indian close, scaled by each ETF's measured sensitivity to that move, with a range of one standard deviation of how far the ETF has ended from that estimate. Stocks follow the Nifty estimate scaled by each stock's sensitivity, with a range of one standard deviation of its unexplained daily move. Index ETFs and stocks are estimated at the open; gold and silver by the close.
4. **Verdict** (`verdict.ts`). The local Claude Code CLI (`claude -p --safe-mode`, with all tools turned off) turns the numbers and headlines into a structured call. If it fails, the numbers are still saved, and the call is retried from the same saved data.
5. **Grade** (`store.ts`). After the close, the call, the opening estimate, the range and each holding's estimate are scored against what happened: index ETFs against the official open of the index they track, stocks against their price at 09:20 (Yahoo's daily open is often a stray pre-open print), gold and silver against the close. Only pre-market predictions count. Regenerating after the open saves a separate update and never changes the grade.

## Accuracy

The Nifty opening-gap model was tested on **189 trading days it wasn't fitted on** (Feb–Dec 2026). The table shows the average miss in percentage points; lower is better.

| Estimate | Average miss | Days when the rupee moved ≥ 0.2% overnight |
| --- | --- | --- |
| Always guess a flat open | 0.464 | 1.388 |
| US session + Asian opens | 0.416 | 1.121 |
| + S&P futures since the US close | 0.406 | 1.052 |
| **+ overnight rupee move (current)** | **0.391** | **0.911** |

With the training and test periods swapped, the ranking held (0.328 → 0.287 → 0.273 → 0.269).

Overseas cues explain only part of Nifty's open. The model's real value is being measurably better than guessing, and knowing by how much. The live track record started on 8 Dec 2026 and is still too short to quote; check `/brief/track` for the current figure.

Other fitted relationships, refreshed automatically:

- **Gold ETF:** moves about 0.77% per 1% overnight move in gold (in rupees). Silver ETF: about 0.65%.
- **Each stock's sensitivity to Nifty and its typical unexplained move:** from 3 years of daily returns.
- **Each holding's sensitivity to the rupee:** from overlapping weekly moves over 2 years. Daily data hides the link, because USD/INR and the NSE close at different times of day.

## Quick start

**You need:**

- macOS. The app runs anywhere, but the scheduled jobs use launchd.
- Node 22.13+, which includes `node:sqlite`.
- The Claude Code CLI, installed and logged in (`claude` on your PATH).
- A Groww account with Trade API access, for holdings.

```bash
git clone https://github.com/Chinmay-27/PortfolioPilot.git
cd PortfolioPilot
npm install
cp .env.example .env      # then fill in the values (see Configuration below)
npm run dev               # http://localhost:3000
```

**To run it every day** (production server plus scheduled brief and grading):

```bash
npm run build
scripts/install-jobs.sh
```

| launchd job | When | What it does |
| --- | --- | --- |
| `com.portfoliopilot.server` | Always | Serves the app at http://localhost:3000, reachable only from this Mac, and restarts it if it stops |
| `com.portfoliopilot.morning-brief` | Weekdays 08:20, rechecked 08:35, 08:50 and 09:05; skipped on NSE holidays | Generates the brief. A recheck finishes anything an earlier run left undone and replaces a brief made overnight; a notification follows if it still isn't complete |
| `com.portfoliopilot.groww-reminder` | Weekdays 07:45 | Tries a Groww sync and shows a notification if today's API access still needs approving, so the 08:20 brief uses fresh holdings |
| `com.portfoliopilot.close-review` | Weekdays 16:05 | Grades the day and shows a macOS notification |

After changing code, run `scripts/rebuild.sh`. Logs are in `data/logs/`.

## Configuration

Settings go in `.env`, which is git-ignored.

| Variable | Required | Purpose |
| --- | --- | --- |
| `GROWW_API_KEY`, `GROWW_API_SECRET` | Yes | Read-only holdings sync from Groww |
| `BRIEF_TRIGGER_TOKEN` | For scheduled jobs | Shared secret the scripts send to the `/api/brief` routes. Any long random string works |
| `BRIEF_MODEL` | No | Claude model for the verdict and research (default `sonnet`) |
| `CLAUDE_BIN` | No | Path to `claude` if it isn't on the PATH |
| `APP_USERNAME`, `APP_PASSWORD` | Only if hosted | Turns on a login for every page. On Railway the app refuses to serve without a password |

## Project layout

| Path | What's there |
| --- | --- |
| `src/app/` | Pages (`brief`, `plan`, `events`, `insights`), Server Actions, and the API routes for scheduled jobs |
| `src/lib/brief/` | The morning brief: data collection, models, GIFT Nifty parsing, the Claude verdict, storage and grading |
| `src/lib/insights/` | Driver models per holding, and the research agent for unusual days |
| `src/lib/allocation.ts` | Target mix, splitting new money, rupee exposure |
| `src/lib/signals.ts` | Rules-based Buy more / Hold / Sell signals, shown only when a backtest on separate periods clearly backs them (after costs, for Sell) |
| `src/lib/events.ts` | Event discovery with Claude Code and web search |
| `src/lib/groww.ts` | Groww sync: token caching and the holdings snapshot |
| `src/lib/claude.ts` | Runs `claude -p` headless with a JSON schema; Groww credentials are never passed to it |
| `src/proxy.ts` | Optional single-user login |
| `scripts/` | launchd installer, server, brief, grading and rebuild scripts |

Built with Next.js 16 (App Router, Cache Components), React 19, Tailwind 4 and `node:sqlite`. There's no other runtime dependency.

## Privacy and safety

- **Your data stays on your machine.** It lives in `data/portfolio.db` on your Mac; back that file up to keep your history.
- **Groww access is read-only.** Only the holdings endpoint is called, and the app can't place orders.
- **Claude only sees what it needs.** Its verdict runs with no tools, so it can only use the numbers and headlines it's given. Event discovery and research can only search the web and read pages, and both treat web pages as untrusted data.
- **Credentials stay out of Claude.** Groww keys are removed from the environment before Claude Code starts.

## Known limitations

- **Holdings come only from Groww.** Groww's API has no trade history, so XIRR, realised P&L and dividends stay blank.
- **Groww needs a daily approval.** Approve API access at groww.in once a day; sessions expire at 06:00 IST. The brief warns when holdings are stale.
- **GIFT Nifty is read from headlines, not a price feed,** so on some days it's missing.
- **The research agent has no button.** Researching a holding's unusual days isn't wired into the app yet; the Insights page shows results from earlier runs.
- **The Mac has to be awake.** Jobs run only while the Mac is on. With the lid closed on battery, macOS can sleep through 08:20; the guide explains how to schedule a wake.
- **The same stock bought on NSE and BSE shows as two holdings.**
