// Goal progress: a goal linked to a loan or card is a payoff
// goal (progress = target minus what is still owed). Savings
// goals and Tracked goals work exactly as before.
//
// Run: node --test tests/

const test = require("node:test");
const assert = require("node:assert/strict");
const { createSandbox } = require("./harness");
const { SCENARIOS, account, goal } = require("./scenarios");
const { buildDemoAppData } = require("./demo-loader");

const text = (sb, id) =>
    sb.elements[id].innerHTML.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

// The person's own case: House down payment, target 787,000,
// linked to Housing Loan with 639,437.53 still owed.
function houseLoan(extraGoals = []) {
    return {
        accounts: [
            account("ACC_CHK", "Checking", "Checking", "Asset", 60000),
            account("ACC_SAV", "Travel Fund", "Savings", "Asset", 40000),
            account("ACC_HOUSE", "Housing Loan", "Housing Loan", "Liability", 639437.53)
        ],
        recurringBills: [],
        transactions: [],
        goals: [
            goal("G_HOUSE", "House down payment", 787000, 0, {
                goalMode: "PROTECTED",
                goalAccountId: "ACC_HOUSE",
                protectionRole: "COMMITTED",
                monthlyContribution: 10000
            }),
            ...extraGoals
        ]
    };
}

async function open(data) {
    const sb = createSandbox();
    sb.load(data);
    sb.setView(2026, "Nov");
    await sb.refresh();
    return sb;
}

// The rule before this change, used to prove nothing else moved.
const OLD_RULE = `goal => {
    const mode = String(goal.goalMode || "VIRTUAL").toUpperCase();
    if (mode === "PROTECTED" && goal.goalAccountId) {
        const acc = (appData.accounts || []).find(a => a.accountId === goal.goalAccountId);
        if (acc) return Number(acc.currentBalance || 0);
    }
    return Number(goal.current || 0);
}`;

test("goal linked to a loan: remaining is what is still owed", async () => {
    const sb = await open(houseLoan());
    const g = "appData.goals[0]";
    assert.equal(sb.get(`Math.round(getGoalCurrent(${g}) * 100) / 100`), 147562.47);
    assert.equal(sb.get(`isGoalLinkedToDebt(${g})`), true);
    assert.equal(sb.get(`getGoalLifecycleState(${g})`), "ACTIVE");

    sb.run("loadGoals()");
    const card = text(sb, "financialGoals");
    assert.match(card, /₱639,438 left to pay/);
    assert.match(card, /19% paid off/);
    assert.doesNotMatch(card, /147,562 Remaining|81%/);
    // Goal portfolio total is what is left on the loan.
    assert.match(card, /GOAL PORTFOLIO ₱639,438/);
});

test("loan paid off: the payoff goal is complete", async () => {
    const data = houseLoan();
    data.accounts[2].openingBalance = 0;
    const sb = await open(data);
    assert.equal(sb.get("getGoalCurrent(appData.goals[0])"), 787000);
    assert.equal(sb.get("getGoalLifecycleState(appData.goals[0])"), "FUNDED");
    sb.run("loadGoals()");
    assert.match(text(sb, "financialGoals"), /Paid off/);
});

test("owing more than the target never shows negative progress", async () => {
    const data = houseLoan();
    data.accounts[2].openingBalance = 900000;
    const sb = await open(data);
    assert.equal(sb.get("getGoalCurrent(appData.goals[0])"), 0);
    sb.run("loadGoals()");
    assert.match(text(sb, "financialGoals"), /0% paid off/);
});

test("savings and Tracked goals are unchanged", async () => {
    const sb = await open(houseLoan([
        goal("G_TRIP", "Japan Trip", 100000, 0, { goalMode: "PROTECTED", goalAccountId: "ACC_SAV" }),
        goal("G_PHONE", "New phone", 60000, 15000),
        // Tracked goal with a loan picked: still uses Saved so far.
        goal("G_TRACKED_LOAN", "Tracked with loan", 50000, 20000, { goalAccountId: "ACC_HOUSE" })
    ]));
    assert.equal(sb.get("getGoalCurrent(appData.goals[1])"), 40000);
    assert.equal(sb.get("getGoalCurrent(appData.goals[2])"), 15000);
    assert.equal(sb.get("getGoalCurrent(appData.goals[3])"), 20000);
    sb.run("loadGoals()");
    const card = text(sb, "financialGoals");
    assert.match(card, /₱60,000 Remaining/);
    assert.match(card, /40% Complete/);
    assert.match(card, /₱45,000 Remaining/);
    assert.match(card, /25% Complete/);
});

test("every goal not linked to a loan gives the same number as before", async () => {
    const datasets = Object.entries(SCENARIOS).map(([name, make]) => [name, make()]);
    datasets.push(["demo", buildDemoAppData("2026-11-30T10:00:00", "main")]);
    let checked = 0;
    for (const [name, data] of datasets) {
        const sb = createSandbox();
        sb.load(data);
        const rows = sb.get(`appData.goals.map(g => ({
            debt: isGoalLinkedToDebt(g),
            now: getGoalCurrent(g),
            before: (${OLD_RULE})(g)
        }))`);
        rows.filter(row => !row.debt).forEach(row => {
            assert.equal(row.now, row.before, name);
            checked += 1;
        });
    }
    assert.ok(checked >= 5, `checked ${checked} goals`);
});

test("a loan goal's paid-off part is never counted as cash", async () => {
    const sb = await open(houseLoan());
    // Its money is not in spendable cash, so nothing is held back
    // for it and it is not counted toward the emergency cushion.
    assert.equal(sb.get("isGoalMoneyInAvailableCash(appData.goals[0])"), false);
    assert.equal(sb.get("getTier3Protection(appData.goals).requiredAmount"), 0);
});

test("advisor only offers to finish a loan goal when spare cash covers the whole loan", async () => {
    // Before the fix the goal looked 147,562 away, so 200,000 of
    // spare cash would have offered to "complete" it.
    const data = houseLoan();
    data.accounts[0].openingBalance = 400000;
    const sb = await open(data);
    const spare = sb.get("Number(getOpportunityCapital().opportunity || 0)");
    assert.ok(spare > 147563 && spare < 639437, `spare cash ${spare}`);
    const titles = sb.get("JSON.stringify(detectGoalCompletionOpportunities().map(o => o.title))");
    assert.equal(titles, "[]");
});
