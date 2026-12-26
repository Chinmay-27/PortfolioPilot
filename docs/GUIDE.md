# PortfolioPilot user guide

This guide covers how to use PortfolioPilot day to day: what each page tells you, how to read the numbers, and what to do when something goes wrong. For installation, see the [README](../README.md#quick-start).

**Contents**

1. [Your day with PortfolioPilot](#1-your-day-with-portfoliopilot)
2. [First-time setup](#2-first-time-setup)
3. [Reading the morning brief](#3-reading-the-morning-brief)
4. [The track record](#4-the-track-record)
5. [Plan: where new money should go](#5-plan-where-new-money-should-go)
6. [Events, Insights and signals](#6-events-insights-and-signals)
7. [Keeping it running](#7-keeping-it-running)
8. [Troubleshooting](#8-troubleshooting)
9. [Glossary](#9-glossary)

---

## 1. Your day with PortfolioPilot

| Time (IST) | What happens | What you do |
| --- | --- | --- |
| 06:00 | Groww's API session expires | Approve API access at [groww.in/trade-api/api-keys](https://groww.in/trade-api/api-keys). One click, once a day |
| 07:45 | On weekdays the app tries a Groww sync; if today's access isn't approved yet, a notification says so | If notified, approve it before 08:20 so the brief uses fresh holdings |
| 08:20 | The morning brief is generated, then rechecked at 08:35, 08:50 and 09:05 if anything failed | Open **Brief** before the market opens |
| 09:15 | NSE opens | Nothing, unless the brief says action is needed |
| 16:05 | The day is graded and a macOS notification shows the result | Glance at the notification, or open **Brief → Track record** |

Most days the brief will say no action is needed. That's intended: it's built for a long-term investor, and it flags only company news or unusually large moves.

## 2. First-time setup

1. **Install and run** the app. Follow the [Quick start](../README.md#quick-start), including `scripts/install-jobs.sh` so the brief runs on its own.
2. **Approve Groww** for the day, then open the **Dashboard** and click **Refresh**. Your holdings appear within a few seconds.
3. **Set your targets** on **Plan**. The starting values (60% large-cap index, 15% mid/small-cap, 10% stocks, 12% gold, 3% silver) are a generic long-term mix, not a recommendation for you.
4. **Generate a first brief** on **Brief** if it's before 09:15. Otherwise wait for tomorrow's 08:20 run, because only pre-market briefs are graded.
5. **Optional: schedule a wake** so a sleeping Mac doesn't miss 08:20. See [Keeping it running](#7-keeping-it-running).

## 3. Reading the morning brief

The brief reads from top to bottom: the call, then what it means for you, then the evidence.

### The call

- **Mood** is the expected direction for Nifty today: *bullish*, *mildly bullish*, *neutral*, *mildly bearish* or *bearish*. It's graded against Nifty's close. A move within ±0.25% counts as flat, so *neutral* is right on a flat day.
- **Confidence** is Claude's own estimate. Treat it as a rough guide, not a probability.
- **Headline** is the one-sentence summary. If you read only one thing, read this.
- **Action** says whether anything needs doing today. It says yes only for something material: news about one of your holdings, a holding moving more than about 4%, or a major scheduled event. It never suggests intraday trades.

### The numbers

| Number | What it means |
| --- | --- |
| **Expected open** | Nifty's estimated opening level. Underneath, a line explains which estimate was used: GIFT Nifty from the headlines, the fitted model, or the fallback rule. The alternatives are shown alongside |
| **Likely range today** | Last close ± one typical day's move, derived from India VIX. Nifty closes inside it about two days in three |
| **India VIX** | The market's expected volatility. Under 12 is calm, 12–18 normal, 18–25 elevated, and above 25 fearful |

### Your portfolio today

One row per holding:

- **Expected move:** the estimate for today, with the reason underneath (for example "Gold in ₹ since the last Indian close × 0.77"). Index ETFs and stocks are estimated *at the open*, because they follow the expected Nifty gap. Gold and silver ETFs are estimated *by the close*. A range is shown for stocks, because their own news can move them away from the market, and for gold and silver, because the metal often moves again during Indian hours.
- **In the news:** the holding appears in today's headlines, so it may move on its own.
- **Outlook:** Claude's up, flat or down call for the holding.
- **Signal:** a rules-based *Buy more*, *Hold* or *Sell* (see [signals](#signals)).
- **Actual (after the close):** the move the estimate is graded against (the official open of the index it tracks for index ETFs, the price at 09:20 for stocks, the close for gold and silver), with ✓ or ✗. For holdings graded at the open, the close is shown underneath.

The portfolio total at the bottom adds these up in rupees.

### The evidence

- **Headlines:** the stories Claude picked, each with a note on why it matters to you. Other news about your holdings is listed below them.
- **Coming up this week:** scheduled events from the **Events** page.
- **Bigger picture:** Nifty against its 200-day average, distance from its 52-week high, its 1-month return, and gold and silver over a month in rupees.
- **Global cues:** India, US, Asia and macro readings (S&P 500 and its futures, Asian indices, USD/INR, crude, gold, the US 10-year yield and the dollar index), each with its latest % change. Hover over one to see the date of its last trade.

### The buttons

- **Regenerate** fetches everything again. **Before 09:15** it replaces the brief. **After 09:15** it saves a separate *update*. The page shows the update with a link back to the pre-market prediction, and only the pre-market prediction is graded. This stops hindsight from improving the track record.
- **Retry verdict** appears when the Claude step failed. It asks again using the numbers saved at the time, so the call is still based on pre-market data.

## 4. The track record

**Brief → Full track record** answers one question: is the brief any better than guessing?

| Metric | Read it as |
| --- | --- |
| **Direction calls right** | How often the mood matched Nifty's close (up, flat or down). Random guessing scores about 33–50%, so judge it only after a few weeks of data |
| **Open inside expected range** | How often Nifty opened inside the brief's expected opening range |
| **Close inside VIX range** | Should be about 65–70%. Much lower means the ranges are too narrow |
| **Holding outlooks right** | Per-holding up, flat or down calls |
| **Portfolio estimate, typical miss** | Average gap between the estimated portfolio move and the actual one, in percentage points. Each holding counts at the open or the close, whichever its estimate predicts |
| **Which opening estimate works** | Average miss for each estimate: the one used, GIFT Nifty, the fitted model, the old rule, and "always guess flat". If the model can't beat always guessing flat, ignore its opening estimates |

Only briefs made before the open are counted, and days the market was closed are skipped.

## 5. Plan: where new money should go

### Targets and drift

Your holdings are grouped into five buckets: **large-cap index**, **mid/small-cap index**, **individual stocks**, **gold** and **silver**. The table shows each bucket's current share against your target. A warning appears when a bucket is 5 points or more off target.

To change targets, edit them under **Targets**. They must add up to 100.

### Splitting new money

Enter an amount and choose **Split it**:

- **Below target first:** money goes to the buckets furthest below target, in proportion to how far below they are.
- **Whole units:** it buys whole units of ETFs. Any money left after rounding goes, one unit at a time, to whichever affordable bucket is furthest below target.
- **What it buys:** more of what you already hold in each bucket, or a common low-cost ETF if you hold nothing there.
- **Never sells, and never picks stocks.** The stocks bucket shows only an amount, labelled "Stocks of your choice".
- **Mix after** shows where each bucket would land afterwards.

### Rupee exposure

This card shows how your portfolio has tended to move when the rupee weakens 1% against the dollar, broken down by bucket. If you've entered an amount above, it also shows the figure after that purchase.

- **Indian equities usually fall** when the rupee falls, partly because foreign investors sell.
- **Gold and silver usually rise,** because they're priced in dollars.
- **A number near 0 means you're hedged:** the two effects cancel out. A clearly negative number means a falling rupee costs you money.

These are loose tendencies measured over 2 years, not guarantees. Use them to see the direction of a change, for example whether adding more equity increases the exposure.

## 6. Events, Insights and signals

### Events

The **Events** page lists results dates, dividends, RBI and Fed decisions, CPI and other scheduled events for the next 30 days.

- **How they're found:** Claude Code searches the web once a day, preferring official sources (NSE, BSE, RBI, the Fed, BLS). Every event links to its source.
- **Confirmed or expected:** each event is marked *confirmed* if the date has been officially announced, or *expected* if it's inferred, for example from last year's timing.
- **Refresh events** runs the search now. It takes a few minutes.
- **Your own events:** add them with the form at the bottom. Automatic refreshes never delete them.

### Insights

For each holding, Insights shows:

- **Drivers:** how much it moves with Nifty, its sector, commodities and the rupee, measured over 3 years.
- **Risk:** its 3-year return, volatility, worst fall from a peak, and share of up days.
- **Unusual days:** days the drivers can't explain. Researched days show a cause (results, deal, group news, commodity prices and so on), a confidence level and sources.
- **What happened next:** for each type of cause, whether the move tended to continue or reverse over the next 5 and 20 days.

> Researching unusual days isn't wired to a button yet. The page shows results from earlier runs.

### Signals

Each holding gets **Buy more**, **Hold** or **Sell**, based on trend and momentum rules over a 20-trading-day horizon.

- **Only shown when the history clearly backs it.** The rules are backtested on up to 5 years of that holding's prices, on separate 20-day periods (so one long move isn't counted twenty times), leaving out the current run of the same signal (which would grade itself). *Buy more* must beat buying on any day, and *Sell* must fall by more than the 0.5% cost of selling and buying back, both by a clear statistical margin (t ≥ 2) over at least 15 periods. Otherwise the signal is *Hold*, with the reason. Expect *Hold* most of the time: that's the honest answer when the rules have no clear edge.
- **Capped weight.** *Buy more* is never shown for a holding that's already over 25% of the portfolio.
- **News can override it.** The brief may downgrade a signal to *Hold* when the news argues against acting.

## 7. Keeping it running

`scripts/install-jobs.sh` sets up three background jobs (see the [README](../README.md#quick-start) for the full table). Useful commands:

```bash
scripts/rebuild.sh                                   # after changing code: build and restart
tail -f data/logs/brief.log                          # watch the morning run
tail data/logs/review.log                            # recent grading results
launchctl kickstart gui/$(id -u)/com.portfoliopilot.morning-brief   # run the brief now
launchctl bootout gui/$(id -u)/com.portfoliopilot.server            # stop the server
scripts/install-jobs.sh                              # start or reinstall everything
```

**Sleep is the most common cause of a missed brief.** macOS can start the 08:20 job during a few-second background wake and then sleep again before it finishes.

- **What the app does about it:** the script keeps the Mac awake while it runs, waits for the network, and the 08:35, 08:50 and 09:05 rechecks finish anything left undone. Claude's time limit counts only time the Mac is awake, so sleeping mid-run delays the verdict instead of failing it. If the brief still isn't complete after the last run, a notification says so.
- **Make it dependable** by scheduling a real wake. This needs your password once:

```bash
sudo pmset repeat wakeorpoweron MTWRFSU 08:18:00
```

**A closed lid on battery always sleeps.** Leave the Mac plugged in or the lid open overnight if you rely on the brief.

**Holidays:** the brief is skipped on weekends and NSE holidays, and those days aren't graded. NSE doesn't allow its holiday list to be downloaded automatically, so `src/lib/calendar.ts` lists the fixed national holidays (26 Jan, 1 May, 15 Aug, 2 Oct, 25 Dec). Each December, add the coming year's festival holidays from NSE's holiday circular; until then, a brief still runs on those days.

**Only this Mac can open the app.** The server listens on 127.0.0.1, so other devices on your Wi-Fi can't reach it.

**Generating a brief overnight is fine.** A brief made before 08:00 can't see Asian markets or GIFT Nifty, so the Brief page marks it, and the 08:20 run replaces it with one made from the morning's data.

**Dev mode instead of the server:** stop the server job first so port 3000 is free, then run `npm run dev`.

## 8. Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Brief says "The AI verdict wasn't available" | Claude Code timed out or the Mac slept | Click **Retry verdict**. If it keeps failing, run `claude -p "hi"` in a terminal to check you're logged in |
| No brief today, or a notification says it didn't finish | The Mac was asleep or off from 08:20 to 09:05 | Before 09:15: **Generate** (or **Retry verdict**). After: generating still works, but that day isn't graded |
| Brief warns "Holdings last synced from Groww …" | Groww's API wasn't approved since the last close | Approve at [groww.in/trade-api/api-keys](https://groww.in/trade-api/api-keys), then **Refresh** on the Dashboard |
| Dashboard shows old prices | Prices are cached for 60 seconds, and Yahoo can lag | **Refresh** on the Dashboard |
| The page at localhost:3000 doesn't load | The server job stopped | `scripts/install-jobs.sh`, then check `data/logs/server.log` |
| Port 3000 already in use | `npm run dev` and the server job both running | Stop one of them (see [Keeping it running](#7-keeping-it-running)) |
| Events list is empty or old | The daily search failed | **Refresh events**. A failure shows as "Last refresh failed: …" on the Events page |
| A holding shows no history-based numbers | Yahoo has little usable history for some ETFs | The app uses a stand-in series for known cases (Tata Silver, MID150BEES); others may stay blank |

## 9. Glossary

| Term | Meaning |
| --- | --- |
| **Opening gap** | How far Nifty opens from the previous close, in % |
| **GIFT Nifty** | Nifty futures traded in GIFT City during hours when NSE is closed; the best early hint of the open |
| **India VIX** | The market's expected volatility over the next month; higher means bigger daily swings |
| **Beta / sensitivity** | How much one thing has moved per 1% move in another. 0.77 means "about three quarters as much" |
| **Average miss (MAE)** | The average distance between an estimate and what happened. Lower is better |
| **Tested on unseen days** | Accuracy measured on days the model wasn't fitted on. The only honest test |
| **Drift** | How far a bucket's share has moved from your target |
| **Hedge** | Holding things that move in opposite directions, so one risk (such as the rupee) cancels out |
