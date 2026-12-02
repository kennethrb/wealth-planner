// The four opportunity cards added in the Opportunity Expansion
// phase: Debt Reduction, Protection Gap, Investment Deployment
// and Windfall. Every amount must come from the one spare cash
// figure (getSpareCash) or the reserve position
// (getCapitalPosition), so the cards agree with the tiles.
//
// Run: node --test tests/

const test = require("node:test");
const assert = require("node:assert/strict");
const { createSandbox } = require("./harness");
const { SCENARIOS, tx, sheetDate } = require("./scenarios");

async function open(data) {
    const sb = createSandbox();
    sb.load(typeof data === "string" ? SCENARIOS[data]() : data);
    sb.setView(2026, "Nov");
    await sb.refresh();
    return sb;
}

const opp = (sb, type) =>
    sb.get(`getRankedOpportunities().find(o => o.type === "${type}") || null`);

const types = sb => sb.get("getRankedOpportunities().map(o => o.type)");

const cents = n => Math.round(n * 100);

function withWindfall(name, amount, extra = {}) {
    const data = SCENARIOS[name]();
    data.transactions.push(tx(sheetDate(2026, 11, 18), amount, "Income", extra.accountId ?? "ACC_CHK", {
        budgetPosition: extra.category ?? "13th Month Pay",
        Details: extra.details ?? "13th month",
        ...(extra.date ? { Date: extra.date } : {})
    }));
    return data;
}

// ---------- Debt Reduction ----------

test("debt reduction: the loans share of spare cash, capped at what is owed", async () => {
    const sb = await open("creditCard");
    const card = opp(sb, "DEBT_REDUCTION");
    const spare = sb.get("getSpareCash()");
    // 20% of 100,000 spare is 20,000, but only 15,000 is owed.
    assert.equal(spare.split.debtReduction, 20000);
    assert.equal(card.details.amount, 15000);
    assert.equal(card.details.owed, 15000);
    // A card at 3% a month: 15,000 x 3% x 12 = 5,400 a year.
    assert.equal(card.details.interestSaved, 5400);
    assert.match(card.title, /Pay off Visa with ₱15,000/);
    assert.match(card.note, /3% a month/);
});

test("debt reduction: a loan uses the loan rate, the amount is the spare cash debt share", async () => {
    const sb = await open("idleCash");
    const card = opp(sb, "DEBT_REDUCTION");
    assert.equal(card.details.amount, sb.get("getSpareCash().split.debtReduction"));
    assert.equal(card.details.monthlyRate, sb.get("CONFIG.opportunity.debtReduction.loanMonthlyRate"));
    assert.match(card.note, /9% a year/);
});

test("debt reduction: never shown without debt", async () => {
    const sb = await open("noDebt");
    assert.ok(!types(sb).includes("DEBT_REDUCTION"));
});

test("debt reduction: a credit card is paid before a bigger loan, never more than it owes", async () => {
    const data = SCENARIOS.idleCash();
    data.accounts.push({
        ...data.accounts[3], accountId: "ACC_CC", accountName: "BPI Card", name: "BPI Card",
        type: "Credit Card", assetClass: "Credit Card", openingBalance: 42300
    });
    const sb = await open(data);
    const card = opp(sb, "DEBT_REDUCTION");
    assert.equal(card.details.accountId, "ACC_CC");
    // The loans share is far bigger, but the card only owes 42,300.
    assert.equal(card.details.amount, 42300);
    assert.match(card.title, /Pay off BPI Card with ₱42,300/);
});

// ---------- Investment Deployment ----------

test("investment deployment: the investing share of spare cash, and it replaces Idle Cash", async () => {
    const sb = await open("idleCash");
    const card = opp(sb, "INVESTMENT_DEPLOYMENT");
    const spare = sb.get("getSpareCash()");
    assert.equal(card.details.amount, spare.split.investments);
    assert.ok(!types(sb).includes("IDLE_CASH"));
    // Growth at the assumed return for 3 years.
    const rate = sb.get("CONFIG.investmentsDomain.wealthSweep.projectedReturn");
    assert.equal(cents(card.details.projected), cents(spare.split.investments * Math.pow(1 + rate, 3)));
    // Invest by next payday (15 Dec).
    assert.equal(card.facts[0].value, "Dec 15");
});

test("investment deployment: debt and invest cards never exceed spare cash", async () => {
    for (const name of ["idleCash", "goalNearCompletion", "noDebt", "protectedEmergencyAccount"]) {
        const sb = await open(name);
        const spare = sb.get("getSpareCash()");
        const debt = opp(sb, "DEBT_REDUCTION")?.details.amount || 0;
        const invest = opp(sb, "INVESTMENT_DEPLOYMENT")?.details.amount || 0;
        assert.ok(debt <= spare.split.debtReduction + 0.005, name);
        assert.equal(invest, spare.split.investments, name);
        assert.ok(cents(debt + invest + spare.split.goals) <= cents(spare.amount), name);
    }
});

// ---------- Protection Gap ----------

test("protection gap: shows the reserve gap tile's number and pauses growth cards", async () => {
    const sb = await open("ownerLike");
    const card = opp(sb, "PROTECTION_GAP");
    const position = sb.get("getCapitalPosition()");
    assert.equal(cents(card.details.gap), cents(position.bufferShortfall));
    assert.equal(card.details.targetMonths, sb.get("CONFIG.protection.emergencyFundMonths"));
    assert.ok(card.details.saved < card.details.target);
    assert.ok(!types(sb).includes("DEBT_REDUCTION"));
    assert.ok(!types(sb).includes("INVESTMENT_DEPLOYMENT"));
    // Months to fill at what is left over this month.
    assert.equal(card.details.monthsToFill, Math.ceil(card.details.gap / card.details.monthlySurplus));
});

test("protection gap: not shown once the reserve is full", async () => {
    for (const name of ["idleCash", "noDebt", "protectedEmergencyAccount"]) {
        const sb = await open(name);
        assert.ok(!types(sb).includes("PROTECTION_GAP"), name);
    }
});

test("protection gap: when bills aren't covered every card waits (Protect Liquidity first)", async () => {
    const sb = await open("protectionGap");
    assert.equal(sb.get("getRankedOpportunities().length"), 0);
});

// ---------- Windfall ----------

test("windfall: 13th month pay is split 40 / 20 / 30 / 10 when the reserve is full", async () => {
    const sb = await open(withWindfall("idleCash", 60000));
    const card = opp(sb, "WINDFALL");
    const split = card.details;
    assert.equal(split.total, 60000);
    assert.equal(split.reserve, 0);
    // No goals to fund, so the 40% goal share moves to investing.
    assert.equal(split.goals, 0);
    assert.equal(split.debtReduction, 12000);
    assert.equal(split.personal, 6000);
    assert.equal(split.investments, 42000);
    assert.match(card.title, /₱60,000 13th month pay/);
});

test("windfall: goals get 40% when there is a goal to fund", async () => {
    const sb = await open(withWindfall("goalNearCompletion", 60000, { category: "Bonus", details: "Year-end" }));
    const split = opp(sb, "WINDFALL").details;
    assert.equal(split.goals, 24000);
    assert.equal(split.debtReduction, 12000);
    assert.equal(split.investments, 18000);
    assert.equal(split.personal, 6000);
});

test("windfall: no debt means the debt share is invested", async () => {
    const sb = await open(withWindfall("noDebt", 50000, { category: "Tax Refund" }));
    const split = opp(sb, "WINDFALL").details;
    assert.equal(split.debtReduction, 0);
    assert.equal(split.personal, 5000);
    assert.equal(split.investments, 45000);
});

test("windfall: the reserve gap it leaves behind is filled first", async () => {
    // fourMonthsCash keeps all its money in everyday cash, so the
    // whole 318,000 reserve is still to save. The bonus fills as
    // much of it as it can first.
    const before = await open("fourMonthsCash");
    const gapBefore = before.get("getCapitalPosition().bufferShortfall");
    assert.ok(gapBefore > 0);

    const sb = await open(withWindfall("fourMonthsCash", 60000));
    const split = opp(sb, "WINDFALL").details;
    const reserve = Math.min(60000, gapBefore);
    assert.equal(cents(split.reserve), cents(reserve));
    assert.equal(cents(split.rest), cents(60000 - reserve));
});

test("windfall: the parts always add up to the total", async () => {
    for (const amount of [1000, 33333.33, 60000, 123457.89]) {
        for (const name of ["idleCash", "fourMonthsCash", "goalNearCompletion", "noDebt"]) {
            const sb = await open(withWindfall(name, amount));
            const s = opp(sb, "WINDFALL").details;
            assert.equal(
                cents(s.reserve + s.goals + s.debtReduction + s.investments + s.personal),
                cents(amount),
                `${name} ${amount}`
            );
            assert.ok([s.reserve, s.goals, s.debtReduction, s.investments, s.personal].every(v => v >= 0));
        }
    }
});

test("windfall: its card holds the spare-cash debt and invest cards (same money)", async () => {
    const sb = await open(withWindfall("idleCash", 60000));
    assert.ok(types(sb).includes("WINDFALL"));
    assert.ok(!types(sb).includes("DEBT_REDUCTION"));
    assert.ok(!types(sb).includes("INVESTMENT_DEPLOYMENT"));
    assert.ok(!types(sb).includes("IDLE_CASH"));
});

test("windfall: salary, old bonuses and tiny amounts are not windfalls", async () => {
    let sb = await open("idleCash");
    assert.ok(!types(sb).includes("WINDFALL"), "salary");

    sb = await open(withWindfall("idleCash", 60000, { date: sheetDate(2026, 10, 1) }));
    assert.ok(!types(sb).includes("WINDFALL"), "older than 30 days");

    sb = await open(withWindfall("idleCash", 500));
    assert.ok(!types(sb).includes("WINDFALL"), "below the minimum");
});

test("windfall: 'bonus' in the details counts even under another category", async () => {
    const sb = await open(withWindfall("idleCash", 20000, { category: "Other Income", details: "Performance bonus" }));
    assert.equal(opp(sb, "WINDFALL").details.total, 20000);
    assert.match(opp(sb, "WINDFALL").title, /windfall/);
});

test("windfall: a bonus doesn't count as regular monthly surplus", async () => {
    const plain = await open("fourMonthsCash");
    const sb = await open(withWindfall("fourMonthsCash", 60000));
    assert.equal(sb.get("getRegularMonthlySurplus()"), plain.get("getRegularMonthlySurplus()"));
});

// ---------- Done / Later / Skip ----------

test("opportunity cards are saved to Advisor Memory with a matching outcome metric", async () => {
    const sb = await open("creditCard");
    const saved = sb.get("getRecommendationsToRecord()");
    const debt = saved.find(r => r.type === "OPP_DEBT_REDUCTION");
    assert.ok(debt);
    assert.equal(debt.outcomeMetric, "totalDebt");
    assert.ok(saved.find(r => r.type === "OPP_INVESTMENT_DEPLOYMENT"));
    // Ranks continue after the advisor's own recommendations.
    const ranks = Array.from(saved, r => r.rank);
    assert.deepEqual(ranks, ranks.slice().sort((a, b) => a - b));
});

test("cards render with Done / Later / Skip once saved, and leave the Open list", async () => {
    const sb = await open("creditCard");
    sb.run(`storeAdvisorMemoryRecords([{
        recommendationId: "ADV_1",
        recommendationType: "OPP_DEBT_REDUCTION",
        recommendation: "Pay off Visa with ₱15,000",
        status: "PENDING",
        createdDate: "2026-11-20T01:00:00.000Z"
    }]); loadAdvisorDashboard();`);
    const html = sb.elements.advisorOpportunities.innerHTML;
    assert.match(html, /Debt Reduction/);
    assert.match(html, /Investment Deployment/);
    assert.match(html, /updateAdvisorStatus\('ADV_1', AdvisorMemoryStatus.COMPLETED\)/);
    assert.match(html, /Interest saved/);
    // Answered on its card, so not listed again under Open.
    assert.doesNotMatch(sb.elements.advisorReview.innerHTML, /Pay off Visa with ₱15,000/);
});

test("reserve: one card, one set of buttons when the advisor's top action is the reserve", async () => {
    const sb = await open("ownerLike");
    assert.equal(sb.get("getPrimaryRecommendation().id"), "PROTECT_LIQUIDITY");
    const gap = opp(sb, "PROTECTION_GAP");
    assert.ok(gap, "still detected, so the numbers can show on the advisor card");

    // Not repeated as its own card, and not saved as a second record.
    assert.ok(!sb.get("getOpportunityCards().some(o => o.type === 'PROTECTION_GAP')"));
    assert.ok(!sb.get("getRecommendationsToRecord().some(r => r.type === 'OPP_PROTECTION_GAP')"));
    const opps = sb.elements.advisorOpportunities.innerHTML;
    assert.doesNotMatch(opps, /Fill your emergency fund first/);
    assert.doesNotMatch(opps, /AdvisorMemoryStatus.COMPLETED/);

    // The paused cards are still listed under it.
    assert.match(opps, /Waiting for your reserve/);
    assert.match(opps, /Debt Reduction/);
    assert.match(opps, /Investment Deployment/);

    // The advisor card carries the progress and the pace, with the
    // same gap as its Reserve Gap tile.
    const hero = sb.elements.wealthAdvisor.innerHTML.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    assert.match(hero, /Build Emergency Reserve/);
    const pct = Math.round((gap.details.saved / gap.details.target) * 100);
    assert.match(sb.elements.wealthAdvisor.innerHTML, new RegExp(`reserve-ring[\\s\\S]*${pct}%`));
    assert.match(hero, new RegExp(`Saved \\(${gap.details.monthsSaved} months\\)`));
    assert.match(hero, gap.details.targetFromGoal
        ? /Target \(your goal\)/
        : new RegExp(`Target \\(suggested ${gap.details.targetMonths} months\\)`));
    assert.match(hero, new RegExp(`Still to go ${sb.get(`formatCurrencyWhole(${gap.details.gap})`)}`));
    assert.match(hero, /About \d+ months at this pace \(₱[\d,]+ a month\), full by [A-Z][a-z]{2} \d{4}/);
    assert.doesNotMatch(hero, /Record this month's income/);
    const tile = sb.get("getAdvisorThirdTile()");
    assert.equal(tile.label, "Reserve Gap");
    assert.equal(tile.value, sb.get(`formatCurrencyWhole(${gap.details.gap})`));

    // Saved and open: exactly one Done button on the page for it.
    sb.run(`storeAdvisorMemoryRecords([{
        recommendationId: "ADV_R",
        recommendationType: "PROTECT_LIQUIDITY",
        recommendation: "Build Emergency Reserve",
        status: "PENDING",
        createdDate: "2026-11-20T01:00:00.000Z"
    }]); loadAdvisorDashboard();`);
    const page = sb.elements.wealthAdvisor.innerHTML + sb.elements.advisorOpportunities.innerHTML;
    assert.equal((page.match(/AdvisorMemoryStatus\.COMPLETED/g) || []).length, 1);
    // The advice never asks for the whole gap: only what's free
    // after bills, the buffer and spending until payday. Here
    // nothing is, so it says when instead of showing a button.
    assert.doesNotMatch(page, new RegExp(`Add ${sb.get(`formatCurrencyWhole(${gap.details.gap})`)} now`));
    assert.match(page, /advice-wait[\s\S]*Nothing spare this time\. Next payday \(Dec 15\): add ₱/);
});

test("reserve: an old open Protection Gap record isn't listed again under Open", async () => {
    const sb = await open("ownerLike");
    sb.run(`storeAdvisorMemoryRecords([{
        recommendationId: "ADV_9",
        recommendationType: "OPP_PROTECTION_GAP",
        recommendation: "Fill your emergency fund first",
        status: "PENDING",
        createdDate: "2026-11-20T01:00:00.000Z"
    }]); loadAdvisorDashboard();`);
    assert.doesNotMatch(sb.elements.advisorReview.innerHTML, /Fill your emergency fund first/);
});

test("reserve: the Protection Gap card still shows when the top action is something else", async () => {
    // Turn the cover off: the card and its buttons come back.
    const sb = await open("ownerLike");
    sb.run(`CONFIG.opportunity.visibility.coveredByHeadline = {}; loadAdvisorDashboard();`);
    assert.ok(sb.get("getOpportunityCards().some(o => o.type === 'PROTECTION_GAP')"));
    assert.match(sb.elements.advisorOpportunities.innerHTML, /Fill your emergency fund first/);
    assert.doesNotMatch(sb.elements.wealthAdvisor.innerHTML, /months saved/);
});

test("windfall card shows each share of the split", async () => {
    const sb = await open(withWindfall("goalNearCompletion", 60000));
    const html = sb.elements.advisorOpportunities.innerHTML.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    assert.match(html, /Fund goals 40% ₱24,000/);
    assert.match(html, /Pay down debt 20% ₱12,000/);
    assert.match(html, /Invest 30% ₱18,000/);
    assert.match(html, /For you, guilt-free 10% ₱6,000/);
});

test("record income offers the windfall categories", async () => {
    const sb = await open("idleCash");
    sb.run(`document.getElementById("txBudgetType").value = "Income"; loadTransactionPositions();`);
    const options = sb.elements.txBudgetPosition.innerHTML;
    assert.match(options, /Bonus/);
    assert.match(options, /13th Month Pay/);
    assert.match(options, /Tax Refund/);
    assert.match(sb.elements.txWindfallPicker.innerHTML, /count as a windfall/);

    sb.run(`document.getElementById("txBudgetType").value = "Expense"; loadTransactionPositions();`);
    assert.doesNotMatch(sb.elements.txBudgetPosition.innerHTML, /13th Month Pay/);
    assert.equal(sb.elements.txWindfallPicker.innerHTML, "");
});
