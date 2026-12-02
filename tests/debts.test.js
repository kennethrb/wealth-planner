// Debts (debts.js, debtsUi.js) and the protection fixes that came
// with them: card statements, loans and one-time debts held by
// Safe to Spend; cash needs; the next-payday check; the one
// purchase answer; Bill arrived; and Code.gs saveDebtSetup.
//
// The household looks like a real one: payday on the 15th, a
// credit card with a statement on the 12th due on the 3rd, a
// house loan due on the 22nd. Today: 2 Dec 2026 (pay cycle
// 15 Nov to 14 Dec).
//
// Run: node --test tests/*.test.js

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { createSandbox } = require("./harness");
const { account, bill, tx, sheetDate } = require("./scenarios");

const TODAY = "2026-12-02T10:00:00";
const plain = value => JSON.parse(JSON.stringify(value));

function household({ cardSetUp = true, plan = "FULL", loanSetUp = true, extraTx = [], extraBills = [], extraAccounts = [] } = {}) {
    const card = account("ACC_CC", "Security Bank Credit", "Credit Card", "Liability", 0, cardSetUp ? {
        debtKind: "CARD", statementDay: 12, debtDueDay: 3, payPlan: plan,
        minimumPercent: 0, payFromAccountId: "ACC_CHK"
    } : {});
    const loan = account("ACC_HL", "Housing Loan", "Housing Loan", "Liability", 650000, loanSetUp ? {
        debtKind: "LOAN", debtDueDay: 22, payPlan: "FIXED", paymentAmount: 16395.83, payFromAccountId: "ACC_CHK"
    } : {});
    const cardBill = { ...bill("RB_CC", "Security Bank Credit payment", "DEBT", "Debt", 0, 3), transferToAccountId: "ACC_CC", amountType: "Statement" };
    const loanBill = { ...bill("RB006", "House Loan", "DEBT", "Debt", 16395.83, 22), transferToAccountId: "ACC_HL" };
    return {
        accounts: [
            account("ACC_CHK", "Security Bank Debit", "Checking", "Asset", 60000),
            card,
            loan,
            ...extraAccounts
        ],
        recurringBills: [
            ...(cardSetUp ? [cardBill] : []),
            loanBill,
            bill("RB001", "House Rent", "BILL", "Expense", 3000, 1),
            ...extraBills
        ],
        transactions: [
            // Card charges after the Nov 12 statement (on the Dec 12 one).
            tx(sheetDate(2026, 11, 15), 1748.99, "Expense", "ACC_CC", { Details: "PLDT" }),
            tx(sheetDate(2026, 11, 15), 8255.61, "Expense", "ACC_CC", { Details: "Shopee" }),
            // Rent already paid this cycle.
            tx(sheetDate(2026, 11, 16), 3000, "Expense", "ACC_CHK", { Details: "House Rent", recurringBillId: "RB001" }),
            ...extraTx
        ],
        goals: []
    };
}

async function open(data, today = TODAY) {
    const sb = createSandbox({ today });
    sb.load(data);
    sb.setView(2026, "Dec");
    await sb.refresh();
    return sb;
}

// ---------- cards ----------

test("card: a statement with nothing on it holds nothing, the next one waits for its due date", async () => {
    const sb = await open(household());
    // Nov 12 statement: no charges yet, so ₱0 due on Dec 3.
    const due = plain(sb.get(`getDebtDueInCycle(getAccountById("ACC_CC"))`));
    assert.equal(due.amountDue, 0);
    assert.equal(due.left, 0);
    assert.equal(sb.get(`isBillPaidThisCycle(appData.recurringBills[0])`), true);
    // The Nov 15 charges are on the Dec 12 statement, due Jan 3:
    // after payday, so today's money isn't held for them.
    const safe = sb.get("getSafeToSpend()");
    assert.equal(safe.protectedBills, 16395.83);
    // ...but the next-payday check counts them.
    const next = plain(sb.get("getNextPaydayCheck()"));
    const cardItem = next.items.find(i => i.name === "Security Bank Credit payment");
    assert.equal(cardItem.amount, 10004.6);
    assert.equal(cardItem.estimate, true, "the Dec 12 statement hasn't closed yet");
    assert.equal(new Date(cardItem.dueDate).getDate(), 3);
});

test("card: charges before the statement day are held until paid", async () => {
    const data = household({
        extraTx: [tx(sheetDate(2026, 11, 5), 5000, "Expense", "ACC_CC", { Details: "Lazada" })]
    });
    const sb = await open(data);
    const due = plain(sb.get(`getDebtDueInCycle(getAccountById("ACC_CC"))`));
    assert.equal(due.amountDue, 5000);
    assert.equal(due.left, 5000);
    assert.equal(new Date(due.dueDate).getDate(), 3);
    assert.equal(sb.get("getSafeToSpend().protectedBills"), 5000 + 16395.83);

    // Paying it TO the card covers it.
    data.transactions.push(tx(sheetDate(2026, 11, 28), 5000, "Debt", "ACC_CHK", { transferToAccountId: "ACC_CC", Details: "Card payment" }));
    const paid = await open(data);
    assert.equal(paid.get(`getDebtDueInCycle(getAccountById("ACC_CC")).left`), 0);
    assert.equal(paid.get("getSafeToSpend().protectedBills"), 16395.83);
});

test("card: minimum plan holds about 3%, at least ₱500, as an estimate", async () => {
    const data = household({
        plan: "MINIMUM",
        extraTx: [tx(sheetDate(2026, 11, 5), 30000, "Expense", "ACC_CC", { Details: "Laptop" })]
    });
    const sb = await open(data);
    const due = plain(sb.get(`getDebtDueInCycle(getAccountById("ACC_CC"))`));
    assert.equal(due.amountDue, 900);
    assert.equal(due.estimate, true);
    assert.equal(sb.get(`getPlanAmount(getDebtSetup(getAccountById("ACC_CC")), 4000).amount`), 500);
});

test("card: a checked statement amount wins over the replayed one", async () => {
    const data = household({
        extraTx: [tx(sheetDate(2026, 11, 5), 5000, "Expense", "ACC_CC", { Details: "Lazada" })]
    });
    data.accounts[1].lastStatementDate = "2026-11-12";
    data.accounts[1].lastStatementAmount = 5250;
    const sb = await open(data);
    assert.equal(sb.get(`getDebtDueInCycle(getAccountById("ACC_CC")).left`), 5250);
});

test("card not set up: nothing changes", async () => {
    const sb = await open(household({ cardSetUp: false }));
    assert.equal(sb.get(`getDebtForBill({ billId: "X", transferToAccountId: "ACC_CC" })`), null);
    assert.deepEqual(plain(sb.get("getDebtsToSetUp().map(a => a.accountId)")), ["ACC_CC"]);
});

// ---------- loans and one-time debts ----------

test("loan: the monthly payment is held, a part payment holds the rest", async () => {
    const data = household();
    data.transactions.push(tx(sheetDate(2026, 11, 20), 10000, "Debt", "ACC_CHK", { transferToAccountId: "ACC_HL", Details: "House Loan part" }));
    const sb = await open(data);
    const due = plain(sb.get(`getDebtDueInCycle(getAccountById("ACC_HL"))`));
    assert.equal(due.amountDue, 16395.83);
    assert.equal(due.paid, 10000);
    assert.equal(due.left, 6395.83);
    assert.equal(sb.get(`getProtectedBillAmount(appData.recurringBills[1])`), 6395.83);
});

test("one-time debt: held once its date is before payday, not before", async () => {
    const tita = due => account("ACC_TITA", "Loan from Tita", "Other Debt", "Liability", 15000, {
        debtKind: "ONE_TIME", debtDueDate: due, payFromAccountId: "ACC_CHK"
    });
    const titaBill = { ...bill("RB_T", "Tita payment", "DEBT", "Debt", 15000, 10), transferToAccountId: "ACC_TITA" };
    const soon = await open(household({ extraAccounts: [tita("2026-12-10")], extraBills: [titaBill] }));
    assert.equal(soon.get(`getProtectedBillAmount(appData.recurringBills.find(b => b.billId === "RB_T"))`), 15000);
    assert.ok(soon.get(`getOutstandingCycleBills().some(b => b.billId === "RB_T")`));

    const later = await open(household({ extraAccounts: [tita("2027-02-10")], extraBills: [titaBill] }));
    assert.ok(!later.get(`getOutstandingCycleBills().some(b => b.billId === "RB_T")`));
    // A one-time debt isn't a monthly cost.
    assert.equal(later.get("getCommitmentSummary().protectedDebt"), 16395.83 + 0);
});

test("payoff goal paid by its loan bill isn't counted again", async () => {
    const data = household();
    data.goals = [{
        goalId: "G_HOUSE", goal: "Pay off the house", target: 787000, current: 0,
        monthlyContribution: 16395.83, goalMode: "PROTECTED", protectionRole: "COMMITTED",
        goalAccountId: "ACC_HL", status: "ACTIVE"
    }];
    const sb = await open(data);
    assert.equal(sb.get("getCommitmentSummary().goalFunding"), 0);
    assert.equal(sb.get(`isPaidByDebtBill(appData.goals[0])`), true);
});

// ---------- cash needs, next payday ----------

test("cash needs: held at their usual amount less what you spent, and can be turned off", async () => {
    const need = { ...bill("RB_GAS", "Gas", "CASH_REQUIREMENT", "Expense", 1000, 13), budgetPosition: "Gas" };
    const data = household({
        extraBills: [need],
        extraTx: [tx(sheetDate(2026, 11, 25), 400, "Expense", "ACC_CHK", { budgetPosition: "Gas", Details: "Petron" })]
    });
    const sb = await open(data);
    const t1 = plain(sb.get("getTier1Protection()"));
    assert.equal(t1.cashNeedsHeld, 600);
    const before = sb.get("getSafeToSpend().safeToSpend");
    sb.run(`setCashNeedHeld("RB_GAS", false)`);
    assert.equal(sb.get("getTier1Protection().cashNeedsHeld"), 0);
    assert.equal(Math.round(sb.get("getSafeToSpend().safeToSpend") - before), 600);
});

test("next payday: a pay too small for the bills after it is held now", async () => {
    const sb = await open(household());
    // No take-home pay yet: the check asks for it and holds nothing.
    assert.equal(sb.get("getNextPaydayCheck().needsTakeHome"), true);
    assert.equal(sb.get("getSafeToSpend().nextPayShortfall"), 0);

    sb.run(`saveProfile({ ...(getSavedProfile() || {}), takeHome: 20000 })`);
    const check = plain(sb.get("getNextPaydayCheck()"));
    // House loan 16,395.83 + card 10,004.60 + rent 3,000.
    assert.equal(check.total, 29400.43);
    assert.equal(check.shortfall, 9400.43);
    assert.equal(sb.get("getSafeToSpend().nextPayShortfall"), 9400.43);
    assert.match(sb.run("renderNextPayLine()"), /short of what's due after it/);
});

// ---------- the one purchase answer, Bill arrived ----------

test("purchase: Yes, Wait for bill, Tight and No from one Safe to Spend", async () => {
    const meralco = { ...bill("RB004", "Meralco", "BILL", "Expense", 6000, 10), amountType: "Variable" };
    const sb = await open(household({ extraBills: [meralco] }));
    const safe = sb.get("getSafeToSpend().safeToSpend");
    assert.equal(sb.get(`evaluatePurchase(1000).verdict`), "YES");
    // Leaves less than a fifth of the Meralco estimate.
    assert.equal(sb.get(`evaluatePurchase(${safe - 500}).verdict`), "WAIT_FOR_BILL");
    assert.equal(sb.get(`evaluatePurchase(${safe + 100}).verdict`), "TIGHT");
    assert.equal(sb.get(`evaluatePurchase(${safe + 100000}).verdict`), "NO");
    // The Purchase Evaluator and Ask say the same.
    await sb.run(`loadPurchaseEvaluator(${safe - 500})`);
    assert.equal(sb.get("qaPurchase.verdict"), "WAIT_FOR_BILL");
    const ask = sb.get(`answerAdvisorQuestion("Can I afford a ₱${Math.round(safe - 500)} phone?")`);
    assert.equal(ask.badge, "Wait for bill");

    // The bill arrives: the real amount is held, no more waiting.
    sb.run(`Object.assign(appData.recurringBills.find(b => b.billId === "RB004"), { billedAmount: 6100, billedDueDate: "2026-12-10" })`);
    assert.equal(sb.get(`getProtectedBillAmount(appData.recurringBills.find(b => b.billId === "RB004"))`), 6100);
    assert.equal(sb.get(`isEstimateBill(appData.recurringBills.find(b => b.billId === "RB004"))`), false);
});

test("Home: the Safe to Spend card counts goal money in what's set aside and offers the purchase check", async () => {
    const sb = await open(household());
    const card = sb.run(`renderSafeToSpendCard({ safeToSpend: getSafeToSpend().safeToSpend }, getCurrentPayCycle(), { label: "Spare Cash", value: "₱0", tone: "neutral", note: "" })`);
    assert.match(card, /Set aside for bills and goals/);
    assert.match(card, /Can I buy this\?/);
});

// ---------- engines once per redraw ----------

test("engines run once per redraw, and fresh outside it", async () => {
    const sb = await open(household());
    sb.run(`startEngineMemo()`);
    const a = sb.get("getCapitalPosition()");
    const b = sb.get("getCapitalPosition()");
    assert.equal(sb.run("getCapitalPosition() === getCapitalPosition()"), true);
    sb.run(`endEngineMemo()`);
    assert.equal(sb.run("getCapitalPosition() === getCapitalPosition()"), false);
    assert.equal(a.excessCash, b.excessCash);
});

// ---------- Code.gs ----------

function codeGs() {
    const sheets = {};
    const makeSheet = (name, values) => {
        const sheet = {
            values,
            getLastColumn: () => Math.max(...sheet.values.map(r => r.length)),
            getLastRow: () => sheet.values.length,
            getDataRange: () => ({ getValues: () => sheet.values.map(row => row.slice()) }),
            setFrozenRows() {},
            getRange: (row, col, rows = 1, cols = 1) => {
                const range = {
                    getValues: () => Array.from({ length: rows }, (_, r) =>
                        Array.from({ length: cols }, (_, c) => (sheet.values[row - 1 + r] || [])[col - 1 + c] ?? "")),
                    setValue: value => { sheet.values[row - 1][col - 1] = value; return range; },
                    setValues: grid => {
                        grid.forEach((line, r) => line.forEach((v, c) => {
                            sheet.values[row - 1 + r] = sheet.values[row - 1 + r] || [];
                            sheet.values[row - 1 + r][col - 1 + c] = v;
                        }));
                        return range;
                    },
                    setFontWeight: () => range,
                    setNumberFormat: () => range
                };
                return range;
            },
            appendRow: row => sheet.values.push(row.slice())
        };
        sheets[name] = sheet;
        return sheet;
    };
    makeSheet("Accounts", [
        ["Account ID", "Account Name", "Type", "Asset Class", "Opening Balance", "Active", "Net Worth Type"],
        ["ACC_CHK", "Security Bank Debit", "Checking", "Checking", 60000, "Yes", "Asset"],
        ["ACC_CC", "Security Bank Credit", "Credit Card", "Credit Card", 0, "Yes", "Liability"],
        ["ACC_HL", "Housing Loan", "Housing Loan", "Housing Loan", 787000, "Yes", "Liability"]
    ]);
    makeSheet("Transactions", [["Transaction ID", "Date", "Amount", "Details", "Budget Type", "Budget Position", "Account", "Account ID", "Transfer To Account", "Transfer To Account ID", "Recurring Bill ID"]]);
    makeSheet("RecurringBills", [
        ["Bill ID", "Bill Name", "Commitment Type", "Budget Type", "Budget Position", "Amount Type", "Default Amount", "Due Day", "Account", "Account ID", "Active"],
        ["RB004", "Meralco", "BILL", "Expense", "Electricity", "Variable", 5000, 1, "Security Bank Debit", "ACC_CHK", true],
        ["RB006", "House Loan", "DEBT", "Debt", "Housing Loan", "Fixed", 16395.83, 22, "Security Bank Debit", "ACC_CHK", true]
    ]);
    const book = {
        getSheetByName: name => sheets[name] || null,
        insertSheet: name => makeSheet(name, [[]]),
        getId: () => "TEST_ID"
    };
    const context = {
        console, Date, Math, JSON, Object, Array, String, Number,
        PropertiesService: { getScriptProperties: () => ({ getProperty: key => (key === "ACCESS_KEY" ? null : "SHEET_ID") }) },
        SpreadsheetApp: { openById: () => book },
        ContentService: { MimeType: { JSON: "json" }, createTextOutput: text => ({ getContent: () => text, setMimeType() { return this; } }) },
        LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
        Session: { getScriptTimeZone: () => "Asia/Manila" },
        Utilities: { getUuid: () => "id-" + Math.random().toString(36).slice(2, 8), formatDate: () => "2026-12-02" },
        Logger: { log() {} }
    };
    vm.createContext(context);
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "Code.gs"), "utf8"), context);
    const post = body => JSON.parse(context.doPost({ postData: { contents: JSON.stringify(body) } }).getContent());
    const table = name => {
        const [head, ...rows] = sheets[name].values;
        return rows.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
    };
    return { post, table };
}

test("Code.gs: saveDebtSetup saves the card and makes its one payment bill", () => {
    const { post, table } = codeGs();
    const answer = post({
        action: "saveDebtSetup", mode: "TEST", accountId: "ACC_CC",
        debtKind: "CARD", statementDay: "12", dueDay: "3", payPlan: "FULL",
        payFromAccountId: "ACC_CHK", category: "Credit Card Payment"
    });
    assert.equal(answer.success, true);
    const card = table("Accounts").find(r => r["Account ID"] === "ACC_CC");
    assert.equal(card["Debt Kind"], "CARD");
    assert.equal(card["Statement Day"], 12);
    assert.equal(card["Due Day"], 3);
    assert.equal(card["Pay Plan"], "FULL");
    const bills = table("RecurringBills").filter(r => r["Transfer To Account ID"] === "ACC_CC");
    assert.equal(bills.length, 1);
    assert.equal(bills[0]["Bill ID"], answer.billId);
    assert.equal(bills[0]["Commitment Type"], "DEBT");
    assert.equal(bills[0]["Amount Type"], "Statement");
    assert.equal(bills[0]["Due Day"], 3);
    assert.equal(bills[0]["Account ID"], "ACC_CHK");

    // Saving again changes the same bill, never a second one.
    post({ action: "saveDebtSetup", mode: "TEST", accountId: "ACC_CC", debtKind: "CARD", dueDay: "5", payFromAccountId: "ACC_CHK" });
    const again = table("RecurringBills").filter(r => r["Transfer To Account ID"] === "ACC_CC");
    assert.equal(again.length, 1);
    assert.equal(again[0]["Due Day"], 5);
});

test("Code.gs: a loan links its existing bill; assets and bad values are refused", () => {
    const { post, table } = codeGs();
    const answer = post({
        action: "saveDebtSetup", mode: "TEST", accountId: "ACC_HL", debtKind: "LOAN",
        dueDay: "22", paymentAmount: "16395.83", billAmount: "16395.83",
        payFromAccountId: "ACC_CHK", linkBillId: "RB006"
    });
    assert.equal(answer.billId, "RB006");
    const loanBill = table("RecurringBills").find(r => r["Bill ID"] === "RB006");
    assert.equal(loanBill["Transfer To Account ID"], "ACC_HL");
    assert.equal(table("RecurringBills").length, 2, "no new bill");

    const asset = post({ action: "saveDebtSetup", mode: "TEST", accountId: "ACC_CHK", debtKind: "CARD" });
    assert.equal(asset.success, false);

    post({ action: "saveDebtSetup", mode: "TEST", accountId: "ACC_HL", debtKind: "NOPE", statementDay: "40", saveBill: "0" });
    const loan = table("Accounts").find(r => r["Account ID"] === "ACC_HL");
    assert.equal(loan["Debt Kind"], "LOAN", "a bad kind is ignored");
    assert.equal(loan["Statement Day"], "", "a day past 31 is ignored");
});

test("Code.gs: Bill arrived keeps the real amount with its due date, blank clears it", () => {
    const { post, table } = codeGs();
    assert.equal(post({ action: "saveBillArrived", mode: "TEST", billId: "RB004", amount: "6135.80", dueDate: "2027-01-01" }).success, true);
    let meralco = table("RecurringBills").find(r => r["Bill ID"] === "RB004");
    assert.equal(meralco["Billed Amount"], 6135.8);
    assert.equal(meralco["Billed Due Date"], "'2027-01-01");
    assert.equal(post({ action: "saveBillArrived", mode: "TEST", billId: "RB004", amount: "-5" }).success, false);
    post({ action: "saveBillArrived", mode: "TEST", billId: "RB004", amount: "" });
    meralco = table("RecurringBills").find(r => r["Bill ID"] === "RB004");
    assert.equal(meralco["Billed Amount"], "");
});

test("set up: a loan finds the bill its payments already went to", async () => {
    const data = household({ loanSetUp: false });
    const loanBill = data.recurringBills.find(b => b.billId === "RB006");
    loanBill.transferToAccountId = "";
    loanBill.budgetPosition = "House Payment";
    data.transactions.push(tx(sheetDate(2026, 10, 22), 16395.83, "Debt", "ACC_CHK", { transferToAccountId: "ACC_HL", recurringBillId: "RB006", Details: "House Loan" }));
    const sb = await open(data);
    const s = plain(sb.get(`suggestDebtSetup(getAccountById("ACC_HL"))`));
    assert.equal(s.linkBillId, "RB006");
    assert.equal(s.kind, "LOAN");
    assert.equal(s.paymentAmount, 16395.83);
    assert.equal(s.dueDay, 22);
});

// ---------- feedback after testing (Dec 2) ----------

test("cash needs: activity named like the item counts too, and a paid item holds nothing", async () => {
    const allowance = { ...bill("RB_PA", "Parent Allowance", "CASH_REQUIREMENT", "Expense", 3000, 15), budgetPosition: "Family Support" };
    const gas = { ...bill("RB_GAS", "Gas", "CASH_REQUIREMENT", "Expense", 1000, 13), budgetPosition: "Gas", amountType: "Variable" };
    const data = household({
        extraBills: [allowance, gas],
        extraTx: [
            tx(sheetDate(2026, 11, 15), 3000, "Expense", "ACC_CHK", { budgetPosition: "Family", Details: "Parent allowance Nov" }),
            tx(sheetDate(2026, 11, 20), 700, "Expense", "ACC_CHK", { budgetPosition: "Transport", Details: "Gas - Petron" }),
            tx(sheetDate(2026, 11, 21), 900, "Expense", "ACC_CHK", { budgetPosition: "Transport", Details: "Gasoline is not gas" })
        ]
    });
    const sb = await open(data);
    const needs = plain(sb.get("getCycleCashNeeds().map(n => ({ name: n.name, spent: n.spent, left: n.left }))"));
    const pa = needs.find(n => n.name === "Parent Allowance");
    assert.equal(pa.spent, 3000);
    assert.equal(pa.left, 0);
    // "Gas - Petron" and "...not gas" both name it; "Gasoline" alone wouldn't.
    assert.equal(needs.find(n => n.name === "Gas").spent, 1600);
    // A cash need is a budget, never an Estimate waiting for a bill.
    assert.equal(sb.get(`isEstimateBill(appData.recurringBills.find(b => b.billId === "RB_GAS"))`), false);
});

test("card bill in Plan: with nothing due now it shows the next statement so far", async () => {
    const sb = await open(household());
    const view = plain(sb.get(`getDebtBillPlanView(appData.recurringBills[0])`));
    assert.equal(view.amount, 10004.6);
    assert.equal(view.next, true);
    assert.equal(new Date(view.dueDate).getDate(), 3);
    assert.match(sb.get(`renderDebtBillTag(appData.recurringBills[0])`), /next due Jan 3/);
});

test("emergency target is months of costs, even with an Emergency goal", async () => {
    const data = household();
    data.goals = [{ goalId: "G_EF", goal: "Emergency Fund", target: 150000, current: 100000, goalMode: "VIRTUAL", protectionRole: "EMERGENCY", status: "ACTIVE" }];
    const sb = await open(data);
    const position = plain(sb.get("getCapitalPosition()"));
    assert.equal(position.targetFromGoal, false);
    assert.equal(position.bufferTarget, position.suggestedTarget);
    assert.ok(position.bufferTarget > 0);
    assert.equal(position.emergencyGoalTarget, 150000);
});

test("money profile: a suggested goal you already have shows as added and isn't added twice", async () => {
    const data = household();
    data.goals = [{ goalId: "G_H", goal: "House down payment", target: 787000, current: 0, goalMode: "VIRTUAL", status: "ACTIVE" },
        { goalId: "G_R", goal: "Retirement Fund", target: 1000000, current: 0, goalMode: "VIRTUAL", status: "ACTIVE" }];
    const sb = await open(data);
    sb.run(`setupState = buildSetupState({})`);
    const html = sb.get("renderSetupGoals()");
    assert.match(html, /House down payment · added/);
    assert.match(html, /Retirement · added/);
    assert.doesNotMatch(html, /Travel · added/);
    // Another name for the same thing counts too.
    sb.run(`setupState.goals.push({ goalId: "G_J", name: "Japan Trip", target: 150000, current: 0, isNew: false })`);
    assert.match(sb.get("renderSetupGoals()"), /Travel · added/);
    sb.run("setupToggleSuggestion(0)");
    assert.equal(sb.get("setupState.goals.filter(g => g.isNew).length"), 0);
});

// ---------- cash need sheet (Dec 2): skip one pay period, pick categories ----------

test("cash needs: skipping holds nothing until payday, keeps the next-pay plan, then comes back", async () => {
    const market = { ...bill("RB_WM", "Wet Market", "CASH_REQUIREMENT", "Expense", 2000, 13), budgetPosition: "Wet Market" };
    const data = household({ extraBills: [market] });
    const sb = await open(data);
    const nextBefore = sb.get("getNextPaydayCheck().total");
    const safeBefore = sb.get("getSafeToSpend().safeToSpend");
    sb.run(`setCashNeedSkipped("RB_WM", true)`);
    await sb.refresh();
    assert.equal(sb.get("getTier1Protection().cashNeedsHeld"), 0);
    assert.equal(Math.round(sb.get("getSafeToSpend().safeToSpend") - safeBefore), 2000, "exactly the one item, not twice");
    assert.equal(sb.get("getNextPaydayCheck().total"), nextBefore, "the next pay still plans for it");
    const need = plain(sb.get(`getCycleCashNeeds(getCurrentPayCycle(), { includeOff: true }).find(n => n.billId === "RB_WM")`));
    assert.equal(need.skipped, true);
    sb.run("openSafeToSpendBreakdown()");
    assert.match(sb.elements.detailSheetBody.innerHTML, /Skipped until Dec 15/);

    // Next pay period: held again without doing anything.
    const saved = sb.get(`localStorage.getItem("wpCashNeedSkips")`);
    assert.ok(saved);
    const later = createSandbox({ today: "2026-12-16T10:00:00" });
    later.run(`localStorage.setItem("wpCashNeedSkips", ${JSON.stringify(saved)})`);
    later.load(data);
    later.setView(2026, "Dec");
    await later.refresh();
    assert.equal(later.get(`isCashNeedSkipped(appData.recurringBills.find(b => b.billId === "RB_WM"))`), false);
});

test("cash needs: categories you add count toward it, and the sheet shows them", async () => {
    const market = { ...bill("RB_WM", "Wet Market", "CASH_REQUIREMENT", "Expense", 2000, 13), budgetPosition: "Wet Market" };
    const data = household({
        extraBills: [market],
        extraTx: [tx(sheetDate(2026, 11, 22), 1450, "Expense", "ACC_CHK", { budgetPosition: "Groceries", Details: "Puregold" })]
    });
    data.categories = [
        { categoryId: "C1", budgetType: "Expense", categoryName: "Wet Market" },
        { categoryId: "C2", budgetType: "Expense", categoryName: "Groceries" },
        { categoryId: "C3", budgetType: "Income", categoryName: "Salary" }
    ];
    const sb = await open(data);
    const spent = () => sb.get(`getCycleCashNeeds().find(n => n.billId === "RB_WM").spent`);
    assert.equal(spent(), 0);
    await sb.run(`toggleCashNeedCategory("RB_WM", "Groceries")`);
    assert.equal(spent(), 1450);
    assert.equal(sb.get(`getCycleCashNeeds().find(n => n.billId === "RB_WM").left`), 550);
    const html = sb.get(`renderCashNeedBody("RB_WM")`);
    assert.match(html, /Counts spending in/);
    assert.match(html, /cn-chip on[^"]*" aria-pressed="true"[^>]*data-name="Groceries"/);
    assert.doesNotMatch(html, /Salary/, "income categories aren't offered");
    assert.match(html, /Skip until Dec 15/);
    await sb.run(`toggleCashNeedCategory("RB_WM", "Groceries")`);
    assert.equal(spent(), 0);
});
