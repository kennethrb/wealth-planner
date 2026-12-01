// Premium screens (the 5 mockups):
//   - Home: one clear advice, Safe to Spend card, trend + proof
//   - Fast entry: keypad, pasted bank text, recent places
//   - Monthly review
//   - Activity: spent this month by category
//   - Wealth: net worth chart, grouped accounts, goal rings
//
// Display only: the engines (advisor, plan, opportunities) are
// the same ones the other tests check.
//
// Run: node --test tests/*.test.js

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

// ---------- Home ----------

test("home: the advice reads as one action, with the button first", async () => {
    const sb = await openDemo();
    const hero = sb.elements.wealthAdvisor.innerHTML;
    assert.match(hero, /advisor-hero-title"> Move ₱15,500 to your Japan Trip/);
    assert.match(hero, /finishes the goal today/);
    assert.ok(hero.indexOf("advice-do-it") < hero.indexOf("advice-why-row"));
    assert.doesNotMatch(hero, /Why this\?/, "one Why this row, no second button");
    assert.match(hero, /Strong match|Good match|Early read/);
    assert.doesNotMatch(hero, /% sure/);
    // With a saved advice: Do it, then a ··· menu that holds Later,
    // Already done and Skip.
    const buttons = sb.get('renderAdviceButtons({ recommendationId: "R1" }, window.qaWealthBrief.headline)');
    assert.match(buttons, /advice-more-menu" role="menu" hidden/);
    const order = ["advice-do-it", "advice-more-btn", "Later", "Already done", "Skip"].map(text => buttons.indexOf(text));
    order.forEach(i => assert.ok(i > 0));
    assert.deepEqual([...order].sort((a, b) => a - b), order);
    // The engine's KPI tiles became the Safe to Spend card.
    assert.match(hero, /spend-card[\s\S]*Safe to Spend[\s\S]*a day/);
});

test("home: net worth trend and the review card", async () => {
    const sb = await openDemo();
    sb.run("renderHomeSummary()");
    const html = sb.elements.homeSummary.innerHTML;
    assert.match(html, /trend-card[\s\S]*Net worth[\s\S]*<svg class="area-chart/);
    assert.match(html, /proof-card/);
});

// ---------- Net worth history ----------

test("net worth history replays activity, ending at today's net worth", async () => {
    const sb = await openDemo();
    const series = plain(sb.get('getNetWorthSeries("6M")'));
    assert.ok(series.points.length >= 2);
    const today = sb.get("getNetWorthAt(new Date())");
    assert.equal(Math.round(series.end), Math.round(today));
    assert.equal(Math.round(series.change), Math.round(series.end - series.start));
    sb.run('setNetWorthRange("1M")');
    assert.match(sb.elements.networth.innerHTML, /range-switch[\s\S]*class="is-on"[^>]*>1M</);
});

// ---------- Monthly review ----------

test("monthly review: net worth change, kept, spent and what changed", async () => {
    const sb = await openDemo();
    const data = plain(sb.get("getMonthlyReviewData(2026, 10)"));
    assert.equal(Math.round(data.change), Math.round(data.endNet - data.startNet));
    assert.ok(data.spent > 0);
    const html = sb.get("renderMonthlyReview(getMonthlyReviewData(2026, 10))");
    assert.match(html, /Your November review/);
    assert.match(html, /better off|took/);
    assert.match(html, /Save as PDF/);
    // First week of a month: last month's review.
    assert.deepEqual(plain(sb.get('getReviewMonth(new Date("2026-12-03T10:00:00"))')).month, 10);
});

// ---------- Activity ----------

test("activity: spent this month by category, colours from the category group", async () => {
    const sb = await openDemo();
    sb.run("renderActivitySummary()");
    const html = sb.elements.activitySummary.innerHTML;
    assert.match(html, /Spent in November/);
    assert.match(html, /spent-bar[\s\S]*cat-bg-\d/);
    const food = plain(sb.get('getCategoryLook({ budgetType: "Expense", budgetPosition: "Groceries" })'));
    assert.equal(food.icon, "shopping-cart");
    const move = plain(sb.get('getCategoryLook({ budgetType: "Transfer" })'));
    assert.equal(move.group, "Moves");
});

// ---------- Wealth ----------

test("wealth: accounts grouped with bank badges; goals show when they finish", async () => {
    const sb = await openDemo();
    await sb.run("(async () => { await loadAccounts(); })()");
    const accounts = sb.elements.accounts.innerHTML;
    assert.match(accounts, /Cash &amp; bank|Cash & bank/);
    assert.match(accounts, /bank-badge/);
    assert.deepEqual(plain(sb.get('getBankBadge({ accountName: "BPI Savings" })')), { text: "BPI", color: "#b11f24" });
    const finish = plain(sb.get('getGoalFinish({ goal: "Car", monthlyContribution: 5000 }, 20000, new Date("2026-11-30T10:00:00"))'));
    assert.equal(finish.text, "Done by Mar 2027 at ₱5,000 a month");
    assert.match(sb.get("renderProgressRing(42)"), /progress-ring[\s\S]*>42</);
});

// ---------- Fast entry ----------

test("fast entry: the keypad builds a peso amount", () => {
    const sb = createSandbox();
    const type = keys => sb.get(`${JSON.stringify(keys)}.reduce((v, k) => addQuickEntryKey(v, k), "")`);
    assert.equal(type(["1", "2", "5", "0"]), "1250");
    assert.equal(type(["0", "5"]), "5");
    assert.equal(type([".", "5"]), "0.5");
    assert.equal(type(["9", ".", "9", "9", "9"]), "9.99");
    assert.equal(type(["1", ".", ".", "2"]), "1.2");
    assert.equal(type(["1", "2", "back"]), "1");
    assert.equal(type(Array(12).fill("9")), "999999999");
});

test("fast entry: a pasted bank text fills in amount, place, category and card", async () => {
    const sb = await openDemo();
    sb.run("openQuickEntry()");
    assert.equal(sb.get("quickEntry.date"), "2026-11-30");
    sb.run('applyBankTextToQuickEntry("BDO: Your card ending 4821 was used for PHP1,250.00 at SHELL C5 LIBIS on 11/30/26.")');
    const state = plain(sb.get("quickEntry"));
    assert.equal(state.amount, "1250");
    assert.equal(state.merchant, "Shell");
    assert.equal(state.accountId, "ACC_DEMO_BDO");
    assert.equal(sb.get("getQuickEntrySaveLabel()"), "Save · Shell ₱1,250");
    const html = sb.elements.quickEntryBody.innerHTML;
    sb.run("renderQuickEntry()");
    assert.match(sb.elements.quickEntryBody.innerHTML, /Read from your BDO text/);
    assert.ok(html !== undefined);
});

test("fast entry: a recent place fills in its category and account; save posts one expense", async () => {
    const sb = await openDemo();
    sb.run("openQuickEntry()");
    const place = plain(sb.get("getRecentPlaces(4)[0]"));
    sb.run("pickQuickEntryPlace(0)");
    assert.equal(sb.get("quickEntry.merchant"), place.name);
    assert.equal(sb.get("quickEntry.accountId"), place.accountId);

    // Nothing typed yet: asks for the amount, posts nothing.
    assert.equal(plain(sb.get("readQuickEntry()")).error, "Type the amount you paid.");
    ["3", "5", "0"].forEach(key => sb.run(`pressQuickEntryKey("${key}")`));
    const form = plain(sb.get("readQuickEntry()"));
    assert.equal(form.payload.amount, "350");
    assert.equal(form.payload.budgetType, "Expense");
    assert.equal(form.payload.details, place.name);

    const before = sb.apiCalls.length;
    await sb.run("saveQuickEntry()");
    const posts = sb.apiCalls.slice(before).map(call => String(call.options?.body || ""));
    assert.ok(posts.some(body => body.includes("addTransaction")));
});

test("fast entry: money coming in goes to the income form instead", async () => {
    const sb = await openDemo();
    sb.run("openQuickEntry()");
    const used = sb.get('applyBankTextToQuickEntry("You have received PHP 500.00 of GCash from JUAN DELA CRUZ.")');
    assert.equal(used, false);
    assert.equal(sb.elements.txBudgetType.value, "Income");
});
