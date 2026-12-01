// Pre-launch polish: instant start from the saved copy, overdue
// bills, current account names and "New chat" in Ask the advisor.
//
// Run: node --test tests/

const test = require("node:test");
const assert = require("node:assert/strict");
const { createSandbox } = require("./harness");
const { SCENARIOS, tx, sheetDate } = require("./scenarios");

function sheetReply(data) {
    return JSON.stringify({ categories: [], advisorMemory: [], monthlyPlans: [], ...data });
}

// Points the sandbox's backend at `reply` (a string or function).
function answerWith(sandbox, reply) {
    sandbox.context.fetch = async (url, options) => {
        sandbox.apiCalls.push({ url, options });
        const body = typeof reply === "function" ? reply(JSON.parse(options.body)) : reply;
        return { ok: true, text: async () => body };
    };
}

test("the Sheet's answer is saved on the device and opens the app next time", async () => {
    const reply = sheetReply(SCENARIOS.idleCash());
    const first = createSandbox();
    answerWith(first, reply);
    assert.equal(await first.run("loadData()"), "changed");
    const saved = first.context.localStorage.getItem("wpDataCache:PERSONAL");
    assert.ok(saved, "a copy is saved for PERSONAL mode");

    // A new visit: the saved copy fills the app before the Sheet answers.
    const next = createSandbox();
    next.context.localStorage.setItem("wpDataCache:PERSONAL", saved);
    assert.equal(next.get("loadSavedAppData()"), true);
    assert.equal(next.get("appData.accounts.length"), 4);
    assert.equal(next.get("showingSavedData"), true);

    // Same answer: nothing to redraw. Different answer: redraw.
    answerWith(next, reply);
    assert.equal(await next.run("loadData({ full: true })"), "same");
    assert.equal(next.get("showingSavedData"), false);
    const changed = SCENARIOS.idleCash();
    changed.accounts[0].openingBalance = 700000;
    answerWith(next, sheetReply(changed));
    assert.equal(await next.run("loadData({ full: true })"), "changed");
    assert.equal(next.get("appData.accounts.find(a => a.accountId === 'ACC_CHK').openingBalance"), 700000);
});

test("TEST and PERSONAL data are saved separately", async () => {
    const sandbox = createSandbox();
    answerWith(sandbox, sheetReply(SCENARIOS.idleCash()));
    await sandbox.run("loadData()");
    sandbox.run("appMode = 'TEST'");
    assert.equal(sandbox.get("loadSavedAppData()"), false);
});

test("an older, slower load can't overwrite a newer one", async () => {
    const sandbox = createSandbox();
    let release;
    const slow = new Promise(resolve => { release = resolve; });
    sandbox.context.fetch = async () => ({ ok: true, text: async () => { await slow; return sheetReply(SCENARIOS.protectionGap()); } });
    const older = sandbox.run("loadData()");
    answerWith(sandbox, sheetReply(SCENARIOS.idleCash()));
    assert.equal(await sandbox.run("loadData()"), "changed");
    release();
    assert.equal(await older, "stale");
    assert.equal(sandbox.get("appData.accounts.length"), 4, "still the newer data");
});

test("no automatic saves while the saved copy is on screen", () => {
    const sandbox = createSandbox();
    sandbox.load(SCENARIOS.idleCash());
    sandbox.run("showingSavedData = true");
    sandbox.run("syncAdvisorMemory()");
    assert.equal(sandbox.apiCalls.length, 0);
    sandbox.run("showingSavedData = false");
    sandbox.run("syncAdvisorMemory()");
    assert.ok(sandbox.apiCalls.length > 0, "saves run once the Sheet has answered");
});

test("an unpaid bill whose date has passed this pay cycle shows as overdue", () => {
    // 30 Nov: pay cycle 15 Nov - 15 Dec; Electricity (25th) not paid.
    const sandbox = createSandbox({ today: "2026-11-30T10:00:00" });
    sandbox.load(SCENARIOS.idleCash());
    const due = sandbox.get(`(() => {
        const bill = appData.recurringBills.find(b => b.billName === "Electricity");
        return formatBillDue(getCycleDueDate(bill));
    })()`);
    assert.equal(due, "Overdue · was due Nov 25");
    const rent = sandbox.get(`formatBillDue(getCycleDueDate(appData.recurringBills.find(b => b.billName === "Rent")))`);
    assert.equal(rent, "Due tomorrow");
});

test("activity shows an account's current name", () => {
    const sandbox = createSandbox();
    const data = SCENARIOS.idleCash();
    data.transactions = [tx(sheetDate(2026, 11, 18), 500, "Expense", "ACC_CHK", { Account: "Old Name" })];
    sandbox.load(data);
    assert.equal(sandbox.get("getTxAccountName(appData.transactions[0])"), "Checking");
    assert.equal(sandbox.get("getTxAccountName({ Account: 'Cash Wallet' })"), "Cash Wallet");
});

test("New chat clears the conversation, Undo brings it back", () => {
    const sandbox = createSandbox();
    sandbox.load(SCENARIOS.idleCash());
    sandbox.run("askAdvisorQuestion('Can I afford a 20000 phone?')");
    sandbox.run("askAdvisorQuestion('What should I do next?')");
    assert.equal(sandbox.get("askState.entries.length"), 2);

    sandbox.run("startNewAskChat()");
    assert.equal(sandbox.get("askState.entries.length"), 0);
    assert.match(sandbox.elements.globalStatus.innerHTML, /Undo/);

    sandbox.run("undoNewAskChat()");
    assert.equal(sandbox.get("askState.entries.length"), 2);

    // Once a new question is asked, Undo no longer applies.
    sandbox.run("startNewAskChat()");
    sandbox.run("askAdvisorQuestion('What should I do next?')");
    sandbox.run("undoNewAskChat()");
    assert.equal(sandbox.get("askState.entries.length"), 1);
});

test("the New chat button only shows once there is a chat", () => {
    const sandbox = createSandbox();
    sandbox.load(SCENARIOS.idleCash());
    assert.doesNotMatch(sandbox.get("renderAskAdvisorBox()"), /New chat/);
    sandbox.run("askAdvisorQuestion('What should I do next?')");
    assert.match(sandbox.get("renderAskAdvisorBox()"), /New chat/);
});
