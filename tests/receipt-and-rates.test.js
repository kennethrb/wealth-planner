// Scan Receipt (read, check, save) and real card and loan
// interest rates used by the Debt Reduction card and Ask the
// advisor.
//
// Run: node --test tests/

const test = require("node:test");
const assert = require("node:assert/strict");
const { createSandbox } = require("./harness");
const { SCENARIOS, account, bill, tx, sheetDate } = require("./scenarios");

function household() {
    const spend = (m, d, amount, category, details, accountId = "ACC_CHK") =>
        tx(sheetDate(2026, m, d), amount, "Expense", accountId, { budgetPosition: category, Details: details });
    return {
        accounts: [
            account("ACC_CHK", "Checking", "Checking", "Asset", 420000),
            account("ACC_GC", "GCash", "E-Wallet", "Asset", 8000),
            account("ACC_BPI", "BPI Credit Card", "Credit Card", "Liability", 42300),
            account("ACC_CAR", "Car Loan", "Car Loan", "Liability", 300000)
        ],
        categories: [
            { categoryName: "Dining Out", budgetType: "Expense" },
            { categoryName: "Groceries", budgetType: "Expense" },
            { categoryName: "Health", budgetType: "Expense" },
            { categoryName: "Salary", budgetType: "Income" }
        ],
        recurringBills: [
            bill("BILL3", "Car Loan", "DEBT", "Debt", 15000, 5),
            bill("BILL5", "BPI Credit Card", "DEBT", "Debt", 5000, 28)
        ],
        transactions: [
            tx(sheetDate(2026, 11, 15), 120000, "Income", "ACC_CHK", { Details: "Salary", budgetPosition: "Salary" }),
            spend(10, 20, 4500, "Groceries", "Puregold"),
            spend(11, 2, 640, "Dining Out", "Jollibee", "ACC_GC"),
            spend(11, 12, 5210, "Groceries", "SM Supermarket"),
            spend(11, 14, 380, "Groceries", "7-Eleven", "ACC_GC"),
            spend(11, 16, 1245.5, "Dining Out", "Manam", "ACC_GC")
        ],
        goals: []
    };
}

async function open(data = household()) {
    const sb = createSandbox();
    sb.load(typeof data === "function" ? data() : data);
    sb.setView(2026, "Nov");
    await sb.refresh();
    return sb;
}

const parse = (sb, text) => sb.get(`parseReceiptText(${JSON.stringify(text)})`);

// ---------- Reading a receipt ----------

const JOLLIBEE = `
JOLLIBEE
Jollibee Foods Corporation
Operated by: Golden Bee Foods Inc.
VAT REG TIN 000-123-456-00000
123 Ortigas Ave., Pasig City
OFFICIAL RECEIPT
Date: 11/19/2026  Time: 12:41 PM
1 Chickenjoy 1pc w/ Rice     99.00
2 Jolly Spaghetti           130.00
1 Yumburger                  45.00
SUBTOTAL                    274.00
VATable Sales               244.64
VAT Amount                   29.36
TOTAL                       274.00
CASH                      1,000.00
CHANGE                      726.00
`;

test("reads the total paid, not cash handed over, change or VAT", async () => {
    const sb = await open();
    const r = parse(sb, JOLLIBEE);
    assert.equal(r.amount, 274);
    assert.equal(r.found.amount, true);
    assert.equal(r.merchant, "Jollibee");
    assert.equal(r.date, "2026-11-19");
    assert.equal(r.found.date, true);
});

test("AMOUNT DUE beats TOTAL, and an amount on the next line is found", async () => {
    const sb = await open();
    let r = parse(sb, "CORNER BAKESHOP\nTotal Items: 3\nTOTAL 1,250.00\nLess: SC Discount 50.00\nAMOUNT DUE\nP1,200.00\nNov 18, 2026");
    assert.equal(r.amount, 1200);
    assert.equal(r.merchant, "Corner Bakeshop");
    assert.equal(r.date, "2026-11-18");

    // OCR often swaps the decimal point for a comma.
    r = parse(sb, "Total Amount Due  2 345,50");
    assert.equal(r.amount, 2345.5);
});

test("store name skips receipt headers and addresses, and cleans ALL CAPS", async () => {
    const sb = await open();
    const r = parse(sb, "SALES INVOICE\nTIN 123-456-789\nMESA FILIPINO MODERNE\nG/F Greenbelt 5 Mall, Makati City\nTOTAL 3,500.00");
    assert.equal(r.merchant, "Mesa Filipino Moderne");
    assert.equal(r.storeKind, "");
    assert.equal(parse(sb, "mercury drug corp\nTOTAL 452.75").merchant, "Mercury Drug");
});

test("dates: several formats, never a future or very old date", async () => {
    const sb = await open();
    assert.equal(parse(sb, "2026-11-03 TOTAL 10.00").date, "2026-11-03");
    assert.equal(parse(sb, "18-Nov-26").date, "2026-11-18");
    // 22 Nov is after today (20 Nov): not believable.
    assert.equal(parse(sb, "22-Nov-26").date, "");
    assert.equal(parse(sb, "05 Nov 2026").date, "2026-11-05");
    assert.equal(parse(sb, "November 4, 2026").date, "2026-11-04");
    // 19/11/2026 can't be month-first, so it's read day-first.
    assert.equal(parse(sb, "19/11/2026").date, "2026-11-19");
    assert.equal(parse(sb, "11/19/26").date, "2026-11-19");
    assert.equal(parse(sb, "01/02/2019").date, "");
    assert.equal(parse(sb, "no date here").found.date, false);
});

test("no total line: the largest amount is a guess and marked Check", async () => {
    const sb = await open();
    const r = parse(sb, "FRUIT STAND\nMangoes 180.00\nBananas 60.00\nCash 500.00\nChange 260.00");
    assert.equal(r.amount, 180);
    assert.equal(r.found.amount, false);
});

test("an unreadable photo gives empty fields to fill in", async () => {
    const sb = await open();
    const r = parse(sb, "   \n  ");
    assert.equal(r.readAnything, false);
    assert.equal(r.amount, null);
    assert.equal(r.merchant, "");
    sb.run(`showReceiptReview(parseReceiptText(""))`);
    assert.match(sb.elements.receiptSummary.textContent, /couldn't read this receipt/);
    assert.equal(sb.elements.ocrAmountTag.textContent, "Check");
    // Date defaults to today so only the amount and category need typing.
    assert.equal(sb.elements.ocrDate.value, "2026-11-20");
});

// ---------- Filling in category and account ----------

test("category and account follow the last time you paid that store", async () => {
    const sb = await open();
    const s = sb.get(`suggestReceiptDetails(parseReceiptText(${JSON.stringify(JOLLIBEE)}))`);
    assert.equal(s.categoryName, "Dining Out");
    assert.equal(s.accountId, "ACC_GC");
    assert.deepEqual({ ...s.source }, { category: "history", account: "history" });
});

test("a known store with no history gets a matching category; account is your usual", async () => {
    const sb = await open();
    const s = sb.get(`suggestReceiptDetails(parseReceiptText("WATSONS PERSONAL CARE\\nTOTAL 452.75"))`);
    assert.equal(s.categoryName, "Health");
    assert.equal(s.source.category, "store");
    // GCash paid 3 of the 5 expenses in the last 60 days.
    assert.equal(s.accountId, "ACC_GC");
    assert.equal(s.source.account, "usual");
});

test("an unknown store leaves the category for you to choose", async () => {
    const sb = await open();
    const s = sb.get(`suggestReceiptDetails(parseReceiptText("TITA'S CARINDERIA\\nTOTAL 150.00"))`);
    assert.equal(s.categoryName, "");
    assert.equal(s.source.category, "");
    sb.run(`showReceiptReview(parseReceiptText("TITA'S CARINDERIA\\nTOTAL 150.00\\n11/20/2026"))`);
    assert.equal(sb.elements.ocrCategoryTag.textContent, "Choose");
    // Read clearly: no tag. Only doubtful fields are marked.
    assert.equal(sb.elements.ocrAmountTag.textContent, "");
    assert.equal(sb.elements.ocrAmount.value, "150.00");
    // Only expense categories are offered.
    assert.match(sb.elements.ocrCategory.innerHTML, /Dining Out/);
    assert.doesNotMatch(sb.elements.ocrCategory.innerHTML, /Salary/);
});

test("warns when the same amount was already recorded around that date", async () => {
    const sb = await open();
    assert.ok(sb.get(`findReceiptDuplicate({ amount: 1245.5, date: "2026-11-16" })`));
    assert.ok(sb.get(`findReceiptDuplicate({ amount: 1245.5, date: "2026-11-17" })`));
    assert.equal(sb.get(`findReceiptDuplicate({ amount: 1245.5, date: "2026-11-19" })`), null);
    assert.equal(sb.get(`findReceiptDuplicate({ amount: 1245, date: "2026-11-16" })`), null);

    sb.elements.ocrAmount = { ...sb.elements.ocrAmount, value: "1245.50" };
    sb.elements.ocrDate = { ...sb.elements.ocrDate, value: "2026-11-16" };
    sb.run("renderReceiptNotice()");
    assert.match(sb.elements.receiptNotice.innerHTML, /already recorded ₱1,245.50 for\s+Manam/);
});

// ---------- Saving ----------

function fill(sb, values) {
    Object.entries(values).forEach(([id, value]) => {
        sb.run(`document.getElementById(${JSON.stringify(id)}).value = ${JSON.stringify(value)}`);
    });
}

test("nothing is saved until every field is checked", async () => {
    const sb = await open();
    fill(sb, { ocrAmount: "", ocrDate: "2026-11-19", ocrMerchant: "Jollibee", ocrCategory: "Dining Out", ocrAccount: "ACC_GC" });
    assert.equal(sb.get("readReceiptForm().field"), "ocrAmount");
    fill(sb, { ocrAmount: "274", ocrCategory: "" });
    assert.equal(sb.get("readReceiptForm().field"), "ocrCategory");

    const before = sb.apiCalls.length;
    await sb.run("saveReceiptExpense()");
    assert.equal(sb.apiCalls.length, before, "no call to the Sheet");
});

test("Save expense records one expense with the checked details", async () => {
    const sb = await open();
    fill(sb, { ocrAmount: "274", ocrDate: "2026-11-19", ocrMerchant: "Jollibee", ocrCategory: "Dining Out", ocrAccount: "ACC_GC" });
    const before = sb.apiCalls.length;
    await sb.run("saveReceiptExpense()");
    const saves = sb.apiCalls.slice(before)
        .map(call => JSON.parse(call.options.body))
        .filter(body => body.action === "addTransaction");
    assert.equal(saves.length, 1);
    // An ID made on the phone, so a retry can't add it twice, and
    // a request for only what changed (offline.js).
    assert.match(saves[0].id, /^[0-9a-f-]{36}$/);
    assert.equal(saves[0].returnChanges, "1");
    assert.deepEqual(
        { ...saves[0], key: undefined, id: undefined, returnChanges: undefined },
        {
            action: "addTransaction", key: undefined, id: undefined, returnChanges: undefined, mode: "PERSONAL", date: "2026-11-19", amount: "274",
            details: "Jollibee", account: "ACC_GC", budgetType: "Expense",
            budgetPosition: "Dining Out", transferToAccount: ""
        }
    );
});

// ---------- Interest rates ----------

test("rates: blank means typical, typing slips are caught", async () => {
    const sb = await open();
    assert.equal(sb.get(`cleanDebtRate("", "month")`), null);
    assert.deepEqual({ ...sb.get(`cleanDebtRate(" 3.5% ", "month")`) }, { rate: 3.5, per: "month" });
    assert.deepEqual({ ...sb.get(`cleanDebtRate("8.25", "year")`) }, { rate: 8.25, per: "year" });
    assert.throws(() => sb.get(`cleanDebtRate("35", "month")`), /over 10% a month/);
    assert.throws(() => sb.get(`cleanDebtRate("-1", "year")`), /as a number/);
    assert.throws(() => sb.get(`cleanDebtRate("abc", "year")`), /as a number/);
});

test("rates: saved a month or a year, kept apart for TEST and PERSONAL", async () => {
    const sb = await open();
    const card = `appData.accounts.find(a => a.accountId === "ACC_BPI")`;
    const loan = `appData.accounts.find(a => a.accountId === "ACC_CAR")`;

    let info = sb.get(`getDebtRate(${card})`);
    assert.equal(info.estimated, true);
    assert.equal(info.monthlyRate, 0.03);
    assert.equal(info.label, "3% a month");
    assert.equal(sb.get(`getDebtRate(${loan})`).label, "9% a year");

    sb.run(`saveDebtRate("ACC_BPI", { rate: 2.5, per: "month" }); saveDebtRate("ACC_CAR", { rate: 6, per: "year" })`);
    info = sb.get(`getDebtRate(${card})`);
    assert.equal(info.estimated, false);
    assert.equal(info.monthlyRate, 0.025);
    assert.equal(info.label, "2.5% a month");
    assert.equal(sb.get(`getDebtRate(${loan})`).monthlyRate, 0.005);

    sb.run(`appMode = APP_MODE.TEST`);
    assert.equal(sb.get(`getDebtRate(${card})`).estimated, true);
    sb.run(`appMode = APP_MODE.PERSONAL`);

    sb.run(`saveDebtRate("ACC_BPI", null)`);
    assert.equal(sb.get(`getDebtRate(${card})`).estimated, true);
});

test("Debt Reduction card uses your real card rate and says so", async () => {
    const data = SCENARIOS.creditCard();
    let sb = await open(data);
    let card = sb.get(`getRankedOpportunities().find(o => o.type === "DEBT_REDUCTION")`);
    assert.equal(card.details.interestSaved, 5400);
    assert.equal(card.details.rateEstimated, true);
    assert.match(card.note, /typical card rate of 3% a month\. Add Visa's real rate in Accounts/);

    sb = createSandbox();
    sb.run(`saveDebtRate("ACC_CC", { rate: 3.5, per: "month" })`);
    sb.load(data);
    sb.setView(2026, "Nov");
    await sb.refresh();
    card = sb.get(`getRankedOpportunities().find(o => o.type === "DEBT_REDUCTION")`);
    // 15,000 x 3.5% x 12 = 6,300 a year.
    assert.equal(card.details.interestSaved, 6300);
    assert.equal(card.details.rateEstimated, false);
    assert.match(card.note, /Uses your rate for Visa of 3\.5% a month\./);
});

test("the debt charging the highest rate is paid first", async () => {
    const sb = await open();
    assert.equal(sb.get("getDebtToPayFirst().accountId"), "ACC_BPI");
    // A card at 1% a month (12%/yr) vs. a loan at 24% a year.
    sb.run(`saveDebtRate("ACC_BPI", { rate: 1, per: "month" }); saveDebtRate("ACC_CAR", { rate: 24, per: "year" })`);
    assert.equal(sb.get("getDebtToPayFirst().accountId"), "ACC_CAR");
    const first = sb.run(`answerAdvisorQuestion("Which debt should I pay first?")`);
    assert.equal(first.title, "Pay Car Loan first.");
    assert.match(first.body, /It charges the most, 24% a year\./);
    assert.equal(first.note, "Uses the rates you saved in Accounts.");
});

test("Ask the advisor payoff uses the saved rate", async () => {
    const sb = await open();
    const typical = sb.run(`answerAdvisorQuestion("How long to pay off my BPI card?")`);
    assert.equal(typical.table[0].result.months, 10);
    assert.match(typical.note, /typical card rate of 3% a month/);

    sb.run(`saveDebtRate("ACC_BPI", { rate: 2, per: "month" })`);
    const real = sb.run(`answerAdvisorQuestion("How long to pay off my BPI card?")`);
    assert.equal(real.table[0].payment, 5000);
    assert.equal(real.table[0].result.months, 10);
    assert.ok(real.table[0].result.interest < typical.table[0].result.interest);
    assert.match(real.note, /Uses your rate for BPI Credit Card of 2% a month\./);

    const which = sb.run(`answerAdvisorQuestion("Which debt should I pay first?")`);
    assert.match(which.note, /typical rate for Car Loan/);
});

test("the account sheet shows the rate, or that it isn't set", async () => {
    const sb = await open();
    const row = id => sb.get(`getDebtRateDetailRow(appData.accounts.find(a => a.accountId === "${id}"))`);
    assert.equal(row("ACC_BPI").value, "Not set");
    assert.match(row("ACC_BPI").note, /typical 3% a month/);
    sb.run(`saveDebtRate("ACC_BPI", { rate: 3.25, per: "month" })`);
    assert.equal(row("ACC_BPI").value, "3.25% a month");
});

// ---------- Card terminal receipts (BDO) ----------

const BDO_SALE = `BDO
EXECUTIVE OPTICAL SM
UG/F SM CITY BACOOR BACOOR
VERSION: 16.52
TID: 22013692          MID: 000000001118892
BATCH: 001101
INVOICE: 004928
**** **** **** 4598
DELA CRUZ/JUAN
SALE
OCT 25, 26 19:15:37          C
CARD TYPE: MASTERCARD
APP CODE: 071430
RRN: 629840537683     APP: MASTERCARD
AID: A0000000041010   TC: 107EA236255E3145
TOTAL:            PHP 7,419.00
--- CUSTOMER COPY ---`;

const BDO_DEBIT = `BDO
TONGYANG VENICE
UNIT A-107A1-A-108A
G/F VENICE GRAND CANAL MALL
MCKINLEY HILL FORT BONIFACIO
VERSION: 16.52
TID: 70076863       MID: 000000000000000
BATCH: 001453
INVOICE: 007586
**** **** **** 6475
JUAN DELA CRUZ
DEBIT
NOV 22, 26 19:09:25          C
CARD TYPE: DEBIT
APP CODE: 246897
RRN: 000000461814   APP: DEBIT MASTERCARD
AID: A0000000041010  TC: EE26BE80F64F3802
TOTAL:          PHP 4,704.86
--- CUSTOMER COPY ---`;

function cardHousehold() {
    const data = household();
    data.accounts.push(account("ACC_SBC", "Security Bank Credit MC Wave", "Credit Card", "Liability", 12000));
    data.accounts = data.accounts.filter(a => a.accountId !== "ACC_BPI");
    return data;
}

async function openOn(today, data) {
    const sb = createSandbox({ today });
    sb.load(data);
    sb.setView(2026, "Nov");
    await sb.refresh();
    return sb;
}

test("BDO credit card receipt: store under the bank logo, PHP total, 2-digit year, card", async () => {
    const sb = await openOn("2026-11-30T10:00:00", cardHousehold());
    const r = parse(sb, BDO_SALE);
    assert.equal(r.merchant, "Executive Optical SM");
    assert.equal(r.amount, 7419);
    assert.equal(r.found.amount, true);
    assert.equal(r.date, "2026-10-25");
    assert.deepEqual({ ...r.card }, { last4: "4598", kind: "credit" });

    // A SALE with one credit card on file goes to that card.
    const s = sb.get(`suggestReceiptDetails(parseReceiptText(${JSON.stringify(BDO_SALE)}))`);
    assert.equal(s.accountId, "ACC_SBC");
    assert.equal(s.source.account, "cardType");
});

test("BDO debit receipt: debit means a bank account, never TID/MID/RRN numbers", async () => {
    const sb = await openOn("2026-11-30T10:00:00", cardHousehold());
    const r = parse(sb, BDO_DEBIT);
    assert.equal(r.merchant, "Tongyang Venice");
    assert.equal(r.amount, 4704.86);
    assert.equal(r.date, "2026-11-22");
    assert.deepEqual({ ...r.card }, { last4: "6475", kind: "debit" });
    const s = sb.get(`suggestReceiptDetails(parseReceiptText(${JSON.stringify(BDO_DEBIT)}))`);
    assert.notEqual(sb.get(`appData.accounts.find(a => a.accountId === "${s.accountId}").netWorthType`), "Liability");

    // Without the TOTAL line the version, TID or RRN is never taken as the amount.
    const noTotal = parse(sb, BDO_DEBIT.replace(/TOTAL:.*\n/, ""));
    assert.equal(noTotal.amount, null);
});

test("the card's last 4 digits remember the account it was saved to", async () => {
    const sb = await openOn("2026-11-30T10:00:00", cardHousehold());
    sb.run(`showReceiptReview(parseReceiptText(${JSON.stringify(BDO_DEBIT)}))`);
    fill(sb, { ocrCategory: "Dining Out", ocrAccount: "ACC_GC" });
    await sb.run("saveReceiptExpense()");
    assert.match(sb.context.localStorage.getItem("wpReceiptCards"), /"6475":"ACC_GC"/);
    sb.load(cardHousehold()); // the fake Sheet answers with no data

    const s = sb.get(`suggestReceiptDetails(parseReceiptText(${JSON.stringify(BDO_DEBIT)}))`);
    assert.equal(s.accountId, "ACC_GC");
    assert.equal(s.source.account, "card");
    sb.run(`receiptState.parsed = parseReceiptText(${JSON.stringify(BDO_DEBIT)}); setReceiptTag("ocrAccount", "card")`);
    assert.equal(sb.elements.ocrAccountTag.textContent, "Card ••6475");
});

test("card last 4 digits set on an account pick it for that card's receipts", async () => {
    const sb = await openOn("2026-11-30T10:00:00", cardHousehold());
    sb.run(`setAccountCardLast4("ACC_CHK", "6475")`);
    assert.equal(sb.get(`getAccountCardLast4("ACC_CHK")`), "6475");
    let s = sb.get(`suggestReceiptDetails(parseReceiptText(${JSON.stringify(BDO_DEBIT)}))`);
    assert.equal(s.accountId, "ACC_CHK");
    assert.equal(s.source.account, "card");

    // Changing the digits moves them; blank clears them. Only 4 digits are ever kept.
    sb.run(`setAccountCardLast4("ACC_CHK", "1234")`);
    assert.equal(sb.get(`getAccountCardLast4("ACC_CHK")`), "1234");
    sb.run(`setAccountCardLast4("ACC_CHK", "4111111111111111")`);
    assert.equal(sb.get(`getAccountCardLast4("ACC_CHK")`), "");
    assert.doesNotMatch(sb.context.localStorage.getItem("wpReceiptCards"), /4111/);
});

// What the phone reader actually returned for the two sample
// photos: logo marks, stars read as letters, the SALE line lost.
const OCR_SALE = `per :
- WwW
ELLUTIVE OPTICAL SM
UG, f SM C1TY BACOOK BACGOR :
VERSION: 15 Sz
TID: 22013692 MID: 0G0E00001118892 :
BATCH: 001101
INVOICE: 004928 :
XEAK OkkAx kkkk 4598
DELA CRUZ/JUAN |
~~ OCT 25, 26 19:15:37 Gj
CARD TYPE: MASTERCARD :
APP CODE: 071430 :
RRN: 6293840537683 APP: MASTERCARD 5
AID: AG0D@0000041010 TC: 107EA236255E3145
TOTAL: PHP 7,419.00
--- CUSTOMER COPY --- :
Ek`;

const OCR_DEBIT = `TONGYANG VENICE
UNIT A-187A1-A-108A
G/F VENICE GRAND CANAL MALL
MCKINLEY HILL FORT BONIFACIO
VERSION: 16.52
TID: 70076863 MID: 000000000000000
BATCH: 001453
INVOICE: 007586
FKAK FARK kkk 6475
JUAN DELA CRUZ
NOV 22, 26 19:09:25 C
CARD TYPE: DEBIT
APP CODE: 246897
RRN: 000000461814 APP: DEBIT MASTERCARD
AID: AGOACONG041010 TC: EEZHBESOF64F3802
TOTAL: PHP 4,704.86
Pe --- CUSTOMER COPY ---`;

test("real phone reading of the sample receipts", async () => {
    const sb = await openOn("2026-11-30T10:00:00", cardHousehold());
    let r = parse(sb, OCR_SALE);
    assert.equal(r.merchant, "Executive Optical SM", "logo marks skipped; the misread name is put right");
    assert.equal(r.amount, 7419);
    assert.equal(r.date, "2026-10-25");
    assert.deepEqual({ ...r.card }, { last4: "4598", kind: "credit" });

    r = parse(sb, OCR_DEBIT);
    assert.equal(r.merchant, "Tongyang Venice");
    assert.equal(r.amount, 4704.86);
    assert.equal(r.date, "2026-11-22");
    assert.deepEqual({ ...r.card }, { last4: "6475", kind: "debit" });
});

// ---------- Remembering stores and catching duplicates ----------

test("a store you corrected is filled in your way next time", async () => {
    const sb = await openOn("2026-11-30T10:00:00", cardHousehold());
    sb.run(`showReceiptReview(parseReceiptText(${JSON.stringify(OCR_SALE)}))`);
    fill(sb, { ocrMerchant: "Executive Optical SM", ocrCategory: "Health", ocrAccount: "ACC_SBC" });
    await sb.run("saveReceiptExpense()");
    sb.load(cardHousehold());

    // Next month the reader makes the same mistake.
    const next = OCR_SALE.replace("004928", "005112").replace("071430", "554411").replace("OCT 25", "NOV 27");
    const s = sb.get(`suggestReceiptDetails(parseReceiptText(${JSON.stringify(next)}))`);
    assert.equal(s.merchant, "Executive Optical SM");
    assert.equal(s.categoryName, "Health");
    assert.equal(s.accountId, "ACC_SBC");
    // Typed correctly, it matches too.
    assert.equal(sb.get(`getRememberedStore("EXECUTIVE OPTICAL SM").category`), "Health");
    // No invoice or approval numbers are kept, only a fingerprint.
    const seen = sb.context.localStorage.getItem("wpReceiptSeen");
    assert.doesNotMatch(seen, /004928|071430/);
});

test("the same receipt scanned twice is caught; Save anyway still works", async () => {
    const sb = await openOn("2026-11-30T10:00:00", cardHousehold());
    sb.run(`showReceiptReview(parseReceiptText(${JSON.stringify(OCR_DEBIT)}))`);
    fill(sb, { ocrCategory: "Dining Out", ocrAccount: "ACC_CHK" });
    await sb.run("saveReceiptExpense()");
    sb.load(cardHousehold());

    sb.run(`showReceiptReview(parseReceiptText(${JSON.stringify(OCR_DEBIT)}))`);
    assert.match(sb.elements.receiptNotice.innerHTML, /You already scanned this receipt: ₱4,704.86 at Tongyang Venice on Nov 22/);
    assert.equal(sb.elements.receiptSaveBtn.textContent, "Save anyway");

    // A different receipt from the same store isn't flagged.
    sb.run(`showReceiptReview(parseReceiptText(${JSON.stringify(OCR_DEBIT.replace("007586", "007990").replace("246897", "113355").replace("4,704.86", "980.00"))}))`);
    assert.equal(sb.elements.receiptNotice.innerHTML, "");
    assert.equal(sb.elements.receiptSaveBtn.textContent, "Save expense");
});

test("an expense already in the Sheet with the same store, amount and day links to it", async () => {
    const data = cardHousehold();
    data.transactions.push(tx(sheetDate(2026, 11, 22), 4704.86, "Expense", "ACC_CHK", { transactionId: "TXV", Details: "Tongyang Venice", budgetPosition: "Dining Out" }));
    const sb = await openOn("2026-11-30T10:00:00", data);
    sb.run(`showReceiptReview(parseReceiptText(${JSON.stringify(OCR_DEBIT)}))`);
    const html = sb.elements.receiptNotice.innerHTML;
    assert.match(html, /₱4,704.86 at Tongyang Venice on Nov 22 is already in your activity/);
    assert.match(html, /is-strong/);
    assert.match(html, /View it/);
});
