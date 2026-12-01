/**
 * ============================================================
 * HOW MONEY COMES IN (fixed paydays or irregular income)
 * ============================================================
 *
 * Two ways to be paid:
 *
 *   paydays    (the default) one or two fixed paydays a month,
 *              from Your money profile. Safe to Spend covers
 *              bills due before the next payday, and the payday
 *              steps show on payday.
 *
 *   irregular  money comes in at different times: freelance,
 *              commission, a business, tips. There is no next
 *              payday to count on, so:
 *                - Safe to Spend holds back every bill due in the
 *                  next 30 days, and is shown as an amount a week.
 *                - The steps show in any week money came in
 *                  ("Money in this week"), and each goal gets a
 *                  share of that money instead of a fixed
 *                  per-payday amount.
 *
 * The choice is kept per person in userSettings.js
 * ("incomePattern") and changed in Profile & Settings > Money
 * setup, or in setup's "You're paid" question.
 *
 * Weeks start on Monday. No Code.gs change: "money in" is read
 * from the Income activity already in the Sheet.
 *
 * ============================================================
 */

const INCOME_PATTERNS = ["paydays", "irregular"];
// How far ahead bills are held back when there's no next payday.
const IRREGULAR_COVER_DAYS = 30;

function getIncomePattern() {
    const saved = typeof readUserSetting === "function" ? readUserSetting("incomePattern", "paydays") : "paydays";
    return INCOME_PATTERNS.includes(saved) ? saved : "paydays";
}

function isIrregularIncome() {
    return getIncomePattern() === "irregular";
}

function setIncomePattern(pattern, options = {}) {
    const next = INCOME_PATTERNS.includes(pattern) ? pattern : "paydays";
    if (next === "paydays") removeUserSetting("incomePattern");
    else writeUserSetting("incomePattern", next);
    if (options.quiet) return;
    if (typeof renderSettings === "function") renderSettings();
    if (typeof refreshUI === "function") refreshUI();
    if (typeof showStatus === "function") {
        showStatus(next === "irregular"
            ? "Safe to Spend now covers 30 days of bills, and your steps start when money comes in."
            : "Back to fixed paydays.", "success");
    }
}

// Monday of the week a date falls in, at midnight.
function getWeekStart(date = new Date()) {
    const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const back = (day.getDay() + 6) % 7;
    day.setDate(day.getDate() - back);
    return day;
}

/**
 * The "pay cycle" when money comes in at different times. It has
 * the same fields as getCurrentPayCycle(), so every engine keeps
 * working:
 *   cycleStart   Monday of this week (bills paid since then count
 *                as paid; the week's steps are kept under it)
 *   nextPayday   30 days from today: bills due before it are
 *                held back from Safe to Spend
 *   nextWeek     next Monday, when the next week's steps start
 */
function getIrregularPayCycle(today = new Date()) {
    const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const cycleStart = getWeekStart(todayStart);
    const nextPayday = new Date(todayStart);
    nextPayday.setDate(nextPayday.getDate() + IRREGULAR_COVER_DAYS);
    const cycleEnd = new Date(nextPayday);
    cycleEnd.setDate(cycleEnd.getDate() - 1);
    const nextWeek = new Date(cycleStart);
    nextWeek.setDate(nextWeek.getDate() + 7);
    return {
        cycleStart,
        cycleEnd,
        nextPayday,
        nextWeek,
        daysRemaining: IRREGULAR_COVER_DAYS,
        irregular: true
    };
}

// Income recorded from Monday until now. Balance adjustments
// aren't money coming in, so they're left out.
function getMoneyInThisWeek(today = new Date()) {
    const start = getWeekStart(today);
    let total = 0;
    let count = 0;
    (appData.transactions || []).forEach(tx => {
        const type = String(tx["Budget Type"] || tx.budgetType || "");
        if (type !== "Income") return;
        const category = String(tx.budgetPosition || tx["Budget Position"] || tx.Category || "");
        if (category === "Balance adjustment") return;
        const date = typeof getActivityTime === "function"
            ? new Date(getActivityTime(tx))
            : new Date(tx.Date || tx.date);
        if (!(date >= start) || date > today) return;
        total += Number(tx.Amount || tx.amount || 0);
        count += 1;
    });
    return { total: Math.round(total * 100) / 100, count, weekStart: start };
}

// How much of a usual month this week's money is (0 to 1), from
// the take-home pay in Your money profile. Without one, a week is
// a quarter of a month.
function getMoneyInShare(moneyIn) {
    const profile = typeof getSavedProfile === "function" ? getSavedProfile() : null;
    const monthly = Number(profile && profile.takeHome) || 0;
    if (monthly <= 0) return 0.25;
    return Math.max(0, Math.min(1, Number(moneyIn || 0) / monthly));
}

// "until Dec 15" with paydays, "for the next 30 days" without.
function describeCycleEnd(cycle = getCurrentPayCycle()) {
    return cycle.irregular
        ? `for the next ${IRREGULAR_COVER_DAYS} days`
        : `until ${formatShortDate(cycle.nextPayday)}`;
}
