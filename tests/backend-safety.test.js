// Code.gs safety: one save at a time, text stays text, bills
// recorded at what you paid and only once, weekly backup.
//
// Run: node --test tests/*.test.js

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");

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
    makeSheet("RecurringBills", [
        ["Bill ID", "Bill Name", "Commitment Type", "Budget Type", "Budget Position", "Amount Type", "Default Amount", "Due Day", "Account", "Account ID", "Active"],
        ["RB005", "Meralco", "BILL", "Expense", "Electricity", "Variable", 3200, 22, "BPI", "ACC_1", true]
    ]);
    return { sheets, getSheetByName: name => sheets[name] || null, getId: () => "PERSONAL_ID" };
}

function loadCodeGs({ lockFree = true } = {}) {
    const book = fakeBook();
    const lockLog = [];
    const drive = { copies: [], trashed: [], folders: [] };
    const triggers = [];
    const context = {
        console, Date, Math, JSON, Object, Array, String, Number,
        PropertiesService: { getScriptProperties: () => ({ getProperty: key => (key === "ACCESS_KEY" ? null : "SHEET_ID") }) },
        SpreadsheetApp: { openById: () => book },
        ContentService: {
            MimeType: { JSON: "json" },
            createTextOutput: text => ({ getContent: () => text, setMimeType() { return this; } })
        },
        LockService: {
            getScriptLock: () => ({
                tryLock: () => { lockLog.push("lock"); return lockFree; },
                releaseLock: () => lockLog.push("release")
            })
        },
        Session: { getScriptTimeZone: () => "Asia/Manila" },
        Utilities: {
            getUuid: () => "server-made-id-" + Math.random().toString(36).slice(2, 8),
            formatDate: (date, tz, pattern) => pattern === "yyyy-MM-dd" ? "2026-12-01" : "2026-12-06 03:00"
        },
        DriveApp: {
            getFoldersByName: () => ({ hasNext: () => drive.folders.length > 0, next: () => drive.folders[0] }),
            createFolder: name => {
                const folder = {
                    name,
                    getFiles: () => {
                        let i = 0;
                        return { hasNext: () => i < drive.copies.length, next: () => drive.copies[i++] };
                    }
                };
                drive.folders.push(folder);
                return folder;
            },
            getFileById: () => ({
                makeCopy: (name) => {
                    const file = {
                        name,
                        created: drive.copies.length,
                        getName: () => name,
                        getDateCreated: () => new Date(2026, 0, 1 + file.created),
                        setTrashed: () => drive.trashed.push(name)
                    };
                    drive.copies.push(file);
                    return file;
                }
            })
        },
        ScriptApp: {
            WeekDay: { SUNDAY: "SUNDAY" },
            getProjectTriggers: () => triggers.slice(),
            deleteTrigger: t => triggers.splice(triggers.indexOf(t), 1),
            newTrigger: handler => {
                const t = { handler, getHandlerFunction: () => handler };
                return { timeBased: () => ({ onWeekDay: day => ({ atHour: hour => ({ create: () => { Object.assign(t, { day, hour }); triggers.push(t); return t; } }) }) }) };
            }
        },
        Logger: { log() {} }
    };
    vm.createContext(context);
    vm.runInContext(fs.readFileSync(path.join(ROOT, "Code.gs"), "utf8"), context);
    const post = body => JSON.parse(context.doPost({ postData: { contents: JSON.stringify(body) } }).getContent());
    return { post, book, lockLog, drive, triggers, context };
}

const rows = book => book.sheets.Transactions.values.slice(1);

test("saves wait their turn; reads don't take the lock", () => {
    const { post, lockLog } = loadCodeGs();
    post({ action: "getAllData", mode: "TEST" });
    assert.deepEqual(lockLog, []);
    post({ action: "addTransaction", mode: "TEST", date: "2026-12-01", amount: "99", details: "Coffee", account: "ACC_1" });
    assert.deepEqual(lockLog, ["lock", "release"]);
});

test("a busy sheet says so instead of saving at the same time", () => {
    const { post, book } = loadCodeGs({ lockFree: false });
    const answer = post({ action: "addTransaction", mode: "TEST", date: "2026-12-01", amount: "99", details: "Coffee", account: "ACC_1" });
    assert.equal(answer.success, false);
    assert.equal(answer.busy, true);
    assert.equal(rows(book).length, 0);
});

test("text that Sheets would treat as a formula or number stays text", () => {
    const { post, book } = loadCodeGs();
    post({ action: "addTransaction", mode: "TEST", date: "2026-12-01", amount: "500", details: "+63 917 123 4567", account: "ACC_1" });
    post({ action: "addTransaction", mode: "TEST", date: "2026-12-01", amount: "500", details: "=IMPORTXML(\"x\")", account: "ACC_1" });
    post({ action: "addTransaction", mode: "TEST", date: "2026-12-01", amount: "500", details: "Jollibee", account: "ACC_1" });
    const details = rows(book).map(row => row[3]);
    assert.deepEqual(details, ["'+63 917 123 4567", "'=IMPORTXML(\"x\")", "Jollibee"]);
    // Amounts stay numbers.
    assert.equal(rows(book)[0][2], "500");
});

test("a changing bill is recorded at what you paid", () => {
    const { post, book } = loadCodeGs();
    const answer = post({ action: "generateSingleBill", mode: "TEST", billId: "RB005", amount: "4380.00", returnChanges: "1" });
    assert.equal(answer.success, true);
    assert.equal(answer.amount, 4380);
    const [row] = rows(book);
    assert.equal(row[2], 4380);
    assert.equal(row[3], "Meralco");
    assert.equal(row[10], "RB005");
    // Only the new row comes back, not the whole activity tab.
    assert.equal(answer.changes[0].upsert.length, 1);
});

test("without an amount the bill's usual amount is used", () => {
    const { post, book } = loadCodeGs();
    post({ action: "generateSingleBill", mode: "TEST", billId: "RB005", amount: "" });
    assert.equal(rows(book)[0][2], 3200);
});

test("the same bill recorded twice on one day is saved once", () => {
    const { post, book } = loadCodeGs();
    post({ action: "generateSingleBill", mode: "TEST", billId: "RB005" });
    const again = post({ action: "generateSingleBill", mode: "TEST", billId: "RB005" });
    assert.equal(again.success, true);
    assert.equal(again.alreadySaved, true);
    assert.equal(rows(book).length, 1);
});

test("weekly backup: copies the Personal sheet, keeps the newest 8, one Sunday trigger", () => {
    const { context, drive, triggers } = loadCodeGs();
    context.setupWeeklyBackup();
    context.setupWeeklyBackup();   // running it again doesn't double the trigger
    assert.equal(triggers.length, 1);
    assert.equal(triggers[0].handler, "backupPersonalSheet");
    assert.equal(triggers[0].day, "SUNDAY");
    for (let i = 0; i < 8; i++) context.backupPersonalSheet();
    assert.equal(drive.copies.length, 10);
    assert.equal(drive.trashed.length >= 2, true, "older copies go to the bin");
    assert.match(drive.copies[0].name, /^Wealth Planner backup /);
});
