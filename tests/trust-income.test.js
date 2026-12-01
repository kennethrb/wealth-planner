// Trust and irregular income: Download my data, the bank password
// promise, the plain-words advice notice, and Safe to Spend / steps
// for money that comes in at different times.
//
// Run: node --test tests/*.test.js

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { createSandbox } = require("./harness");
const { buildDemoAppData } = require("./demo-loader");

const ROOT = path.join(__dirname, "..");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const plain = value => JSON.parse(JSON.stringify(value));

async function openDemo(day, irregular = false) {
    const today = `${day}T10:00:00`;
    const sb = createSandbox({ today });
    sb.run(`appMode = "TEST"; localStorage.setItem("appMode", "TEST")`);
    if (irregular) sb.run(`localStorage.setItem("wpIncomePattern", "irregular")`);
    await sb.run("loadDemoProfile()");
    sb.load(buildDemoAppData(today, "GROWING"));
    const d = new Date(today);
    sb.setView(d.getFullYear(), MONTHS[d.getMonth()]);
    await sb.refresh();
    sb.run("loadData = async () => {}; refreshUI = async () => {}");
    return sb;
}

// ---------- Download my data ----------

test("download: the file has every part of the data and the settings, never the access key", async () => {
    const sb = await openDemo("2026-12-08");
    sb.run(`localStorage.setItem("wealthPlannerAccessKey", "secret-key-123")`);
    const file = plain(sb.get("buildDataExport(new Date('2026-12-08T10:00:00'))"));
    assert.equal(file.format, "wealth-planner-export");
    assert.equal(file.dataMode, "Test data");
    ["accounts", "transactions", "recurringBills", "goals", "categories", "advisorMemory", "monthlyPlans"]
        .forEach(key => assert.ok(Array.isArray(file.data[key]), key));
    assert.equal(file.data.transactions.length, sb.get("appData.transactions.length"));
    assert.equal(file.counts.accounts, sb.get("appData.accounts.length"));
    // The demo profile is a saved setting, read back as an object.
    assert.equal(typeof file.settingsOnThisDevice.demoProfile, "object");
    assert.doesNotMatch(JSON.stringify(file), /secret-key-123/);
    assert.equal(sb.get("exportFileName('json', new Date('2026-12-08T10:00:00'))"), "wealth-planner-test-data-2026-12-08.json");
});

test("download: activity CSV has a header, account names and safe text", async () => {
    const sb = await openDemo("2026-12-08");
    sb.run(`appData.transactions.push({ Date: "12/08/2026", budgetType: "Expense", budgetPosition: "Food", Details: '=HYPERLINK("x"), "quoted"', Amount: 120, accountId: appData.accounts[0].accountId })`);
    const csv = sb.get("buildActivityCsv()");
    const lines = csv.replace(/^﻿/, "").trim().split("\r\n");
    assert.equal(lines[0], "Date,Type,Category,Details,Amount,Account,To account,Activity ID");
    assert.equal(lines.length, sb.get("appData.transactions.length") + 1);
    const last = lines[lines.length - 1];
    assert.match(last, /^2026-12-08,Expense,Food,"'=HYPERLINK\(""x""\), ""quoted""",120,/);
    assert.ok(last.includes(sb.get("appData.accounts[0].accountName")));
});

test("download: the sheet explains what's in it and offers both files", async () => {
    const sb = await openDemo("2026-12-08");
    sb.run("openDownloadMyData()");
    const html = sb.elements.detailSheetBody.innerHTML;
    assert.match(html, /Everything/);
    assert.match(html, /Activity for a spreadsheet/);
    assert.match(html, /access key and app lock PIN are never in the file/);
    assert.match(html, /You're on Test data/);
});

// ---------- Promise and notice ----------

test("promise: the welcome screen says we never ask for your bank password", () => {
    const sb = createSandbox();
    const card = sb.run("renderBankPasswordPromise('card')");
    assert.match(card, /We never ask for your bank password/);
    assert.match(card, /never connects to your bank/);
    const setup = fs.readFileSync(path.join(ROOT, "setup.js"), "utf8");
    assert.match(setup, /renderBankPasswordPromise\("card"\)/);
    const settings = fs.readFileSync(path.join(ROOT, "settings.js"), "utf8");
    assert.match(settings, /BANK_PASSWORD_PROMISE_DETAIL/);
    assert.match(settings, /openDownloadMyData\(\)/);
});

test("notice: plain words, one source, full notice with points", () => {
    const sb = createSandbox();
    assert.equal(sb.get("ADVICE_NOTICE_SHORT"), "General guidance from your own numbers, not financial advice.");
    sb.run("openAdviceNotice()");
    const html = sb.elements.detailSheetBody.innerHTML;
    assert.match(html, /It only knows what you enter/);
    assert.match(html, /Ask a professional for big decisions/);
    assert.match(sb.run("renderAdviceNoticeLine()"), /About the advice/);
});

// ---------- Irregular income ----------

test("irregular: fixed paydays stay the default", async () => {
    const sb = await openDemo("2026-12-08");
    assert.equal(sb.get("getIncomePattern()"), "paydays");
    assert.equal(sb.get("Boolean(getCurrentPayCycle().irregular)"), false);
});

test("irregular: Safe to Spend keeps back 30 days of bills and shows an amount a week", async () => {
    const fixed = await openDemo("2026-12-08");
    const sb = await openDemo("2026-12-08", true);
    const cycle = plain(sb.get("getCurrentPayCycle()"));
    assert.equal(cycle.irregular, true);
    assert.equal(cycle.daysRemaining, 30);
    assert.equal(new Date(cycle.cycleStart).getDay(), 1, "weeks start on Monday");
    // A whole month of bills is held back, at least as much as with paydays.
    assert.ok(sb.get("getSafeToSpend().protectedBills") >= fixed.get("getSafeToSpend().protectedBills"));
    const card = sb.run("renderSafeToSpendCard(window.qaExecutiveBrief, getCurrentPayCycle(), getAdvisorThirdTile())");
    assert.match(card, /next 30 days/);
    assert.match(card, /a week/);
    assert.match(card, /Money in this week/);
});

test("irregular: steps show in a week money came in, with each goal's share", async () => {
    const sb = await openDemo("2026-12-08", true);
    sb.run(`appData.transactions.push({ Date: "12/08/2026", budgetType: "Income", budgetPosition: "Freelance", Details: "Client project", Amount: 60000, accountId: appData.accounts[0].accountId })`);
    assert.equal(sb.get("getMoneyInThisWeek().total") >= 60000, true);
    sb.run("renderPaydayRitualCard()");
    const card = sb.elements.paydayRitualCard.innerHTML;
    assert.match(card, /Money in this week/);
    assert.match(card, /money-in steps/);
    const ritual = plain(sb.get("getPaydayRitual()"));
    const share = sb.get("getMoneyInShare(getMoneyInThisWeek().total)");
    const goal = ritual.items.find(item => item.section === "goals" && !item.advice && /shared by the money you bring in/.test(item.note));
    if (goal) assert.ok(goal.amount > 0 && share > 0);
});

test("irregular: no money in this week, no steps card", async () => {
    const sb = await openDemo("2026-12-08", true);
    sb.run(`appData.transactions = appData.transactions.filter(tx => !(String(tx.budgetType) === "Income" && new Date(getActivityTime(tx)) >= getWeekStart(new Date())))`);
    sb.run("setPaydayReminder(null); renderPaydayRitualCard()");
    assert.equal(sb.elements.paydayRitualCard.innerHTML, "");
});

test("irregular: Ask the advisor answers per week for the next 30 days", async () => {
    const sb = await openDemo("2026-12-08", true);
    const answer = plain(sb.run("answerAdvisorQuestion('How much can I spend before payday?')"));
    const text = JSON.stringify(answer);
    assert.match(text, /next 30 days/);
    assert.match(text, /Per week/);
});
