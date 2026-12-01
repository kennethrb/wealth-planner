# Money Stages Plan

**Which copy to update:** the Claude Doc at https://claude.ai/artifact/VUkxtCyZAbia6CPY9AKhC9 is the living plan. Edit it there first, then copy the change here and add a changelog row, so this file stays a matching snapshot in the repo. Planning only: nothing here is being built yet.

## Why this plan

Wealth Planner should help every Filipino, from a student on allowance to a high earner, by answering one question: "What should I do next with my money?" It stays a **Wealth OS**, not a budgeting tracker, as 01. PROJECT_CONTEXT says.

- **One advisor, one ladder.** Everyone gets the same "one next step" advisor. What changes is which step they are on.
- **Stay professional-first.** The premium subscription for professionals is still the business.
- **No tracker features.** No ipon challenges, streaks or utang tracker. Users type income and big bills once, and the app keeps answering "what should I do today?"
- **Fits the engines we have.** The engines already follow Protect, Allocate, Grow. A stage is just which step the person is on.

## The 5 money stages

People are grouped by **where their money is right now**, not by job or income label. The app places them from their numbers and moves them up as they improve.

| Stage | What it looks like | Typical next steps | Who is often here |
| --- | --- | --- | --- |
| 1. Survive | Income barely covers needs, or there is costly debt | Avoid traps like 5-6 loans, ₱1,000 buffer, government help | Minimum-wage workers, some students |
| 2. Stabilize | Bills covered, no safety net | 1 to 3 months of reserve, clear high-interest debt | Students, first jobbers |
| 3. Build | Steady monthly surplus | 6 months of reserve, MP2, goals with dates | Young professionals |
| 4. Grow | Reserve is done | Investing, net worth, house or business goals | Professionals |
| 5. Optimize | High income or many assets | Allocation, taxes, insurance, family's future | Senior professionals, business owners |

Survive-stage advice examples: "Keep ₱1,000 aside for emergencies"; "This 5-6 loan costs you ₱1,200 a month in interest. Paying it first saves more than anything else."; petsa de peligro "₱1,850 left for 9 days, so about ₱205 a day"; free help (SSS, PhilHealth, Pag-IBIG, 4Ps, TUPAD, DOLE); "Even ₱50 a week into a GCash GSave builds your first buffer."

### Two settings that change the wording, not the stage

- **How you're paid:** monthly, twice a month, weekly, daily, allowance, or irregular.
- **Who you support:** just me, a household, or family abroad (padala as a planned line).

## Setup: 5 quick questions

1. Monthly take-home pay: under ₱15k, ₱15–30k, ₱30–60k, ₱60–120k, ₱120k+.
2. How you're paid: monthly, twice a month, weekly, daily, allowance or irregular.
3. "If you lost your income today, how long could you cover your bills?" Under 2 weeks, 1 month, 3 months, 6 months or more.
4. Any high-interest loans (credit cards not paid in full, 5-6, online lending apps)? Yes or no.
5. Do you invest already (MP2, stocks, UITF)? Yes or no.

### Placement rules (first match wins)

1. **Survive:** high-interest debt, or covers under 1 month and nothing left at month end.
2. **Stabilize:** under 3 months of reserve, no costly debt.
3. **Build:** 3 to 6 months of reserve, saving monthly.
4. **Grow:** 6+ months of reserve and investing.
5. **Optimize:** Grow and net worth above about 5× yearly income, or income ₱120k+ a month.

User sees "Your stage: Stabilize, next is Build", never "low income", and can change it. Thresholds live in CONFIG. **Open decision:** thresholds are starting guesses.

## Monthly stage check

1. Measure reserve months, surplus, high-interest debt, investing and net worth.
2. Find the stage the rules point to.
3. Switch only after 2 months in a row.
4. Exception: a big drop like losing income switches right away.
5. Log it in Stage History ("Nov: Stabilize → Build").
6. Monthly review card: "You've reached Build. Your new reserve target is 6 months, and we'll start suggesting MP2." Button: Keep my old settings.

Always: user can override; own overrides never wiped; no shaming words; monthly review shows progress to next stage.

## Stage presets in CONFIG

| Setting | Survive | Stabilize | Build | Grow | Optimize |
| --- | --- | --- | --- | --- | --- |
| Reserve target | ₱1,000 flat | 3 months | 6 months | 6 months | 6–12 months |
| Savings rate to aim for | 5% | 10% | 20% | 25% | 30%+ |
| Debt alert above | Any high-interest loan | 30% of income | 20% | 15% | 10% |
| Engines that speak first | Traps, government help | Reserve, debt | Reserve, MP2, goals | Investing, net worth | Allocation, taxes, insurance |

Presets also set invest amount per step, tone and wording level. **Open decision:** all numbers are starting guesses.

Each user saves only `stage`, `stageSince` and `overrides`. Engines read preset, then overrides. Tuning one preset improves everyone in that stage.

## Pricing rule

- **The stage never changes the price.**
- Free plan for every stage: one next step, Safe to spend, basic goals.
- Premium (₱299/month, or a lower student/starter price they choose): statement import, monthly review PDF, net worth history, payday steps, investing depth.
- Suggest, never force (e.g. at Grow).
- Price lock for as long as they keep subscribing.
- Free trial and a yearly plan, not a tracker-style free tier.
- No ads, no selling financial products.

**Open decisions:** exact prices, trial length, partner funding (cooperative or NGO).

## Must solve before building

| # | Item | What it needs |
| --- | --- | --- |
| 1 | Logins and accounts | Build the subscription foundation (Supabase + Cloudflare Pages + PayMongo) first |
| 2 | Free vs Premium list | Final feature list per plan |
| 3 | Taglish | English or Taglish advice lines |
| 4 | Irregular and daily income | Safe to spend and payday steps based on "money in this week" |
| 5 | Privacy (RA 10173) | Privacy notice, consent, delete-my-data |
| 6 | "Not financial advice" wording | Clear notice in plain words |
| 7 | Crisis help | Point to SSS/Pag-IBIG calamity loans, debt counseling |
| 8 | Cheap phones, weak data | Test on a ~₱5,000 Android phone |

Success numbers: users moving up a stage in 6 months, free-to-Premium conversion, monthly retention.

## Quality promises for every user

1. Advice right for them (real pesos, "Why this?", reachable, numbers agree).
2. Same premium look for everyone; fast on cheap phones.
3. Easy for any reading level (English/Taglish, large text, contrast, screen readers).
4. Respect (no shaming, privacy by default, no bank login, eye button, delete data, no ads).
5. Proof it's working (monthly "₱X better off", stage celebrations).

### Persona testing before every release

| Persona | Likely stage | Pay pattern |
| --- | --- | --- |
| Student | Survive or Stabilize | Allowance |
| Minimum-wage worker | Survive | Weekly or daily |
| OFW family | Stabilize or Build | Padala from abroad |
| First jobber | Stabilize | Twice a month |
| Professional | Build or Grow | Twice a month or monthly |

Before launch: 5 to 10 real testers per stage.

## Open decisions

- [ ] Exact prices (Premium, student/starter, yearly, trial length)
- [ ] Final free vs Premium feature list
- [ ] Stage thresholds
- [ ] Preset numbers
- [ ] Partner funding for free users
- [ ] Start after the subscription foundation (logins) is built

## Changelog

| Date | Change |
| --- | --- |
| 2026-12-01 | Copied into the repo as docs/money-stages-plan.md. |
| 2026-12-01 | First version from today's brainstorm. |
