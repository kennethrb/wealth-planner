// Spare cash: one figure, one split, on every card.
//
// Payday Plan, Cash Flow Command Center, Wealth Sweep, the
// Monthly Action Plan and the advisor tile used to each work out
// "money you can put to work" their own way (70% of excess cash,
// 100% of it, three different splits). These checks make sure
// they all show getSpareCash() and getSpareCashSplit().
//
// Run: node --test tests/

const test = require("node:test");
const assert = require("node:assert/strict");
const { createSandbox } = require("./harness");
const { SCENARIOS, goal } = require("./scenarios");

async function open(name) {
    const data = typeof name === "string" ? SCENARIOS[name]() : name;
    const sb = createSandbox();
    sb.load(data);
    sb.setView(2026, "Nov");
    await sb.refresh();
    return sb;
}

const text = (sb, id) =>
    sb.elements[id].innerHTML.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

const peso = n =>
    "₱" + Math.round(n).toLocaleString("en-US");

// The Fund Goals / Reduce Debt / Invest / Spare Cash rows of a card.
function splitRows(sb, id) {
    const card = text(sb, id);
    const pick = label => {
        const match = card.match(new RegExp(label + " ₱([\\d,]+)(?![\\d.,])"));
        return match ? match[1] : null;
    };
    return {
        goals: pick("Fund Goals"),
        debt: pick("Reduce Debt"),
        invest: pick("Invest"),
        total: card.match(/Spare Cash ₱([\d,]+)(?![\d.,])/g)?.pop()
    };
}

for (const name of Object.keys(SCENARIOS)) {
    test(`spare cash agrees on every card: ${name}`, async () => {
        const sb = await open(name);
        const spare = sb.get("getSpareCash()");

        assert.equal(sb.get("getOpportunityCapital().opportunity"), spare.amount);
        assert.equal(sb.get("getCapitalAllocationPlan().opportunity"), spare.amount);
        assert.equal(sb.get("qaSweep.excessCash"), spare.amount);
        assert.equal(sb.get("getCapitalPosition().excessCash"), spare.amount);

        // Never more than Safe-To-Spend (which leaves out the
        // 6-month reserve) and never more than everyday cash.
        assert.ok(spare.amount <= sb.get("getSafeToSpend().safeToSpend") + 0.005);
        assert.ok(spare.amount <= spare.everydayCash);

        // The split adds up to the total, to the centavo.
        const s = spare.split;
        assert.equal(Math.round((s.goals + s.debtReduction + s.investments) * 100), Math.round(spare.amount * 100));

        // The sweep and the allocation plan use that same split.
        assert.equal(sb.get("qaSweep.debtSweep"), s.debtReduction);
        assert.equal(sb.get("qaSweep.investmentSweep"), s.investments);
        assert.equal(sb.get("qaSweep.goalSweep"), s.goals);
        assert.equal(sb.get("getCapitalAllocationPlan().debtAllocation"), s.debtReduction);
        assert.equal(sb.get("getCapitalAllocationPlan().goalAllocation"), s.goals);
        assert.equal(sb.get("getCapitalAllocationPlan().investmentAllocation"), s.investments);
        assert.equal(sb.get("getCapitalAllocationPlan().emergencyAllocation"), 0);

        if (spare.amount > 0) {
            // What the person sees: the same rows on all three cards.
            const payday = splitRows(sb, "paydayPlan");
            const cashFlow = splitRows(sb, "cashFlowCommandCenter");
            const sweep = splitRows(sb, "wealthSweep");
            assert.deepEqual(cashFlow, payday);
            assert.deepEqual(sweep, payday);
            assert.equal(payday.total, `Spare Cash ${peso(spare.amount)}`);
            assert.equal(payday.debt, peso(s.debtReduction).slice(1));

            assert.match(text(sb, "monthlyWealthActionPlan"), new RegExp(`Deploy ${peso(spare.amount)} Spare Cash`));
            assert.equal(sb.get("getAdvisorThirdTile().value"), peso(spare.amount));
            for (const hint of ["hint-paydayPlan", "hint-cashFlow", "hint-wealthSweep"]) {
                assert.equal(sb.elements[hint].textContent, "Spare cash to put to work");
                // The amount sits on the right of the row.
                assert.equal(sb.elements[hint].dataset.figure, peso(spare.amount));
            }
        } else {
            assert.match(text(sb, "paydayPlan"), /Capital Preservation Mode/);
            assert.equal(sb.elements.wealthSweep.innerHTML, "");
            assert.doesNotMatch(text(sb, "monthlyWealthActionPlan"), /Spare Cash/);
        }
    });
}

test("spare cash keeps back bills due before payday, not just the reserve", async () => {
    // 200,000 everyday cash, 300,000 protected emergency fund
    // (the Emergency goal's 300,000 target is met), 43,000 of
    // bills due before payday and the 8,600 buffer:
    // 200,000 - 43,000 - 8,600 = 148,400.
    // (It used to say 182,000 here, ignoring the bills.)
    const sb = await open("protectedEmergencyAccount");
    const spare = sb.get("getSpareCash()");
    assert.equal(spare.billsBeforePayday, 43000);
    assert.equal(spare.reserveStillNeeded, 0);
    assert.equal(spare.amount, 148400);
});

test("no 70% haircut: spare cash is all of what's left after protections", async () => {
    // 650,000 everyday cash - 43,000 bills - 8,600 buffer (the
    // 400,000 protected savings covers the reserve) = 598,400.
    // Payday Plan used to show 70% of the excess while Wealth
    // Sweep showed all of it.
    const sb = await open("idleCash");
    assert.equal(sb.get("getSpareCash().amount"), 598400);
    assert.match(text(sb, "paydayPlan"), /Spare Cash ₱598,400/);
});

test("protected accounts (emergency fund, loan set-aside) are never spare cash", async () => {
    // Owner-like data with a very large Metro Bank emergency fund:
    // the reserve is met, but spare cash still comes only from
    // everyday cash after bills and the buffer.
    const data = SCENARIOS.ownerLike();
    data.accounts.find(a => a.accountId === "ACC_MET").openingBalance = 5000000;
    const sb = await open(data);
    const spare = sb.get("getSpareCash()");
    assert.equal(spare.reserveTargetMet, true);
    assert.equal(spare.reserveStillNeeded, 0);
    assert.equal(spare.amount, sb.get("getSafeToSpend().safeToSpend"));
    assert.ok(spare.amount < spare.everydayCash);
});

test("emergency goal money in everyday cash isn't held back twice", async () => {
    // 100,000 of everyday cash is an Emergency goal of 150,000.
    // It is held back as protected goal money AND counts toward
    // that goal (plus the 400,000 protected savings), so no more
    // reserve is held: 650,000 - 43,000 - 100,000 - 8,600.
    const data = SCENARIOS.idleCash();
    data.goals = [goal("GOAL_EF", "Rainy Day", 150000, 100000, { protectionRole: "EMERGENCY" })];
    data.accounts.find(a => a.accountId === "ACC_SAV").protected = false;
    data.accounts.find(a => a.accountId === "ACC_SAV").openingBalance = 0;
    const sb = await open(data);
    const spare = sb.get("getSpareCash()");
    assert.equal(spare.protectedGoalMoney, 100000);
    // 150,000 target - 100,000 saved: 50,000 still needed, held
    // once (not 150,000).
    assert.equal(spare.reserveStillNeeded, 50000);
    assert.equal(spare.amount, 650000 - 43000 - 100000 - 50000);
});

test("split: 30% goals, 20% debt, 50% investing when all apply", async () => {
    const data = SCENARIOS.idleCash();
    data.goals = [goal("GOAL_CAR", "New Car", 900000, 100000)];
    const sb = await open(data);
    const split = sb.get("getSpareCash().split");
    assert.equal(split.total, 598400);
    assert.equal(split.goals, 179520);
    assert.equal(split.debtReduction, 119680);
    assert.equal(split.investments, 299200);
});

test("split: no goal to fund and no debt sends everything to investing", async () => {
    const sb = await open("noDebt");
    const split = sb.get("getSpareCash().split");
    assert.equal(split.goals, 0);
    assert.equal(split.debtReduction, 0);
    assert.equal(split.investments, split.total);
});

test("cash flow card doesn't say 'build the reserve' once the reserve is met", async () => {
    // Reserve met by a big protected fund, and everyday cash
    // exactly covers the 4,500 bill due before payday plus the
    // 4,179.17 safety buffer: nothing spare, but no gap either.
    const data = SCENARIOS.ownerLike();
    data.accounts.find(a => a.accountId === "ACC_MET").openingBalance = 5000000;
    data.accounts.find(a => a.accountId === "ACC_CHK").openingBalance = 0;
    data.accounts.find(a => a.accountId === "ACC_CASH").openingBalance = 8679.17;
    const sb = await open(data);
    assert.equal(sb.get("getSpareCash().amount"), 0);
    assert.equal(sb.get("getCapitalPosition().bufferShortfall"), 0);
    assert.equal(sb.get("hasRealProtectionGap()"), false);
    const card = text(sb, "cashFlowCommandCenter");
    assert.doesNotMatch(card, /Keep building your emergency reserve/);
    assert.match(card, /Hold your cash until payday/);
});

test("split weights add up to 1", async () => {
    const sb = await open("empty");
    const w = sb.get("CONFIG.capitalAllocationDomain.spareCashSplit");
    assert.equal(Math.round((w.goals + w.debtReduction + w.investments) * 1000), 1000);
});
