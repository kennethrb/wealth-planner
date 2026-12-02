// Headless test harness for the Wealth Planner advisor engines.
//
// Loads the same browser scripts index.html loads, in the same
// order, into a sandbox with a fake page, a fixed "today" and no
// network. Each scenario gets a fresh sandbox so nothing leaks
// between tests.
//
// Run: node --test tests/

// The app is used in the Philippines; dates and pay cycles are
// checked in Manila time whatever machine runs the tests.
process.env.TZ = "Asia/Manila";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");

// Script order copied from index.html (browser-only extras such
// as the QA panel are left out).
const SCRIPTS = [
    "api.js",
    "userSettings.js",
    "incomePattern.js",
    "protection.config.js",
    "cashflow.config.js",
    "advisor.config.js",
    "capitalAllocation.config.js",
    "windfall.config.js",
    "investment.config.js",
    "opportunity.config.js",
    "monthlyPlan.config.js",
    "config.js",
    "profile.js",
    "demoProfile.js",
    "icons.js",
    "utils.js",
    "formCheck.js",
    "moneyInput.js",
    "scrollLock.js",
    "appLock.js",
    "guideTerms.js",
    "featureGuide.js",
    "tabs.js",
    "backNav.js",
    "protectionEngine.js",
    "advisorContext.js",
    "wealthStateEngine.js",
    "recommendationRanking.js",
    "opportunityEngine.js",
    "opportunityCatalog.js",
    "debtRates.js",
    "opportunityDetectors.js",
    "opportunityRanking.js",
    "monthlyWealthPlanEngine.js",
    "intelligence.js",
    "debts.js",
    "advisorMemory.js",
    "askAdvisor.js",
    "accounts.js",
    "accountIcons.js",
    "goals.js",
    "transactions.js",
    "bills.js",
    "billWatch.js",
    "debtsUi.js",
    "dashboard.js",
    "opportunityCards.js",
    "premium.js", "quickEntry.js",
    "setup.js",
    "trust.js",
    "guideTour.js",
    "receiptImage.js",
    "receipt.js",
    "bankText.js",
    "shareReceipt.js",
    "statementImport.js",
    "balanceCheck.js",
    "paydayRitual.js",
    "qa-utils.js",
    "offline.js",
    "saving.js",
    "app.js"
];

function makeElement(id) {
    return {
        id,
        innerHTML: "",
        textContent: "",
        value: "",
        style: {},
        dataset: {},
        children: [],
        classList: {
            add() {}, remove() {}, toggle() {}, contains() { return false; }
        },
        addEventListener() {},
        removeEventListener() {},
        appendChild() {},
        querySelector() { return null; },
        querySelectorAll() { return []; },
        setAttribute() {},
        getAttribute() { return null; },
        focus() {},
        select() {},
        reset() {},
        getBoundingClientRect() { return { top: 0 }; },
        closest() { return null; }
    };
}

function makeFixedDate(nowIso) {
    const RealDate = Date;
    const fixed = new RealDate(nowIso).getTime();
    class FixedDate extends RealDate {
        constructor(...args) {
            if (args.length === 0) {
                super(fixed);
            } else {
                super(...args);
            }
        }
        static now() {
            return fixed;
        }
    }
    return FixedDate;
}

// Creates a sandbox. `today` is an ISO date-time; the sandbox
// runs in Manila time (set above).
function createSandbox({ today = "2026-11-20T10:00:00" } = {}) {
    const elements = {};
    const storage = {};
    const apiCalls = [];

    const document = {
        getElementById(id) {
            if (!elements[id]) elements[id] = makeElement(id);
            return elements[id];
        },
        querySelector() { return null; },
        querySelectorAll() { return []; },
        addEventListener() {},
        createElement(tag) { return makeElement(tag); },
        body: makeElement("body")
    };

    const quietConsole = {
        log() {}, info() {}, debug() {}, table() {},
        group() {}, groupCollapsed() {}, groupEnd() {},
        time() {}, timeEnd() {}, clear() {},
        warn: (...args) => sandboxWarnings.push(args.map(String).join(" ")),
        error: (...args) => sandboxErrors.push(args.map(String).join(" "))
    };
    const sandboxErrors = [];
    const sandboxWarnings = [];

    const context = {
        console: quietConsole,
        document,
        localStorage: {
            getItem: key => (key in storage ? storage[key] : null),
            setItem: (key, value) => { storage[key] = String(value); },
            removeItem: key => { delete storage[key]; }
        },
        // No network: every save "succeeds" without creating rows.
        fetch: async (url, options) => {
            apiCalls.push({ url, options });
            const body = JSON.stringify({ success: true, created: [], updated: [] });
            return {
                ok: true,
                text: async () => body,
                json: async () => JSON.parse(body)
            };
        },
        alert() {},
        confirm() { return true; },
        prompt() { return null; },
        setTimeout: (fn) => 0,
        clearTimeout() {},
        requestAnimationFrame() {},
        scrollTo() {},
        Intl,
        crypto: globalThis.crypto,
        TextEncoder,
        TextDecoder,
        btoa,
        atob,
        Uint8Array,
        URLSearchParams,
        Response,
        Promise,
        Math,
        JSON,
        Number,
        String,
        Array,
        Object,
        Boolean,
        Error,
        isNaN,
        parseFloat,
        parseInt,
        Infinity,
        NaN,
        Date: makeFixedDate(today)
    };
    context.window = context;
    context.self = context;
    context.globalThis = context;
    context.pageYOffset = 0;
    context.addEventListener = () => {};
    context.removeEventListener = () => {};

    vm.createContext(context);

    SCRIPTS.forEach(file => {
        let code = fs.readFileSync(path.join(ROOT, file), "utf8");
        if (file === "app.js") {
            // The page boots itself on load; the harness loads
            // scenario data instead.
            code = code.replace(/^initializeApp\(\);\s*$/m, "");
        }
        vm.runInContext(code, context, { filename: file });
    });

    function run(code) {
        return vm.runInContext(code, context);
    }

    return {
        context,
        elements,
        apiCalls,
        errors: sandboxErrors,
        warnings: sandboxWarnings,
        run,
        // Loads a scenario's data the way loadData() does.
        load(data) {
            context.__scenario = JSON.parse(JSON.stringify(data));
            run(`
                appData = Object.assign({
                    accounts: [], categories: [], goals: [],
                    transactions: [], recurringBills: [],
                    advisorMemory: [], monthlyPlans: []
                }, __scenario);
                recalculateAccountBalances();
            `);
        },
        setView(year, month) {
            context.__view = { year, month };
            run(`viewState.year = __view.year; viewState.month = __view.month;`);
        },
        // Runs every engine in the order the dashboard does
        // (refreshUI), one after another.
        async refresh() {
            await run(`(async () => {
                await loadNetWorth();
                await loadFinancialHealthAdvisor();
                await loadFundingOptimizationAdvisor();
                await loadAssetAllocationAdvisor();
                await loadWealthProjectionAccelerator();
                await loadNetWorthVelocity();
                await loadPurchaseEvaluator();
                await loadWealthSweep();
                await loadCashFlowCommandCenter();
                await loadGoalFundingOptimizer();
                await loadCapitalAllocationOptimizer();
                await loadAdvisorDashboard();
                await loadWealthOpportunityEngine();
                await loadMonthlyWealthActionPlan();
                await loadPayCycleCard();
                await loadSafeToSpendCard();
                await loadPaydayPlan();
                await loadBufferVsInvest();
            })()`);
        },
        get(expr) {
            return run(`(${expr})`);
        }
    };
}

module.exports = { createSandbox };
