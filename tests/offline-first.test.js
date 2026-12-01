// Offline-first (offline.js, app.js, saving.js, Code.gs):
//
// 1. After a save, only what changed comes back and the screen
//    is patched, with no full reload of the Sheet. An older
//    Code.gs still works: the app reloads everything, as before.
// 2. Saves made offline wait on the phone, stay on screen
//    through reloads, and go once back online.
// 3. Activity IDs made on the phone stop a retry adding twice.
// 4. "Remove my data from this phone" clears what is kept here.
//
// Run: node --test tests/*.test.js

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { createSandbox } = require("./harness");
const { buildDemoAppData } = require("./demo-loader");

const ROOT = path.join(__dirname, "..");
const TODAY = "2026-12-01T10:00:00";

// A pretend Sheet answering like Code.gs. `sendsChanges: false`
// answers like the Code.gs from before this change.
function fakeSheet(sb, { sendsChanges = true } = {}) {
    const sheet = { data: buildDemoAppData(TODAY, "GROWING"), offline: false, slowLoads: [] };
    sb.context.fetch = async (url, options) => {
        if (sheet.offline) throw new TypeError("Failed to fetch");
        const body = JSON.parse(options.body);
        sb.apiCalls.push({ url, options });
        const reply = value => ({ ok: true, text: async () => JSON.stringify(value) });
        const withChanges = (result, changes) =>
            reply(sendsChanges && body.returnChanges === "1" ? { ...result, changes } : result);

        switch (body.action) {
            case "getAllData": {
                const snapshot = JSON.parse(JSON.stringify(sheet.data));
                if (sheet.slowLoads.length) {
                    // Answers later, with the Sheet as it was now.
                    return new Promise(resolve => sheet.slowLoads.shift()(() => resolve(reply(snapshot))));
                }
                return reply(snapshot);
            }
            case "addTransaction": {
                const id = body.id || "TX_SERVER_" + sheet.data.transactions.length;
                if (sheet.data.transactions.some(tx => tx.transactionId === id)) {
                    return withChanges({ success: true, id, alreadySaved: true }, []);
                }
                const row = {
                    transactionId: id, "Transaction ID": id, Date: body.date + "T00:00:00", Amount: Number(body.amount),
                    Details: body.details, accountId: body.account, budgetType: body.budgetType, budgetPosition: body.budgetPosition,
                    transferToAccountId: body.transferToAccount || "", recurringBillId: ""
                };
                sheet.data.transactions.push(row);
                return withChanges({ success: true, id }, [{ table: "transactions", key: "transactionId", upsert: [row] }]);
            }
            case "deleteTransaction": {
                const before = sheet.data.transactions.length;
                sheet.data.transactions = sheet.data.transactions.filter(tx => tx.transactionId !== body.id);
                if (before === sheet.data.transactions.length) return reply({ success: false, error: "Transaction ID not found: " + body.id });
                return withChanges({ success: true }, [{ table: "transactions", key: "transactionId", remove: [body.id] }]);
            }
            case "updateAdvisorMemory": {
                const record = sheet.data.advisorMemory.find(rec => rec.recommendationId === body.recommendationId);
                if (!record) return reply({ success: false, error: "Recommendation not found" });
                record.status = body.status;
                return withChanges({ success: true, record }, [{ table: "advisorMemory", rows: sheet.data.advisorMemory }]);
            }
            case "addGoal": {
                sheet.data.goals.push({ goalId: "GOAL_NEW", goal: body.goal, target: Number(body.target), current: 0, status: "ACTIVE" });
                return withChanges({ success: true }, [{ table: "goals", rows: sheet.data.goals }]);
            }
            default:
                return reply({ success: true });
        }
    };
    return sheet;
}

async function openApp(options) {
    const sb = createSandbox({ today: TODAY });
    sb.run(`appMode = "TEST"; localStorage.setItem("appMode", "TEST")`);
    sb.setView(2026, "Dec");
    sb.run("refreshUI = async () => {}");
    const sheet = fakeSheet(sb, options);
    assert.equal(await sb.run("loadData({ full: true })"), "changed");
    return { sb, sheet };
}

const actions = sb => sb.apiCalls.map(call => JSON.parse(call.options.body).action);
const count = (sb, action) => actions(sb).filter(name => name === action).length;

const expense = `{ mode: "TEST", date: "2026-12-01", amount: "245", details: "Jollibee lunch",
    account: appData.accounts[0].accountId, budgetType: "Expense", budgetPosition: "Food", transferToAccount: "" }`;

// ---------- 1. Only what changed ----------

test("after adding an expense, only that row comes back: no full reload", async () => {
    const { sb } = await openApp();
    assert.equal(count(sb, "getAllData"), 1);
    assert.equal(await sb.run(`saveActivityInstantly(${expense})`), true);
    await sb.run("refreshAfterSave()");
    assert.equal(count(sb, "getAllData"), 1, "the Sheet is not reloaded");
    const rows = sb.get(`appData.transactions.filter(t => t.Details === "Jollibee lunch")`);
    assert.equal(rows.length, 1, "shown once");
    assert.equal(rows[0]._saveState, undefined);
    // The copy on the phone has it too, for the next open.
    assert.match(sb.get(`localStorage.getItem("wpDataCache:TEST")`), /Jollibee lunch/);
});

test("the advisor works from the patched data, same as after a full reload", async () => {
    const { sb, sheet } = await openApp();
    await sb.run(`saveActivityInstantly(${expense})`);
    await sb.run("refreshAfterSave()");
    const patched = sb.get("JSON.stringify(getNetWorthSeries ? appData.accounts.map(a => [a.accountId, a.currentBalance]) : [])");
    sb.run("forgetServerData()");
    await sb.run("loadData({ full: true })");
    assert.equal(sb.get("appData.transactions.length"), sheet.data.transactions.length);
    const reloaded = sb.get("JSON.stringify(appData.accounts.map(a => [a.accountId, a.currentBalance]))");
    assert.equal(patched, reloaded, "balances match a full reload");
});

test("a goal save sends back just the goals tab", async () => {
    const { sb } = await openApp();
    await sb.run(`apiSave("addGoal", { mode: "TEST", goal: "Japan trip", target: "80000" })`);
    assert.equal(await sb.run("loadData()"), "changed");
    assert.equal(count(sb, "getAllData"), 1);
    assert.ok(sb.get(`appData.goals.some(g => g.goal === "Japan trip")`));
});

test("an older Code.gs (no changes in the answer) still gets a full reload", async () => {
    const { sb } = await openApp({ sendsChanges: false });
    await sb.run(`saveActivityInstantly(${expense})`);
    await sb.run("refreshAfterSave()");
    assert.equal(count(sb, "getAllData"), 2, "reloads everything, as before");
    assert.equal(sb.get(`appData.transactions.filter(t => t.Details === "Jollibee lunch").length`), 1);
});

test("a slow reload that started before a save can't undo it", async () => {
    const { sb, sheet } = await openApp();
    let release;
    sheet.slowLoads.push(go => { release = go; });
    const reloading = sb.run("loadData({ full: true })");
    await sb.run(`saveActivityInstantly(${expense})`);
    // The Sheet answers the reload with rows from before the save.
    sheet.data.transactions = sheet.data.transactions.filter(t => t.Details !== "Jollibee lunch");
    release();
    await reloading;
    assert.equal(sb.get(`appData.transactions.filter(t => t.Details === "Jollibee lunch").length`), 1);
});

// ---------- 2. Offline ----------

test("offline: an expense waits on the phone, then saves by itself", async () => {
    const { sb, sheet } = await openApp();
    sheet.offline = true;
    assert.equal(await sb.run(`saveActivityInstantly(${expense})`), false);
    assert.equal(sb.get(`appData.transactions.find(t => t.Details === "Jollibee lunch")._saveState`), "waiting");
    assert.equal(sb.get("countWaitingSaves()"), 1);

    sheet.offline = false;
    assert.equal(await sb.run("syncWaitingSaves()"), true);
    assert.equal(sb.get("countWaitingSaves()"), 0);
    assert.equal(sheet.data.transactions.filter(t => t.Details === "Jollibee lunch").length, 1);
    assert.equal(sb.get(`appData.transactions.filter(t => t.Details === "Jollibee lunch").length`), 1);
});

test("offline: a delete waits, stays hidden through a reload, then goes", async () => {
    const { sb, sheet } = await openApp();
    const id = sb.get("appData.transactions[0].transactionId");
    sheet.offline = true;
    assert.equal(await sb.run(`deleteActivityInstantly(${JSON.stringify(id)})`), "waiting");
    assert.equal(sb.get(`appData.transactions.some(t => t.transactionId === ${JSON.stringify(id)})`), false);
    assert.match(sb.get(`localStorage.getItem("wpOutbox")`), new RegExp(id));

    // A reload from the Sheet (which still has it): still hidden.
    sheet.offline = false;
    sb.run("wpDeletingActivity.clear()");
    await sb.run("loadData({ full: true })");
    assert.equal(sb.get(`appData.transactions.some(t => t.transactionId === ${JSON.stringify(id)})`), false);

    await sb.run("syncWaitingSaves()");
    assert.equal(sheet.data.transactions.some(t => t.transactionId === id), false);
    assert.equal(sb.get(`localStorage.getItem("wpOutbox")`), null);
});

test("offline: advice Done waits on the phone and survives a reload", async () => {
    const { sb, sheet } = await openApp();
    sheet.data.advisorMemory.push({ recommendationId: "REC_1", status: "PENDING", actionType: "BUILD_RESERVE" });
    await sb.run("loadData({ full: true })");
    sheet.offline = true;
    assert.equal(await sb.run(`updateAdvisorStatus("REC_1", "COMPLETED", "MANUAL")`), true);
    assert.equal(sb.get(`appData.advisorMemory.find(r => r.recommendationId === "REC_1").status`), "COMPLETED");

    sheet.offline = false;
    await sb.run("loadData({ full: true })");
    assert.equal(sb.get(`appData.advisorMemory.find(r => r.recommendationId === "REC_1").status`), "COMPLETED",
        "still Done on screen before it is sent");
    await sb.run("syncWaitingSaves()");
    assert.equal(sheet.data.advisorMemory.find(r => r.recommendationId === "REC_1").status, "COMPLETED");
});

test("deleting something already gone is fine when the phone catches up", async () => {
    const { sb, sheet } = await openApp();
    sb.run(`queueOfflineSave("deleteTransaction", { mode: "TEST", id: "TX_GONE" }, "old")`);
    assert.equal(await sb.run("syncWaitingSaves()"), true);
    assert.equal(sb.get("wpOutbox.length"), 0);
    assert.ok(!sheet.data.transactions.some(t => t.transactionId === "TX_GONE"));
});

// ---------- 3. No doubles ----------

test("sending the same expense twice adds it once", async () => {
    const { sb, sheet } = await openApp();
    sheet.offline = true;
    await sb.run(`saveActivityInstantly(${expense})`);
    const entry = sb.get("JSON.parse(JSON.stringify(wpLocalActivity[0]))");
    // The first try reached the Sheet but the answer was lost.
    sheet.offline = false;
    await sb.run(`apiSave("addTransaction", wpLocalActivity[0].payload)`);
    await sb.run("syncWaitingSaves()");
    assert.equal(sheet.data.transactions.filter(t => t.transactionId === entry.payload.id).length, 1);
    assert.equal(sb.get(`appData.transactions.filter(t => t.Details === "Jollibee lunch").length`), 1);
});

test("two identical coffees on one day both stay once the Sheet keeps phone IDs", async () => {
    const { sb, sheet } = await openApp();
    await sb.run(`saveActivityInstantly(${expense})`);
    sheet.offline = true;
    await sb.run(`saveActivityInstantly(${expense})`);
    sheet.offline = false;
    await sb.run("loadData({ full: true })");
    assert.equal(sb.get("countWaitingSaves()"), 1, "the second one is not mistaken for the first");
    await sb.run("syncWaitingSaves()");
    assert.equal(sheet.data.transactions.filter(t => t.Details === "Jollibee lunch").length, 2);
});

// ---------- 4. Privacy ----------

test("Remove my data from this phone clears the copy, waiting saves and the key", async () => {
    const { sb, sheet } = await openApp();
    sb.run(`localStorage.setItem("wealthPlannerAccessKey", "secret")`);
    sheet.offline = true;
    await sb.run(`saveActivityInstantly(${expense})`);
    sb.run(`queueOfflineSave("deleteTransaction", { mode: "TEST", id: "TX_1" }, "x")`);
    sb.run("clearDeviceData()");
    ["wpDataCache:TEST", "wpUnsavedActivity", "wpOutbox", "wealthPlannerAccessKey"].forEach(name =>
        assert.equal(sb.get(`localStorage.getItem(${JSON.stringify(name)})`), null, name));
    assert.equal(sb.get("countWaitingSaves()"), 0);
    // Settings shows the choice.
    assert.match(fs.readFileSync(path.join(ROOT, "settings.js"), "utf8"), /Remove my data from this phone[\s\S]*confirmClearDeviceData\(\)/);
});

// ---------- Code.gs ----------

function fakeBook() {
    const sheets = {};
    const makeSheet = (name, values) => {
        const sheet = {
            values,
            getLastColumn: () => (sheet.values[0] || []).length,
            getLastRow: () => sheet.values.length,
            getDataRange: () => ({ getValues: () => sheet.values.map(row => row.slice()) }),
            getRange: (row, col, rows = 1, cols = 1) => ({
                getValues: () => Array.from({ length: rows }, (_, r) =>
                    Array.from({ length: cols }, (_, c) => (sheet.values[row - 1 + r] || [])[col - 1 + c] ?? "")),
                setValue: value => { sheet.values[row - 1][col - 1] = value; }
            }),
            appendRow: row => sheet.values.push(row),
            deleteRow: row => sheet.values.splice(row - 1, 1)
        };
        sheets[name] = sheet;
    };
    makeSheet("Accounts", [["Account ID", "Account Name", "Active"], ["ACC_1", "BPI", "Yes"]]);
    makeSheet("Transactions", [["Transaction ID", "Date", "Amount", "Details", "Budget Type", "Budget Position", "Account", "Account ID", "Transfer To Account", "Transfer To Account ID", "Recurring Bill ID"]]);
    makeSheet("Goals", [["Goal ID", "Goal", "Target", "Current"], ["GOAL_1", "Reserve", 50000, 1000]]);
    return { sheets, getSheetByName: name => sheets[name] || null };
}

function loadCodeGs() {
    const book = fakeBook();
    const context = {
        console, Date, Math, JSON, Object, Array, String, Number,
        PropertiesService: { getScriptProperties: () => ({ getProperty: key => (key === "ACCESS_KEY" ? null : "SHEET_ID") }) },
        SpreadsheetApp: { openById: () => book },
        ContentService: {
            MimeType: { JSON: "json" },
            createTextOutput: text => ({ getContent: () => text, setMimeType() { return this; } })
        },
        Utilities: { getUuid: () => "server-made-id-0001" },
        Logger: { log() {} }
    };
    vm.createContext(context);
    vm.runInContext(fs.readFileSync(path.join(ROOT, "Code.gs"), "utf8"), context);
    const post = body => JSON.parse(context.doPost({ postData: { contents: JSON.stringify(body) } }).getContent());
    return { post, book };
}

test("Code.gs: a save sends back only what it changed, when asked", () => {
    const { post } = loadCodeGs();
    const added = post({ action: "addTransaction", mode: "TEST", id: "phone-made-id-1", date: "2026-12-01", amount: "245",
        details: "Jollibee", account: "ACC_1", budgetType: "Expense", budgetPosition: "Food", returnChanges: "1" });
    assert.equal(added.success, true);
    assert.equal(added.id, "phone-made-id-1", "keeps the ID made on the phone");
    assert.equal(added.changes.length, 1);
    assert.equal(added.changes[0].table, "transactions");
    assert.equal(added.changes[0].upsert.length, 1, "just the one row");
    assert.equal(added.changes[0].upsert[0].Account, "BPI");

    const removed = post({ action: "deleteTransaction", mode: "TEST", id: "phone-made-id-1", returnChanges: "1" });
    assert.deepEqual(removed.changes[0].remove, ["phone-made-id-1"]);

    const goal = post({ action: "markGoalFunded", mode: "TEST", goalId: "GOAL_1", returnChanges: "1" });
    if (goal.success !== false) assert.equal(goal.changes[0].table, "goals");
});

test("Code.gs: the same activity sent twice is added once", () => {
    const { post, book } = loadCodeGs();
    const body = { action: "addTransaction", mode: "TEST", id: "phone-made-id-2", date: "2026-12-01", amount: "99", details: "Coffee", account: "ACC_1" };
    post(body);
    const again = post(body);
    assert.equal(again.alreadySaved, true);
    assert.equal(book.sheets.Transactions.values.length, 2, "header + one row");
});

test("Code.gs: an older app (not asking) gets the same answer as before", () => {
    const { post } = loadCodeGs();
    const added = post({ action: "addTransaction", mode: "TEST", date: "2026-12-01", amount: "10", details: "Load", account: "ACC_1" });
    assert.deepEqual(Object.keys(added).sort(), ["id", "success"]);
    assert.equal(added.id, "server-made-id-0001");
});
