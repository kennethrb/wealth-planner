// ==================== FILE: guideTerms.js ====================
//
// The Money guide: every money word the app uses, explained in
// plain language with a peso example. One list feeds the ? help
// sheets, the Money guide page in Settings and the first-run
// tour (featureGuide.js, guideTour.js), so each term is written
// once and reads the same everywhere.
//
// Each term:
//   key       id used by helpButton("key") / showFeatureGuide("key")
//   title     shown as the sheet title
//   group     where it lives (GUIDE_GROUPS)
//   short     one line for the Money guide list
//   what      what it is, one or two plain sentences
//   why       why it matters
//   example   a peso example: a sentence, or
//             { intro, rows: [[label, amount]], total: [label, amount] }
//   formula   optional, shown folded as "How it's worked out"
//   related   optional, terms people mix it up with ("Not the same as")
//   live      optional, () => { label, value, note } read from your numbers
//   options   optional, for a dropdown or choice: one entry per choice,
//             { label, what, when, example }, shown as "Your choices"
//
// Display only: nothing here changes what the engines decide.

const GUIDE_GROUPS = [
    { key: "start", label: "Start here" },
    { key: "advisor", label: "Your advisor card" },
    { key: "opportunities", label: "Opportunities" },
    { key: "plan", label: "Plan and results" },
    { key: "details", label: "Details tab" },
    { key: "records", label: "Accounts, bills and goals" },
    { key: "profile", label: "Your money profile" }
];

// Small helpers for live values. Any failure (no data yet) just
// hides the "right now" line.
function guidePeso(value) {
    return typeof formatCurrencyWhole === "function"
        ? formatCurrencyWhole(value)
        : `₱${Math.round(Number(value) || 0).toLocaleString("en-PH")}`;
}

function guideSplitNote(weights) {
    if (!weights) return "";
    const pct = value => `${Math.round((Number(value) || 0) * 100)}%`;
    const parts = [
        [weights.goals, "goals"],
        [weights.debtReduction, "debt"],
        [weights.investments, "investing"]
    ].filter(([share]) => Number(share) > 0).map(([share, name]) => `${pct(share)} ${name}`);
    return parts.length ? `Split ${parts.join(" · ")}` : "";
}

function guideHasAccounts() {
    return typeof appData !== "undefined" && (appData.accounts || []).length > 0;
}

const GUIDE_TERMS = [

    // ---------- Start here ----------
    {
        key: "safeToSpend",
        title: "Safe to Spend",
        group: "start",
        icon: "wallet",
        short: "What you can spend freely until payday",
        what: "Money you can spend freely until your next payday. Bills, card and loan payments and cash needs due before payday, and a small buffer, are already set aside.",
        why: "Spending up to this amount won't leave a bill unpaid before your salary comes in.",
        example: {
            intro: "Say you have ₱60,000 in your everyday accounts.",
            rows: [["Everyday cash", "₱60,000"], ["Bills due before payday", "− ₱43,000"], ["Small buffer (20% of those bills)", "− ₱8,600"]],
            total: ["Safe to Spend", "₱8,400"]
        },
        formula: "Everyday cash − bills, debt payments and cash needs due before payday − buffer − money held for protected goals − any gap your next pay can't cover",
        related: ["spareCash", "payCycle"],
        live: () => {
            if (!guideHasAccounts()) return null;
            return { label: "Your Safe to Spend right now", value: guidePeso(getSafeToSpend().safeToSpend), note: "until payday" };
        }
    },
    {
        key: "spareCash",
        title: "Spare Cash",
        group: "start",
        icon: "coins",
        short: "What can go to goals, debt or investing",
        what: "Money you can put toward goals, debt or investing, after every bill and your emergency cushion are already taken care of.",
        why: "It is the one number every suggestion uses, so the advisor never tells you to invest money you need for rent next week.",
        example: {
            intro: "Say you have ₱200,000 in your everyday accounts.",
            rows: [["Everyday cash", "₱200,000"], ["Bills due before payday", "− ₱43,000"], ["Still needed for your 6-month cushion", "− ₱18,000"]],
            total: ["Spare Cash", "₱139,000"]
        },
        formula: "Everyday cash − bills due before payday − protected goal money − (buffer or cushion still needed, whichever is larger)",
        related: ["safeToSpend", "reserveGap", "spareCashSplit"],
        live: () => {
            if (!guideHasAccounts()) return null;
            const spare = getSpareCash();
            return { label: "Your Spare Cash right now", value: guidePeso(spare.amount), note: guideSplitNote(spare.split && spare.split.weights) };
        }
    },
    {
        key: "emergencyCushion",
        title: "Emergency cushion",
        group: "start",
        icon: "shield-check",
        short: "Months of living costs kept aside",
        what: "Money kept aside for a job loss, a hospital bill or a family emergency. Your Emergency Fund goal's target is the target; without one, we suggest months of living costs (your money profile sets how many).",
        why: "With a full cushion, a bad month doesn't turn into debt. Until it is full, filling it comes first.",
        example: {
            intro: "Your bills add up to ₱53,000 a month.",
            rows: [["Monthly bills", "₱53,000"], ["Months in your cushion", "× 6"]],
            total: ["Cushion target", "₱318,000"]
        },
        formula: "Your Emergency Fund goal's target. Suggested: monthly bills, debts and cash needs × cushion months (goal savings are not costs, so they're left out)",
        related: ["reserveGap", "spareCash"],
        live: () => {
            if (!guideHasAccounts()) return null;
            const position = getCapitalPosition();
            return {
                label: "Your cushion target",
                value: guidePeso(position.bufferTarget),
                note: position.targetFromGoal ? "Your Emergency Fund goal" : `${CONFIG.protection.emergencyFundMonths} months of bills (suggested)`
            };
        }
    },
    {
        key: "reserveGap",
        title: "Reserve Gap",
        group: "start",
        icon: "shield-alert",
        short: "How much your cushion is still missing",
        what: "How much more you need to reach your emergency cushion.",
        why: "While there is a gap, the advisor puts filling it first and pauses debt payoff and investing tips.",
        example: {
            rows: [["Cushion target", "₱318,000"], ["Already saved", "− ₱2,000"]],
            total: ["Reserve Gap", "₱316,000"]
        },
        related: ["emergencyCushion", "paused"],
        live: () => {
            if (!guideHasAccounts()) return null;
            const gap = getCapitalPosition().bufferShortfall;
            return gap > 0
                ? { label: "Your Reserve Gap right now", value: guidePeso(gap), note: "still to save", tone: "attention" }
                : { label: "Your cushion", value: "Full", note: "reserve target met" };
        }
    },

    // ---------- Advisor card ----------
    {
        key: "doThisNext",
        title: "Do this next",
        group: "advisor",
        icon: "compass",
        short: "The one step that helps most this month",
        what: "The single most useful step for this month, picked from everything the advisor checks: bills, your cushion, goals, debt and spare cash.",
        why: "You don't have to read every card. Do this one, tap Done, and the advisor picks the next.",
        example: "\"Fund Japan Trip with ₱5,000\" when that goal is ₱5,000 from done.",
        related: ["moneyModes", "confidence"]
    },
    {
        key: "moneyModes",
        title: "Money modes",
        group: "advisor",
        icon: "gauge",
        short: "Protect first, Play it safe, On track, Ready to grow, Growing well",
        what: "The badge at the top of the advisor card. It tells you where your money stands this month and what the advisor focuses on.",
        why: "It changes what you see: in Protect first, growth tips pause; in Growing well, they lead.",
        example: {
            rows: [
                ["Protect first: ₱2,000 cash, ₱43,000 bills before payday", "Keep cash"],
                ["Play it safe: bills covered, under 1 month of bills in cash", "Build a buffer"],
                ["On track: nothing urgent", "Keep going"],
                ["Ready to grow: a goal is ₱5,000 from done", "Finish it"],
                ["Growing well: cushion full, ₱689,000 idle", "Put it to work"]
            ]
        },
        related: ["doThisNext", "reserveGap"],
        live: () => {
            const mode = window.qaExecutiveBrief && window.qaExecutiveBrief.currentMode;
            return mode ? { label: "Your mode right now", value: plainMode(mode), note: "" } : null;
        }
    },
    {
        key: "confidence",
        title: "Confidence",
        group: "advisor",
        icon: "sparkles",
        short: "How strongly your numbers back the advice",
        what: "How strongly your own numbers back this advice. It starts near 50% when there is little data.",
        why: "It rises as you record accounts, bills and income. A low number means \"add more data\", not \"bad advice\".",
        example: "New user with no accounts: 48%. Clear monthly surplus and a full cushion: 100%.",
        live: () => {
            const value = window.qaExecutiveBrief && window.qaExecutiveBrief.confidence;
            return value != null ? { label: "Confidence right now", value: `${value}%`, note: "" } : null;
        }
    },
    {
        key: "payCycle",
        title: "Pay cycle and next payday",
        group: "advisor",
        icon: "calendar-days",
        short: "The days from one payday to the next",
        what: "The days from one payday to the next. Bills and Safe to Spend are counted per cycle.",
        why: "Cash comes back in on payday, so the advisor only needs to cover bills due before then.",
        example: "Paid on the 15th: the cycle runs Nov 15 to Dec 14, with 15 days left on Nov 30.",
        related: ["safeToSpend"],
        live: () => {
            const cycle = getCurrentPayCycle();
            return { label: "Next payday", value: formatShortDate(cycle.nextPayday), note: `${cycle.daysRemaining} days left` };
        }
    },
    {
        key: "irregularIncome",
        title: "Money that comes in at different times",
        group: "advisor",
        icon: "hand-coins",
        short: "For freelance, commission or business income",
        what: "When your income has no fixed payday, Safe to Spend keeps back every bill due in the next 30 days, and shows what's left as an amount a week. Your steps start in any week money comes in.",
        why: "There's no payday to count on, so a whole month of bills is covered first. Goals get a share of each amount you bring in.",
        example: "₱40,000 in this week, usually ₱80,000 a month: a goal with ₱10,000 a month gets ₱5,000.",
        related: ["safeToSpend", "payCycle"],
        live: () => {
            if (typeof isIrregularIncome !== "function" || !isIrregularIncome()) {
                return { label: "Your setting", value: "Fixed paydays", note: "Change it in Profile & Settings" };
            }
            return { label: "Money in this week", value: guidePeso(getMoneyInThisWeek().total), note: "" };
        }
    },
    {
        key: "netWorth",
        title: "Net worth",
        group: "advisor",
        icon: "landmark",
        short: "What you own minus what you owe",
        what: "Everything you own minus everything you owe.",
        why: "It is the clearest single measure of how you're doing. Rising net worth means you are getting wealthier.",
        example: {
            rows: [["What you own (banks, investments)", "₱1,150,000"], ["What you owe (cards, loans)", "− ₱285,000"]],
            total: ["Net worth", "₱865,000"]
        },
        formula: "Assets − liabilities"
    },
    {
        key: "askAdvisor",
        title: "Ask the advisor",
        group: "advisor",
        icon: "message-circle-question",
        short: "Questions answered from your own numbers",
        what: "Type a question and get an answer worked out from your own numbers.",
        why: "Quick answers without digging through cards. It is general guidance, not professional financial advice.",
        example: "\"When will I reach Japan Trip?\" or \"Can I afford ₱20,000 this weekend?\""
    },
    {
        key: "hideBalances",
        title: "Hide balances",
        group: "advisor",
        icon: "eye-off",
        short: "Mask every peso amount on screen",
        what: "The eye button masks every peso amount on screen.",
        why: "Handy when someone is looking over your shoulder. You can make it the default in Settings.",
        example: "₱865,000 shows as ₱••••••."
    },

    // ---------- Opportunities ----------
    {
        key: "opportunities",
        title: "Opportunities",
        group: "opportunities",
        icon: "sparkles",
        short: "Money moves found for you this month",
        what: "Specific money moves the advisor found for you this month, each with an amount and a date. Nothing moves until you do it yourself.",
        why: "They turn your Spare Cash into progress. High priority makes the biggest difference.",
        example: "\"Move ₱70,000 to investments this payday.\"",
        related: ["decisions", "spareCashSplit"]
    },
    {
        key: "decisions",
        title: "Done, Later and Skip",
        group: "opportunities",
        icon: "circle-check",
        short: "How you answer a suggestion",
        what: "Done means you did it. Later keeps it on your list. Skip means it isn't for you.",
        why: "Your answers build your track record, and the advisor checks 30 days later whether it helped.",
        example: "Tap Done after transferring the ₱70,000 to your investment account.",
        related: ["actedOn", "measuring"]
    },
    {
        key: "spareCashSplit",
        title: "Your share of Spare Cash",
        group: "opportunities",
        icon: "chart-pie",
        short: "How Spare Cash is divided",
        what: "How your Spare Cash is divided between goals, debt and investing, set by your money profile.",
        why: "A share with nowhere to go (no debt, or no goal to fund) moves to investing, so no peso sits idle.",
        example: {
            intro: "₱100,000 of Spare Cash, split 50 / 30 / 20.",
            rows: [["Goals (50%)", "₱50,000"], ["Extra debt payments (30%)", "₱30,000"], ["Investing (20%)", "₱20,000"]]
        },
        related: ["spareCash"],
        live: () => {
            if (!guideHasAccounts()) return null;
            const spare = getSpareCash();
            return { label: "Your split right now", value: guidePeso(spare.amount), note: guideSplitNote(spare.split && spare.split.weights) };
        }
    },
    {
        key: "debtReduction",
        title: "Debt Reduction",
        group: "opportunities",
        icon: "credit-card",
        short: "Pay extra on what costs the most interest",
        what: "Pay extra on the card or loan that charges you the most interest.",
        why: "Every peso paid early stops interest growing on it. That is a guaranteed return.",
        example: "Pay ₱15,000 to clear a Visa card at 3% a month and save about ₱5,400 a year.",
        related: ["interestRate"]
    },
    {
        key: "interestRate",
        title: "Interest saved and typical rates",
        group: "opportunities",
        icon: "chart-column",
        short: "How interest saved is estimated",
        what: "If you haven't entered a card or loan's real rate, the app assumes a typical 3% a month for cards and 9% a year for loans.",
        why: "Add the rate from your statement in Accounts for an exact figure.",
        example: "₱206,700 extra on a 9% car loan saves about ₱18,600 a year in interest.",
        options: [
            { label: "a month", what: "The rate is charged every month.", when: "Credit cards. Statements usually say \"3% per month\".", example: "3% a month on ₱25,000 = about ₱750 interest a month." },
            { label: "a year", what: "The rate is charged over a year.", when: "Housing, car, personal and student loans. Statements usually say \"per annum\".", example: "9% a year on ₱300,000 = about ₱27,000 interest a year." }
        ]
    },
    {
        key: "investmentDeployment",
        title: "Investment Deployment",
        group: "opportunities",
        icon: "trending-up",
        short: "Put your investing share to work by payday",
        what: "Move your investing share of Spare Cash into an investment account by payday.",
        why: "Cash in a savings account barely grows. Invested, it grows at the return from your money profile.",
        example: "₱70,000 at 6% a year grows to about ₱83,400 in 3 years.",
        related: ["assumedReturn", "spareCashSplit"]
    },
    {
        key: "goalCompletion",
        title: "Goal Completion",
        group: "opportunities",
        icon: "target",
        short: "A goal close enough to finish today",
        what: "A goal is close enough to finish today.",
        why: "Finishing it frees its monthly contribution for your next goal.",
        example: "Japan Trip is at ₱95,000 of ₱100,000. Put in ₱5,000 and it's done.",
        related: ["capitalRelease"]
    },
    {
        key: "capitalRelease",
        title: "Capital Release",
        group: "opportunities",
        icon: "recycle",
        short: "Money freed by a finished goal or debt",
        what: "When you finish a goal or pay off a debt, what you were paying into it every month is free again. Also shown as Released Capital.",
        why: "Without a plan it quietly turns into spending. The advisor suggests where to send it.",
        example: "Car loan paid off: ₱15,000 a month is free for your next goal."
    },
    {
        key: "idleCash",
        title: "Idle Cash",
        group: "opportunities",
        icon: "coins",
        short: "More cash than you need, earning little",
        what: "More cash in low-interest accounts than you need for bills and your cushion.",
        why: "Money at 0.1% a year loses value to rising prices.",
        example: "₱300,000 earning 0.1% in a savings account."
    },
    {
        key: "protectionGap",
        title: "Protection Gap",
        group: "opportunities",
        icon: "shield-alert",
        short: "Your cushion isn't full yet",
        what: "Your emergency cushion isn't full yet, and how long it will take at your current pace.",
        why: "This comes first. Other growth tips wait until it is filled.",
        example: "₱316,000 gap ÷ ₱20,000 left over a month ≈ 16 months.",
        related: ["reserveGap", "paused"]
    },
    {
        key: "windfall",
        title: "Windfall",
        group: "opportunities",
        icon: "gem",
        short: "How to split a bonus or 13th month pay",
        what: "One-off money: a bonus, 13th month pay or tax refund recorded in the last 30 days. Record it under Bonus, 13th Month Pay or Tax Refund so the app spots it.",
        why: "One-off money disappears fast. A plan keeps some for you and puts the rest to work.",
        example: {
            intro: "₱60,000 13th month pay, with your cushion already full.",
            rows: [["Goals (40%)", "₱24,000"], ["Debt (20%)", "₱12,000"], ["Investing (30%)", "₱18,000"], ["For you to enjoy (10%)", "₱6,000"]]
        },
        formula: "Fill any Reserve Gap first, then 40% goals, 20% debt, 30% investing, 10% for you"
    },
    {
        key: "paused",
        title: "Why some cards are paused",
        group: "opportunities",
        icon: "lock",
        short: "Protect first, then grow",
        what: "While your cushion has a gap, debt payoff and investing tips are paused.",
        why: "Investing money you may need next month is risky. They come back on their own once the cushion is full.",
        example: "Reserve Gap of ₱316,000: Debt Reduction and Investment Deployment show Paused.",
        related: ["reserveGap"]
    },

    // ---------- Plan and results ----------
    {
        key: "monthlyPlan",
        title: "Monthly plan",
        group: "plan",
        icon: "list-checks",
        short: "This month's priority as small steps",
        what: "This month's top priority broken into small steps you can tick off. It shows Active, In progress or Completed.",
        why: "Big goals happen one step at a time, and you can see past months too.",
        example: "\"Nov 2026 Plan: 1 of 3 steps done\" shows In progress."
    },
    {
        key: "planMonth",
        title: "Which month's plan",
        group: "plan",
        icon: "calendar-days",
        short: "This month, or look back at a past plan",
        what: "Pick this month to work on your plan, or a past month to see what that plan was and how it went.",
        why: "Looking back shows what worked. Past plans are read only, so nothing changes by looking.",
        example: "Pick Oct 2026 to see that you moved ₱20,000 to your emergency fund."
    },
    {
        key: "recommendations",
        title: "Your Recommendations",
        group: "plan",
        icon: "folder",
        short: "Advice waiting for you, and your track record",
        what: "Advice still waiting for your answer, plus your track record with past advice.",
        why: "It shows whether following the advice is actually helping.",
        example: "\"Open · 2\" means two suggestions are waiting for Done, Later or Skip.",
        related: ["actedOn", "worked", "measuring"]
    },
    {
        key: "actedOn",
        title: "Acted on",
        group: "plan",
        icon: "circle-check",
        short: "Share of advice you marked Done",
        what: "The share of advice you marked Done.",
        why: "Advice only helps when it's followed.",
        example: "3 of 4 tips marked Done = 75%.",
        related: ["worked"]
    },
    {
        key: "worked",
        title: "Worked",
        group: "plan",
        icon: "trending-up",
        short: "Share where your numbers improved",
        what: "Of the advice you acted on, the share where your numbers improved 30 days later.",
        why: "It is the honest score for the advisor itself.",
        example: "2 of 3 improved = 67%.",
        related: ["measuring"]
    },
    {
        key: "measuring",
        title: "Measuring",
        group: "plan",
        icon: "clock",
        short: "Results not in yet",
        what: "Advice you acted on less than 30 days ago. The result shows once 30 days pass.",
        why: "Money changes take a few weeks to show.",
        example: "Marked Done on Nov 20: the result shows on Dec 20."
    },

    // ---------- Details tab ----------
    {
        key: "availableCash",
        title: "Available cash",
        group: "details",
        icon: "banknote",
        short: "Everyday money you can use today",
        what: "Money in your everyday bank and e-wallet accounts that you can use today. Investments and protected accounts aren't counted.",
        why: "Only this money can pay the bills this month.",
        example: "Checking ₱50,000 + e-wallet ₱10,000 = ₱60,000."
    },
    {
        key: "protectedBills",
        title: "Protected bills and buffer",
        group: "details",
        icon: "shield",
        short: "Bill money treated as already spent",
        what: "Bills due before your next payday, plus a small buffer (20% of those bills) in case one comes in higher.",
        why: "This money is treated as already spent, so it never shows up as spendable.",
        example: "Rent ₱25,000 + car loan ₱15,000 + electricity ₱3,000 = ₱43,000, plus ₱8,600 buffer."
    },
    {
        key: "paydayPlan",
        title: "Payday Plan",
        group: "details",
        icon: "coins",
        short: "Where Spare Cash goes on payday",
        what: "The order to use your Spare Cash on payday: goals first, then extra debt payments, then investing.",
        why: "Payday is the easiest time to move money before it gets spent. Cash Flow Command Center and Wealth Sweep show the same split on purpose.",
        example: "₱100,000 of Spare Cash: ₱50,000 goals, ₱30,000 debt, ₱20,000 investing.",
        related: ["spareCashSplit", "wealthSweep"]
    },
    {
        key: "cashFlow",
        title: "Cash Flow Command Center",
        group: "details",
        icon: "gauge",
        short: "Does your cash cover your bills?",
        what: "A health check of whether your cash comfortably covers your regular bills, and how much is left to put to work.",
        why: "The advisor only suggests growth moves once this check passes.",
        example: "\"Healthy position: ₱689,000 of Spare Cash.\"",
        related: ["coverageRatio", "spareCash"]
    },
    {
        key: "coverageRatio",
        title: "Coverage ratio",
        group: "details",
        icon: "gauge",
        short: "How many months of bills your cash could pay",
        what: "How many months of bills your cash could pay if no money came in. Under 1x is a warning; 3x or more is healthy.",
        why: "It shows how long you'd be fine after a job loss.",
        example: "₱393,000 cash ÷ ₱37,000 of bills a month = 10.6x, about 10 months.",
        formula: "Available cash ÷ monthly bills"
    },
    {
        key: "upcomingBills",
        title: "Upcoming and overdue bills",
        group: "details",
        icon: "receipt",
        short: "Bills due this pay cycle",
        what: "Bills due this pay cycle and how many you've marked paid. Overdue means the due day passed without a recorded payment.",
        why: "Recording payments keeps Safe to Spend right.",
        example: "1 of 3 paid (33%). Electricity was due Nov 25: record it to clear the warning."
    },
    {
        key: "cashRequirement",
        title: "Cash Requirement Planner",
        group: "details",
        icon: "banknote",
        short: "Physical cash to withdraw this month",
        what: "How much physical cash to withdraw this month for bills you pay in cash.",
        why: "One planned withdrawal instead of many ATM trips.",
        example: "Helper's salary ₱8,000 + tricycle ₱1,500 = withdraw ₱9,500."
    },
    {
        key: "monthlyActionPlan",
        title: "Monthly Wealth Action Plan",
        group: "details",
        icon: "list-checks",
        short: "Every action the advisor ranked",
        what: "Every action the advisor considered this month, ranked by how much it helps. The top one becomes Do this next.",
        why: "You can see what else is worth doing once the top step is done.",
        example: "1. Fund Japan Trip  2. Pay down the car loan  3. Invest.",
        related: ["doThisNext"]
    },
    {
        key: "financialHealth",
        title: "Financial health and savings rate",
        group: "details",
        icon: "chart-column",
        short: "Income versus spending",
        what: "A quick check of income versus spending. Monthly surplus is what is left over; savings rate is the share of income you keep.",
        why: "Saving 20% or more of income is the target.",
        example: "₱100,000 in − ₱70,000 out = ₱30,000 surplus, a 30% savings rate."
    },
    {
        key: "protectionCapacity",
        title: "Protection Capacity",
        group: "details",
        icon: "shield-check",
        short: "Is your cushion full?",
        what: "Whether your emergency cushion is full, and what that means for the rest of your money.",
        why: "A full cushion is what unlocks investing advice.",
        example: "\"Emergency reserve target has been met.\"",
        related: ["emergencyCushion"]
    },
    {
        key: "goalFunding",
        title: "Goal Funding Optimizer",
        group: "details",
        icon: "target",
        short: "How much to put into each goal",
        what: "How much to put into each goal this month, starting with the one closest to done. Shows Paused while your cushion has a gap.",
        why: "Finishing goals one by one beats spreading money thin.",
        example: "Japan Trip ₱5,000, then House ₱10,000."
    },
    {
        key: "wealthSweep",
        title: "Wealth Sweep",
        group: "details",
        icon: "shuffle",
        short: "Moving Spare Cash where it works",
        what: "Moving Spare Cash out of everyday accounts into goals, debt and investments so it doesn't sit idle.",
        why: "Idle cash loses value to rising prices.",
        example: "Sweep ₱689,000: ₱482,300 to investing, ₱206,700 to debt.",
        related: ["paydayPlan", "spareCash"]
    },
    {
        key: "wealthGrowth",
        title: "Wealth growth",
        group: "details",
        icon: "trending-up",
        short: "How fast your net worth is rising",
        what: "How fast your net worth is rising, based on what you save each month.",
        why: "A steady climb matters more than any single month.",
        example: "Saving ₱90,000 a month adds about ₱1,080,000 a year."
    },
    {
        key: "projection",
        title: "Wealth Projection",
        group: "details",
        icon: "chart-column",
        short: "Where your wealth could be in 5 to 20 years",
        what: "An estimate of your future wealth if you keep saving and investing at today's pace. It is an estimate, not a promise.",
        why: "It shows what today's habits add up to.",
        example: "₱52,500 invested a month at 6% a year: about ₱3,660,000 in 5 years.",
        related: ["assumedReturn"]
    },
    {
        key: "assumedReturn",
        title: "Assumed return (CAGR)",
        group: "details",
        icon: "chart-column",
        short: "The yearly growth projections assume",
        what: "The average yearly growth the projections assume, from your investing style: Cautious 4%, Balanced 6%, Growth 8%. CAGR means average growth per year, compounded.",
        why: "Small differences in return add up over many years.",
        example: "₱100,000 at 6% a year is about ₱119,100 after 3 years."
    },
    {
        key: "assetAllocation",
        title: "Asset allocation",
        group: "details",
        icon: "chart-pie",
        short: "Your cash versus investments mix",
        what: "How your money is split between cash and investments, compared with a target mix.",
        why: "Too much cash grows slowly; too little is risky.",
        example: "Target 20% cash: about ₱200,000 in cash out of ₱1,000,000 in total."
    },
    {
        key: "purchaseEvaluator",
        title: "Purchase Evaluator",
        group: "details",
        icon: "shopping-cart",
        short: "Check a price before you buy",
        what: "Type a price before you buy and see whether it is Safe, a Stretch (more than Safe to Spend) or Risky (it would eat into bill money).",
        why: "A two-second check before a big purchase.",
        example: "₱75,000 phone with ₱60,000 Safe to Spend: Stretch.",
        related: ["safeToSpend"]
    },
    {
        key: "scenarioWorkbench",
        title: "Scenario Workbench",
        group: "details",
        icon: "flask-conical",
        short: "Try a \"what if\" without saving",
        what: "Try a \"what if\" change and see the effect on your numbers without saving anything.",
        why: "Test a decision before you make it.",
        example: "\"What if groceries go up ₱5,000 a month?\""
    },
    {
        key: "fundingOptimization",
        title: "Funding Optimization",
        group: "details",
        icon: "shuffle",
        short: "Accounts short of money, or with too much",
        what: "Spots accounts that will run short for their bills, and accounts holding more than they need.",
        why: "A transfer in time avoids a bounced payment.",
        example: "\"Savings needs ₱2,000 more before the 25th.\""
    },

    // ---------- Accounts, bills and goals ----------
    // Terms with "options" explain each choice in a dropdown: what
    // it means, when to pick it, and a peso example.
    {
        key: "assetLiability",
        title: "Asset or liability",
        group: "records",
        icon: "landmark",
        short: "Something you own, or something you owe",
        what: "An asset is something you own, like a bank balance or investment. A liability is something you owe, like a credit card or loan.",
        why: "Net worth is assets minus liabilities, so picking the right one keeps your net worth correct.",
        example: "Savings account = asset. Visa card = liability.",
        options: [
            { label: "Asset", what: "Money or things you own.", when: "Bank and e-wallet accounts, cash, investments, a house or a car.", example: "BPI Savings with ₱50,000 adds ₱50,000 to your net worth." },
            { label: "Liability", what: "Money you owe someone.", when: "Credit cards and any loan. Enter the amount you still owe as a positive number.", example: "Housing loan with ₱639,000 still owed takes ₱639,000 off your net worth." }
        ]
    },
    {
        key: "accountCategory",
        title: "Account category",
        group: "records",
        icon: "wallet",
        short: "What kind of account it is",
        what: "The kind of account. The list follows Net Worth Type: assets show things you own, liabilities show what you owe.",
        why: "Only Cash, Checking and Savings count as money you can spend. For cards and loans it sets the typical interest rate.",
        example: "GCash wallet = Cash. Payroll account = Checking. Car loan = Car Loan.",
        related: ["assetLiability", "protectedAccount"],
        options: [
            { label: "Cash", what: "Physical cash or an e-wallet.", when: "Your wallet, a cash envelope, GCash or Maya.", example: "₱3,000 in your wallet. Counts as spendable." },
            { label: "Checking", what: "The everyday bank account where pay lands and bills leave.", when: "Your payroll or current account.", example: "Payroll account with ₱45,000. Counts as spendable." },
            { label: "Savings", what: "A bank or digital bank savings account.", when: "Money you keep in the bank but don't spend every day.", example: "Savings with ₱120,000. Counts as spendable unless you mark it Protected." },
            { label: "Investment", what: "Money invested to grow: UITF, mutual fund, stocks, MP2, time deposit.", when: "Money you can't use for this month's bills.", example: "₱80,000 UITF. Counts toward net worth, never as spendable." },
            { label: "Property", what: "The value of a house, condo or lot you own.", when: "You want your net worth to include real estate.", example: "Condo worth ₱3,500,000." },
            { label: "Vehicle", what: "What your car or motorcycle could sell for today.", when: "You want your net worth to include a vehicle.", example: "Car worth ₱600,000." },
            { label: "Credit Card", what: "What you owe on a credit card.", when: "Any credit card. Card rates are usually quoted a month.", example: "Visa with ₱25,000 owed at 3% a month." },
            { label: "Housing Loan", what: "A home loan from a bank or Pag-IBIG.", when: "You are paying off a house or condo.", example: "₱639,000 still owed at 6.5% a year." },
            { label: "Car Loan", what: "A loan used to buy a vehicle.", when: "You are paying off a car or motorcycle.", example: "₱300,000 still owed at 9% a year." },
            { label: "Personal Loan", what: "A cash loan: bank, SSS, Pag-IBIG salary loan or a lending app.", when: "You borrowed cash for any purpose.", example: "₱50,000 salary loan." },
            { label: "Student Loan", what: "A loan used to pay for school.", when: "You are paying off tuition.", example: "₱80,000 study loan." },
            { label: "Other Debt", what: "Anything else you owe.", when: "Money borrowed from family or friends, or debt that fits nowhere else.", example: "₱20,000 borrowed from a relative." }
        ]
    },
    {
        key: "accountRoles",
        title: "Account roles",
        group: "records",
        icon: "wallet",
        short: "Everyday, Emergency fund, Set aside, Investing",
        what: "What each account is for. The role decides what the advisor may suggest with its money.",
        why: "Protected roles keep money out of spending and investing advice.",
        example: {
            rows: [
                ["Everyday: payroll account, e-wallet", "Spendable"],
                ["Emergency fund: separate savings", "Protected, counts to cushion"],
                ["Set aside: ₱40,000 for June tuition", "Protected, not cushion"],
                ["Investing: UITF, MP2, index fund", "Grows, not spendable"],
                ["Card or loan", "Money owed"]
            ]
        },
        options: [
            { label: "Everyday", what: "Money you use to live: pay comes in, bills and spending go out.", when: "Your payroll account, e-wallet or cash.", example: "Payroll account with ₱45,000: the advisor can count it as spendable." },
            { label: "Emergency fund", what: "Rainy-day money for job loss or a hospital bill.", when: "A savings account you keep only for emergencies.", example: "₱150,000 in a separate savings: protected and counted toward your cushion." },
            { label: "Set aside", what: "Money saved for one known cost.", when: "Money already promised to something, like tuition or a trip.", example: "₱40,000 for June tuition: protected, never suggested for anything else." },
            { label: "Investing", what: "Money meant to grow over years.", when: "UITF, mutual funds, stocks, MP2.", example: "₱80,000 UITF: counts in net worth, never as spendable." },
            { label: "Card or loan", what: "Money you owe.", when: "Credit cards and loans.", example: "Car loan with ₱300,000 owed." }
        ]
    },
    {
        key: "protectedAccount",
        title: "Protected account",
        group: "records",
        icon: "lock",
        short: "Money the advisor leaves alone",
        what: "Tells the advisor whether it may count this account's money as spendable or suggest using it.",
        why: "Keeps an emergency fund or earmarked money safe from your own plans.",
        example: "Emergency fund with ₱150,000: Protected = Yes.",
        options: [
            { label: "No", what: "The advisor may count this money as spendable and suggest moving it.", when: "Everyday accounts: payroll, e-wallet, cash.", example: "Payroll account with ₱45,000: part of Safe to Spend." },
            { label: "Yes", what: "The advisor leaves this money alone. It is never spendable and never suggested for goals or investing.", when: "An emergency fund, or money already promised to something.", example: "₱150,000 emergency fund: not in Safe to Spend." }
        ]
    },
    {
        key: "minimumBalance",
        title: "Minimum balance",
        group: "records",
        icon: "landmark",
        short: "What the bank requires you to keep",
        what: "An amount the bank requires you to keep in the account. The advisor never counts it as spendable.",
        why: "Falling below it can cost a monthly fee.",
        example: "₱10,000 maintaining balance."
    },
    {
        key: "commitmentType",
        title: "Commitment type",
        group: "records",
        icon: "repeat",
        short: "Bill, Debt, Cash Requirement or Lifestyle",
        what: "What kind of regular payment this is.",
        why: "Bills and debt payments due before payday are held back from Safe to Spend, so the money is there on the due date.",
        example: "Rent = Bill. Helper's salary paid in cash = Cash Requirement.",
        options: [
            { label: "Bill", what: "A fixed must-pay that is not a loan.", when: "Rent, electricity, water, internet, phone, insurance, tuition.", example: "Rent ₱15,000 due the 5th: held back before payday." },
            { label: "Debt", what: "A regular payment on something you owe.", when: "Loan amortization or your monthly card payment.", example: "Car loan ₱12,500 due the 20th: held back before payday." },
            { label: "Cash Requirement", what: "A regular payment you make in physical cash. It is not held back before payday like a Bill.", when: "Anything you withdraw first: helper's salary, tricycle, palengke. To add it to Cash to Withdraw, give its category a cash account as Funding source.", example: "Helper's salary ₱8,000, paid in cash." },
            { label: "Lifestyle", what: "Planned everyday spending, not a must-pay. It counts in your monthly commitments but is not held back before payday.", when: "Groceries, gas, eating out, subscriptions you could pause.", example: "Groceries ₱10,000 a month." }
        ]
    },
    {
        key: "budgetType",
        title: "Budget type",
        group: "records",
        icon: "tag",
        short: "Income, Expense, Savings, Debt or Transfer",
        what: "What a transaction does with your money. The same five words also filter your activity list.",
        why: "Transfers aren't spending, so they don't count against you.",
        example: "Moving ₱5,000 from your bank to your e-wallet = Transfer.",
        related: ["runningBalance", "category"],
        options: [
            { label: "Income", what: "Money coming in.", when: "Salary, bonus, 13th month pay, sideline earnings, refunds.", example: "Salary ₱45,000 into your payroll account." },
            { label: "Expense", what: "Money spent and gone.", when: "Food, bills, shopping, transport.", example: "Groceries ₱3,200 from your e-wallet." },
            { label: "Savings", what: "Money put aside for later.", when: "Money into savings, MP2 or a goal. It does not move a goal by itself: update the goal too.", example: "₱5,000 into your Travel Fund." },
            { label: "Debt", what: "A payment on something you owe.", when: "Card payment or loan amortization.", example: "₱12,500 car loan payment." },
            { label: "Transfer", what: "Money moved between two of your own accounts. It is not spending.", when: "Bank to e-wallet, or payroll to savings. Pick both accounts.", example: "₱5,000 from BPI to GCash." }
        ]
    },
    {
        key: "category",
        title: "Category",
        group: "records",
        icon: "tag",
        short: "The label that groups your spending",
        what: "A label like Groceries, Rent or Salary. The list follows the Budget type you picked. Add or rename your own with Manage Categories.",
        why: "Categories show where your money goes and power What If and Can I Afford It.",
        example: "₱3,200 at the supermarket = Expense, category Groceries.",
        related: ["budgetType", "fundingSource"]
    },
    {
        key: "fundingSource",
        title: "Funding source",
        group: "records",
        icon: "wallet",
        short: "The account that usually pays this category",
        what: "When you create a category, the account that usually pays for it.",
        why: "It shows which account each kind of spending comes out of. Pick a cash account and bills in this category are added to Cash to Withdraw.",
        example: "Category Helper's Salary, funding source Cash Wallet: its ₱8,000 is added to Cash to Withdraw."
    },
    {
        key: "billWatch",
        title: "Bill watch",
        group: "records",
        icon: "gauge",
        short: "Keeps each bill's protected amount close to what you really pay",
        what: "Bill watch compares each bill with what you actually paid. For a bill that changes, like electricity or water, Safe to Spend protects the higher of your 3-month average and last month, and never less than the amount you typed. It tells you when a bill moves more than 10%, when a fixed bill changes price, and when you've paid the same payee 3 months in a row without it being a bill.",
        why: "A hot month or a price increase shouldn't leave a bill short before payday.",
        example: "Meralco set at ₱2,800, but you paid ₱2,650, ₱2,900 and ₱3,600: Safe to Spend protects ₱3,600 and asks if you want to update the bill.",
        related: ["safeToSpend", "amountType"]
    },
    {
        key: "amountType",
        title: "Amount type",
        group: "records",
        icon: "repeat",
        short: "Fixed or Variable",
        what: "Whether the bill is the same every month.",
        why: "For a Variable bill the app plans with the amount you enter, so use a typical month.",
        example: "Rent = Fixed. Electricity = Variable.",
        options: [
            { label: "Fixed", what: "Same amount every month.", when: "Rent, loan payments, internet plan, insurance.", example: "Internet ₱1,699 every month." },
            { label: "Variable", what: "Changes month to month.", when: "Electricity, water, credit card bill.", example: "Electricity between ₱2,500 and ₱4,000: enter ₱3,500." }
        ]
    },
    {
        key: "whichAccount",
        title: "Account, Paid from, Transfer to",
        group: "records",
        icon: "wallet",
        short: "Which of your accounts the money moves through",
        what: "The account the money leaves or lands in. For a Transfer, pick both: where it leaves (Account) and where it lands (Transfer to).",
        why: "Each account's balance updates from these, so picking the right one keeps your balances matching the bank.",
        example: "₱1,500 Meralco bill paid from GCash: Account = GCash."
    },
    {
        key: "runningBalance",
        title: "Running balance",
        group: "records",
        icon: "arrow-left-right",
        short: "\"Bal\" on each activity row",
        what: "Your account balance right after that transaction.",
        why: "Matches what your bank statement shows, line by line.",
        example: "Groceries −₱10,000, Bal ₱650,000."
    },
    {
        key: "goalType",
        title: "Tracked or Separate-account goal",
        group: "records",
        icon: "target",
        short: "Saved amount you update, or an account's balance",
        what: "How the app knows how far a goal has come. Neither kind moves on its own when you record activity.",
        why: "Pick the one that matches where the money really is, so progress is right.",
        example: "Japan Trip with its own Travel Fund account = Separate account.",
        related: ["goalLinkedAccount", "goalSavedSoFar"],
        options: [
            { label: "Tracked goal", what: "Progress is the Saved so far amount you type in. The money stays mixed with your other cash.", when: "You save in your everyday account and don't have a separate account for it. Update Saved so far when you add money.", example: "₱60,000 phone fund, ₱15,000 saved: 25%." },
            { label: "Separate account", what: "Progress follows a linked account's balance. Linked to a savings account, the goal grows as the balance grows. Linked to a loan or card, it becomes a payoff goal: progress is what you've paid off.", when: "The money sits in its own account, or the goal is to pay off a loan.", example: "Housing loan of ₱787,000 with ₱639,438 still owed: ₱147,562 paid, ₱639,438 left to pay." }
        ]
    },
    {
        key: "goalSavedSoFar",
        title: "Saved so far",
        group: "records",
        icon: "piggy-bank",
        short: "What a Tracked goal already has",
        what: "How much you have put toward a Tracked goal. Recording a Savings activity doesn't change it: edit the goal and update this number.",
        why: "It sets the goal's progress bar and how much is left.",
        example: "₱60,000 target, ₱15,000 saved so far: ₱45,000 remaining.",
        related: ["goalType"]
    },
    {
        key: "goalLinkedAccount",
        title: "Linked account",
        group: "records",
        icon: "landmark",
        short: "The account a Separate-account goal follows",
        what: "The account whose balance shows a Separate-account goal's progress. It updates when that account's balance changes.",
        why: "Linking the right account means you never type progress in by hand.",
        example: "Japan Trip linked to Travel Fund with ₱40,000: ₱40,000 saved.",
        related: ["goalType"],
        options: [
            { label: "A savings account", what: "Progress = the account's balance.", when: "The money for this goal sits in its own account.", example: "₱100,000 target, Travel Fund has ₱40,000: 40%, ₱60,000 remaining." },
            { label: "A loan or card", what: "A payoff goal. Progress = Target minus what you still owe. Set the Target to the full amount you borrowed.", when: "Your goal is to clear a debt.", example: "Target ₱787,000, still owed ₱639,438: 19% paid off, ₱639,438 left to pay." },
            { label: "No linked account", what: "Nothing to follow yet, so the goal shows what was saved before.", when: "Only for a moment: pick an account, or switch Goal Type to Tracked goal.", example: "" }
        ]
    },
    {
        key: "goalPurpose",
        title: "Goal purpose",
        group: "records",
        icon: "target",
        short: "Optional, Reserve, Committed or Growth",
        what: "Why the goal exists. It decides whether the advisor keeps the goal's money off-limits.",
        why: "Money for an emergency or a must-happen cost should never be suggested for spending or investing.",
        example: "Next year's tuition = Committed Goal.",
        options: [
            { label: "Optional", what: "Nice to have. The advisor doesn't hold its money back.", when: "A trip, a new phone, a hobby.", example: "₱60,000 Japan trip." },
            { label: "Emergency Reserve", what: "Your rainy-day fund. Its money counts toward your emergency cushion and is kept off-limits.", when: "Savings for job loss, a hospital bill or an urgent repair.", example: "₱150,000 emergency fund." },
            { label: "Safety Reserve", what: "Extra safety money, kept off-limits, but not counted toward your emergency cushion.", when: "A buffer for a known risk, like car repairs or a family member's needs.", example: "₱30,000 car repair buffer." },
            { label: "Committed Goal", what: "It must happen. Its money is kept off-limits.", when: "Tuition, a wedding date, a down payment you've promised.", example: "₱80,000 tuition due in June." },
            { label: "Growth Capital", what: "Money you plan to invest later. Treated like Optional for now.", when: "Building up money to start investing.", example: "₱50,000 to open a UITF." }
        ]
    },
    {
        key: "monthlyContribution",
        title: "Monthly contribution",
        group: "records",
        icon: "piggy-bank",
        short: "What you plan to add each month",
        what: "How much you plan to add to a goal every month.",
        why: "It sets the goal's finish date.",
        example: "₱5,000 a month toward a ₱60,000 trip: done in 12 months."
    },

    // ---------- Money profile ----------
    {
        key: "moneyProfile",
        title: "Your money profile",
        group: "profile",
        icon: "sparkles",
        short: "Your setup answers that tailor the advice",
        what: "Your answers from setup: income steadiness, dependents, payday and investing style.",
        why: "They set your cushion size, pay cycle, expected return and Spare Cash split. Change them in Settings any time.",
        example: "\"Balanced · 6-month cushion · paid 15th\"."
    },
    {
        key: "investingStyle",
        title: "Investing style",
        group: "profile",
        icon: "trending-up",
        short: "Cautious 4%, Balanced 6%, Growth 8%",
        what: "How much ups and downs you accept, which sets the yearly growth the app assumes.",
        why: "Higher growth means bigger swings along the way.",
        example: "Balanced: ₱100,000 grows to about ₱106,000 after a year.",
        related: ["assumedReturn"],
        options: [
            { label: "Cautious", what: "Protect what you have. The app assumes 4% a year.", when: "You'd lose sleep if your investments dropped, or you need the money within a few years.", example: "₱100,000 grows to about ₱104,000 in a year." },
            { label: "Balanced", what: "Some ups and downs are fine. The app assumes 6% a year.", when: "You're investing for 3 to 10 years. Most people start here.", example: "₱100,000 grows to about ₱106,000 in a year." },
            { label: "Growth", what: "Long term, you can wait out drops. The app assumes 8% a year.", when: "You won't need the money for 10 years or more.", example: "₱100,000 grows to about ₱108,000 in a year." }
        ]
    },
    {
        key: "payFrequency",
        title: "How often you're paid",
        group: "profile",
        icon: "calendar-days",
        short: "Once or twice a month, and on which days",
        what: "How often your pay arrives, and on which day of the month.",
        why: "Bills due before your next payday are held back from Safe to Spend, so the payday decides which bills count now.",
        example: "Paid the 15th and 30th: on the 20th, only bills due by the 29th are held back.",
        related: ["payCycle"],
        options: [
            { label: "Once a month", what: "One payday a month.", when: "Your whole salary arrives on one day.", example: "₱45,000 every 30th." },
            { label: "Twice a month", what: "Two paydays a month (kinsenas).", when: "You're paid on the 15th and the 30th, or two other days.", example: "₱22,500 on the 15th and ₱22,500 on the 30th." },
            { label: "It varies", what: "No fixed payday: money comes in at different times. Safe to Spend covers 30 days of bills, and your steps start when money comes in.", when: "Freelance, commission, a business, tips or projects.", example: "₱15,000 one week, ₱60,000 the next, nothing the week after." }
        ]
    },
    {
        key: "incomeStability",
        title: "How steady your income is",
        group: "profile",
        icon: "gauge",
        short: "Sets how big your emergency cushion should be",
        what: "How much your income changes month to month. Less steady income needs a bigger cushion.",
        why: "It sets the suggested cushion: 3, 6 or 9 months of expenses, plus 1 month for each person who relies on you (up to 3).",
        example: "₱40,000 of monthly expenses and Varies a little: a ₱240,000 cushion.",
        related: ["emergencyCushion", "dependents"],
        options: [
            { label: "Fixed salary", what: "The same pay every month. Suggests 3 months of expenses.", when: "You're employed with a regular salary.", example: "₱40,000 expenses: ₱120,000 cushion." },
            { label: "Varies a little", what: "Pay changes a bit: overtime, commissions, a small sideline. Suggests 6 months.", when: "Base pay plus some extras.", example: "₱40,000 expenses: ₱240,000 cushion." },
            { label: "Varies a lot", what: "Some months are big, some are small. Suggests 9 months.", when: "Freelance, business owner, seafarer between contracts, pure commission.", example: "₱40,000 expenses: ₱360,000 cushion." }
        ]
    },
    {
        key: "dependents",
        title: "People who rely on you",
        group: "profile",
        icon: "users",
        short: "Adds to your suggested cushion",
        what: "How many people depend on your income: children, parents, siblings you support.",
        why: "Each person adds 1 month to the suggested cushion, up to 3 extra months.",
        example: "Fixed salary with 2 children: 3 + 2 = 5 months of expenses.",
        related: ["incomeStability", "emergencyCushion"]
    },
    {
        key: "appearance",
        title: "Appearance",
        group: "profile",
        icon: "sun-moon",
        short: "Auto, Light or Dark",
        what: "How the app looks. It changes colours only, never your numbers.",
        why: "Dark is easier on the eyes at night. Light is easier to read in sunlight.",
        example: "Auto on a phone set to dark at 7 PM: the app turns dark too.",
        options: [
            { label: "Auto", what: "Follows your phone or computer setting.", when: "You want it to switch with your device.", example: "" },
            { label: "Light", what: "Always light.", when: "You prefer a white background.", example: "" },
            { label: "Dark", what: "Always dark.", when: "You prefer a dark background.", example: "" }
        ]
    }
];

// Old keys used by earlier ? buttons.
const GUIDE_KEY_ALIASES = {
    networth: "netWorth",
    deployableCapital: "spareCash",
    wealthAdvisor: "doThisNext"
};

function getGuideTerm(key) {
    const resolved = GUIDE_KEY_ALIASES[key] || key;
    return GUIDE_TERMS.find(term => term.key === resolved) || null;
}

// ---------- Plain wording ----------
// Engine headlines and steps are stored in Advisor Memory and
// matched by their exact text, so they keep their wording there.
// These plain versions are swapped in only when shown.
const PLAIN_WORDING = {
    "Can be completed immediately": "Your spare cash finishes this goal today.",
    "Highest progress toward completion": "It's the goal closest to done.",
    "Deploy Available Capital": "Put your spare cash to work",
    "Protected capital is available for wealth acceleration.": "Your bills and emergency cushion are covered, so your spare cash can go to goals, debt or investing.",
    "Increase Protection Reserve": "Build your emergency cushion",
    "Protection gap detected. Available cash doesn't cover bills due before payday and protection requirements.": "Your cash doesn't yet cover the bills before payday plus your emergency cushion.",
    "Protect Liquidity": "Keep enough cash on hand",
    "Build Cash Buffer": "Build a cash buffer",
    "Accelerate Goal Completion": "Finish a goal",
    "Maintain Wealth Position": "Keep going",
    "Maintain current wealth strategy": "Keep your current plan going",
    "Allocate deployable capital": "Split your spare cash between goals, debt and investing",
    "Prioritize highest ROI goal": "Start with the goal that helps you most",
    "Preserve available cash reserves": "Keep the cash you have",
    "Avoid discretionary spending": "Hold off on non-essential spending",
    "Increase liquidity coverage": "Add cash until your bills are covered",
    "Capital is available for deployment.": "You have spare cash ready to use.",
    "Deployable capital opportunity detected.": "You have spare cash ready to use.",
    "Current liquidity exceeds protection targets.": "You hold more cash than your bills and cushion need.",
    "Leaving available capital idle may reduce long-term wealth growth potential.": "Leaving spare cash idle means it grows slowly.",
    "Idle capital may reduce long-term wealth growth potential.": "Leaving spare cash idle means it grows slowly.",
    "Idle capital may reduce wealth growth potential.": "Leaving spare cash idle means it grows slowly.",
    "Capital available for future deployment.": "Spare cash is ready for goals, debt or investing.",
    "Preserve excess liquidity": "Keep the extra cash for now",
    "Delay deployment": "Wait before moving it",
    "Monitor future opportunities": "Watch for new opportunities",
    "Current wealth trajectory is improving.": "Your net worth is growing.",
    "Current behavior contributes positively to wealth growth.": "What you're doing now is adding to your wealth.",
    "Slower wealth accumulation may delay future opportunities.": "Saving less would push your goals back.",
    "Improve capital allocation": "Put spare cash where it helps most",
    "Monthly surplus is available for future capital deployment.": "You have money left over each month to put to work.",
    "Preserve surplus for advisor-directed deployment": "Keep the leftover money until the advisor suggests where it goes",
    "No significant financial health risk detected.": "Nothing worrying in your income and spending.",
    "Deploy Released Capital": "Use the money a finished goal or debt freed up",
    // Card and row names (the review asked for everyday words).
    "Cash Flow Command Center": "Cash Flow",
    "Released Capital": "Money Freed Up",
    "Cash Requirement Planner": "Cash to Withdraw",
    "Monthly Wealth Action Plan": "All Actions This Month",
    "Goal Funding Optimizer": "Goal Funding",
    "Scenario Workbench": "What If",
    "Purchase Evaluator": "Can I Afford It?",
    "Protection Capacity": "Emergency Cushion",
    "Payment Actions": "Due This Pay Cycle",
    "Investment Deployment": "Investing",
    "PRIMARY DECISION": "What to do",
    "Coverage Ratio": "Cash covers bills",
    "Protected Obligations": "Bills and cushion set aside",
    "Recommended Deployment Plan": "Where your spare cash goes",
    "Liquidity Protection Mode": "Protect your cash first",
    "Liquidity protection is currently required.": "Keep your cash until bills and your cushion are covered.",
    "Available cash is currently insufficient to satisfy protection requirements.": "Your cash doesn't yet cover the bills before payday plus your emergency cushion.",
    "Deploying capital before closing the protection gap may create future cash flow stress.": "Spending or investing now could leave a bill unpaid.",
    "Maintaining commitments protects cash flow stability and prevents avoidable financial friction.": "Paying bills on time keeps your cash steady and avoids late fees.",
    "Capital has been released and is available for redeployment.": "A finished goal or debt freed up money you can use again.",
    "Maintain liquidity and avoid major purchases until obligations are covered.": "Hold off on big purchases until your bills are covered.",
    "Tight Cash Flow": "Cash is tight",
    "No deployable capital currently available.": "No spare cash to put to work yet.",
    "Potential Wealth Impact": "What this could add",
    "Healthy Position": "Bills and cushion covered"
};

// Mode names keep their badge (Protection Mode...), objectives
// read plainly.
const PLAIN_MODE_NAMES = {
    "PROTECTION MODE": "Protect first",
    "CAUTION MODE": "Play it safe",
    "STABLE MODE": "On track",
    "ACCELERATION MODE": "Ready to grow",
    "OPTIMIZATION MODE": "Growing well"
};

function plainText(text) {
    const raw = String(text == null ? "" : text);
    const trimmed = raw.trim();
    if (Object.prototype.hasOwnProperty.call(PLAIN_WORDING, trimmed)) return PLAIN_WORDING[trimmed];
    // Title Case variants ("Deploy Available Capital" vs
    // "DEPLOY AVAILABLE CAPITAL") match too.
    const lower = trimmed.toLowerCase();
    const match = Object.keys(PLAIN_WORDING).find(key => key.trim().toLowerCase() === lower);
    return match ? PLAIN_WORDING[match] : raw;
}

function plainMode(mode) {
    const key = String(mode || "").trim().toUpperCase();
    return PLAIN_MODE_NAMES[key] || String(mode || "");
}
