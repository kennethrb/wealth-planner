// The three advice rules: one protection rule, savings rate from
// real savings, and wealth growth from income minus spending.

const test = require("node:test");
const assert = require("node:assert/strict");
const { createSandbox } = require("./harness");
const { SCENARIOS } = require("./scenarios");

async function open(name) {
    const sb = createSandbox();
    sb.load(SCENARIOS[name]());
    sb.setView(2026, "Nov");
    await sb.refresh();
    return sb;
}

const text = (sb, id) =>
    sb.elements[id].innerHTML.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

// ---------- One protection rule ----------

test("4 months of cash, bills covered: build the reserve, not Protection Mode", async () => {
    const sb = await open("fourMonthsCash");
    assert.equal(sb.get("getSafeToSpend().safeToSpend"), 260400);
    assert.notEqual(sb.get("getWealthState()"), "PROTECTION_GAP");
    assert.notEqual(sb.get("qaWealthBrief.advisorState"), "PROTECTION MODE");
    assert.equal(sb.get("qaWealthBrief.headline"), "Build Emergency Reserve");
    // Cash Flow card no longer says cash is insufficient.
    assert.doesNotMatch(text(sb, "cashFlowCommandCenter"), /Liquidity Protection Mode|insufficient/);
});

test("real protection gap still means Protection Mode", async () => {
    const sb = await open("protectionGap");
    assert.equal(sb.get("qaWealthBrief.advisorState"), "PROTECTION MODE");
    assert.equal(sb.get("qaWealthBrief.headline"), "Increase Protection Reserve");
    assert.match(text(sb, "cashFlowCommandCenter"), /Liquidity Protection Mode/);
});

test("advisor and Safe-To-Spend use the same protection gap", async () => {
    for (const name of Object.keys(SCENARIOS)) {
        const sb = await open(name);
        const context = sb.get("getAdvisorContext().obligations.protectionGap");
        const layer = sb.get("getUnifiedProtectionStatus(appData.accounts, appData.recurringBills, appData.goals, []).protectionGap");
        assert.equal(context, layer, name);
    }
});

// ---------- Savings rate ----------

test("saving half your income is not a savings gap", async () => {
    // Income 100,000, spending 35,000, loan 15,000: kept 50%.
    const sb = await open("idleCash");
    assert.equal(sb.get("qaFinancialHealthAdvisor.savingsRate"), 50);
    assert.ok(!sb.get("getRankedRecommendations().map(r => r.id)").includes("IMPROVE_SAVINGS_RATE"));
    assert.notEqual(sb.get("qaWealthBrief.headline"), "Increase Savings Rate");
});

test("spending more than you earn is a savings gap", async () => {
    // Income 50,000, spending 90,000.
    const sb = await open("overspending");
    assert.ok(sb.get("qaFinancialHealthAdvisor.savingsRate") < 0);
    assert.ok(sb.get("getRankedRecommendations().map(r => r.id)").includes("IMPROVE_SAVINGS_RATE"));
});

test("no income recorded yet this month: no savings verdict", async () => {
    const sb = await open("beforePayday");
    assert.equal(sb.get("qaFinancialHealthAdvisor.savingsRate"), null);
    assert.ok(!sb.get("getRankedRecommendations().map(r => r.id)").includes("IMPROVE_SAVINGS_RATE"));
});

test("savings gap impact is the gap to target, not total surplus", async () => {
    const sb = await open("overspending");
    // Target 20% of 50,000 = 10,000; kept -40,000; gap 50,000 a
    // month, over 10 years 6,000,000.
    assert.match(text(sb, "monthlyWealthActionPlan"), /10-Year Net Worth Impact: \+₱6,000,000(?![\d.,])/);
});

// ---------- Wealth growth ----------

test("wealth growth is income minus spending", async () => {
    const sb = await open("idleCash");
    // 100,000 income - 35,000 expenses (the loan payment doesn't
    // change net worth).
    assert.equal(sb.get("qaVelocity.monthlyVelocity"), 65000);
    assert.equal(sb.get("qaVelocity.evidence[0].type"), "WEALTH_GROWING");
});

test("overspending month shows wealth shrinking", async () => {
    const sb = await open("overspending");
    assert.equal(sb.get("qaVelocity.monthlyVelocity"), -40000);
    assert.equal(sb.get("qaVelocity.evidence[0].type"), "GROWTH_STALLED");
});

// ---------- Owner-like data (from the live console log) ----------

test("owner-like data: bills covered, so no shortfall alarms or Protection Mode", async () => {
    const sb = await open("ownerLike");
    // Cash 24,955.22 covers the 4,500 bill due before payday.
    assert.equal(sb.get("getTotalLiquidAssets(appData.accounts)"), 24955.22);
    assert.equal(sb.get("getSafeToSpend().safeToSpend"), 16276.05);
    assert.equal(sb.get("qaWealthBrief.headline"), "Build Emergency Reserve");
    assert.notEqual(sb.get("qaWealthBrief.advisorState"), "PROTECTION MODE");
    assert.notEqual(sb.get("qaActionPlan.topPriority"), "Resolve Immediate Cash Flow Shortfall");
    assert.doesNotMatch(text(sb, "cashFlowCommandCenter"), /Liquidity Protection Mode/);
    assert.equal(sb.get("qaWealthBrief.warnings.length"), 0);
});

test("owner-like data: protected savings count toward the 6-month reserve", async () => {
    const sb = await open("ownerLike");
    const position = sb.get("getCapitalPosition()");
    assert.equal(position.protectedReserve, 100000.34);
    assert.ok(position.bufferShortfall > 0);
});

test("owner-like data: wealth growth is income minus expenses", async () => {
    const sb = await open("ownerLike");
    // 140,834.78 - 68,976.45
    assert.equal(sb.get("qaVelocity.monthlyVelocity"), 71858.33);
});

test("balances are rounded to centavos", async () => {
    const sb = await open("ownerLike");
    sb.load(Object.assign(SCENARIOS.ownerLike(), {
        transactions: [0.1, 0.2, 0.3].map((amount, i) => ({
            transactionId: `F${i}`, Date: "2026-11-16T00:00:00.000Z", Amount: amount,
            budgetType: "Debt", accountId: "ACC_CHK", transferToAccountId: "ACC_HL"
        }))
    }));
    assert.equal(sb.get("appData.accounts.find(a => a.accountId === 'ACC_HL').currentBalance"), 639436.93);
});

test("evidence engines run once per data load, not on every advisor call", async () => {
    const sb = createSandbox();
    sb.load(SCENARIOS.ownerLike());
    sb.setView(2026, "Nov");
    sb.run("window.__runs = 0; const __orig = loadBufferVsInvest; loadBufferVsInvest = function () { window.__runs++; return __orig.apply(this, arguments); };");
    await sb.refresh();
    // The dashboard calls it directly twice (its own card and the
    // action plan); the advisor reuses that work.
    assert.ok(sb.get("window.__runs") <= 4, `ran ${sb.get("window.__runs")} times`);
});

test("a bill paid from a set-aside account doesn't use everyday cash", async () => {
    // Housing loan (16,395.83) due before payday, paid from RCBC,
    // the protected account kept for loan payments (12,000.34).
    const data = SCENARIOS.ownerLike();
    const loan = data.recurringBills.find(b => b.billId === "BILL_HL");
    loan.dueDay = 5;
    loan.accountId = "ACC_RCBC";
    data.transactions = data.transactions.filter(t => t.Details !== "Housing Loan");
    const sb = createSandbox();
    sb.load(data);
    sb.setView(2026, "Nov");
    await sb.refresh();
    const tier1 = sb.get("getTier1Protection()");
    assert.equal(tier1.totalDue, 20895.83);
    assert.equal(tier1.coveredBySetAside, 12000.34);
    // Internet 4,500 + the 4,395.49 RCBC can't cover.
    assert.equal(Math.round(tier1.requiredAmount * 100) / 100, 8895.49);
});

test("the same bill paid from everyday cash still counts in full", async () => {
    const data = SCENARIOS.ownerLike();
    const loan = data.recurringBills.find(b => b.billId === "BILL_HL");
    loan.dueDay = 5;
    data.transactions = data.transactions.filter(t => t.Details !== "Housing Loan");
    const sb = createSandbox();
    sb.load(data);
    sb.setView(2026, "Nov");
    await sb.refresh();
    assert.equal(sb.get("getTier1Protection().requiredAmount"), 20895.83);
});
