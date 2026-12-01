# Wealth Planner: the road to a premium app

**This is THE roadmap.** First written November 30, 2026. Last updated December 1, 2026 (see the changelog at the bottom).

Two rules that never change:

- **Never connect to bank accounts.** Make typing things in faster and smarter instead.
- **Redesigns change the look only.** The advisor engines behind the screens always stay.

## Where we are today (December 1, 2026)

Everything in **Quick wins** and **Next** is built and merged (PRs #31 to #47). The app now has the 5 premium screens, a button on every piece of advice, paste a bank text, statement import, payday steps, sharing screenshots to the app, bank badges and goal rings. Since PR #49 it also **works offline on the phone** and a save no longer reloads the whole Sheet.

What's left is the **Later** list, and almost all of it starts with **logins** (L1).

## Next up, in order

1. **L1, real accounts and logins.** Start now. Everything paid depends on it. It takes a few weeks and needs you to create free Supabase, Cloudflare and PayMongo accounts (the Subscription Foundation plan).
2. **L4, PH professional pack.** Can be built **at the same time** as L1, on today's app, because it is pure advice and needs no logins.
3. **L2, free trial, paywall and onboarding**, including the money stages screening. Starts once L1 works.
4. Then L3 (weekly note), L5 (couples), L6 (phone store apps) and L7 ("talk to a human"), in that order unless you decide otherwise.

## The short version (from the November 30 review)

The app already does something the big apps don't: it looks at your whole money picture and tells you the one thing to do next, in pesos, for a Filipino professional. That is the gap, and it is worth paying for.

Three things stood between the app and ₱299 a month. All three now have a fix built:

1. **Typing everything in is tiring.** Fixed by paste a bank text, recent shops, the keypad entry sheet, statement import, receipt and screenshot scanning, and share to the app.
2. **The advice doesn't show it worked.** Fixed by the monthly review ("₱X better off") and the net worth chart.
3. **The screens explain a lot but show little.** Fixed by the 5 premium screens, whole pesos, fewer "?" buttons and a button on every piece of advice.

## How we compare

| App | Price (about) | What they do best | What they don't do |
|---|---|---|---|
| **YNAB** | ₱6,300 a year | Strong budgeting habit: "give every peso a job" | No advice. You decide everything. Not built for PH. |
| **Monarch / Copilot** | ₱5,500 to ₱6,000 a year | Beautiful charts, net worth over time, clean transaction lists | Depend on bank syncing, which mostly doesn't work for PH banks. No "do this next". |
| **Money Manager, Wallet, Spendee** | Free to ₱2,000 a year | Very fast manual entry, category charts | Tracking only. No advice, no plan. |
| **GCash, Maya, bank apps** | Free | Your real balance, one tap to move money | Only see their own account. They sell you their products. |
| **Human financial planner** | ₱5,000 to ₱20,000 a session | Personal, trusted advice | Expensive, once a year, may sell insurance or funds. |
| **Wealth Planner** | ₱3,588 a year | Unbiased "do this next" from your whole picture, PH-ready (MP2, Pag-IBIG, SSS, 13th month, PH cards) | No logins or payments yet, so it can't be sold to strangers |

**Our angle:** a private planner in your pocket for the price of two coffees a month, that never asks for your bank password. "No bank login needed" is a selling point: it is safer, and it works with every PH bank and e-wallet.

## Roadmap

### Quick wins: all done ✅

| # | What | Status |
|---|---|---|
| Q1 | A button on every piece of advice ("Move ₱15,500 now") | ✅ Done, PR #31 |
| Q2 | Paste a bank or e-wallet text (BDO, BPI, GCash, Maya) | ✅ Done, PR #31 |
| Q3 | Remember shops: recent places as one-tap chips | ✅ Done, PR #31 |
| Q4 | Monthly 2-minute balance check | ✅ Done, PR #31 |
| Q5 | Big numbers in whole pesos | ✅ Done, PR #31 |
| Q6 | Fewer "?" buttons: tap the label for help | ✅ Done, PR #31 |
| Q7 | No developer text ("PERSONAL WEALTH OS", "TEST DATA MODE") | ✅ Done, PR #31 |
| Q8 | Show bills once on Plan | ✅ Done, PR #31 |

### Next: all done ✅

| # | What | Status |
|---|---|---|
| N1 | Monthly review: "You're ₱X better off", save as PDF | ✅ Done, PR #31 |
| N2 | Statement import (PDF or CSV) with a "to check" list on Activity | ✅ Done, PR #37 |
| N3 | Net worth over time, 1M / 6M / 1Y chart | ✅ Done, PR #31 |
| N4 | Spending this month at a glance, coloured category icons | ✅ Done, PR #31 |
| N5 | Payday ritual: 2-minute payday steps + "Remind me on payday" | ✅ Done, PR #36 |
| N6 | Goals with rings and finish dates | ✅ Done, PR #31 |
| N7 | Bank badges, accounts grouped with subtotals | ✅ Done, PR #31, then PRs #32 and #33 |
| N8 | Share GCash or Maya screenshots to the app (Android) | ✅ Done, PR #38 |

None of these needed a Code.gs change, except the bright account colours in PR #33.

### Since then: extras built along the way

| What | PR |
|---|---|
| Fast entry sheet: keypad first, Paste text, Scan receipt, recent places | #31 |
| Account icons: plain round badges, a custom icon per account, bright bank colours | #32, #33 |
| Edit account never overwrites the opening balance (uses an adjustment instead) | #34 |
| Home card spacing and a new 1-minute tour for the new screens | #35, #43 |
| Premium Home advice card: progress ring, amount button, ··· menu | #39 |
| Long subtitles stay inside their row on Record Activity | #40 |
| Scanner reads more app screenshots (GCash, Security Bank, MariBank, PLDT) | #41 |
| Eye button hides every amount, keeping its colour | #42 |
| Money stages plan doc | #44 |
| Phone Back button closes the pop-up on top, not the app | #45 |
| Premium pages: even card spacing, new Home order, premium Plan, Activity filters, Details | #46 |
| Saving and loading states for every save | #47 |
| **Offline-first on the phone:** opens with no connection; activity and advice Done/Later/Skip made offline wait on the phone and send themselves; "Offline / 2 waiting / All saved" status; Remove my data from this phone | #49 |
| **Only fetch what changed:** a save gets back just the changed row or tab instead of reloading the Sheet (save 5.0 s to 2.5 s, 162 KB to 0.4 KB in tests). Needs the new Code.gs pasted | #49 |
| App lock: fingerprint, face or a 4 or 6-digit PIN, locks on open and after time away, hides the app in the app switcher | #51 |
| Download my data, the "never ask for your bank password" promise, irregular income (money in this week), plain-words advice notice | #52 |

### Later (after logins and payments)

| # | What | Why | Status |
|---|---|---|---|
| L1 | **Real accounts and logins** (Supabase + Cloudflare Pages + PayMongo, the Subscription Foundation plan) | Can't sell to strangers on a Google Sheet. Everything paid depends on this. Carries over the offline-first rules from PR #49: phone first, server is the truth, IDs made on the phone, last edit wins with the older one kept in history, clear the phone on sign-out. | **Next up.** Needs your free Supabase, Cloudflare and PayMongo accounts. |
| L2 | **Free trial, paywall and onboarding.** 14 days free, then ₱299. A first run that shows advice within 3 minutes, **including the money stages screening** (5 quick questions that place you in Survive, Stabilize, Build, Grow or Optimize). | First impressions decide subscriptions. The stage makes the first advice fit the person. | After L1 |
| L3 | **Weekly email or push note.** "This week: ₱4,200 spent, 1 thing to do." | Brings people back without them having to remember. | After L1 |
| L4 | **PH professional pack.** 13th month and bonus planner, SSS / PhilHealth / Pag-IBIG contribution tracker, BIR 8% vs graduated tax for freelancers, HMO and insurance check. | Things no foreign app will ever do, and exactly what professionals worry about. | **Can start now**, alongside L1 |
| L5 | **Couples and households.** Share some accounts and goals with a partner. | Big reason people upgrade in Monarch. | After L1 |
| L6 | **Phone store apps** (Capacitor), selling subscriptions on the website. | Store presence builds trust; selling on the web avoids the 15 to 30% store cut. Also unlocks iPhone share-to-app. | After L1 and L2 |
| L7 | **"Talk to a human" add-on.** A 30-minute call with a licensed, fee-only planner who sees your Wealth Planner summary. | A premium tier on top of ₱299, and it backs up the app's advice. | Later |

### L1 trust and security: part of logins

These are part of L1, so people feel safe putting their money picture in the app.

| What | Why | Status |
|---|---|---|
| **Sign in with Google or an email code.** No passwords to create or forget. | Faster sign-up, and no password for anyone to steal. | With logins |
| **Optional app lock** with fingerprint, face or a PIN. | Keeps the app private if someone else picks up your phone. | ✅ Done, PR #51 (no Code.gs). A lock on this phone's copy for now; with logins the same PIN and fingerprint/face key guard the sign-in on this phone. |
| **Download my data** button. | Your data is yours to keep. Also part of the privacy law (RA 10173). | ✅ Done, PR #52 (no Code.gs). Settings > Data: everything as .json, activity as .csv, made on the phone. |
| **"Signed in on these devices"** list, with a way to sign a device out. | You can see where you're signed in and remove a lost phone. | With logins |
| **"We never ask for your bank password"** promise on the front page. | Turns "no bank syncing" into a reason to trust the app. | ✅ Done, PR #52. On the welcome screen, Settings > Security, statement import and the footer. |

### Open items from the money stages plan

These come from the Money Stages plan (living doc: https://claude.ai/artifact/VUkxtCyZAbia6CPY9AKhC9, repo copy `docs/money-stages-plan.md`). They need an answer before or during L2.

| Item | What it needs | When |
|---|---|---|
| **Taglish** | Choose English or Taglish for advice lines, per user | With L2 |
| **Irregular and daily income** | Safe to spend and payday steps based on "money in this week", not the 15th and 30th | ✅ Done, PR #52. Settings > How money comes in: Paydays (default) or It varies. |
| **Privacy (RA 10173, Data Privacy Act)** | Privacy notice, consent on sign-up, a "delete my data" button (the phone side exists since PR #49: Remove my data from this phone; L1 adds deleting the account itself and clears the phone on sign-out) | With L1 (must be ready before strangers sign up) |
| **"Not financial advice" wording** | A clear notice in plain words | ✅ Done, PR #52. Short line where advice is given, full "About the advice" sheet. |
| **Crisis help** | Point to SSS and Pag-IBIG calamity loans and debt counseling | With L2 |
| **Free vs Premium list** | Final list of what each plan gets | Before L2 |
| **AI Ask (with an API key)** | A smarter "Ask the advisor" using real AI, offered **as a premium feature later**. Today's Ask uses smart rules, no AI. | After L2 |
| **Cheap phones, weak data** | Test on a ~₱5,000 Android phone. Offline-first (PR #49) already covers no signal and slow data | Before launch |

Open decisions still waiting on you: exact prices (Premium, student/starter, yearly, trial length), stage thresholds and preset numbers.

## Design rules for a premium feel

Apply these whenever a screen is touched.

- **One big number per screen**, in the serif font, whole pesos. Everything else is smaller and quieter.
- **Every card ends in an action** or a clear "nothing to do".
- **Colour means something.** Green = good or grow, blue = info, amber = look at this, red = risk. Category colours are the only exception.
- **Show, then explain.** A chart or bar first, the words under it, help on tap.
- **Short words.** "₱15,500 to go", not "₱15,500 Remaining". "Moves", not "Transfer".
- **Feel.** Smooth sheet animations, a small tick when something saves, skeletons instead of spinners, pull to refresh.
- **Hide the engine.** Details is for curious users.

## Changelog

| Date | Change |
|---|---|
| 2026-11-30 | First version: review, comparison, Quick wins Q1 to Q8, Next N1 to N8, Later L1 to L7, 5 mockups. |
| 2026-12-01 | Made THE roadmap (replaces "05. ROADMAP v3 NO AI"). |
| 2026-12-01 | Marked Q1 to Q8 and N1 to N8 done with PR numbers (#31 to #47). Added "Since then" extras. L2 now includes the money stages screening. Added open items from the money stages plan (Taglish, irregular and daily income, RA 10173 privacy, AI Ask as a later premium feature). Added "Next up": L1 logins first, L4 PH pack alongside. |
| 2026-12-01 | Added offline-first on the phone and "only fetch what changed" (PR #49) to "Since then" and to Where we are. L1 now carries the offline-first rules (phone first, server is the truth, phone-made IDs, last edit wins with history, clear on sign-out). Privacy and cheap-phone items note what #49 already covers. |
| 2026-12-01 | Added "L1 trust and security": sign in with Google or an email code (no passwords), optional app lock (fingerprint, face or PIN), Download my data, a "signed in on these devices" list, and the "We never ask for your bank password" promise on the front page. |
| 2026-12-01 | App lock built (PR #51): marked done in L1 trust and security and added to "Since then". |
| 2026-12-01 | PR #52: Download my data and the bank password promise marked done in L1; irregular income and the "not financial advice" wording marked done in open items; added to "Since then". |
