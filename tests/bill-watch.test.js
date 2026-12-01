// Bill watch (billWatch.js): smart protected amounts, change
// alerts with one-tap fixes, and bills you forgot to add.
//
// Run: node --test tests/*.test.js

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { createSandbox } = require("./harness");
const { buildDemoAppData } = require("./demo-loader");

const TODAY = "2026-12-01T10:00:00";
const plain = value => JSON.parse(JSON.stringify(value));

// The demo person, with Meralco set at ₱2,800 but paid ₱2,650,
// ₱2,900 and ₱3,600; Netflix up from ₱549 to ₱619 in November;
// and Converge paid ₱1,699 for 3 months without being a bill.
function billWatchData({ meralco = [2650, 2900, 3600], netflixNov = 619, converge = true } = {}) {
    const data = buildDemoAppData(TODAY, "GROWING");
    const meralcoBill = data.recurringBills.find(b => b.billName === "Meralco");
    meralcoBill.defaultAmount = 2800;
    const months = ["2026-09", "2026-10", "2026-11"];
    data.transactions.forEach(tx => {
        const month = new Date(tx.Date).toISOString().slice(0, 7);
        const i = months.indexOf(month);
        if (tx.recurringBillId === meralcoBill.billId && i >= 0) {
            tx.Amount = meralco[i];
        }
        if (tx.recurringBillId === "RB007" && month === "2026-11") tx.Amount = netflixNov;
    });
    if (converge) {
        ["2026-09-17", "2026-10-17", "2026-11-18"].forEach((day, i) => {
            data.transactions.push({
                "Transaction ID": `TX_CONVERGE_${i}`, transactionId: `TX_CONVERGE_${i}`,
                Date: `${day}T04:00:00.000Z`, Amount: 1699, Details: "Converge",
                Account: "BPI Payroll", accountId: "ACC_DEMO_BPI", "Account ID": "ACC_DEMO_BPI",
                "Budget Type": "Expense", budgetType: "Expense",
                "Budget Position": "Internet", budgetPosition: "Internet",
                "Recurring Bill ID": "", recurringBillId: ""
            });
        });
    }
    return data;
}

async function open(data, today = TODAY) {
    const sb = createSandbox({ today });
    sb.run(`appMode = "TEST"; localStorage.setItem("appMode", "TEST")`);
    await sb.run("loadDemoProfile()");
    sb.load(data);
    sb.setView(2026, "Dec");
    await sb.refresh();
    sb.run("loadData = async () => {}; refreshUI = async () => {}");
    return sb;
}

const saves = (sb, action) => sb.apiCalls
    .map(call => JSON.parse(call.options.body))
    .filter(body => !action || body.action === action);

const info = (sb, name) => plain(sb.get(`(() => {
    const i = getBillWatchInfo(appData.recurringBills.find(b => b.billName === ${JSON.stringify(name)}));
    return { ...i, bill: undefined };
})()`));

test("bill watch: a changing bill is protected at the higher of average and last month", async () => {
    const sb = await open(billWatchData());
    const m = info(sb, "Meralco");
    assert.equal(m.kind, "changes");
    assert.equal(m.average, 3050);
    assert.equal(m.latest.amount, 3600);
    assert.equal(m.protect, 3600);
    assert.equal(m.extra, 800);
    assert.equal(sb.get(`getProtectedBillAmount(appData.recurringBills.find(b => b.billName === "Meralco"))`), 3600);
});

test("bill watch: never protects less than the amount you typed", async () => {
    const sb = await open(billWatchData({ meralco: [2500, 2600, 2700] }));
    const m = info(sb, "Meralco");
    assert.equal(m.protect, 2800);
    assert.equal(m.smart, false);
    assert.equal(m.alert, null);   // within 10% of the average
});

test("bill watch: Safe to Spend sets aside the smart amount for bills due before payday", async () => {
    const base = await open(billWatchData({ meralco: [2800, 2800, 2800], netflixNov: 549 }));
    const smart = await open(billWatchData());
    const dueNames = plain(smart.get("getOutstandingCycleBills().map(b => b.billName)"));
    const before = base.get("getTier1Protection().totalDue");
    const after = smart.get("getTier1Protection().totalDue");
    const expected = (dueNames.includes("Meralco") ? 800 : 0) + (dueNames.includes("Netflix") ? 70 : 0);
    assert.ok(expected > 0);
    assert.equal(Math.round(after - before), expected);
    const b = plain(smart.get("getSafeToSpendBreakdown()"));
    assert.equal(Math.round(b.extra), expected);
    assert.equal(b.safe, smart.get("getSafeToSpend().safeToSpend"));
});

test("bill watch: alerts for a bill over 10% from average and any price change on a fixed bill", async () => {
    const sb = await open(billWatchData());
    const alerts = plain(sb.get("getBillWatchAlerts().map(i => ({ name: i.bill.billName, ...describeBillAlert(i) }))"));
    const meralco = alerts.find(a => a.name === "Meralco");
    assert.equal(meralco.title, "Meralco is up 18%");
    assert.match(meralco.text, /₱3,600 last month vs your 3-month average of ₱3,050/);
    const netflix = alerts.find(a => a.name === "Netflix");
    assert.equal(netflix.title, "Netflix price went up");
    assert.match(netflix.text, /₱549 to ₱619, up 13%/);
    // Bills paid at their usual amount stay quiet.
    assert.ok(!alerts.find(a => a.name === "Condo Rent"));
    assert.ok(!alerts.find(a => a.name === "Spotify"));
});

test("bill watch: one-tap fixes, safest first, and the choice is remembered", async () => {
    const sb = await open(billWatchData());
    const options = plain(sb.get(`getBillFixOptions(getBillWatchInfo(appData.recurringBills.find(b => b.billName === "Meralco")))`));
    assert.deepEqual(options.map(o => o.label), ["Update to ₱3,600", "Use my average (₱3,050)", "Keep ₱2,800"]);
    assert.equal(options.find(o => o.safest).mode, "update");

    // Keep: no save to the Sheet, the alert goes quiet and Safe to
    // Spend uses the amount you kept.
    const billId = sb.get(`appData.recurringBills.find(b => b.billName === "Meralco").billId`);
    await sb.run(`saveBillFix(${JSON.stringify(billId)}, "keep")`);
    assert.equal(saves(sb, "updateRecurringBill").length, 0);
    const kept = info(sb, "Meralco");
    assert.equal(kept.alert, null);
    assert.equal(kept.protect, 2800);
    assert.equal(kept.choice.mode, "keep");
    assert.match(sb.get(`renderBillWatchTag(appData.recurringBills.find(b => b.billName === "Meralco"))`), /Kept/);
});

test("bill watch: Update saves the new amount with the bill form's own action", async () => {
    const sb = await open(billWatchData());
    const billId = sb.get(`appData.recurringBills.find(b => b.billName === "Netflix").billId`);
    await sb.run(`saveBillFix(${JSON.stringify(billId)}, "update")`);
    const [body] = saves(sb, "updateRecurringBill");
    assert.equal(body.billId, billId);
    assert.equal(Number(body.amount), 619);
    assert.equal(body.billName, "Netflix");
    assert.equal(body.amountType, "Fixed");
    assert.equal(info(sb, "Netflix").alert, null);
});

test("bill watch: finds a payee paid 3 months in a row that isn't a bill", async () => {
    const sb = await open(billWatchData());
    const found = plain(sb.get("getForgottenBills()"));
    const converge = found.find(f => f.name === "Converge");
    assert.equal(converge.name, "Converge");
    assert.equal(converge.amount, 1699);
    assert.equal(converge.fixed, true);
    assert.equal(converge.budgetPosition, "Internet");
    assert.deepEqual(converge.months.map(m => m.label), ["Nov", "Oct", "Sep"]);
    // The monthly allowance is a bill in the demo, so it isn't.
    assert.ok(!found.some(f => f.name === "Allowance for Mama and Papa"));
    // The demo leaves PLDT Fibr off the bills list on purpose.
    const pldt = found.find(f => f.name === "PLDT Fibr");
    assert.equal(pldt.amount, 1899);
    assert.equal(pldt.dueDay, 12);
    // Bills you already have (Globe, Meralco...) and card
    // payments between your own accounts aren't suggested.
    assert.ok(!found.some(f => /globe|meralco|bdo visa/i.test(f.name)));
});

test("bill watch: Add creates the bill, Not a bill hides it for good", async () => {
    const sb = await open(billWatchData());
    sb.run(`document.getElementById("bwAddAmount").value = "₱1,699"; document.getElementById("bwAddDay").value = "18"`);
    await sb.run(`addForgottenBill("converge")`);
    const [body] = saves(sb, "addRecurringBill");
    assert.equal(body.billName, "Converge");
    assert.equal(Number(body.amount), 1699);
    assert.equal(Number(body.dueDay), 18);
    assert.equal(body.amountType, "Fixed");
    assert.equal(body.account, "ACC_DEMO_BPI");

    await sb.run(`dismissForgottenBill("converge")`);
    assert.ok(!sb.get(`getForgottenBills().some(f => f.key === "converge")`));
});

test("bill watch: Home card lists up to 3 items and hides when there's nothing to check", async () => {
    const sb = await open(billWatchData());
    sb.run("renderBillWatchCard()");
    const card = sb.elements.billWatchCard.innerHTML;
    assert.match(card, /4 to check/);
    assert.match(card, /See all 4 on Plan/);
    assert.match(card, /Meralco is up/);
    assert.match(card, /Netflix price went up/);
    assert.match(card, /(Converge|PLDT Fibr) isn't a bill yet/);
    assert.match(card, /Safe to Spend already protects the higher amounts/);

    const quietData = billWatchData({ meralco: [2800, 2800, 2800], netflixNov: 549, converge: false });
    quietData.transactions = quietData.transactions.filter(tx => !["Allowance for Mama and Papa", "PLDT Fibr"].includes(tx.Details));
    const quiet = await open(quietData);
    quiet.run("renderBillWatchCard()");
    assert.equal(quiet.elements.billWatchCard.innerHTML, "");
});

test("bill watch: Plan rows show the protected amount and a Smart tag", async () => {
    const sb = await open(billWatchData({ meralco: [3300, 3400, 3500] }));
    const amount = sb.get(`renderBillWatchAmount(appData.recurringBills.find(b => b.billName === "Meralco"))`);
    assert.match(amount, /<s class="bw-typed">₱2,800<\/s> ₱3,500/);
    assert.match(sb.get(`renderBillWatchTag(appData.recurringBills.find(b => b.billName === "Meralco"))`), /Smart/);
    // A bill paid as typed keeps its normal amount.
    assert.equal(sb.get(`renderBillWatchAmount(appData.recurringBills.find(b => b.billName === "Condo Rent"))`), "₱22,000.00");
});

test("bill watch: the page loads the script and the card", () => {
    const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
    assert.match(html, /<script src="billWatch.js"><\/script>/);
    assert.match(html, /<link rel="stylesheet" href="billWatch.css">/);
    assert.match(html, /id="billWatchCard"/);
});
