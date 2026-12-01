// The golden demo dataset (DemoData.gs) and the "Load demo
// profile" button (demoProfile.js).
//
// 1. Reset writes ONLY to the Test spreadsheet, and refuses when
//    the Test and Personal IDs are the same.
// 2. Every story shows the cards it is built for, on any day of
//    the month, with believable balances.
// 3. The demo profile never touches your own profile.
//
// Run: node --test tests/

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { createSandbox } = require("./harness");
const { demo, buildDemoAppData } = require("./demo-loader");

const ROOT = path.join(__dirname, "..");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Days spread over a month and across a year end, so the story
// works whatever day it is reset.
const DAYS = [
    "2026-11-30", "2026-12-01", "2026-12-05", "2026-12-08", "2026-12-14",
    "2026-12-15", "2026-12-16", "2026-12-22", "2026-12-28", "2027-01-03",
    "2027-02-28", "2027-03-01"
];

// ---------- Apps Script fakes ----------

function fakeSheet(name) {
    const cells = { values: [], formats: {} };
    const sheet = {
        name,
        cells,
        getLastColumn: () => (cells.values[0] || []).length,
        getLastRow: () => cells.values.length,
        getRange(row, col, rows = 1, cols = 1) {
            return {
                getValues: () => {
                    const out = [];
                    for (let r = 0; r < rows; r++) {
                        const line = cells.values[row - 1 + r] || [];
                        out.push(Array.from({ length: cols }, (_, c) => line[col - 1 + c] ?? ""));
                    }
                    return out;
                },
                setValues(values) {
                    values.forEach((line, r) => {
                        const target = cells.values[row - 1 + r] || (cells.values[row - 1 + r] = []);
                        line.forEach((value, c) => { target[col - 1 + c] = value; });
                    });
                    return this;
                },
                clearContent() {
                    for (let r = 0; r < rows; r++) {
                        const line = cells.values[row - 1 + r];
                        if (line) for (let c = 0; c < cols; c++) line[col - 1 + c] = "";
                    }
                    cells.values = cells.values.filter((line, i) => i === 0 || line.some(v => v !== ""));
                    return this;
                },
                setFontWeight() { return this; },
                setNumberFormat() { return this; }
            };
        },
        setFrozenRows() {}
    };
    return sheet;
}

function fakeSpreadsheet(id) {
    const sheets = {};
    return {
        id,
        sheets,
        getId: () => id,
        getName: () => id,
        getSheetByName: name => sheets[name] || null,
        insertSheet: name => (sheets[name] = fakeSheet(name))
    };
}

function loadAppsScript(props) {
    const books = {};
    const opened = [];
    const context = {
        console,
        Date,
        Math,
        JSON,
        Object,
        Array,
        String,
        Number,
        PropertiesService: {
            getScriptProperties: () => ({ getProperty: key => props[key] || null })
        },
        SpreadsheetApp: {
            openById(id) {
                opened.push(id);
                return books[id] || (books[id] = fakeSpreadsheet(id));
            },
            flush() {}
        },
        LockService: {
            getScriptLock: () => ({ waitLock() {}, releaseLock() {} })
        },
        Logger: { log() {} }
    };
    vm.createContext(context);
    // Code.gs first: DemoData.gs uses its AdvisorMemory and
    // MonthlyPlans headers, as it does in Apps Script.
    vm.runInContext(fs.readFileSync(path.join(ROOT, "Code.gs"), "utf8"), context);
    vm.runInContext(fs.readFileSync(path.join(ROOT, "DemoData.gs"), "utf8"), context);
    return { context, books, opened };
}

// ---------- 1. Safety ----------

test("reset writes only to the Test spreadsheet", () => {
    const { context, books, opened } = loadAppsScript({
        TEST_SPREADSHEET_ID: "TEST_ID",
        PERSONAL_SPREADSHEET_ID: "PERSONAL_ID"
    });
    context.resetDemoData();
    assert.deepEqual([...new Set(opened)], ["TEST_ID"]);
    assert.equal(books.PERSONAL_ID, undefined);
    const tabs = Object.keys(books.TEST_ID.sheets).sort();
    assert.deepEqual(tabs, ["Accounts", "AdvisorMemory", "Categories", "Goals", "MonthlyPlans", "RecurringBills", "Transactions"]);
    const accounts = books.TEST_ID.sheets.Accounts.cells.values;
    assert.equal(accounts[0][0], "Account ID");
    assert.ok(accounts.length > 5);
});

test("reset refuses when Test and Personal are the same sheet", () => {
    const { context, opened } = loadAppsScript({
        TEST_SPREADSHEET_ID: "SAME_ID",
        PERSONAL_SPREADSHEET_ID: "SAME_ID"
    });
    assert.throws(() => context.resetDemoData(), /same sheet/);
    assert.deepEqual(opened, []);
});

test("reset refuses when there is no Test sheet", () => {
    const { context, opened } = loadAppsScript({ PERSONAL_SPREADSHEET_ID: "PERSONAL_ID" });
    assert.throws(() => context.resetDemoData(), /TEST_SPREADSHEET_ID is missing/);
    assert.deepEqual(opened, []);
});

test("reset keeps the tab's own column order and clears old rows", () => {
    const { context, books } = loadAppsScript({ TEST_SPREADSHEET_ID: "TEST_ID" });
    const book = context.SpreadsheetApp.openById("TEST_ID");
    const sheet = book.insertSheet("Goals");
    sheet.cells.values = [
        ["Goal", "Goal ID", "Target"],
        ["Old goal", "GOAL1", 5],
        ["Older goal", "GOAL2", 9]
    ];
    context.resetDemoData();
    const values = books.TEST_ID.sheets.Goals.cells.values;
    assert.deepEqual(values[0].slice(0, 3), ["Goal", "Goal ID", "Target"]);
    assert.ok(!values.some(line => line[1] === "GOAL1" || line[1] === "GOAL2"));
    assert.equal(values[1][0], "Emergency Fund");
});

// ---------- 2. The stories ----------

// The Use test data switch, as setAppMode leaves it.
function useTestData(sb) {
    sb.run(`appMode = "TEST"; localStorage.setItem("appMode", "TEST")`);
}

async function openDemo(day, story, { demoProfile = true } = {}) {
    const today = `${day}T10:00:00`;
    const sb = createSandbox({ today });
    useTestData(sb);
    if (demoProfile) await sb.run("loadDemoProfile()");
    sb.load(buildDemoAppData(today, story));
    const d = new Date(today);
    sb.setView(d.getFullYear(), MONTHS[d.getMonth()]);
    await sb.refresh();
    return sb;
}

// Copied out of the sandbox so deepEqual compares plain arrays.
const plain = value => JSON.parse(JSON.stringify(value));
const types = sb => plain(sb.get("getRankedOpportunities().map(o => o.type)"));

test("no money appears from nowhere: asset accounts never start below zero", () => {
    ["GROWING", "BONUS", "BUILDING"].forEach(story => {
        for (let i = 0; i < 70; i++) {
            const day = new Date(2026, 10, 25 + i, 10);
            const data = buildDemoAppData(day.toISOString(), story);
            data.accounts.forEach(account => {
                assert.ok(
                    account.openingBalance >= 0,
                    `${story} ${day.toDateString()}: ${account.accountName} starts at ${account.openingBalance}`
                );
            });
        }
    });
});

test("dates run up to today and no further, over twelve months", () => {
    const data = demo.demoBuildDataset_(new Date(2026, 11, 8, 10), "GROWING");
    const dates = data.Transactions.map(row => row.Date).sort();
    assert.equal(dates[0].slice(0, 7), "2026-01");
    assert.ok(dates[dates.length - 1] <= "2026-12-08");
    assert.ok(data.Transactions.length > 500);
});

test("bill watch story: Meralco jumps, Netflix price changes, PLDT isn't a bill", () => {
    const data = demo.demoBuildDataset_(new Date(2026, 11, 8, 10), "GROWING");
    const paid = id => data.Transactions.filter(row => row["Recurring Bill ID"] === id).map(row => row.Amount);
    assert.deepEqual(paid("RB005").slice(-3), [2960, 3080, 4380]);
    assert.equal(paid("RB007").slice(-1)[0], 619);
    assert.ok(paid("RB007").slice(0, -1).every(amount => amount === 549));
    assert.ok(!data.RecurringBills.some(bill => /pldt/i.test(bill["Bill Name"])));
    const pldt = data.Transactions.filter(row => row.Details === "PLDT Fibr");
    assert.equal(pldt.length, 11, "Jan to Nov: December's is due on the 12th");
    assert.ok(pldt.every(row => row.Amount === 1899 && !row["Recurring Bill ID"]));
});

test("every demo account has a coloured badge the app understands", () => {
    const data = demo.demoBuildDataset_(new Date(2026, 11, 8, 10), "GROWING");
    data.Accounts.forEach(account => {
        assert.match(account.Icon, /^(auto|icon:[a-z-]+)\|[a-z]+$/, account["Account Name"]);
    });
});

test("main story: pay off a card, invest, finish a goal, every day of the month", async () => {
    for (const day of DAYS) {
        const sb = await openDemo(day, "GROWING");
        const found = types(sb);
        ["DEBT_REDUCTION", "INVESTMENT_DEPLOYMENT", "GOAL_COMPLETION"].forEach(type =>
            assert.ok(found.includes(type), `${day}: missing ${type} in ${found}`)
        );
        assert.ok(!found.includes("PROTECTION_GAP"), `${day}: reserve should be full`);
        assert.equal(sb.get("getWealthState()"), "GOAL_ACCELERATION");
        const spare = sb.get("getSpareCash()");
        assert.ok(spare.amount > 50000 && spare.amount < 80000, `${day}: spare cash ${spare.amount}`);
        const debt = sb.get(`getRankedOpportunities().find(o => o.type === "DEBT_REDUCTION")`);
        assert.equal(debt.details.accountId, "ACC_DEMO_BDO");
        assert.equal(debt.details.rateEstimated, false, "uses the demo card rate");
        // The harness has no Sheet, so saving the month's plan
        // "fails"; anything else is a real error.
        assert.deepEqual(sb.errors.filter(e => !/monthly plan/i.test(e)), [], day);
    }
});

test("bonus story: the 13th month pay gets its own split card first", async () => {
    for (const day of ["2026-11-30", "2026-12-16", "2027-03-01"]) {
        const sb = await openDemo(day, "BONUS");
        const found = types(sb);
        assert.equal(found[0], "WINDFALL", `${day}: ${found}`);
        const card = sb.get(`getRankedOpportunities()[0]`);
        assert.equal(card.wealthImpact, 120000);
        assert.match(card.title, /13th month pay/);
    }
});

test("building story: fill the emergency fund first, with a date", async () => {
    const sb = await openDemo("2026-11-30", "BUILDING");
    assert.deepEqual(types(sb), ["PROTECTION_GAP"]);
    const card = sb.get(`getRankedOpportunities()[0]`);
    assert.ok(card.details.monthsToFill > 0 && card.details.monthsToFill <= 12, JSON.stringify(card.details));
    const answer = sb.get(`answerAdvisorQuestion("When will my emergency fund be full?")`);
    assert.match(answer.title, /In about \d+ months/);
});

test("Ask the advisor has a real answer for each starter question", async () => {
    const sb = await openDemo("2026-11-30", "GROWING");
    const questions = sb.get("ASK_STARTERS").concat([
        "Pay off my BDO Visa Platinum",
        "When will I reach Japan Trip?",
        "What if I get a ₱50,000 bonus?"
    ]);
    questions.forEach(question => {
        sb.context.__question = question;
        const answer = sb.get("answerAdvisorQuestion(__question)");
        assert.ok(!["OUT_OF_SCOPE", "UNKNOWN"].includes(answer.type), `${question}: ${answer.type}`);
        assert.ok(answer.title && !/couldn't/i.test(answer.title), `${question}: ${answer.title}`);
    });
});

test("advisor track record shows measured results", async () => {
    const sb = await openDemo("2026-11-30", "GROWING");
    const effectiveness = sb.get("getAdvisorEffectiveness()");
    assert.equal(effectiveness.effectivenessLevel, "HIGH");
    assert.ok(effectiveness.measuredActed >= 3);
    assert.equal(sb.get("getMonthlyPlanHistoryOptions().length"), 3);
});

// ---------- 3. The demo profile ----------

test("demo profile only applies to Test data and never touches yours", async () => {
    const sb = createSandbox({ today: "2026-11-30T10:00:00" });
    sb.run(`saveProfile({ stability: "variable", paydays: [10], risk: "growth", reserveMonths: 9 })`);
    const mine = sb.get(`localStorage.getItem("wpProfile")`);

    // Personal data: the button refuses.
    assert.equal(await sb.run("loadDemoProfile()"), false);
    assert.equal(sb.get("getSavedProfile().reserveMonths"), 9);

    useTestData(sb);
    assert.equal(await sb.run("loadDemoProfile()"), true);
    assert.equal(sb.get("getSavedProfile().displayName"), "Miguel");
    assert.deepEqual(plain(sb.get("CONFIG.protection.payCycle.paydays")), [15, 30]);
    assert.equal(sb.get(`getDebtRate({ accountId: "ACC_DEMO_BDO", assetClass: "Credit Card" }).label`), "3.5% a month");
    assert.equal(sb.get(`getReceiptCardAccount("4821")`), "ACC_DEMO_BDO");
    assert.equal(sb.get(`localStorage.getItem("wpProfile")`), mine);

    // Back to Personal data: your profile again.
    await sb.run(`setAppMode("PERSONAL")`);
    assert.equal(sb.get("getSavedProfile().reserveMonths"), 9);
    assert.deepEqual(plain(sb.get("CONFIG.protection.payCycle.paydays")), [10]);

    // Removing the demo profile in Test data brings yours back there too.
    useTestData(sb);
    assert.equal(sb.get("getSavedProfile().displayName"), "Miguel");
    await sb.run("removeDemoProfile()");
    assert.equal(sb.get("getSavedProfile().reserveMonths"), 9);
    assert.equal(sb.get(`getReceiptCardAccount("4821")`), "");
    assert.equal(sb.get(`localStorage.getItem("wpProfile")`), mine);
});

test("loading the demo profile after the data redoes the advice", async () => {
    const today = "2026-11-30T14:00:00";
    const sb = createSandbox({ today });
    useTestData(sb);
    sb.load(buildDemoAppData(today, "BUILDING"));
    sb.setView(2026, "Nov");
    await sb.refresh();
    await sb.run("loadDemoProfile()");
    await sb.refresh();
    assert.equal(sb.get("getMonthlyWealthBrief().headline"), "Build Emergency Reserve");
});

test("the demo account IDs are the same in the Sheet story and the app", () => {
    const sb = createSandbox();
    const appIds = sb.get("DEMO_ACCOUNT_IDS");
    Object.entries(appIds).forEach(([key, id]) => {
        assert.equal(demo.WP_DEMO_ACCOUNT[key], id, key);
    });
});
