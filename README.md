# Wealth Planner

A personal wealth advisor that tells you what to do next with your money,
following Protect → Allocate → Grow → Spend.

Built with plain HTML, CSS and JavaScript (no build step) on a Google Apps
Script backend over Google Sheets.

## Features

- Accounts, transactions, goals, categories and recurring bills
- Wealth Advisor with a ranked top recommendation, confidence and evidence
- Opportunity engine (goal completion, capital release, idle cash)
- Monthly Wealth Plan with step checkboxes, saved progress and past months
- Advisor Memory for tracking what you did with each recommendation
- Safe-to-spend, purchase evaluator, wealth sweep and projections
- Activity with the running balance after each entry, grouped by day
- Account, bill and activity detail sheets (label and value rows)
- Quick actions: add expense, pay bill, log income, ask the advisor
- Scan Receipt: the receipt is read on the phone (Tesseract, free and
  open source; the photo is never uploaded), then amount, store, date,
  category and account are shown for checking before anything is saved.
  Reads shop receipts and BDO-style card terminal slips; the card's last
  4 digits pick the account
- Share to the app (Android): in GCash, Maya or the gallery, Share →
  Wealth Planner opens the screenshot in Scan Receipt. Wallet screenshots
  have their own reading rules ("Paid to", "Total Amount Sent",
  "Recipient", the wallet picks the account). Needs the app installed on
  the home screen (`manifest.webmanifest` share target, `sw.js`,
  `shareReceipt.js`)
- Real interest rates for each credit card and loan (a month or a year),
  used by the Debt Reduction card and Ask the advisor debt answers
- Hide every amount with one tap, and light or dark appearance that
  follows the phone
- TEST and PERSONAL data modes (in Profile & Settings)
- Mobile responsive, with an app icon and Add to Home Screen
  (`manifest.webmanifest`, `icons/`)
- Instant start: the last data loaded is kept on the device and shown
  straight away while fresh numbers load from the Sheet (`app.js`)

See [ROADMAP.md](ROADMAP.md) for what comes next.

## Project layout

- `index.html`, `style.css`, `app.js`: app shell and data loading
- `tabs.js`: the five tabs (Home, Plan, Activity, Wealth, Details), each its
  own screen, and the Ask your advisor sheet opened from the Ask button
- `theme.css`: the premium "Private Banking" look (fonts, colours, spacing,
  cards, buttons, skeletons, empty states); loaded after `style.css`
- `icons.js`: the one icon set (Lucide, ISC licence); use `icon("name")`
  in JS or `<span data-icon="name">` in HTML, never emoji
- `api.js`: the one place the app talks to the backend (today the Apps
  Script web app); swapping backends means changing this file
- `userSettings.js`: the one place per-person settings are saved (profile,
  display choices, card interest rates, receipt helpers); today this
  device's localStorage, later the subscriber's account
- `preferences.js`: display choices kept on this device (light / dark /
  auto appearance, hidden balances, display name)
- `settings.js`: the Profile & Settings page opened from the initials
- `receipt.js`: Scan Receipt (Take photo / Upload, reading rules for PH card
  terminal slips, a second closer reading when unsure, review step with only
  doubtful fields marked, zoomable photo, save)
- `shareReceipt.js`: Share → Wealth Planner (picks up the shared picture
  or text) and the reading rules for GCash / Maya screenshots
- `sw.js`: service worker that only catches shared screenshots; it never
  stores the app's own files, so updates still show straight away
- `receiptImage.js`: cleans up a receipt photo on the phone before it is read
  (crop to the paper, straighten, flatten curl, even out shadows, size, sharpen)
- `tests/tools/receipt-ocr-check.js`: scorecard on the real sample receipts in
  `tests/fixtures/receipts/` (optional, needs `tesseract.js` and `sharp`)
- `debtRates.js`: card and loan interest rates (kept on this device)
- `accounts.js`, `goals.js`, `transactions.js`, `bills.js`, `dashboard.js`: screens
- `intelligence.js` and `*Engine.js`: decision engines
- `*.config.js` and `config.js`: all business policy, combined into `CONFIG`
- `Code.gs`: Apps Script backend
- `DemoData.gs`: the demo data (a second Apps Script file next to
  `Code.gs`); `demoProfile.js`: the matching "Load demo profile"
- `qa.js`, `qa-utils.js`: in-browser QA checks
- `tests/`: automated scenario tests (see below)

Engines read thresholds, weights and rules from `CONFIG`; they should not
hardcode business values (CONFIGURATION_STANDARD, AI-011).

## Automated tests

`tests/` holds realistic households (idle cash, protection gap, a goal
about to finish, overspending, no debt, a credit card, a new user and
more), each with a known right answer. The tests run every engine the way
the dashboard does and check the advice, the money math and that engines
don't contradict each other. They run on GitHub for every pull request
(the "Advisor scenario tests" check). To run them yourself, install
Node.js 20 or newer and run `node --test tests/*.test.js`.

When an engine changes on purpose, update the matching test in the same
pull request so the check stays green.

## Setup

1. Create a Google Sheet (one for TEST, one for PERSONAL) with tabs:
   Transactions, Accounts, Categories, Goals, RecurringBills, AdvisorMemory.
   The MonthlyPlans tab is created automatically by `Code.gs` the first time
   the app loads in each mode.
2. In Apps Script, open Project Settings > Script Properties and add
   `TEST_SPREADSHEET_ID` and `PERSONAL_SPREADSHEET_ID` (the long part of each
   sheet's URL between `/d/` and `/edit`).
3. Paste `Code.gs` into Apps Script and deploy it as a web app.
4. Set `BASE_URL` in `api.js` to the web app URL.
5. Open `index.html`.

## Demo data (for screenshots and demos)

`DemoData.gs` fills the TEST spreadsheet with Miguel Reyes, a
fictional 32-year-old operations manager in BGC who takes home
₱120,000 a month: 10 accounts (payroll, GCash, emergency fund,
travel fund, MP2, index fund, two credit cards, a car loan), 9
bills, 4 goals, six months of everyday spending at Philippine
shops, past advisor results and past monthly plans. Dates count
back from the day it runs, so it never looks stale.

It only ever writes to the sheet in `TEST_SPREADSHEET_ID`, and stops
without changing anything if that is missing or is the same sheet
as `PERSONAL_SPREADSHEET_ID`.

1. In the app: Profile & Settings, turn on **Use test data**, tap
   **Load demo profile** (once per phone or computer). This sets
   Miguel's money profile, card interest rates and card last 4
   digits for Test data only; your own profile is not touched.
2. In Apps Script, add `DemoData.gs` as its own file next to
   `Code.gs`, then run one of:
   - `resetDemoData`: reserve full; Pay off a card, Invest and
     Complete a goal cards
   - `resetDemoDataWithBonus`: the same plus 13th month pay from 3
     days ago (Windfall card)
   - `resetDemoDataBuildingReserve`: emergency fund still being
     built (Protection Gap card)
3. Refresh the app.

## Privacy

- Every call to `Code.gs`, reads included, is a POST with the data in the
  request body, through `apiPost` in `api.js`. Nothing private goes in a URL.
- Access key: add the Script Property `ACCESS_KEY` (any long password) and
  `Code.gs` only answers POST requests that carry it, and refuses all GET
  requests. Each browser asks for the key once and remembers it in
  localStorage. Without `ACCESS_KEY` the web app is open to anyone with its URL.
- Spreadsheet IDs are kept in Script Properties, not in this repo.
- `BASE_URL` stays in `api.js` because every browser running the app needs it.
  The access key is what keeps the data private.
- Interest rates and card last 4 digits are kept on the device only
  (localStorage), never the full card number and never sent to the Sheet.

## IDs

IDs are created by `Code.gs` and never change once saved.

| Entity | Format | Example |
| --- | --- | --- |
| Transaction | UUID | `0b6f…-…` |
| Account | `ACC` + timestamp | `ACC1732870000000` |
| Goal | `GOAL` + timestamp | `GOAL1732870000000` |
| Category | `CAT` + timestamp | `CAT1732870000000` |
| Advisor memory | `ADV` + timestamp | `ADV1732870000000` |
| Recurring bill | `RB` + 3-digit counter | `RB004` |
| Monthly plan | `PLAN_` + year + month | `PLAN_2026_NOV` (one per month) |
