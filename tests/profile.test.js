// Money profile (first-run setup): the advisor tailors its
// numbers from the person's answers instead of fixed rules.
//
//   - safety cushion months: 3 / 6 / 9 by income steadiness,
//     +1 per person who relies on you (up to +3), max 12
//   - assumed return: Cautious 4%, Balanced 6%, Growth 8%
//   - spare cash split: ranking 1st 50%, 2nd 30%, 3rd 20%
//   - one or two paydays a month
//   - a set-aside account is protected but is not the cushion
//
// With no profile saved, every number stays at today's defaults.
//
// Run: node --test tests/

const test = require("node:test");
const assert = require("node:assert/strict");
const { createSandbox } = require("./harness");
const { SCENARIOS, account } = require("./scenarios");

async function open(data, profile, today) {
    const sb = createSandbox(today ? { today } : {});
    sb.load(typeof data === "string" ? SCENARIOS[data]() : data);
    sb.setView(2026, "Nov");
    if (profile) {
        sb.context.__profile = profile;
        sb.run("saveProfile(__profile)");
    }
    await sb.refresh();
    return sb;
}

const plain = value => JSON.parse(JSON.stringify(value));
const day = date => new Date(date).getDate();

test("no profile: today's defaults are kept", async () => {
    const sb = await open("idleCash");
    assert.equal(sb.get("CONFIG.protection.emergencyFundMonths"), 6);
    assert.equal(sb.get("CONFIG.investmentsDomain.wealthProjection.annualReturn"), 0.07);
    assert.deepEqual(plain(sb.get("CONFIG.capitalAllocationDomain.spareCashSplit")),
        { goals: 0.3, debtReduction: 0.2, investments: 0.5 });
    assert.equal(day(sb.get("getCurrentPayCycle().nextPayday")), 15);
    assert.equal(sb.get("hasSavedProfile()"), false);
});

test("cushion months follow income steadiness and dependents", () => {
    const sb = createSandbox();
    assert.equal(sb.get("suggestReserveMonths('fixed', 0)"), 3);
    assert.equal(sb.get("suggestReserveMonths('some', 0)"), 6);
    assert.equal(sb.get("suggestReserveMonths('some', 2)"), 8);
    assert.equal(sb.get("suggestReserveMonths('variable', 5)"), 12);
    assert.equal(sb.get("getReserveReason('some', 2)"), "your income varies a little and 2 people rely on you");
});

test("ranking sets the spare cash split", () => {
    const sb = createSandbox();
    assert.deepEqual(plain(sb.get("splitFromPriorities(['debt', 'goals', 'invest'])")),
        { goals: 0.3, debtReduction: 0.5, investments: 0.2 });
    assert.deepEqual(plain(sb.get("splitFromPriorities(['invest'])")),
        { goals: 0.3, debtReduction: 0.2, investments: 0.5 });
});

test("a saved profile tailors cushion, return, split and paydays", async () => {
    const sb = await open("idleCash", {
        stability: "variable", dependents: 1, risk: "growth",
        priorities: ["invest", "goals", "debt"], paydays: [15, 30]
    });
    assert.equal(sb.get("CONFIG.protection.emergencyFundMonths"), 10);
    assert.equal(sb.get("CONFIG.investmentsDomain.wealthProjection.annualReturn"), 0.08);
    assert.deepEqual(plain(sb.get("CONFIG.capitalAllocationDomain.spareCashSplit")),
        { goals: 0.3, debtReduction: 0.2, investments: 0.5 });
    // 20 Nov with paydays on the 15th and 30th: next payday the 30th.
    const cycle = sb.get("getCurrentPayCycle()");
    assert.equal(day(cycle.cycleStart), 15);
    assert.equal(day(cycle.nextPayday), 30);
    assert.equal(cycle.daysRemaining, 10);
    // The cushion target uses the tailored months.
    const position = sb.get("getCapitalPosition()");
    assert.equal(position.bufferTarget, position.monthlyObligations * 10);
});

test("a chosen cushion overrides the suggestion", async () => {
    const sb = await open("idleCash", { stability: "fixed", dependents: 0, reserveMonths: 5 });
    assert.equal(sb.get("CONFIG.protection.emergencyFundMonths"), 5);
});

test("spare cash split follows the ranking on every card", async () => {
    const sb = await open("ownerLike", { stability: "some", priorities: ["debt", "goals", "invest"] });
    const split = sb.get("getSpareCashSplit(10000)");
    assert.equal(split.debtReduction, 5000);
    assert.equal(split.goals, 3000);
    assert.equal(split.investments, 2000);
});

test("clearing the profile puts the defaults back", async () => {
    const sb = await open("idleCash", { stability: "variable", risk: "cautious" });
    sb.run("clearProfile()");
    assert.equal(sb.get("CONFIG.protection.emergencyFundMonths"), 6);
    assert.equal(sb.get("CONFIG.investmentsDomain.wealthProjection.annualReturn"), 0.07);
});

test("a payday past the end of the month falls on its last day", async () => {
    const sb = await open("idleCash", { paydays: [15, 31] }, "2027-02-20T10:00:00");
    const next = new Date(sb.get("getCurrentPayCycle().nextPayday"));
    assert.equal(next.getMonth(), 1);
    assert.equal(next.getDate(), 28);
});

test("set-aside money is protected but does not fill the cushion", async () => {
    const data = {
        accounts: [
            account("ACC_CHK", "Checking", "Checking", "Asset", 200000),
            account("ACC_EF", "Maya", "Savings", "Asset", 100000, { protected: true }),
            account("ACC_LOAN", "GoTyme", "Savings", "Asset", 50000, { protected: true })
        ],
        recurringBills: SCENARIOS.idleCash().recurringBills,
        transactions: [],
        goals: []
    };
    const before = await open(data);
    assert.equal(before.get("getCapitalPosition().protectedReserve"), 150000);

    const after = await open(data, {
        accountRoles: { ACC_EF: { role: "emergency" }, ACC_LOAN: { role: "setaside", setAsideFor: "Car loan" } }
    });
    assert.equal(after.get("getCapitalPosition().protectedReserve"), 100000);
    // Still protected: never counted as spare.
    assert.equal(after.get("getTotalLiquidAssets(appData.accounts)"), 200000);
    assert.equal(after.get("getAccountRole(appData.accounts[2])"), "setaside");
});
