// Share a screenshot to the app (Android): the share target in
// the manifest, the service worker that catches the shared
// picture (sw.js), and the reading rules for GCash and Maya
// screenshots (shareReceipt.js).
//
// The wallet texts below are what the phone's reader returned
// for test screenshots laid out like GCash and Maya receipts,
// including its usual slips (₱ read as $ or £).
//
// Run: node --test tests/

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const fs = require("fs");
const vm = require("vm");
const { createSandbox } = require("./harness");
const { account, tx, sheetDate } = require("./scenarios");

const ROOT = path.join(__dirname, "..");

function household() {
    return {
        accounts: [
            account("ACC_BPI", "BPI Savings", "Savings", "Asset", 90000),
            account("ACC_GC", "GCash", "E-Wallet", "Asset", 8000),
            account("ACC_MAYA", "Maya Wallet", "E-Wallet", "Asset", 5000)
        ],
        categories: [
            { categoryName: "Dining Out", budgetType: "Expense" },
            { categoryName: "Health", budgetType: "Expense" },
            { categoryName: "Family", budgetType: "Expense" },
            { categoryName: "Salary", budgetType: "Income" }
        ],
        recurringBills: [],
        transactions: [
            tx(sheetDate(2026, 11, 15), 120000, "Income", "ACC_BPI", { Details: "Salary", budgetPosition: "Salary" })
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
    gcashSend: [
        line("JU**N D.", 90), line("+63 917 *** 4567", 92), line("Sent via GCash", 93),
        line("Amount                                 500.00", 97),
        line("Total Amount Sent                      £500.00", 89),
        line("Ref No. 5012 345 678901          Dec 1, 2026 10:30 AM")
    ],
    gcashMerchant: [
        line("Paid to"), line("JOLLIBEE BGC HIGH STREET"), line("Paid via GCash"),
        line("Amount                                 385.00", 97),
        line("Total Amount Paid                      $385.00", 87),
        line("Ref No. 7002 118 552310         Nov 29, 2026 12:04 PM")
    ],
    mayaPay: [
        line("Payment successful"), line("P1,249.75", 91), line("You paid Mercury Drug Ayala"),
        line("Merchant                         Mercury Drug Ayala"),
        line("Payment method                         Maya Wallet"),
        line("Date and time              Nov 28, 2026, 7:41 PM"),
        line("Reference ID                               A1B2C3D4E5F6", 92)
    ],
    mayaSend: [
        line("Sent money"), line("$2,000.00", 57),
        line("Recipient                              Maria Santos"),
        line("Mobile number                     +63 918 eee 2231", 86),
        line("Date and time                Nov 30, 2026, 8:14 AM"),
        line("Reference ID                      9F8E7D6C5B4A", 83)
    ],
    gcashReceived: [
        line("You have received"), line("$1,500.00", 16), line("from PE**O S.", 92),
        line("Ref No. 3001 555 000111           Nov 27, 2026 9:00 AM")
    ]
};

const read = (sb, lines) =>
    sb.get(`applyWalletScreenshot(parseReceiptText(${JSON.stringify({ lines })}), ${JSON.stringify({ lines })})`);

test("the manifest lists the app in Android's Share menu for pictures", () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.webmanifest"), "utf8"));
    const share = manifest.share_target;
    assert.equal(share.action, "./share-receipt");
    assert.equal(share.method, "POST");
    assert.equal(share.enctype, "multipart/form-data");
    assert.equal(share.params.files.length, 1);
    assert.equal(share.params.files[0].name, "receipt");
    assert.ok(share.params.files[0].accept.includes("image/*"), "pictures (PDF and CSV: share-statements.test.js)");
    const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
    assert.ok(html.indexOf("shareReceipt.js") > html.indexOf("bankText.js"));
    assert.match(html, /id="receiptShareTip"[^>]*hidden/);
});

// sw.js in a sandbox with Node's own Request, FormData, Response
// and a pretend cache.
// Like the real Cache: a Request is looked up by its address.
const cacheKey = key => (typeof key === "string" ? key : key.url);

function loadWorker() {
    const stored = new Map();
    const listeners = {};
    const cache = {
        put: async (key, response) => { stored.set(cacheKey(key), response); },
        delete: async key => stored.delete(cacheKey(key)),
        match: async key => stored.get(cacheKey(key))
    };
    const context = {
        self: {
            registration: { scope: "https://example.test/wealth-planner/" },
            clients: { claim: async () => {} },
            skipWaiting() {},
            addEventListener: (name, fn) => { listeners[name] = fn; }
        },
        caches: { open: async () => cache, keys: async () => [] },
        // The network: answers app files unless switched off.
        fetch: async request => {
            if (network.offline) throw new TypeError("Failed to fetch");
            const response = new Response("fresh " + new URL(request.url || request, "https://example.test/wealth-planner/").pathname);
            Object.defineProperty(response, "type", { value: "basic" });
            return response;
        },
        setTimeout, Promise, Set,
        Response, URL, Error
    };
    const network = { offline: false };
    context.self.location = new URL("https://example.test/wealth-planner/sw.js");
    vm.createContext(context);
    vm.runInContext(fs.readFileSync(path.join(ROOT, "sw.js"), "utf8"), context, { filename: "sw.js" });
    const fetch = async request => {
        let answer = null;
        listeners.fetch({ request, respondWith: promise => { answer = promise; }, waitUntil: promise => promise });
        return answer ? await answer : null;
    };
    return { stored, fetch, network };
}

test("the service worker keeps a shared screenshot and opens the app", async () => {
    const worker = loadWorker();
    const form = new FormData();
    form.append("receipt", new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }), "Screenshot_GCash.png");
    const response = await worker.fetch(new Request("https://example.test/wealth-planner/share-receipt", { method: "POST", body: form }));
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("Location"), "https://example.test/wealth-planner/?shared=receipt");
    const kept = worker.stored.get("./share-inbox/file");
    assert.ok(kept, "the picture is kept for the app");
    assert.equal(kept.headers.get("Content-Type"), "image/png");
    assert.equal(decodeURIComponent(kept.headers.get("X-File-Name")), "Screenshot_GCash.png");
    assert.equal((await kept.arrayBuffer()).byteLength, 4);
});

test("a shared bank text is kept for Paste a bank text", async () => {
    const worker = loadWorker();
    const form = new FormData();
    form.append("text", "BDO: Your card ending 4821 was used for PHP1,250.00 at SHELL C5 on 11/30/26");
    const response = await worker.fetch(new Request("https://example.test/wealth-planner/share-receipt", { method: "POST", body: form }));
    assert.equal(response.headers.get("Location"), "https://example.test/wealth-planner/?shared=receipt");
    assert.match(await worker.stored.get("./share-inbox/text").text(), /PHP1,250\.00/);
});

test("an empty share opens the app with a gentle note, and other requests are left alone", async () => {
    const worker = loadWorker();
    const response = await worker.fetch(new Request("https://example.test/wealth-planner/share-receipt", { method: "POST", body: new FormData() }));
    assert.equal(response.headers.get("Location"), "https://example.test/wealth-planner/?shared=failed");
    assert.equal(await worker.fetch(new Request("https://example.test/script-elsewhere.js")), null,
        "files from other sites are left alone");
    const opened = await worker.fetch(new Request("https://example.test/wealth-planner/share-receipt"));
    assert.equal(opened.headers.get("Location"), "https://example.test/wealth-planner/");
});

test("the app's own files come fresh from the network, and from the phone when offline", async () => {
    const worker = loadWorker();
    const online = await worker.fetch(new Request("https://example.test/wealth-planner/app.js"));
    assert.equal(await online.text(), "fresh /wealth-planner/app.js", "online: always the newest file");
    await new Promise(resolve => setImmediate(resolve));
    worker.network.offline = true;
    const kept = await worker.fetch(new Request("https://example.test/wealth-planner/app.js"));
    assert.ok(kept, "offline: the copy kept on the phone");
    assert.equal(await kept.text(), "fresh /wealth-planner/app.js");
    assert.equal(await worker.fetch(new Request("https://example.test/wealth-planner/app.js", { method: "POST", body: "x" })), null,
        "posts (and so every call to the Sheet) are never kept");
});

test("the app knows when it was opened from a share", async () => {
    const sb = await open();
    assert.equal(sb.get(`sharedArrival("?shared=receipt")`), "receipt");
    assert.equal(sb.get(`sharedArrival("?shared=failed")`), "failed");
    assert.equal(sb.get(`sharedArrival("?shared=<script>")`), "");
    assert.equal(sb.get(`sharedArrival("")`), "");
});

test("GCash payment to a store: store, amount, date and the GCash account", async () => {
    const sb = await open();
    const parsed = read(sb, SHOTS.gcashMerchant);
    assert.equal(parsed.merchant, "Jollibee");
    assert.equal(parsed.amount, 385);
    assert.equal(parsed.date, "2026-11-29");
    assert.equal(parsed.sourceName, "GCash");
    assert.deepEqual([parsed.doubt.merchant, parsed.doubt.amount, parsed.doubt.date], [false, false, false]);
    assert.equal(parsed.ref.rrn, "7002118552310");
    sb.context.__p = parsed;
    const suggestion = sb.get("suggestReceiptDetails(__p)");
    assert.equal(suggestion.accountId, "ACC_GC");
    assert.equal(suggestion.categoryName, "Dining Out");
});

test("GCash send: the masked name is kept and marked Check, never 'Sent via GCash'", async () => {
    const sb = await open();
    const parsed = read(sb, SHOTS.gcashSend);
    assert.equal(parsed.merchant, "JU**N D.");
    assert.equal(parsed.doubt.merchant, true);
    assert.equal(parsed.amount, 500);
    assert.equal(parsed.doubt.amount, false, "Amount and Total Amount Sent agree");
    assert.equal(parsed.date, "2026-12-01");
    assert.equal(parsed.sourceName, "GCash");
    assert.equal(parsed.doubt.card, false);
});

test("Maya payment: the store from 'Merchant', the Maya account", async () => {
    const sb = await open();
    const parsed = read(sb, SHOTS.mayaPay);
    assert.equal(parsed.merchant, "Mercury Drug");
    assert.equal(parsed.amount, 1249.75);
    assert.equal(parsed.date, "2026-11-28");
    assert.equal(parsed.sourceName, "Maya");
    sb.context.__p = parsed;
    assert.equal(sb.get("suggestReceiptDetails(__p)").accountId, "ACC_MAYA");
});

test("Maya send: the recipient, and a shaky amount stays marked Check", async () => {
    const sb = await open();
    const parsed = read(sb, SHOTS.mayaSend);
    assert.equal(parsed.merchant, "Maria Santos");
    assert.equal(parsed.amount, 2000);
    assert.equal(parsed.doubt.amount, true);
    assert.equal(parsed.date, "2026-11-30");
});

test("money received is spotted, and the review says to use Log income", async () => {
    const sb = await open();
    const parsed = read(sb, SHOTS.gcashReceived);
    assert.equal(parsed.moneyIn, true);
    sb.context.__p = parsed;
    assert.match(sb.get("describeReceiptRead(__p, false)"), /money coming in/);
});

test("paper receipts are left exactly as the receipt rules read them", async () => {
    const sb = await open();
    const slip = "JOLLIBEE FOODS CORP\nSM MEGAMALL\nTOTAL 245.00\nCASH 500.00\nCHANGE 255.00\n11/28/2026";
    const plain = sb.get(`parseReceiptText(${JSON.stringify(slip)})`);
    const after = sb.get(`applyWalletScreenshot(parseReceiptText(${JSON.stringify(slip)}), ${JSON.stringify(slip)})`);
    assert.deepEqual(after, plain);
    assert.equal(sb.get(`isWalletScreenshot(${JSON.stringify(slip)})`), false);
});
