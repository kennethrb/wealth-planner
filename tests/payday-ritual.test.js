// Payday ritual (roadmap N5): on payday, a 2-minute guided flow
// through bills, goals, MP2 and investing. Each Done records it.
//
// Run: node --test tests/*.test.js

const test = require("node:test");
const assert = require("node:assert/strict");
const { createSandbox } = require("./harness");
const { buildDemoAppData } = require("./demo-loader");

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const plain = value => JSON.parse(JSON.stringify(value));

async function openDemo(day) {
    const today = `${day}T10:00:00`;
    const sb = createSandbox({ today });
    sb.run(`appMode = "TEST"; localStorage.setItem("appMode", "TEST")`);
    await sb.run("loadDemoProfile()");
    sb.load(buildDemoAppData(today, "GROWING"));
    const d = new Date(today);
    sb.setView(d.getFullYear(), MONTHS[d.getMonth()]);
    await sb.refresh();
    // No network in tests: saving doesn't reload the Sheet.
    sb.run("loadData = async () => {}; refreshUI = async () => {}");
    return sb;
}

const posted = sb => sb.apiCalls.map(call => JSON.parse(call.options.body));

test("payday: the card shows on payday and not mid-cycle", async () => {
    const sb = await openDemo("2026-12-15");
    sb.run("renderPaydayRitualCard()");
    const card = sb.elements.paydayRitualCard.innerHTML;
    assert.match(card, /Payday · Dec 15/);
    assert.match(card, /2-minute payday steps/);
    assert.match(card, /Bills, Goals, MP2/);

    const mid = await openDemo("2026-12-08");
    mid.run("renderPaydayRitualCard()");
    assert.equal(mid.elements.paydayRitualCard.innerHTML, "");
});

test("payday: the steps use the advisor's figure and your usual transfers", async () => {
    const sb = await openDemo("2026-12-15");
    const ritual = plain(sb.get("getPaydayRitual()"));
    const byId = Object.fromEntries(ritual.items.map(item => [item.id, item]));
    assert.deepEqual(ritual.sections.map(s => s.key), ["bills", "goals", "mp2"]);

    // Same ₱15,500 as Home's "Move ₱15,500 now".
    const action = plain(sb.get("getAdviceAction(window.qaWealthBrief.headline)"));
    assert.equal(byId.advice.amount, action.amount);
    assert.equal(byId.advice.title, "Move ₱15,500 to your Japan Trip");
    // The advice covers the trip, so its usual ₱6,000 isn't added too.
    assert.ok(!byId["move:ACC_DEMO_TRAVEL"]);

    // MP2 on the 15th payday, like the last 3 months.
    assert.equal(byId["move:ACC_DEMO_MP2"].amount, 5000);
    assert.equal(byId["move:ACC_DEMO_MP2"].section, "mp2");
    // The BDO card is set up with its own payment bill (a fixed
    // ₱9,500 a month), so it shows once, as that bill, not as a
    // usual transfer too.
    assert.equal(byId["bill:RB011"].amount, 9500);
    assert.equal(byId["bill:RB011"].section, "bills");
    assert.ok(!byId["move:ACC_DEMO_BDO"]);
    // Bills due before Dec 30.
    assert.ok(byId["bill:RB004"] && byId["bill:RB005"]);
    // The emergency fund transfers stopped two months ago.
    assert.ok(!byId["move:ACC_DEMO_EF"]);
    // A tracked goal gets half its monthly amount.
    assert.equal(byId["goal:GOAL_DEMO_LAPTOP"].amount, 2500);
});

test("payday: the 30th has the index fund, already done today", async () => {
    const sb = await openDemo("2026-11-30");
    const ritual = plain(sb.get("getPaydayRitual()"));
    const index = ritual.items.find(item => item.id === "move:ACC_DEMO_INDEX");
    assert.equal(index.amount, 3000);
    assert.equal(index.section, "invest");
    assert.equal(index.done, true);
    assert.ok(!ritual.items.some(item => item.id === "move:ACC_DEMO_MP2"));
});

test("payday: Done records a bill, a transfer, a goal and the advice", async () => {
    const sb = await openDemo("2026-12-15");
    await sb.run(`paydayRitualDone("bill:RB004")`);
    await sb.run(`paydayRitualDone("move:ACC_DEMO_MP2")`);
    await sb.run(`paydayRitualDone("goal:GOAL_DEMO_LAPTOP")`);
    const calls = posted(sb);
    assert.ok(calls.some(c => c.action === "generateSingleBill" && c.billId === "RB004"));
    const mp2 = calls.find(c => c.action === "addTransaction" && c.transferToAccount === "ACC_DEMO_MP2");
    assert.equal(mp2.amount, "5000.00");
    assert.equal(mp2.budgetType, "Savings");
    assert.equal(mp2.budgetPosition, "Pag-IBIG MP2");
    assert.equal(mp2.account, "ACC_DEMO_BPI");
    const laptop = calls.find(c => c.action === "updateGoal");
    assert.equal(laptop.goalId, "GOAL_DEMO_LAPTOP");
    assert.equal(laptop.current, "28500");

    // Tracked goals are remembered as done for this payday.
    const ritual = plain(sb.get("getPaydayRitual()"));
    assert.equal(ritual.items.find(i => i.id === "goal:GOAL_DEMO_LAPTOP").done, true);

    // The advice: the transfer, then the advice marked Done.
    sb.run(`getOpenHeadlineRecord = () => ({ recommendationId: "REC1" });
        updateAdvisorStatus = async (id, status) => { window.__marked = [id, status]; };`);
    await sb.run(`paydayRitualDone("advice")`);
    const advice = posted(sb).filter(c => c.transferToAccount === "ACC_DEMO_TRAVEL").pop();
    assert.equal(advice.amount, "15500.00");
    assert.deepEqual(plain(sb.get("window.__marked")), ["REC1", "COMPLETED"]);
});

test("payday: skip, the flow screens and finish", async () => {
    const sb = await openDemo("2026-12-15");
    sb.run(`paydayRitualSkip("move:ACC_DEMO_MP2")`);
    assert.equal(plain(sb.get("getPaydayRitual()")).items.find(i => i.id === "move:ACC_DEMO_MP2").skipped, true);

    sb.run("openPaydayRitual(0)");
    let body = sb.elements.detailSheetBody.innerHTML;
    assert.match(body, /1\. Bills/);
    assert.match(body, /Globe Postpaid/);
    assert.match(body, /Next: Goals/);
    sb.run("openPaydayRitual(1)");
    body = sb.elements.detailSheetBody.innerHTML;
    assert.match(body, /Advisor[\s\S]*Move ₱15,500 to your Japan Trip/);
    sb.run("openPaydayRitual(9)");
    body = sb.elements.detailSheetBody.innerHTML;
    assert.match(body, /Safe to spend until Dec 30/);

    sb.run("finishPaydayRitual(); renderPaydayRitualCard()");
    assert.equal(sb.elements.paydayRitualCard.innerHTML, "");
});

test("remind me on payday: the advice comes back on the next payday", async () => {
    const sb = await openDemo("2026-12-08");
    assert.match(sb.elements.wealthAdvisor.innerHTML, /Remind me on payday/);
    sb.run("togglePaydayReminder()");
    assert.match(sb.elements.wealthAdvisor.innerHTML, /Reminder for Dec 15/);
    const saved = JSON.parse(sb.run(`localStorage.getItem("wpPaydayReminder")`));
    assert.equal(saved.TEST.payday, "2026-12-15");
    assert.equal(saved.TEST.title, "Move ₱15,500 to your Japan Trip");

    // On Dec 15 the card says so.
    const later = await openDemo("2026-12-15");
    later.run(`localStorage.setItem("wpPaydayReminder", ${JSON.stringify(JSON.stringify(saved))})`);
    later.run("renderPaydayRitualCard()");
    assert.match(later.elements.paydayRitualCard.innerHTML, /You asked to be reminded: Move ₱15,500 to your Japan Trip/);
});

test("payday plan in Details links to the steps", async () => {
    const sb = await openDemo("2026-12-08");
    assert.match(sb.elements.paydayPlan.innerHTML, /Go through your payday steps/);
});

test("payday: a changing bill (Meralco) has an amount box and is recorded at that amount", async () => {
    const sb = await openDemo("2026-12-15");
    const meralco = plain(sb.get(`getPaydayRitual().items.find(item => item.id === "bill:RB005")`));
    assert.equal(meralco.changing, true);
    // Bill watch's figure: last month's ₱4,380 is above the average.
    assert.equal(meralco.amount, 4380);
    sb.run("openPaydayRitual(0)");
    assert.match(sb.elements.detailSheetBody.innerHTML, /data-payday-paid="bill:RB005"/);
    // A fixed bill keeps its plain amount.
    const rent = plain(sb.get(`getPaydayRitual().items.find(item => item.billId === "RB002") || null`));
    if (rent) assert.equal(rent.changing, false);

    await sb.run(`paydayRitualDone("bill:RB005")`);
    const body = posted(sb).find(b => b.action === "generateSingleBill");
    assert.equal(body.billId, "RB005");
    assert.equal(body.amount, "4380.00");
});

test("bills to pay: a changing bill shows an amount box, a fixed one its amount", async () => {
    const sb = await openDemo("2026-12-15");
    const meralco = sb.get(`renderBillRecordAmount(appData.recurringBills.find(b => b.billId === "RB005"))`);
    assert.match(meralco, /data-bill-paid="RB005"/);
    assert.match(meralco, /value="4380.00"/);
    const netflix = sb.get(`renderBillRecordAmount(appData.recurringBills.find(b => b.billId === "RB007"))`);
    assert.doesNotMatch(netflix, /<input/);
});
