// Ask the advisor: smart rules, no AI.
//
// Questions are read into a type (affordability, spending,
// goals, debt, what if, cash, next step) and answered from the
// same engines the cards use, so the numbers always agree.
//
// Run: node --test tests/

const test = require("node:test");
const assert = require("node:assert/strict");
const { createSandbox } = require("./harness");
const { SCENARIOS, account, bill, tx, goal, sheetDate } = require("./scenarios");

// A household with categories, two months of food spending, a
// house goal, a credit card and a car loan. Today: 20 Nov 2026.
function household() {
    const food = (m, d, amount, category, details) =>
        tx(sheetDate(2026, m, d), amount, "Expense", "ACC_CHK", { budgetPosition: category, Details: details });
    return {
        accounts: [
            account("ACC_CHK", "Checking", "Checking", "Asset", 420000),
            account("ACC_SAV", "Savings", "Savings", "Asset", 350000, { protected: true }),
            account("ACC_BPI", "BPI Credit Card", "Credit Card", "Liability", 42300),
            account("ACC_CAR", "Car Loan", "Car Loan", "Liability", 300000)
        ],
        categories: [
            { categoryName: "Dining Out", budgetType: "Expense" },
            { categoryName: "Groceries", budgetType: "Expense" },
            { categoryName: "Food Delivery", budgetType: "Expense" },
            { categoryName: "Rent", budgetType: "Expense" },
            { categoryName: "Salary", budgetType: "Income" }
        ],
        recurringBills: [
            bill("BILL1", "Rent", "BILL", "Expense", 25000, 1),
            bill("BILL2", "Electricity", "BILL", "Expense", 3000, 25),
            bill("BILL3", "Car Loan", "DEBT", "Debt", 15000, 5),
            bill("BILL5", "BPI Credit Card", "DEBT", "Debt", 5000, 28)
        ],
        transactions: [
            tx(sheetDate(2026, 11, 15), 120000, "Income", "ACC_CHK", { Details: "Salary", budgetPosition: "Salary" }),
            tx(sheetDate(2026, 11, 1), 25000, "Expense", "ACC_CHK", { Details: "Rent", budgetPosition: "Rent" }),
            food(10, 4, 3000, "Dining Out", "Mesa"),
            food(10, 11, 4500, "Groceries", "SM Market"),
            food(10, 18, 1000, "Food Delivery", "Grab Food"),
            food(11, 2, 3500, "Dining Out", "Mesa"),
            food(11, 9, 2620, "Dining Out", "Manam"),
            food(11, 12, 5210, "Groceries", "SM Market"),
            food(11, 16, 1100, "Food Delivery", "Grab Food")
        ],
        goals: [
            goal("G1", "House Down Payment", 500000, 212000, { monthlyContribution: 24000 })
        ]
    };
}

async function open(data = household()) {
    const sb = createSandbox();
    sb.load(typeof data === "function" ? data() : data);
    sb.setView(2026, "Nov");
    await sb.refresh();
    return sb;
}

const ask = (sb, q) => sb.run(`answerAdvisorQuestion(${JSON.stringify(q)})`);
const read = (sb, q) => sb.run(`(() => { const r = readAdvisorQuestion(${JSON.stringify(q)}); return { type: r.type, amount: r.amount, perMonth: r.perMonth, month: r.month && r.month.date.getMonth(), category: r.category && r.category.names, goal: r.goal && r.goal.goalId, debt: r.debt && r.debt.accountId, item: r.item }; })()`);
const peso = n => "₱" + Math.round(n).toLocaleString("en-US");

test("reads the question type, amount, month, category, goal and debt", async () => {
    const sb = await open();
    let r = read(sb, "Can I afford a ₱40,000 phone this month?");
    assert.equal(r.type, "AFFORD");
    assert.equal(r.amount, 40000);
    assert.equal(r.item, "phone");

    assert.equal(read(sb, "can i buy a 40k laptop").amount, 40000);
    assert.equal(read(sb, "afford 1.5m car").amount, 1500000);
    assert.equal(read(sb, "Can I afford 40 thousand for a trip").amount, 40000);

    r = read(sb, "How much did I spend on food in November 2026?");
    assert.equal(r.type, "SPENDING");
    assert.equal(r.month, 10);
    assert.equal(r.amount, null, "the year is not an amount");
    assert.deepEqual([...r.category].sort(), ["Dining Out", "Food Delivery", "Groceries"]);

    assert.equal(read(sb, "When will I reach my house down payment?").goal, "G1");
    assert.equal(read(sb, "When will I reach my house goal").goal, "G1");
    assert.equal(read(sb, "When will my emergency fund be full?").type, "GOAL");
    assert.equal(read(sb, "How long to pay off my BPI card?").debt, "ACC_BPI");
    assert.equal(read(sb, "How long to pay off my BPI card?").type, "DEBT");
    assert.equal(read(sb, "What if I add ₱5,000 a month?").type, "WHAT_IF");
    assert.equal(read(sb, "What if I add ₱5,000 a month?").perMonth, true);
    assert.equal(read(sb, "How much can I spend until payday?").type, "CASH");
    assert.equal(read(sb, "What should I do next?").type, "NEXT");
    assert.equal(read(sb, "Should I buy Bitcoin?").type, "OUT_OF_SCOPE");
    assert.equal(read(sb, "blue elephants dancing").type, "UNKNOWN");
});

test("affordability uses the one Safe To Spend figure", async () => {
    const sb = await open();
    const spare = sb.get("getSafeToSpend().safeToSpend");
    assert.ok(spare > 0);

    const yes = ask(sb, `Can I afford a ${peso(Math.floor(spare / 2))} phone?`);
    assert.equal(yes.badge, "Yes");
    assert.ok(yes.facts.some(f => f.label === "Safe To Spend now" && f.value === peso(spare)));
    // Ask, the purchase check and Home give the same answer.
    assert.equal(sb.get(`evaluatePurchase(${Math.floor(spare / 2)}).verdict`), "YES");

    const price = Math.ceil(spare) + 30000;
    const no = ask(sb, `Can I afford a ${peso(price)} phone this month?`);
    assert.equal(no.badge, "Wait");
    assert.ok(no.facts.some(f => f.label === "Short by" && f.value === peso(price - spare)));
    assert.match(no.title, /^Not this month/);
    assert.ok(no.actions.some(a => a.run === "goal" && a.goal.target === price));
    assert.ok(no.actions.some(a => a.run === "ask" && /now/.test(a.ask)));
});

test("affordability without a price asks one short question", async () => {
    const sb = await open();
    const a = ask(sb, "Can I afford a car?");
    assert.equal(a.kind, "CLARIFY");
    assert.match(a.title, /How much is the car/);
    assert.ok(a.chips.length >= 3);
});

test("spending: food in November, compared with October", async () => {
    const sb = await open();
    const a = ask(sb, "How much did I spend on food in November?");
    // Nov food = 3,500 + 2,620 + 5,210 + 1,100 = 12,430; Oct = 8,500.
    assert.match(a.title, /^₱12,430 on food, 46% more than October\.$/);
    assert.equal(a.bars.length, 6);
    assert.equal(a.bars[5].amount, 12430);
    assert.equal(a.rows[0].name, "Dining Out");
    assert.equal(a.rows[0].amount, 6120);
    assert.match(a.body, /Dining Out, up ₱3,120/);
});

test("spending on one category offers to show its items", async () => {
    const sb = await open();
    const a = ask(sb, "How much did I spend on groceries last month?");
    assert.match(a.title, /₱4,500 on Groceries/);
    assert.ok(a.actions.some(act => act.run === "activity" && act.search === "Groceries"));
});

test("goal timing at the goal's monthly amount, then a what-if", async () => {
    const sb = await open();
    const a = ask(sb, "When will I reach my house down payment?");
    // 288,000 left at 24,000 a month = 12 months from Nov 2026.
    assert.equal(a.title, "Around November 2027.");
    assert.equal(a.meter.pct, 42);

    sb.run(`askAdvisorQuestion("When will I reach my house down payment?")`);
    const w = sb.run(`askAdvisorQuestion("What if I add ₱5,000 a month?").answer`);
    // 288,000 at 29,000 = 10 months: Sep 2027, two months sooner.
    assert.equal(w.title, "September 2027, 2 months sooner.");
    assert.equal(w.compare.before.sub, "Nov 2027");
    assert.equal(w.compare.after.sub, "Sep 2027");
    assert.ok(w.actions.some(act => act.run === "plan" && act.plan.metric === "goalSavings"));
});

test("reserve timing matches the Protection Gap card", async () => {
    const data = household();
    data.accounts[0].openingBalance = 60000;
    data.accounts[1].openingBalance = 20000;
    const sb = await open(data);
    const gap = sb.get("getCapitalPosition().bufferShortfall");
    assert.ok(gap > 0);
    const a = ask(sb, "When will my emergency fund be full?");
    assert.equal(a.meter.right, `${peso(gap)} to go`);
    const surplus = sb.get("getRegularMonthlySurplus()");
    if (surplus > 0) {
        const months = Math.ceil(gap / surplus);
        assert.match(a.title, new RegExp(`In about ${months} month`));
    }
});

test("debt payoff: payoff date and interest at today's payment and more", async () => {
    const sb = await open();
    const a = ask(sb, "How long to pay off my BPI card?");
    // 42,300 at 3% a month, 5,000 a month: 10 payments.
    assert.equal(a.table[0].payment, 5000);
    assert.equal(a.table[0].result.months, 10);
    assert.equal(a.title, "September 2027 at ₱5,000 a month.");
    assert.equal(a.table[1].payment, 7000);
    assert.equal(a.table[1].result.months, 7);
    assert.ok(a.table[1].result.interest < a.table[0].result.interest);
    assert.match(a.note, /3% a month/);

    const first = ask(sb, "Which debt should I pay first?");
    assert.equal(first.title, "Pay BPI Credit Card first.");
});

test("what if: a bonus is split like the Windfall card", async () => {
    const sb = await open();
    const a = ask(sb, "What if I get a ₱50,000 bonus?");
    const total = a.rows.reduce((s, r) => s + r.amount, 0);
    assert.equal(Math.round(total), 50000);
    const split = sb.run(`getWindfallSplit(50000, { alreadyInCash: false })`);
    assert.equal(a.rows.find(r => r.name === "Invest").amount, split.investments);
});

test("what if I buy it now: shows how much comes from set-aside money", async () => {
    const sb = await open();
    const spare = sb.get("getSpareCash().amount");
    const a = ask(sb, `What if I buy the phone now for ${peso(spare + 10000)}?`);
    assert.ok(a.facts.some(f => f.label === "From set-aside" && f.value === peso(10000)));
});

test("cash and payday answers match Safe To Spend and the spare-cash split", async () => {
    const sb = await open();
    const a = ask(sb, "How much can I spend until payday?");
    assert.ok(a.facts.some(f => f.label === "Safe To Spend" && f.value === peso(sb.get("getSafeToSpend().safeToSpend"))));
    const inv = ask(sb, "How much can I invest this payday?");
    if (sb.get("getSpareCash().reserveTargetMet")) {
        assert.ok(inv.facts.some(f => f.label === "To invest" && f.value === peso(sb.get("getSpareCash().split.investments"))));
    }
    const bills = ask(sb, "Which bills are due before payday?");
    assert.equal(bills.type, "CASH");
});

test("next step is the advisor headline", async () => {
    const sb = await open();
    const a = ask(sb, "What should I do next?");
    assert.equal(a.title, `${sb.get("qaWealthBrief.headline")}.`);
});

test("out of scope and unknown questions say so plainly", async () => {
    const sb = await open();
    const a = ask(sb, "Should I buy Bitcoin?");
    assert.equal(a.type, "OUT_OF_SCOPE");
    assert.ok(a.chips.length >= 3);
    const u = ask(sb, "blue elephants dancing");
    assert.equal(u.type, "UNKNOWN");
});

test("every question type answers on every household without errors", async () => {
    const questions = [
        "Can I afford a ₱40,000 phone?", "Can I afford a car?",
        "How much did I spend on food in November?", "What did I spend most on this month?",
        "When will my emergency fund be full?", "When will I reach my goal?",
        "How long to pay off my credit card?", "Which debt should I pay first?",
        "What if I add ₱5,000 a month?", "What if I get a ₱50,000 bonus?", "What if I buy it now for ₱30,000?",
        "How much can I spend until payday?", "Which bills are due before payday?", "How much can I invest this payday?",
        "What should I do next?", "Why?", "Should I buy Bitcoin?", "hello"
    ];
    for (const name of [...Object.keys(SCENARIOS), "household"]) {
        const sb = await open(name === "household" ? household() : SCENARIOS[name]());
        for (const q of questions) {
            const entry = sb.run(`askAdvisorQuestion(${JSON.stringify(q)})`);
            assert.ok(entry && entry.answer.title, `${name}: "${q}" has an answer`);
            assert.doesNotMatch(JSON.stringify(entry.answer), /NaN|undefined|Infinity/, `${name}: "${q}"`);
        }
        const html = sb.elements.advisorResponse.innerHTML;
        assert.ok(html.includes("ask-card"), `${name}: answers are shown`);
        assert.deepEqual(sb.errors.filter(e => /Ask the advisor/.test(e)), [], name);
    }
});

test("Add to my plan saves to Your Recommendations with no new backend call", async () => {
    const sb = await open();
    sb.run(`askAdvisorQuestion("How long to pay off my BPI card?")`);
    const before = sb.apiCalls.length;
    await sb.run(`(async () => { const e = askState.entries[askState.entries.length - 1]; const i = e.answer.actions.findIndex(a => a.run === "plan"); await runAskAction(e.id, i); })()`);
    const call = sb.apiCalls.slice(before).find(c => String(c.url).includes("saveAdvisorRecommendations") || String(c.options?.body || "").includes("saveAdvisorRecommendations"));
    assert.ok(call, "uses the existing saveAdvisorRecommendations action");
    assert.match(String(call.options?.body || call.url), /ASK_DEBT_ACC_BPI/);
});
