/**
 * ============================================================
 * SCAN RECEIPT
 * ============================================================
 *
 * Record Activity → Scan Receipt, in three steps:
 *
 *   1. Photo:  "Take photo" (the phone's own camera app, full
 *              quality) or "Upload" (gallery or files).
 *   2. Read:   the photo is cropped, straightened, flattened and
 *              sharpened (receiptImage.js), then read on this
 *              phone (Tesseract, a free open-source reader). When
 *              the total, date or store is unclear, a second,
 *              closer reading is merged in. The photo is never
 *              uploaded; only the reader itself is downloaded,
 *              the first time a receipt is scanned.
 *   3. Check:  amount, store, date, category and account are
 *              filled in. Only the doubtful ones are highlighted
 *              ("Check"); tapping the photo opens it full screen
 *              to compare. Nothing is saved until "Save expense"
 *              is tapped.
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
// they are cleaned up: plenty for the reader, and phone photos
// (4000 pixels and more) would only slow it down.
const RECEIPT_MAX_SIDE = 2400;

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

// How the reader misreads month names on receipt printers
// ("NOU 30" is NOV 30).
const RECEIPT_MONTH_MISREADS = {
    nou: "nov", n0v: "nov", n0u: "nov", hov: "nov", mov: "nov",
    oci: "oct", "0ct": "oct", ocf: "oct", "0c7": "oct", oc7: "oct",
    dfc: "dec", oec: "dec", "5ep": "sep", sfp: "sep", au6: "aug", aug6: "aug",
    jum: "jun", jui: "jul", jul1: "jul", mai: "may", "4pr": "apr", fe8: "feb", jaw: "jan"
};

// Letters the reader puts in place of digits inside a number
// ("PHPG.383.34" is PHP 6,383.34).
const RECEIPT_DIGIT_LOOKALIKES = {
    O: "0", o: "0", Q: "0", D: "0", "@": "0", U: "0",
    G: "6", b: "6",
    S: "5", s: "5",
    B: "8",
    I: "1", l: "1", i: "1", "|": "1", "!": "1", L: "1",
    Z: "2", z: "2",
    T: "7"
};

// Below this confidence (0-100) the reader wasn't sure of a line,
// and anything taken from it is marked Check.
const RECEIPT_SURE_LINE = 70;

// Lines that carry the amount paid, best first. "Total" alone
// is the weakest; subtotals, VAT, cash handed over and change
// are never the amount paid.
const RECEIPT_TOTAL_WORDS = [
    /\b(total\s+amount\s+due|amount\s+due|total\s+due|grand\s+total|amount\s+payable|total\s+payable)\b/i,
    /\b(net\s+total|total\s+amount|total\s+sales|amount\s+paid)\b/i,
    /\btotal\b/i,
    // How the reader misreads TOTAL on a faded slip.
    /\b(t[o0]t[a4@]l|t[o0]ta[l1i|]|[o0]ta[l1]|t[o0]tai|toral|tota1)\b/i
];

const RECEIPT_NOT_TOTAL =
    /sub\s*-?\s*total|total\s*(items?|qty|quantity|no\.?|count|pcs|savings|discount)|vat(able)?\b|v\.a\.t|vat-?exempt|zero[\s-]?rated|\btax\b|discount|savings|change\b|\bcash\b|tender|points|balance|\bsc\b|pwd/i;

// Lines at the top of a receipt that are never the store name.
const RECEIPT_NOT_MERCHANT =
    /official\s+receipt|sales\s+invoice|\binvoice\b|\breceipt\b|\btin\b|vat\s*reg|non-?vat|\bmin\b|\bs\/?n\b|\bpermit\b|\bptu\b|\btel\b|\bphone\b|\bcp\b|\bmobile\b|welcome|thank|cashier|terminal|\bpos\b|\bdate\b|\btime\b|\btrans|operated\s+by|owned\s+by|\bbranch\b|accred|^\W*(sale|debit|credit|void|refund|approved|customer\s+copy|merchant\s+copy)\W*$|card\s*type|\bversion\b|\btid\b|\bmid\b|\bbatch\b|\bunit\b|^\W*$/i;

// Card terminal receipts (BDO, BPI, Maya…) print the bank's name
// above the store's. A line that is only a bank name is skipped.
const RECEIPT_BANK_LINE =
    /^\W*(bdo|bpi|metrobank|maya|paymaya|gcash|security\s*bank|landbank|rcbc|pnb|union\s*bank|eastwest|china\s*bank|aub|psbank|globe|smart|mastercard|visa|acquired\s+by\s+\w+)\W*(unibank|bank|business)?\W*$/i;

// Terminal numbers that look like amounts or dates but never are.
const RECEIPT_TERMINAL_LINE =
    /\b(tid|mid|rrn|batch|invoice|app\s*code|aid|tc|version|trace|stan|ref|approval)\b/i;

// Where the store's header ends on a card terminal receipt: the
// first line of terminal numbers.
const RECEIPT_TERMINAL_START = /\b(version|v[e3]rs[i1]on|t[i1]d|m[i1]d|batch|pos\s+t[i1]d)\b\s*[:;.]?/i;

const RECEIPT_ADDRESS =
    /\b(st\.?|street|ave\.?|avenue|rd\.?|road|blvd|brgy\.?|barangay|city|bldg|building|floor|flr|mall|hwy|hiway|hway|highway|metro manila|philippines|unit|g\/f|ugf|ug\/f|\d{4}\s*$)\b/i;

// Well-known stores, so a messy first line still gives a clean
// name, and a sensible category when there is no history yet.
// `kind` is matched against the person's own category names.
// `branch: true` keeps the rest of the line ("Executive Optical
// SM" for the branch in an SM mall). `fix: true` also catches the
// name when the reader got a letter or two wrong.
const RECEIPT_KNOWN_STORES = [
    { pattern: /jollibee/i, name: "Jollibee", kind: "dining" },
    { pattern: /mc\s*donald|mcdo\b/i, name: "McDonald's", kind: "dining" },
    { pattern: /chowking/i, name: "Chowking", kind: "dining" },
    { pattern: /greenwich/i, name: "Greenwich", kind: "dining" },
    { pattern: /mang\s+inasal/i, name: "Mang Inasal", kind: "dining" },
    { pattern: /\bkfc\b/i, name: "KFC", kind: "dining" },
    { pattern: /max'?s\s+(restaurant|group)/i, name: "Max's", kind: "dining" },
    { pattern: /classic\s+savou?ry/i, name: "Classic Savory", kind: "dining", branch: true, fix: true },
    { pattern: /tongyang/i, name: "Tongyang", kind: "dining", branch: true, fix: true },
    { pattern: /shakey'?s/i, name: "Shakey's", kind: "dining" },
    { pattern: /yellow\s+cab/i, name: "Yellow Cab", kind: "dining" },
    { pattern: /red\s+ribbon/i, name: "Red Ribbon", kind: "dining" },
    { pattern: /goldilocks/i, name: "Goldilocks", kind: "dining" },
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
    { pattern: /executive\s+optical/i, name: "Executive Optical", kind: "health", branch: true, fix: true },
    { pattern: /\bshell\b|pilipinas\s+shell/i, name: "Shell", kind: "fuel" },
    { pattern: /petron/i, name: "Petron", kind: "fuel" },
    { pattern: /caltex/i, name: "Caltex", kind: "fuel" },
    { pattern: /seaoil/i, name: "Seaoil", kind: "fuel" },
    { pattern: /meralco/i, name: "Meralco", kind: "utilities" },
    { pattern: /maynilad|manila\s+water/i, name: "Water bill", kind: "utilities" },
    { pattern: /\bpldt\b/i, name: "PLDT", kind: "internet" },
    { pattern: /\bconverge\s+ict\b/i, name: "Converge", kind: "internet" },
    { pattern: /\batome\b/i, name: "Atome", kind: "debt" },
    { pattern: /national\s+book\s*store/i, name: "National Book Store", kind: "shopping" },
    { pattern: /ace\s+hardware/i, name: "Ace Hardware", kind: "shopping" },
    { pattern: /uniqlo/i, name: "Uniqlo", kind: "shopping" },
    { pattern: /\bsm\s*store\b/i, name: "SM Store", kind: "shopping", branch: true },
    { pattern: /\bsm\s+department\s+store/i, name: "SM Store", kind: "shopping", branch: true }
];

// Words in the person's category names for each kind of store.
const RECEIPT_CATEGORY_WORDS = {
    dining: ["dining", "restaurant", "eating out", "food", "meal"],
    coffee: ["coffee", "dining", "restaurant", "food"],
    groceries: ["grocer", "supermarket", "household", "food"],
    health: ["health", "medic", "pharma", "drug", "optical"],
    fuel: ["fuel", "gas", "transport", "car"],
    utilities: ["utilit", "electric", "water", "bill"],
    shopping: ["shopping", "personal", "household", "clothing"],
    phone: ["load", "phone", "mobile", "telco", "internet", "communication", "utilit", "bill"],
    internet: ["internet", "wifi", "phone", "telco", "communication", "utilit", "bill"],
    education: ["educat", "school", "tuition", "learning", "kids", "child"],
    debt: ["atome", "pay later", "installment", "loan", "debt"]
};

// Swaps look-alike letters for digits ("G.383.34" → "6.383.34").
// `changed` says whether any swap was needed.
function fixReceiptDigits(raw) {
    let changed = false;
    const value = String(raw).replace(/[^\d\s.,]/g, ch => {
        if (RECEIPT_DIGIT_LOOKALIKES[ch] !== undefined) {
            changed = true;
            return RECEIPT_DIGIT_LOOKALIKES[ch];
        }
        return ch;
    });
    return { value, changed };
}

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

// The amount printed after "PHP" (or ₱) at the end of a total
// line, allowing for the reader's usual slips: a letter for a
// digit, a dot for the thousands comma, a stray space
// ("PHPG. 383. 34"). Returns { value, fixed } or null.
function readCurrencyAmount(line) {
    const m = String(line).match(/(?:php|p\s*h\s*p|ph[pf]|₱)\s*[:.]?\s*([0-9OoQDGbSsBIli|!LZzT@.,\s]+)$/i);
    if (!m) return null;
    const tail = m[1].replace(/\s+/g, "");
    const fixed = fixReceiptDigits(tail);
    // "6.383.34", "6,383.34", "140.00": groups of three, then
    // two centavo digits.
    const shape = fixed.value.match(/^(\d{1,3}(?:[.,]\d{3})*|\d+)[.,](\d{2})$/);
    if (!shape) return null;
    const value = Number(`${shape[1].replace(/[.,]/g, "")}.${shape[2]}`);
    if (!(value > 0)) return null;
    return { value, fixed: fixed.changed };
}

function extractReceiptAmount(lines, conf = []) {
    for (let tier = 0; tier < RECEIPT_TOTAL_WORDS.length; tier++) {
        const words = RECEIPT_TOTAL_WORDS[tier];
        const values = [];
        lines.forEach((line, i) => {
            if (!words.test(line) || RECEIPT_NOT_TOTAL.test(line)) return;
            const after = line.slice(line.search(words));
            let found = findReceiptAmounts(after).map(value => ({ value, fixed: false, at: i }));
            // "PHP6.383.34": dots for thousands, which the plain
            // reading takes as 383.34.
            const loose = readCurrencyAmount(after);
            if (loose && (!found.length || loose.value > found[found.length - 1].value)) {
                found = [{ ...loose, at: i }];
            }
            // "TOTAL" on one line and the amount on the next.
            if (!found.length && lines[i + 1] && !RECEIPT_NOT_TOTAL.test(lines[i + 1])) {
                found = findReceiptAmounts(lines[i + 1]).map(value => ({ value, fixed: false, at: i + 1 }));
                if (!found.length) {
                    const loose = readCurrencyAmount(lines[i + 1]);
                    if (loose) found = [{ ...loose, at: i + 1 }];
                }
            }
            if (found.length) values.push(found[found.length - 1]);
        });
        if (values.length) {
            const best = values.reduce((a, b) => (b.value > a.value ? b : a));
            const unsure = best.fixed || tier === RECEIPT_TOTAL_WORDS.length - 1 ||
                (conf[best.at] !== undefined && conf[best.at] < RECEIPT_SURE_LINE);
            return { amount: best.value, found: true, doubt: unsure };
        }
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
    if (loose.length) return { amount: Math.max(...loose), found: false, doubt: true };
    return { amount: null, found: false, doubt: true };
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

// "NOU 38. 2b" → day 30, year 26: look-alike letters become
// digits, and a day that can't be (38) is tried with the reader's
// usual slips (8 for 0, 6 for 0, 9 for 0).
function readMisprintedDay(rawDay, rawYear, month, today) {
    const day = fixReceiptDigits(rawDay);
    const year = fixReceiptDigits(rawYear);
    const tries = [day.value];
    if (!makeReceiptDate(year.value, month, day.value)) {
        [["8", "0"], ["6", "0"], ["9", "0"], ["3", "8"]].forEach(([from, to]) => {
            tries.push(day.value.replace(new RegExp(from, "g"), to));
            tries.push(day.value.replace(from, to));
        });
    }
    for (const d of tries) {
        const date = makeReceiptDate(year.value, month, d);
        if (date && isBelievableReceiptDate(date, today)) {
            return { date, fixed: day.changed || year.changed || d !== day.value };
        }
    }
    return null;
}

function extractReceiptDate(text, today = new Date(), conf = []) {
    const candidates = [];
    const lines = String(text).split("\n");
    const sureLine = i => conf[i] === undefined || conf[i] >= RECEIPT_SURE_LINE;

    lines.forEach((rawLine, i) => {
        let m;
        // The reader's misspelt months, put right.
        const line = rawLine.replace(/\b([a-z0-9]{3,4})(?=[.\s]+[\dOoSBlI]{1,2}\b)/gi, word =>
            RECEIPT_MONTH_MISREADS[word.toLowerCase()] ? RECEIPT_MONTH_MISREADS[word.toLowerCase()] : word);
        const misspelt = line !== rawLine;
        const add = (date, fixed = false) => {
            if (date) candidates.push({ date, doubt: fixed || misspelt || !sureLine(i) });
        };

        // 2026-11-22 or 2026/11/22
        const iso = /\b(20\d{2})[\/.\-](\d{1,2})[\/.\-](\d{1,2})\b/g;
        while ((m = iso.exec(line)) !== null) add(makeReceiptDate(m[1], m[2], m[3]));

        // 11/22/2026, 11-22-26 (month first, as Philippine receipts
        // print it); 22/11/2026 when the first number can't be a month.
        const numeric = /\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})\b/g;
        while ((m = numeric.exec(line)) !== null) {
            if (m[3].length === 3) continue;
            const monthFirst = makeReceiptDate(m[3], m[1], m[2]);
            add(monthFirst && isBelievableReceiptDate(monthFirst, today)
                ? monthFirst
                : makeReceiptDate(m[3], m[2], m[1]));
        }

        // Nov 22, 2026 / November 22 2026 / NOV 22,26 / NOV 30. 26
        // (card terminals print a two-digit year).
        const named = /\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s+([\dOoSBlI]{1,2})(?![\d])\s*[.,]?\s*([\dOoSBbIl]{2,4})\b/gi;
        while ((m = named.exec(line)) !== null) {
            const read = readMisprintedDay(m[2], m[3], RECEIPT_MONTHS[m[1].toLowerCase()], today);
            if (read) add(read.date, read.fixed);
        }

        // 22 Nov 2026 / 22-Nov-26
        const dayFirst = /\b(\d{1,2})[\s\-]+(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?[\s\-,]+(\d{2,4})\b/gi;
        while ((m = dayFirst.exec(line)) !== null) {
            add(makeReceiptDate(m[3], RECEIPT_MONTHS[m[2].toLowerCase()], m[1]));
        }
    });

    const found = candidates.find(c => isBelievableReceiptDate(c.date, today));
    return found
        ? { date: toReceiptInputDate(found.date), doubt: found.doubt }
        : { date: "", doubt: true };
}

function tidyStoreName(line) {
    let name = line
        .replace(/[|*_~=#<>{}\[\]"]+/g, " ")
        .replace(/\s{2,}/g, " ")
        .replace(/^[\W\d]+|[\W]+$/g, "")
        .trim()
        .slice(0, 40);
    // The reader often sees the M of a receipt printer as an H:
    // "SH CITY" is "SM CITY". "SH" on its own is never a word.
    name = name.replace(/\bSH\b/g, "SM");
    // ALL CAPS reads like shouting in a list: "JOLLIBEE FOODS"
    // becomes "Jollibee Foods". Short words like "SM" stay.
    if (name && name === name.toUpperCase()) {
        name = name.toLowerCase().replace(/\b([a-z])([a-z]{2,})/g, (w, a, b) => a.toUpperCase() + b)
            .replace(/\b([a-z]{1,2})\b/g, w => w.toUpperCase());
    }
    return name;
}

// How many single-letter edits turn a into b.
function receiptEditDistance(a, b) {
    const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
        let diag = prev[0];
        prev[0] = i;
        for (let j = 1; j <= b.length; j++) {
            const keep = prev[j];
            prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
            diag = keep;
        }
    }
    return prev[b.length];
}

const receiptLetters = text => String(text || "").toLowerCase().replace(/[^a-z0-9]/g, "");

// A known store on one line: exactly, or (for stores marked `fix`)
// with a letter or two misread ("EX:tUTIVE OPTICAL" is Executive
// Optical). Returns { store, rest } where rest is the branch.
function matchKnownStoreLine(line) {
    line = String(line).replace(/\bSH\b/g, "SM");
    for (const store of RECEIPT_KNOWN_STORES) {
        const m = line.match(store.pattern);
        if (m) return { store, rest: line.slice(m.index + m[0].length) };
    }
    const words = line.trim().split(/\s+/);
    for (const store of RECEIPT_KNOWN_STORES) {
        if (!store.fix) continue;
        const key = receiptLetters(store.name);
        for (let k = 1; k <= Math.min(4, words.length); k++) {
            const lead = receiptLetters(words.slice(0, k).join(""));
            if (Math.abs(lead.length - key.length) > 2) continue;
            if (receiptEditDistance(lead, key) <= Math.floor(key.length * 0.2)) {
                return { store, rest: words.slice(k).join(" ") };
            }
        }
    }
    return null;
}

function findKnownStore(text) {
    return RECEIPT_KNOWN_STORES.find(store => store.pattern.test(text)) || null;
}

// The lines that can hold the store's name: the top of the
// receipt, and on a card terminal receipt only the header above
// the terminal numbers. A logo read as text ("SMSTORE" over "SM
// STORE BACOOR") is dropped in favour of the line under it.
function receiptHeaderLines(lines) {
    const end = lines.findIndex(line => RECEIPT_TERMINAL_START.test(line));
    const terminal = end > 0 && end <= 14;
    const header = lines
        .map((text, index) => ({ text, index }))
        .slice(0, terminal ? end : 8);
    return header.filter((line, i) => {
        const next = header[i + 1];
        if (!next) return true;
        const mine = receiptLetters(line.text);
        const below = receiptLetters(tidyStoreName(next.text));
        const isLogo = line.text.trim().split(/\s+/).length <= 2 && mine.length >= 4 &&
            receiptLetters(next.text).length > mine.length &&
            receiptEditDistance(mine, below.slice(0, mine.length)) <= 1;
        return !isLogo;
    });
}

function extractReceiptMerchant(lines, conf = []) {
    const header = receiptHeaderLines(lines);
    const sure = i => conf[i] === undefined || conf[i] >= RECEIPT_SURE_LINE;

    for (const line of header) {
        if (RECEIPT_BANK_LINE.test(line.text)) continue;
        const known = matchKnownStoreLine(line.text);
        if (!known) continue;
        const rest = known.store.branch ? tidyStoreName(known.rest) : "";
        // A branch that is really the address ("UG/F SM CITY") is
        // left off.
        const branch = rest && !RECEIPT_ADDRESS.test(rest) ? ` ${rest}` : "";
        return { merchant: `${known.store.name}${branch}`, found: true, kind: known.store.kind, doubt: false };
    }
    // A known store anywhere near the top still gives its name.
    const anywhere = findKnownStore(lines.slice(0, 12).join("\n"));
    if (anywhere) return { merchant: anywhere.name, found: true, kind: anywhere.kind, doubt: false };

    const line = header.find(({ text }) => {
        const letters = (text.match(/[a-z]/gi) || []).length;
        // At least 4 letters: stray marks from a logo ("per :",
        // "- WwW") are never the store.
        return letters >= 4 &&
            letters >= text.replace(/\s/g, "").length * 0.6 &&
            !RECEIPT_NOT_MERCHANT.test(text) &&
            !RECEIPT_BANK_LINE.test(text) &&
            !RECEIPT_ADDRESS.test(text);
    });
    if (!line) return { merchant: "", found: false, kind: "", doubt: true };
    // Odd marks inside the name ("EX:UUTIVE") mean a misread.
    const odd = /[^A-Za-z0-9&'.\-\s]/.test(line.text.trim().replace(/[\W]+$/, ""));
    return { merchant: tidyStoreName(line.text), found: true, kind: "", doubt: odd || !sure(line.index) };
}

// Card receipts: the card's last 4 digits ("**** **** **** 4598")
// and whether it was a credit card ("SALE") or a debit card
// ("DEBIT", or BancNet, the local debit network).
function extractReceiptCard(lines, words = []) {
    const text = lines.join("\n");
    let last4 = "";
    let doubt = false;
    // How sure the reader was of the 4 digits themselves (the
    // stars around them always read badly).
    const shaky = (lineIndex, digits) => {
        const word = (words[lineIndex] || []).find(w => String(w.text || "").includes(digits));
        return !!word && word.confidence < 60;
    };
    const masked = text.match(/(?:[*xX•#]{3,}[\s*xX•#-]*){1,3}(\d{4})\b/);
    if (masked) {
        last4 = masked[1];
        const at = lines.findIndex(line => line.includes(masked[0].split("\n").pop()));
        doubt = shaky(at, last4);
    } else {
        // The masking stars are often read as letters ("XEAK
        // OkkAx kkkk 4598"), so 2-3 short groups without digits
        // before a final group of 4 count.
        lines.some((line, i) => {
            const m = line.match(/^\W*(?:[*xXkK•#A-Za-z¥$%&]{3,7}\s+){2,3}([\dA-Za-z§]{4})\W*$/);
            if (!m) return false;
            const fixed = fixReceiptDigits(m[1]);
            if (!/^\d{4}$/.test(fixed.value)) return false;
            last4 = fixed.value;
            // Letters swapped for digits, or shaky digits: check it.
            doubt = fixed.changed || shaky(i, m[1]);
            return true;
        });
    }
    let kind = "";
    if (/\bdebit\b|\bbanc\s*net\b/i.test(text)) kind = "debit";
    else if (
        /^\W*sale\W*$/im.test(text) ||
        /\bcredit\b/i.test(text) ||
        /card\s*type\W*(master\s*card|visa|jcb|amex|american|union\s*pay|diners)/i.test(text)
    ) kind = "credit";
    return { last4, kind, doubt: !last4 || doubt };
}

// The receipt's own numbers, used only to spot a receipt that
// was already scanned: invoice / OR / SI number, the card
// approval code and the bank's reference number (RRN).
function extractReceiptRef(lines) {
    const text = lines.join("\n");
    const digits = raw => (raw ? fixReceiptDigits(raw).value.replace(/\s/g, "") : "");
    const invoice = text.match(/\b(?:inv[o0]ice|inv|o\.?r|s\.?i|receipt|trans(?:action)?)\s*(?:no\.?|#|number)?\s*[:#.;]\s*([A-Z0-9#][A-Z0-9-]{3,})/i);
    const approval = text.match(/\bapp(?:roval)?\s*code\s*[:#.;]?\s*([A-Z0-9]{4,8})\b/i);
    const rrn = text.match(/\b[RAB]?[RA][NM]\s*[:;.]\s*([0-9OoBD]{8,14})\b/);
    let invoiceValue = invoice ? invoice[1].toUpperCase() : "";
    // Terminal invoice numbers are all digits ("#18342" is 018342).
    if (/^[#0-9OoBD]+$/.test(invoiceValue)) invoiceValue = digits(invoiceValue.replace(/^#/, "0"));
    return {
        invoice: invoiceValue,
        approval: approval ? approval[1].toUpperCase() : "",
        rrn: rrn ? digits(rrn[1]) : ""
    };
}

// The reader's text, as plain text or as { lines: [{ text,
// confidence }] }, split into lines with each line's confidence.
function receiptLinesOf(input) {
    if (input && typeof input === "object" && Array.isArray(input.lines)) {
        const kept = input.lines
            .map(line => ({ text: String(line.text || "").trim(), confidence: line.confidence, words: line.words || [] }))
            .filter(line => line.text);
        return {
            lines: kept.map(line => line.text),
            conf: kept.map(line => line.confidence),
            words: kept.map(line => line.words)
        };
    }
    const lines = String(input || "")
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(Boolean);
    return { lines, conf: [], words: [] };
}

// What the photo says. `found` says whether each field was read at
// all; `doubt` says whether it should be checked (guessed, a shaky
// line, or letters the reader had to put right).
function parseReceiptText(input, today = new Date()) {
    const { lines, conf, words } = receiptLinesOf(input);
    const amount = extractReceiptAmount(lines, conf);
    const merchant = extractReceiptMerchant(lines, conf);
    const date = extractReceiptDate(lines.join("\n"), today, conf);
    const card = extractReceiptCard(lines, words);
    return {
        merchant: merchant.merchant,
        amount: amount.amount,
        date: date.date,
        storeKind: merchant.kind,
        found: {
            merchant: merchant.found,
            amount: amount.found,
            date: !!date.date
        },
        doubt: {
            merchant: !merchant.merchant || merchant.doubt,
            amount: !amount.amount || amount.doubt,
            date: !date.date || date.doubt,
            card: card.doubt
        },
        card: { last4: card.last4, kind: card.kind },
        ref: extractReceiptRef(lines),
        readAnything: lines.length > 0
    };
}

// Whether a reading is good enough, or a second, differently
// cleaned-up reading is worth the wait.
function receiptNeedsSecondRead(parsed) {
    if (!parsed || !parsed.readAnything) return true;
    // A card receipt whose card digits were lost: they pick the
    // account, so they are worth a closer look too.
    const cardLost = !!parsed.card?.kind && (!parsed.card.last4 || parsed.doubt.card);
    return parsed.doubt.amount || parsed.doubt.date || parsed.doubt.merchant || cardLost;
}

// Two readings of the same photo, field by field: where they
// agree the field is sure; where only one is sure, that one wins;
// where they disagree it is marked Check.
function mergeReceiptReads(a, b) {
    if (!b) return a;
    if (!a) return b;
    const out = JSON.parse(JSON.stringify(a));
    const pick = (field, same) => {
        const va = a[field];
        const vb = b[field];
        const da = a.doubt[field];
        const db = b.doubt[field];
        if (!va && vb) {
            out[field] = vb;
            out.doubt[field] = db;
            return "b";
        }
        if (!vb || !va) return "a";
        if (same(va, vb)) {
            out.doubt[field] = da && db;
            return "a";
        }
        if (da && !db) {
            out[field] = vb;
            out.doubt[field] = false;
            return "b";
        }
        if (!da && db) {
            out.doubt[field] = false;
            return "a";
        }
        out.doubt[field] = true;
        return "a";
    };
    pick("amount", (x, y) => Math.abs(x - y) < 0.005);
    pick("date", (x, y) => x === y);
    if (pick("merchant", (x, y) => normaliseStore(x) === normaliseStore(y)) === "b") {
        out.storeKind = b.storeKind;
    }
    out.found = {
        merchant: !!out.merchant,
        amount: a.found.amount || b.found.amount,
        date: !!out.date
    };
    // The card: a sure reading beats a shaky one.
    const ca = a.card || {};
    const cb = b.card || {};
    if (!ca.last4 || (a.doubt.card && cb.last4 && !b.doubt.card)) {
        out.card.last4 = cb.last4 || "";
        out.doubt.card = b.doubt.card;
    } else if (ca.last4 && cb.last4 && ca.last4 === cb.last4) {
        out.doubt.card = a.doubt.card && b.doubt.card;
    } else if (ca.last4 && cb.last4) {
        out.doubt.card = true;
    }
    out.card.kind = ca.kind || cb.kind || "";
    ["invoice", "approval", "rrn"].forEach(key => {
        if (!out.ref[key] && b.ref?.[key]) out.ref[key] = b.ref[key];
    });
    out.readAnything = a.readAnything || b.readAnything;
    return out;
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
        } else {
            // The reader got one digit wrong ("5475" for 6475): the
            // one saved card that differs by a single digit, marked
            // Check.
            const cards = readReceiptCards()[receiptMode()] || {};
            const near = Object.keys(cards).filter(saved =>
                accountIds.includes(cards[saved]) &&
                saved.length === 4 &&
                [...saved].filter((digit, i) => digit !== card.last4[i]).length === 1);
            if (near.length === 1) {
                result.accountId = cards[near[0]];
                result.source.account = "card";
                result.source.cardGuess = near[0];
            }
        }
    }

    // 0a. A pasted bank text names the bank or wallet ("BDO",
    //     "GCash"): the account with that name.
    if (!result.accountId && parsed.sourceName && typeof findAccountForBankText === "function") {
        const id = findAccountForBankText(parsed);
        if (id && accountIds.includes(id)) {
            result.accountId = id;
            result.source.account = "text";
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
            // The reader caught only part of the name ("SM Store")
            // of a store you've paid before ("SM Store Bacoor"):
            // use the full name you saved.
            const savedName = String(last.tx.Details || last.tx.details || "").trim();
            if (!result.merchant && savedName.length > String(parsed.merchant || "").length &&
                normaliseStore(savedName).startsWith(store)) {
                result.merchant = savedName;
            }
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
const RECEIPT_CARDS_KEY = "receiptCards"; // setting name in userSettings.js

function readReceiptCards() {
    return readUserSettingObject(RECEIPT_CARDS_KEY, {});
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
    writeUserSettingObject(RECEIPT_CARDS_KEY, store);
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

// Setting names in userSettings.js.
const RECEIPT_STORES_KEY = "receiptStores";
const RECEIPT_SEEN_KEY = "receiptSeen";
const RECEIPT_SEEN_LIMIT = 300;

function receiptMode() {
    return typeof getCurrentMode === "function" ? getCurrentMode() : "PERSONAL";
}

function readReceiptStore(key) {
    return readUserSettingObject(key, {});
}

function writeReceiptStore(key, value) {
    writeUserSettingObject(key, value);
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

// A one-way scramble (FNV-1a) so the invoice, approval and
// reference numbers themselves are never kept.
function receiptHash(source) {
    let hash = 0x811c9dc5;
    for (let i = 0; i < source.length; i++) {
        hash ^= source.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(36);
}

// One fingerprint per number the receipt carries (invoice, the
// card approval code, the bank's RRN), each tied to the amount.
// A rescan matches when any one of them does, so one misread
// number doesn't hide a duplicate. Generic approval words
// ("APPRVD") and short numbers don't count.
function receiptFingerprints(parsed, amount) {
    const ref = parsed?.ref || {};
    const cents = Math.round(Number(amount || parsed?.amount || 0) * 100);
    return [["inv", ref.invoice], ["app", ref.approval], ["rrn", ref.rrn]]
        .filter(([, value]) => /\d{4,}/.test(String(value || "")) && !/^0+$/.test(String(value)))
        .map(([kind, value]) => receiptHash(`${kind}|${value}|${cents}`));
}

// The old single fingerprint (invoice + approval), so receipts
// saved before this version are still recognised.
function receiptFingerprint(parsed, amount) {
    const ref = parsed?.ref || {};
    if (!ref.invoice && !ref.approval) return "";
    return receiptHash(`${ref.invoice}|${ref.approval}|${Math.round(Number(amount || parsed.amount || 0) * 100)}`);
}

function findScannedReceipt(parsed, amount) {
    const fps = receiptFingerprints(parsed, amount);
    const legacy = receiptFingerprint(parsed, amount);
    if (!fps.length && !legacy) return null;
    return (readReceiptStore(RECEIPT_SEEN_KEY)[receiptMode()] || []).find(entry =>
        (entry.fps || []).some(fp => fps.includes(fp)) || (legacy && entry.fp === legacy)) || null;
}

function rememberScannedReceipt(parsed, saved) {
    const fps = receiptFingerprints(parsed, saved.amount);
    const fp = receiptFingerprint(parsed, saved.amount);
    if (!fps.length && !fp) return;
    const store = readReceiptStore(RECEIPT_SEEN_KEY);
    const mode = receiptMode();
    const list = (store[mode] || []).filter(entry =>
        !(entry.fps || []).some(old => fps.includes(old)) && !(fp && entry.fp === fp));
    list.unshift({
        fp,
        fps,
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
    writeUserSettingObject(RECEIPT_CARDS_KEY, store);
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
    cleanedUrl: "",
    parsed: null,
    suggestion: null,
    runId: 0,
    saving: false,
    duplicate: false,
    text: ""
};

// The three fields read off the receipt, and the review inputs.
const RECEIPT_READ_FIELDS = { ocrAmount: "amount", ocrMerchant: "merchant", ocrDate: "date" };

document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("openReceiptModal")
        ?.addEventListener("click", openReceiptModal);
    ["receiptImage", "receiptCamera"].forEach(id =>
        document.getElementById(id)?.addEventListener("change", onReceiptPhotoChosen));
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
    setupReceiptViewerGestures();
});

function showReceiptStep(step) {
    ["pick", "read", "paste", "review"].forEach(name => {
        const section = document.getElementById(`receiptStep-${name}`);
        if (section) section.hidden = name !== step;
    });
    const label = document.getElementById("receiptStepLabel");
    if (label) {
        label.textContent = {
            pick: "Step 1 of 2 · Photo",
            read: "Step 1 of 2 · Reading",
            paste: "Step 1 of 2 · Paste text",
            review: "Step 2 of 2 · Check and save"
        }[step];
    }
}

// The same modal reads a receipt photo or a pasted bank text
// (bankText.js): the title and the start-over button follow.
function setReceiptModalTitle(kind) {
    const fromText = kind === "text";
    const title = document.querySelector("#receiptModal .modal-header h2");
    if (title) {
        title.innerHTML = `${icon(fromText ? "clipboard-list" : "camera")} ${fromText ? "Paste a bank text" : "Scan Receipt"}`;
    }
    const again = document.getElementById("receiptStartOver");
    if (again) {
        again.innerHTML = `${icon(fromText ? "clipboard-list" : "camera")} ${fromText ? "Paste another text" : "Retake photo"}`;
    }
}

function receiptStartOver() {
    if (receiptState.fromText && typeof openBankTextFlow === "function") {
        openBankTextFlow();
        return;
    }
    resetReceiptForm();
}

function openReceiptModal() {
    resetReceiptForm();
    document.getElementById("receiptModal")?.classList.add("show");
}

function closeReceiptModal() {
    closeReceiptPhotoViewer();
    document.getElementById("receiptModal")?.classList.remove("show");
    resetReceiptForm();
}

function revokeReceiptUrl(key) {
    if (receiptState[key] && typeof URL !== "undefined" && URL.revokeObjectURL) {
        URL.revokeObjectURL(receiptState[key]);
    }
    receiptState[key] = "";
}

function resetReceiptForm() {
    receiptState.runId += 1;
    receiptState.file = null;
    receiptState.parsed = null;
    receiptState.suggestion = null;
    receiptState.saving = false;
    receiptState.duplicate = false;
    receiptState.fromText = false;
    setReceiptModalTitle("receipt");
    revokeReceiptUrl("previewUrl");
    revokeReceiptUrl("cleanedUrl");

    ["receiptImage", "receiptCamera"].forEach(id => {
        const input = document.getElementById(id);
        if (input) input.value = "";
    });
    ["ocrMerchant", "ocrAmount", "ocrDate"].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = "";
        setReceiptFieldDoubt(id, false);
    });
    showReceiptThumbs("");
    const notice = document.getElementById("receiptNotice");
    if (notice) notice.innerHTML = "";
    setReceiptProgress(0, "Getting the reader ready…");
    setReceiptSaving(false);
    showReceiptStep("pick");
}

// "Take photo" opens the phone's own camera app, at full quality;
// "Upload" opens the gallery or files. On a computer both open
// the file picker.
function chooseReceiptPhoto(source) {
    document.getElementById(source === "camera" ? "receiptCamera" : "receiptImage")?.click();
}

function showReceiptThumbs(url) {
    document.querySelectorAll("#receiptModal .receipt-thumb").forEach(img => {
        if (url) img.src = url;
        else img.removeAttribute("src");
        img.hidden = !url;
    });
    document.querySelectorAll("#receiptModal .receipt-thumb-btn").forEach(button => {
        button.hidden = !url;
    });
}

function onReceiptPhotoChosen(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    revokeReceiptUrl("previewUrl");
    revokeReceiptUrl("cleanedUrl");
    receiptState.file = file;
    receiptState.previewUrl = URL.createObjectURL(file);
    showReceiptThumbs(receiptState.previewUrl);
    readReceipt();
}

function setReceiptProgress(fraction, text) {
    const bar = document.getElementById("receiptProgressBar");
    if (bar) bar.style.width = `${Math.round(Math.max(0, Math.min(1, fraction)) * 100)}%`;
    const label = document.getElementById("receiptProgressText");
    if (label && text) label.textContent = text;
}

// The photo as grey pixels, turned upright as the camera took it,
// and no bigger than the clean-up needs.
async function decodeReceiptPhoto(file) {
    let bitmap;
    try {
        bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch (error) {
        bitmap = await createImageBitmap(file);
    }
    const scale = Math.min(1, RECEIPT_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    if (bitmap.close) bitmap.close();
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return rgbaToGray(pixels.data, canvas.width, canvas.height);
}

function grayToCanvas(img) {
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d");
    ctx.putImageData(new ImageData(grayToRgba(img), img.width, img.height), 0, 0);
    return canvas;
}

// Lets the progress bar draw before a long step on the phone.
const receiptBreath = () => new Promise(resolve => setTimeout(resolve, 30));

// One reader for every scan (it takes a moment to start). It is
// told which reading the progress bar belongs to.
let receiptWorker = null;
let receiptProgressListener = null;

async function getReceiptWorker() {
    if (!receiptWorker) {
        receiptWorker = Tesseract.createWorker("eng", 1, {
            logger: message => receiptProgressListener?.(message)
        }).catch(error => {
            receiptWorker = null;
            throw error;
        });
    }
    return receiptWorker;
}

// The reader's lines, with how sure it was of each line and word.
function receiptLinesFromResult(result) {
    const blocks = result?.data?.blocks;
    if (!Array.isArray(blocks)) return null;
    return blocks.flatMap(block => (block.paragraphs || []).flatMap(p => p.lines || [])).map(line => ({
        text: line.text,
        confidence: line.confidence,
        words: (line.words || []).map(word => ({ text: word.text, confidence: word.confidence }))
    }));
}

// Two readings at most: the first at the size the reader handles
// fastest; a second, closer one only when something was unclear.
const RECEIPT_READINGS = [
    { targetLine: 22, label: "Reading the total, date and store…" },
    { targetLine: 36, label: "Taking a closer look…" }
];

async function readReceipt() {
    const runId = ++receiptState.runId;
    const current = () => runId === receiptState.runId;
    showReceiptStep("read");
    setReceiptProgress(0.04, "Getting the reader ready…");

    let parsed = null;
    try {
        await loadReceiptReader();
        if (!current()) return;
        setReceiptProgress(0.08, "Cropping and straightening the photo…");
        await receiptBreath();
        let gray = null;
        try {
            gray = await decodeReceiptPhoto(receiptState.file);
        } catch (error) {
            console.error("Couldn't open the photo:", error);
        }
        if (!current()) return;

        const worker = await getReceiptWorker();
        await worker.setParameters({ tessedit_pageseg_mode: "3", preserve_interword_spaces: "1" });
        if (!current()) return;

        for (let i = 0; i < RECEIPT_READINGS.length; i++) {
            const reading = RECEIPT_READINGS[i];
            if (i > 0 && !receiptNeedsSecondRead(parsed)) break;
            const start = i === 0 ? 0.15 : 0.6;
            const span = i === 0 ? 0.45 : 0.38;
            setReceiptProgress(start, i === 0 ? "Cropping and straightening the photo…" : reading.label);
            await receiptBreath();

            let image = receiptState.file;
            if (gray) {
                try {
                    const cleaned = cleanReceiptImage(gray, { targetLine: reading.targetLine });
                    image = grayToCanvas(cleaned.image);
                    if (i === 0) rememberCleanedReceipt(image);
                } catch (error) {
                    console.error("Receipt clean-up failed:", error);
                }
            }
            if (!current()) return;

            receiptProgressListener = message => {
                if (!current()) return;
                if (message.status === "recognizing text") {
                    setReceiptProgress(start + 0.05 + message.progress * (span - 0.05), reading.label);
                }
            };
            const result = await worker.recognize(image, {}, { text: true, blocks: true });
            if (!current()) return;
            const lines = receiptLinesFromResult(result);
            const readInput = lines ? { lines } : result?.data?.text || "";
            let reread = parseReceiptText(readInput);
            // GCash, Maya and other wallet screenshots (shareReceipt.js).
            if (typeof applyWalletScreenshot === "function") reread = applyWalletScreenshot(reread, readInput);
            receiptState.text = [receiptState.text, result?.data?.text || ""].filter(Boolean).join("\n");
            parsed = parsed ? mergeReceiptReads(parsed, reread) : reread;
            if (!gray) break;
        }
    } catch (error) {
        console.error("Receipt reading failed:", error);
    } finally {
        receiptProgressListener = null;
    }
    if (!current()) return;
    showReceiptReview(parsed || parseReceiptText(""));
}

// The cleaned-up photo the reader saw, for "As read" in the
// photo viewer.
function rememberCleanedReceipt(canvas) {
    if (!canvas.toBlob) return;
    const runId = receiptState.runId;
    canvas.toBlob(blob => {
        if (!blob || runId !== receiptState.runId) return;
        revokeReceiptUrl("cleanedUrl");
        receiptState.cleanedUrl = URL.createObjectURL(blob);
    }, "image/jpeg", 0.85);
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
    receipt: { text: "", tone: "" },
    history: { text: "Like last time", tone: "" },
    store: { text: "Suggested", tone: "" },
    usual: { text: "Your usual", tone: "" },
    card: { text: "Same card", tone: "" },
    cardType: { text: "Credit card sale", tone: "" },
    text: { text: "From your text", tone: "" },
    check: { text: "Check", tone: "check" },
    choose: { text: "Choose", tone: "check" },
    edited: { text: "", tone: "" }
};

function setReceiptTag(field, source) {
    const tag = document.getElementById(`${field}Tag`);
    if (!tag) return;
    const info = RECEIPT_SOURCE_TAGS[source] || RECEIPT_SOURCE_TAGS.check;
    const last4 = receiptState.parsed?.card?.last4;
    const guess = receiptState.suggestion?.source?.cardGuess;
    // A bank app screenshot names the account it came from
    // ("Security Bank ••9803"), not a card.
    const what = receiptState.parsed?.card?.account ? "Account" : "Card";
    tag.textContent = source === "card" && (guess || last4)
        ? `${what} ••${guess || last4}${guess ? "?" : ""}`
        : (source === "text" && receiptState.parsed?.wallet ? "From screenshot" : info.text);
    const unsure = info.tone || (source === "card" && guess ? "check" : "");
    tag.className = `receipt-tag${unsure ? ` is-${unsure}` : ""}`;
}

// Only the fields that need a second look stand out: a gold
// outline and a "Check" tag. Everything read clearly stays quiet.
function setReceiptFieldDoubt(id, doubtful) {
    const el = document.getElementById(id);
    if (!el || !el.classList) return;
    if (doubtful) el.classList.add("is-doubtful");
    else el.classList.remove("is-doubtful");
    if (doubtful) el.setAttribute?.("aria-invalid", "true");
    else el.removeAttribute?.("aria-invalid");
}

function markReceiptFieldChecked(id) {
    const el = document.getElementById(id);
    const filled = el && String(el.value || "").trim();
    setReceiptTag(id, filled ? "edited" : "check");
    setReceiptFieldDoubt(id, !filled);
}

// Refills the Category list (after a category is added from
// Manage Categories), keeping what was chosen.
function refreshReceiptCategories() {
    const current = document.getElementById("ocrCategory")?.value || "";
    fillReceiptSelect(
        "ocrCategory",
        getReceiptExpenseCategories().map(name => ({ value: name, label: name })),
        current,
        "Choose a category"
    );
}

// A category just added from Manage Categories, picked here.
function pickReceiptCategory(name) {
    refreshReceiptCategories();
    const select = document.getElementById("ocrCategory");
    if (!select) return;
    select.value = name;
    markReceiptFieldChecked("ocrCategory");
}

function showReceiptReview(parsed, { skipped = false } = {}) {
    receiptState.parsed = parsed;
    const suggestion = suggestReceiptDetails(parsed);
    receiptState.suggestion = suggestion;
    const doubt = parsed.doubt || {};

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

    const unsure = {
        ocrAmount: !parsed.amount || !!doubt.amount,
        ocrMerchant: suggestion.merchant ? false : !parsed.merchant || !!doubt.merchant,
        ocrDate: !parsed.date || !!doubt.date
    };
    Object.keys(RECEIPT_READ_FIELDS).forEach(id => {
        setReceiptTag(id, unsure[id] ? "check" : id === "ocrMerchant" && suggestion.merchant ? "history" : "receipt");
        setReceiptFieldDoubt(id, unsure[id]);
    });
    setReceiptTag("ocrCategory", suggestion.source.category || "choose");
    setReceiptFieldDoubt("ocrCategory", !suggestion.categoryName);
    const accountSource = suggestion.source.account || (suggestion.accountId ? "usual" : "choose");
    setReceiptTag("ocrAccount", accountSource);
    setReceiptFieldDoubt("ocrAccount", !suggestion.accountId || !!suggestion.source.cardGuess);
    receiptState.unsure = unsure;

    const summary = document.getElementById("receiptSummary");
    if (summary) summary.textContent = describeReceiptRead(parsed, skipped, unsure, suggestion);

    renderReceiptNotice();
    showReceiptStep("review");
}

function describeReceiptRead(parsed, skipped, unsure = {}, suggestion = {}) {
    if (skipped) return "Enter the details from your receipt.";
    if (parsed.wallet && parsed.moneyIn) {
        return "This looks like money coming in, not a payment. To record it, close this and use Log income.";
    }
    if (parsed.fromText) {
        if (parsed.moneyIn) {
            return "This looks like money coming in, not a payment. To record it, close this and use Log income.";
        }
        if (!parsed.amount && !parsed.merchant) {
            return "We couldn't find an amount or store in that text. Enter them below.";
        }
        const missing = [["amount", !parsed.amount], ["store", !parsed.merchant], ["date", !parsed.date]]
            .filter(([, gone]) => gone).map(([name]) => name);
        return missing.length
            ? `Read from your text. Add the ${missing.join(" and ")}, then save.`
            : (suggestion.categoryName
                ? "Read from your text. Check it, then save."
                : "Read from your text. Choose a category, then save.");
    }
    if (!parsed.readAnything || (!parsed.amount && !parsed.merchant)) {
        return "We couldn't read this receipt. Enter the details below, or retake the photo flat and in good light.";
    }
    const names = { ocrAmount: "amount", ocrMerchant: "store", ocrDate: "date" };
    const toCheck = Object.keys(names).filter(id => unsure[id]).map(id => names[id]);
    if (!toCheck.length) {
        return suggestion.categoryName
            ? "Everything read clearly. Tap the photo to compare, then save."
            : "Everything read clearly. Choose a category, then save.";
    }
    const list = toCheck.length === 1
        ? `the ${toCheck[0]}`
        : `the ${toCheck.slice(0, -1).join(", ")} and ${toCheck[toCheck.length - 1]}`;
    return `Check ${list} against your photo (marked Check). Tap the photo to zoom in.`;
}

// ---------- The full photo, zoomable ----------
//
// Tapping the thumbnail opens the photo full screen, to check the
// amount and date against. Pinch or double-tap to zoom, drag to
// move around. "As read" shows the cleaned-up copy the reader saw.

const receiptViewer = { scale: 1, x: 0, y: 0, source: "original", pointers: new Map(), pinch: null, lastTap: 0 };

function openReceiptPhotoViewer() {
    if (!receiptState.previewUrl) return;
    const viewer = document.getElementById("receiptViewer");
    if (!viewer) return;
    const cleaned = document.getElementById("receiptViewCleaned");
    if (cleaned) cleaned.hidden = !receiptState.cleanedUrl;
    setReceiptViewerSource("original");
    viewer.hidden = false;
    viewer.classList.add("show");
    viewer.querySelector?.(".receipt-viewer-close")?.focus();
    document.addEventListener?.("keydown", onReceiptViewerKey);
}

function closeReceiptPhotoViewer() {
    const viewer = document.getElementById("receiptViewer");
    if (!viewer || viewer.hidden) return;
    viewer.hidden = true;
    viewer.classList.remove("show");
    document.removeEventListener?.("keydown", onReceiptViewerKey);
}

function onReceiptViewerKey(event) {
    if (event.key === "Escape") closeReceiptPhotoViewer();
    else if (event.key === "+" || event.key === "=") zoomReceiptViewer(1.5);
    else if (event.key === "-") zoomReceiptViewer(1 / 1.5);
}

function setReceiptViewerSource(source) {
    const url = source === "cleaned" && receiptState.cleanedUrl ? receiptState.cleanedUrl : receiptState.previewUrl;
    receiptViewer.source = url === receiptState.cleanedUrl ? "cleaned" : "original";
    const img = document.getElementById("receiptViewerImg");
    if (img) img.src = url;
    document.getElementById("receiptViewOriginal")?.classList.toggle("is-on", receiptViewer.source === "original");
    document.getElementById("receiptViewCleaned")?.classList.toggle("is-on", receiptViewer.source === "cleaned");
    resetReceiptViewer();
}

function applyReceiptViewer() {
    const img = document.getElementById("receiptViewerImg");
    if (!img) return;
    img.style.transform = `translate(${receiptViewer.x}px, ${receiptViewer.y}px) scale(${receiptViewer.scale})`;
    document.getElementById("receiptViewerStage")?.classList.toggle("is-zoomed", receiptViewer.scale > 1.01);
}

function resetReceiptViewer() {
    receiptViewer.scale = 1;
    receiptViewer.x = 0;
    receiptViewer.y = 0;
    applyReceiptViewer();
}

// Zooms by `factor` around a point on the stage (its centre when
// none is given), keeping that point under the finger.
function zoomReceiptViewer(factor, cx = 0, cy = 0) {
    const next = Math.max(1, Math.min(6, receiptViewer.scale * factor));
    const ratio = next / receiptViewer.scale;
    receiptViewer.x = cx - (cx - receiptViewer.x) * ratio;
    receiptViewer.y = cy - (cy - receiptViewer.y) * ratio;
    receiptViewer.scale = next;
    if (next === 1) {
        receiptViewer.x = 0;
        receiptViewer.y = 0;
    }
    applyReceiptViewer();
}

function setupReceiptViewerGestures() {
    const stage = document.getElementById("receiptViewerStage");
    if (!stage || !stage.addEventListener) return;
    // A point relative to the stage's centre.
    const point = event => {
        const rect = stage.getBoundingClientRect();
        return { x: event.clientX - rect.left - rect.width / 2, y: event.clientY - rect.top - rect.height / 2 };
    };

    stage.addEventListener("pointerdown", event => {
        stage.setPointerCapture?.(event.pointerId);
        receiptViewer.pointers.set(event.pointerId, point(event));
        if (receiptViewer.pointers.size === 2) {
            const [a, b] = [...receiptViewer.pointers.values()];
            receiptViewer.pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y), scale: receiptViewer.scale };
        } else if (receiptViewer.pointers.size === 1) {
            // Double-tap: zoom in to that spot, or back out.
            const now = Date.now();
            const p = point(event);
            if (now - receiptViewer.lastTap < 300) {
                if (receiptViewer.scale > 1.01) resetReceiptViewer();
                else zoomReceiptViewer(2.5, p.x, p.y);
                receiptViewer.lastTap = 0;
            } else {
                receiptViewer.lastTap = now;
            }
        }
    });

    stage.addEventListener("pointermove", event => {
        if (!receiptViewer.pointers.has(event.pointerId)) return;
        const previous = receiptViewer.pointers.get(event.pointerId);
        const p = point(event);
        receiptViewer.pointers.set(event.pointerId, p);
        if (receiptViewer.pointers.size === 2 && receiptViewer.pinch) {
            const [a, b] = [...receiptViewer.pointers.values()];
            const distance = Math.hypot(a.x - b.x, a.y - b.y);
            const target = receiptViewer.pinch.scale * (distance / Math.max(1, receiptViewer.pinch.distance));
            zoomReceiptViewer(target / receiptViewer.scale, (a.x + b.x) / 2, (a.y + b.y) / 2);
        } else if (receiptViewer.pointers.size === 1 && receiptViewer.scale > 1.01) {
            receiptViewer.x += p.x - previous.x;
            receiptViewer.y += p.y - previous.y;
            applyReceiptViewer();
        }
    });

    const end = event => {
        receiptViewer.pointers.delete(event.pointerId);
        if (receiptViewer.pointers.size < 2) receiptViewer.pinch = null;
    };
    stage.addEventListener("pointerup", end);
    stage.addEventListener("pointercancel", end);

    // Mouse wheel or trackpad pinch on a computer.
    stage.addEventListener("wheel", event => {
        event.preventDefault();
        const p = point(event);
        zoomReceiptViewer(event.deltaY < 0 ? 1.15 : 1 / 1.15, p.x, p.y);
    }, { passive: false });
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
        // Under the field that needs it (formCheck.js).
        if (typeof showFieldError === "function" && document.getElementById(form.field)) showFieldError(form.field, form.error);
        else showStatus(form.error, "warning");
        document.getElementById(form.field)?.focus();
        setReceiptTag(form.field, "check");
        return;
    }

    if (typeof saveActivityInstantly === "function") {
        rememberReceiptCard(receiptState.parsed?.card?.last4, form.payload.account);
        if (receiptState.parsed) {
            rememberStore(receiptState.parsed.merchant, form.payload);
            rememberScannedReceipt(receiptState.parsed, form.payload);
        }
        closeReceiptModal();
        return saveActivityInstantly(form.payload, {
            successText: `Expense saved: ${formatCurrency(Number(form.payload.amount))} · ${form.payload.details}`
        });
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
