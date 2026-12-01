// Statement import (roadmap N2):
//   - reads card, bank and e-wallet statements (CSV and PDF text)
//   - finds the lines that aren't recorded yet
//   - keeps them in a "to check" list; one tap adds each
//
// Run: node --test tests/

const test = require("node:test");
const assert = require("node:assert/strict");
const { createSandbox } = require("./harness");
const { buildDemoAppData } = require("./demo-loader");

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const plain = value => JSON.parse(JSON.stringify(value));
const TODAY = 'new Date("2026-11-30T10:00:00")';

async function openDemo(day = "2026-11-30") {
    const today = `${day}T10:00:00`;
    const sb = createSandbox({ today });
    sb.run(`appMode = "TEST"; localStorage.setItem("appMode", "TEST")`);
    await sb.run("loadDemoProfile()");
    sb.load(buildDemoAppData(today, "GROWING"));
    const d = new Date(today);
    sb.setView(d.getFullYear(), MONTHS[d.getMonth()]);
    await sb.refresh();
    return sb;
}

// A BDO card statement as pdf.js gives it, one line per row.
// Dates have no year; the statement date says which year.
const BDO_LINES = [
    "BDO Unibank, Inc.",
    "CREDIT CARD STATEMENT OF ACCOUNT",
    "Statement Date: November 28, 2026",
    "Card Number 4321 XXXX XXXX 8812",
    "Transaction Date Post Date Description Amount",
    "PREVIOUS BALANCE 9,500.00",
    "11/02 11/03 ARMY NAVY BGC TAGUIG PH 1,153.74",
    "11/09 11/10 DECATHLON ALABANG 2,928.10",
    "11/10 11/11 NETFLIX.COM 619.00",
    "11/14 11/15 SPOTIFY P0F2A8 279.00",
    "11/14 11/16 STEAMGAMES.COM 460.60",
    "11/18 11/19 GRAB* A-8KX2LQ MAKATI 386.00",
    "11/21 11/22 JOLLIBEE SM MEGAMALL 486.04",
    "11/22 11/24 MERCURY DRUG ORTIGAS 1,245.50",
    "11/24 11/24 DIN TAI FUNG MEGAMALL 547.86",
    "11/25 11/25 PAYMENT - THANK YOU 9,500.00 CR",
    "11/26 11/27 SHOPEE PH 2,310.00",
    "TOTAL AMOUNT DUE 18,415.84",
    "MINIMUM AMOUNT DUE 850.00"
];

test("card statement lines: dates without a year, posting dates, CR payments, totals left out", () => {
    const sb = createSandbox({ today: "2026-11-30T10:00:00" });
    const read = plain(sb.get(`parseStatementLines(${JSON.stringify(BDO_LINES)}, { today: ${TODAY} })`));
    assert.equal(read.isCard, true);
    assert.equal(read.rows.length, 11);
    assert.deepEqual(read.rows[0], { date: "2026-11-02", details: "Army Navy BGC Taguig PH", amount: 1153.74, direction: "out" });
    const payment = read.rows.find(r => /payment/i.test(r.details));
    assert.equal(payment.direction, "in");
    assert.equal(payment.amount, 9500);
    assert.ok(!read.rows.some(r => /total|minimum|previous/i.test(r.details)));
});

test("a December statement reads January dates as the new year and December as the old", () => {
    const sb = createSandbox({ today: "2027-01-10T10:00:00" });
    const lines = ["Statement Date: 01/05/27", "12/28 12/29 SM SUPERMARKET 3,200.00", "01/02 01/03 PETRON EDSA 1,500.00"];
    const read = plain(sb.get(`parseStatementLines(${JSON.stringify(lines)}, { today: new Date("2027-01-10T10:00:00"), isCard: true })`));
    assert.deepEqual(read.rows.map(r => r.date), ["2026-12-28", "2027-01-02"]);
});

test("GCash history CSV: debit and credit columns, balance ignored, reference numbers dropped", () => {
    const sb = createSandbox({ today: "2026-11-30T10:00:00" });
    const csv = [
        "GCash Transaction History",
        "Date and Time,Description,Reference No.,Debit,Credit,Balance",
        '2026-11-27 08:12 PM,Payment to GRAB PH,1234567890123,252.00,,"4,748.00"',
        "2026-11-28 09:01 AM,Received GCash from JUAN DELA CRUZ 09171234567,2345678901234,,500.00,5248.00",
        "2026-11-29 12:30 PM,Buy Load,3456789012345,99.00,,5149.00"
    ].join("\n");
    const read = plain(sb.get(`parseStatementCsv(${JSON.stringify(csv)}, { today: ${TODAY} })`));
    assert.equal(read.rows.length, 3);
    assert.deepEqual(read.rows[0], { date: "2026-11-27", details: "Payment to Grab PH", amount: 252, direction: "out" });
    assert.equal(read.rows[1].direction, "in");
    assert.equal(read.rows[1].amount, 500);
    assert.equal(read.rows[2].details, "Buy Load");
    assert.equal(sb.get(`detectStatementSource(${JSON.stringify(csv)})`), "GCash");
});

test("Maya CSV with one signed amount column: minus is money out", () => {
    const sb = createSandbox({ today: "2026-11-30T10:00:00" });
    const csv = [
        "Date,Transaction,Amount",
        "11/20/2026,Purchase at 7-ELEVEN,-85.00",
        "11/21/2026,Cash in from BPI,2000.00",
        "11/22/2026,Bills payment MERALCO,-3412.55"
    ].join("\n");
    const read = plain(sb.get(`parseStatementCsv(${JSON.stringify(csv)}, { today: ${TODAY} })`));
    assert.deepEqual(read.rows.map(r => [r.date, r.amount, r.direction]), [
        ["2026-11-20", 85, "out"],
        ["2026-11-21", 2000, "in"],
        ["2026-11-22", 3412.55, "out"]
    ]);
});

test("PDF with Debit / Credit / Balance columns uses where each amount sits", () => {
    const sb = createSandbox({ today: "2026-11-30T10:00:00" });
    const cell = (str, x, w = 40) => ({ str, x, w });
    const lines = [
        { text: "BPI Statement of Account", cells: [cell("BPI Statement of Account", 40, 200)] },
        { text: "Date Description Debit Credit Balance", cells: [cell("Date", 40, 30), cell("Description", 110, 70), cell("Debit", 330, 30), cell("Credit", 420, 34), cell("Balance", 510, 44)] },
        { text: "Nov 15 PAYROLL CREDIT 30,000.00 45,000.00", cells: [cell("Nov 15", 40, 34), cell("PAYROLL CREDIT", 110, 90), cell("30,000.00", 400, 54), cell("45,000.00", 500, 54)] },
        { text: "Nov 16 ATM WITHDRAWAL 2,000.00 43,000.00", cells: [cell("Nov 16", 40, 34), cell("ATM WITHDRAWAL", 110, 90), cell("2,000.00", 312, 48), cell("43,000.00", 500, 54)] }
    ];
    const read = plain(sb.get(`parseStatementLines(${JSON.stringify(lines)}, { today: ${TODAY} })`));
    assert.deepEqual(read.rows.map(r => [r.details, r.amount, r.direction]), [
        ["Payroll Credit", 30000, "in"],
        ["ATM Withdrawal", 2000, "out"]
    ]);
});

test("comparing with the demo: recorded lines (the card payment too) drop out, 3 new ones stay", async () => {
    const sb = await openDemo();
    const rows = sb.get(`parseStatementLines(${JSON.stringify(BDO_LINES)}, { today: ${TODAY} }).rows`);
    sb.run(`__rows = ${JSON.stringify(plain(rows))}`);
    const result = plain(sb.get(`compareStatementRows(__rows, "ACC_DEMO_BDO", appData.transactions, { isCard: true })`));
    // The ₱9,500 payment matches the recorded BPI to BDO payment.
    assert.equal(result.cardPayments, 0);
    assert.equal(result.recorded, 8);
    assert.deepEqual(result.toCheck.map(r => r.details), ["Grab Makati", "Mercury Drug Ortigas", "Shopee PH"]);
});

test("an unrecorded card payment is left out, not listed as money in", async () => {
    const sb = await openDemo();
    const result = plain(sb.get(`compareStatementRows([{ date: "2026-11-27", details: "PAYMENT - THANK YOU", amount: 4321, direction: "in" }], "ACC_DEMO_BDO", appData.transactions, { isCard: true })`));
    assert.equal(result.cardPayments, 1);
    assert.equal(result.toCheck.length, 0);
});

test("a line from before the account's first activity is already in the starting balance", async () => {
    const sb = await openDemo();
    const result = plain(sb.get(`compareStatementRows([{ date: "2020-01-05", details: "OLD SHOP", amount: 999, direction: "out" }], "ACC_DEMO_BDO", appData.transactions, { isCard: true })`));
    assert.equal(result.beforeStart, 1);
    assert.equal(result.toCheck.length, 0);
});

test("to-check list: added once, kept on importing again, one tap saves the expense", async () => {
    const sb = await openDemo();
    const rows = [
        { date: "2026-11-22", details: "Mercury Drug Ortigas", amount: 1245.5, direction: "out" },
        { date: "2026-11-26", details: "Shopee PH", amount: 2310, direction: "out" }
    ];
    const first = sb.get(`addStatementItems({ rows: ${JSON.stringify(rows)}, accountId: "ACC_DEMO_BDO", sourceName: "BDO" })`);
    const again = sb.get(`addStatementItems({ rows: ${JSON.stringify(rows)}, accountId: "ACC_DEMO_BDO", sourceName: "BDO" })`);
    assert.equal(first, 2);
    assert.equal(again, 0);
    assert.equal(sb.get("getStatementTodo().length"), 2);

    sb.run("renderStatementInboxCard()");
    const card = sb.get(`document.getElementById("statementInbox").innerHTML`);
    assert.match(card, /2 to check from your BDO statement/);
    assert.match(card, /One tap each to confirm/);

    const shopee = plain(sb.get(`getStatementTodo().find(i => i.details === "Shopee PH")`));
    // Shopping, from the demo's past Shopee/Lazada-style expenses or left to choose.
    sb.run(`setStatementItem(${JSON.stringify(shopee.id)}, { category: "Shopping" })`);
    const before = sb.apiCalls.length;
    await sb.run(`addStatementItem(${JSON.stringify(shopee.id)})`);
    const call = sb.apiCalls.slice(before).find(c => /addTransaction/.test(String(c.url) + String(c.options && c.options.body)));
    assert.ok(call, "addTransaction was called");
    const body = String(call.url) + String(call.options && call.options.body);
    assert.match(body, /Shopee/);
    assert.match(body, /2310/);
    assert.match(body, /ACC_DEMO_BDO/);
    assert.equal(sb.get("getStatementTodo().length"), 1);
    assert.equal(sb.get(`getStatementInbox().items.find(i => i.details === "Shopee PH").status`), "added");

    const mercury = plain(sb.get("getStatementTodo()[0]"));
    sb.run(`skipStatementItem(${JSON.stringify(mercury.id)})`);
    assert.equal(sb.get("getStatementTodo().length"), 0);
    sb.run("renderStatementInboxCard()");
    assert.equal(sb.get(`document.getElementById("statementInbox").innerHTML`), "");
    sb.run(`restoreStatementItem(${JSON.stringify(mercury.id)})`);
    assert.equal(sb.get("getStatementTodo().length"), 1);
});

test("an item with no category can't be added until one is picked", async () => {
    const sb = await openDemo();
    sb.get(`addStatementItems({ rows: [{ date: "2026-11-26", details: "ZZQX UNKNOWN", amount: 10, direction: "out" }], accountId: "ACC_DEMO_BDO", sourceName: "BDO" })`);
    const item = plain(sb.get("getStatementTodo()[0]"));
    assert.equal(item.category, "");
    const before = sb.apiCalls.length;
    await sb.run(`addStatementItem(${JSON.stringify(item.id)})`);
    assert.equal(sb.apiCalls.length, before);
    assert.equal(sb.get("getStatementTodo().length"), 1);
});

test("known places get the category used before", async () => {
    const sb = await openDemo();
    const cat = sb.get(`suggestStatementCategory({ details: "Jollibee SM Megamall", amount: 300, direction: "out" })`);
    assert.equal(cat, "Dining Out");
});

test("the import sheet opens from Record Activity and the quick entry sheet", () => {
    const fs = require("fs");
    const path = require("path");
    const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
    assert.match(html, /onclick="openStatementImport\(\)"/);
    assert.match(html, /id="statementInbox"/);
    const quick = fs.readFileSync(path.join(__dirname, "..", "quickEntry.js"), "utf8");
    assert.match(quick, /openStatementImport\(\)/);
});

test("well-known PH shops get one of your own categories", async () => {
    const sb = await openDemo();
    const pick = details => sb.get(`suggestStatementCategory({ details: ${JSON.stringify(details)}, amount: 100, direction: "out" })`);
    assert.equal(pick("Shopee PH"), "Shopping");
    assert.equal(pick("Petron Edsa"), "Fuel");
    assert.equal(pick("Meralco Online"), "Electricity");
});
