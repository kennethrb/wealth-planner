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
    assert.match(text(sb, "monthlyWealthActionPlan"), /10-Year Net Worth Impact: \+₱6,000,000\.00/);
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
