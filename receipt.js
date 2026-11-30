/**
 * ============================================================
 * SCAN RECEIPT
 * ============================================================
 *
 * Record Activity → Scan Receipt, in three steps:
 *
 *   1. Photo:  take a photo or choose one.
 *   2. Read:   the receipt is read on this phone (Tesseract, a
 *              free open-source reader). The photo is never
 *              uploaded; only the reader itself is downloaded,
 *              the first time a receipt is scanned.
 *   3. Check:  amount, store, date, category and account are
 *              filled in and shown for review. Each one says
 *              where it came from ("From receipt", "Like last
 *              time", "Check"). Nothing is saved until "Save
 *              expense" is tapped.
 *
 * The reading rules (parseReceiptText, suggestReceiptDetails,
 * findReceiptDuplicate) are plain functions with no page access
 * so tests can check them.
 *
 * ============================================================
 */

// The receipt reader (Tesseract, about 60 KB plus its language
// data) is only fetched the first time a receipt is scanned, so
// it never slows down opening the app.
const RECEIPT_READER_URL =
    "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";

// Photos are shrunk to this many pixels on the long side before
// reading: faster, and phone photos are far larger than needed.
const RECEIPT_MAX_SIDE = 1800;

let receiptReaderLoading = null;

function loadReceiptReader() {
    if (typeof Tesseract !== "undefined") return Promise.resolve();
    if (!receiptReaderLoading) {
        receiptReaderLoading = new Promise((resolve, reject) => {
            const script = document.createElement("script");
            script.src = RECEIPT_READER_URL;
            script.async = true;
            script.onload = () => resolve();
            script.onerror = () => {
                receiptReaderLoading = null;
                reject(new Error("Couldn't load the receipt reader"));
            };
            document.head.appendChild(script);
        });
    }
    return receiptReaderLoading;
}

// ============================================================
// Reading the text
// ============================================================

const RECEIPT_MONTHS = {
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
    jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12
};

// Lines that carry the amount paid, best first. "Total" alone
// is the weakest; subtotals, VAT, cash handed over and change
// are never the amount paid.
const RECEIPT_TOTAL_WORDS = [
    /\b(total\s+amount\s+due|amount\s+due|total\s+due|grand\s+total|amount\s+payable|total\s+payable)\b/i,
    /\b(net\s+total|total\s+amount|total\s+sales|amount\s+paid)\b/i,
    /\btotal\b/i
];

const RECEIPT_NOT_TOTAL =
    /sub\s*-?\s*total|total\s*(items?|qty|quantity|no\.?|count|pcs|savings|discount)|vat(able)?\b|v\.a\.t|vat-?exempt|zero[\s-]?rated|\btax\b|discount|savings|change\b|\bcash\b|tender|points|balance|\bsc\b|pwd/i;

// Lines at the top of a receipt that are never the store name.
const RECEIPT_NOT_MERCHANT =
    /official\s+receipt|sales\s+invoice|\binvoice\b|\breceipt\b|\btin\b|vat\s*reg|non-?vat|\bmin\b|\bs\/?n\b|\bpermit\b|\bptu\b|\btel\b|\bphone\b|\bcp\b|\bmobile\b|welcome|thank|cashier|terminal|\bpos\b|\bdate\b|\btime\b|\btrans|operated\s+by|owned\s+by|\bbranch\b|accred|^\W*(sale|debit|credit|void|refund|approved|customer\s+copy|merchant\s+copy)\W*$|card\s*type|\bversion\b|\btid\b|\bmid\b|\bbatch\b|\bunit\b|^\W*$/i;

// Card terminal receipts (BDO, BPI, Maya…) print the bank's name
// above the store's. A line that is only a bank name is skipped.
const RECEIPT_BANK_LINE =
    /^\W*(bdo|bpi|metrobank|maya|paymaya|gcash|security\s*bank|landbank|rcbc|pnb|union\s*bank|eastwest|china\s*bank|aub|psbank|globe|smart|mastercard|visa)\W*(unibank|bank|business)?\W*$/i;

// Terminal numbers that look like amounts or dates but never are.
const RECEIPT_TERMINAL_LINE =
    /\b(tid|mid|rrn|batch|invoice|app\s*code|aid|tc|version|trace|stan|ref|approval)\b/i;

const RECEIPT_ADDRESS =
    /\b(st\.?|street|ave\.?|avenue|rd\.?|road|blvd|brgy\.?|barangay|city|bldg|building|floor|flr|mall|hwy|highway|metro manila|philippines|\d{4}\s*$)\b/i;

// Well-known stores, so a messy first line still gives a clean
// name, and a sensible category when there is no history yet.
// `kind` is matched against the person's own category names.
const RECEIPT_KNOWN_STORES = [
    { pattern: /jollibee/i, name: "Jollibee", kind: "dining" },
    { pattern: /mc\s*donald|mcdo\b/i, name: "McDonald's", kind: "dining" },
    { pattern: /chowking/i, name: "Chowking", kind: "dining" },
    { pattern: /greenwich/i, name: "Greenwich", kind: "dining" },
    { pattern: /mang\s+inasal/i, name: "Mang Inasal", kind: "dining" },
    { pattern: /\bkfc\b/i, name: "KFC", kind: "dining" },
    { pattern: /max'?s\s+(restaurant|group)/i, name: "Max's", kind: "dining" },
    { pattern: /starbucks/i, name: "Starbucks", kind: "coffee" },
    { pattern: /coffee\s+bean/i, name: "Coffee Bean", kind: "coffee" },
    { pattern: /7[\s-]?eleven|seven\s+eleven/i, name: "7-Eleven", kind: "groceries" },
    { pattern: /ministop/i, name: "Ministop", kind: "groceries" },
    { pattern: /family\s*mart/i, name: "FamilyMart", kind: "groceries" },
    { pattern: /alfamart/i, name: "Alfamart", kind: "groceries" },
    { pattern: /puregold/i, name: "Puregold", kind: "groceries" },
    { pattern: /sm\s+(super|hyper)market|savemore/i, name: "SM Supermarket", kind: "groceries" },
    { pattern: /robinsons\s+(super|easymart)/i, name: "Robinsons Supermarket", kind: "groceries" },
    { pattern: /landers/i, name: "Landers", kind: "groceries" },
    { pattern: /s\s*&\s*r\s+(membership|warehouse)/i, name: "S&R", kind: "groceries" },
    { pattern: /waltermart/i, name: "WalterMart", kind: "groceries" },
    { pattern: /mercury\s+drug/i, name: "Mercury Drug", kind: "health" },
    { pattern: /watsons/i, name: "Watsons", kind: "health" },
    { pattern: /south\s*star\s+drug/i, name: "South Star Drug", kind: "health" },
    { pattern: /\bshell\b|pilipinas\s+shell/i, name: "Shell", kind: "fuel" },
    { pattern: /petron/i, name: "Petron", kind: "fuel" },
    { pattern: /caltex/i, name: "Caltex", kind: "fuel" },
    { pattern: /seaoil/i, name: "Seaoil", kind: "fuel" },
    { pattern: /meralco/i, name: "Meralco", kind: "utilities" },
    { pattern: /maynilad|manila\s+water/i, name: "Water bill", kind: "utilities" },
    { pattern: /national\s+book\s*store/i, name: "National Book Store", kind: "shopping" },
    { pattern: /ace\s+hardware/i, name: "Ace Hardware", kind: "shopping" },
    { pattern: /uniqlo/i, name: "Uniqlo", kind: "shopping" }
];

// Words in the person's category names for each kind of store.
const RECEIPT_CATEGORY_WORDS = {
    dining: ["dining", "restaurant", "eating out", "food", "meal"],
    coffee: ["coffee", "dining", "restaurant", "food"],
    groceries: ["grocer", "supermarket", "household", "food"],
    health: ["health", "medic", "pharma", "drug"],
    fuel: ["fuel", "gas", "transport", "car"],
    utilities: ["utilit", "electric", "water", "bill"],
    shopping: ["shopping", "personal", "household"]
};

function parseReceiptMoney(raw) {
    // OCR reads "1,245.50" as "1,245.50", "1 245.50", "1.245,50"
    // or "1245,50". The last two digits are always centavos.
    const match = String(raw).match(/(\d[\d,.\s]*)[.,](\d{2})(?!\d)/);
    if (!match) return null;
    const pesos = match[1].replace(/[^\d]/g, "");
    if (!pesos) return null;
    const value = Number(`${pesos}.${match[2]}`);
    return Number.isFinite(value) && value > 0 ? value : null;
}

// Every amount on a line, left to right.
function findReceiptAmounts(line) {
    const found = [];
    const pattern = /(?:₱|php|p)?\s*(\d{1,3}(?:[,\s]\d{3})+|\d+)[.,]\d{2}(?!\d)/gi;
    let m;
    while ((m = pattern.exec(line)) !== null) {
        const value = parseReceiptMoney(m[0]);
        if (value !== null) found.push(value);
    }
    return found;
}

function extractReceiptAmount(lines) {
    for (const words of RECEIPT_TOTAL_WORDS) {
        const values = [];
        lines.forEach((line, i) => {
            if (!words.test(line) || RECEIPT_NOT_TOTAL.test(line)) return;
            let amounts = findReceiptAmounts(line);
            // "TOTAL" on one line and the amount on the next.
            if (!amounts.length && lines[i + 1] && !RECEIPT_NOT_TOTAL.test(lines[i + 1])) {
                amounts = findReceiptAmounts(lines[i + 1]);
            }
            if (amounts.length) values.push(amounts[amounts.length - 1]);
        });
        if (values.length) return { amount: Math.max(...values), found: true };
    }

    // No total line: the largest amount that isn't cash handed
    // over, change, VAT or a reference number. Marked as a guess.
    const loose = lines
        .filter(line =>
            !RECEIPT_NOT_TOTAL.test(line) &&
            !RECEIPT_TERMINAL_LINE.test(line) &&
            !/\b(tin|card|acct|ref|no\.?)\b/i.test(line))
        .flatMap(findReceiptAmounts)
        .filter(value => value < 10000000);
    if (loose.length) return { amount: Math.max(...loose), found: false };
    return { amount: null, found: false };
}

function makeReceiptDate(year, month, day) {
    let y = Number(year);
    if (y < 100) y += 2000;
    const m = Number(month);
    const d = Number(day);
    if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
    const date = new Date(y, m - 1, d);
    if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
    return date;
}

function toReceiptInputDate(date) {
    const pad = n => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// A receipt date is believable when it isn't in the future and
// is less than two years old.
function isBelievableReceiptDate(date, today) {
    if (!date) return false;
    const end = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
    const start = new Date(today.getFullYear() - 2, today.getMonth(), today.getDate());
    return date < end && date >= start;
}

function extractReceiptDate(text, today = new Date()) {
    const candidates = [];
    let m;

    // 2026-11-22 or 2026/11/22
    const iso = /\b(20\d{2})[\/.\-](\d{1,2})[\/.\-](\d{1,2})\b/g;
    while ((m = iso.exec(text)) !== null) candidates.push(makeReceiptDate(m[1], m[2], m[3]));

    // 11/22/2026, 11-22-26 (month first, as Philippine receipts
    // print it); 22/11/2026 when the first number can't be a month.
    const numeric = /\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})\b/g;
    while ((m = numeric.exec(text)) !== null) {
        if (m[3].length === 3) continue;
        const monthFirst = makeReceiptDate(m[3], m[1], m[2]);
        candidates.push(monthFirst && isBelievableReceiptDate(monthFirst, today)
            ? monthFirst
            : makeReceiptDate(m[3], m[2], m[1]));
    }

    // Nov 22, 2026 / November 22 2026 / NOV 22,26
    const named = /\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?!\d),?\s*(\d{2,4})\b/gi;
    while ((m = named.exec(text)) !== null) {
        candidates.push(makeReceiptDate(m[3], RECEIPT_MONTHS[m[1].toLowerCase()], m[2]));
    }

    // 22 Nov 2026 / 22-Nov-26
    const dayFirst = /\b(\d{1,2})[\s\-]+(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?[\s\-,]+(\d{2,4})\b/gi;
    while ((m = dayFirst.exec(text)) !== null) {
        candidates.push(makeReceiptDate(m[3], RECEIPT_MONTHS[m[2].toLowerCase()], m[1]));
    }

    const date = candidates.find(d => isBelievableReceiptDate(d, today));
    return date ? toReceiptInputDate(date) : "";
}

function tidyStoreName(line) {
    let name = line
        .replace(/[|*_~=#<>{}\[\]"]+/g, " ")
        .replace(/\s{2,}/g, " ")
        .replace(/^[\W\d]+|[\W]+$/g, "")
        .trim()
        .slice(0, 40);
    // ALL CAPS reads like shouting in a list: "JOLLIBEE FOODS"
    // becomes "Jollibee Foods". Short words like "SM" stay.
    if (name && name === name.toUpperCase()) {
        name = name.toLowerCase().replace(/\b([a-z])([a-z]{2,})/g, (w, a, b) => a.toUpperCase() + b)
            .replace(/\b([a-z]{1,2})\b/g, w => w.toUpperCase());
    }
    return name;
}

function findKnownStore(text) {
    return RECEIPT_KNOWN_STORES.find(store => store.pattern.test(text)) || null;
}

function extractReceiptMerchant(lines) {
    const known = findKnownStore(lines.slice(0, 12).join("\n"));
    if (known) return { merchant: known.name, found: true, kind: known.kind };

    const line = lines.slice(0, 8).find(text => {
        const letters = (text.match(/[a-z]/gi) || []).length;
        // At least 4 letters: stray marks from a logo ("per :",
        // "- WwW") are never the store.
        return letters >= 4 &&
            letters >= text.replace(/\s/g, "").length * 0.6 &&
            !RECEIPT_NOT_MERCHANT.test(text) &&
            !RECEIPT_BANK_LINE.test(text) &&
            !RECEIPT_ADDRESS.test(text);
    });
    return line
        ? { merchant: tidyStoreName(line), found: true, kind: "" }
        : { merchant: "", found: false, kind: "" };
}

// Card receipts: the card's last 4 digits ("**** **** **** 4598")
// and whether it was a credit card ("SALE") or a debit card
// ("DEBIT").
function extractReceiptCard(lines) {
    const text = lines.join("\n");
    // The masking stars are often read as letters ("XEAK OkkAx
    // kkkk 4598"), so any 2-3 short groups without digits before
    // a final 4-digit group count.
    const digits =
        text.match(/(?:[*xX•#]{3,}[\s*xX•#-]*){1,3}(\d{4})\b/) ||
        lines.map(line => line.match(/^\W*(?:[*xXkK•#A-Za-z]{3,5}\s+){2,3}(\d{4})\W*$/)).find(Boolean);
    let kind = "";
    if (/\bdebit\b/i.test(text)) kind = "debit";
    else if (
        /^\W*sale\W*$/im.test(text) ||
        /\bcredit\b/i.test(text) ||
        /card\s*type\W*(master\s*card|visa|jcb|amex|american|union\s*pay|diners)/i.test(text)
    ) kind = "credit";
    return { last4: digits ? digits[1] : "", kind };
}

// The receipt's own numbers, used only to spot a receipt that
// was already scanned: invoice / OR / SI number and the card
// approval code.
function extractReceiptRef(lines) {
    const text = lines.join("\n");
    const invoice = text.match(/\b(?:invoice|inv|o\.?r|s\.?i|receipt|trans(?:action)?)\s*(?:no\.?|#|number)?\s*[:#.]\s*([A-Z0-9][A-Z0-9-]{3,})/i);
    const approval = text.match(/\bapp(?:roval)?\s*code\s*[:#.]?\s*([A-Z0-9]{4,8})\b/i);
    return {
        invoice: invoice ? invoice[1].toUpperCase() : "",
        approval: approval ? approval[1].toUpperCase() : ""
    };
}

// What the photo says, with a flag per field for whether it was
// actually found (false means guessed or missing: "Check").
function parseReceiptText(text, today = new Date()) {
    const lines = String(text || "")
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(Boolean);
    const amount = extractReceiptAmount(lines);
    const merchant = extractReceiptMerchant(lines);
    const date = extractReceiptDate(lines.join("\n"), today);
    return {
        merchant: merchant.merchant,
        amount: amount.amount,
        date,
        storeKind: merchant.kind,
        found: {
            merchant: merchant.found,
            amount: amount.found,
            date: !!date
        },
        card: extractReceiptCard(lines),
        ref: extractReceiptRef(lines),
        readAnything: lines.length > 0
    };
}

// ============================================================
// Filling in category and account
// ============================================================

function getReceiptExpenseCategories() {
    const names = (appData.categories || [])
        .filter(category => String(category.budgetType || "Expense") === "Expense")
        .map(category => category.categoryName)
        .filter(Boolean);
    return [...new Set(names)];
}

function getReceiptAccounts() {
    return (appData.accounts || []).filter(account => account.active !== false);
}

function normaliseStore(name) {
    return String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function isExpenseTx(tx) {
    return String(tx["Budget Type"] || tx.budgetType || "") === "Expense";
}

function getTxCategoryName(tx) {
    return String(tx.budgetPosition || tx["Budget Position"] || "").trim();
}

function getTxAccountId(tx) {
    return tx.accountId || tx["Account ID"] || "";
}

// Category and account for this receipt, and where each came
// from: "history" (the last time you paid this store), "store"
// (a well-known store's usual category), "usual" (the account
// you pay most expenses from) or "" (pick one).
function suggestReceiptDetails(parsed) {
    const categories = getReceiptExpenseCategories();
    const accountIds = getReceiptAccounts().map(account => account.accountId);
    const expenses = (appData.transactions || [])
        .filter(isExpenseTx)
        .map(tx => ({ tx, time: getActivityTime(tx) }))
        .sort((a, b) => b.time - a.time);

    const result = { merchant: "", categoryName: "", accountId: "", source: { category: "", account: "" } };

    // 0. The card on the receipt: the account you saved a
    //    receipt with this card to before, or one whose name
    //    has the last 4 digits ("Security Bank MC 4598").
    const card = parsed.card || {};
    if (card.last4) {
        const remembered = getReceiptCardAccount(card.last4);
        const named = getReceiptAccounts().find(account =>
            String(account.accountName || account.name || "").includes(card.last4));
        const id = accountIds.includes(remembered) ? remembered : named?.accountId;
        if (id) {
            result.accountId = id;
            result.source.account = "card";
        }
    }

    // 0b. A store you saved from a receipt before: its name,
    //     category and account, as you chose them.
    const remembered = getRememberedStore(parsed.merchant);
    if (remembered) {
        result.merchant = remembered.name || "";
        if (categories.includes(remembered.category)) {
            result.categoryName = remembered.category;
            result.source.category = "history";
        }
        if (!result.accountId && accountIds.includes(remembered.accountId)) {
            result.accountId = remembered.accountId;
            result.source.account = "history";
        }
    }

    // 1. The last time this store was paid.
    const store = normaliseStore(result.merchant || parsed.merchant);
    if (store.length >= 3 && !(result.categoryName && result.accountId)) {
        const last = expenses.find(({ tx }) => {
            const details = normaliseStore(tx.Details || tx.details);
            return details && (details.includes(store) || (details.length >= 3 && store.includes(details)));
        });
        if (last) {
            const category = getTxCategoryName(last.tx);
            if (!result.categoryName && categories.includes(category)) {
                result.categoryName = category;
                result.source.category = "history";
            }
            if (!result.accountId && accountIds.includes(getTxAccountId(last.tx))) {
                result.accountId = getTxAccountId(last.tx);
                result.source.account = "history";
            }
        }
    }

    // 2. A well-known store: the first of your categories whose
    //    name fits (Jollibee → "Dining Out" or "Food").
    if (!result.categoryName && parsed.storeKind) {
        const words = RECEIPT_CATEGORY_WORDS[parsed.storeKind] || [];
        for (const word of words) {
            const match = categories.find(name => name.toLowerCase().includes(word));
            if (match) {
                result.categoryName = match;
                result.source.category = "store";
                break;
            }
        }
    }

    // 2b. A credit card sale with no known card: your credit
    //     card, when you have just one.
    if (!result.accountId && card.kind === "credit") {
        const cards = getReceiptAccounts().filter(account => isCardAccount(account));
        if (cards.length === 1) {
            result.accountId = cards[0].accountId;
            result.source.account = "cardType";
        }
    }

    // 3. The account most expenses were paid from in the last
    //    60 days (only bank accounts for a debit card), else the
    //    first account you spend from.
    if (!result.accountId) {
        const allowed = card.kind === "debit"
            ? getReceiptAccounts().filter(a => a.netWorthType !== "Liability").map(a => a.accountId)
            : accountIds;
        const since = new Date();
        since.setDate(since.getDate() - 60);
        const counts = {};
        expenses
            .filter(({ time }) => time >= since.getTime())
            .forEach(({ tx }) => {
                const id = getTxAccountId(tx);
                if (allowed.includes(id)) counts[id] = (counts[id] || 0) + 1;
            });
        const usual = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
        const fallback = getReceiptAccounts().find(account => account.netWorthType !== "Liability");
        result.accountId = usual || fallback?.accountId || accountIds[0] || "";
        result.source.account = usual ? "usual" : "";
    }

    return result;
}

// Which account each card (last 4 digits) was saved to, kept on
// this device, per data mode, so the next receipt from the same
// card picks the same account.
const RECEIPT_CARDS_KEY = "wpReceiptCards";

function readReceiptCards() {
    try {
        const parsed = JSON.parse(localStorage.getItem(RECEIPT_CARDS_KEY) || "{}");
        return parsed && typeof parsed === "object" ? parsed : {};
    } catch (error) {
        return {};
    }
}

function getReceiptCardAccount(last4) {
    const mode = typeof getCurrentMode === "function" ? getCurrentMode() : "PERSONAL";
    return (readReceiptCards()[mode] || {})[last4] || "";
}

function rememberReceiptCard(last4, accountId) {
    if (!/^\d{4}$/.test(String(last4 || "")) || !accountId) return;
    const mode = typeof getCurrentMode === "function" ? getCurrentMode() : "PERSONAL";
    const store = readReceiptCards();
    store[mode] = { ...(store[mode] || {}), [last4]: accountId };
    try {
        localStorage.setItem(RECEIPT_CARDS_KEY, JSON.stringify(store));
    } catch (error) {
        // Storage blocked: it's asked again next time.
    }
}

// ---------- Remembered stores and scanned receipts ----------
//
// Kept on this device, per data mode:
//   wpReceiptStores: the store name as the reader saw it (and as
//     you saved it) -> the name, category and account you saved.
//     Next time the same store is scanned, those are filled in.
//   wpReceiptSeen: a short fingerprint of each saved receipt
//     (invoice / approval code + amount, scrambled), never the
//     numbers themselves, so a receipt scanned twice is caught.

const RECEIPT_STORES_KEY = "wpReceiptStores";
const RECEIPT_SEEN_KEY = "wpReceiptSeen";
const RECEIPT_SEEN_LIMIT = 300;

function receiptMode() {
    return typeof getCurrentMode === "function" ? getCurrentMode() : "PERSONAL";
}

function readReceiptStore(key) {
    try {
        const parsed = JSON.parse(localStorage.getItem(key) || "{}");
        return parsed && typeof parsed === "object" ? parsed : {};
    } catch (error) {
        return {};
    }
}

function writeReceiptStore(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
        // Storage blocked: lasts until reload.
    }
}

function getRememberedStore(merchant) {
    const key = normaliseStore(merchant);
    if (key.length < 3) return null;
    return (readReceiptStore(RECEIPT_STORES_KEY)[receiptMode()] || {})[key] || null;
}

function rememberStore(readName, saved) {
    const store = readReceiptStore(RECEIPT_STORES_KEY);
    const mode = receiptMode();
    const stores = { ...(store[mode] || {}) };
    const entry = {
        name: saved.details,
        category: saved.budgetPosition,
        accountId: saved.account,
        savedAt: new Date().toISOString()
    };
    [readName, saved.details]
        .map(normaliseStore)
        .filter(key => key.length >= 3)
        .forEach(key => { stores[key] = entry; });
    store[mode] = stores;
    writeReceiptStore(RECEIPT_STORES_KEY, store);
}

// A one-way scramble (FNV-1a) so the invoice and approval codes
// themselves are never kept.
function receiptFingerprint(parsed, amount) {
    const ref = parsed?.ref || {};
    if (!ref.invoice && !ref.approval) return "";
    const source = `${ref.invoice}|${ref.approval}|${Math.round(Number(amount || parsed.amount || 0) * 100)}`;
    let hash = 0x811c9dc5;
    for (let i = 0; i < source.length; i++) {
        hash ^= source.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(36);
}

function findScannedReceipt(parsed, amount) {
    const fp = receiptFingerprint(parsed, amount);
    if (!fp) return null;
    return (readReceiptStore(RECEIPT_SEEN_KEY)[receiptMode()] || []).find(entry => entry.fp === fp) || null;
}

function rememberScannedReceipt(parsed, saved) {
    const fp = receiptFingerprint(parsed, saved.amount);
    if (!fp) return;
    const store = readReceiptStore(RECEIPT_SEEN_KEY);
    const mode = receiptMode();
    const list = (store[mode] || []).filter(entry => entry.fp !== fp);
    list.unshift({
        fp,
        amount: Number(saved.amount),
        date: saved.date,
        merchant: saved.details,
        savedAt: new Date().toISOString()
    });
    store[mode] = list.slice(0, RECEIPT_SEEN_LIMIT);
    writeReceiptStore(RECEIPT_SEEN_KEY, store);
}

// The card digits set on an account in Accounts (optional).
function getAccountCardLast4(accountId) {
    const mode = typeof getCurrentMode === "function" ? getCurrentMode() : "PERSONAL";
    const cards = readReceiptCards()[mode] || {};
    return Object.keys(cards).find(last4 => cards[last4] === accountId) || "";
}

// Sets (or clears, when blank) the one card number on an
// account. Only ever the last 4 digits.
function setAccountCardLast4(accountId, last4) {
    if (!accountId) return;
    const mode = typeof getCurrentMode === "function" ? getCurrentMode() : "PERSONAL";
    const store = readReceiptCards();
    const cards = { ...(store[mode] || {}) };
    Object.keys(cards).forEach(key => { if (cards[key] === accountId) delete cards[key]; });
    if (/^\d{4}$/.test(String(last4 || ""))) cards[last4] = accountId;
    store[mode] = cards;
    try {
        localStorage.setItem(RECEIPT_CARDS_KEY, JSON.stringify(store));
    } catch (error) {
        // Storage blocked: lasts until reload.
    }
}

// An expense already recorded for the same amount within a day
// of this date: probably the same receipt scanned twice.
function findReceiptDuplicate({ amount, date }) {
    const value = Number(amount);
    if (!(value > 0) || !date) return null;
    const [y, m, d] = String(date).split("-").map(Number);
    const day = new Date(y, m - 1, d).getTime();
    return (appData.transactions || []).find(tx =>
        isExpenseTx(tx) &&
        Math.abs(Number(tx.Amount ?? tx.amount) - value) < 0.005 &&
        Math.abs(getActivityTime(tx) - day) <= 86400000
    ) || null;
}

// ============================================================
// The Scan Receipt sheet
// ============================================================

const receiptState = {
    file: null,
    previewUrl: "",
    parsed: null,
    suggestion: null,
    runId: 0,
    saving: false,
    duplicate: false,
    text: ""
};

document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("openReceiptModal")
        ?.addEventListener("click", openReceiptModal);
    document.getElementById("receiptImage")
        ?.addEventListener("change", onReceiptPhotoChosen);
    ["ocrAmount", "ocrDate"].forEach(id =>
        document.getElementById(id)?.addEventListener("change", () => {
            markReceiptFieldChecked(id);
            renderReceiptNotice();
        })
    );
    ["ocrMerchant", "ocrCategory", "ocrAccount"].forEach(id =>
        document.getElementById(id)?.addEventListener("change", () => markReceiptFieldChecked(id))
    );
    document.getElementById("recordActivityLauncher")
        ?.addEventListener("click", openActivityMethodModal);
});

function showReceiptStep(step) {
    ["pick", "read", "review"].forEach(name => {
        const section = document.getElementById(`receiptStep-${name}`);
        if (section) section.hidden = name !== step;
    });
    const label = document.getElementById("receiptStepLabel");
    if (label) {
        label.textContent = {
            pick: "Step 1 of 2 · Photo",
            read: "Step 1 of 2 · Reading",
            review: "Step 2 of 2 · Check and save"
        }[step];
    }
}

function openReceiptModal() {
    resetReceiptForm();
    document.getElementById("receiptModal")?.classList.add("show");
}

function closeReceiptModal() {
    document.getElementById("receiptModal")?.classList.remove("show");
    resetReceiptForm();
}

function resetReceiptForm() {
    receiptState.runId += 1;
    receiptState.file = null;
    receiptState.parsed = null;
    receiptState.suggestion = null;
    receiptState.saving = false;
    receiptState.duplicate = false;
    if (receiptState.previewUrl && typeof URL !== "undefined" && URL.revokeObjectURL) {
        URL.revokeObjectURL(receiptState.previewUrl);
    }
    receiptState.previewUrl = "";

    const input = document.getElementById("receiptImage");
    if (input) input.value = "";
    ["ocrMerchant", "ocrAmount", "ocrDate"].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = "";
    });
    document.querySelectorAll("#receiptModal .receipt-thumb").forEach(img => {
        img.removeAttribute("src");
        img.hidden = true;
    });
    const notice = document.getElementById("receiptNotice");
    if (notice) notice.innerHTML = "";
    setReceiptProgress(0, "Getting the reader ready…");
    setReceiptSaving(false);
    showReceiptStep("pick");
}

function onReceiptPhotoChosen(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    receiptState.file = file;
    receiptState.previewUrl = URL.createObjectURL(file);
    document.querySelectorAll("#receiptModal .receipt-thumb").forEach(img => {
        img.src = receiptState.previewUrl;
        img.hidden = false;
    });
    readReceipt();
}

function setReceiptProgress(fraction, text) {
    const bar = document.getElementById("receiptProgressBar");
    if (bar) bar.style.width = `${Math.round(Math.max(0, Math.min(1, fraction)) * 100)}%`;
    const label = document.getElementById("receiptProgressText");
    if (label && text) label.textContent = text;
}

// Shrinks a big phone photo and turns it grey, which the reader
// handles faster and more accurately. Falls back to the file.
async function prepareReceiptImage(file) {
    try {
        const bitmap = await createImageBitmap(file);
        const scale = Math.min(1, RECEIPT_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(bitmap.width * scale);
        canvas.height = Math.round(bitmap.height * scale);
        const ctx = canvas.getContext("2d");
        ctx.filter = "grayscale(1) contrast(1.15)";
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        return canvas;
    } catch (error) {
        return file;
    }
}

async function readReceipt() {
    const runId = ++receiptState.runId;
    showReceiptStep("read");
    setReceiptProgress(0.05, "Getting the reader ready…");

    let text = "";
    try {
        await loadReceiptReader();
        if (runId !== receiptState.runId) return;
        const image = await prepareReceiptImage(receiptState.file);
        const result = await Tesseract.recognize(image, "eng", {
            logger: message => {
                if (runId !== receiptState.runId) return;
                if (message.status === "recognizing text") {
                    setReceiptProgress(0.2 + message.progress * 0.8, "Reading the total, date and store…");
                } else if (message.status) {
                    setReceiptProgress(0.1 + (message.progress || 0) * 0.1, "Getting the reader ready…");
                }
            }
        });
        text = result?.data?.text || "";
    } catch (error) {
        console.error("Receipt reading failed:", error);
        text = "";
    }
    if (runId !== receiptState.runId) return;
    receiptState.text = text;
    showReceiptReview(parseReceiptText(text));
}

// "Enter it myself" while reading: skip straight to the form.
function skipReceiptReading() {
    receiptState.runId += 1;
    showReceiptReview(parseReceiptText(""), { skipped: true });
}

function fillReceiptSelect(id, options, selected, placeholder) {
    const select = document.getElementById(id);
    if (!select) return;
    select.innerHTML =
        (placeholder ? `<option value="">${escapeHtml(placeholder)}</option>` : "") +
        options.map(option =>
            `<option value="${escapeHtml(option.value)}">${escapeHtml(option.label)}</option>`
        ).join("");
    select.value = selected || "";
}

const RECEIPT_SOURCE_TAGS = {
    receipt: { text: "From receipt", tone: "" },
    history: { text: "Like last time", tone: "" },
    store: { text: "Suggested", tone: "" },
    usual: { text: "Your usual", tone: "" },
    card: { text: "Same card", tone: "" },
    cardType: { text: "Credit card sale", tone: "" },
    check: { text: "Check", tone: "check" },
    edited: { text: "Checked", tone: "" }
};

function setReceiptTag(field, source) {
    const tag = document.getElementById(`${field}Tag`);
    if (!tag) return;
    const info = RECEIPT_SOURCE_TAGS[source] || RECEIPT_SOURCE_TAGS.check;
    const last4 = receiptState.parsed?.card?.last4;
    tag.textContent = source === "card" && last4 ? `Card ••${last4}` : info.text;
    tag.className = `receipt-tag${info.tone ? ` is-${info.tone}` : ""}`;
}

function markReceiptFieldChecked(id) {
    const el = document.getElementById(id);
    setReceiptTag(id, el && String(el.value || "").trim() ? "edited" : "check");
}

function showReceiptReview(parsed, { skipped = false } = {}) {
    receiptState.parsed = parsed;
    const suggestion = suggestReceiptDetails(parsed);
    receiptState.suggestion = suggestion;

    const amountEl = document.getElementById("ocrAmount");
    if (amountEl) amountEl.value = parsed.amount ? parsed.amount.toFixed(2) : "";
    const merchantEl = document.getElementById("ocrMerchant");
    if (merchantEl) merchantEl.value = suggestion.merchant || parsed.merchant || "";
    const dateEl = document.getElementById("ocrDate");
    if (dateEl) dateEl.value = parsed.date || toReceiptInputDate(new Date());

    fillReceiptSelect(
        "ocrCategory",
        getReceiptExpenseCategories().map(name => ({ value: name, label: name })),
        suggestion.categoryName,
        "Choose a category"
    );
    fillReceiptSelect(
        "ocrAccount",
        getReceiptAccounts().map(account => ({
            value: account.accountId,
            label: account.accountName || account.name || "Account"
        })),
        suggestion.accountId,
        "Choose an account"
    );

    setReceiptTag("ocrAmount", parsed.amount && parsed.found.amount ? "receipt" : "check");
    setReceiptTag("ocrMerchant", suggestion.merchant ? "history" : parsed.merchant ? "receipt" : "check");
    setReceiptTag("ocrDate", parsed.found.date ? "receipt" : "check");
    setReceiptTag("ocrCategory", suggestion.source.category || "check");
    setReceiptTag("ocrAccount", suggestion.source.account || (suggestion.accountId ? "usual" : "check"));

    const summary = document.getElementById("receiptSummary");
    if (summary) summary.textContent = describeReceiptRead(parsed, skipped);

    renderReceiptNotice();
    showReceiptStep("review");
}

function describeReceiptRead(parsed, skipped) {
    if (skipped) return "Enter the details from your receipt.";
    if (!parsed.readAnything || (!parsed.amount && !parsed.merchant)) {
        return "We couldn't read this receipt. Enter the details below, or retake the photo flat and in good light.";
    }
    const missing = ["amount", "date"].filter(key => !parsed.found[key]);
    if (!missing.length) return "Here's what we read. Check each line, then save.";
    return `We couldn't find the ${missing.join(" or ")} for sure. Check the lines marked Check.`;
}

// Warns before a receipt is saved twice: the same receipt
// scanned before (its invoice / approval code), or an expense
// already in your activity with the same amount within a day.
// Saving anyway stays possible: it may be a second purchase.
function getReceiptDuplicateWarning() {
    const amount = parseFloat(document.getElementById("ocrAmount")?.value);
    const date = document.getElementById("ocrDate")?.value;
    const merchant = normaliseStore(document.getElementById("ocrMerchant")?.value);
    const existing = findReceiptDuplicate({ amount, date });
    const scanned = receiptState.parsed ? findScannedReceipt(receiptState.parsed, amount) : null;

    if (scanned) {
        const when = formatShortDate(new Date(`${scanned.date}T00:00:00`));
        return {
            strong: true,
            text: `You already scanned this receipt: ${formatCurrency(scanned.amount)} at ${scanned.merchant} on ${when}.`,
            tx: existing
        };
    }
    if (existing) {
        const what = existing.Details || existing.details || "an expense";
        const when = formatShortDate(new Date(getActivityTime(existing)));
        const same = merchant && normaliseStore(what) === merchant;
        return {
            strong: same,
            text: same
                ? `${formatCurrency(Number(existing.Amount ?? existing.amount))} at ${what} on ${when} is already in your activity.`
                : `You already recorded ${formatCurrency(Number(existing.Amount ?? existing.amount))} for ${what} on ${when}. Save again only if this is a second purchase.`,
            tx: existing
        };
    }
    return null;
}

function renderReceiptNotice() {
    const notice = document.getElementById("receiptNotice");
    const warning = getReceiptDuplicateWarning();
    receiptState.duplicate = !!warning;
    setReceiptSaving(receiptState.saving);
    if (!notice) return;
    if (!warning) {
        notice.innerHTML = "";
        return;
    }
    const txId = warning.tx && typeof getTransactionId === "function" ? getTransactionId(warning.tx) : "";
    notice.innerHTML = `
        <div class="receipt-notice${warning.strong ? " is-strong" : ""}" role="status">
            ${icon(warning.strong ? "triangle-alert" : "info")}
            <span>${escapeHtml(warning.text)}
            ${warning.strong ? " Save anyway only if it's a second purchase." : ""}
            ${txId ? `<button type="button" class="receipt-notice-link" onclick="openTransactionDetail('${escapeHtml(txId)}')">View it</button>` : ""}</span>
        </div>`;
}

function setReceiptSaving(saving) {
    receiptState.saving = saving;
    const button = document.getElementById("receiptSaveBtn");
    if (!button) return;
    button.disabled = saving;
    button.textContent = saving ? "Saving…" : receiptState.duplicate ? "Save anyway" : "Save expense";
}

// Reads the review form; returns { error } or { payload }.
function readReceiptForm() {
    const amount = parseFloat(document.getElementById("ocrAmount")?.value);
    const date = document.getElementById("ocrDate")?.value || "";
    const merchant = String(document.getElementById("ocrMerchant")?.value || "").trim();
    const category = document.getElementById("ocrCategory")?.value || "";
    const account = document.getElementById("ocrAccount")?.value || "";

    if (!(amount > 0)) return { error: "Enter the amount you paid.", field: "ocrAmount" };
    if (!date) return { error: "Enter the receipt date.", field: "ocrDate" };
    if (!category) return { error: "Choose a category.", field: "ocrCategory" };
    if (!account) return { error: "Choose the account you paid from.", field: "ocrAccount" };

    return {
        payload: {
            mode: appMode,
            date,
            amount: String(Math.round(amount * 100) / 100),
            details: merchant || category,
            account,
            budgetType: "Expense",
            budgetPosition: category,
            transferToAccount: ""
        }
    };
}

async function saveReceiptExpense() {
    if (receiptState.saving) return;
    const form = readReceiptForm();
    if (form.error) {
        showStatus(form.error, "warning");
        document.getElementById(form.field)?.focus();
        setReceiptTag(form.field, "check");
        return;
    }

    setReceiptSaving(true);
    try {
        const result = await apiPost("addTransaction", form.payload);
        if (result && result.success === false) {
            throw new Error(result.error || result.message || "Not saved");
        }
        const amount = formatCurrency(Number(form.payload.amount));
        rememberReceiptCard(receiptState.parsed?.card?.last4, form.payload.account);
        if (receiptState.parsed) {
            rememberStore(receiptState.parsed.merchant, form.payload);
            rememberScannedReceipt(receiptState.parsed, form.payload);
        }
        closeReceiptModal();
        await loadData();
        await refreshUI();
        showStatus(`Expense saved: ${amount} · ${form.payload.details}`, "success");
    } catch (error) {
        console.error("Saving receipt failed:", error);
        setReceiptSaving(false);
        showStatus("Couldn't save the expense. Check your connection and try again.", "error");
    }
}

// Kept for old buttons that still call it.
function saveReceiptDraft() {
    return saveReceiptExpense();
}

// ============================================================
// Record Activity: Manual Entry or Scan Receipt
// ============================================================

// The activity type a quick action asked for ("Expense"), used
// when Manual Entry is picked. "+ Record Activity" opens the
// choice with no type, exactly as before.
let pendingActivityType = null;

function openActivityMethodModal(budgetType) {
    pendingActivityType = typeof budgetType === "string" ? budgetType : null;
    document.getElementById("activityMethodModal")?.classList.add("show");
}

function closeActivityMethodModal() {
    document.getElementById("activityMethodModal")?.classList.remove("show");
}

function openManualTransactionFlow() {
    const budgetType = pendingActivityType;
    closeActivityMethodModal();
    if (budgetType) {
        quickAddActivity(budgetType);
        return;
    }
    openTransactionModal();
}

function openReceiptFlow() {
    closeActivityMethodModal();
    openReceiptModal();
}
