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
- TEST and PERSONAL data modes
- Mobile responsive

See [ROADMAP.md](ROADMAP.md) for what comes next.

## Project layout

- `index.html`, `style.css`, `app.js`: app shell and data loading
- `accounts.js`, `goals.js`, `transactions.js`, `bills.js`, `dashboard.js`: screens
- `intelligence.js` and `*Engine.js`: decision engines
- `*.config.js` and `config.js`: all business policy, combined into `CONFIG`
- `Code.gs`: Apps Script backend
- `qa.js`, `qa-utils.js`: in-browser QA checks

Engines read thresholds, weights and rules from `CONFIG`; they should not
hardcode business values (CONFIGURATION_STANDARD, AI-011).

## Setup

1. Create a Google Sheet (one for TEST, one for PERSONAL) with tabs:
   Transactions, Accounts, Categories, Goals, RecurringBills, AdvisorMemory.
   The MonthlyPlans tab is created automatically by `Code.gs` the first time
   the app loads in each mode.
2. Paste `Code.gs` into Apps Script, set `TEST_SPREADSHEET_ID` and
   `PERSONAL_SPREADSHEET_ID`, and deploy it as a web app.
3. Set `BASE_URL` in `app.js` to the web app URL.
4. Open `index.html`.
