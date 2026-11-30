// Premium quick wins:
//   - the advice has a Do-it button that fills in the transfer
//   - a pasted bank or e-wallet text fills in an expense
//   - recent places fill in a repeat expense
//   - the monthly balance check makes the app match the bank
//   - big numbers in whole pesos, labels that open their help
//   - Plan shows each bill once
//
// Run: node --test tests/

const test = require("node:test");
const assert = require("node:assert/strict");
const { createSandbox } = require("./harness");
const { buildDemoAppData } = require("./demo-loader");

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const plain = value => JSON.parse(JSON.stringify(value));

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

// ---------- Paste a bank text ----------

const TODAY = 'new Date("2026-11-30T10:00:00")';
const read = (sb, text) =>
    plain(sb.get(`parseBankText(${JSON.stringify(text)}, ${TODAY})`));

test("bank texts: amount, store, date and card from the usual PH formats", () => {
    const sb = createSandbox({ today: "2026-11-30T10:00:00" });

    const bdo = read(sb, "BDO: Your BDO card ending 4821 was used for PHP1,250.00 at SHELL C5 LIBIS on 11/30/26. Not you? Call (02) 8631-8000.");
    assert.equal(bdo.amount, 1250);
    assert.equal(bdo.merchant, "Shell");
    assert.equal(bdo.date, "2026-11-30");
    assert.equal(bdo.card.last4, "4821");
    assert.equal(bdo.sourceName, "BDO");
    assert.equal(bdo.moneyIn, false);

    const bpi = read(sb, "BPI: You've spent PHP 2,925.46 at LANDERS SUPERSTORE using your BPI Credit Card ending in 1234 on Nov 27.");
    assert.equal(bpi.amount, 2925.46);
    assert.equal(bpi.merchant, "Landers");
    assert.equal(bpi.date, "2026-11-27");
    assert.equal(bpi.card.last4, "1234");
    assert.equal(bpi.card.kind, "credit");

    const gcash = read(sb, "You have paid P250.00 to JOLLIBEE via GCash on 11-29-2026 12:01 PM. Ref. No. 7012345678901.");
    assert.equal(gcash.amount, 250);
    assert.equal(gcash.merchant, "Jollibee");
    assert.equal(gcash.storeKind, "dining");
    assert.equal(gcash.date, "2026-11-29");
    assert.equal(gcash.sourceName, "GCash");
    assert.equal(gcash.ref, "7012345678901");

    const maya = read(sb, "You paid ₱1,099.00 to Mercury Drug using Maya on Nov 28, 2026.");
    assert.equal(maya.amount, 1099);
    assert.equal(maya.merchant, "Mercury Drug");
    assert.equal(maya.date, "2026-11-28");
    assert.equal(maya.sourceName, "Maya");

    const metro = read(sb, "Metrobank: Your card ending 1057 has been charged PHP 549.00 at NETFLIX.COM on Nov 30.");
    assert.equal(metro.amount, 549);
    assert.equal(metro.merchant, "NETFLIX.COM");
    assert.equal(metro.card.last4, "1057");
});

test("bank texts: money coming in is flagged, and a date with no year is never in the future", () => {
    const sb = createSandbox({ today: "2026-01-03T10:00:00" });
    const income = plain(sb.get(`parseBankText("You have received PHP 500.00 of GCash from JUAN DELA CRUZ 09171234567.", new Date("2026-01-03T10:00:00"))`));
    assert.equal(income.moneyIn, true);
    assert.equal(income.amount, 500);
    const lastYear = plain(sb.get(`parseBankText("PHP 100.00 at 7-ELEVEN on Dec 30", new Date("2026-01-03T10:00:00"))`));
    assert.equal(lastYear.date, "2025-12-30");
    const nothing = plain(sb.get(`parseBankText("hello", new Date("2026-01-03T10:00:00"))`));
    assert.equal(nothing.amount, 0);
    assert.equal(nothing.doubt.amount, true);
});

test("bank texts: the card or wallet named picks the account", async () => {
    const sb = await openDemo();
    // BDO card 4821 is Miguel's BDO Visa (demo card numbers).
    const bdo = plain(sb.get(`suggestReceiptDetails(parseBankText("BDO: Your card ending 4821 was used for PHP1,250.00 at SHELL on 11/30/26.", ${TODAY}))`));
    assert.equal(bdo.accountId, "ACC_DEMO_BDO");
    // No card number: the wallet's name.
    const gcash = plain(sb.get(`suggestReceiptDetails(parseBankText("You have paid P250.00 to JOLLIBEE via GCash on 11-29-2026.", ${TODAY}))`));
    assert.equal(gcash.accountId, "ACC_DEMO_GCASH");
    assert.equal(gcash.source.account, "text");
});

// ---------- Do it now ----------

test("the advice has a Do-it button that fills in the move to the goal", async () => {
    const sb = await openDemo();
    const headline = sb.get("window.qaWealthBrief.headline");
    assert.match(headline, /^Fund Japan Trip with ₱15,500/);

    const action = plain(sb.get("getAdviceAction(window.qaWealthBrief.headline)"));
    assert.equal(action.kind, "move");
    assert.equal(action.budgetType, "Savings");
    assert.equal(action.amount, 15500);
    assert.equal(action.toAccountId, "ACC_DEMO_TRAVEL");
    assert.equal(action.fromAccountId, "ACC_DEMO_BPI");
    assert.equal(action.label, "Move ₱15,500 now");

    const hero = sb.elements.wealthAdvisor.innerHTML;
    assert.match(hero, /advice-do-it[\s\S]*Move ₱15,500 now/);
    // Nothing to do for advice without numbers to fill in.
    assert.equal(sb.get('getAdviceAction("Increase Savings Rate")'), null);
});

// ---------- Recent places ----------

test("recent places: the last places paid, newest first, each once", async () => {
    const sb = await openDemo();
    const places = plain(sb.get("getRecentPlaces()"));
    assert.ok(places.length > 0 && places.length <= 6);
    const names = places.map(p => p.name.toLowerCase());
    assert.equal(new Set(names).size, names.length);
    places.forEach(place => {
        assert.ok(place.category, place.name);
        assert.ok(place.accountId, place.name);
    });
});

// ---------- Balance check ----------

test("balance check: the difference becomes one activity, the right way round", () => {
    const sb = createSandbox();
    const adjust = (account, real) => plain(sb.get(`getBalanceAdjustment(${JSON.stringify(account)}, ${real})`));
    const bank = { netWorthType: "Asset", currentBalance: 10000 };
    const card = { netWorthType: "Liability", currentBalance: 5000 };

    assert.deepEqual(adjust(bank, 10250.5), { budgetType: "Income", amount: 250.5, diff: 250.5 });
    assert.deepEqual(adjust(bank, 9000), { budgetType: "Expense", amount: 1000, diff: -1000 });
    // Owe more on the card than the app shows: a charge on it.
    assert.deepEqual(adjust(card, 5600), { budgetType: "Expense", amount: 600, diff: 600 });
    assert.deepEqual(adjust(card, 4000), { budgetType: "Income", amount: 1000, diff: -1000 });
    assert.equal(adjust(bank, 10000), null);
});

test("balance check: due monthly, remembered per data mode", async () => {
    const sb = await openDemo();
    sb.run("renderBalanceCheckCard()");
    assert.equal(sb.get("isBalanceCheckDue()"), true);
    assert.match(sb.elements.balanceCheckCard.innerHTML, /2-minute balance check/);
    sb.run('setLastBalanceCheck(new Date("2026-11-20T10:00:00").toISOString())');
    assert.equal(sb.get("isBalanceCheckDue()"), false);
    assert.equal(sb.get('isBalanceCheckDue(new Date("2026-12-19T10:00:00"))'), true);
    assert.ok(sb.context.localStorage.getItem("wpBalanceCheck").includes("TEST"));
});

// ---------- Look ----------

test("big numbers are whole pesos; the bill list folds under Bills to pay", async () => {
    const sb = await openDemo();
    await sb.run("(async () => { loadRecurringBills(); await loadAccounts(); })()");
    assert.match(sb.elements.networth.innerHTML, /networth-strip-value">₱[\d,]+</);
    assert.doesNotMatch(sb.elements.accounts.innerHTML, /item-value">\s*₱[\d,]+\.\d\d/);
    const bills = sb.elements.recurringBillsList.innerHTML;
    assert.match(bills, /<details class="fold bills-fold"/);
    assert.match(bills, /All monthly bills/);
});

test("labels open their explanation without a ?", () => {
    const sb = createSandbox();
    const html = sb.get('tapLabel("Safe to Spend", "safeToSpend")');
    assert.match(html, /^<button type="button" class="term-link"[^>]*showFeatureGuide\('safeToSpend'\)[^>]*>Safe to Spend<\/button>$/);
    assert.doesNotMatch(html, />\?</);
    assert.equal(sb.get('tapLabel("Plain", "noSuchTerm")'), "Plain");
});
