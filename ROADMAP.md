# Wealth Planner Roadmap

**This is the roadmap from December 2026 on:** "Wealth Planner: the road
to a premium app" (review of November 30, 2026). It replaces the earlier
P0–P9 order below, which is kept for history.

Two rules that never change:

- **Never connect to bank accounts.** Make manual entry faster and
  smarter instead (paste a bank text, scan a receipt, statement import,
  monthly balance check).
- **Redesigns change the display only.** The advisor engines stay.

Goal: a premium app worth ₱299 a month to a Filipino professional.
Three blockers: slow entry, no proof the advice works, screens that
explain more than they show.

---

## Quick wins

| # | What | Status |
|---|---|---|
| Q1 | A button on the advice ("Move ₱15,500 now") | ✅ PR #31 |
| Q2 | Paste a bank or e-wallet text | ✅ PR #31 |
| Q3 | Remember shops (recent places) | ✅ PR #31 |
| Q4 | Monthly 2-minute balance check | ✅ PR #31 |
| Q5 | Big numbers in whole pesos | ✅ PR #31 |
| Q6 | Fewer "?": tap the label for help | ✅ PR #31 |
| Q7 | No developer text | ✅ PR #31 |
| Q8 | Show bills once on Plan | ✅ PR #31 |

## Next

| # | What | Status |
|---|---|---|
| N1 | Monthly review, save as PDF | ✅ PR #31 (from past activity, no Code.gs change) |
| N2 | Statement import (PDF/CSV) with a "to check" inbox | ✅ PR #37 (read on the phone, no Code.gs change) |
| N3 | Net worth over time, 1M / 6M / 1Y | ✅ PR #31 (replayed from activity) |
| N4 | Spending this month by category, coloured icons | ✅ PR #31 |
| N5 | Payday ritual (15th and 30th) + "Remind me on payday" | ✅ PR #36 (no Code.gs change) |
| N6 | Goals with rings and finish dates | ✅ PR #31 |
| N7 | Bank badges, accounts grouped with subtotals | ✅ PR #31 |
| N8 | Share screenshots to the app (Android) | ✅ PR #38 |

Also in PR #31: the fast entry sheet (keypad first, Paste text,
Scan receipt, recent places) from mockup 2.

## Later (after logins and payments)

Full detail, "Next up" order and changelog: [docs/premium-roadmap.md](docs/premium-roadmap.md).
Next up: L1 logins first; L4 PH pack can be built alongside.

| # | What |
|---|---|
| L1 | Real accounts and logins (Supabase plan). App lock (fingerprint, face or PIN) already done: PR #51 |
| L2 | Free trial, paywall and onboarding |
| L3 | Weekly email or push note |
| L4 | PH professional pack (13th month, SSS / PhilHealth / Pag-IBIG, BIR 8%, HMO) |
| L5 | Couples and households |
| L6 | Phone store apps (Capacitor), subscriptions sold on the web |
| L7 | "Talk to a human" add-on |

## Design rules for a premium feel

- One big number per screen, serif, whole pesos.
- Every card ends in an action or a clear "nothing to do".
- Colour means something: green good, blue info, amber look, red risk.
- Show, then explain: chart or bar first, words under it, help on tap.
- Short words: "₱15,500 to go", "Moves".
- Hide the engine: Details is for the curious.

---

# Earlier roadmap (P0–P9, 2026-11-29), kept for history

Revised order of the "Wealth OS Execution Roadmap" (v8, P0–P9), agreed
2026-11-29. Overlapping phases were merged and a cleanup phase was added
first so later phases build on config-driven engines.

Guiding principles: Protect → Allocate → Grow → Spend, Decision > Metric,
Recommendation First, One Fact → One Owner → One Source of Truth.

---

## What already exists

- Accounts, transactions, goals (with lifecycle), categories, recurring bills
- TEST / PERSONAL spreadsheet mode for reads and writes
- Advisor engines: protection, cash flow, capital allocation, wealth sweep,
  purchase evaluator, financial health, inflation, released capital
- Wealth State engine and ranked recommendations
- Opportunity engine: Goal Completion, Capital Release, Idle Cash
- Monthly Wealth Plan (generated each load, no saved progress yet)
- Advisor Memory with PENDING / COMPLETED / DEFERRED / IGNORED
- Ask the advisor (askAdvisor.js): smart rules, no AI. Reads affordability,
  spending, goal and reserve timing, debt payoff, what-if, cash and payday,
  and next-step questions and answers from the same engines as the cards
- Scan Receipt with a check-before-saving step (receipt.js): free and on the
  phone, photo clean-up (receiptImage.js), PH card terminal rules, doubtful
  fields marked, zoomable photo
- Add a category straight from Manage Categories
- Real card and loan interest rates (debtRates.js), typical rate only when blank

---

## 1. Cleanup ✅

- `CONFIG.monthlyPlan`: max actions, minimum opportunity priority,
  planning horizon, step and narrative rules
- Advisor scoring, confidence bands, evidence confidence and
  recommendation priorities moved into `CONFIG.advisor` (AI-011)
- AI-016 protection-gap hold applied to all opportunity types,
  set in `CONFIG.opportunity.visibility`
- Opportunity types and priorities match DATA_MODEL_REGISTRY
  (3 types, HIGH / MEDIUM / LOW)
- Stale ROADMAP, README and Code.gs notes updated

## 2. Monthly Plan progress tracking (was P2)

- Save the plan per financial month
- Check off execution steps; `completedSteps` reflects reality
- Plan status moves DRAFT → ACTIVE → COMPLETED / ABANDONED

## 3. Execution, outcomes and memory (was P1 + P3 + P7)

- Every recommendation has an execution state
- Record outcomes and actual wealth impact against the recommendation
- Recommendation and outcome history, advisor effectiveness

## 4. One advisor and navigation (was P0 + P6)

Layout: one advisor card first (next action, why, safe to spend,
next payday, reserve gap, Done / Later / Skip), then the month's plan,
open recommendations and results, net worth, and every engine card in
Advisor Details tabs (Cash, Protection, Growth, Tools).


- One Wealth Advisor in place of separate advisor cards
- Advisor-first navigation with execution, review and opportunity workspaces
- Lead with decisions and wealth impact, not financial data

## 5. Personalization (was P4)

- User Profile entity (needs a DATA_MODEL_REGISTRY entry first)
- Behavioral and strategy profiles that adapt recommendations

## 6. Opportunity expansion (was P5)

Built 2026-11-30:

- Debt Reduction, Protection Gap, Investment Deployment and Windfall
  opportunities, each a card on the Advisor page with Done / Later /
  Skip (saved to Advisor Memory as `OPP_<TYPE>` and measured after 30
  days). Investment Deployment replaces the Idle Cash card.
- `CONFIG.windfall` filled in: reserve gap first, then 40% goals,
  20% debt, 30% investing, 10% for you
- Income recorded as Bonus, 13th Month Pay or Tax Refund counts as a
  windfall (no Sheet or Code.gs change)

Still to do:

- Add the four new Opportunity Type values to DATA_MODEL_REGISTRY
- Store real card and loan interest rates (today a typical rate is
  assumed and shown on the card)

## 7. AI advisor (was P8 + P9)

- Advisor, opportunity, plan and memory APIs
- Natural language advisor, coaching and explanations that consume the
  existing decision engines rather than replace them
