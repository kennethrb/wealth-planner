/**
 * ============================================================
 * ASK THE ADVISOR (roadmap #7, smart rules, no AI)
 * ============================================================
 *
 * Reads a typed question, works out what kind of question it is
 * and answers from the person's own numbers. Every figure comes
 * from the engine that already makes it elsewhere in the app, so
 * an answer can never disagree with a card:
 *
 *   Affordability     getSpareCash()          (Spare Cash tile)
 *   Spending          appData.transactions    (Activity)
 *   Goals and reserve getGoalCurrent(), getCapitalPosition(),
 *                     getRegularMonthlySurplus() (Protection Gap)
 *   Debt payoff       getDebtToPayFirst(), CONFIG.opportunity
 *                     .debtReduction rates    (Debt Reduction)
 *   What if           the same, plus getWindfallSplit()
 *   Cash and payday   getSafeToSpend(), getOutstandingCycleBills()
 *   Next step         getMonthlyWealthBrief() (advisor card)
 *
 * Nothing leaves the app and nothing is sent to an AI service.
 * Questions outside these types get a plain "I can't answer
 * that" with questions it can answer instead.
 *
 *   readAdvisorQuestion(text)   -> what the question asks
 *   answerAdvisorQuestion(text) -> an answer (data, no HTML)
 *   askAdvisorQuestion(text)    -> answers and shows it
 * ============================================================
 */

const AskType = Object.freeze({
    AFFORD: "AFFORD",
    SPENDING: "SPENDING",
    GOAL: "GOAL",
    DEBT: "DEBT",
    WHAT_IF: "WHAT_IF",
    CASH: "CASH",
    NEXT: "NEXT",
    OUT_OF_SCOPE: "OUT_OF_SCOPE",
    UNKNOWN: "UNKNOWN"
});

const ASK_LABELS = {
    AFFORD: "Affordability",
    SPENDING: "Spending",
    GOAL: "Goal timing",
    DEBT: "Debt payoff",
    WHAT_IF: "What if",
    CASH: "Cash and payday",
    NEXT: "Next step",
    OUT_OF_SCOPE: "Outside what I can answer",
    UNKNOWN: "Not sure what you mean",
    CLARIFY: "One quick question"
};

const ASK_ICONS = {
    AFFORD: "shopping-cart",
    SPENDING: "receipt",
    GOAL: "target",
    DEBT: "credit-card",
    WHAT_IF: "shuffle",
    CASH: "wallet",
    NEXT: "compass",
    OUT_OF_SCOPE: "info",
    UNKNOWN: "circle-help",
    CLARIFY: "circle-help"
};

const ASK_MONTHS = [
    ["january", "jan"], ["february", "feb"], ["march", "mar"], ["april", "apr"],
    ["may"], ["june", "jun"], ["july", "jul"], ["august", "aug"],
    ["september", "sept", "sep"], ["october", "oct"], ["november", "nov"], ["december", "dec"]
];

// Everyday words for groups of categories. A question about
// "food" covers every category whose name has one of the words.
const ASK_CATEGORY_WORDS = {
    food: ["food", "dining", "dine", "restaurant", "grocer", "meal", "eat", "delivery", "coffee", "snack"],
    transport: ["transport", "gas", "fuel", "grab", "taxi", "commute", "parking", "toll", "car"],
    shopping: ["shopping", "clothes", "clothing", "apparel", "gadget"],
    bills: ["bill", "electric", "water", "internet", "phone", "utility", "utilities"],
    fun: ["entertainment", "fun", "movie", "travel", "leisure", "hobby"],
    health: ["health", "medical", "medicine", "doctor", "hospital", "pharmacy"]
};

// Topics the advisor won't guess at: no data in the app.
const ASK_OUT_OF_SCOPE = [
    "bitcoin", "crypto", "ethereum", "coin", "stock", "stocks", "shares", "share price",
    "tax", "bir", "forex", "dollar rate", "exchange rate", "market", "news", "lottery",
    "which fund", "best fund", "mutual fund to buy"
];

// The conversation shown under the advisor card. Kept here, not
// in the card, so a refresh of the dashboard doesn't wipe it.
const askState = {
    entries: [],
    context: {},
    seq: 0
};

const ASK_MAX_SHOWN = 4;

// ---------- Small helpers ----------

function askNormalize(text) {
    return String(text || "")
        .toLowerCase()
        .replace(/[’‘]/g, "'")
        .replace(/[?!]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function askHas(q, words) {
    return words.some(word => new RegExp(`(^|[^a-z])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`).test(q));
}

function askMoney(value) {
    return formatCurrencyWhole(Math.round(Number(value || 0)));
}

function askPlural(n, word) {
    return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function askMonthStart(date) {
    return new Date(date.getFullYear(), date.getMonth(), 1);
}

function askAddMonths(date, months) {
    return new Date(date.getFullYear(), date.getMonth() + months, 1);
}

function askMonthName(date, style = "long") {
    return date.toLocaleString("en-US", { month: style, year: "numeric" });
}

function askRoundUp(value, step = 100) {
    return Math.ceil(Number(value || 0) / step) * step;
}

function askRoundDown(value, step = 500) {
    return Math.floor(Number(value || 0) / step) * step;
}

// ---------- Reading the question ----------

// Amounts: ₱40,000 · 40000 · 40k · 40 thousand · 1.2m · php 500.
// A bare 4-digit number next to a month (Nov 2026) is a year.
function readAskAmounts(q) {
    const found = [];
    const pattern = /(₱|php|p(?=\d))?\s?(\d[\d,]*(?:\.\d+)?)\s?(k|thousand|m|million|mil)?(?![a-z\d])/g;
    let match;
    while ((match = pattern.exec(q))) {
        const [, currency, digits, unit] = match;
        let value = Number(digits.replace(/,/g, ""));
        if (!isFinite(value)) continue;
        if (unit === "k" || unit === "thousand") value *= 1000;
        if (unit === "m" || unit === "million" || unit === "mil") value *= 1000000;
        const before = q.slice(Math.max(0, match.index - 12), match.index);
        const looksLikeYear =
            !currency && !unit && /^\d{4}$/.test(digits) &&
            value >= 1990 && value <= 2100;
        const looksLikeDay =
            !currency && !unit && value <= 31 &&
            (/(on|by|the|day)\s?$/.test(before) || /^(st|nd|rd|th)/.test(q.slice(pattern.lastIndex)));
        if (looksLikeYear || looksLikeDay) continue;
        if (!currency && !unit && value < 100) continue; // "3 months", "6 paydays"
        found.push({ value, strong: Boolean(currency || unit) });
    }
    return found;
}

function readAskMonth(q) {
    const now = new Date();
    if (/\bthis month\b/.test(q)) return { date: askMonthStart(now), said: "this month" };
    if (/\blast month\b/.test(q)) return { date: askAddMonths(now, -1), said: "last month" };
    for (let i = 0; i < ASK_MONTHS.length; i++) {
        if (askHas(q, ASK_MONTHS[i]) && !(i === 4 && /\bmay i\b/.test(q))) {
            const yearMatch = q.match(/\b(19|20)\d{2}\b/);
            let year = yearMatch ? Number(yearMatch[0]) : now.getFullYear();
            // "December" asked in January means last December.
            if (!yearMatch && i > now.getMonth()) year -= 1;
            return { date: new Date(year, i, 1), said: null };
        }
    }
    return null;
}

function getAskExpenseCategories() {
    const names = new Set();
    (appData.categories || [])
        .filter(cat => cat.budgetType === "Expense")
        .forEach(cat => names.add(String(cat.categoryName || "").trim()));
    (appData.transactions || [])
        .filter(tx => getAskTxType(tx) === "Expense")
        .forEach(tx => names.add(getAskTxCategory(tx)));
    names.delete("");
    return [...names];
}

function getAskTxType(tx) {
    return String(tx["Budget Type"] || tx.budgetType || "");
}

function getAskTxCategory(tx) {
    return String(
        tx.budgetPosition || tx["Budget Position"] || tx.Category || tx.category ||
        tx.Details || tx.details || ""
    ).trim();
}

// "food" -> Dining Out, Groceries, Food Delivery (whatever the
// person named them). An exact category name wins.
function readAskCategory(q) {
    const categories = getAskExpenseCategories();
    const exact = categories
        .filter(name => name && q.includes(name.toLowerCase()))
        .sort((a, b) => b.length - a.length);
    if (exact.length) {
        return { label: exact[0], names: [exact[0]] };
    }
    for (const [word, hints] of Object.entries(ASK_CATEGORY_WORDS)) {
        if (!askHas(q, [word, ...hints])) continue;
        const names = categories.filter(name =>
            hints.some(hint => name.toLowerCase().includes(hint)) ||
            name.toLowerCase().includes(word)
        );
        return { label: word, names };
    }
    return null;
}

function getAskActiveGoals() {
    return (appData.goals || []).filter(goal => {
        const state = typeof getGoalLifecycleState === "function"
            ? getGoalLifecycleState(goal)
            : String(goal.status || "ACTIVE").toUpperCase();
        return state !== "ARCHIVED" && state !== "COMPLETED";
    });
}

function getAskGoalName(goal) {
    return String(goal.goal || goal.goalName || goal.name || "your goal");
}

function isAskReserveQuestion(q) {
    return askHas(q, ["emergency fund", "emergency", "reserve", "safety net", "rainy day"]);
}

// A goal named in the question, by its full name or by any
// word of 4+ letters in it ("house" finds "House Down Payment").
function readAskGoal(q) {
    const goals = getAskActiveGoals().filter(goal =>
        String(goal.protectionRole || "").toUpperCase() !== "EMERGENCY" || !isAskReserveQuestion(q)
    );
    const full = goals.find(goal => q.includes(getAskGoalName(goal).toLowerCase()));
    if (full) return full;
    const stop = ["goal", "fund", "money", "savings", "save", "payment"];
    return goals.find(goal =>
        getAskGoalName(goal).toLowerCase().split(/[^a-z0-9]+/)
            .filter(word => word.length >= 4 && !stop.includes(word))
            .some(word => askHas(q, [word]))
    ) || null;
}

function getAskDebts() {
    return (appData.accounts || []).filter(account =>
        account.netWorthType === "Liability" &&
        account.active !== false &&
        getAccountBalance(account) > 0
    );
}

function readAskDebt(q) {
    const debts = getAskDebts();
    const full = debts.find(account => q.includes(getAccountLabel(account).toLowerCase()));
    if (full) return full;
    const stop = ["card", "credit", "loan", "account", "bank"];
    const byWord = debts.find(account =>
        getAccountLabel(account).toLowerCase().split(/[^a-z0-9]+/)
            .filter(word => word.length >= 3 && !stop.includes(word))
            .some(word => askHas(q, [word]))
    );
    if (byWord) return byWord;
    if (askHas(q, ["credit card", "card"])) return debts.find(isCreditCardAccount) || null;
    if (askHas(q, ["car loan"])) return debts.find(a => /car|auto/i.test(getAccountLabel(a))) || null;
    return null;
}

// The thing being bought: "a ₱40,000 phone" -> "phone".
function readAskItem(q) {
    const match = q.match(/(?:afford|buy|get|purchase)\s+(?:a|an|the|my|new|this|that|\s)*(?:₱?[\d,.]+\s?(?:k|thousand)?\s)?(?:new\s)?([a-z][a-z ]{1,30}?)(?=\s(?:this|for|at|worth|costing|now|today|next|on|by|in|that|which|with)\b|$|[.,])/);
    if (!match) return "";
    const item = match[1].trim().replace(/\s+(now|today)$/, "");
    if (["it", "one", "that", "this", "something", "anything", "things"].includes(item)) return "";
    return item;
}

function readAskType(q) {
    if (askHas(q, ASK_OUT_OF_SCOPE)) return AskType.OUT_OF_SCOPE;
    if (/^(what if|what happens if|what about if|if i|suppose)\b/.test(q) ||
        /\bwhat if\b/.test(q)) return AskType.WHAT_IF;
    if (/\b(afford|can i buy|should i buy|enough (money|cash) for|can i get|can i purchase)\b/.test(q)) {
        return AskType.AFFORD;
    }
    if (/\b(until|before|till|to) (my |the )?(next )?payday\b|\bsafe to spend\b|\bsafe-to-spend\b|\bbills? (are |is )?due\b|\bdue before\b|\bhow much can i (spend|invest)\b|\bspare cash\b|\bavailable cash\b/.test(q)) {
        return AskType.CASH;
    }
    if (/\b(pay ?off|payoff|debt|loan|owe|credit card|which (card|debt|loan))\b/.test(q)) {
        return AskType.DEBT;
    }
    if (/\b(spend|spent|spending|expenses?|cost me|paid for|biggest expense)\b/.test(q)) {
        return AskType.SPENDING;
    }
    if (isAskReserveQuestion(q) ||
        /\b(goal|reach|when will|how long until|how long to save|finish|complete|full)\b/.test(q)) {
        return AskType.GOAL;
    }
    if (/\b(what should i|next|focus|priority|recommend|top action|why)\b/.test(q)) {
        return AskType.NEXT;
    }
    return AskType.UNKNOWN;
}

// What the question asks, in one object. Words it can't place
// are simply ignored; nothing is guessed from them.
function readAdvisorQuestion(text) {
    const q = askNormalize(text);
    const type = readAskType(q);
    const amounts = readAskAmounts(q);
    const amount = (amounts.find(a => a.strong) || amounts[0] || {}).value || null;
    return {
        text: String(text || "").trim(),
        q,
        type,
        amount,
        perMonth: /\b(a|per|each|every) (month|mo|payday)\b|\bmonthly\b/.test(q),
        month: readAskMonth(q),
        category: readAskCategory(q),
        goal: readAskGoal(q),
        reserve: isAskReserveQuestion(q),
        debt: readAskDebt(q),
        item: readAskItem(q)
    };
}

// ---------- Answer helpers ----------

function askAnswer(type, fields) {
    return {
        type,
        label: ASK_LABELS[fields.kind || type],
        icon: ASK_ICONS[fields.kind || type],
        tone: "neutral",
        badge: "",
        title: "",
        body: "",
        facts: [],
        actions: [],
        followUps: [],
        readAs: [],
        ...fields
    };
}

function askClarify(question, chips, readAs = []) {
    return askAnswer(AskType.UNKNOWN, {
        kind: "CLARIFY",
        title: question,
        chips,
        readAs
    });
}

const ASK_STARTERS = [
    "Can I afford a ₱20,000 phone?",
    "What did I spend most on this month?",
    "When will my emergency fund be full?",
    "How much can I spend until payday?",
    "What should I do next?"
];

function getAskSuggestions() {
    const chips = [];
    const now = new Date();
    chips.push(`${ASK_LABEL_MONTH(now)} spending`);
    const goal = getAskActiveGoals().find(g =>
        String(g.protectionRole || "").toUpperCase() !== "EMERGENCY" &&
        getGoalCurrent(g) < Number(g.target || 0)
    );
    if (goal) chips.push(`When will I reach ${getAskGoalName(goal)}?`);
    const debt = getDebtToPayFirst();
    if (debt) chips.push(`Pay off my ${getAccountLabel(debt)}`);
    chips.push("Until payday");
    return chips;
}

function ASK_LABEL_MONTH(date) {
    return date.toLocaleString("en-US", { month: "long" });
}

// Income left over in a normal month: the same figure the
// Protection Gap card uses (this month, without windfalls).
function getAskMonthlyLeftOver() {
    try {
        return Math.max(0, getRegularMonthlySurplus());
    } catch (error) {
        return 0;
    }
}

// ---------- 1. Affordability ----------

// Typical prices to tap when a question has no amount.
function getAskPriceGuesses(item) {
    const thing = String(item || "");
    if (/\b(car|suv|vehicle|motorcycle|motor)\b/.test(thing)) return [150000, 300000, 900000];
    if (/\b(house|condo|lot|home|property)\b/.test(thing)) return [500000, 1000000, 3000000];
    if (/\b(trip|travel|vacation|holiday|flight)\b/.test(thing)) return [15000, 40000, 100000];
    return [5000, 20000, 50000];
}

function answerAffordability(ask) {
    const item = ask.item || "it";
    const readAs = ["Affordability"];
    if (!ask.amount) {
        const what = ask.item ? `the ${ask.item}` : "it";
        return askClarify(
            `How much is ${what}?`,
            getAskPriceGuesses(ask.item).map(v => ({
                text: askMoney(v),
                ask: `Can I afford ${ask.item ? `a ${ask.item} for ` : ""}${askMoney(v)}?`
            })).concat([{ text: "Type amount", icon: "pencil", fill: `Can I afford ${ask.item ? `a ${ask.item} for ` : ""}₱` }]),
            readAs
        );
    }
    readAs.push(askMoney(ask.amount), ask.month?.said || "this month");

    const price = ask.amount;
    const thing = ask.item ? `a ${askMoney(price)} ${ask.item}` : askMoney(price);
    const context = { kind: "AFFORD", amount: price, item: ask.item };
    const the = ask.item ? `the ${ask.item}` : "it";

    // One answer for every screen (evaluatePurchase): Safe to
    // Spend decides; the reserve is advice, not a blocker.
    const check = evaluatePurchase(price);
    const safe = check.safeToSpend;
    const reserveNote = check.usesReserveMoney
        ? `Advice: your emergency fund still needs ${askMoney(check.reserveGap)}. Buying is fine; just keep adding to the fund on payday.`
        : "Safe to Spend already sets aside bills before payday, a small buffer and protected goal money.";

    if (check.verdict === "YES") {
        return askAnswer(AskType.AFFORD, {
            tone: "opportunity",
            badge: "Yes",
            title: `Yes. You can buy ${the} now.`,
            body: `It fits in your Safe to Spend of ${askMoney(safe)} and leaves ${askMoney(check.leftAfter)}. ` +
                "Bills before payday and protected goal money stay untouched.",
            facts: [
                { label: "Price", value: askMoney(price) },
                { label: "Safe To Spend now", value: askMoney(safe) },
                { label: "Left after", value: askMoney(check.leftAfter), tone: "opportunity" },
                { label: "Bills before payday", value: "Covered" }
            ],
            note: reserveNote,
            readAs,
            context
        });
    }

    if (check.verdict === "WAIT_FOR_BILL") {
        const names = check.estimateBills.map(b => b.name).join(" and ");
        return askAnswer(AskType.AFFORD, {
            tone: "attention",
            badge: "Wait for bill",
            title: `Wait for your ${names} bill first.`,
            body: `${askMoney(price)} fits in your Safe to Spend of ${askMoney(safe)}, but ${names} hasn't arrived yet and we're holding an estimate. ` +
                `It could run about ${askMoney(check.margin)} higher, which is more than the ${askMoney(check.leftAfter)} you'd have left. ` +
                "Tap Bill arrived on Plan when it comes, then ask again.",
            facts: [
                { label: "Price", value: askMoney(price) },
                { label: "Safe To Spend now", value: askMoney(safe) },
                { label: "Left after", value: askMoney(check.leftAfter), tone: "attention" },
                ...check.estimateBills.map(b => ({ label: `${b.name} (estimate)`, value: askMoney(b.amount) }))
            ],
            note: reserveNote,
            readAs,
            context
        });
    }

    if (check.verdict === "TIGHT") {
        return askAnswer(AskType.AFFORD, {
            tone: "attention",
            badge: "Tight",
            title: `It's tight. ${ask.item ? `The ${ask.item}` : "It"} is ${askMoney(check.shortBy)} more than Safe to Spend.`,
            body: `Your bills before payday are still covered, but buying it now uses ${askMoney(check.shortBy)} of your small buffer or protected goal money. ` +
                "Waiting until payday is safer.",
            facts: [
                { label: "Price", value: askMoney(price) },
                { label: "Safe To Spend now", value: askMoney(safe) },
                { label: "Short by", value: askMoney(check.shortBy), tone: "attention" },
                { label: "Bills before payday", value: "Covered" }
            ],
            note: reserveNote,
            readAs,
            context
        });
    }

    const short = check.shortBy;
    const position = getCapitalPosition();
    const leftOver = getAskMonthlyLeftOver();
    const reserveGap = 0;
    const facts = [
        { label: "Price", value: askMoney(price) },
        { label: "Safe To Spend now", value: askMoney(safe) },
        { label: "Short by", value: askMoney(short), tone: "attention" }
    ];
    const actions = [];
    let title;
    let body;

    if (leftOver <= 0) {
        title = "Not yet: it would cut into bills before payday.";
        body = `Your Safe to Spend is ${askMoney(safe)}, so you're ${askMoney(short)} short. ` +
            "Record this month's income and I can tell you when you'll have enough.";
        facts.push({ label: "Ready by", value: "Not yet" });
    } else {
        const reserveMonths = reserveGap > 0 ? Math.ceil(reserveGap / leftOver) : 0;
        const saveMonths = Math.max(1, Math.ceil(short / leftOver));
        const perMonth = askRoundUp(short / saveMonths);
        const payday = getCurrentPayCycle().nextPayday;
        const ready = new Date(payday.getFullYear(), payday.getMonth() + reserveMonths + saveMonths - 1, payday.getDate());
        const when = reserveMonths + saveMonths <= 12
            ? formatShortDate(ready)
            : askMonthName(ready, "short");
        title = `Not this month. You can buy it ${reserveMonths + saveMonths <= 12 ? "on" : "in"} ${when}.`;
        const have = safe > 0
            ? `Your Safe to Spend is ${askMoney(safe)}, so you're ${askMoney(short)} short`
            : "You have nothing safe to spend right now";
        body = reserveGap > 0
            ? `${have}, and your emergency fund still needs ${askMoney(reserveGap)}. ` +
              `Fill that first (about ${askPlural(reserveMonths, "month")}), then put ${askMoney(perMonth)} aside for ${askPlural(saveMonths, "payday")}.`
            : `${have}. ` +
              `Put ${askMoney(perMonth)} aside for the next ${saveMonths === 1 ? "payday" : askPlural(saveMonths, "payday")} and you can pay cash without touching your reserve.`;
        facts.push({ label: "Ready by", value: when });
        actions.push({
            label: "Make it a goal",
            icon: "target",
            primary: true,
            run: "goal",
            goal: {
                name: ask.item ? ask.item.replace(/^./, c => c.toUpperCase()) : "Purchase",
                target: price,
                monthly: perMonth
            }
        });
        context.perMonth = perMonth;
    }
    actions.push({
        label: "Buy now: impact",
        icon: "eye",
        run: "ask",
        ask: `What if I buy ${ask.item ? `the ${ask.item}` : "it"} now for ${askMoney(price)}?`
    });

    return askAnswer(AskType.AFFORD, {
        tone: "attention",
        badge: "Wait",
        title,
        body,
        facts,
        actions,
        note: "Buying this now would leave too little for bills due before payday.",
        followUps: [
            { text: `Try ${askMoney(askRoundDown(price * 0.6, 1000))} instead`, ask: `Can I afford ${ask.item ? `a ${ask.item} for ` : ""}${askMoney(askRoundDown(price * 0.6, 1000))}?` }
        ],
        readAs,
        context
    });
}

// "What if I buy it now?": where the money would come from.
function answerBuyNow(ask) {
    const price = ask.amount;
    const spare = getSpareCash();
    const position = getCapitalPosition();
    const fromSpare = Math.min(price, spare.amount);
    const rest = price - fromSpare;
    const readAs = ["What if", "buy now", askMoney(price)];
    if (rest <= 0) {
        return answerAffordability({ ...ask, type: AskType.AFFORD });
    }
    if (price > position.availableCash) {
        return askAnswer(AskType.WHAT_IF, {
            tone: "risk",
            badge: "Not enough cash",
            title: "You don't have the cash for it today.",
            body: `Your everyday cash is ${askMoney(position.availableCash)}, so ${askMoney(price)} would need a card or a loan. ` +
                "That adds interest on top of the price.",
            facts: [
                { label: "Price", value: askMoney(price) },
                { label: "Everyday cash", value: askMoney(position.availableCash), tone: "attention" }
            ],
            readAs
        });
    }
    const months = CONFIG.protection.emergencyFundMonths;
    const perMonth = months > 0 ? position.bufferTarget / months : 0;
    const reserveAfter = Math.max(0, Math.min(position.reserveTotal, position.bufferTarget) - rest);
    const monthsAfter = perMonth > 0 ? Math.floor((reserveAfter / perMonth) * 10) / 10 : 0;
    return askAnswer(AskType.WHAT_IF, {
        tone: "attention",
        badge: "Uses reserve",
        title: `It would take ${askMoney(rest)} from money set aside.`,
        body: (fromSpare > 0
            ? `${askMoney(fromSpare)} comes from Spare Cash and the other ${askMoney(rest)} from your bills and emergency money. `
            : `All of it would come from your bills and emergency money. `) +
            `Your reserve would drop to about ${monthsAfter} of ${months} months.`,
        facts: [
            { label: "From Spare Cash", value: askMoney(fromSpare) },
            { label: "From set-aside", value: askMoney(rest), tone: "attention" },
            { label: "Reserve after", value: `${monthsAfter} of ${months} mo`, tone: "attention" },
            { label: "To refill", value: askMoney(rest) }
        ],
        readAs
    });
}

// ---------- 2. Spending ----------

function getAskMonthExpenses(monthStart, names) {
    const year = monthStart.getFullYear();
    const month = monthStart.getMonth();
    const wanted = names ? names.map(n => n.toLowerCase()) : null;
    return (appData.transactions || []).filter(tx => {
        if (getAskTxType(tx) !== "Expense") return false;
        const date = new Date(tx.Date || tx.date);
        if (isNaN(date.getTime()) || date.getFullYear() !== year || date.getMonth() !== month) return false;
        return !wanted || wanted.includes(getAskTxCategory(tx).toLowerCase());
    });
}

function sumAskAmounts(transactions) {
    return roundMoney(transactions.reduce((sum, tx) => sum + Math.abs(Number(tx.Amount || tx.amount || 0)), 0));
}

function groupAskBy(transactions, keyOf) {
    const totals = {};
    transactions.forEach(tx => {
        const key = keyOf(tx) || "Other";
        totals[key] = (totals[key] || 0) + Math.abs(Number(tx.Amount || tx.amount || 0));
    });
    return Object.entries(totals)
        .map(([name, amount]) => ({ name, amount: roundMoney(amount) }))
        .sort((a, b) => b.amount - a.amount);
}

function answerSpending(ask) {
    const month = ask.month ? ask.month.date : askMonthStart(new Date());
    const monthName = askMonthName(month);
    const shortMonth = month.toLocaleString("en-US", { month: "long" });
    const prev = askAddMonths(month, -1);
    const prevName = prev.toLocaleString("en-US", { month: "long" });
    const category = ask.category;
    const names = category ? category.names : null;
    const readAs = ["Spending", category ? category.label.replace(/^./, c => c.toUpperCase()) : "All categories", monthName];

    if (category && !names.length) {
        return askAnswer(AskType.SPENDING, {
            badge: monthName,
            title: `No ${category.label} spending recorded yet.`,
            body: `I couldn't find a category for ${category.label}. Spending is matched by the category you pick when you record it.`,
            readAs,
            chips: getAskExpenseCategories().slice(0, 4).map(name => ({ text: name, ask: `How much did I spend on ${name} in ${shortMonth}?` }))
        });
    }

    const items = getAskMonthExpenses(month, names);
    const total = sumAskAmounts(items);
    const prevTotal = sumAskAmounts(getAskMonthExpenses(prev, names));
    const what = category ? `on ${category.label}` : "in all";
    const bars = [];
    for (let i = 5; i >= 0; i--) {
        const m = askAddMonths(month, -i);
        bars.push({
            label: m.toLocaleString("en-US", { month: "short" }),
            amount: sumAskAmounts(getAskMonthExpenses(m, names)),
            now: i === 0
        });
    }

    if (!items.length) {
        return askAnswer(AskType.SPENDING, {
            badge: month.toLocaleString("en-US", { month: "short", year: "numeric" }),
            title: `Nothing ${category ? `on ${category.label} ` : ""}recorded for ${monthName}.`,
            body: prevTotal > 0
                ? `${prevName} was ${askMoney(prevTotal)}.`
                : "Record spending in Activity and I can compare months for you.",
            bars: bars.some(b => b.amount > 0) ? bars : null,
            readAs
        });
    }

    let change = "";
    let tone = "info";
    if (prevTotal > 0) {
        const pct = Math.round(((total - prevTotal) / prevTotal) * 100);
        if (pct > 0) change = `, ${pct}% more than ${prevName}`;
        else if (pct < 0) change = `, ${Math.abs(pct)}% less than ${prevName}`;
        else change = `, the same as ${prevName}`;
    }

    // Break it down by category when the question covers several,
    // otherwise by what the money was spent on (Details).
    const byCategory = groupAskBy(items, getAskTxCategory);
    const breakdown = (names && names.length === 1) || byCategory.length === 1
        ? groupAskBy(items, tx => String(tx.Details || tx.details || "").trim())
        : byCategory;
    const top = breakdown.slice(0, 3);

    let why = "";
    if (prevTotal > 0) {
        const prevItems = getAskMonthExpenses(prev, names);
        const keyOf = breakdown === byCategory ? getAskTxCategory : tx => String(tx.Details || tx.details || "").trim();
        const before = Object.fromEntries(groupAskBy(prevItems, keyOf).map(r => [r.name, r.amount]));
        const moves = breakdown
            .map(row => ({ ...row, diff: row.amount - (before[row.name] || 0) }))
            .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
        const biggest = moves[0];
        if (biggest && Math.abs(biggest.diff) >= 100) {
            why = biggest.diff > 0
                ? `Most of the change was ${biggest.name}, up ${askMoney(biggest.diff)}.`
                : `${biggest.name} fell the most, down ${askMoney(-biggest.diff)}.`;
        }
    }
    const share = total > 0 && top[0] ? Math.round((top[0].amount / total) * 100) : 0;
    const body = why || (top[0] ? `${top[0].name} was the biggest part, ${share}% of it.` : "");

    // A limit for next month: last 3 months' average, rounded down,
    // offered only when this month went over it.
    const actions = [];
    const history = bars.slice(2, 5).map(b => b.amount).filter(a => a > 0);
    const average = history.length ? history.reduce((s, a) => s + a, 0) / history.length : 0;
    const next = askAddMonths(month, 1);
    const nextShort = next.toLocaleString("en-US", { month: "short" });
    if (average > 0 && total > average) {
        const limit = Math.max(500, askRoundDown(average));
        actions.push({
            label: `Keep ${nextShort} under ${askMoney(limit)}`,
            icon: "list-checks",
            primary: true,
            run: "plan",
            plan: {
                type: `ASK_SPEND_${(category ? category.label : "ALL").toUpperCase().replace(/[^A-Z0-9]+/g, "_")}`,
                title: `Keep ${category ? category.label : "spending"} under ${askMoney(limit)} in ${next.toLocaleString("en-US", { month: "long" })}`,
                reason: `${monthName}: ${askMoney(total)}. Average of the 3 months before: ${askMoney(average)}.`,
                metric: "liquidCash"
            }
        });
    }
    if (names && names.length === 1) {
        actions.push({
            label: `See ${askPlural(items.length, "item")}`,
            icon: "receipt-text",
            run: "activity",
            search: names[0]
        });
    }

    return askAnswer(AskType.SPENDING, {
        tone,
        badge: month.toLocaleString("en-US", { month: "short", year: "numeric" }),
        title: `${askMoney(total)} ${category ? `on ${category.label}` : "spent"}${change}.`,
        body,
        bars,
        rows: top,
        actions,
        note: actions.some(a => a.run === "plan")
            ? `"Keep under" adds it to Your Recommendations, and the advisor checks the result next month.`
            : "",
        readAs,
        followUps: category
            ? [{ text: `All spending in ${shortMonth}`, ask: `What did I spend in ${shortMonth}?` }]
            : [],
        context: { kind: "SPENDING", what }
    });
}

// ---------- 3. Goals and reserve ----------

function answerReserveTiming(ask, extra = 0) {
    const position = getCapitalPosition();
    const gap = roundMoney(position.bufferShortfall);
    const months = CONFIG.protection.emergencyFundMonths;
    const saved = Math.min(position.reserveTotal, position.bufferTarget);
    const pct = position.bufferTarget > 0 ? Math.round((saved / position.bufferTarget) * 100) : 0;
    const readAs = ["Goal timing", "Emergency fund"];
    if (!(position.bufferTarget > 0)) {
        return askAnswer(AskType.GOAL, {
            title: "Add your monthly bills first.",
            body: `Your emergency fund target is ${months} months of bills, so I need your bills to work it out.`,
            readAs
        });
    }
    if (gap <= 0) {
        return askAnswer(AskType.GOAL, {
            tone: "opportunity",
            badge: "Full",
            title: "Your emergency fund is already full.",
            body: `You have ${months} months of bills (${askMoney(position.bufferTarget)}) set aside. Extra money can go to goals and investing.`,
            meter: { pct: 100, left: "100% saved", right: askMoney(position.bufferTarget) },
            readAs,
            followUps: [{ text: "How much can I invest this payday?", ask: "How much can I invest this payday?" }]
        });
    }
    const leftOver = getAskMonthlyLeftOver() + extra;
    const n = leftOver > 0 ? Math.ceil(gap / leftOver) : null;
    const done = n ? askAddMonths(new Date(), n) : null;
    return askAnswer(AskType.GOAL, {
        tone: "attention",
        badge: n ? (n <= 12 ? "On the way" : "Slow") : "Needs income",
        title: n ? `In about ${askPlural(n, "month")}, around ${askMonthName(done)}.` : "Not at today's pace.",
        body: n
            ? `You have ${askMoney(saved)} of ${askMoney(position.bufferTarget)} (${months} months of bills). At ${askMoney(leftOver)} a month, the last ${askMoney(gap)} takes ${askPlural(n, "month")}.`
            : `You still need ${askMoney(gap)}, and nothing is left over this month yet. Record this month's income to see a date.`,
        meter: { pct, left: `${pct}% saved`, right: `${askMoney(gap)} to go`, tone: "attention" },
        readAs,
        followUps: [{ text: "What if I add ₱5,000 a month?", ask: "What if I add ₱5,000 a month to my emergency fund?" }],
        context: { kind: "GOAL", reserve: true, pace: leftOver, gap }
    });
}

function getAskGoalPace(goal) {
    // A payoff goal moves at its debt's bill (debts.js).
    const bill = typeof getPayoffGoalBill === "function" ? getPayoffGoalBill(goal) : null;
    if (bill) {
        return Math.max(0, Number(typeof getDebtMonthlyAmount === "function" ? getDebtMonthlyAmount(bill) : bill.defaultAmount) || 0);
    }
    return Math.max(0, Number(goal.monthlyContribution || 0));
}

function answerGoalTiming(ask) {
    if (ask.reserve && !ask.goal) return answerReserveTiming(ask);
    const goals = getAskActiveGoals().filter(g => getGoalCurrent(g) < Number(g.target || 0));
    let goal = ask.goal;
    if (!goal && goals.length === 1) goal = goals[0];
    if (!goal) {
        if (!goals.length) {
            return answerReserveTiming(ask);
        }
        return askClarify("Which goal?", goals.slice(0, 4).map(g => ({
            text: getAskGoalName(g),
            ask: `When will I reach ${getAskGoalName(g)}?`
        })).concat([{ text: "Emergency fund", ask: "When will my emergency fund be full?" }]), ["Goal timing"]);
    }
    const name = getAskGoalName(goal);
    const target = Number(goal.target || 0);
    const current = getGoalCurrent(goal);
    const gap = Math.max(0, target - current);
    const pct = target > 0 ? Math.round((current / target) * 100) : 0;
    const pace = getAskGoalPace(goal);
    const readAs = ["Goal timing", name];
    if (gap <= 0) {
        return askAnswer(AskType.GOAL, {
            tone: "opportunity",
            badge: "Reached",
            title: `${name} is fully funded.`,
            body: `You have ${askMoney(current)} of ${askMoney(target)}.`,
            meter: { pct: 100, left: "100% saved", right: askMoney(target) },
            readAs
        });
    }
    if (!(pace > 0)) {
        const leftOver = getAskMonthlyLeftOver();
        const n = leftOver > 0 ? Math.ceil(gap / leftOver) : null;
        return askAnswer(AskType.GOAL, {
            tone: "attention",
            badge: "No monthly amount",
            title: "No date yet: nothing goes in each month.",
            body: `You've saved ${askMoney(current)} of ${askMoney(target)}. ` +
                (n ? `If all of the ${askMoney(leftOver)} you have left over each month went here, it would take ${askPlural(n, "month")}.` : "Set a monthly amount on the goal to see a date."),
            meter: { pct, left: `${pct}% saved`, right: `${askMoney(gap)} to go` },
            readAs,
            followUps: [{ text: "What if I add ₱5,000 a month?", ask: `What if I add ₱5,000 a month to ${name}?` }],
            context: { kind: "GOAL", goalId: goal.goalId, pace: 0 }
        });
    }
    const n = Math.ceil(gap / pace);
    const done = askAddMonths(new Date(), n);
    return askAnswer(AskType.GOAL, {
        tone: "opportunity",
        badge: "On track",
        title: `Around ${askMonthName(done)}.`,
        body: `You've saved ${askMoney(current)} of ${askMoney(target)}. At ${askMoney(pace)} a month, the last ${askMoney(gap)} takes ${n === 1 ? "1 more month" : `${n} more months`}.`,
        meter: { pct, left: `${pct}% saved`, right: `${askMoney(gap)} to go` },
        readAs,
        followUps: [{ text: "What if I add ₱5,000 a month?", ask: `What if I add ₱5,000 a month to ${name}?` }],
        context: { kind: "GOAL", goalId: goal.goalId, pace }
    });
}

// ---------- 4. Debt payoff ----------

function getAskDebtRate(account) {
    return getDebtRate(account).monthlyRate;
}

// Months to clear a balance at a fixed monthly payment, and the
// interest paid on the way. null when the payment doesn't even
// cover the interest.
function getAskPayoff(balance, monthlyRate, payment) {
    let owed = Number(balance || 0);
    let months = 0;
    let interest = 0;
    if (!(payment > 0) || payment <= owed * monthlyRate) return null;
    while (owed > 0.005 && months < 600) {
        const charge = owed * monthlyRate;
        interest += charge;
        owed = owed + charge - payment;
        months += 1;
    }
    return { months, interest: roundMoney(interest) };
}

// What is paid on this debt each month today: the matching
// monthly bill, else the average of the last 3 months' payments.
function getAskDebtPayment(account) {
    const id = account.accountId;
    const label = getAccountLabel(account).toLowerCase();
    const bill = (appData.recurringBills || []).find(b =>
        b.active !== false &&
        String(b.commitmentType || "").toUpperCase() === "DEBT" &&
        (b.debtAccountId === id || b.transferToAccountId === id ||
            String(b.billName || "").toLowerCase() === label)
    );
    if (bill && Number(bill.defaultAmount) > 0) return Number(bill.defaultAmount);
    const since = askAddMonths(new Date(), -3);
    const paid = (appData.transactions || []).filter(tx =>
        getAskTxType(tx) === "Debt" &&
        (tx.transferToAccountId === id || tx["Transfer To Account ID"] === id) &&
        new Date(tx.Date || tx.date) >= since
    );
    if (!paid.length) return 0;
    const months = new Set(paid.map(tx => {
        const d = new Date(tx.Date || tx.date);
        return `${d.getFullYear()}-${d.getMonth()}`;
    })).size;
    return roundMoney(sumAskAmounts(paid) / Math.max(1, months));
}

// Why this debt goes first, in one or two sentences.
function getAskFirstReason(first, debts) {
    const info = getDebtRate(first);
    const tail = " Keep paying the minimum on the others and put extra here.";
    const others = debts.filter(a => a !== first);
    const tied = others.some(a => getDebtRate(a).monthlyRate === info.monthlyRate);
    if (!info.estimated) {
        return `It charges the most, ${info.label}.${tail}`;
    }
    if (info.isCard) {
        return `Cards charge the most, about ${info.label}.` +
            (tied ? " It's also the one you owe most on." : "") + tail;
    }
    return `It's your largest loan.${tail}`;
}

function getAskRatesNote(debts) {
    const missing = debts.filter(a => getDebtRate(a).estimated);
    if (!missing.length) return "Uses the rates you saved in Accounts.";
    if (missing.length === debts.length) {
        return "Uses typical rates: 3% a month for cards and 9% a year for loans. Add each one's real rate in Accounts for an exact answer.";
    }
    return `Uses your saved rates, and a typical rate for ${missing.map(getAccountLabel).join(", ")}. Add ${missing.length === 1 ? "its" : "their"} real rate in Accounts.`;
}

function answerDebt(ask) {
    const debts = getAskDebts();
    if (!debts.length) {
        return askAnswer(AskType.DEBT, {
            tone: "opportunity",
            badge: "Debt-free",
            title: "You don't owe anything right now.",
            body: "No credit card or loan has a balance, so your spare cash can go to goals and investing.",
            readAs: ["Debt payoff"]
        });
    }

    if (/\bwhich\b|\bfirst\b/.test(ask.q) && !ask.debt) {
        const first = getDebtToPayFirst();
        return askAnswer(AskType.DEBT, {
            tone: "info",
            badge: `${askMoney(getAccountBalance(first))} owed`,
            title: `Pay ${getAccountLabel(first)} first.`,
            body: getAskFirstReason(first, debts),
            facts: debts.slice(0, 4).map(account => ({
                label: getAccountLabel(account),
                value: askMoney(getAccountBalance(account)),
                note: `${getDebtRate(account).label}${getDebtRate(account).estimated ? " (typical)" : ""}`,
                tone: account === first ? "info" : ""
            })),
            note: getAskRatesNote(debts),
            readAs: ["Debt payoff", "Which first"],
            followUps: [{ text: `How long to pay off ${getAccountLabel(first)}?`, ask: `How long to pay off ${getAccountLabel(first)}?` }]
        });
    }

    const account = ask.debt || (debts.length === 1 ? debts[0] : null);
    if (!account) {
        return askClarify("Which debt?", debts.slice(0, 4).map(a => ({
            text: getAccountLabel(a),
            ask: `How long to pay off ${getAccountLabel(a)}?`
        })), ["Debt payoff"]);
    }
    const name = getAccountLabel(account);
    const owed = getAccountBalance(account);
    const rate = getAskDebtRate(account);
    const readAs = ["Debt payoff", name];
    const payment = ask.amount && ask.amount < owed * 1.5 && (ask.perMonth || ask.type === AskType.WHAT_IF)
        ? ask.amount
        : getAskDebtPayment(account);
    if (!(payment > 0)) {
        const base = Math.max(1000, askRoundUp(owed * Math.max(rate, 0.01) * 2, 500));
        return askClarify(`How much do you pay on ${name} each month?`,
            [base, base * 2, base * 3].map(v => ({
                text: `${askMoney(v)} a month`,
                ask: `What if I pay ${askMoney(v)} a month on ${name}?`
            })), readAs);
    }

    const isCard = isCreditCardAccount(account);
    const rateNote = describeDebtRate(account);
    const today = getAskPayoff(owed, rate, payment);
    const step = payment >= 5000 ? 1000 : 500;
    const options = [...new Set([
        payment,
        askRoundUp(payment * 1.4, step),
        askRoundUp(payment * 2, step)
    ])].filter(p => p <= owed * (1 + rate) + step);
    const first = askMonthStart(new Date());
    const rows = options.map(p => {
        const result = getAskPayoff(owed, rate, p);
        return {
            payment: p,
            result,
            date: result ? askAddMonths(first, result.months) : null
        };
    });

    if (!today) {
        const better = rows.find(r => r.result);
        return askAnswer(AskType.DEBT, {
            tone: "risk",
            badge: `${askMoney(owed)} owed`,
            title: `${askMoney(payment)} a month won't clear it.`,
            body: `It only covers the interest of about ${askMoney(owed * rate)} a month, so the balance doesn't go down.` +
                (better ? ` At ${askMoney(better.payment)} it's gone by ${askMonthName(better.date, "short")}.` : ""),
            table: rows,
            note: rateNote,
            readAs
        });
    }

    const pick = rows.find(r => r.payment > payment && r.result);
    const actionPay = pick ? pick.payment : payment;
    const saved = pick ? roundMoney(today.interest - pick.result.interest) : 0;
    return askAnswer(AskType.DEBT, {
        tone: "info",
        badge: `${askMoney(owed)} owed`,
        title: `${askMonthName(askAddMonths(first, today.months))} at ${askMoney(payment)} a month.`,
        body: `That's ${askPlural(today.months, "payment")} and about ${askMoney(today.interest)} in interest.` +
            (pick ? ` Paying ${askMoney(pick.payment)} a month clears it by ${askMonthName(pick.date, "long").split(" ")[0]} and saves about ${askMoney(saved)}.` : ""),
        table: rows,
        highlight: pick ? pick.payment : null,
        actions: [
            {
                label: `Plan ${askMoney(actionPay)} a month`,
                icon: "plus",
                primary: true,
                run: "plan",
                plan: {
                    type: `ASK_DEBT_${String(account.accountId || name).toUpperCase().replace(/[^A-Z0-9]+/g, "_")}`,
                    title: `Pay ${askMoney(actionPay)} a month on ${name}`,
                    reason: `${askMoney(owed)} owed. Paid off by ${askMonthName((pick || rows[0]).date, "short")}.`,
                    metric: "totalDebt"
                }
            },
            { label: isCard ? "See card" : "See loan", icon: "credit-card", run: "scroll", target: "accounts" }
        ],
        note: rateNote,
        readAs,
        followUps: debts.length > 1 ? [{ text: "Which debt should I pay first?", ask: "Which debt should I pay first?" }] : [],
        context: { kind: "DEBT", accountId: account.accountId, payment }
    });
}

// ---------- 5. What if ----------

function answerWhatIf(ask) {
    const q = ask.q;
    const last = askState.context || {};

    // A bonus, 13th month pay or tax refund.
    if (/\b(bonus|13th|thirteenth|windfall|refund|extra income|inheritance|raise)\b/.test(q) && !ask.perMonth) {
        if (!ask.amount) {
            return askClarify("How much would you get?", [20000, 50000, 100000].map(v => ({
                text: askMoney(v),
                ask: `What if I get a ${askMoney(v)} bonus?`
            })), ["What if", "Windfall"]);
        }
        const split = getWindfallSplit(ask.amount, { alreadyInCash: false });
        const rows = [
            { name: "Emergency fund", amount: split.reserve, dot: "reserve" },
            { name: "Goals", amount: split.goals, dot: "goals" },
            { name: "Loans", amount: split.debtReduction, dot: "debt" },
            { name: "Invest", amount: split.investments, dot: "invest" },
            { name: "For you", amount: split.personal, dot: "personal" }
        ].filter(r => r.amount > 0);
        return askAnswer(AskType.WHAT_IF, {
            tone: "opportunity",
            badge: "Windfall",
            title: `Here's how ${askMoney(ask.amount)} would be split.`,
            body: split.reserve > 0
                ? "Your emergency fund is topped up first, then the rest is shared out."
                : "Your emergency fund is already full, so all of it is shared out.",
            rows,
            note: "Same split as the Windfall card. Record it as Bonus, 13th Month Pay or Tax Refund and the card appears on its own.",
            readAs: ["What if", "Windfall", askMoney(ask.amount)]
        });
    }

    // Buying something now.
    if (/\b(buy|purchase|get)\b/.test(q) && (ask.amount || last.kind === "AFFORD")) {
        return answerBuyNow({ ...ask, amount: ask.amount || last.amount, item: ask.item || last.item });
    }

    // Paying a different amount on a debt.
    if (ask.debt || /\b(pay|paying)\b.*\b(card|loan|debt)\b/.test(q) || (last.kind === "DEBT" && /\bpay\b/.test(q))) {
        let debt = ask.debt;
        if (!debt && last.accountId) debt = getAskDebts().find(a => a.accountId === last.accountId) || null;
        return answerDebt({ ...ask, debt, perMonth: true, type: AskType.WHAT_IF });
    }

    // Saving more each month toward a goal or the reserve.
    if (ask.amount && /\b(save|add|put|more|extra|increase|top up)\b/.test(q)) {
        let goal = ask.goal;
        let reserve = ask.reserve;
        if (!goal && !reserve) {
            if (last.kind === "GOAL" && last.goalId) {
                goal = getAskActiveGoals().find(g => g.goalId === last.goalId) || null;
            } else if (last.kind === "GOAL" && last.reserve) {
                reserve = true;
            }
        }
        if (!goal && !reserve) {
            const goals = getAskActiveGoals().filter(g => getGoalCurrent(g) < Number(g.target || 0));
            return askClarify(`Where would the extra ${askMoney(ask.amount)} go?`,
                goals.slice(0, 3).map(g => ({
                    text: getAskGoalName(g),
                    ask: `What if I add ${askMoney(ask.amount)} a month to ${getAskGoalName(g)}?`
                })).concat([{ text: "Emergency fund", ask: `What if I add ${askMoney(ask.amount)} a month to my emergency fund?` }]),
                ["What if", `${askMoney(ask.amount)} a month`]);
        }
        return answerSaveMore(ask, goal, reserve);
    }

    return askClarify("What would you like to try?", [
        { text: "Save ₱5,000 more a month", ask: "What if I save ₱5,000 more a month?" },
        { text: "Get a ₱50,000 bonus", ask: "What if I get a ₱50,000 bonus?" },
        { text: "Pay more on a debt", ask: "Which debt should I pay first?" }
    ], ["What if"]);
}

function answerSaveMore(ask, goal, reserve) {
    const extra = ask.amount;
    const leftOver = getAskMonthlyLeftOver();
    let name;
    let gap;
    let pace;
    if (reserve) {
        const position = getCapitalPosition();
        name = "your emergency fund";
        gap = roundMoney(position.bufferShortfall);
        pace = leftOver;
        if (gap <= 0) return answerReserveTiming(ask);
    } else {
        name = getAskGoalName(goal);
        gap = Math.max(0, Number(goal.target || 0) - getGoalCurrent(goal));
        pace = getAskGoalPace(goal);
    }
    const readAs = ["What if", reserve ? "Emergency fund" : name, `+${askMoney(extra)} a month`];
    const newPace = pace + extra;
    const nowMonths = pace > 0 ? Math.ceil(gap / pace) : null;
    const newMonths = Math.ceil(gap / newPace);
    const start = new Date();
    const nowDate = nowMonths ? askAddMonths(start, nowMonths) : null;
    const newDate = askAddMonths(start, newMonths);
    const sooner = nowMonths ? nowMonths - newMonths : null;
    // For a goal, the extra comes out of what's left over each
    // month. For the reserve, that left-over IS the pace today, so
    // the extra must come from cutting spending.
    const fits = reserve ? null : extra <= leftOver;
    const fitText = reserve
        ? `Today all of the ${askMoney(leftOver)} you have left over goes here, so the extra ${askMoney(extra)} would have to come from spending less.`
        : fits
            ? `The extra ${askMoney(extra)} fits: your month leaves ${askMoney(leftOver)} after bills and goals.`
            : `That's more than the ${askMoney(leftOver)} your month leaves after bills and goals, so it would have to come from spending less.`;
    return askAnswer(AskType.WHAT_IF, {
        tone: fits === false ? "attention" : "opportunity",
        badge: sooner ? `${askPlural(sooner, "month")} sooner` : "New date",
        title: sooner
            ? `${askMonthName(newDate)}, ${sooner === 1 ? "one month" : `${sooner} months`} sooner.`
            : `${askMonthName(newDate)}.`,
        compare: {
            before: { label: "Today", value: `${askMoney(pace)} / mo`, sub: nowDate ? askMonthName(nowDate, "short") : "No date" },
            after: { label: "What if", value: `${askMoney(newPace)} / mo`, sub: askMonthName(newDate, "short") }
        },
        body: fitText,
        actions: [
            {
                label: "Add to my plan",
                icon: "plus",
                primary: true,
                run: "plan",
                plan: {
                    type: `ASK_SAVE_${(reserve ? "RESERVE" : String(goal.goalId || name)).toUpperCase().replace(/[^A-Z0-9]+/g, "_")}`,
                    title: `Add ${askMoney(extra)} a month to ${reserve ? "your emergency fund" : name}`,
                    reason: `Reaches it in ${askMonthName(newDate, "short")}${sooner ? `, ${askPlural(sooner, "month")} sooner` : ""}.`,
                    metric: reserve ? "protectionGap" : "goalSavings"
                }
            },
            { label: "Not now", run: "dismiss" }
        ],
        readAs,
        context: { kind: "GOAL", goalId: goal?.goalId, reserve: Boolean(reserve), pace: newPace }
    });
}

// ---------- 6. Cash and payday ----------

function answerCash(ask) {
    const q = ask.q;
    const cycle = getCurrentPayCycle();
    const payday = formatShortDate(cycle.nextPayday);

    if (/\binvest\b/.test(q)) {
        const spare = getSpareCash();
        const amount = spare.split.investments;
        if (!spare.reserveTargetMet) {
            const gap = getCapitalPosition().bufferShortfall;
            return askAnswer(AskType.CASH, {
                tone: "attention",
                badge: "Reserve first",
                title: "Nothing yet. Your emergency fund comes first.",
                body: `It still needs ${askMoney(gap)}. Investing starts once it's full, so a market dip can't force you to sell.`,
                readAs: ["Cash and payday", "Invest"],
                followUps: [{ text: "When will my emergency fund be full?", ask: "When will my emergency fund be full?" }]
            });
        }
        return askAnswer(AskType.CASH, {
            tone: amount > 0 ? "opportunity" : "neutral",
            badge: `By ${payday}`,
            title: amount > 0 ? `${askMoney(amount)} this payday.` : "Nothing spare to invest right now.",
            body: amount > 0
                ? `That's the investing share (${formatPercent(spare.split.weights.investments)}) of your Spare Cash of ${askMoney(spare.amount)}.`
                : "Bills before payday, goal money and your reserve use all your cash for now.",
            facts: [
                { label: "Spare Cash", value: askMoney(spare.amount) },
                { label: "To invest", value: askMoney(amount), tone: amount > 0 ? "opportunity" : "" },
                { label: "To goals", value: askMoney(spare.split.goals) },
                { label: "To loans", value: askMoney(spare.split.debtReduction) }
            ],
            note: "Same split as the Spare Cash tile and the Investment Deployment card.",
            readAs: ["Cash and payday", "Invest"]
        });
    }

    if (/\bbills?\b|\bdue\b/.test(q)) {
        const bills = getOutstandingCycleBills();
        const total = roundMoney(bills.reduce((s, b) => s + Number(b.defaultAmount || 0), 0));
        return askAnswer(AskType.CASH, {
            tone: "info",
            badge: `Before ${payday}`,
            title: bills.length
                ? `${askPlural(bills.length, "bill")}, ${askMoney(total)} in all.`
                : "No more bills before payday.",
            body: bills.length
                ? "Your cash already covers these: they're held back before Safe To Spend and Spare Cash."
                : `Everything due this pay cycle is paid. Next payday is ${payday}.`,
            rows: bills.slice(0, 5).map(b => ({
                name: b.billName || b.name || "Bill",
                sub: typeof formatDueDay === "function" && b.dueDay ? formatDueDay(b.dueDay) : "",
                amount: Number(b.defaultAmount || 0)
            })),
            actions: bills.length ? [{ label: "See bills", icon: "receipt", run: "scroll", target: "billsSection" }] : [],
            readAs: ["Cash and payday", "Bills"]
        });
    }

    const safe = getSafeToSpend();
    const days = Math.max(1, cycle.daysRemaining);
    const perDay = roundMoney(safe.safeToSpend / days);
    if (cycle.irregular) {
        // Money comes in at different times (incomePattern.js).
        const perWeek = roundMoney(safe.safeToSpend / days * 7);
        const moneyIn = getMoneyInThisWeek().total;
        return askAnswer(AskType.CASH, {
            tone: safe.safeToSpend > 0 ? "info" : "attention",
            badge: "Next 30 days",
            title: safe.safeToSpend > 0
                ? `${askMoney(safe.safeToSpend)} for the next 30 days.`
                : "Hold off on extra spending until more money comes in.",
            body: safe.safeToSpend > 0
                ? `That's about ${askMoney(perWeek)} a week, after every bill due in the next 30 days and your safety buffer. Your income comes in at different times, so a whole month of bills is kept back.`
                : "Bills due in the next 30 days and your safety buffer need all your cash right now.",
            facts: [
                { label: "Safe To Spend", value: askMoney(safe.safeToSpend), tone: "info" },
                { label: "Per week", value: askMoney(perWeek) },
                { label: "Bills next 30 days", value: askMoney(safe.protectedBills) },
                { label: "Money in this week", value: askMoney(moneyIn) }
            ],
            note: "Same figure as the Safe To Spend card on Home.",
            readAs: ["Cash and payday", "Safe To Spend"],
            followUps: [{ text: "Which bills are due before payday?", ask: "Which bills are due before payday?" }]
        });
    }
    return askAnswer(AskType.CASH, {
        tone: safe.safeToSpend > 0 ? "info" : "attention",
        badge: `${askPlural(cycle.daysRemaining, "day")} left`,
        title: safe.safeToSpend > 0
            ? `${askMoney(safe.safeToSpend)} until ${payday}.`
            : "Hold off on extra spending until payday.",
        body: safe.safeToSpend > 0
            ? `That's about ${askMoney(perDay)} a day for ${askPlural(cycle.daysRemaining, "day")}, after bills due before payday and your safety buffer.`
            : "Bills due before payday and your safety buffer need all your cash right now.",
        facts: [
            { label: "Safe To Spend", value: askMoney(safe.safeToSpend), tone: "info" },
            { label: "Per day", value: askMoney(perDay) },
            { label: "Bills before payday", value: askMoney(safe.protectedBills) },
            { label: "Next payday", value: payday }
        ],
        note: "Same figure as the Safe To Spend tile on the advisor card.",
        readAs: ["Cash and payday", "Safe To Spend"],
        followUps: [{ text: "Which bills are due before payday?", ask: "Which bills are due before payday?" }]
    });
}

// ---------- 7. Next step and why ----------

function answerNext(ask) {
    const brief = getMonthlyWealthBrief();
    const advisor = getWealthAdvisorSummary();
    const reason = advisor.topRecommendation?.reason ||
        (typeof getAdvisorExplanation === "function" ? getAdvisorExplanation() : "");
    const why = /\bwhy\b/.test(ask.q);
    return askAnswer(AskType.NEXT, {
        tone: "neutral",
        badge: why ? "Why" : "Do this next",
        title: why ? `Why "${brief.headline}"` : `${brief.headline}.`,
        body: String(reason || "").replace(/<[^>]+>/g, "").trim(),
        actions: [{ label: "See the advisor card", icon: "compass", primary: true, run: "scroll", target: "wealthAdvisor" }],
        readAs: ["Next step"],
        followUps: why ? [] : [{ text: "Why that?", ask: "Why that?" }]
    });
}

// ---------- Out of scope and unknown ----------

function answerOutOfScope() {
    return askAnswer(AskType.OUT_OF_SCOPE, {
        tone: "neutral",
        title: "I don't give picks on specific coins, stocks or tax.",
        body: "I answer from your own numbers. Here is what I can tell you instead:",
        chips: [
            { text: "How much can I invest this payday?", ask: "How much can I invest this payday?" },
            { text: "Is my reserve full?", ask: "When will my emergency fund be full?" },
            { text: "What should I do next?", ask: "What should I do next?" }
        ]
    });
}

function answerUnknown() {
    return askAnswer(AskType.UNKNOWN, {
        tone: "neutral",
        title: "I didn't catch that one.",
        body: "I understand questions about affordability, spending, goals, debts, what-ifs, payday and your next step. Try one of these:",
        chips: ASK_STARTERS.slice(0, 4).map(text => ({ text, ask: text }))
    });
}

// ---------- Answering ----------

function answerAdvisorQuestion(text) {
    const ask = readAdvisorQuestion(text);
    if (!ask.q) return null;
    try {
        switch (ask.type) {
            case AskType.AFFORD: return answerAffordability(ask);
            case AskType.SPENDING: return answerSpending(ask);
            case AskType.GOAL: return answerGoalTiming(ask);
            case AskType.DEBT: return answerDebt(ask);
            case AskType.WHAT_IF: return answerWhatIf(ask);
            case AskType.CASH: return answerCash(ask);
            case AskType.NEXT: return answerNext(ask);
            case AskType.OUT_OF_SCOPE: return answerOutOfScope();
            default: return answerUnknown();
        }
    } catch (error) {
        console.error("Ask the advisor failed", error);
        return askAnswer(AskType.UNKNOWN, {
            title: "I couldn't work that out just now.",
            body: "Some of your data may still be loading. Try again in a moment."
        });
    }
}

// ---------- Showing answers ----------

const ASK_TONE_CLASS = {
    opportunity: "tone-border-opportunity",
    info: "tone-border-info",
    attention: "tone-border-attention",
    risk: "tone-border-risk",
    neutral: "tone-border-neutral"
};

function renderAskFacts(facts) {
    if (!facts || !facts.length) return "";
    return `<div class="opp-facts ask-facts">${facts.map(f => `
        <div class="opp-fact">
            <div class="opp-fact-label">${escapeHtml(f.label)}</div>
            <div class="opp-fact-value${f.tone ? ` ask-tone-${f.tone}` : ""}">${escapeHtml(f.value)}</div>
            ${f.note ? `<div class="opp-fact-note">${escapeHtml(f.note)}</div>` : ""}
        </div>`).join("")}</div>`;
}

function renderAskBars(bars) {
    if (!bars || !bars.length) return "";
    const max = Math.max(...bars.map(b => b.amount), 1);
    return `<div class="ask-bars" role="img" aria-label="Spending in the last 6 months">${bars.map(b => `
        <div class="ask-bar${b.now ? " now" : ""}" title="${escapeHtml(b.label)}: ${escapeHtml(askMoney(b.amount))}">
            <i style="height:${Math.max(2, Math.round((b.amount / max) * 100))}%"></i>
            <span>${escapeHtml(b.label)}</span>
        </div>`).join("")}</div>`;
}

function renderAskRows(rows) {
    if (!rows || !rows.length) return "";
    return `<div class="opp-split ask-rows">${rows.map((r, i) => `
        <div class="opp-split-row">
            <span class="opp-split-dot ${r.dot ? `opp-split-${r.dot}` : `ask-dot-${i}`}"></span>
            <span class="opp-split-label">${escapeHtml(r.name)}${r.sub ? `<small>${escapeHtml(r.sub)}</small>` : ""}</span>
            <strong>${escapeHtml(askMoney(r.amount))}</strong>
        </div>`).join("")}</div>`;
}

function renderAskMeter(meter) {
    if (!meter) return "";
    return `<div class="opp-meter ask-meter${meter.tone === "attention" ? " attention" : ""}"><i style="width:${Math.min(100, Math.max(0, meter.pct))}%"></i></div>
        <div class="opp-meter-row"><span>${escapeHtml(meter.left)}</span><span>${escapeHtml(meter.right)}</span></div>`;
}

function renderAskCompare(compare) {
    if (!compare) return "";
    const side = s => `<div class="ask-cmp-side">
        <div class="opp-fact-label">${escapeHtml(s.label)}</div>
        <div class="ask-cmp-value">${escapeHtml(s.value)}</div>
        <div class="ask-cmp-sub">${escapeHtml(s.sub)}</div></div>`;
    return `<div class="ask-cmp">${side(compare.before)}<span class="ask-cmp-arrow">${icon("arrow-right")}</span>${side({ ...compare.after, sub: compare.after.sub })}</div>`;
}

function renderAskTable(answer) {
    if (!answer.table || !answer.table.length) return "";
    return `<div class="ask-table">
        <div class="ask-table-row head"><span>Monthly</span><span>Paid off</span><span>Interest</span></div>
        ${answer.table.map(r => `<div class="ask-table-row${r.payment === answer.highlight ? " best" : ""}">
            <span>${escapeHtml(askMoney(r.payment))}</span>
            <span>${r.date ? escapeHtml(askMonthName(r.date, "short")) : "Never"}</span>
            <span class="${r.payment > answer.table[0].payment && r.result ? "ask-tone-opportunity" : ""}">${r.result ? `≈ ${escapeHtml(askMoney(r.result.interest))}` : "Grows"}</span>
        </div>`).join("")}
    </div>`;
}

function renderAskChips(chips, entryId, className = "ask-chips") {
    if (!chips || !chips.length) return "";
    return `<div class="${className}">${chips.map((c, i) => `
        <button type="button" class="ask-chip" onclick="runAskChip('${entryId}', ${i}, '${className}')">${c.icon ? icon(c.icon) : ""}${escapeHtml(c.text)}</button>`).join("")}</div>`;
}

function renderAskActions(entry) {
    const actions = entry.answer.actions || [];
    if (!actions.length) return "";
    if (entry.added) {
        return `<div class="ask-done">${icon("circle-check")} Added to Your Recommendations</div>`;
    }
    if (entry.dismissed) return "";
    return `<div class="ask-actions">${actions.map((a, i) => `
        <button type="button" class="ask-action${a.primary ? " primary" : ""}" onclick="runAskAction('${entry.id}', ${i})">${a.icon ? icon(a.icon) : ""}<span>${escapeHtml(a.label)}</span></button>`).join("")}</div>`;
}

function renderAskAnswer(entry) {
    const a = entry.answer;
    const tone = ASK_TONE_CLASS[a.tone] || ASK_TONE_CLASS.neutral;
    const readAs = a.readAs && a.readAs.length
        ? `<div class="ask-read">${icon("search")}<span>Read as: <b>${escapeHtml(a.readAs[0])}</b>${a.readAs.slice(1).map(p => ` · ${escapeHtml(p)}`).join("")}</span></div>`
        : "";
    return `<div class="ask-entry">
        <div class="ask-q">${escapeHtml(entry.question)}</div>
        ${readAs}
        <div class="opp-card ask-card ${tone}">
            <div class="opp-kind ask-kind-${escapeHtml(a.tone)}">${icon(a.icon)}<span>${escapeHtml(a.label)}</span>${a.badge ? `<span class="opp-priority">${escapeHtml(a.badge)}</span>` : ""}</div>
            <div class="opp-title${a.kind === "CLARIFY" || a.type === AskType.OUT_OF_SCOPE || a.type === AskType.UNKNOWN ? " ask-title-sm" : ""}">${escapeHtml(a.title)}</div>
            ${a.compare ? renderAskCompare(a.compare) : ""}
            ${a.body ? `<div class="opp-why">${escapeHtml(a.body)}</div>` : ""}
            ${renderAskMeter(a.meter)}
            ${renderAskBars(a.bars)}
            ${renderAskRows(a.rows)}
            ${renderAskFacts(a.facts)}
            ${renderAskTable(a)}
            ${renderAskChips(a.chips, entry.id)}
            ${renderAskActions(entry)}
            ${a.note ? `<div class="opp-note">${icon("info")}<span>${escapeHtml(a.note)}</span></div>` : ""}
        </div>
        ${renderAskChips(a.followUps, entry.id, "ask-followups")}
    </div>`;
}

function renderAskConversation() {
    const container = document.getElementById("advisorResponse");
    if (!container) return;
    const shown = askState.entries.slice(-ASK_MAX_SHOWN);
    container.innerHTML = shown.map(renderAskAnswer).join("");
}

// The ask box under the advisor card: suggestions until the
// first question, then the conversation above the box.
function renderAskAdvisorBox() {
    let chips = [];
    try {
        chips = askState.entries.length ? [] : getAskSuggestions();
    } catch (error) {
        console.warn("Ask suggestions unavailable", error);
    }
    askState.suggestions = chips;
    // Keep a half-typed question when the dashboard redraws.
    const typed = document.getElementById("advisorQuestion")?.value || "";
    const newChat = askState.entries.length
        ? `<button type="button" class="ask-new" onclick="startNewAskChat()" aria-label="Start a new chat">${icon("square-pen")}<span>New chat</span></button>`
        : "";
    return `<div class="ask-advisor">
        <div class="ask-head">${icon("sparkles")}<span>Ask the advisor</span>${helpButton("askAdvisor", { inline: true })}${newChat}</div>
        <div id="advisorResponse" class="ask-conversation" aria-live="polite">${askState.entries.slice(-ASK_MAX_SHOWN).map(renderAskAnswer).join("")}</div>
        ${chips.length ? `<div class="ask-suggestions">${chips.map((text, i) => `
            <button type="button" class="ask-chip" onclick="runAskSuggestion(${i})">${escapeHtml(text)}</button>`).join("")}</div>` : ""}
        <form class="ask-box" onsubmit="event.preventDefault(); askAdvisorQuestion();">
            <input type="text" id="advisorQuestion" placeholder="Ask about your money…" autocomplete="off" aria-label="Ask the advisor" value="${escapeHtml(typed)}">
            <button type="submit" class="ask-send" aria-label="Ask">${icon("send")}</button>
        </form>
        <p class="ask-notice">${escapeHtml(ADVICE_NOTICE_SHORT)} <button type="button" class="term-link advice-notice-link" onclick="openAdviceNotice()">About the advice</button></p>
    </div>`;
}

// Home: Ask your advisor gets its own card right under the
// advice, so it is the second thing you see. Tapping the box or
// a starter question opens the chat sheet (tabs.js), which is
// also one tap away from every tab through the Ask button.
function renderAskHomeCard() {
    let chips = [];
    try {
        chips = getAskSuggestions().slice(0, 3);
    } catch (error) {
        chips = [];
    }
    askState.homeSuggestions = chips;
    const recent = askState.entries.length
        ? `<button type="button" class="ask-home-resume" onclick="openAskSheet()">${icon("message-circle-question")}<span>Continue your chat · ${askState.entries.length} ${askState.entries.length === 1 ? "answer" : "answers"}</span>${icon("chevron-right", "ico-sm")}</button>`
        : "";
    return `<div class="card ask-home">
        <div class="ask-home-head">
            <span class="ask-home-mark">${icon("sparkles")}</span>
            <div>
                <h2 class="ask-home-title">${tapLabel("Ask your advisor", "askAdvisor")}</h2>
                <p class="ask-home-sub">Answers from your own numbers, in seconds.</p>
            </div>
        </div>
        <button type="button" class="ask-home-box" onclick="openAskSheet()">
            <span>Ask about your money…</span>
            <span class="ask-home-send" aria-hidden="true">${icon("send")}</span>
        </button>
        ${chips.length ? `<div class="ask-home-chips">${chips.map((text, i) => `
            <button type="button" class="ask-chip" onclick="runAskHomeSuggestion(${i})">${escapeHtml(text)}</button>`).join("")}</div>` : ""}
        ${recent}
    </div>`;
}

function runAskHomeSuggestion(index) {
    const text = (askState.homeSuggestions || [])[index];
    if (!text) return;
    openAskSheet();
    askState.suggestions = askState.homeSuggestions;
    runAskSuggestion(index);
}

// Answers a question and shows it. With no text, reads the box.
function askAdvisorQuestion(text) {
    const input = document.getElementById("advisorQuestion");
    const question = String(text ?? input?.value ?? "").trim();
    if (!question) return null;
    const answer = answerAdvisorQuestion(question);
    if (!answer) return null;
    askState.seq += 1;
    askState.undo = null;
    const entry = { id: `ask${askState.seq}`, question, answer };
    askState.entries.push(entry);
    if (askState.entries.length > 20) askState.entries.shift();
    if (answer.context) askState.context = answer.context;
    if (input) input.value = "";
    document.querySelectorAll(".ask-suggestions").forEach(el => el.remove());
    if (askState.entries.length === 1) redrawAskAdvisorBox();
    else renderAskConversation();
    window.qaAskAdvisor = entry;
    if (typeof scrollAskToLatest === "function" && typeof requestAnimationFrame === "function") {
        requestAnimationFrame(scrollAskToLatest);
    }
    refreshAskHomeCard();
    return entry;
}

// Keeps "Continue your chat" on the Home card up to date.
function refreshAskHomeCard() {
    const card = typeof document !== "undefined" ? document.getElementById("askAdvisorCard") : null;
    if (card && card.innerHTML) card.innerHTML = renderAskHomeCard();
}

// Redraws the whole ask box in place (header, suggestions, chat).
function redrawAskAdvisorBox() {
    const box = document.querySelector(".ask-advisor");
    if (!box) return;
    const holder = document.createElement("div");
    holder.innerHTML = renderAskAdvisorBox();
    box.replaceWith(holder.firstElementChild);
}

// "New chat": clears the conversation and brings the starter
// questions back. The chat only lives for this visit anyway;
// anything saved with "Add to my plan" is in Advisor Memory and
// stays in Your Recommendations. Undo puts the chat back.
function startNewAskChat() {
    if (!askState.entries.length) return;
    askState.undo = { entries: askState.entries, context: askState.context };
    askState.entries = [];
    askState.context = {};
    redrawAskAdvisorBox();
    refreshAskHomeCard();
    if (typeof showStatus === "function") {
        showStatus(`New chat started <button type="button" class="status-action" onclick="undoNewAskChat()">Undo</button>`, "success");
    }
}

function undoNewAskChat() {
    const saved = askState.undo;
    if (!saved) return;
    askState.undo = null;
    askState.entries = saved.entries;
    askState.context = saved.context;
    redrawAskAdvisorBox();
    refreshAskHomeCard();
    const status = document.getElementById("globalStatus");
    if (status) status.style.display = "none";
}

function findAskEntry(id) {
    return askState.entries.find(entry => entry.id === id);
}

function runAskSuggestion(index) {
    const text = (askState.suggestions || [])[index];
    if (!text) return;
    const map = {
        "Until payday": "How much can I spend until payday?"
    };
    const spending = text.match(/^(\w+) spending$/);
    askAdvisorQuestion(map[text] || (spending ? `What did I spend in ${spending[1]}?` : text));
}

function runAskChip(entryId, index, list) {
    const entry = findAskEntry(entryId);
    if (!entry) return;
    const chips = list === "ask-followups" ? entry.answer.followUps : entry.answer.chips;
    const chip = (chips || [])[index];
    if (!chip) return;
    if (chip.fill) {
        const input = document.getElementById("advisorQuestion");
        if (input) {
            input.value = chip.fill;
            input.focus();
        }
        return;
    }
    askAdvisorQuestion(chip.ask || chip.text);
}

function runAskAction(entryId, index) {
    const entry = findAskEntry(entryId);
    const action = entry?.answer.actions?.[index];
    if (!action) return;
    switch (action.run) {
        case "ask":
            askAdvisorQuestion(action.ask);
            break;
        case "plan":
            return addAskAnswerToPlan(entry, action.plan);
        case "goal":
            if (typeof closeAskSheet === "function") closeAskSheet();
            openAskGoal(action.goal);
            break;
        case "activity":
            showAskActivity(action.search);
            break;
        case "scroll":
            scrollToCardStart(action.target, 24);
            break;
        case "dismiss":
            entry.dismissed = true;
            renderAskConversation();
            break;
    }
}

// "Add to my plan": saved to Advisor Memory like any other
// recommendation, so it gets Done / Later / Skip and a measured
// result. Uses the existing save call; no Code.gs change.
function addAskAnswerToPlan(entry, plan) {
    const policy = getAdvisorMemoryPolicy();
    const record = {
        type: plan.type,
        title: plan.title,
        reason: plan.reason || "",
        rank: 1,
        confidence: 0,
        outcomeMetric: plan.metric || policy.outcomeMetricByType.DEFAULT
    };
    entry.added = true;
    renderAskConversation();
    return apiPost("saveAdvisorRecommendations", {
        mode: appMode,
        recommendations: JSON.stringify([record]),
        baselineSnapshot: JSON.stringify(getWealthMetricsSnapshot()),
        repeatAfterDays: policy.repeatAfterDays
    })
        .then(response => response.json())
        .then(result => {
            if (!result || result.success !== true) {
                throw new Error(result?.error || "saveAdvisorRecommendations failed");
            }
            storeAdvisorMemoryRecords(result.created || []);
            const review = document.getElementById("advisorReview");
            if (review && typeof renderAdvisorMemorySections === "function") {
                review.innerHTML = `<div class="card advisor-review-card">
                    <div class="card-header"><h2>${icon("folder")} Your Recommendations</h2></div>
                    ${renderAdvisorMemorySections()}
                </div>`;
            }
            return true;
        })
        .catch(error => {
            console.error("Couldn't add to your plan", error);
            entry.added = false;
            entry.failed = true;
            renderAskConversation();
            return false;
        });
}

// "Make it a goal": the Add Goal form, filled in.
function openAskGoal(goal) {
    if (typeof openGoalModal !== "function") return;
    openGoalModal();
    const set = (id, value) => {
        const el = document.getElementById(id);
        if (el) el.value = value;
    };
    set("goalName", goal.name);
    set("goalTarget", Math.round(goal.target));
    set("goalContribution", Math.round(goal.monthly || 0));
}

// "See N items": Activity, searched for that category.
function showAskActivity(search) {
    const box = document.getElementById("transactionSearch");
    if (box) box.value = search;
    if (typeof transactionSearchTerm !== "undefined") {
        transactionSearchTerm = String(search).toLowerCase();
        if (typeof loadTransactions === "function") loadTransactions();
    }
    scrollToCardStart("execution", 24);
}
