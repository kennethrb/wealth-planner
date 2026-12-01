// Share a statement to the app (Android) and the bundled PDF reader:
//   - the manifest offers Wealth Planner for PDF and CSV shares
//   - sw.js sends a shared PDF/CSV to Import a statement and a
//     picture to Scan Receipt, as before
//   - the app opens a shared statement straight in Import a
//     statement, with the password box for a locked PDF
//   - pdf.js ships with the app: nothing loaded from another site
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
const read = file => fs.readFileSync(path.join(ROOT, file), "utf8");

// sw.js with Node's own Request, FormData and Response and a pretend cache.
function loadWorker() {
    const stored = new Map();
    const listeners = {};
    const key = k => (typeof k === "string" ? k : k.url);
    const cache = {
        put: async (k, response) => { stored.set(key(k), response); },
        delete: async k => stored.delete(key(k)),
        match: async k => stored.get(key(k))
    };
    const fetched = [];
    const context = {
        self: {
            registration: { scope: "https://example.test/wealth-planner/" },
            clients: { claim: async () => {} },
            skipWaiting() {},
            addEventListener: (name, fn) => { listeners[name] = fn; }
        },
        caches: { open: async () => cache, keys: async () => [] },
        fetch: async request => {
            const url = typeof request === "string" ? request : request.url;
            fetched.push(url);
            return new Response(url === "./" ? `<script src="app.js"></script>` : "file");
        },
        setTimeout, Promise, Set, Response, URL, Error
    };
    context.self.location = new URL("https://example.test/wealth-planner/sw.js");
    vm.createContext(context);
    vm.runInContext(read("sw.js"), context, { filename: "sw.js" });
    const share = async form => {
        let answer = null;
        listeners.fetch({
            request: new Request("https://example.test/wealth-planner/share-receipt", { method: "POST", body: form }),
            respondWith: p => { answer = p; },
            waitUntil: p => p
        });
        return answer;
    };
    const install = async () => {
        let work = null;
        listeners.install({ waitUntil: p => { work = p; } });
        await work;
    };
    return { stored, share, install, fetched };
}

const fileForm = (bytes, type, name) => {
    const form = new FormData();
    form.append("receipt", new Blob([bytes], { type }), name);
    return form;
};

test("the manifest offers the app for PDF and CSV shares, and still for pictures", () => {
    const manifest = JSON.parse(read("manifest.webmanifest"));
    const files = manifest.share_target.params.files;
    assert.equal(files.length, 1);
    assert.equal(files[0].name, "receipt", "same field sw.js reads");
    for (const type of ["image/*", "application/pdf", "application/octet-stream", "text/csv", "text/comma-separated-values", "application/vnd.ms-excel", ".pdf", ".csv"]) {
        assert.ok(files[0].accept.includes(type), type);
    }
    assert.equal(manifest.share_target.enctype, "multipart/form-data");
});

test("a shared PDF statement is kept and opens Import a statement", async () => {
    const worker = loadWorker();
    const response = await worker.share(fileForm(new Uint8Array([37, 80, 68, 70]), "application/pdf", "BDO_Statement_Nov.pdf"));
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("Location"), "https://example.test/wealth-planner/?shared=statement");
    const kept = worker.stored.get("./share-inbox/file");
    assert.equal(kept.headers.get("Content-Type"), "application/pdf");
    assert.equal(decodeURIComponent(kept.headers.get("X-File-Name")), "BDO_Statement_Nov.pdf");
    assert.equal((await kept.arrayBuffer()).byteLength, 4);
});

test("a CSV goes to Import a statement however the sending app labels it", async () => {
    for (const [type, name] of [["text/csv", "gcash.csv"], ["text/comma-separated-values", "maya.csv"], ["application/vnd.ms-excel", "bpi.csv"], ["", "history.csv"]]) {
        const worker = loadWorker();
        const response = await worker.share(fileForm("Date,Description,Amount\n", type, name));
        assert.equal(response.headers.get("Location"), "https://example.test/wealth-planner/?shared=statement", `${type || "no type"} ${name}`);
    }
});

test("a bank email's PDF labelled octet-stream with no .pdf name goes to Import a statement", async () => {
    const worker = loadWorker();
    const response = await worker.share(fileForm(new Uint8Array([37, 80, 68, 70, 45]), "application/octet-stream", "attachment"));
    assert.equal(response.headers.get("Location"), "https://example.test/wealth-planner/?shared=statement");
});

test("a picture with no type but a picture name still opens Scan Receipt", async () => {
    const worker = loadWorker();
    const response = await worker.share(fileForm(new Uint8Array([1, 2]), "", "IMG_2041.jpg"));
    assert.equal(response.headers.get("Location"), "https://example.test/wealth-planner/?shared=receipt");
});

test("a shared picture still opens Scan Receipt", async () => {
    const worker = loadWorker();
    const response = await worker.share(fileForm(new Uint8Array([137, 80, 78, 71]), "image/png", "Screenshot_GCash.png"));
    assert.equal(response.headers.get("Location"), "https://example.test/wealth-planner/?shared=receipt");
});

test("the PDF reader ships with the app and the service worker keeps it for offline", async () => {
    for (const file of ["vendor/pdfjs/pdf.min.js", "vendor/pdfjs/pdf.worker.min.js", "vendor/pdfjs/LICENSE"]) {
        assert.ok(fs.statSync(path.join(ROOT, file)).size > 1000, file);
    }
    assert.match(read("vendor/pdfjs/pdf.min.js"), /3\.11\.174/);
    const source = read("statementImport.js");
    assert.doesNotMatch(source, /https?:\/\/[^"'\s]*(jsdelivr|unpkg|cdnjs|pdfjs)/i, "no PDF reader from another site");
    assert.match(source, /STATEMENT_PDF_URL = "vendor\/pdfjs\/pdf\.min\.js"/);
    assert.match(source, /STATEMENT_PDF_WORKER_URL = "vendor\/pdfjs\/pdf\.worker\.min\.js"/);

    const worker = loadWorker();
    await worker.install();
    assert.ok(worker.fetched.includes("./vendor/pdfjs/pdf.min.js"));
    assert.ok(worker.fetched.includes("./vendor/pdfjs/pdf.worker.min.js"));
    assert.ok(worker.stored.has("./vendor/pdfjs/pdf.worker.min.js"), "kept on the phone at install");
});

function household() {
    return {
        accounts: [
            account("ACC_BPI", "BPI Savings", "Savings", "Asset", 90000),
            account("ACC_GC", "GCash", "E-Wallet", "Asset", 8000)
        ],
        categories: [{ categoryName: "Dining Out", budgetType: "Expense" }, { categoryName: "Salary", budgetType: "Income" }],
        recurringBills: [],
        transactions: [tx(sheetDate(2026, 11, 15), 120000, "Income", "ACC_BPI", { Details: "Salary", budgetPosition: "Salary" })],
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

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

test("the app knows a statement share and sends files by what they are", async () => {
    const sb = await open();
    assert.equal(sb.get(`sharedArrival("?shared=statement")`), "statement");
    assert.equal(sb.get(`isSharedStatement({ type: "application/pdf", name: "x.pdf" })`), true);
    assert.equal(sb.get(`isSharedStatement({ type: "", name: "GCash history.CSV" })`), true);
    assert.equal(sb.get(`isSharedStatement({ type: "application/vnd.ms-excel", name: "bpi.csv" })`), true);
    assert.equal(sb.get(`isSharedStatement({ type: "image/jpeg", name: "receipt.jpg" })`), false);
    assert.equal(sb.get(`isSharedStatement({ type: "image/png", name: "statement.pdf.png" })`), false);
});

test("a shared CSV opens Import a statement already read", async () => {
    const sb = await open();
    const csv = "Date,Description,Amount\n2026-11-28,JOLLIBEE BGC,-385.00\n2026-11-29,MERCURY DRUG,-1249.75\n";
    sb.run(`startStatementFromFile({ name: "gcash.csv", type: "text/csv", text: async () => ${JSON.stringify(csv)} })`);
    await settle();
    assert.equal(sb.get("statementImport.parsed.rows.length"), 2);
    const body = sb.get(`document.getElementById("detailSheetBody").innerHTML`);
    assert.match(body, /gcash\.csv/);
    assert.match(body, /Find what's missing/);
});

test("a shared locked PDF shows the password box, and the password is only used on the phone", async () => {
    const sb = await open();
    sb.run(`
        __passwords = [];
        __uploads = 0;
        pdfjsLib = {
            GlobalWorkerOptions: {},
            getDocument: ({ password }) => {
                __passwords.push(password || "");
                const e = new Error(password ? "Incorrect Password" : "No password given");
                e.name = "PasswordException";
                return { promise: Promise.reject(e) };
            }
        };
    `);
    const calls = sb.apiCalls ? sb.apiCalls.length : 0;
    sb.run(`startStatementFromFile({ name: "BDO.pdf", type: "application/pdf", arrayBuffer: async () => new ArrayBuffer(4) })`);
    await settle(); await settle();
    let body = sb.get(`document.getElementById("detailSheetBody").innerHTML`);
    assert.match(body, /This PDF has a password/);
    assert.match(body, /BDO\.pdf/);
    sb.run(`document.getElementById("statementPassword").value = "secret"; retryStatementPassword()`);
    await settle(); await settle();
    body = sb.get(`document.getElementById("detailSheetBody").innerHTML`);
    assert.match(body, /didn(?:'|&#039;)t open it/);
    assert.deepEqual(Array.from(sb.get("__passwords")), ["", "secret"]);
    if (sb.apiCalls) assert.equal(sb.apiCalls.length, calls, "nothing sent anywhere");
});

test("a PDF with no .pdf name and no type is still read as a PDF", async () => {
    const sb = await open();
    sb.run(`
        __opened = 0;
        pdfjsLib = { GlobalWorkerOptions: {}, getDocument: () => { __opened++; const e = new Error("No password given"); e.name = "PasswordException"; return { promise: Promise.reject(e) }; } };
    `);
    sb.run(`startStatementFromFile({ name: "attachment", type: "application/octet-stream",
        slice: () => ({ text: async () => "%PDF-" }), arrayBuffer: async () => new ArrayBuffer(4) })`);
    for (let i = 0; i < 4; i++) await settle();
    assert.equal(sb.get("__opened"), 1);
    assert.match(sb.get(`document.getElementById("detailSheetBody").innerHTML`), /This PDF has a password/);
});

test("an Excel file gets a plain note instead of a failed read", async () => {
    const sb = await open();
    sb.run(`startStatementFromFile({ name: "BPI.xlsx", type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", text: async () => "PK" })`);
    await settle();
    assert.match(sb.get("statementImport.error"), /Excel file/);
});

test("the Share tip shows in Import a statement on Android only", async () => {
    const sb = await open();
    sb.run(`openStatementImport()`);
    assert.doesNotMatch(sb.get(`document.getElementById("detailSheetBody").innerHTML`), /statement-share-tip/);
    sb.run(`navigator = { userAgent: "Mozilla/5.0 (Linux; Android 14)" }`);
    sb.run(`openStatementImport()`);
    assert.match(sb.get(`document.getElementById("detailSheetBody").innerHTML`), /Tap Share on it and choose Wealth Planner/);
});
