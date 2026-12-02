/**
 * ============================================================
 * CARD AND LOAN INTEREST RATES
 * ============================================================
 *
 * Each credit card or loan can carry its real interest rate,
 * entered a month ("3.5% a month", how Philippine banks quote
 * cards) or a year ("9% a year", how loans are quoted).
 *
 * Rates are kept on this device (localStorage), like the
 * profile, so no Sheet column or Code.gs change is needed. TEST
 * and PERSONAL data keep separate rates.
 *
 * Every engine that charges interest (Debt Reduction card, Ask
 * the advisor debt payoff, which debt to pay first) reads the
 * rate through getDebtRate(). When no rate is saved it falls
 * back to the typical rate in CONFIG.opportunity.debtReduction
 * and says so (estimated: true).
 *
 * ============================================================
 */

// Highest rate accepted: 10% a month or 120% a year. Anything
// above is almost certainly a typing slip (35 for 3.5).
const DEBT_RATE_LIMITS = { month: 10, year: 120 };

function getDebtRateMode() {
    return typeof getCurrentMode === "function" ? getCurrentMode() : "PERSONAL";
}

function readDebtRateStore() {
    return readUserSettingObject("debtRates", {});
}

function writeDebtRateStore(store) {
    writeUserSettingObject("debtRates", store);
}

// Turns what was typed into a clean rate, or null when blank.
// Throws a plain-language message when it can't be right.
function cleanDebtRate(value, per) {
    const text = String(value ?? "").replace(/[%\s,]/g, "");
    if (text === "") return null;
    const rate = Number(text);
    const unit = per === "year" ? "year" : "month";
    if (!Number.isFinite(rate) || rate < 0) {
        throw new Error("Enter the interest rate as a number, like 3.5");
    }
    if (rate > DEBT_RATE_LIMITS[unit]) {
        throw new Error(
            `That's over ${DEBT_RATE_LIMITS[unit]}% a ${unit}. Check the rate on your statement.`
        );
    }
    return { rate: Math.round(rate * 1000) / 1000, per: unit };
}

// The saved rate for one account, as entered: { rate, per } or null.
// The rate saved on this device wins; otherwise the rate kept on
// the account row in the Sheet (saved with the debt setup), so a
// new phone still knows it.
function getSavedDebtRate(accountId) {
    if (!accountId) return null;
    const saved = (readDebtRateStore()[getDebtRateMode()] || {})[accountId];
    if (saved && Number.isFinite(Number(saved.rate))) {
        return { rate: Number(saved.rate), per: saved.per === "year" ? "year" : "month" };
    }
    const account = (typeof appData !== "undefined" && appData && appData.accounts || [])
        .find(a => a.accountId === accountId);
    if (account && account.interestRate !== null && account.interestRate !== undefined &&
        account.interestRate !== "" && Number.isFinite(Number(account.interestRate)) && Number(account.interestRate) > 0) {
        return { rate: Number(account.interestRate), per: account.ratePer === "year" ? "year" : "month" };
    }
    return null;
}

// Saves (or clears, when rate is null) one account's rate.
function saveDebtRate(accountId, entry) {
    if (!accountId) return;
    const store = readDebtRateStore();
    const mode = getDebtRateMode();
    const rates = { ...(store[mode] || {}) };
    if (entry && Number.isFinite(Number(entry.rate))) {
        rates[accountId] = {
            rate: Number(entry.rate),
            per: entry.per === "year" ? "year" : "month",
            updatedAt: new Date().toISOString()
        };
    } else {
        delete rates[accountId];
    }
    store[mode] = rates;
    writeDebtRateStore(store);
}

function formatRateNumber(value) {
    return `${Math.round(Number(value || 0) * 100) / 100}%`;
}

function isCardAccount(account) {
    return String(
        account?.assetClass || account?.type || account?.accountType || ""
    ).toLowerCase().includes("credit");
}

// The monthly rate the engines charge on this debt.
//   monthlyRate: decimal per month (0.035)
//   estimated:   true when no real rate is saved
//   label:       "3.5% a month" in the way it was entered
function getDebtRate(account) {
    const policy = CONFIG.opportunity.debtReduction;
    const isCard = isCardAccount(account);
    const saved = getSavedDebtRate(account?.accountId);

    if (saved) {
        const monthlyRate = saved.per === "year" ? saved.rate / 100 / 12 : saved.rate / 100;
        return {
            monthlyRate,
            estimated: false,
            isCard,
            entered: saved,
            label: `${formatRateNumber(saved.rate)} a ${saved.per}`
        };
    }

    const monthlyRate = isCard ? policy.cardMonthlyRate : policy.loanMonthlyRate;
    return {
        monthlyRate,
        estimated: true,
        isCard,
        entered: null,
        label: isCard
            ? `${formatRateNumber(monthlyRate * 100)} a month`
            : `${formatRateNumber(monthlyRate * 1200)} a year`
    };
}

// One sentence on where the rate came from, for card fine print.
function describeDebtRate(account) {
    const info = getDebtRate(account);
    const name = account?.accountName || account?.name || (info.isCard ? "this card" : "this loan");
    if (!info.estimated) return `Uses your rate for ${name} of ${info.label}.`;
    return `Uses a typical ${info.isCard ? "card" : "loan"} rate of ${info.label}. ` +
        `Add ${name}'s real rate in Accounts for an exact figure.`;
}
