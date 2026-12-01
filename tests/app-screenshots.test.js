// Screenshots of payment apps, read by the receipt scanner:
// GCash Buy Load, GCash Express Send, GCash Transaction Details,
// Security Bank "Transfer request sent", MariBank "You Paid" and
// a PLDT Pay Express web confirmation.
//
// The lines below are what the phone's reader returned for real
// screenshots, with every name, mobile number, account number and
// reference number swapped for made-up ones. The reader's slips
// are kept: ₱ read as £, $ or #, the masked dots of a name read
// as "e" and "o", the copy button read as "0", an icon read as
// "(#n)", and a web page read as a column of labels and then a
// column of values.
//
// Run: node --test tests/

const test = require("node:test");
const assert = require("node:assert/strict");
const { createSandbox } = require("./harness");
const { account, tx, sheetDate } = require("./scenarios");

function household() {
    const card = account("ACC_SB_CC", "Security Bank Credit Card", "Credit Card", "Liability", 0);
    return {
        accounts: [
            card,
            account("ACC_SB", "Security Bank All-Access", "Savings", "Asset", 90000),
            account("ACC_GC", "GCash", "E-Wallet", "Asset", 8000),
            account("ACC_MARI", "MariBank", "Savings", "Asset", 20000)
        ],
        categories: [
            { categoryName: "Dining Out", budgetType: "Expense" },
            { categoryName: "Phone & Internet", budgetType: "Expense" },
            { categoryName: "Education", budgetType: "Expense" },
            { categoryName: "Debt Payments", budgetType: "Expense" },
            { categoryName: "Family", budgetType: "Expense" },
            { categoryName: "Salary", budgetType: "Income" }
        ],
        recurringBills: [],
        transactions: [
            tx(sheetDate(2026, 11, 15), 120000, "Income", "ACC_SB", { Details: "Salary", budgetPosition: "Salary" })
        ],
        goals: []
    };
}

async function open() {
    const sb = createSandbox({ today: "2026-12-01T12:00:00" });
    sb.load(household());
    sb.setView(2026, "Dec");
    await sb.refresh();
    return sb;
}

const line = (text, confidence = 95) => ({ text, confidence });
const SHOTS = {
    gcashLoad: [
        line("BIG DATA 299                                         (]", 85),
        line("+63 917 000 1234", 96), line("Paid via GCash", 94),
        line("Amount                                                    299.00", 96),
        line("Convenience Fee                                             3.00", 95),
        line("Total                                       P 302.00", 78),
        line("Schedule for Autoload", 96),
        line("Date                                     Jun 20, 2025 5:03 PM", 96),
        line("Reference No.                          123456789 0", 95),
        line("#5000 coupons", 89), line("Your savings potential: #5000", 96), line("Temu", 91)
    ],
    gcashSend: [
        line("JUceeN DEeA C.", 35), line("+63 917 000 1234", 96), line("Sent via GCash", 93),
        line("Amount                                                      500.00", 96),
        line("Total Amount Sent               £500.00", 93),
        line("Ref No. 1234567 890123      Aug 23, 2025 10:37 AM", 93),
        line("5 279g (coz)", 32),
        line("By going digital, you reduce your carbon footprint from", 97)
    ],
    gcashSendWithAd: [
        line("JU..N DE-A C.", 85), line("+63 917 000 1234", 96), line("Sent via GCash", 94),
        line("Amount                                              149.00", 97),
        line("Total Amount Sent                  £149.00", 96),
        line("Ref No. 1234 567 890123           Jul 03, 2025 9:53 PM", 96),
        line("iS Shopee                        oy", 35), line("S-Y Watch 8             ¢", 91), line("P264 1.399", 55)
    ],
    gcashTransfer: [
        line("&", 30),
        line("Transfer from 09170001234", 96), line("to 09180005678", 96),
        line("Amount                                  -500.00", 94),
        line("Date & Time           Aug 23, 2025 10:12 AM", 95),
        line("Reference Number            1234567890123 (]", 66),
        line("Have questions or concerns about this", 96), line("transaction? Get Help", 96)
    ],
    gcashPayment: [
        line("Qn", 0),
        line("Payment to SAMPLE ONLINE", 94), line("EDUCATIONAL", 96),
        line("Amount                                 -1,497.00", 93),
        line("Date & Time              Mar 5, 2026 3:59 PM", 96),
        line("0    Reference Number                 123456789 [0", 87),
        line("Have questions or concerns about this", 96), line("transaction? Get Help", 96)
    ],
    securityBank: [
        line("Transaction details", 96),
        line("Feb 21,2026 - 05:21 PM (GMT +8)", 81),
        line("Ref: IPX-02212026000001", 86),
        line("Transfer amount", 96), line("PHP 15,000.00", 96),
        line("Transfer from", 97), line("ALL-ACCESS ACCOUNT", 94),
        line("Security Bank - sssesees1234", 62),
        line("Transfer to", 96), line("Juan dela Cruz", 85),
        line("G-Xchange Inc. - 09170001234", 92)
    ],
    mariBank: [
        line("8:00 AD -", 65), line("ER", 39),
        line("$12,988.92", 78), line("15 Sept 2026, 20:00", 96),
        line("(#n)    Atome", 34), line("You Paid", 96), line("Purchase Amount", 96),
        line("Order Details", 96), line("$12,988.92", 68), line("$12,988.92", 78)
    ],
    pldt: [
        line("12:07 AY ® EE -", 54),
        line("mn       pldt.com.ph/payex/confirmation.as        +          8)", 51),
        line("A PLDT", 37), line("PAY EXPRESS", 97),
        line("Thank you for using PLDT Pay Express online.", 96),
        line("Your payment request, with the following details, has", 97),
        line("been successfully processed.", 96),
        line("Account Number:", 96), line("0              Account Name:", 93),
        line("Transaction Date:", 96), line("Transaction Number:", 96),
        line("Amount Paid:", 97), line("Payment Type:", 96), line("Payment Status:", 96),
        line("XXXXXXX-123", 82), line("DELA CRUZ, J.", 92), line("11/16/2026 12:07:00 PM", 96),
        line("PX1000000001", 92), line("PHP 1,748.99", 97), line("CREDIT CARD", 96),
        line("SUCCESSFUL TRANSACTION", 96),
        line("Enroll your PLDT Home account to your bank's auto debit facility to", 89)
    ]
};

const read = (sb, lines) =>
    sb.get(`applyWalletScreenshot(parseReceiptText(${JSON.stringify({ lines })}), ${JSON.stringify({ lines })})`);
const suggest = (sb, parsed) => {
    sb.context.__p = parsed;
    return sb.get("suggestReceiptDetails(__p)");
};

test("GCash Buy Load: the Total with the fee, the promo as a load, Phone & Internet", async () => {
    const sb = await open();
    const parsed = read(sb, SHOTS.gcashLoad);
    assert.equal(parsed.amount, 302, "Total, not the 299.00 before the fee");
    assert.equal(parsed.date, "2025-06-20");
    assert.equal(parsed.merchant, "Load – Big Data 299");
    assert.equal(parsed.doubt.merchant, false);
    assert.equal(parsed.sourceName, "GCash");
    assert.equal(parsed.ref.rrn, "123456789", "the copy button is not part of the number");
    const s = suggest(sb, parsed);
    assert.equal(s.categoryName, "Phone & Internet");
    assert.equal(s.accountId, "ACC_GC");
});

test("GCash Express Send: the masked name keeps its dots and is marked Check", async () => {
    const sb = await open();
    const parsed = read(sb, SHOTS.gcashSend);
    assert.equal(parsed.merchant, "JU•••N DE•A C.");
    assert.equal(parsed.doubt.merchant, true);
    assert.equal(parsed.amount, 500);
    assert.equal(parsed.doubt.amount, false);
    assert.equal(parsed.date, "2025-08-23");
    assert.equal(parsed.ref.rrn, "1234567890123");
    assert.equal(suggest(sb, parsed).accountId, "ACC_GC");

    const ad = read(sb, SHOTS.gcashSendWithAd);
    assert.equal(ad.merchant, "JU••N DE•A C.");
    assert.equal(ad.amount, 149, "the ad's prices are left out");
    assert.equal(ad.date, "2025-07-03");
});

test("a real name is never turned into dots", async () => {
    const sb = await open();
    assert.equal(sb.get(`unmaskWalletName("Juan dela Cruz")`), "Juan dela Cruz");
    assert.equal(sb.get(`unmaskWalletName("JU**N D.")`), "JU**N D.");
    assert.equal(sb.get(`unmaskWalletName("FReeeeS L.")`), "FR••••S L.");
});

test("GCash Transaction Details: a transfer between numbers, a minus amount, GCash", async () => {
    const sb = await open();
    const parsed = read(sb, SHOTS.gcashTransfer);
    assert.equal(parsed.merchant, "Transfer to 0918 000 5678");
    assert.equal(parsed.doubt.merchant, true, "money to a person is worth a look");
    assert.equal(parsed.amount, 500);
    assert.equal(parsed.doubt.amount, false);
    assert.equal(parsed.date, "2025-08-23");
    assert.equal(parsed.sourceName, "GCash", "the Get Help footer is GCash's");
    assert.equal(parsed.ref.rrn, "1234567890123");
    assert.equal(parsed.moneyIn, false);
});

test("GCash Transaction Details: a payment to a store over two lines, Education", async () => {
    const sb = await open();
    const parsed = read(sb, SHOTS.gcashPayment);
    assert.equal(parsed.merchant, "Sample Online Educational");
    assert.equal(parsed.doubt.merchant, false);
    assert.equal(parsed.amount, 1497);
    assert.equal(parsed.doubt.amount, false);
    assert.equal(parsed.date, "2026-03-05");
    assert.equal(parsed.ref.rrn, "123456789");
    const s = suggest(sb, parsed);
    assert.equal(s.categoryName, "Education");
    assert.equal(s.accountId, "ACC_GC");
});

test("Security Bank transfer: who it went to, from the savings account (not the credit card)", async () => {
    const sb = await open();
    const parsed = read(sb, SHOTS.securityBank);
    assert.equal(parsed.merchant, "Juan dela Cruz", "never ALL-ACCESS ACCOUNT, that's the account it came from");
    assert.equal(parsed.doubt.merchant, true);
    assert.equal(parsed.amount, 15000);
    assert.equal(parsed.doubt.amount, false);
    assert.equal(parsed.date, "2026-02-21");
    assert.equal(parsed.sourceName, "Security Bank");
    assert.deepEqual({ ...parsed.card }, { last4: "1234", kind: "debit", account: true });
    assert.equal(parsed.ref.rrn, "IPX-02212026000001");
    const s = suggest(sb, parsed);
    assert.equal(s.accountId, "ACC_SB");

    // Once the account's last 4 digits are saved, they pick it.
    sb.get(`setAccountCardLast4("ACC_SB", "1234")`);
    const again = suggest(sb, parsed);
    assert.equal(again.accountId, "ACC_SB");
    assert.equal(again.source.account, "card");
});

test("MariBank You Paid: Atome from the row above, the icon left off", async () => {
    const sb = await open();
    const parsed = read(sb, SHOTS.mariBank);
    assert.equal(parsed.merchant, "Atome");
    assert.equal(parsed.doubt.merchant, false);
    assert.equal(parsed.amount, 12988.92);
    assert.equal(parsed.date, "2026-09-15");
    assert.equal(suggest(sb, parsed).categoryName, "Debt Payments");
});

test("PLDT Pay Express: label and value columns paired up, PLDT, credit card", async () => {
    const sb = await open();
    const parsed = read(sb, SHOTS.pldt);
    assert.equal(parsed.merchant, "PLDT", "never the web address or the account name");
    assert.equal(parsed.doubt.merchant, false);
    assert.equal(parsed.amount, 1748.99);
    assert.equal(parsed.doubt.amount, false);
    assert.equal(parsed.date, "2026-11-16");
    assert.equal(parsed.card.kind, "credit", "Payment Type: CREDIT CARD, not the auto debit ad");
    assert.equal(parsed.ref.rrn, "PX1000000001");
    assert.equal(parsed.ref.invoice, "");
    const s = suggest(sb, parsed);
    assert.equal(s.categoryName, "Phone & Internet");
    assert.equal(s.accountId, "ACC_SB_CC", "the one credit card");
});

test("label and value columns are paired only when they line up", async () => {
    const sb = await open();
    const paired = sb.get(`pairLabelColumns(${JSON.stringify([
        line("Name:"), line("Date:"), line("Amount Paid:"), line("Juan"), line("11/16/2026"), line("PHP 10.00")
    ])}).map(l => l.text).join("|")`);
    assert.equal(paired, "Name: Juan|Date: 11/16/2026|Amount Paid: PHP 10.00");
    const uneven = [line("Name:"), line("Date:"), line("Amount Paid:"), line("Juan")];
    assert.equal(sb.get(`pairLabelColumns(${JSON.stringify(uneven)}).map(l => l.text).join("|")`),
        uneven.map(l => l.text).join("|"));
});
