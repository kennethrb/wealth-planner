// Saving and loading states (saving.js): instant saves with
// retry and Undo, visible saves that can't run twice, and a clear
// failure instead of a silent one.
//
// Run: node --test tests/*.test.js

const test = require("node:test");
const assert = require("node:assert/strict");
const { createSandbox } = require("./harness");
const { buildDemoAppData } = require("./demo-loader");

const TODAY = "2026-12-01T10:00:00";

async function openDemo() {
    const sb = createSandbox({ today: TODAY });
    sb.run(`appMode = "TEST"; localStorage.setItem("appMode", "TEST")`);
    sb.load(buildDemoAppData(TODAY, "GROWING"));
    sb.setView(2026, "Dec");
    // No network: the background refresh does nothing.
    sb.run("loadData = async () => 'same'; refreshUI = async () => {}");
    return sb;
}

const offline = sb => {
    sb.context.fetch = async () => { throw new TypeError("Failed to fetch"); };
};
const online = sb => {
    sb.context.fetch = async (url, options) => {
        sb.apiCalls.push({ url, options });
        const body = JSON.stringify({ success: true, id: "TX_NEW" });
        return { ok: true, text: async () => body, json: async () => JSON.parse(body) };
    };
};
const actions = sb => sb.apiCalls.map(call => JSON.parse(call.options.body).action);

const expense = `{ mode: "TEST", date: "2026-12-01", amount: "245", details: "Jollibee lunch",
    account: appData.accounts[0].accountId, budgetType: "Expense", budgetPosition: "Food", transferToAccount: "" }`;

test("apiSave throws when the Sheet says it didn't save", async () => {
    const sb = await openDemo();
    sb.context.fetch = async () => ({ text: async () => JSON.stringify({ success: false, error: "Sheet not found" }) });
    await assert.rejects(sb.run(`apiSave("addGoal", { mode: "TEST" })`), /Sheet not found/);
});

test("a new expense shows at once, then is saved", async () => {
    const sb = await openDemo();
    online(sb);
    const before = sb.get("appData.transactions.length");
    const saving = sb.run(`window.__saving = saveActivityInstantly(${expense})`);
    // On screen straight away, marked as saving.
    assert.equal(sb.get("appData.transactions.length"), before + 1);
    const row = sb.get(`appData.transactions.find(t => t.Details === "Jollibee lunch")`);
    assert.equal(row._saveState, "saving");
    assert.match(sb.get("getActivitySaveNote(appData.transactions.find(t => t.Details === 'Jollibee lunch'))"), /Saving/);
    assert.equal(await saving, true);
    const saved = sb.get(`appData.transactions.find(t => t.Details === "Jollibee lunch")`);
    assert.equal(saved._saveState, undefined);
    assert.equal(saved.transactionId, "TX_NEW");
    assert.equal(sb.get("wpLocalActivity.length"), 0);
    assert.ok(actions(sb).includes("addTransaction"));
});

test("an expense added offline waits on the phone and survives a reload", async () => {
    const sb = await openDemo();
    offline(sb);
    assert.equal(await sb.run(`saveActivityInstantly(${expense})`), false);
    const row = sb.get(`appData.transactions.find(t => t.Details === "Jollibee lunch")`);
    assert.equal(row._saveState, "waiting");
    assert.match(sb.get("getActivitySaveNote(appData.transactions.find(t => t.Details === 'Jollibee lunch'))"), /Saves when online/);
    assert.match(sb.get(`localStorage.getItem("wpUnsavedActivity")`), /Jollibee lunch/);

    // Fresh data from the Sheet (without it): still listed.
    sb.run("applyAppData({ ...appData, transactions: appData.transactions.filter(t => t.Details !== 'Jollibee lunch') })");
    assert.equal(sb.get(`appData.transactions.filter(t => t.Details === "Jollibee lunch").length`), 1);

    // Back online: saved.
    online(sb);
    const tempId = sb.get(`appData.transactions.find(t => t.Details === "Jollibee lunch").transactionId`);
    assert.equal(await sb.run(`retryLocalActivity(${JSON.stringify(tempId)})`), true);
    assert.equal(sb.get("wpLocalActivity.length"), 0);
});

test("an expense the Sheet refuses stays on screen with retry", async () => {
    const sb = await openDemo();
    sb.context.fetch = async () => ({ text: async () => JSON.stringify({ success: false, error: "Sheet not found" }) });
    assert.equal(await sb.run(`saveActivityInstantly(${expense})`), false);
    const row = sb.get(`appData.transactions.find(t => t.Details === "Jollibee lunch")`);
    assert.equal(row._saveState, "failed");
    assert.match(sb.get("getActivitySaveNote(appData.transactions.find(t => t.Details === 'Jollibee lunch'))"), /Not saved · tap to retry/);
});

test("a failed one the Sheet turns out to have drops out by itself", async () => {
    const sb = await openDemo();
    offline(sb);
    await sb.run(`saveActivityInstantly(${expense})`);
    sb.run(`applyAppData({ ...appData, transactions: [...appData.transactions.filter(t => t.Details !== "Jollibee lunch"),
        { transactionId: "TX_SHEET", Date: "2026-11-30T16:00:00.000Z", Amount: 245, Details: "Jollibee lunch",
          accountId: appData.accounts[0].accountId, budgetType: "Expense", budgetPosition: "Food" }] })`);
    assert.equal(sb.get("wpLocalActivity.length"), 0);
    assert.equal(sb.get(`appData.transactions.filter(t => t.Details === "Jollibee lunch").length`), 1);
});

test("delete is instant, and stays deleted if a reload is slow", async () => {
    const sb = await openDemo();
    online(sb);
    const id = sb.get("appData.transactions[0].transactionId");
    const deleting = sb.run(`deleteTransactionRecord(${JSON.stringify(id)})`);
    assert.equal(sb.get(`appData.transactions.some(t => t.transactionId === ${JSON.stringify(id)})`), false);
    assert.ok(actions(sb).includes("deleteTransaction"));
    assert.equal(await deleting, true);
});

test("a delete the Sheet refuses puts the activity back", async () => {
    const sb = await openDemo();
    sb.context.fetch = async () => ({ text: async () => JSON.stringify({ success: false, error: "Locked" }) });
    const id = sb.get("appData.transactions[0].transactionId");
    assert.equal(await sb.run(`deleteActivityInstantly(${JSON.stringify(id)})`), false);
    assert.equal(sb.get(`appData.transactions.some(t => t.transactionId === ${JSON.stringify(id)})`), true);
});

test("a visible save can't run twice at once", async () => {
    const sb = await openDemo();
    sb.run(`window.__runs = 0; window.__release = null;
        window.__first = runVisibleSave({ key: "goalForm", save: () => new Promise(r => { window.__runs += 1; window.__release = r; }) });`);
    const second = await sb.run(`runVisibleSave({ key: "goalForm", save: async () => { window.__runs += 1; } })`);
    assert.equal(second.busy, true);
    sb.run("window.__release()");
    const first = await sb.run("window.__first");
    assert.equal(first.ok, true);
    assert.equal(sb.get("window.__runs"), 1);
});

test("a visible save reports a failure instead of carrying on", async () => {
    const sb = await openDemo();
    offline(sb);
    const outcome = await sb.run(`runVisibleSave({ key: "billForm", save: () => apiSave("addRecurringBill", { mode: "TEST" }) })`);
    assert.equal(outcome.ok, false);
    assert.match(sb.get("describeSaveError(new TypeError('Failed to fetch'))"), /Couldn't reach your sheet/);
});

test("advice Done shows at once and goes back if the save fails", async () => {
    const sb = await openDemo();
    sb.run(`appData.advisorMemory = [{ recommendationId: "REC1", recommendation: "Move money", status: "PENDING" }]`);
    sb.context.fetch = async () => ({ text: async () => JSON.stringify({ success: false, error: "nope" }) });
    const pending = sb.run(`updateAdvisorStatus("REC1", "COMPLETED")`);
    assert.equal(sb.get(`appData.advisorMemory[0].status`), "COMPLETED");
    assert.equal(await pending, false);
    assert.equal(sb.get(`appData.advisorMemory[0].status`), "PENDING");
});
