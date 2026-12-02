// Scenario tests for the advisor engines and core money math.
// Each test builds a household with a known right answer and
// checks what the app tells that household.
//
// Run: node --test tests/

const test = require("node:test");
const assert = require("node:assert/strict");
const { createSandbox } = require("./harness");
const { SCENARIOS, account, bill, tx, goal, sheetDate } = require("./scenarios");

async function open(name, options) {
    const data = typeof name === "string" ? SCENARIOS[name]() : name;
    const sb = createSandbox(options);
    sb.load(data);
    sb.setView(2026, "Nov");
    await sb.refresh();
    return sb;
}

const text = (sb, id) =>
    sb.elements[id].innerHTML.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

const balance = (sb, name) =>
    sb.get(`appData.accounts.find(a => a.accountName === ${JSON.stringify(name)}).currentBalance`);

const rankedIds = sb => sb.get("getRankedRecommendations().map(r => r.id)");

// ==================== CORE MONEY MATH ====================

test("balances: income, expenses and loan payments move the right accounts", async () => {
    const sb = await open("idleCash");
    // 600,000 + 100,000 salary - 25,000 rent - 15,000 loan - 10,000 groceries
    assert.equal(balance(sb, "Checking"), 650000);
    // Loan payment lowers what is owed.
    assert.equal(balance(sb, "Car Loan"), 285000);
});

test("net worth is assets minus liabilities", async () => {
    const sb = await open("idleCash");
    // 650,000 + 400,000 + 100,000 - 285,000
    assert.match(text(sb, "networth"), /₱865,000(?!\.)/);
});

test("credit card: spending on the card raises what you owe", async () => {
    const sb = await open("creditCard");
    assert.equal(balance(sb, "Visa"), 15000);
    assert.match(text(sb, "networth"), /₱85,000(?!\.)/);
});

test("credit card: paying it by transfer lowers what you owe and your cash", async () => {
    const data = SCENARIOS.creditCard();
    data.transactions.push(
        tx(sheetDate(2026, 11, 15), 15000, "Transfer", "ACC_CHK", { transferToAccountId: "ACC_CC" })
    );
    const sb = await open(data);
    assert.equal(balance(sb, "Visa"), 0);
    assert.equal(balance(sb, "Checking"), 85000);
});

test("a loan payment does not change net worth", async () => {
    const before = SCENARIOS.creditCard();
    before.transactions = [];
    const after = SCENARIOS.creditCard();
    after.transactions = [
        tx(sheetDate(2026, 11, 15), 4000, "Debt", "ACC_CHK", { transferToAccountId: "ACC_CC" })
    ];
    const a = await open(before);
    const b = await open(after);
    assert.equal(text(a, "networth").match(/₱[\d,.]+/)[0], text(b, "networth").match(/₱[\d,.]+/)[0]);
});

test("month view: November income, spending and debt payments", async () => {
    const sb = await open("idleCash");
    const flow = sb.get("getWealthFlowSummary()");
    assert.equal(flow.income, 100000);
    assert.equal(flow.expense, 35000);
    assert.equal(flow.debt, 15000);
});

test("month view: a month with no activity is empty", async () => {
    const sb = await open("idleCash");
    sb.setView(2026, "Oct");
    const flow = sb.get("getWealthFlowSummary()");
    assert.equal(flow.income, 0);
    assert.equal(flow.expense, 0);
});

test("month view: a transaction on the 1st stays in its own month", async () => {
    const sb = await open("idleCash");
    // Rent is dated 1 Nov (sent by Sheets as 31 Oct 16:00 UTC).
    sb.setView(2026, "Oct");
    assert.equal(sb.get("getWealthFlowSummary().expense"), 0);
});

test("editing a transaction shows the date it was saved with", async () => {
    const sb = await open("idleCash");
    const parsed = sb.get(`parseTransactionDate(${JSON.stringify(sheetDate(2026, 11, 15))})`);
    assert.deepEqual(
        { year: parsed.year, monthIndex: parsed.monthIndex, day: parsed.day },
        { year: 2026, monthIndex: 10, day: 15 }
    );
});

test("pay cycle: 20 Nov sits in the 15 Nov to 14 Dec cycle", async () => {
    const sb = await open("idleCash");
    const cycle = sb.get("getCurrentPayCycle()");
    assert.equal(cycle.cycleStart.getDate(), 15);
    assert.equal(cycle.cycleStart.getMonth(), 10);
    assert.equal(cycle.cycleEnd.getDate(), 14);
    assert.equal(cycle.cycleEnd.getMonth(), 11);
    assert.equal(cycle.daysRemaining, 25);
});

test("bills due before payday: unpaid bills and debts only, no lifestyle", async () => {
    const sb = await open("idleCash");
    const names = sb.get("getOutstandingCycleBills().map(b => b.billName).sort()");
    // Electricity (25 Nov), Rent (1 Dec), Car Loan (5 Dec).
    // Groceries is lifestyle spending, not a bill.
    assert.deepEqual(names, ["Car Loan", "Electricity", "Rent"]);
});

test("bills due before payday: a bill paid this cycle drops off", async () => {
    const data = SCENARIOS.idleCash();
    data.transactions.push(
        tx(sheetDate(2026, 11, 19), 3000, "Expense", "ACC_CHK", { Details: "Electricity" })
    );
    const sb = await open(data);
    const names = sb.get("getOutstandingCycleBills().map(b => b.billName).sort()");
    assert.deepEqual(names, ["Car Loan", "Rent"]);
});

test("safe to spend = cash - bills due before payday - safety buffer", async () => {
    const sb = await open("idleCash");
    const s = sb.get("getSafeToSpend()");
    // 600,000 checking + 50,000 of November net income; the
    // 400,000 savings is a protected reserve, not everyday cash.
    assert.equal(s.availableCash, 650000);
    assert.equal(s.protectedBills, 43000);
    // 20% of the 43,000 of monthly bills and debt.
    assert.equal(s.protectedBuffer, 8600);
    assert.equal(s.safeToSpend, 598400);
});

test("goal progress follows the linked account balance", async () => {
    const sb = await open("goalNearCompletion");
    assert.equal(sb.get("getGoalCurrent(appData.goals[0])"), 95000);
    assert.equal(sb.get("getGoalLifecycleState(appData.goals[0])"), "ACTIVE");
});

// ==================== ADVISOR SCENARIOS ====================

test("protection gap: protect cash first, nothing to invest or spend", async () => {
    const sb = await open("protectionGap");
    assert.equal(sb.get("getWealthState()"), "PROTECTION_GAP");
    assert.equal(rankedIds(sb)[0], "PROTECT_LIQUIDITY");
    assert.ok(!rankedIds(sb).includes("DEPLOY_CAPITAL"));
    assert.equal(sb.get("getSafeToSpend().safeToSpend"), 0);
    // AI-016: no opportunities while protection is unmet.
    assert.equal(sb.get("getRankedOpportunities().length"), 0);
    assert.equal(sb.get("qaWealthBrief.advisorState"), "PROTECTION MODE");
});

test("goal near completion: finish the goal", async () => {
    const sb = await open("goalNearCompletion");
    assert.equal(sb.get("getWealthState()"), "GOAL_ACCELERATION");
    assert.equal(rankedIds(sb)[0], "COMPLETE_GOAL");
    assert.equal(sb.get("qaWealthBrief.headline"), "Fund Japan Trip with ₱5,000.00");
});

test("goal near completion: the month's plan steps match the goal advice", async () => {
    const sb = await open("goalNearCompletion");
    const plan = sb.get("getMonthlyWealthPlan()");
    assert.equal(plan.primaryAction, "Fund Japan Trip with ₱5,000.00");
    assert.ok(plan.executionSteps.length > 1);
    assert.ok(!plan.executionSteps.some(step => step.label === "Maintain current wealth strategy"));
});

test("idle cash: spare cash is flagged for investing", async () => {
    const sb = await open("idleCash");
    assert.ok(rankedIds(sb).includes("DEPLOY_CAPITAL"));
    // Investment Deployment replaces the older Idle Cash card for the same money.
    const types = sb.get("getRankedOpportunities().map(o => o.type)");
    assert.ok(types.includes("INVESTMENT_DEPLOYMENT"));
    assert.ok(!types.includes("IDLE_CASH"));
    assert.ok(sb.get("qaSweep.excessCash") > 0);
});

test("protected emergency fund isn't counted twice", async () => {
    // 200,000 in checking, 300,000 emergency fund in its own
    // protected account, 43,000 of bills due before payday.
    const sb = await open("protectedEmergencyAccount");
    const p = sb.get("getUnifiedProtectionStatus(appData.accounts, appData.recurringBills, appData.goals, [])");
    assert.equal(p.protectionGap, 0);
    // 200,000 - 43,000 bills - 8,600 buffer
    assert.equal(sb.get("getSafeToSpend().safeToSpend"), 148400);
});

test("protected goal money held in everyday cash is still reserved", async () => {
    const data = SCENARIOS.idleCash();
    data.goals = [goal("GOAL_EF", "Rainy Day", 100000, 100000, { protectionRole: "EMERGENCY" })];
    const sb = await open(data);
    // 598,400 safe to spend minus the 100,000 set aside.
    assert.equal(sb.get("getSafeToSpend().safeToSpend"), 498400);
});

test("emergency reserve: one 6-month rule shared by every engine", async () => {
    // 1,375,000 cash against 28,000 a month of bills: far above
    // the 6-month target, so nothing asks for more reserve.
    const sb = await open("noDebt");
    const gap = sb.get("getEmergencyFundGap()");
    assert.equal(gap.targetEmergencyFund, 168000);
    assert.equal(gap.gap, 0);
    assert.equal(gap.fullyFunded, true);
    assert.doesNotMatch(text(sb, "monthlyWealthActionPlan"), /Increase Emergency Fund Reserves/);
});

test("emergency reserve: 6 months of costs is the target, the Emergency goal's money counts", async () => {
    // 6 months of costs is 318,000; the Emergency Fund goal's
    // protected account holds 318,000: met. Spare is 200,000
    // minus the 43,000 of bills due before payday minus the 8,600
    // buffer: 148,400.
    const sb = await open("protectedEmergencyAccount");
    const position = sb.get("getCapitalPosition()");
    assert.equal(position.bufferTarget, 318000);
    assert.equal(position.targetFromGoal, false);
    assert.equal(position.suggestedTarget, 318000);
    assert.equal(position.bufferShortfall, 0);
    assert.equal(position.excessCash, 148400);
});

test("emergency reserve: a smaller Emergency goal doesn't lower the target", async () => {
    // The goal says 300,000 but 6 months of costs is 318,000:
    // 18,000 is still to save.
    const data = SCENARIOS.protectedEmergencyAccount();
    data.accounts.find(a => a.accountId === "ACC_EF").openingBalance = 300000;
    Object.assign(data.goals[0], { target: 300000, current: 300000 });
    const sb = await open(data);
    const position = sb.get("getCapitalPosition()");
    assert.equal(position.bufferTarget, 318000);
    assert.equal(position.emergencyGoalTarget, 300000);
    assert.equal(position.bufferShortfall, 18000);
});

test("emergency reserve: everyday cash never counts as saved", async () => {
    // 1,050,000 in checking and savings that are NOT kept apart,
    // no Emergency goal: the 6-month suggestion (318,000) is
    // still to save, because spending money isn't a reserve.
    const data = SCENARIOS.idleCash();
    data.accounts.find(a => a.accountId === "ACC_SAV").protected = false;
    const sb = await open(data);
    const position = sb.get("getCapitalPosition()");
    assert.equal(position.targetFromGoal, false);
    assert.equal(position.bufferTarget, 318000);
    assert.equal(position.reserveTotal, 0);
    assert.equal(position.bufferShortfall, 318000);
    assert.equal(position.reserveStillNeeded, 318000);
});

test("emergency reserve: goal contributions are not costs", async () => {
    // A 5,000 a month goal used to raise the 6-month target by
    // 30,000. Saving is not a cost, so it doesn't any more.
    const data = SCENARIOS.idleCash();
    data.goals = [goal("GOAL_CAR", "New Car", 900000, 0, { goalMode: "PROTECTED", goalAccountId: "ACC_SAV", monthlyContribution: 5000 })];
    const sb = await open(data);
    assert.equal(sb.get("getCapitalPosition().bufferTarget"), 318000);
});

test("no debt: never suggests paying down debt", async () => {
    const sb = await open("noDebt");
    assert.equal(sb.get("qaSweep.debtSweep"), 0);
    assert.equal(sb.get("getCapitalAllocationPlan().debtAllocation"), 0);
    assert.ok(!sb.get("getCapitalAllocationRecommendation().map(r => r.category)").includes("Debt Reduction"));
    assert.doesNotMatch(text(sb, "monthlyWealthActionPlan"), /debt payoff/i);
    assert.match(text(sb, "cashFlowCommandCenter"), /Reduce Debt ₱0(?![\d.,])/);
});

test("with debt: part of spare cash still goes to debt", async () => {
    const sb = await open("idleCash");
    assert.ok(sb.get("qaSweep.debtSweep") > 0);
});

test("3-year benefit is investment growth, not the money moved", async () => {
    const sb = await open("idleCash");
    const sweep = sb.get("qaSweep");
    const growth = sweep.investmentSweep * (Math.pow(1.08, 3) - 1);
    assert.ok(Math.abs(sweep.total3YrBenefit - growth) < 0.01);
    assert.ok(sweep.total3YrBenefit < sweep.investmentSweep);
});

test("purchase check: safe, stretch and risk are all reachable", async () => {
    const sb = await open("idleCash");
    // Safe to spend 598,400; bills due before payday 43,000;
    // everyday cash 650,000.
    await sb.run("loadPurchaseEvaluator(100000)");
    assert.equal(sb.get("qaPurchase.purchaseState"), "PURCHASE_SAFE");
    assert.equal(sb.get("qaPurchase.verdict"), "YES");
    await sb.run("loadPurchaseEvaluator(600000)");
    assert.equal(sb.get("qaPurchase.purchaseState"), "PURCHASE_STRETCH");
    assert.equal(sb.get("qaPurchase.verdict"), "TIGHT");
    await sb.run("loadPurchaseEvaluator(620000)");
    assert.equal(sb.get("qaPurchase.purchaseState"), "PURCHASE_RISK");
    assert.equal(sb.get("qaPurchase.verdict"), "NO");
});

test("purchase check: a what-if amount is not saved as real advice", async () => {
    const sb = await open("idleCash");
    // The typed amount stays in the box across refreshes.
    sb.elements.purchaseAmount = Object.assign(sb.elements.purchaseAmount || {}, { value: "2000000" });
    sb.run(`document.getElementById("purchaseAmount").value = "2000000"`);
    await sb.refresh();
    assert.ok(rankedIds(sb).includes("DEFER_PURCHASE"));
    assert.ok(!sb.get("getRecommendationsToRecord().map(r => r.type)").includes("DEFER_PURCHASE"));
    assert.notEqual(sb.get("getMonthlyWealthPlan().primaryAction"), "Delay Major Purchase");
});

test("ask advisor: 'can I afford' gives a plain answer, not a code", async () => {
    const sb = await open("idleCash");
    const before = sb.run(`askWealthAdvisor("Can I afford a new phone?")`).answer;
    assert.match(before, /Purchase check/);
    await sb.run("loadPurchaseEvaluator(50000)");
    const after = sb.run(`askWealthAdvisor("Can I afford a new phone?")`).answer;
    assert.match(after, /^Yes/);
    assert.doesNotMatch(after, /PURCHASE_/);
});

test("advisor uses fresh numbers after data changes", async () => {
    const sb = await open("idleCash");
    assert.notEqual(sb.get("qaWealthBrief.headline"), "Increase Protection Reserve");
    sb.load(SCENARIOS.protectionGap());
    await sb.refresh();
    assert.equal(sb.get("qaWealthBrief.headline"), "Increase Protection Reserve");
});

test("goal optimizer forgets a goal once there is no spare cash", async () => {
    const sb = await open("goalNearCompletion");
    assert.ok(sb.get("window.qaGoalFundingOptimizer"));
    const data = SCENARIOS.goalNearCompletion();
    data.accounts[0].openingBalance = 0;
    data.accounts[1].openingBalance = 0;
    sb.load(data);
    await sb.refresh();
    assert.equal(sb.get("window.qaGoalFundingOptimizer"), null);
});

test("new user with no data: asks for data, no Protection Mode, no NaN", async () => {
    const sb = await open("empty");
    assert.equal(sb.get("qaWealthBrief.headline"), "Add your first account");
    assert.notEqual(sb.get("qaWealthBrief.advisorState"), "PROTECTION MODE");
    Object.keys(sb.elements).forEach(id => {
        assert.doesNotMatch(sb.elements[id].innerHTML, /NaN|Infinity/, `card ${id}`);
    });
});

test("no bills yet: coverage reads as unlimited, not Infinity", async () => {
    const sb = await open("creditCard");
    assert.equal(sb.get("getOpportunityCapital().coverage"), 999);
});

test("smart priority helper works before the sweep has run", async () => {
    const sb = createSandbox();
    sb.load(SCENARIOS.idleCash());
    sb.setView(2026, "Nov");
    assert.doesNotThrow(() => sb.get("getTopWealthAction()"));
});

// ==================== ENGINES AGREE WITH EACH OTHER ====================

for (const name of Object.keys(SCENARIOS)) {
    test(`engines agree: ${name}`, async () => {
        const sb = await open(name);
        const ids = rankedIds(sb);
        const state = sb.get("getWealthState()");
        const protection = sb.get("getUnifiedProtectionStatus(appData.accounts, appData.recurringBills, appData.goals, [])");
        const safe = sb.get("getSafeToSpend().safeToSpend");

        // Never "protect" and "deploy" at the same time.
        assert.ok(!(ids.includes("PROTECT_LIQUIDITY") && ids.includes("DEPLOY_CAPITAL")), ids.join());

        // A real protection gap means nothing is safe to spend.
        if (protection.protectionGap > 0) {
            assert.equal(safe, 0);
            assert.ok(ids.includes("PROTECT_LIQUIDITY"));
        }

        // Safe-to-spend never exceeds available cash.
        assert.ok(safe <= protection.totalCash);

        // In Protection Gap no opportunities are shown (AI-016).
        if (state === "PROTECTION_GAP") {
            assert.equal(sb.get("getRankedOpportunities().length"), 0);
        }

        // Exactly one headline, and it is the top ranked advice.
        assert.equal(sb.get("qaWealthBrief.headline"), sb.get("getPrimaryRecommendation().title"));

        // No card shows broken numbers.
        Object.keys(sb.elements).forEach(id => {
            assert.doesNotMatch(sb.elements[id].innerHTML, /NaN|undefined|Infinity/, `card ${id}`);
        });

        // Nothing crashed while loading.
        assert.deepEqual(sb.errors, []);
    });
}

// ==================== LOAD COST ====================

test("advisor card redraws reuse the brief until the data changes", async () => {
    const sb = await open("ownerLike");
    sb.run(`
        window.__briefRuns = 0;
        window.__syncRuns = 0;
        const realBuild = buildMonthlyWealthBrief;
        buildMonthlyWealthBrief = function () {
            window.__briefRuns += 1;
            return realBuild.apply(this, arguments);
        };
        const realSync = syncAdvisorMemory;
        syncAdvisorMemory = function () {
            window.__syncRuns += 1;
            return realSync.apply(this, arguments);
        };
    `);

    // Plan ticks, status changes and memory saves redraw the card.
    sb.run("loadAdvisorDashboard(); loadAdvisorDashboard(); loadAdvisorDashboard();");
    assert.equal(sb.get("window.__briefRuns"), 0);
    assert.equal(sb.get("window.__syncRuns"), 0);

    // A reload brings new lists: the brief is rebuilt once.
    sb.run("appData.transactions = appData.transactions.slice();");
    sb.run("loadAdvisorDashboard(); loadAdvisorDashboard();");
    assert.equal(sb.get("window.__briefRuns"), 1);
    assert.equal(sb.get("window.__syncRuns"), 1);

    // Changing the month viewed rebuilds it too.
    sb.setView(2026, "Oct");
    sb.run("loadAdvisorDashboard();");
    assert.equal(sb.get("window.__briefRuns"), 2);
});

// ==================== ONE ADVISOR LAYOUT ====================

const fs = require("fs");
const path = require("path");

test("advisor card leads with one action and its three key numbers", async () => {
    const sb = await open("ownerLike");
    const card = text(sb, "wealthAdvisor");
    // The decision comes before any number.
    assert.ok(card.indexOf("Build Emergency Reserve") < card.indexOf("Safe to Spend"), card);
    // The mode badge reads plainly (Money guide wording).
    assert.match(card, /Play it safe \? Do this next/, "the badge shows the mode only");
    // The key numbers sit under the advice, each label opening
    // its explanation: Safe to Spend until payday, per day.
    assert.match(card, /Safe to Spend until Dec 15 ₱16,276 ₱651 a day/);
    assert.match(card, /25 days left/);
    // The engine's own 6-month reserve shortfall, in whole pesos.
    const gap = Math.round(sb.get("getCapitalPosition().bufferShortfall"));
    assert.match(card, new RegExp(`Reserve Gap ₱${gap.toLocaleString("en-US")}`));
    // Why / impact / risk are still there, folded.
    assert.match(card, /Wealth Impact .*Risk If Ignored .*Confidence Drivers/);
    assert.doesNotMatch(card, /NaN|undefined|Infinity/);
});

test("recommendations and results render below the plan", async () => {
    const sb = await open("ownerLike");
    const review = text(sb, "advisorReview");
    assert.match(review, /Your Recommendations/);
    assert.match(review, /You.re all caught up/);
    assert.match(review, /Track record/);
    assert.match(review, /This month/);
    assert.doesNotMatch(text(sb, "wealthAdvisor"), /Track record/);
});

test("Your Recommendations lists each open advice once, each figure once", async () => {
    const data = SCENARIOS.ownerLike();
    data.advisorMemory = [
        // The advisor card's headline: answered there, not here.
        { recommendationId: "R1", recommendationType: "PROTECT_LIQUIDITY", recommendation: "Build Emergency Reserve",
            createdDate: "2026-11-20T01:00:00.000Z", status: "PENDING", priorityRank: 1 },
        // Older advice of the same kind: replaced by R1.
        { recommendationId: "R0", recommendationType: "PROTECT_LIQUIDITY", recommendation: "Increase Protection Reserve",
            createdDate: "2026-11-10T01:00:00.000Z", status: "PENDING", priorityRank: 1 },
        { recommendationId: "R2", recommendationType: "IMPROVE_SAVINGS_RATE", recommendation: "Increase Savings Rate",
            createdDate: "2026-11-20T01:00:00.000Z", status: "PENDING", priorityRank: 2 },
        // An older savings-rate record already answered: R2 is newer, so R2 stays.
        { recommendationId: "R3", recommendationType: "IMPROVE_SAVINGS_RATE", recommendation: "Increase Savings Rate",
            createdDate: "2026-10-20T01:00:00.000Z", status: "IGNORED", statusDate: "2026-10-21T01:00:00.000Z",
            measuredDate: "2026-11-19T01:00:00.000Z", outcomeResult: "WORSENED",
            outcome: "Net worth down ₱2,300.00 over 30 days", wealthImpact: -2300 }
    ];
    const sb = await open(data);
    const html = sb.elements.advisorReview.innerHTML;
    const review = text(sb, "advisorReview");

    assert.match(review, /Open · 1/);
    assert.match(html, /updateAdvisorStatus\('R2', AdvisorMemoryStatus.COMPLETED\)/);
    assert.doesNotMatch(html, /updateAdvisorStatus\('R1'/);
    assert.doesNotMatch(html, /updateAdvisorStatus\('R0'/);
    assert.match(review, /Your top priority, Build Emergency Reserve ?, is on the advisor card above/);

    // Buttons, not a dropdown.
    assert.doesNotMatch(html, /<select/);

    // Each figure appears once.
    assert.equal((review.match(/Acted on/g) || []).length, 1, review);
    assert.equal((review.match(/Worked/g) || []).length, 1, review);
    assert.doesNotMatch(review, /Next Focus|Not measured yet|NOT YET MEASURED/);

    // A result that hurt is not shown in green.
    assert.match(html, /rec-result-bad/);
    assert.doesNotMatch(html, /rec-result-good/);
    assert.match(html, /rec-figure-bad">−₱2,300/);
});

test("Done / Later / Skip act on the saved recommendation behind the headline", async () => {
    const data = SCENARIOS.ownerLike();
    data.advisorMemory = [{
        recommendationId: "ADV1",
        createdDate: "2026-11-20T02:00:00.000Z",
        recommendation: "Build Emergency Reserve",
        status: "PENDING"
    }];
    const sb = await open(data);
    const html = sb.elements.wealthAdvisor.innerHTML;
    assert.match(html, /updateAdvisorStatus\('ADV1', AdvisorMemoryStatus.COMPLETED\)/);
    assert.match(html, /updateAdvisorStatus\('ADV1', AdvisorMemoryStatus.DEFERRED\)/);
    assert.match(html, /updateAdvisorStatus\('ADV1', AdvisorMemoryStatus.IGNORED\)/);

    // Once acted on, a note replaces the buttons.
    sb.run(`appData.advisorMemory[0] = Object.assign({}, appData.advisorMemory[0], {
        status: "COMPLETED", statusDate: "2026-11-20T03:00:00.000Z", baselineSnapshot: "{}"
    }); loadAdvisorDashboard();`);
    const after = text(sb, "wealthAdvisor");
    assert.doesNotMatch(sb.elements.wealthAdvisor.innerHTML, /advisor-decision primary/);
    assert.match(after, /Marked done · result measured/);
});

test("fold-outs stay open when a card redraws", async () => {
    const sb = await open("ownerLike");
    assert.doesNotMatch(sb.elements.wealthAdvisor.innerHTML, /<details class="fold" open/);
    sb.run(`rememberFold("advisorWhy", true); loadAdvisorDashboard();`);
    assert.match(sb.elements.wealthAdvisor.innerHTML, /<details class="fold" open/);
});

test("the redesign keeps every engine card on the page", () => {
    const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
    [
        "wealthAdvisor", "advisorReview", "monthlyWealthPlan", "networth",
        "safeToSpendCard", "payCycleCard", "paydayPlan", "cashFlowCommandCenter",
        "upcomingBills", "cashToWithdraw", "fundingPlanList", "releasedCapital",
        "monthlyWealthActionPlan", "financialHealthAdvisor", "bufferVsInvest",
        "goalFundingOptimizer", "wealthSweep", "netWorthVelocity",
        "wealthProjectionAccelerator", "assetAllocationAdvisor",
        "purchaseEvaluator", "scenarioWorkbench",
        "recurringBillsList", "billExecutionQueue", "transactionsList",
        "accounts", "financialGoals"
    ].forEach(id => {
        assert.match(html, new RegExp(`id="${id}"`), `missing #${id}`);
    });
    // Every Details tab has its button and panel.
    ["cash", "protection", "growth", "tools"].forEach(tab => {
        assert.match(html, new RegExp(`id="btn-${tab}"`));
        assert.match(html, new RegExp(`id="tab-${tab}"`));
    });
    // The advisor comes before net worth.
    assert.ok(html.indexOf('id="wealthAdvisor"') < html.indexOf('id="networth"'));
});

test("Safe To Spend shows its amount once inside the card", async () => {
    const sb = await open("ownerLike");
    const html = sb.elements.safeToSpendCard.innerHTML;
    assert.doesNotMatch(html, /hero-metric/);
    assert.equal(text(sb, "safeToSpendCard").match(/₱16,276(?![\d.,])/g).length, 1);
});

test("cash planner: only bills paid from a cash account are withdrawn", async () => {
    const data = SCENARIOS.ownerLike();
    data.recurringBills.push(bill("BILL_CW", "Helper", "BILL", "Expense", 12500, 30, "ACC_CASH"));
    const sb = await open(data);
    sb.run("loadCashRequirementPlan()");
    assert.equal(sb.elements.cashToWithdraw.textContent, "₱12,500.00");
    assert.match(sb.elements.cashToWithdrawNote.textContent, /Cash Wallet/);
    const rows = text(sb, "fundingPlanList");
    assert.match(rows, /Security Bank Debit 3 bills ₱36,844\.82/);
    assert.match(rows, /Cash Wallet 1 bill · withdraw ₱12,500\.00/);
    assert.match(rows, /All monthly bills ₱49,344\.82/);
});
