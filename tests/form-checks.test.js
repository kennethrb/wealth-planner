// Form checks (formCheck.js): nothing saves with a missing or
// wrong field, and money can't leave an account that doesn't
// have it. The advisor's "Add ₱X now" opens the form with the
// shortfall already shown and an offer to move what's there.
//
// Run: node --test tests/*.test.js

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { createSandbox } = require("./harness");

const ROOT = path.join(__dirname, "..");

function household() {
    return {
        accounts: [
            { accountId: "BPI", accountName: "BPI Payroll", netWorthType: "Asset", type: "Checking", assetClass: "Checking", openingBalance: 20000, active: true },
            { accountId: "GC", accountName: "GCash", netWorthType: "Asset", type: "Cash", assetClass: "Cash", openingBalance: 2500, minimumBalance: 0, active: true },
            { accountId: "MIN", accountName: "Metro Savings", netWorthType: "Asset", type: "Savings", assetClass: "Savings", openingBalance: 12000, minimumBalance: 10000, active: true },
            { accountId: "EF", accountName: "Emergency Fund", netWorthType: "Asset", type: "Savings", assetClass: "Savings", openingBalance: 5000, protected: true, active: true },
            { accountId: "IDX", accountName: "Index Fund", netWorthType: "Asset", type: "Investment", assetClass: "Investment", openingBalance: 900000, active: true },
            { accountId: "CC", accountName: "Visa", netWorthType: "Liability", type: "Credit Card", assetClass: "Credit Card", openingBalance: 3000, active: true }
        ],
        categories: [{ categoryId: "C1", budgetType: "Expense", categoryName: "Groceries" }],
        transactions: [
            { transactionId: "T1", Date: "2026-11-10T16:00:00.000Z", Amount: 1500, Account: "BPI Payroll", accountId: "BPI", "Account ID": "BPI", budgetType: "Expense", "Budget Type": "Expense", budgetPosition: "Groceries" }
        ]
    };
}

function open() {
    const sb = createSandbox({ today: "2026-12-01T10:00:00" });
    sb.load(household());
    return sb;
}

test("available money: balance less the minimum; none for cards and loans", () => {
    const sb = open();
    assert.equal(sb.get('getAvailableToMove("BPI").available'), 18500);
    assert.equal(sb.get('getAvailableToMove("MIN").available'), 2000);
    assert.equal(sb.get('getAvailableToMove("CC")'), null);
    // Editing an activity puts its old amount back first.
    assert.equal(sb.get('getAvailableToMove("BPI", { ignoreTransactionId: "T1" }).available'), 20000);
});

test("a move bigger than the account is short; what's there is not", () => {
    const sb = open();
    const short = sb.get('getShortfall("GC", 64584.15)');
    assert.equal(short.available, 2500);
    assert.equal(short.short, 62084.15);
    assert.equal(sb.get('getShortfall("GC", 2500)'), null);
    assert.equal(sb.get('getShortfall("CC", 99999)'), null);
});

test("another everyday account that covers it is offered, never a protected or investment one", () => {
    const sb = open();
    assert.equal(sb.get('findAccountThatCovers(15000, { exclude: ["GC", "EF"] }).account.accountId'), "BPI");
    assert.equal(sb.get('findAccountThatCovers(50000, { exclude: ["GC"] })'), null);
});

function fillTx(sb, values) {
    for (const [id, value] of Object.entries(values)) sb.elements[id] = Object.assign(sb.run(`document.getElementById("${id}")`), { value });
}

test("Save Activity: a savings move bigger than the account saves nothing", async () => {
    const sb = open();
    fillTx(sb, { txDate: "2026-12-01", txAmount: "64584.15", txDetails: "Emergency fund top-up", txAccount: "GC", txBudgetType: "Savings", txBudgetPosition: "Emergency Fund", txToAccount: "EF" });
    assert.equal(sb.get("validateTransactionForm()"), false);
    const before = sb.apiCalls.length;
    await sb.run("addTransaction()");
    assert.equal(sb.apiCalls.length, before, "no call to the Sheet");
    // The offer: move everything that's there.
    sb.run("useAllAvailableInTx()");
    assert.equal(sb.elements.txAmount.value, "2500.00");
    assert.equal(sb.get("validateTransactionForm()"), true);
});

test("Save Activity: an expense bigger than the balance only warns", () => {
    const sb = open();
    fillTx(sb, { txDate: "2026-12-01", txAmount: "3000", txAccount: "GC", txBudgetType: "Expense", txBudgetPosition: "Groceries", txToAccount: "" });
    assert.ok(sb.get("getTxShortfall()"), "the warning shows");
    assert.equal(sb.get("validateTransactionForm()"), true);
});

test("Save Activity: required fields, positive amount, real date, different to-account", () => {
    const sb = open();
    const base = { txDate: "2026-12-01", txAmount: "100", txAccount: "BPI", txBudgetType: "Transfer", txBudgetPosition: "", txToAccount: "GC" };
    fillTx(sb, base);
    assert.equal(sb.get("validateTransactionForm()"), true);
    for (const bad of [{ txAmount: "" }, { txAmount: "0" }, { txAmount: "-5" }, { txAmount: "abc" }, { txDate: "" }, { txDate: "2026-02-30" }, { txAccount: "" }, { txToAccount: "" }, { txToAccount: "BPI" }]) {
        fillTx(sb, { ...base, ...bad });
        assert.equal(sb.get("validateTransactionForm()"), false, JSON.stringify(bad));
    }
    fillTx(sb, { ...base, txBudgetType: "Expense", txBudgetPosition: "", txToAccount: "" });
    assert.equal(sb.get("validateTransactionForm()"), false, "an expense needs a category");
});

test("payday steps: a move its account can't cover opens the form instead of saving", () => {
    const sb = open();
    const items = JSON.stringify([
        { id: "a", kind: "move", budgetType: "Savings", fromAccountId: "BPI", amount: 15000 },
        { id: "b", kind: "move", budgetType: "Transfer", fromAccountId: "BPI", amount: 5000 }
    ]);
    // 15,000 + 5,000 from an account with 18,500.
    assert.equal(sb.get(`findUncoveredMove(${items}).id`), "b");
    assert.equal(sb.get(`findUncoveredMove(${items}.slice(0, 1))`), null);
    const src = fs.readFileSync(path.join(ROOT, "paydayRitual.js"), "utf8");
    assert.match(src, /findUncoveredMove\(items\)[\s\S]{0,120}paydayRitualChange\(uncovered\.id\)/);
});

test("value tests", () => {
    const sb = open();
    assert.equal(sb.get('isPositiveAmount("1,250.50")'), true);
    assert.equal(sb.get('isPositiveAmount("0")'), false);
    assert.equal(sb.get('isZeroOrMore("")'), true);
    assert.equal(sb.get('isZeroOrMore("-1")'), false);
    assert.equal(sb.get('isRealDate("2026-12-01")'), true);
    assert.equal(sb.get('isRealDate("2026-13-01")'), false);
    assert.equal(sb.get('isRealDate("1999-12-31")'), false);
    assert.equal(sb.get('isRealDate("2029-01-01")'), false, "more than a year ahead is a typo");
});

test("every form checks before it saves", () => {
    const read = file => fs.readFileSync(path.join(ROOT, file), "utf8");
    assert.match(read("transactions.js"), /validateTransactionForm\(\)/);
    assert.match(read("accounts.js"), /checkFields\(\[[\s\S]*accountName[\s\S]*openingBalance[\s\S]*minimumBalance/);
    assert.match(read("goals.js"), /checkFields\(\[[\s\S]*goalTarget[\s\S]*goalAccountId/);
    assert.match(read("bills.js"), /checkFields\(\[[\s\S]*billAmount[\s\S]*billDueDay[\s\S]*billAccount/);
    assert.match(read("transactions.js"), /checkFields\(\[[\s\S]*modalCategoryName/);
    assert.match(read("balanceCheck.js"), /checkFields\(/);
    assert.match(read("setup.js"), /setupBillDue/);
    assert.match(read("utils.js"), /Type something first\./);
});

// ---------- The advisor's reserve button respects protection ----------

test("reserve button: only money the protection layer doesn't need, never the full gap", async () => {
    const { SCENARIOS } = require("./scenarios");
    const sb = createSandbox();
    sb.load(SCENARIOS.ownerLike());
    sb.setView(2026, "Nov");
    await sb.refresh();
    const plan = sb.get("getReserveTopUpPlan()");
    assert.ok(plan.gap > 100000, "a big gap");
    // Never more than half of Safe to Spend, or what's left after usual spending.
    assert.ok(plan.amount <= plan.safeToSpend / 2);
    assert.ok(plan.amount <= plan.free);
    assert.ok(plan.amount < plan.gap);
    assert.equal(plan.amount % 100, 0);
    const action = sb.get('getAdviceAction("Build Emergency Reserve")');
    if (plan.canAddNow) {
        assert.equal(action.kind, "move");
        assert.equal(action.amount, plan.amount);
    } else {
        assert.equal(action.kind, "wait");
        assert.match(action.label, /^Nothing spare this time\. (Next payday|When money comes in)/);
        // No button that can't be used.
        assert.doesNotMatch(sb.get('renderAdviceActionButton(null, "Build Emergency Reserve")'), /<button/);
    }
});

test("money boxes: ₱88,000.00 on screen, the plain number to the app", () => {
    const sb = open();
    assert.equal(sb.get('formatMoneyText("88000", { finish: true, symbol: "₱" })'), "₱88,000.00");
    assert.equal(sb.get('formatMoneyText("1234567.8", { symbol: "₱" })'), "₱1,234,567.8");
    assert.equal(sb.get('formatMoneyText("", { finish: true })'), "");
    assert.equal(sb.get('cleanMoneyText("₱88,000.509")'), "88000.50");
    assert.equal(sb.get('cleanMoneyText("abc")'), "");
    assert.equal(sb.get('getMoneySymbol()'), "₱");
});

test("Edit Category finds Save by what it does, never the header's X", () => {
    const src = fs.readFileSync(path.join(ROOT, "transactions.js"), "utf8");
    assert.doesNotMatch(src, /#categoryModal button\[type='button'\]/);
    assert.match(src, /#categoryModal button\[onclick=\\"saveCategoryFromModal\(\)\\"\]/);
});
