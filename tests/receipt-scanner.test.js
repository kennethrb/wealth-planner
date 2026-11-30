// The upgraded receipt scanner: photo clean-up (receiptImage.js),
// PH card terminal rules, the second closer reading, doubtful
// fields, the zoomable photo, and adding a category from Manage
// Categories.
//
// The five real receipts are in tests/fixtures/receipts/ (the
// cardholder's name covered). Their expected values are in
// expected.json; tests/tools/receipt-ocr-check.js runs the real
// reader on the photos. Here the reader's text is given directly.
//
// Run: node --test tests/

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const fs = require("fs");
const { createSandbox } = require("./harness");
const { account, tx, sheetDate } = require("./scenarios");

const EXPECTED = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "receipts", "expected.json"), "utf8")).receipts;

function household() {
    return {
        accounts: [
            account("ACC_SBD", "Security Bank Debit", "Checking", "Asset", 90000),
            account("ACC_GC", "GCash", "E-Wallet", "Asset", 8000),
            account("ACC_SBC", "Security Bank Credit", "Credit Card", "Liability", 12000)
        ],
        categories: [
            { categoryName: "Dining Out", budgetType: "Expense" },
            { categoryName: "Shopping", budgetType: "Expense" },
            { categoryName: "Health", budgetType: "Expense" },
            { categoryName: "Salary", budgetType: "Income" }
        ],
        recurringBills: [],
        transactions: [
            tx(sheetDate(2026, 11, 15), 120000, "Income", "ACC_SBD", { Details: "Salary", budgetPosition: "Salary" })
        ],
        goals: []
    };
}

async function open(data = household()) {
    const sb = createSandbox({ today: "2026-11-30T21:00:00" });
    sb.load(data);
    sb.setView(2026, "Nov");
    await sb.refresh();
    return sb;
}

const parse = (sb, input) => sb.get(`parseReceiptText(${JSON.stringify(input)})`);

// What each slip says, typed out exactly (name replaced).
const SLIPS = {
    "tongyang.jpg": `BDO
TONGYANG VENICE
UNIT A-107A1-A-108A
G/F VENICE GRAND CANAL MALL
MCKINLEY HILL FORT BONIFACIO
VERSION: 16.52
TID: 70076863          MID: 000000000000000
BATCH: 001453
INVOICE: 007586
**** **** **** 6475
JUAN DELA CRUZ
DEBIT
NOV 22, 26 19:09:25          C
CARD TYPE: DEBIT
APP CODE: 246897
RRN: 000000461814     APP: DEBIT MASTERCARD
AID: A0000000041010   TC: EE26BE80F64F3802
TOTAL:            PHP 4,704.86
--- CUSTOMER COPY ---`,
    "smstore-6383.jpg": `SMSTORE
SM STORE BACOOR
SM CITY BACOOR DEPARTMENT STORE
AGUINALDO HIWAY HABAY II BACOOR
CAVITE
POS TID 133
VERSION 16.1
TID: 70092289          MID: 000000000000000
BATCH: 002388          INVOICE: 018342
**** **** **** 6475
JUAN DELA CRUZ
DEBIT
NOV 30. 26 17:35:51          C
CARD TYPE:BANCNET      APP CODE: APPRVD
RRN: 000000271595      APP:DEBIT MASTERCARD
AID: A0000000041010    TC:213EC59D60E15918
TOTAL:            PHP6.383.34
--- CUSTOMER COPY ---
acquired by BDO`,
    "smstore-140.jpg": `SMSTORE
SM STORE BACOOR
SM CITY BACOOR DEPARTMENT STORE
AGUINALDO HIWAY HABAY II BACOOR
CAVITE
VERSION: 16.1
TID: 70092268          MID: 000000000000000
BATCH: 002032          INVOICE: 001799
**** **** **** 6475
JUAN DELA CRUZ
DEBIT
NOV 30, 26 18:04:40          C
CARD TYPE: BANCNET     APP CODE: APPRVD
RRN: 000000413556      APP: DEBIT MASTERCARD
AID: A0000000041010    TC: 6A3BB3D3C36DFD77
TOTAL:            PHP 140.00
--- CUSTOMER COPY ---
acquired by BDO`,
    "classic-savory.jpg": `BDO
CLASSIC SAVORY SM BACO
UGF U1044 SM CITY BACOOR
AGUINALDO HWAY BACOOR
CAVITE
VERSION: 16.52
TID: 00094142          MID: 000000000000000
BATCH: 001076
INVOICE: 002250
**** **** **** 6475
JUAN DELA CRUZ
DEBIT
NOV 30, 26 20:23:32          C
CARD TYPE: DEBIT
APP CODE: 903743
RRN: 000000897454      APP: DEBIT MASTERCARD
AID: A0000000041010    TC: D50D0C4EBB4129DA
TOTAL:            PHP 1,406.90
--- CUSTOMER COPY ---`,
    "executive-optical.jpg": `BDO
EXECUTIVE OPTICAL SM
UG/F SM CITY BACOOR BACOOR
VERSION: 16.52
TID: 22013692          MID: 000000001118892
BATCH: 001101
INVOICE: 004928
**** **** **** 4598
DELA CRUZ/JUAN
SALE
OCT 25, 26 19:15:37          C
CARD TYPE: MASTERCARD
APP CODE: 071430
RRN: 629840537683      APP: MASTERCARD
AID: A0000000041010    TC: 107EA236255E3145
TOTAL:            PHP 7,419.00
--- CUSTOMER COPY ---`
};

// ---------- PH card terminal rules ----------

test("all five sample slips: total, 2-digit-year date, store under the logo, card, SALE vs DEBIT", async () => {
    const sb = await open();
    for (const [file, want] of Object.entries(EXPECTED)) {
        const r = parse(sb, SLIPS[file]);
        assert.equal(r.amount, want.amount, `${file} amount`);
        assert.equal(r.date, want.date, `${file} date`);
        assert.equal(r.merchant, want.merchant, `${file} store`);
        assert.equal(r.card.last4, want.last4, `${file} card`);
        assert.equal(r.card.kind, want.kind, `${file} SALE/DEBIT`);
        assert.equal(r.ref.invoice, want.invoice, `${file} invoice`);
        assert.equal(r.ref.approval, want.approval, `${file} app code`);
        assert.equal(r.ref.rrn, want.rrn, `${file} RRN`);
        // Clear text: nothing to check.
        assert.deepEqual({ ...r.doubt }, { merchant: false, amount: false, date: false, card: false }, `${file} doubt`);
    }
});

test("the person's own misread: 'EX: Utive Optical SM' and the OCT 25, 26 date", async () => {
    const sb = await open();
    const r = parse(sb, SLIPS["executive-optical.jpg"].replace("EXECUTIVE OPTICAL SM", "EX: Utive Optical SM"));
    assert.equal(r.merchant, "Executive Optical SM");
    assert.equal(r.storeKind, "health");
    assert.equal(r.date, "2026-10-25");
    assert.equal(r.doubt.date, false);
});

// What the reader really returned for the hardest photo (a
// dot-matrix slip, curled at the bottom): 0 read as 8, V as U.
const PHONE_6383 = `SM STORE
SH CITY BACOOR DEPARTMENT STORE
AGUINALDO HIWAY HABAY 11 BACOOR
CAVITE
POS TID 133
VERSION 16.1
TID: 76092269        HID: ABABAEEAAGDAGD
BATCH: 062388        INVOICE: #18342
FHI HMM WANN (470
DEBIT
NOU 38. 26 17:35:51
CARD TYPE:BANCNET ~~ AP
CODE: APPRUD
REN: B86@@BZ71595  APP:DEBIT MASTERCARD
Al): A0AEABOAA41818 TC: 213ECHYD6BE15918
TOTAL:            PHP6. 383. 34
--- CUSTOMER COPY ---`;

test("reader slips are put right and marked Check: NOU 38. 26 is Nov 30; PHPG. 383. 34 is 6,383.34", async () => {
    const sb = await open();
    let r = parse(sb, PHONE_6383);
    assert.equal(r.amount, 6383.34);
    assert.equal(r.doubt.amount, false, "a clean PHP amount with spaces is still sure");
    assert.equal(r.date, "2026-11-30");
    assert.equal(r.doubt.date, true, "a day the reader got wrong is marked Check");
    assert.equal(r.merchant, "SM Store");
    assert.equal(r.card.kind, "debit", "BancNet is a debit card");
    assert.equal(r.ref.invoice, "018342", "#18342 is invoice 018342");

    r = parse(sb, PHONE_6383.replace("PHP6. 383. 34", "PHPG. 383. 34"));
    assert.equal(r.amount, 6383.34);
    assert.equal(r.doubt.amount, true, "a letter read as a digit is marked Check");

    // A misread TOTAL word still finds the amount, but marked Check.
    r = parse(sb, "STORE\nT0TAI:   PHP 1,250.00");
    assert.equal(r.amount, 1250);
    assert.equal(r.doubt.amount, true);
});

test("a shaky line from the reader marks only that field Check", async () => {
    const sb = await open();
    const lines = SLIPS["classic-savory.jpg"].split("\n").map(text => ({ text, confidence: 92, words: [] }));
    lines.find(l => l.text.startsWith("TOTAL")).confidence = 41;
    const r = parse(sb, { lines });
    assert.equal(r.amount, 1406.9);
    assert.deepEqual({ ...r.doubt }, { merchant: false, amount: true, date: false, card: false });
});

// ---------- Two readings ----------

test("a second, closer reading is only needed when something is unclear", async () => {
    const sb = await open();
    assert.equal(sb.get(`receiptNeedsSecondRead(parseReceiptText(${JSON.stringify(SLIPS["tongyang.jpg"])}))`), false);
    assert.equal(sb.get(`receiptNeedsSecondRead(parseReceiptText(${JSON.stringify(PHONE_6383)}))`), true);
    // A card slip whose card digits were lost.
    const noCard = SLIPS["tongyang.jpg"].replace("**** **** **** 6475", "");
    assert.equal(sb.get(`receiptNeedsSecondRead(parseReceiptText(${JSON.stringify(noCard)}))`), true);
});

test("two readings merge field by field: agree = sure, one sure wins, disagree = Check", async () => {
    const sb = await open();
    const first = parse(sb, PHONE_6383);
    const second = parse(sb, SLIPS["smstore-6383.jpg"]);
    sb.context.__a = first;
    sb.context.__b = second;
    const m = sb.get("mergeReceiptReads(__a, __b)");
    assert.equal(m.amount, 6383.34);
    assert.equal(m.doubt.amount, false);
    assert.equal(m.date, "2026-11-30");
    assert.equal(m.doubt.date, false, "the closer reading was sure of the date");
    assert.equal(m.card.last4, "6475", "card digits filled in from the closer reading");

    // Two readings that disagree on the amount: Check.
    sb.context.__c = parse(sb, SLIPS["smstore-6383.jpg"].replace("PHP6.383.34", "PHP6.388.34"));
    const d = sb.get("mergeReceiptReads(__b, __c)");
    assert.equal(d.doubt.amount, true);
});

// ---------- Review screen: only doubtful fields stand out ----------

function fill(sb, values) {
    Object.entries(values).forEach(([id, value]) => {
        sb.run(`document.getElementById(${JSON.stringify(id)}).value = ${JSON.stringify(value)}`);
    });
}

test("review: clear fields stay quiet, doubtful ones say Check", async () => {
    const sb = await open();
    sb.run(`showReceiptReview(parseReceiptText(${JSON.stringify(SLIPS["tongyang.jpg"])}))`);
    assert.equal(sb.elements.ocrAmount.value, "4704.86");
    assert.equal(sb.elements.ocrDate.value, "2026-11-22");
    assert.equal(sb.elements.ocrMerchant.value, "Tongyang Venice");
    assert.equal(sb.elements.ocrAmountTag.textContent, "");
    assert.equal(sb.elements.ocrDateTag.textContent, "");
    assert.equal(sb.elements.ocrMerchantTag.textContent, "");
    assert.equal(sb.elements.ocrCategoryTag.textContent, "Suggested");
    assert.match(sb.elements.receiptSummary.textContent, /Everything read clearly/);

    sb.run(`showReceiptReview(parseReceiptText(${JSON.stringify(PHONE_6383)}))`);
    assert.equal(sb.elements.ocrAmountTag.textContent, "");
    assert.equal(sb.elements.ocrDateTag.textContent, "Check");
    assert.equal(sb.elements.receiptSummary.textContent, "Check the date against your photo (marked Check). Tap the photo to zoom in.");
});

test("a card digit misread by one picks your saved card, marked Check", async () => {
    const sb = await open();
    sb.run(`setAccountCardLast4("ACC_SBD", "6475")`);
    const misread = SLIPS["smstore-140.jpg"].replace("6475", "5475");
    const s = sb.get(`suggestReceiptDetails(parseReceiptText(${JSON.stringify(misread)}))`);
    assert.equal(s.accountId, "ACC_SBD");
    assert.equal(s.source.cardGuess, "6475");
    sb.run(`showReceiptReview(parseReceiptText(${JSON.stringify(misread)}))`);
    assert.equal(sb.elements.ocrAccountTag.textContent, "Card ••6475?");
    assert.match(sb.elements.ocrAccountTag.className, /is-check/);
});

test("the same slip scanned again is caught even when the reader misreads the invoice", async () => {
    const sb = await open();
    sb.run(`showReceiptReview(parseReceiptText(${JSON.stringify(SLIPS["classic-savory.jpg"])}))`);
    fill(sb, { ocrCategory: "Dining Out", ocrAccount: "ACC_SBD" });
    await sb.run("saveReceiptExpense()");
    const seen = sb.context.localStorage.getItem("wpReceiptSeen");
    assert.doesNotMatch(seen, /002250|903743|897454/, "only scrambled fingerprints are kept");

    sb.load(household()); // the fake Sheet has no new row
    const rescan = SLIPS["classic-savory.jpg"].replace("INVOICE: 002250", "INVOICE: 882250");
    sb.run(`showReceiptReview(parseReceiptText(${JSON.stringify(rescan)}))`);
    assert.match(sb.elements.receiptNotice.innerHTML, /You already scanned this receipt: ₱1,406.90 at Classic Savory SM Baco/);
});

// ---------- Photo buttons and the full photo ----------

test("Take photo opens the phone camera input; Upload opens the gallery input", async () => {
    const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
    assert.match(html, /<input type="file" id="receiptCamera" accept="image\/\*" capture="environment"/);
    assert.match(html, /<input type="file" id="receiptImage" accept="image\/\*" class="receipt-file"/);
    assert.match(html, /Take photo/);
    assert.match(html, /Upload/);
    const sb = await open();
    let clicked = "";
    sb.elements.receiptCamera = { ...sb.run(`document.getElementById("receiptCamera")`), click: () => { clicked = "camera"; } };
    sb.elements.receiptImage = { ...sb.run(`document.getElementById("receiptImage")`), click: () => { clicked = "upload"; } };
    sb.run(`chooseReceiptPhoto("camera")`);
    assert.equal(clicked, "camera");
    sb.run(`chooseReceiptPhoto("upload")`);
    assert.equal(clicked, "upload");
});

test("tapping the thumbnail opens the photo; zoom stays between 1x and 6x", async () => {
    const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
    assert.equal((html.match(/class="receipt-thumb-btn" onclick="openReceiptPhotoViewer\(\)"/g) || []).length, 2);
    const sb = await open();
    sb.run(`receiptState.previewUrl = "blob:photo"; openReceiptPhotoViewer()`);
    assert.equal(sb.elements.receiptViewer.hidden, false);
    assert.equal(sb.elements.receiptViewerImg.src, "blob:photo");
    sb.run(`zoomReceiptViewer(10)`);
    assert.equal(sb.get("receiptViewer.scale"), 6);
    assert.match(sb.elements.receiptViewerImg.style.transform, /scale\(6\)/);
    sb.run(`zoomReceiptViewer(0.01)`);
    assert.equal(sb.get("receiptViewer.scale"), 1);
    sb.run(`closeReceiptPhotoViewer()`);
    assert.equal(sb.elements.receiptViewer.hidden, true);
});

// ---------- Photo clean-up ----------

// A fake photo: dark table, a white receipt with rows of "print",
// tilted by `tilt` degrees and lit from one side.
function fakePhoto(sb, tilt) {
    sb.context.__tilt = tilt;
    return sb.run(`(() => {
        const W = 600, H = 800;
        let page = makeGrayImage(W, H);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            const onPaper = x > 150 && x < 450 && y > 120 && y < 700;
            let v = onPaper ? 235 : 50;
            if (onPaper && (y - 160) % 28 < 9 && y < 660 && ((x - 170) % 12) < 8 && x < 430) v = 30;
            page.data[y * W + x] = v;
        }
        page = rotateGray(page, __tilt);
        // A shadow across the left side.
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            page.data[y * W + x] = page.data[y * W + x] * (0.6 + 0.4 * x / W);
        }
        return page;
    })()`);
}

test("clean-up crops to the paper, straightens a tilt and evens out a shadow", async () => {
    const sb = await open();
    for (const tilt of [0, 4, -3]) {
        sb.context.__photo = fakePhoto(sb, tilt);
        const result = sb.get("cleanReceiptImage(__photo, { targetLine: 22 })");
        assert.equal(result.steps.cropped, true, `tilt ${tilt}: cropped`);
        assert.ok(Math.abs(result.steps.angle - (-tilt)) <= 0.6 || Math.abs(result.steps.angle - tilt) <= 0.6,
            `tilt ${tilt}: found ${result.steps.angle}`);
        // After straightening, rows of print are level: the row
        // totals swing hard between ink and paper.
        sb.context.__clean = result.image;
        const swing = sb.get(`(() => {
            const b = binarize(__clean, 128);
            const rows = [];
            for (let y = 0; y < b.height; y++) { let n = 0; for (let x = 0; x < b.width; x++) if (!b.data[y * b.width + x]) n++; rows.push(n / b.width); }
            return Math.max(...rows) - Math.min(...rows);
        })()`);
        assert.ok(swing > 0.4, `tilt ${tilt}: rows are level (${swing.toFixed(2)})`);
        // The paper is white on both sides despite the shadow.
        const sides = sb.get(`(() => {
            const at = x => { let s = 0, n = 0; for (let y = 0; y < __clean.height; y++) { const v = __clean.data[y * __clean.width + x]; if (v > 150) { s += v; n++; } } return s / Math.max(1, n); };
            return [at(Math.round(__clean.width * 0.05)), at(Math.round(__clean.width * 0.95))];
        })()`);
        assert.ok(Math.abs(sides[0] - sides[1]) < 25, `tilt ${tilt}: even light ${sides}`);
    }
});

test("the skew finder reads the tilt of printed rows", async () => {
    const sb = await open();
    for (const tilt of [-6, -2, 0, 3, 5]) {
        sb.context.__t = tilt;
        const found = sb.get(`(() => {
            let img = makeGrayImage(400, 400);
            img.data.fill(255);
            for (let y = 40; y < 360; y++) for (let x = 60; x < 340; x++) if ((y - 40) % 24 < 7 && (x % 10) < 7) img.data[y * 400 + x] = 0;
            img = rotateGray(img, __t);
            return estimateReceiptSkew(binarize(img, 128));
        })()`);
        assert.ok(Math.abs(Math.abs(found) - Math.abs(tilt)) <= 0.5, `tilt ${tilt} found ${found}`);
    }
});

// ---------- Manage Categories: add a category ----------

test("Manage Categories has an Add category form at the top, typed like the form you came from", async () => {
    const sb = await open();
    sb.run(`document.getElementById("txBudgetType").value = "Expense"; openCategoryManagerModal()`);
    const html = sb.elements.categoryManagerList.innerHTML;
    assert.ok(html.indexOf("category-quick-add") < html.indexOf("category-group"), "the form comes first");
    assert.match(html, /<option value="Expense" selected>/);
    assert.match(html, /Add category/);
});

test("adding a category saves it to the Sheet and picks it in the form", async () => {
    const sb = await open();
    sb.run(`document.getElementById("txBudgetType").value = "Expense";
        document.getElementById("txAccount").value = "ACC_SBC";
        openCategoryManagerModal()`);
    fill(sb, { quickCategoryName: "  Eyewear  ", quickCategoryType: "Expense" });
    await sb.run("createQuickCategory()");
    const call = sb.apiCalls.map(c => JSON.parse(c.options.body)).find(b => b.action === "addCategory");
    assert.ok(call, "addCategory sent");
    assert.equal(call.categoryName, "Eyewear");
    assert.equal(call.budgetType, "Expense");
    assert.equal(call.group, "Other");
    assert.equal(call.preferredFundingSource, "ACC_SBC");
    assert.equal(sb.elements.txBudgetPosition.value, "Eyewear");
});

test("a blank or existing name is not sent; an existing one is just picked", async () => {
    const sb = await open();
    sb.run(`openCategoryManagerModal()`);
    fill(sb, { quickCategoryName: "   ", quickCategoryType: "Expense" });
    await sb.run("createQuickCategory()");
    fill(sb, { quickCategoryName: "dining out", quickCategoryType: "Expense" });
    await sb.run("createQuickCategory()");
    assert.equal(sb.apiCalls.map(c => JSON.parse(c.options.body)).filter(b => b.action === "addCategory").length, 0);
    assert.equal(sb.elements.txBudgetPosition.value, "Dining Out");
    // The same name as an Income category is a different category.
    assert.equal(sb.get(`validateNewCategoryName("Dining Out", "Income").name`), "Dining Out");
});

test("only part of a store's name read: the full name you used before is filled in", async () => {
    const data = household();
    data.transactions.push(tx(sheetDate(2026, 11, 20), 2400, "Expense", "ACC_SBD", { Details: "SM Store Bacoor", budgetPosition: "Shopping" }));
    const sb = await open(data);
    const s = sb.get(`suggestReceiptDetails(parseReceiptText(${JSON.stringify(PHONE_6383)}))`);
    assert.equal(s.merchant, "SM Store Bacoor");
    assert.equal(s.categoryName, "Shopping");
    assert.equal(s.source.category, "history");
});

test("Scan Receipt has Manage Categories under Category; a new category is picked in the scan form", async () => {
    const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
    const review = html.slice(html.indexOf('id="ocrCategory"'), html.indexOf('id="ocrAccount"'));
    assert.match(review, /onclick="openCategoryManagerModal\(\)"[\s\S]*Manage Categories/);

    const sb = await open();
    // The scan sheet is open (its "show" class is on).
    sb.elements.receiptModal = { ...sb.run(`document.getElementById("receiptModal")`), classList: {
        add() {}, remove() {}, toggle() {}, contains: name => name === "show" } };
    sb.run(`showReceiptReview(parseReceiptText(${JSON.stringify(SLIPS["executive-optical.jpg"])}))`);
    sb.run(`document.getElementById("txBudgetType").value = "Income"; openCategoryManagerModal()`);
    assert.equal(sb.get("categoryManagerContext"), "receipt");
    assert.match(sb.elements.categoryManagerList.innerHTML, /<option value="Expense" selected>/, "a receipt is always an expense");

    fill(sb, { quickCategoryName: "Eyewear", quickCategoryType: "Expense", ocrAccount: "ACC_SBC" });
    // The Sheet now answers with the new category.
    sb.context.fetch = async (url, options) => {
        sb.apiCalls.push({ url, options });
        const body = JSON.parse(options.body);
        const data = body.action === "getAllData"
            ? { ...household(), categories: [...household().categories, { categoryName: "Eyewear", budgetType: "Expense" }] }
            : { success: true };
        const text = JSON.stringify(data);
        return { ok: true, text: async () => text, json: async () => JSON.parse(text) };
    };
    await sb.run("createQuickCategory()");
    const call = sb.apiCalls.map(c => JSON.parse(c.options.body)).find(b => b.action === "addCategory");
    assert.equal(call.categoryName, "Eyewear");
    assert.equal(call.budgetType, "Expense");
    assert.equal(call.preferredFundingSource, "ACC_SBC", "paid from the account chosen on the scan");
    assert.match(sb.elements.ocrCategory.innerHTML, /Eyewear/);
    assert.equal(sb.elements.ocrCategory.value, "Eyewear");
    assert.equal(sb.elements.ocrCategoryTag.textContent, "", "no longer marked Choose");
});
