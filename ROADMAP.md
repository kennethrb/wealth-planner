# Wealth OS Roadmap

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
