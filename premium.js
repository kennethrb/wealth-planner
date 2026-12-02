/**
 * ============================================================
 * PREMIUM SCREENS
 * ============================================================
 *
 * The screens from the premium mockups (Dec 2026):
 *
 *   Home      Safe to spend with a per-day amount and a bar, a
 *             net worth trend, and "your advice is paying off".
 *   Review    "You're ₱X better off": what the month did, what
 *             each piece of advice did, one thing to look at.
 *   Activity  Spent this month with a category bar, coloured
 *             category icons.
 *   Wealth    Net worth over time (1M / 6M / 1Y / All), accounts
 *             grouped with bank badges, goals with rings and a
 *             date they finish.
 *
 * Everything is worked out from the data already loaded: past
 * net worth is replayed from each account's opening balance and
 * the activity up to that day. No Code.gs change.
 *
 * ============================================================
 */

const DAY_IN_MS = 24 * 60 * 60 * 1000;
const MONTH_NAMES_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTH_NAMES_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// ---------- Net worth over time ----------

function premiumTxTime(tx) {
    return typeof getActivityTime === "function"
        ? getActivityTime(tx)
        : new Date(tx.Date || tx.date).getTime();
}

// Net worth at the end of `date`: every account's opening
// balance plus the activity up to and including that day.
function getNetWorthAt(date) {
    const end = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
    const upTo = (appData.transactions || []).filter(tx => premiumTxTime(tx) < end);
    const balances = replayAccountBalances(upTo);
    let assets = 0;
    let owed = 0;
    (appData.accounts || []).forEach(account => {
        const balance = Number(balances[account.accountId] || 0);
        if (account.netWorthType === "Liability") owed += balance;
        else if (account.netWorthType === "Asset") assets += balance;
    });
    return Math.round((assets - owed) * 100) / 100;
}

function getFirstActivityDate() {
    const times = (appData.transactions || []).map(premiumTxTime).filter(t => isFinite(t));
    return times.length ? new Date(Math.min(...times)) : null;
}

const NET_WORTH_RANGES = {
    "1M": { label: "1M", months: 1, since: "in the last month" },
    "6M": { label: "6M", months: 6, since: "" },
    "1Y": { label: "1Y", months: 12, since: "" },
    ALL: { label: "All", months: null, since: "since you started" }
};

// Points from the start of the range to today: weekly for 1M,
// month ends otherwise, always ending today.
function getNetWorthSeries(rangeKey = "6M", today = new Date()) {
    const range = NET_WORTH_RANGES[rangeKey] || NET_WORTH_RANGES["6M"];
    const first = getFirstActivityDate();
    let start;
    if (range.months) {
        start = new Date(today.getFullYear(), today.getMonth() - range.months, today.getDate());
    } else {
        start = first ? new Date(first.getFullYear(), first.getMonth(), first.getDate() - 1) : new Date(today);
    }
    if (first && start < first) {
        // Nothing recorded before the first activity: start the
        // day before it, so the line doesn't run flat at zero.
        start = new Date(first.getFullYear(), first.getMonth(), first.getDate() - 1);
    }

    const dates = [new Date(start)];
    if (rangeKey === "1M") {
        for (let d = new Date(start.getTime() + 7 * DAY_IN_MS); d < today; d = new Date(d.getTime() + 7 * DAY_IN_MS)) {
            dates.push(d);
        }
    } else {
        for (let m = new Date(start.getFullYear(), start.getMonth() + 1, 0); m < today; m = new Date(m.getFullYear(), m.getMonth() + 2, 0)) {
            if (m > start) dates.push(m);
        }
    }
    dates.push(new Date(today));

    const points = dates.map(date => ({ date, value: getNetWorthAt(date) }));
    const startValue = points[0].value;
    const endValue = points[points.length - 1].value;
    return {
        points,
        start: startValue,
        end: endValue,
        change: Math.round((endValue - startValue) * 100) / 100,
        startDate: points[0].date,
        since: range.since || `since ${MONTH_NAMES_LONG[points[0].date.getMonth()]}`
    };
}

// ---------- Charts ----------

let premiumChartId = 0;

// A smooth area line. viewBox only, so it stretches to its box.
function renderAreaChart(values, { width = 320, height = 96, tone = "opportunity", dot = true } = {}) {
    if (!values || values.length < 2) return "";
    const max = Math.max(...values);
    const min = Math.min(...values);
    const span = max - min || Math.abs(max) || 1;
    const pad = 6;
    const xy = values.map((v, i) => [
        (i / (values.length - 1)) * width,
        pad + (1 - (v - min) / span) * (height - pad * 2)
    ]);
    const line = xy.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ");
    const id = `nwfill${++premiumChartId}`;
    const last = xy[xy.length - 1];
    return `<svg class="area-chart tone-${tone}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-hidden="true" focusable="false">
        <defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stop-color="currentColor" stop-opacity="0.22"/>
            <stop offset="1" stop-color="currentColor" stop-opacity="0"/>
        </linearGradient></defs>
        <path d="${line} L${width} ${height} L0 ${height}Z" fill="url(#${id})"/>
        <path d="${line}" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
        ${dot ? `<circle cx="${(last[0] - 1).toFixed(1)}" cy="${last[1].toFixed(1)}" r="3.5" fill="currentColor"/>` : ""}
    </svg>`;
}

// A progress ring with the percent in the middle.
function renderProgressRing(percent, tone = "opportunity") {
    const p = Math.max(0, Math.min(100, Math.round(percent)));
    const r = 16;
    const c = 2 * Math.PI * r;
    return `<svg class="progress-ring tone-${tone}" viewBox="0 0 40 40" role="img" aria-label="${p}% saved">
        <circle cx="20" cy="20" r="${r}" fill="none" class="progress-ring-track" stroke-width="4"/>
        <circle cx="20" cy="20" r="${r}" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"
            stroke-dasharray="${(c * p / 100).toFixed(2)} ${c.toFixed(2)}" transform="rotate(-90 20 20)"/>
        <text x="20" y="24" text-anchor="middle">${p}</text>
    </svg>`;
}

function formatSignedPesos(value) {
    const n = Math.round(Number(value) || 0);
    return `${n >= 0 ? "+" : "−"}${formatCurrencyWhole(Math.abs(n))}`;
}

// ---------- Home: Safe to spend ----------

function renderSafeToSpendCard(executiveBrief, cycle, third) {
    const safe = getSafeToSpend();
    const days = Math.max(1, Number(cycle.daysRemaining) || 1);
    const perDay = Math.floor((executiveBrief.safeToSpend || 0) / days);
    // Everything Safe to Spend holds back: bills and debts before
    // payday, the small buffer, protected goal money and any gap
    // in the next pay (the breakdown lists each).
    const setAside = Number(safe.protectedBills || 0) + Number(safe.protectedBuffer || 0) +
        Number(safe.strategicProtection || 0) + Number(safe.nextPayShortfall || 0);
    const total = setAside + Number(executiveBrief.safeToSpend || 0);
    const asidePct = total > 0 ? Math.round((setAside / total) * 100) : 0;
    const thirdKey = third.label === "Reserve Gap" ? "reserveGap" : "spareCash";
    // Money that comes in at different times (incomePattern.js):
    // 30 days of bills held back, shown as an amount a week, with
    // this week's money in.
    const irregular = !!cycle.irregular;
    const until = irregular
        ? tapLabel("next 30 days", "irregularIncome")
        : `until ${tapLabel(formatPayday(cycle.nextPayday), "payCycle")}`;
    const pill = irregular
        ? `${formatCurrencyWhole(Math.floor((executiveBrief.safeToSpend || 0) / days * 7))} a week`
        : `${formatCurrencyWhole(perDay)} a day`;
    const footRight = irregular
        ? `Money in this week ${formatCurrencyWhole(getMoneyInThisWeek().total)}`
        : `${cycle.daysRemaining} days left`;

    return `<div class="card spend-card">
        <div class="spend-card-top">
            <div>
                <div class="spend-card-label">${tapLabel("Safe to Spend", "safeToSpend")} <span class="spend-card-until">${until}</span></div>
                <div class="spend-card-value money">${formatCurrencyWhole(executiveBrief.safeToSpend)}</div>
            </div>
            <span class="spend-card-pill">${pill}</span>
        </div>
        <div class="spend-bar" aria-hidden="true">
            <i class="spend-bar-aside" style="width:${asidePct}%"></i>
            <i class="spend-bar-free" style="width:${100 - asidePct}%"></i>
        </div>
        <div class="spend-card-foot">
            <button type="button" class="spend-card-aside" onclick="openSafeToSpendBreakdown()">Set aside for bills and goals <span class="money">${formatCurrencyWhole(setAside)}</span><span class="tap-chev">${icon("chevron-right", "ico-sm")}</span></button>
            <span>${footRight}</span>
        </div>
        ${typeof renderNextPayLine === "function" ? renderNextPayLine() : ""}
        <button type="button" class="spend-card-check" onclick="openCheckPurchase()">${icon("shopping-cart", "ico-sm")} Can I buy this?</button>
        <div class="spend-card-third tone-${third.tone}">
            <span>${tapLabel(third.label, thirdKey)}</span>
            <strong class="money">${third.value}</strong>
            <span class="spend-card-third-note">${escapeHtml(third.note)}</span>
        </div>
    </div>`;
}

// ---------- Home: net worth trend and proof ----------

// Advice you acted on that has been measured: how many, and the
// net worth change in the window after each.
function getAdviceProof() {
    const history = typeof getAdvisorMemoryHistory === "function" ? getAdvisorMemoryHistory() : [];
    const acted = history.filter(item =>
        item.status === "COMPLETED" && item.measuredDate && isFinite(Number(item.wealthImpact)));
    const total = acted.reduce((sum, item) => sum + Number(item.wealthImpact || 0), 0);
    const improved = acted.filter(item => item.outcomeResult === "IMPROVED").length;
    return { count: acted.length, improved, total };
}

function renderHomeSummary() {
    const box = document.getElementById("homeSummary");
    if (!box) return;
    if (!(appData.accounts || []).length) {
        box.innerHTML = "";
        return;
    }
    const series = getNetWorthSeries("6M");
    const proof = getAdviceProof();
    const tone = series.change >= 0 ? "opportunity" : "risk";
    const review = getReviewMonth();

    const proofCard = proof.count
        ? `<button type="button" class="card proof-card" onclick="openMonthlyReview()">
            <span class="proof-icon">${icon("circle-check")}</span>
            <span class="proof-text">
                <strong>${proof.total > 0 ? "Your advice is paying off" : "How your advice did"}</strong>
                <span>${proof.improved} of ${proof.count} moves helped · net worth ${formatSignedPesos(proof.total)} after them</span>
            </span>
            ${icon("chevron-right", "ico-sm")}
        </button>`
        : `<button type="button" class="card proof-card" onclick="openMonthlyReview()">
            <span class="proof-icon">${icon("calendar-check")}</span>
            <span class="proof-text">
                <strong>Your ${MONTH_NAMES_LONG[review.month]} review</strong>
                <span>What your money did, in one page</span>
            </span>
            ${icon("chevron-right", "ico-sm")}
        </button>`;

    box.innerHTML = `
        <button type="button" class="card trend-card" onclick="showTab('wealth')">
            <span class="trend-card-text">
                <span class="trend-card-label">Net worth</span>
                <span class="trend-card-value money">${formatCurrencyWhole(series.end)}</span>
                <span class="trend-card-change tone-${tone}">${icon(series.change >= 0 ? "arrow-up" : "arrow-down", "ico-sm")} ${formatCurrencyWhole(Math.abs(series.change))} ${escapeHtml(series.since)}</span>
            </span>
            <span class="trend-card-chart">${renderAreaChart(series.points.map(p => p.value), { width: 140, height: 56, tone })}</span>
        </button>
        ${proofCard}`;
}

// ---------- Monthly review ----------

// The month to review: last month for the first week of a month,
// else this month so far.
function getReviewMonth(today = new Date()) {
    if (today.getDate() <= 7) {
        const last = new Date(today.getFullYear(), today.getMonth() - 1, 1);
        return { year: last.getFullYear(), month: last.getMonth(), soFar: false };
    }
    return { year: today.getFullYear(), month: today.getMonth(), soFar: true };
}

function getTxBudgetType(tx) {
    return tx.budgetType || tx["Budget Type"] || "";
}

function getCategoryGroup(categoryName, budgetType) {
    const cat = (appData.categories || []).find(c =>
        c.categoryName === categoryName && (!budgetType || c.budgetType === budgetType));
    return cat && cat.group ? cat.group : "";
}

function sumBy(list, keyOf) {
    const out = {};
    list.forEach(tx => {
        const key = keyOf(tx) || "Other";
        out[key] = (out[key] || 0) + Number(tx.Amount || tx.amount || 0);
    });
    return out;
}

function getMonthTransactions(year, month, upToDay = null) {
    const start = new Date(year, month, 1).getTime();
    const end = upToDay
        ? new Date(year, month, upToDay + 1).getTime()
        : new Date(year, month + 1, 1).getTime();
    return (appData.transactions || []).filter(tx => {
        const t = premiumTxTime(tx);
        return t >= start && t < end;
    });
}

function getMonthlyReviewData(year, month, today = new Date()) {
    const monthEnd = new Date(year, month + 1, 0);
    const endDate = monthEnd > today ? today : monthEnd;
    const startNet = getNetWorthAt(new Date(year, month, 0));
    const endNet = getNetWorthAt(endDate);
    const change = Math.round((endNet - startNet) * 100) / 100;

    const txs = getMonthTransactions(year, month);
    const total = type => txs.filter(tx => getTxBudgetType(tx) === type)
        .reduce((sum, tx) => sum + Number(tx.Amount || tx.amount || 0), 0);
    const income = total("Income");
    const spent = total("Expense");
    const keptRate = income > 0 ? Math.round(((income - spent) / income) * 100) : null;

    // Spending by category against the same days last month.
    const dayCut = monthEnd > today ? today.getDate() : null;
    const lastTx = getMonthTransactions(year, month - 1 < 0 ? 11 : month - 1, dayCut)
        .filter(tx => month - 1 >= 0 || true);
    const prevYear = month === 0 ? year - 1 : year;
    const prevMonth = month === 0 ? 11 : month - 1;
    const lastMonthTx = getMonthTransactions(prevYear, prevMonth, dayCut);
    const byCatNow = sumBy(txs.filter(tx => getTxBudgetType(tx) === "Expense"), tx => tx.budgetPosition || tx["Budget Position"]);
    const byCatLast = sumBy(lastMonthTx.filter(tx => getTxBudgetType(tx) === "Expense"), tx => tx.budgetPosition || tx["Budget Position"]);
    const rises = Object.keys(byCatNow)
        .map(name => ({ name, now: byCatNow[name], last: byCatLast[name] || 0 }))
        .filter(row => row.last > 0 && row.now - row.last >= 1000 && row.now / row.last >= 1.15)
        .sort((a, b) => (b.now - b.last) - (a.now - a.last));
    void lastTx;

    // Advice answered this month, and what was measured.
    const inMonth = value => {
        const d = value ? new Date(value) : null;
        return d && d.getFullYear() === year && d.getMonth() === month;
    };
    const history = typeof getAdvisorMemoryHistory === "function" ? getAdvisorMemoryHistory() : [];
    const answered = history.filter(item => inMonth(item.statusDate) && item.status && item.status !== "PENDING");
    const done = answered.filter(item => item.status === "COMPLETED");
    const measured = history.filter(item => inMonth(item.measuredDate) && item.outcome);

    // Money moved into each goal's account this month.
    const goalMoves = (appData.goals || [])
        .filter(goal => goal.goalAccountId && goal.status !== "ARCHIVED")
        .map(goal => ({
            goal,
            amount: txs.filter(tx =>
                ["Savings", "Transfer", "Debt"].includes(getTxBudgetType(tx)) &&
                (tx.transferToAccountId || tx["Transfer To Account ID"]) === goal.goalAccountId)
                .reduce((sum, tx) => sum + Number(tx.Amount || tx.amount || 0), 0)
        }))
        .filter(row => row.amount > 0);

    return {
        year, month, soFar: monthEnd > today,
        startNet, endNet, change,
        income, spent, keptRate,
        rises, answered, done, measured, goalMoves
    };
}

function renderMonthlyReview(data) {
    const monthName = MONTH_NAMES_LONG[data.month];
    const up = data.change >= 0;
    const headline = up
        ? `You're <span class="tone-opportunity">${formatCurrencyWhole(data.change)} better off</span> than at the start of ${monthName}.`
        : `${monthName} took <span class="tone-attention">${formatCurrencyWhole(Math.abs(data.change))}</span> off your net worth. Here's where it went.`;

    const rows = [];
    data.measured.forEach(item => rows.push({
        icon: item.outcomeResult === "IMPROVED" ? "circle-check" : item.outcomeResult === "WORSENED" ? "triangle-alert" : "minus",
        tone: item.outcomeResult === "IMPROVED" ? "opportunity" : item.outcomeResult === "WORSENED" ? "attention" : "secondary",
        title: plainText(item.recommendation),
        sub: item.status === "COMPLETED" ? "You did this. Result measured." : "You skipped this. Result measured.",
        value: isFinite(Number(item.wealthImpact)) && item.wealthImpact !== "" ? `${formatSignedPesos(item.wealthImpact)}` : ""
    }));
    data.done.filter(item => !data.measured.includes(item)).forEach(item => rows.push({
        icon: "clock", tone: "info",
        title: plainText(item.recommendation),
        sub: "Done. The result is measured 30 days later.",
        value: "Measuring"
    }));
    data.goalMoves.forEach(({ goal, amount }) => {
        const target = Number(goal.target || 0);
        const current = typeof getGoalCurrent === "function" ? getGoalCurrent(goal) : Number(goal.current || 0);
        const pct = target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 0;
        rows.push({
            icon: "target", tone: "opportunity",
            title: `${goal.goal} ${pct}% funded`,
            sub: `${formatCurrencyWhole(amount)} added this month`,
            value: pct >= 100 ? "Done" : "On its way"
        });
    });
    data.rises.slice(0, 1).forEach(row => rows.push({
        icon: "triangle-alert", tone: "attention",
        title: `${row.name} up ${Math.round((row.now / row.last - 1) * 100)}%`,
        sub: `${formatCurrencyWhole(row.now)} vs ${formatCurrencyWhole(row.last)} by this point last month`,
        value: "Look at this"
    }));

    const followed = data.answered.length
        ? `You answered ${data.answered.length} piece${data.answered.length === 1 ? "" : "s"} of advice and did ${data.done.length}.`
        : "No advice answered this month yet.";

    return `<div class="review" id="monthlyReview">
        <div class="review-eyebrow">Your ${monthName} review${data.soFar ? " so far" : ""}</div>
        <h3 class="review-headline">${headline}</h3>
        <p class="review-sub">${followed} Here's what changed.</p>
        <div class="review-stats">
            <div class="review-stat"><span>Net worth</span><strong class="money tone-${up ? "opportunity" : "attention"}">${formatSignedPesos(data.change)}</strong></div>
            <div class="review-stat"><span>Kept</span><strong class="money">${data.keptRate === null ? "—" : `${data.keptRate}%`}</strong></div>
            <div class="review-stat"><span>Spent</span><strong class="money">${formatCurrencyWhole(data.spent)}</strong></div>
        </div>
        ${rows.length ? `<div class="review-list">${rows.map(row => `
            <div class="review-row">
                <span class="review-row-icon tone-${row.tone}">${icon(row.icon, "ico-sm")}</span>
                <span class="review-row-text"><strong>${escapeHtml(row.title)}</strong><span>${escapeHtml(row.sub)}</span></span>
                <span class="review-row-value">${escapeHtml(row.value)}</span>
            </div>`).join("")}</div>` : ""}
        <div class="review-actions">
            ${typeof openBalanceCheck === "function" ? `<button type="button" class="btn-secondary" onclick="closeDetailSheet(); openBalanceCheck()">${icon("calendar-check")} Check balances</button>` : ""}
            <button type="button" class="btn-primary" onclick="printMonthlyReview()">${icon("send")} Save as PDF</button>
        </div>
    </div>`;
}

function openMonthlyReview() {
    const { year, month } = getReviewMonth();
    const data = getMonthlyReviewData(year, month);
    openDetailSheet(`${MONTH_NAMES_LONG[month]} review`, renderMonthlyReview(data));
}

// Prints only the review (the phone's print dialog saves a PDF).
function printMonthlyReview() {
    document.body.classList.add("printing-review");
    const done = () => {
        document.body.classList.remove("printing-review");
        window.removeEventListener("afterprint", done);
    };
    window.addEventListener("afterprint", done);
    window.print();
    setTimeout(done, 1000);
}

function renderPlanReviewCard() {
    const box = document.getElementById("planReviewCard");
    if (!box) return;
    if (!(appData.transactions || []).length) {
        box.innerHTML = "";
        return;
    }
    const { year, month, soFar } = getReviewMonth();
    const data = getMonthlyReviewData(year, month);
    box.innerHTML = `<button type="button" class="card review-card" onclick="openMonthlyReview()">
        <span class="review-card-text">
            <span class="review-card-label">Your ${MONTH_NAMES_LONG[month]} review${soFar ? " so far" : ""}</span>
            <span class="review-card-value money tone-${data.change >= 0 ? "opportunity" : "attention"}">${formatSignedPesos(data.change)}</span>
            <span class="review-card-note">net worth this month · tap for the full page</span>
        </span>
        ${icon("chevron-right")}
    </button>`;
}

// ---------- Category look (Activity) ----------

// Each category group gets one colour (8 calm hues, light and
// dark versions in theme.css) and an icon.
const CATEGORY_GROUP_LOOK = {
    food: { icon: "shopping-cart", hue: 1 },
    transport: { icon: "car", hue: 2 },
    housing: { icon: "house", hue: 3 },
    utilities: { icon: "zap", hue: 5 },
    family: { icon: "users", hue: 4 },
    lifestyle: { icon: "tag", hue: 8 },
    health: { icon: "shield-check", hue: 6 },
    protection: { icon: "shield", hue: 6 },
    savings: { icon: "piggy-bank", hue: 7 },
    investments: { icon: "trending-up", hue: 7 },
    debt: { icon: "credit-card", hue: 8 },
    salary: { icon: "hand-coins", hue: 7 },
    windfall: { icon: "gem", hue: 7 },
    "side income": { icon: "hand-coins", hue: 7 },
    adjustments: { icon: "refresh-cw", hue: 0 }
};

const CATEGORY_WORD_LOOK = [
    [/grocer|market|supermarket|food|dining|coffee|restaurant|delivery/i, "food"],
    [/grab|taxi|fuel|gas|toll|parking|transport|car\b|commute/i, "transport"],
    [/rent|condo|house|home|mortgage/i, "housing"],
    [/electric|meralco|water|internet|mobile|phone|utility|utilities/i, "utilities"],
    [/family|parents|kids|school/i, "family"],
    [/health|pharmacy|doctor|medical|hmo/i, "health"],
    [/insurance/i, "protection"]
];

function getCategoryLook(tx) {
    const type = getTxBudgetType(tx);
    if (tx.recurringBillId || tx["Recurring Bill ID"]) {
        // A bill keeps its calendar icon, in its group's colour.
    }
    const name = String(tx.budgetPosition || tx["Budget Position"] || "");
    let group = getCategoryGroup(name, type).toLowerCase();
    if (!CATEGORY_GROUP_LOOK[group]) {
        const hit = CATEGORY_WORD_LOOK.find(([pattern]) => pattern.test(name));
        group = hit ? hit[1] : "";
    }
    if (type === "Income" && !CATEGORY_GROUP_LOOK[group]) group = "salary";
    if (type === "Savings" && !CATEGORY_GROUP_LOOK[group]) group = "savings";
    if (type === "Debt") group = "debt";
    if (type === "Transfer") return { icon: "arrow-left-right", hue: 0, group: "Moves" };
    const look = CATEGORY_GROUP_LOOK[group] || { icon: "receipt", hue: 0 };
    return { ...look, group: group ? group.replace(/\b\w/g, c => c.toUpperCase()) : "Other" };
}

// ---------- Activity: spent this month ----------

function renderActivitySummary(today = new Date()) {
    const box = document.getElementById("activitySummary");
    if (!box) return;
    let year = today.getFullYear();
    let month = today.getMonth();
    let spending = getMonthTransactions(year, month).filter(tx => getTxBudgetType(tx) === "Expense");
    let wholeMonth = false;
    if (!spending.length) {
        // Nothing spent yet this month (the 1st): last month, whole.
        const last = new Date(year, month - 1, 1);
        year = last.getFullYear();
        month = last.getMonth();
        spending = getMonthTransactions(year, month).filter(tx => getTxBudgetType(tx) === "Expense");
        wholeMonth = true;
    }
    const prevYear = month === 0 ? year - 1 : year;
    const prevMonth = month === 0 ? 11 : month - 1;
    const lastSameDays = getMonthTransactions(prevYear, prevMonth, wholeMonth ? null : today.getDate())
        .filter(tx => getTxBudgetType(tx) === "Expense")
        .reduce((sum, tx) => sum + Number(tx.Amount || tx.amount || 0), 0);

    if (!spending.length && !lastSameDays) {
        box.innerHTML = "";
        return;
    }

    const total = spending.reduce((sum, tx) => sum + Number(tx.Amount || tx.amount || 0), 0);
    const groups = {};
    spending.forEach(tx => {
        const look = getCategoryLook(tx);
        const key = look.group;
        if (!groups[key]) groups[key] = { name: key, hue: look.hue, amount: 0 };
        groups[key].amount += Number(tx.Amount || tx.amount || 0);
    });
    let rows = Object.values(groups).sort((a, b) => b.amount - a.amount);
    if (rows.length > 4) {
        const rest = rows.slice(4).reduce((sum, row) => sum + row.amount, 0);
        rows = rows.slice(0, 4).concat([{ name: "Other", hue: 0, amount: rest }]);
    }
    const diff = total - lastSameDays;
    const compare = lastSameDays > 0
        ? `<span class="spent-compare tone-${diff > 0 ? "attention" : "opportunity"}">${formatCurrencyWhole(Math.abs(diff))} ${diff > 0 ? "more" : "less"}</span>
           <span class="spent-compare-note">${wholeMonth ? `than in ${MONTH_NAMES_LONG[prevMonth]}` : "than by this day last month"}</span>`
        : "";

    box.innerHTML = `<div class="card spent-card">
        <div class="spent-top">
            <div>
                <div class="spent-label">Spent in ${MONTH_NAMES_LONG[month]}</div>
                <div class="spent-value money">${formatCurrencyWhole(total)}</div>
            </div>
            <div class="spent-side">${compare}</div>
        </div>
        ${total > 0 ? `<div class="spent-bar" aria-hidden="true">${rows.map(row =>
            `<i class="cat-bg-${row.hue}" style="width:${(row.amount / total * 100).toFixed(2)}%"></i>`).join("")}</div>
        <div class="spent-legend">${rows.map(row => `
            <span class="spent-legend-item"><i class="cat-bg-${row.hue}"></i>${escapeHtml(row.name)} <span class="money">${formatCurrencyWhole(row.amount)}</span></span>`).join("")}
        </div>` : ""}
    </div>`;
}

// ---------- Wealth: net worth hero ----------

let netWorthRange = "6M";

function setNetWorthRange(key) {
    netWorthRange = NET_WORTH_RANGES[key] ? key : "6M";
    if (typeof loadNetWorth === "function") loadNetWorth();
}

function renderNetWorthHero(netWorth, assets, liabilities) {
    const series = getNetWorthSeries(netWorthRange);
    const up = series.change >= 0;
    const tone = up ? "opportunity" : "risk";
    const pct = series.start !== 0 ? (series.change / Math.abs(series.start)) * 100 : null;
    return `<div class="networth-hero ${netWorth < 0 ? "negative" : "positive"}">
      <div class="networth-strip-top">
        <span class="networth-strip-label">${tapLabel("Net Worth", "netWorth")}</span>
        <span class="networth-strip-tools">
          <button type="button" class="balance-toggle" data-balance-toggle onclick="toggleBalances()" aria-pressed="false" aria-label="Hide balances">
            <span class="balance-toggle-icon">${icon("eye")}</span><span class="balance-toggle-label">Hide</span>
          </button>
        </span>
      </div>
      <div class="networth-strip-value">${formatCurrencyWhole(netWorth)}</div>
      <div class="networth-change">
        <span class="networth-change-pill tone-${tone}">${icon(up ? "arrow-up" : "arrow-down", "ico-sm")} ${formatCurrencyWhole(Math.abs(series.change))}${pct !== null && isFinite(pct) ? ` (${Math.abs(pct).toFixed(1)}%)` : ""}</span>
        <span class="networth-change-note">${escapeHtml(series.since)}</span>
      </div>
      <div class="networth-chart">${renderAreaChart(series.points.map(p => p.value), { width: 360, height: 110, tone })}</div>
      <div class="range-switch" role="group" aria-label="Time range">
        ${Object.entries(NET_WORTH_RANGES).map(([key, r]) =>
            `<button type="button" class="${key === netWorthRange ? "is-on" : ""}" aria-pressed="${key === netWorthRange}" onclick="setNetWorthRange('${key}')">${r.label}</button>`).join("")}
      </div>
      <div class="networth-details">
        <span>Assets <strong>${formatCurrencyWhole(assets)}</strong></span>
        <span>Owed <strong>${formatCurrencyWhole(liabilities)}</strong></span>
      </div>
    </div>`;
}

// ---------- Wealth: accounts grouped, with bank badges ----------

const BANK_BADGES = [
    [/\bbpi\b/i, "BPI", "#b11f24"],
    [/\bbdo\b/i, "BDO", "#0033a0"],
    [/g-?cash/i, "G", "#0a5cf5"],
    [/\bmaya\b|paymaya/i, "M", "#0a8f5b"],
    [/union\s?bank/i, "UB", "#f37021"],
    [/metrobank|mbtc/i, "MB", "#1f4e9c"],
    [/security\s?bank/i, "SB", "#15803d"],
    [/\bcimb\b/i, "CIMB", "#b5121b"],
    [/\brcbc\b/i, "RC", "#1d4ed8"],
    [/east\s?west/i, "EW", "#6d28d9"],
    [/china\s?bank/i, "CB", "#be123c"],
    [/\bpnb\b/i, "PNB", "#1e3a8a"],
    [/landbank/i, "LB", "#166534"],
    [/pag-?ibig|\bmp2\b/i, "MP2", "#1e3a8a"],
    [/\bsss\b/i, "SSS", "#1d4ed8"],
    [/\bcol\b|col financial/i, "COL", "#0f766e"],
    [/\btonik\b/i, "T", "#7c3aed"],
    [/gotyme/i, "GT", "#0e7490"],
    [/seabank|maribank/i, "Mari", "#ea580c"],
    [/gotrade/i, "GTr", "#0f766e"],
    [/\bhsbc\b/i, "HS", "#b91c1c"],
    [/\bciti/i, "C", "#1d4ed8"]
];

function getBankBadge(account) {
    const name = String(account.accountName || account.name || "");
    const hit = BANK_BADGES.find(([pattern]) => pattern.test(name));
    if (hit) return { text: hit[1], color: hit[2] };
    const words = name.replace(/[^A-Za-z0-9 ]/g, " ").trim().split(/\s+/).filter(Boolean);
    const text = words.length > 1 ? (words[0][0] + words[1][0]) : (words[0] || "?").slice(0, 2);
    return { text: text.toUpperCase(), color: "" };
}

// Badges are plain outlines in our own colours (no bank brand
// colours). A person can pick their own initials or line icon
// per account in Edit account (accountIcons.js).
function renderBankBadge(account) {
    const choice = typeof getAccountIconChoice === "function"
        ? getAccountIconChoice(account)
        : { kind: "auto" };
    const tone = choice.color && typeof getAccountIconColorStyle === "function"
        ? getAccountIconColorStyle(choice, account)
        : "";
    const toned = tone ? " bank-badge-toned" : "";
    if (choice.kind === "icon") {
        return `<span class="bank-badge bank-badge-plain bank-badge-icon${toned}"${tone} aria-hidden="true">${icon(choice.value)}</span>`;
    }
    if (choice.kind === "plain") {
        return `<span class="bank-badge bank-badge-plain bank-badge-icon${toned}"${tone} aria-hidden="true">${getAccountIcon(account)}</span>`;
    }
    // Cards and loans keep their bank's initials, with a small
    // card or house mark in the corner.
    const text = choice.kind === "initials" ? choice.value : getBankBadge(account).text;
    const tag = account.netWorthType === "Liability"
        ? `<span class="bank-badge-tag">${getAccountIcon(account)}</span>`
        : "";
    return `<span class="bank-badge bank-badge-plain${text.length > 3 ? " bank-badge-long" : ""}${toned}"${tone} aria-hidden="true">${escapeHtml(text)}${tag}</span>`;
}

function getAccountGroup(account) {
    if (account.netWorthType === "Liability") return "owed";
    const kind = String(account.type || account.assetClass || "").toLowerCase();
    if (/savings|invest|retire|fund|mp2|stock|bond|property|real estate/.test(kind) || account.protected === true) return "saved";
    return "cash";
}

const ACCOUNT_GROUPS = [
    { key: "cash", title: "Cash & bank" },
    { key: "saved", title: "Savings & investments" },
    { key: "owed", title: "Owed" }
];

// ---------- Wealth: when each goal finishes ----------

function getGoalFinish(goal, remaining, today = new Date()) {
    if (remaining <= 0) return { text: "Done", tone: "opportunity" };
    const plan = window.qaGoalFundingOptimizer;
    if (plan && plan.goal === goal.goal && plan.completable && plan.suggestedFunding >= remaining) {
        return { text: "Done today if you follow the advice", tone: "opportunity" };
    }
    const monthly = Number(goal.monthlyContribution || 0);
    if (monthly <= 0) return { text: "Add a monthly amount to see when", tone: "secondary" };
    const months = Math.ceil(remaining / monthly);
    if (months > 120) return { text: "More than 10 years at this pace", tone: "attention" };
    const done = new Date(today.getFullYear(), today.getMonth() + months, 1);
    return {
        text: `Done by ${MONTH_NAMES_SHORT[done.getMonth()]} ${done.getFullYear()} at ${formatCurrencyWhole(monthly)} a month`,
        tone: months > 60 ? "attention" : "secondary"
    };
}
