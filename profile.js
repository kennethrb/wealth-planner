/**
 * ============================================================
 * YOUR MONEY PROFILE (personalization)
 * ============================================================
 *
 * The answers from first-run setup (setup.js) that tailor the
 * advisor, instead of one fixed rule for everyone:
 *
 *   Safety cushion   months of expenses to keep in reserve.
 *                    Suggested from how steady income is plus
 *                    people who rely on you; can be overridden.
 *   Assumed return   from comfort with ups and downs:
 *                    Cautious 4%, Balanced 6%, Growth 8%.
 *   Spare cash split from the ranking of loans / goals /
 *                    investing: 1st 50%, 2nd 30%, 3rd 20%.
 *   Paydays          one or two days a month.
 *   Account jobs     everyday, emergency fund, set aside,
 *                    investing, card or loan. A set-aside
 *                    account (e.g. car-loan money) is protected
 *                    but does not count toward the cushion.
 *
 * The profile is saved on this device only (localStorage), like
 * the theme. With no profile saved, every number stays at the
 * defaults in the *.config.js files, so nothing changes until
 * the person fills it in.
 *
 * Loaded right after config.js: applyProfileToConfig() writes the
 * tailored values into CONFIG, so every engine and card reads
 * them without knowing a profile exists.
 *
 * ============================================================
 */

const PROFILE_STORAGE_KEY = "wpProfile";
const PROFILE_VERSION = 1;

// The defaults from the config files, kept so a cleared profile
// can put them back.
const PROFILE_DEFAULTS = {
    emergencyFundMonths: CONFIG.protection.emergencyFundMonths,
    paydayDay: CONFIG.protection.payCycle.paydayDay,
    annualReturn: CONFIG.investmentsDomain.wealthProjection.annualReturn,
    sweepReturn: CONFIG.investmentsDomain.wealthSweep.projectedReturn,
    spareCashSplit: { ...CONFIG.capitalAllocationDomain.spareCashSplit }
};

const RISK_LEVELS = {
    cautious: { label: "Cautious", note: "Protect what I have", annualReturn: 0.04 },
    balanced: { label: "Balanced", note: "Some swings are fine", annualReturn: 0.06 },
    growth: { label: "Growth", note: "Long term, I can wait", annualReturn: 0.08 }
};

const INCOME_STABILITY = {
    fixed: { label: "Fixed salary", reserveMonths: 3, reason: "your salary is fixed" },
    some: { label: "Varies a little", reserveMonths: 6, reason: "your income varies a little" },
    variable: { label: "Varies a lot", reserveMonths: 9, reason: "your income varies a lot" }
};

// What can be ranked after the safety cushion, and the
// spareCashSplit weight each one controls.
const PRIORITY_ITEMS = {
    debt: { label: "Pay off loans early", splitKey: "debtReduction", short: "Loans" },
    goals: { label: "Save for my goals", splitKey: "goals", short: "Goals" },
    invest: { label: "Grow investments", splitKey: "investments", short: "Investing" }
};
const PRIORITY_WEIGHTS = [0.5, 0.3, 0.2];
const DEFAULT_PRIORITIES = ["goals", "debt", "invest"];

const ACCOUNT_ROLES = {
    everyday: { label: "Everyday", long: "Everyday spending", iconName: "wallet", tone: "" },
    emergency: { label: "Emergency fund", long: "Emergency fund · protected", iconName: "shield-check", tone: "opportunity" },
    setaside: { label: "Set aside", long: "Set aside · protected", iconName: "lock", tone: "attention" },
    investing: { label: "Investing", long: "Investing", iconName: "trending-up", tone: "info" },
    debt: { label: "Card or loan", long: "Card or loan", iconName: "credit-card", tone: "" }
};

const MAX_RESERVE_MONTHS = 12;
const MAX_DEPENDENT_MONTHS = 3;

// ---------- Rules ----------

function suggestReserveMonths(stability, dependents) {
    const base = (INCOME_STABILITY[stability] || INCOME_STABILITY.some).reserveMonths;
    const extra = Math.min(MAX_DEPENDENT_MONTHS, Math.max(0, Math.floor(Number(dependents) || 0)));
    return Math.min(MAX_RESERVE_MONTHS, base + extra);
}

function getReserveReason(stability, dependents) {
    const parts = [(INCOME_STABILITY[stability] || INCOME_STABILITY.some).reason];
    const count = Math.max(0, Math.floor(Number(dependents) || 0));
    if (count > 0) parts.push(`${count} ${count === 1 ? "person relies" : "people rely"} on you`);
    return parts.join(" and ");
}

function normalizePriorities(list) {
    const valid = (Array.isArray(list) ? list : []).filter(key => PRIORITY_ITEMS[key]);
    const unique = [...new Set(valid)];
    DEFAULT_PRIORITIES.forEach(key => { if (!unique.includes(key)) unique.push(key); });
    return unique.slice(0, 3);
}

function splitFromPriorities(priorities) {
    const split = { goals: 0, debtReduction: 0, investments: 0 };
    normalizePriorities(priorities).forEach((key, index) => {
        split[PRIORITY_ITEMS[key].splitKey] = PRIORITY_WEIGHTS[index];
    });
    return split;
}

function normalizePaydays(days) {
    const list = (Array.isArray(days) ? days : [days])
        .map(day => Math.floor(Number(day)))
        .filter(day => day >= 1 && day <= 31);
    return [...new Set(list)].sort((a, b) => a - b).slice(0, 2);
}

// The tailored numbers for a profile, with the reason for each.
// A null profile gives the config defaults.
function getProfileTargets(profile) {
    if (!profile) {
        return {
            personalized: false,
            reserveMonths: PROFILE_DEFAULTS.emergencyFundMonths,
            reserveSuggested: PROFILE_DEFAULTS.emergencyFundMonths,
            reserveReason: "",
            annualReturn: PROFILE_DEFAULTS.annualReturn,
            riskLabel: "",
            split: { ...PROFILE_DEFAULTS.spareCashSplit },
            priorities: [...DEFAULT_PRIORITIES],
            paydays: [PROFILE_DEFAULTS.paydayDay]
        };
    }
    const stability = INCOME_STABILITY[profile.stability] ? profile.stability : "some";
    const risk = RISK_LEVELS[profile.risk] ? profile.risk : "balanced";
    const suggested = suggestReserveMonths(stability, profile.dependents);
    const chosen = Math.floor(Number(profile.reserveMonths));
    const reserveMonths = chosen >= 1 && chosen <= MAX_RESERVE_MONTHS ? chosen : suggested;
    const priorities = normalizePriorities(profile.priorities);
    const paydays = normalizePaydays(profile.paydays);
    return {
        personalized: true,
        reserveMonths,
        reserveSuggested: suggested,
        reserveReason: getReserveReason(stability, profile.dependents),
        annualReturn: RISK_LEVELS[risk].annualReturn,
        riskLabel: RISK_LEVELS[risk].label,
        split: splitFromPriorities(priorities),
        priorities,
        paydays: paydays.length ? paydays : [PROFILE_DEFAULTS.paydayDay]
    };
}

// Writes a profile's numbers into CONFIG (or the defaults back).
function applyProfileToConfig(profile) {
    const targets = getProfileTargets(profile);
    CONFIG.protection.emergencyFundMonths = targets.reserveMonths;
    CONFIG.protection.payCycle.paydayDay = targets.paydays[0];
    CONFIG.protection.payCycle.paydays = [...targets.paydays];
    CONFIG.investmentsDomain.wealthProjection.annualReturn =
        profile ? targets.annualReturn : PROFILE_DEFAULTS.annualReturn;
    CONFIG.investmentsDomain.wealthSweep.projectedReturn =
        profile ? targets.annualReturn : PROFILE_DEFAULTS.sweepReturn;
    CONFIG.capitalAllocationDomain.spareCashSplit = { ...targets.split };
    return targets;
}

// ---------- Storage (this device only) ----------

function getSavedProfile() {
    try {
        const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
        if (!raw) return null;
        const profile = JSON.parse(raw);
        return profile && typeof profile === "object" ? profile : null;
    } catch (error) {
        return null;
    }
}

function hasSavedProfile() {
    return !!getSavedProfile();
}

function saveProfile(profile) {
    const clean = { ...profile, version: PROFILE_VERSION, updatedAt: new Date().toISOString() };
    try {
        localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(clean));
    } catch (error) {
        // Private window or blocked storage: it lasts until reload.
    }
    applyProfileToConfig(clean);
    return clean;
}

function clearProfile() {
    try {
        localStorage.removeItem(PROFILE_STORAGE_KEY);
    } catch (error) { /* nothing to clear */ }
    applyProfileToConfig(null);
}

// ---------- Account jobs ----------

// The role saved for an account, or the one its sheet fields
// imply (protected cash counts as an emergency fund, as before).
function getAccountRole(account, profile = getSavedProfile()) {
    if (!account) return "everyday";
    if (account.netWorthType === "Liability") return "debt";
    const saved = profile && profile.accountRoles && profile.accountRoles[account.accountId];
    const type = String(account.assetClass || account.type || "").toLowerCase();
    const liquid = ["cash", "checking", "savings"].includes(type);
    if (!liquid) return "investing";
    if (saved && saved.role && ["everyday", "emergency", "setaside"].includes(saved.role)) {
        return saved.role;
    }
    return account.protected ? "emergency" : "everyday";
}

// What a set-aside account is for ("Car loan payments").
function getAccountSetAsideFor(account, profile = getSavedProfile()) {
    const saved = profile && profile.accountRoles && account && profile.accountRoles[account.accountId];
    return (saved && saved.setAsideFor) || "";
}

// Protected money that counts toward the safety cushion. Money
// set aside for something else (a loan, a bill) does not.
function countsTowardReserve(account) {
    return !!account && !!account.protected && getAccountRole(account) !== "setaside";
}

applyProfileToConfig(getSavedProfile());
