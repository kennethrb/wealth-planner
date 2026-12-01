/**
 * ============================================================
 * STATEMENT IMPORT: catch what you forgot to type
 * ============================================================
 *
 * Upload the PDF or CSV statement from your bank, credit card
 * (BDO, BPI, Metrobank...) or e-wallet history (GCash, Maya).
 * The app reads it on the phone, compares every line with the
 * activity already recorded for that account, and puts only the
 * ones it can't find in a "to check" list. You add each one with
 * one tap, or skip it.
 *
 * No bank login and nothing sent anywhere: the file is read in
 * the browser like a receipt photo, and only the items you add
 * are saved (with the same addTransaction call as any expense).
 * The to-check list lives on this device (localStorage
 * wpStatementInbox, per data mode), like the receipt memory.
 *
 * Reading a PDF uses pdf.js, which ships with the app
 * (vendor/pdfjs/) so nothing is loaded from another site. It is
 * loaded the first time a PDF is opened, so it never slows down
 * opening the app, and sw.js keeps it on the phone for offline use.
 *
 * On Android a statement can also be shared to the app (Share →
 * Wealth Planner from email or Files): shareReceipt.js opens it
 * here with startStatementFromFile.
 *
 * ============================================================
 */

// pdf.js 3.11.174, bundled with the app. sw.js keeps these on
// the phone too (must match its list).
const STATEMENT_PDF_URL = "vendor/pdfjs/pdf.min.js";
const STATEMENT_PDF_WORKER_URL = "vendor/pdfjs/pdf.worker.min.js";
const STATEMENT_INBOX_KEY = "wpStatementInbox";

// A card statement lists the posting date, a few days after you
// paid; e-wallets list the same day.
const STATEMENT_MATCH_DAYS = 4;

const STATEMENT_MONTHS = {
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
    jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12
};

// Lines that are totals and balances, not things you bought.
const STATEMENT_SUMMARY_LINE =
    /\b(previous|prior|beginning|opening|ending|closing|outstanding|running|available|statement)\s+balance\b|\bbalance\s+(brought|carried)\s+forward\b|\btotal\b|\bsub-?total\b|\bminimum\s+(amount|payment)\b|\bpayment\s+due\b|\bcredit\s+limit\b|\bamount\s+due\b/i;

// A payment to the card itself. It's a move from the account you
// paid with, so it's left out of the to-check list.
const STATEMENT_CARD_PAYMENT =
    /\bpayment\b[^a-z]*(thank\s*you|received)|\bthank\s*you\s+for\s+your\s+payment|\b(online|auto|bills?)\s*-?\s*(debit\s+)?payment\b|\bpayment\s*-\s*(online|bank|branch)|\bpymt\b|\bpayment\s*$/i;

// ---------- Small helpers ----------

function statementPad(n) {
    return String(n).padStart(2, "0");
}

function statementIso(year, month, day) {
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return "";
    return `${year}-${statementPad(month)}-${statementPad(day)}`;
}

function statementYear(year) {
    const n = Number(year);
    return n < 100 ? 2000 + n : n;
}

// A date with no year ("11/24", "Nov 24") is the latest one on or
// before the statement's own date.
function statementPick(month, day, refDate) {
    const ref = refDate || new Date();
    let iso = statementIso(ref.getFullYear(), month, day);
    if (!iso) return "";
    const end = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() + 1);
    if (new Date(ref.getFullYear(), month - 1, day) > end) iso = statementIso(ref.getFullYear() - 1, month, day);
    return iso;
}

const STATEMENT_DATE_PATTERNS = [
    // 2026-11-24, 2026/11/24 (with an optional time after it)
    { re: /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/, read: m => statementIso(Number(m[1]), Number(m[2]), Number(m[3])) },
    // 11/24/2026, 11-24-26
    { re: /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?!\d)/, read: m => statementIso(statementYear(m[3]), Number(m[1]), Number(m[2])) },
    // Nov 24, 2026 · November 24 2026
    { re: /^([a-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})(?!\d)/i, read: m => STATEMENT_MONTHS[m[1].slice(0, 3).toLowerCase()] ? statementIso(Number(m[3]), STATEMENT_MONTHS[m[1].slice(0, 3).toLowerCase()], Number(m[2])) : "" },
    // 24 Nov 2026 · 24-Nov-26
    { re: /^(\d{1,2})[\s-]([a-z]{3,9})\.?[\s-](\d{2,4})(?!\d)/i, read: m => STATEMENT_MONTHS[m[2].slice(0, 3).toLowerCase()] ? statementIso(statementYear(m[3]), STATEMENT_MONTHS[m[2].slice(0, 3).toLowerCase()], Number(m[1])) : "" },
    // 11/24 (no year)
    { re: /^(\d{1,2})\/(\d{1,2})(?![\d/])/, read: (m, ref) => statementPick(Number(m[1]), Number(m[2]), ref) },
    // Nov 24 (no year)
    { re: /^([a-z]{3,9})\.?\s+(\d{1,2})(?!\d)/i, read: (m, ref) => STATEMENT_MONTHS[m[1].slice(0, 3).toLowerCase()] ? statementPick(STATEMENT_MONTHS[m[1].slice(0, 3).toLowerCase()], Number(m[2]), ref) : "" },
    // 24 Nov (no year)
    { re: /^(\d{1,2})[\s-]([a-z]{3,9})\b/i, read: (m, ref) => STATEMENT_MONTHS[m[2].slice(0, 3).toLowerCase()] ? statementPick(STATEMENT_MONTHS[m[2].slice(0, 3).toLowerCase()], Number(m[1]), ref) : "" }
];

// Reads a date at the start of the text. Returns { date, length }.
function readStatementDateAt(text, refDate) {
    const s = String(text || "");
    for (const pattern of STATEMENT_DATE_PATTERNS) {
        const m = s.match(pattern.re);
        if (!m) continue;
        const date = pattern.read(m, refDate);
        if (date) return { date, length: m[0].length };
    }
    return { date: "", length: 0 };
}

// "1,250.00" · "-1,250.00" · "(1,250.00)" · "1,250.00 CR" · "1,250.00-"
const STATEMENT_AMOUNT = /(?:PHP|Php|₱|P)?\s?(\(?-?\s?(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}\)?)(\s?(?:CR|DR)\b|-(?!\d))?/g;

function readStatementAmount(raw) {
    const s = String(raw == null ? "" : raw).trim();
    if (!s) return null;
    const m = s.match(/^(?:PHP|Php|₱|P)?\s*(\(?)\s*([-+]?)\s*(?:PHP|Php|₱|P)?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)\s*(\)?)\s*(CR|DR|-)?$/i);
    if (!m) return null;
    const value = Number(m[3].replace(/,/g, ""));
    if (!isFinite(value)) return null;
    const negative = m[1] === "(" || m[2] === "-" || m[5] === "-";
    const credit = /cr/i.test(m[5] || "");
    return { value: Math.round(value * 100) / 100, negative, credit };
}

// The statement's own date ("Statement Date: November 28, 2026"),
// used as "today" for dates with no year.
function findStatementDate(text, today = new Date()) {
    const s = String(text || "").replace(/\s+/g, " ");
    const m = s.match(/statement\s+(?:date|period|cut-?\s?off)\b[^0-9a-z]*(?:[a-z]+\s+\d{1,2},?\s+\d{4}\s*(?:-|to)\s*)?([0-9a-z][0-9a-z ,/.-]{4,20})/i);
    if (m) {
        const read = readStatementDateAt(m[1].trim(), today);
        if (read.date) return new Date(read.date + "T00:00:00");
    }
    return today;
}

function statementLooksLikeCard(text) {
    return /\bcredit\s+card\b|\bminimum\s+(amount|payment)\s+due\b|\bcard\s+(number|no\.?)\b|\bstatement\s+of\s+account\b|\bcredit\s+limit\b/i.test(String(text || ""));
}

// Long numbers are reference numbers, not part of the shop name.
function tidyStatementDetails(raw) {
    let s = String(raw || "")
        .replace(/\b\d{8,}\b/g, " ")
        // Card codes after a shop name: "GRAB* A-8KX2LQ", "SPOTIFY P0F2A8".
        .replace(/\*/g, " ")
        .replace(/(^|\s)(?=(?:[A-Z-]*\d){2})(?=[0-9-]*[A-Z])[A-Z0-9-]{5,}(?=\s|$)/g, " ")
        .replace(/\bref(?:erence)?\.?\s*(no\.?|#)?\s*:?\s*[A-Z0-9-]{6,}/gi, " ")
        .replace(/\s{2,}/g, " ")
        .replace(/^[\s\-–·:|]+|[\s\-–·:|]+$/g, "")
        .trim();
    if (typeof tidyBankTextName === "function") s = tidyBankTextName(s);
    if (s.length > 48) s = s.slice(0, 48).trim();
    return s;
}

// ---------- Reading lines (PDF text or pasted text) ----------

// Column words in a statement's header row, and where they sit
// (x on the page), so an amount under "Credit" is money in and
// the one under "Balance" is skipped.
const STATEMENT_COLUMN_WORDS = [
    { key: "balance", re: /^(running\s+)?balance$/i },
    { key: "out", re: /^(debit|debits|withdrawals?|money\s+out|charges?|payments?\s+made|dr)$/i },
    { key: "in", re: /^(credit|credits|deposits?|money\s+in|cr)$/i },
    { key: "amount", re: /^(amount|amount\s*\(php\)|php\s+amount|transaction\s+amount)$/i }
];

function findStatementColumns(line) {
    const cells = line.cells || [];
    if (!cells.length) return null;
    const columns = [];
    cells.forEach(cell => {
        const word = String(cell.str || "").trim();
        const hit = STATEMENT_COLUMN_WORDS.find(column => column.re.test(word));
        if (hit) columns.push({ key: hit.key, x: cell.x + (cell.w || 0) });
    });
    // A header has an amount-like column and a date column.
    if (!columns.length || !/\bdate\b/i.test(line.text)) return null;
    return columns;
}

// lines: [{ text, cells?: [{ str, x, w }] }] in page order.
// Returns { rows, refDate, isCard }.
function parseStatementLines(lines, { today = new Date(), isCard = null } = {}) {
    const all = (lines || []).map(line => typeof line === "string" ? { text: line } : line);
    const fullText = all.map(line => line.text).join("\n");
    const refDate = findStatementDate(fullText, today);
    const card = isCard === null ? statementLooksLikeCard(fullText) : isCard;
    let columns = null;
    let headerHasBalance = /\bbalance\b/i.test(fullText.split("\n").find(l => /\bdate\b/i.test(l) && /\b(amount|debit|credit|balance)\b/i.test(l)) || "");
    const rows = [];

    all.forEach(line => {
        const text = String(line.text || "").replace(/\s+/g, " ").trim();
        if (!text) return;
        const header = findStatementColumns(line);
        if (header) {
            columns = header;
            headerHasBalance = header.some(c => c.key === "balance");
            return;
        }
        const first = readStatementDateAt(text, refDate);
        if (!first.date) return;
        let rest = text.slice(first.length).trim();
        // A second date (posting date) right after the first.
        const second = readStatementDateAt(rest, refDate);
        if (second.date) rest = rest.slice(second.length).trim();
        // A time ("10:15 PM") after the date.
        rest = rest.replace(/^\d{1,2}:\d{2}(?::\d{2})?\s*(?:[AP]M)?\s*/i, "");

        const amounts = [];
        let m;
        STATEMENT_AMOUNT.lastIndex = 0;
        while ((m = STATEMENT_AMOUNT.exec(rest)) !== null) {
            const read = readStatementAmount(m[1] + (m[2] || ""));
            if (read && read.value > 0) amounts.push({ ...read, index: m.index, end: m.index + m[0].length, raw: m[0] });
        }
        if (!amounts.length) return;

        const details = tidyStatementDetails(rest.slice(0, amounts[0].index));
        if (!details || STATEMENT_SUMMARY_LINE.test(details)) return;

        // Which amount is the transaction, and which way it went.
        let pick = amounts[0];
        let direction = "";
        if (columns && line.cells) {
            const placed = amounts.map(amount => {
                const cell = line.cells.find(c => String(c.str).includes(amount.raw.trim().replace(/^(PHP|Php|₱|P)\s?/, "").split(/\s/)[0]));
                const x = cell ? cell.x + (cell.w || 0) : null;
                let best = null;
                if (x !== null) {
                    columns.forEach(column => {
                        const gap = Math.abs(column.x - x);
                        if (!best || gap < best.gap) best = { gap, key: column.key };
                    });
                }
                return { amount, key: best ? best.key : "" };
            }).filter(entry => entry.key !== "balance");
            if (placed.length) {
                pick = placed[0].amount;
                if (placed[0].key === "in") direction = "in";
                if (placed[0].key === "out") direction = "out";
            }
        } else if (amounts.length > 1 && headerHasBalance) {
            // Last number is the running balance.
            pick = amounts[amounts.length - 2];
        }
        if (!direction) {
            if (pick.credit) direction = "in";
            else if (card) direction = pick.negative ? "in" : "out";
            else direction = pick.negative ? "out" : (typeof BANK_TEXT_MONEY_IN !== "undefined" && BANK_TEXT_MONEY_IN.test(details)) || /\b(cash[- ]?in|received|interest\s+earned|deposit)\b/i.test(details) ? "in" : "out";
        }
        rows.push({ date: first.date, details, amount: pick.value, direction });
    });
    return { rows, refDate, isCard: card };
}

// ---------- Reading a CSV ----------

function splitStatementCsvLine(line, sep) {
    const cells = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (quoted) {
            if (ch === '"' && line[i + 1] === '"') { cell += '"'; i++; }
            else if (ch === '"') quoted = false;
            else cell += ch;
        } else if (ch === '"') quoted = true;
        else if (ch === sep) { cells.push(cell.trim()); cell = ""; }
        else cell += ch;
    }
    cells.push(cell.trim());
    return cells;
}

const STATEMENT_CSV_COLUMNS = {
    date: /^(transaction\s+date|trans\.?\s+date|txn\s+date|date(\s*(and|&)\s*time)?|date\/time|value\s+date|posting\s+date|post\s+date)$/i,
    details: /^(description|details|transaction\s+details|particulars|merchant(\s+name)?|narrative|remarks|payee|transaction|transaction\s+description)$/i,
    amount: /^(amount|amount\s*\(php\)|php\s+amount|transaction\s+amount|amt)$/i,
    out: /^(debit|debits|debit\s+amount|withdrawal|withdrawals|money\s+out|outflow|charges?)$/i,
    in: /^(credit|credits|credit\s+amount|deposit|deposits|money\s+in|inflow)$/i,
    kind: /^(type|transaction\s+type|dr\/cr|debit\/credit)$/i
};

function parseStatementCsv(text, { today = new Date(), isCard = null } = {}) {
    const raw = String(text || "").replace(/^﻿/, "");
    const lines = raw.split(/\r?\n/).filter(line => line.trim());
    if (!lines.length) return { rows: [], refDate: today, isCard: !!isCard };
    const sep = (lines.slice(0, 10).join("").match(/;/g) || []).length > (lines.slice(0, 10).join("").match(/,/g) || []).length ? ";" : ",";
    const table = lines.map(line => splitStatementCsvLine(line, sep));

    let headerIndex = -1;
    let col = {};
    for (let i = 0; i < Math.min(table.length, 30); i++) {
        const found = {};
        table[i].forEach((cell, index) => {
            Object.entries(STATEMENT_CSV_COLUMNS).forEach(([key, re]) => {
                // The first date column (transaction date) wins
                // over a later posting date.
                if (found[key] === undefined && re.test(cell.trim())) found[key] = index;
            });
        });
        if (found.date !== undefined && (found.amount !== undefined || found.out !== undefined || found.in !== undefined)) {
            headerIndex = i;
            col = found;
            break;
        }
    }

    const card = isCard === null ? statementLooksLikeCard(raw) : isCard;
    // No header row: read each row as a line of text.
    if (headerIndex < 0) return parseStatementLines(table.map(cells => cells.join(" ")), { today, isCard: card });

    const refDate = findStatementDate(raw, today);
    const body = table.slice(headerIndex + 1);
    const amountValues = col.amount !== undefined ? body.map(r => readStatementAmount(r[col.amount])).filter(Boolean) : [];
    const signed = amountValues.some(a => a.negative) && amountValues.some(a => !a.negative);
    const rows = [];
    body.forEach(cells => {
        const date = readStatementDateAt(cells[col.date] || "", refDate).date;
        if (!date) return;
        let details = col.details !== undefined ? cells[col.details] : cells.filter((c, i) => i !== col.date && !readStatementAmount(c)).join(" ");
        details = tidyStatementDetails(details);
        if (!details || STATEMENT_SUMMARY_LINE.test(details)) return;
        const kind = col.kind !== undefined ? String(cells[col.kind] || "") : "";
        let amount = null;
        let direction = "";
        const out = col.out !== undefined ? readStatementAmount(cells[col.out]) : null;
        const inn = col.in !== undefined ? readStatementAmount(cells[col.in]) : null;
        if (out && out.value > 0) { amount = out; direction = "out"; }
        else if (inn && inn.value > 0) { amount = inn; direction = "in"; }
        else if (col.amount !== undefined) {
            amount = readStatementAmount(cells[col.amount]);
            if (!amount || !(amount.value > 0)) return;
            if (amount.credit || /^(cr|credit|cash[- ]?in|received|deposit|refund)/i.test(kind)) direction = "in";
            else if (/^(dr|debit|payment|sent|cash[- ]?out|purchase|withdraw)/i.test(kind)) direction = "out";
            else if (card) direction = amount.negative ? "in" : "out";
            else if (signed) direction = amount.negative ? "out" : "in";
            else direction = /\b(received|cash[- ]?in|deposit|refund|interest\s+earned)\b/i.test(details) ? "in" : "out";
        }
        if (!amount || !(amount.value > 0)) return;
        rows.push({ date, details, amount: amount.value, direction });
    });
    return { rows, refDate, isCard: card };
}

// ---------- Which bank, which account ----------

function detectStatementSource(text) {
    const head = String(text || "").slice(0, 3000);
    return typeof readBankTextSource === "function" ? (readBankTextSource(head)?.name || "") : "";
}

function findStatementAccount(sourceName, isCard) {
    if (!sourceName) return "";
    const name = sourceName.toLowerCase();
    const accounts = (appData.accounts || []).filter(a =>
        a.active !== false && String(a.accountName || a.name || "").toLowerCase().includes(name));
    if (!accounts.length) return "";
    const pick = typeof isCardAccount === "function"
        ? accounts.find(a => !!isCardAccount(a) === !!isCard)
        : null;
    return (pick || accounts[0]).accountId;
}

// ---------- Comparing with what's recorded ----------

function statementDayGap(isoA, txDate) {
    const a = new Date(isoA + "T00:00:00").getTime();
    const parsed = typeof parseTransactionDate === "function" ? parseTransactionDate(txDate) : null;
    if (!parsed) return Infinity;
    const b = new Date(parsed.year, parsed.monthIndex, parsed.day).getTime();
    return Math.round(Math.abs(a - b) / 86400000);
}

function statementTxAmount(tx) {
    return Math.round(Number(tx.Amount || tx.amount || 0) * 100) / 100;
}

function statementWords(text) {
    return String(text || "").toLowerCase().split(/[^a-z0-9]+/).filter(word => word.length >= 4);
}

// Returns { toCheck, recorded, cardPayments, beforeStart }.
// A line counts as recorded when the same amount is on that
// account (as from- or to-account) within a few days, or on any
// account within a day with a matching word in the name. Each
// recorded activity matches one line only.
function compareStatementRows(rows, accountId, transactions = appData.transactions || [], { isCard = false } = {}) {
    const onAccount = tx => (tx.accountId || tx["Account ID"]) === accountId ||
        (tx.transferToAccountId || tx["Transfer To Account ID"]) === accountId;
    const used = new Set();
    const accountTx = transactions.filter(onAccount);
    const firstTime = accountTx.reduce((min, tx) => {
        const parsed = parseTransactionDate(tx.Date || tx.date);
        if (!parsed) return min;
        const time = new Date(parsed.year, parsed.monthIndex, parsed.day).getTime();
        return Math.min(min, time);
    }, Infinity);

    const result = { toCheck: [], recorded: 0, cardPayments: 0, beforeStart: 0 };
    rows.forEach(row => {
        const amount = Math.round(row.amount * 100) / 100;
        const find = (list, days, needName) => list.find(tx => {
            if (used.has(tx)) return false;
            if (Math.abs(statementTxAmount(tx) - amount) > 0.01) return false;
            if (statementDayGap(row.date, tx.Date || tx.date) > days) return false;
            if (!needName) return true;
            const words = statementWords(tx.Details || tx.details);
            return statementWords(row.details).some(word => words.includes(word));
        });
        const match = find(accountTx, STATEMENT_MATCH_DAYS, false) || find(transactions, 1, true);
        if (match) {
            used.add(match);
            result.recorded += 1;
            return;
        }
        if (isCard && row.direction === "in" && STATEMENT_CARD_PAYMENT.test(row.details)) {
            result.cardPayments += 1;
            return;
        }
        if (isFinite(firstTime) && new Date(row.date + "T00:00:00").getTime() < firstTime) {
            // Before this account's first activity in the app: it's
            // already in the starting balance.
            result.beforeStart += 1;
            return;
        }
        result.toCheck.push(row);
    });
    return result;
}

// ---------- Category for a new item ----------

function getStatementIncomeCategories() {
    return [...new Set((appData.categories || [])
        .filter(category => String(category.budgetType) === "Income")
        .map(category => category.categoryName)
        .filter(Boolean))];
}

// Well-known PH shops and billers, and words that name the
// category you'd file them under (matched against your own
// category names, so nothing new is made up).
const STATEMENT_CATEGORY_HINTS = [
    [/\b(shopee|lazada|zalora|temu|shein|uniqlo|h&m|decathlon|sm store|amazon)\b/i, /shopping/i],
    [/\b(grab|angkas|joyride|move\s?it|uber|taxi)\b/i, /grab|ride|transport|commute/i],
    [/\b(petron|shell|caltex|seaoil|phoenix|cleanfuel)\b/i, /fuel|gas/i],
    [/\b(nlex|slex|skyway|cavitex|tplex|autosweep|easytrip|parking)\b/i, /toll|parking/i],
    [/\b(mercury|watsons|southstar|rose pharmacy|the generics|hospital|clinic|medical|dental)\b/i, /health|pharm|medical/i],
    [/\b(sm supermarket|savemore|puregold|landers|s&r|robinsons|walter mart|waltermart|rustan|metro mart|alfamart|7-eleven|ministop)\b/i, /grocer/i],
    [/\b(starbucks|coffee|cafe|tim hortons|bo's)\b/i, /coffee/i],
    [/\b(foodpanda|grabfood|food delivery)\b/i, /delivery/i],
    [/\b(jollibee|mcdo|mcdonald|kfc|chowking|mang inasal|greenwich|restaurant|resto|grill|ramen|pizza|bistro|kitchen)\b/i, /dining|restaurant|food/i],
    [/\b(meralco|electric)\b/i, /electric/i],
    [/\b(maynilad|manila water|water)\b/i, /water|utilit/i],
    [/\b(pldt|converge|sky\s?broadband|internet|fiber)\b/i, /internet/i],
    [/\b(globe|smart|dito|tm|tnt|load)\b/i, /mobile|phone|load/i],
    [/\b(netflix|spotify|disney|youtube|apple\.com|google|hbo|viu|icloud|chatgpt|openai)\b/i, /subscri/i],
    [/\b(cinema|steam|playstation|nintendo|xbox)\b/i, /entertain/i]
];

function suggestStatementCategory(row) {
    if (row.direction === "in") {
        const income = getStatementIncomeCategories();
        const hit = income.find(name => /refund|other|misc/i.test(name));
        return hit || "";
    }
    const categories = typeof getReceiptExpenseCategories === "function" ? getReceiptExpenseCategories() : [];
    let suggestion = "";
    try {
        suggestion = (typeof suggestQuickEntryFor === "function" ? suggestQuickEntryFor(row.details) : {}).category || "";
    } catch (error) { suggestion = ""; }
    if (suggestion && categories.includes(suggestion)) return suggestion;
    // A shop you paid before under the same first word ("GRAB*
    // A-84KX" and "Grab").
    const first = statementWords(row.details)[0];
    if (first) {
        const past = (appData.transactions || []).find(tx =>
            (tx.budgetType || tx["Budget Type"]) === "Expense" && statementWords(tx.Details || tx.details)[0] === first);
        const name = past ? String(past.budgetPosition || past["Budget Position"] || "") : "";
        if (name && categories.includes(name)) return name;
    }
    const hint = STATEMENT_CATEGORY_HINTS.find(([shop]) => shop.test(row.details));
    if (hint) {
        const name = categories.find(category => hint[1].test(category));
        if (name) return name;
    }
    if (/\b(finance|interest|late|annual|service)\s+(charge|fee)s?\b|\bfee\b/i.test(row.details)) {
        const fee = categories.find(name => /fee|bank|charge|interest/i.test(name));
        if (fee) return fee;
    }
    return "";
}

// ---------- The to-check list (on this device) ----------

function statementMode() {
    return typeof appMode !== "undefined" ? appMode : "PERSONAL";
}

function readStatementInboxStore() {
    try {
        return JSON.parse(localStorage.getItem(STATEMENT_INBOX_KEY) || "{}") || {};
    } catch (error) {
        return {};
    }
}

function getStatementInbox() {
    const inbox = readStatementInboxStore()[statementMode()] || {};
    return { items: inbox.items || [], imports: inbox.imports || [] };
}

function saveStatementInbox(inbox) {
    const store = readStatementInboxStore();
    store[statementMode()] = inbox;
    try {
        localStorage.setItem(STATEMENT_INBOX_KEY, JSON.stringify(store));
    } catch (error) {
        // Storage full or blocked: the list lasts until reload.
    }
}

function statementItemId(accountId, row) {
    const source = `${accountId}|${row.date}|${row.amount.toFixed(2)}|${row.direction}|${String(row.details).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()}`;
    if (typeof receiptHash === "function") return "st_" + receiptHash(source);
    let hash = 0;
    for (let i = 0; i < source.length; i++) hash = (hash * 31 + source.charCodeAt(i)) >>> 0;
    return "st_" + hash.toString(36);
}

// Adds new to-check items; an item already in the list (to
// check, added or skipped) isn't added twice when the same
// statement is imported again.
function addStatementItems({ rows, accountId, sourceName, importedAt = new Date().toISOString() }) {
    const inbox = getStatementInbox();
    const known = new Set(inbox.items.map(item => item.id));
    const importId = "imp_" + Date.now().toString(36);
    let added = 0;
    rows.forEach(row => {
        const id = statementItemId(accountId, row);
        if (known.has(id)) return;
        known.add(id);
        added += 1;
        inbox.items.push({
            id,
            importId,
            date: row.date,
            details: row.details,
            amount: row.amount,
            kind: row.direction === "in" ? "Income" : "Expense",
            accountId,
            sourceName,
            category: suggestStatementCategory(row),
            status: "todo"
        });
    });
    inbox.imports.push({ id: importId, accountId, sourceName, importedAt, added });
    inbox.imports = inbox.imports.slice(-12);
    saveStatementInbox(inbox);
    return added;
}

function getStatementTodo() {
    return getStatementInbox().items
        .filter(item => item.status === "todo")
        .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

function setStatementItem(id, changes) {
    const inbox = getStatementInbox();
    const item = inbox.items.find(entry => entry.id === id);
    if (!item) return null;
    Object.assign(item, changes);
    saveStatementInbox(inbox);
    return item;
}

function getStatementAccountName(accountId) {
    const account = (appData.accounts || []).find(a => a.accountId === accountId);
    return account ? (account.accountName || account.name || "account") : "account";
}

// "BDO statement" or "BDO Visa Platinum statement".
function getStatementInboxLabel(items) {
    const sources = [...new Set(items.map(item => item.sourceName || getStatementAccountName(item.accountId)))];
    return sources.length === 1 ? `your ${sources[0]} statement` : "your statements";
}

function formatStatementShortDate(iso) {
    const date = new Date(String(iso).slice(0, 10) + "T00:00:00");
    if (isNaN(date.getTime())) return "";
    return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

// ---------- Activity: the "to check" card ----------

function renderStatementInboxCard() {
    const box = document.getElementById("statementInbox");
    if (!box) return;
    const todo = getStatementTodo();
    if (!todo.length) {
        box.innerHTML = "";
        return;
    }
    const inbox = getStatementInbox();
    const lastImport = inbox.imports[inbox.imports.length - 1];
    const when = lastImport ? formatStatementShortDate(lastImport.importedAt) : "";
    box.innerHTML = `<button type="button" class="statement-inbox-card" onclick="openStatementInbox()">
        <span class="statement-inbox-icon">${icon("inbox")}</span>
        <span class="statement-inbox-text">
            <strong>${todo.length} to check from ${escapeHtml(getStatementInboxLabel(todo))}</strong>
            <span>${when ? `Imported ${escapeHtml(when)}. ` : ""}One tap each to confirm.</span>
        </span>
        ${icon("chevron-right", "statement-inbox-chevron")}
    </button>`;
}

// ---------- Import sheet ----------

let statementImport = null;

function openStatementImport() {
    if (typeof closeActivityMethodModal === "function") closeActivityMethodModal();
    if (typeof closeQuickEntry === "function") closeQuickEntry();
    statementImport = { file: null, parsed: null, accountId: "", sourceName: "", needsPassword: false, reading: false, error: "" };
    renderStatementImport();
}

function renderStatementImportAccountOptions(selected) {
    const accounts = typeof getReceiptAccounts === "function" ? getReceiptAccounts() : (appData.accounts || []);
    return `${selected ? "" : `<option value="" selected disabled>Choose the account</option>`}` +
        accounts.map(a => `<option value="${escapeHtml(a.accountId)}"${a.accountId === selected ? " selected" : ""}>${escapeHtml(a.accountName || a.name || a.accountId)}</option>`).join("");
}

function renderStatementImport() {
    const state = statementImport || {};
    const parsed = state.parsed;
    const range = parsed && parsed.rows.length
        ? `${formatStatementShortDate(parsed.rows.reduce((min, r) => r.date < min ? r.date : min, parsed.rows[0].date))} to ${formatStatementShortDate(parsed.rows.reduce((max, r) => r.date > max ? r.date : max, parsed.rows[0].date))}`
        : "";
    const fileBlock = parsed ? `
        <div class="statement-file is-read">
            <span class="statement-file-icon">${icon("file-text")}</span>
            <span class="statement-file-text">
                <strong>${escapeHtml(state.file?.name || "Statement")}</strong>
                <span>${parsed.rows.length} ${parsed.rows.length === 1 ? "item" : "items"}${range ? `, ${escapeHtml(range)}` : ""}${state.sourceName ? ` · ${escapeHtml(state.sourceName)}` : ""}</span>
            </span>
            <button type="button" class="btn-secondary statement-file-change" onclick="document.getElementById('statementFileInput').click()">Change</button>
        </div>` : `
        <button type="button" class="statement-drop" onclick="document.getElementById('statementFileInput').click()"${state.reading ? " disabled" : ""}>
            ${icon(state.reading ? "loader-circle" : "file-text", state.reading ? "spin" : "")}
            <strong>${state.reading ? "Reading your statement…" : state.needsPassword && state.file ? escapeHtml(state.file.name) : "Choose PDF or CSV"}</strong>
            <span>BDO, BPI, Metrobank and other cards and banks, GCash, Maya</span>
        </button>`;

    const password = state.needsPassword ? `
        <div class="form-group statement-password">
            <label for="statementPassword">This PDF has a password</label>
            <input type="password" id="statementPassword" autocomplete="off" placeholder="The password from your bank's email">
            <p class="form-help">Often your birthday or the last digits of your card. It's only used on this phone.</p>
            <button type="button" class="btn-primary" onclick="retryStatementPassword()">Open it</button>
        </div>` : "";

    const error = state.error ? `<p class="statement-error" role="alert">${escapeHtml(state.error)}</p>` : "";

    const account = parsed ? `
        <div class="form-group">
            <label for="statementAccount">Which account is this statement for?</label>
            <select id="statementAccount" onchange="statementImport.accountId = this.value">${renderStatementImportAccountOptions(state.accountId)}</select>
        </div>
        <button type="button" class="btn-primary statement-find" onclick="findStatementMissed()">${icon("search")} Find what's missing</button>` : "";

    openDetailSheet("Import a statement", `
        <p class="statement-intro">Upload the statement from your bank, card or e-wallet. We compare it with your activity and list only what's missing.</p>
        <input type="file" id="statementFileInput" accept=".pdf,.csv,.txt,application/pdf,text/csv,text/plain" hidden onchange="readStatementFile(this.files && this.files[0])">
        ${fileBlock}
        ${password}
        ${error}
        ${account}
        ${parsed || state.reading || state.needsPassword || !isStatementShareDevice() ? "" : `
        <p class="receipt-share-tip statement-share-tip">${icon("share-2")}<span>Statement in your email or Files app? Tap Share on it and choose Wealth Planner. It opens here, ready to read.</span></p>`}
        <p class="statement-privacy">${icon("lock")} Read on this phone only. Nothing is uploaded, and we never ask for your bank password.</p>`);
}

function loadStatementPdfReader() {
    if (typeof pdfjsLib !== "undefined") return Promise.resolve(pdfjsLib);
    if (!loadStatementPdfReader.loading) {
        loadStatementPdfReader.loading = new Promise((resolve, reject) => {
            const script = document.createElement("script");
            script.src = STATEMENT_PDF_URL;
            script.async = true;
            script.onload = () => {
                try { pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(STATEMENT_PDF_WORKER_URL, document.baseURI).href; } catch (error) { /* main-thread fallback */ }
                resolve(pdfjsLib);
            };
            script.onerror = () => {
                loadStatementPdfReader.loading = null;
                reject(new Error("Couldn't load the PDF reader"));
            };
            document.head.appendChild(script);
        });
    }
    return loadStatementPdfReader.loading;
}

// PDF text comes as pieces with a position; pieces on the same
// height make one line, left to right.
async function readStatementPdfLines(data, password) {
    const lib = await loadStatementPdfReader();
    const doc = await lib.getDocument({ data, password: password || undefined }).promise;
    const lines = [];
    for (let p = 1; p <= Math.min(doc.numPages, 30); p++) {
        const page = await doc.getPage(p);
        const content = await page.getTextContent();
        const rows = [];
        content.items.forEach(item => {
            const str = String(item.str || "");
            if (!str.trim()) return;
            const x = item.transform[4];
            const y = item.transform[5];
            let row = rows.find(r => Math.abs(r.y - y) < 3);
            if (!row) {
                row = { y, cells: [] };
                rows.push(row);
            }
            row.cells.push({ str, x, w: item.width || 0 });
        });
        rows.sort((a, b) => b.y - a.y).forEach(row => {
            row.cells.sort((a, b) => a.x - b.x);
            lines.push({ text: row.cells.map(c => c.str).join(" "), cells: row.cells });
        });
    }
    return lines;
}

async function readStatementFile(file, password = "") {
    if (!file || !statementImport) return;
    statementImport.file = file;
    statementImport.reading = true;
    statementImport.error = "";
    statementImport.parsed = null;
    renderStatementImport();
    try {
        const isPdf = /\.pdf$/i.test(file.name || "") || file.type === "application/pdf" || await startsLikePdf(file);
        let parsed;
        let text;
        if (isStatementSpreadsheet(file)) {
            statementImport.reading = false;
            statementImport.needsPassword = false;
            statementImport.error = "This is an Excel file. Download the CSV or PDF version of the statement instead, or save it as CSV first.";
            renderStatementImport();
            return;
        }
        if (isPdf) {
            const data = new Uint8Array(await file.arrayBuffer());
            const lines = await readStatementPdfLines(data, password);
            text = lines.map(l => l.text).join("\n");
            parsed = parseStatementLines(lines, {});
        } else {
            text = await file.text();
            parsed = parseStatementCsv(text, {});
        }
        statementImport.needsPassword = false;
        statementImport.reading = false;
        if (!parsed.rows.length) {
            statementImport.error = "We couldn't find any dated items with amounts in this file. Try the CSV download, or a statement that isn't a scanned photo.";
            renderStatementImport();
            return;
        }
        statementImport.parsed = parsed;
        statementImport.sourceName = detectStatementSource(text);
        statementImport.accountId = findStatementAccount(statementImport.sourceName, parsed.isCard);
        renderStatementImport();
    } catch (error) {
        statementImport.reading = false;
        if (error && (error.name === "PasswordException" || /password/i.test(error.message || ""))) {
            const wrong = !!password;
            statementImport.needsPassword = true;
            statementImport.error = wrong ? "That password didn't open it. Try again." : "";
        } else {
            console.error("Reading statement failed:", error);
            statementImport.error = "Couldn't read that file. Check it's a PDF or CSV statement and try again.";
        }
        renderStatementImport();
        if (statementImport.needsPassword) setTimeout(() => document.getElementById("statementPassword")?.focus(), 40);
    }
}

// Bank emails often label the PDF "application/octet-stream" and
// give it no ".pdf" name; every PDF starts with "%PDF".
async function startsLikePdf(file) {
    try {
        const head = file.slice ? await file.slice(0, 5).text() : "";
        return head.indexOf("%PDF") === 0;
    } catch (error) {
        return false;
    }
}

// Sharing a file to the app works on Android only.
function isStatementShareDevice() {
    return typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent || "");
}

// An Excel file (.xls/.xlsx) can't be read here, only its CSV.
// Some apps label a CSV "application/vnd.ms-excel", so the name
// decides.
function isStatementSpreadsheet(file) {
    return /\.xlsx?$/i.test(file?.name || "") ||
        (!/\.(csv|txt|pdf)$/i.test(file?.name || "") && /spreadsheetml/i.test(file?.type || ""));
}

// A statement shared to the app (Android Share → Wealth Planner):
// opens Import a statement and reads it straight away. A PDF with
// a password shows the password box, like choosing it by hand.
function startStatementFromFile(file) {
    if (!file) return;
    openStatementImport();
    readStatementFile(file);
}

function retryStatementPassword() {
    const password = document.getElementById("statementPassword")?.value || "";
    if (!password) {
        showStatus("Type the PDF's password first.", "warning");
        return;
    }
    readStatementFile(statementImport?.file, password);
}

function findStatementMissed() {
    const state = statementImport;
    if (!state || !state.parsed) return;
    const accountId = document.getElementById("statementAccount")?.value || state.accountId;
    if (!accountId) {
        showStatus("Choose the account this statement is for.", "warning");
        document.getElementById("statementAccount")?.focus();
        return;
    }
    const account = (appData.accounts || []).find(a => a.accountId === accountId);
    const isCard = state.parsed.isCard || (typeof isCardAccount === "function" && account ? !!isCardAccount(account) : false);
    const compared = compareStatementRows(state.parsed.rows, accountId, appData.transactions || [], { isCard });
    const sourceName = state.sourceName || getStatementAccountName(accountId);
    const added = addStatementItems({ rows: compared.toCheck, accountId, sourceName });
    statementImport = null;
    renderStatementInboxCard();
    openStatementInbox({ summary: { ...compared, added, total: state.parsed.rows.length } });
}

// ---------- The to-check list ----------

function renderStatementCategorySelect(item) {
    const names = item.kind === "Income"
        ? getStatementIncomeCategories()
        : (typeof getReceiptExpenseCategories === "function" ? getReceiptExpenseCategories() : []);
    return `<select class="statement-item-category${item.category ? "" : " is-empty"}" aria-label="Category for ${escapeHtml(item.details)}" onchange="setStatementItemCategory('${escapeHtml(item.id)}', this.value)">
        ${item.category ? "" : `<option value="" selected disabled>Category</option>`}
        ${names.map(name => `<option value="${escapeHtml(name)}"${name === item.category ? " selected" : ""}>${escapeHtml(name)}</option>`).join("")}
    </select>`;
}

function renderStatementItem(item) {
    const incoming = item.kind === "Income";
    const look = typeof getCategoryLook === "function"
        ? getCategoryLook({ budgetType: item.kind, budgetPosition: item.category })
        : { icon: "receipt", hue: 0 };
    return `<li class="statement-item" data-id="${escapeHtml(item.id)}">
        <span class="statement-item-icon cat-tint-${look.hue}">${icon(look.icon)}</span>
        <div class="statement-item-main">
            <div class="statement-item-top">
                <strong>${escapeHtml(item.details)}</strong>
                <span class="money statement-item-amount${incoming ? " tone-opportunity" : ""}">${incoming ? "+" : "−"}${escapeHtml(formatCurrency(item.amount))}</span>
            </div>
            <div class="statement-item-meta">${escapeHtml(formatStatementShortDate(item.date))} · ${escapeHtml(getStatementAccountName(item.accountId))}${incoming ? " · money in" : ""}</div>
            <div class="statement-item-actions">
                ${renderStatementCategorySelect(item)}
                <button type="button" class="btn-secondary statement-skip" onclick="skipStatementItem('${escapeHtml(item.id)}')">Skip</button>
                <button type="button" class="btn-primary statement-add" onclick="addStatementItem('${escapeHtml(item.id)}')">${icon("check")} Add</button>
            </div>
        </div>
    </li>`;
}

function renderStatementSummary(summary) {
    if (!summary) return "";
    const notes = [];
    if (summary.recorded) notes.push(`${summary.recorded} already in your app`);
    if (summary.cardPayments) notes.push(`${summary.cardPayments} card ${summary.cardPayments === 1 ? "payment" : "payments"} left out (record ${summary.cardPayments === 1 ? "it" : "them"} as a move from the account you paid with)`);
    if (summary.beforeStart) notes.push(`${summary.beforeStart} from before you started using the app`);
    const found = summary.added
        ? `${summary.added} new to check`
        : summary.total - summary.recorded - summary.cardPayments - summary.beforeStart > 0
            ? "the rest were already in your list"
            : "nothing missing";
    return `<div class="statement-summary">
        <strong>We read ${summary.total} ${summary.total === 1 ? "item" : "items"}: ${escapeHtml(found)}.</strong>
        ${notes.length ? `<span>${escapeHtml(notes.join(" · "))}.</span>` : ""}
    </div>`;
}

let statementInboxSummary = null;

function openStatementInbox({ summary = null } = {}) {
    if (summary) statementInboxSummary = summary;
    const todo = getStatementTodo();
    const skipped = getStatementInbox().items.filter(item => item.status === "skipped").slice(-10).reverse();
    const ready = todo.filter(item => item.category);
    const body = todo.length ? `
        <p class="statement-intro">These are on your statement but not in your activity. Add the ones you forgot; skip the ones you already have under another name.</p>
        ${renderStatementSummary(statementInboxSummary)}
        ${ready.length > 1 ? `<button type="button" class="btn-primary statement-add-all" onclick="addAllStatementItems()">${icon("check")} ${ready.length < todo.length ? `Add the ${ready.length} with a category` : `Add all ${ready.length}`}</button>` : ""}
        <ul class="statement-list">${todo.map(renderStatementItem).join("")}</ul>` : `
        ${renderStatementSummary(statementInboxSummary)}
        <div class="statement-done">
            <span class="statement-done-icon">${icon("circle-check")}</span>
            <strong>All caught up</strong>
            <span>Your activity matches your statement.</span>
        </div>`;
    const skippedHtml = skipped.length ? `
        <details class="statement-skipped">
            <summary>Skipped (${skipped.length})</summary>
            <ul>${skipped.map(item => `<li><span>${escapeHtml(formatStatementShortDate(item.date))} · ${escapeHtml(item.details)} · ${escapeHtml(formatCurrency(item.amount))}</span>
                <button type="button" class="btn-secondary" onclick="restoreStatementItem('${escapeHtml(item.id)}')">Bring back</button></li>`).join("")}</ul>
        </details>` : "";
    openDetailSheet(todo.length ? `${todo.length} to check` : "Statement checked", `
        ${body}
        ${skippedHtml}
        <button type="button" class="btn-secondary statement-another" onclick="openStatementImport()">${icon("file-text")} Import another statement</button>`);
}

function setStatementItemCategory(id, value) {
    setStatementItem(id, { category: value });
    openStatementInbox();
}

function skipStatementItem(id) {
    setStatementItem(id, { status: "skipped" });
    renderStatementInboxCard();
    openStatementInbox();
}

function restoreStatementItem(id) {
    setStatementItem(id, { status: "todo" });
    renderStatementInboxCard();
    openStatementInbox();
}

function getStatementItemPayload(item) {
    return {
        mode: appMode,
        date: item.date,
        amount: String(item.amount),
        details: item.details,
        account: item.accountId,
        budgetType: item.kind,
        budgetPosition: item.category,
        transferToAccount: ""
    };
}

async function saveStatementItem(item) {
    const payload = getStatementItemPayload(item);
    const result = typeof apiSave === "function"
        ? await apiSave("addTransaction", payload)
        : await apiPost("addTransaction", payload);
    if (result && result.success === false) throw new Error(result.error || result.message || "Not saved");
    setStatementItem(item.id, { status: "added", addedAt: new Date().toISOString() });
    if (item.kind === "Expense" && typeof rememberStore === "function") rememberStore(item.details, payload);
}

// One tap: ticked at once, saved in the background (saving.js).
// If the save fails it waits in Activity with "tap to retry".
async function addStatementItem(id) {
    const item = getStatementInbox().items.find(entry => entry.id === id);
    if (!item || item.status !== "todo") return;
    if (!item.category) {
        showStatus("Choose a category first.", "warning");
        document.querySelector(`.statement-item[data-id="${id}"] select`)?.focus();
        return;
    }
    if (typeof saveActivityInstantly === "function") {
        const payload = getStatementItemPayload(item);
        setStatementItem(item.id, { status: "added", addedAt: new Date().toISOString() });
        if (item.kind === "Expense" && typeof rememberStore === "function") rememberStore(item.details, payload);
        openStatementInbox();
        return saveActivityInstantly(payload, {
            statementItemId: item.id,
            successText: `Added: ${item.details} ${formatCurrency(item.amount)}`
        });
    }
    const button = document.querySelector(`.statement-item[data-id="${id}"] .statement-add`);
    if (button) {
        button.disabled = true;
        button.textContent = "Adding…";
    }
    try {
        await saveStatementItem(item);
        showStatus(`Added: ${item.details} ${formatCurrency(item.amount)}`, "success");
        openStatementInbox();
        await loadData();
        await refreshUI();
    } catch (error) {
        console.error("Adding statement item failed:", error);
        if (button) {
            button.disabled = false;
            button.textContent = "Add";
        }
        showStatus("Couldn't add it. Check your connection and try again.", "error");
    }
}

// Saves them one after another, with "Adding 4 of 12…" on the
// button and each row ticked as it saves. A failure stops there
// and keeps the rest for another try.
let statementAddAllBusy = false;

async function addAllStatementItems() {
    if (statementAddAllBusy) return;
    const ready = getStatementTodo().filter(item => item.category);
    if (!ready.length) return;
    statementAddAllBusy = true;
    const findButtonNow = () => document.querySelector(".statement-add-all");
    const showProgress = done => {
        const button = findButtonNow();
        if (typeof setButtonProgress === "function") setButtonProgress(button, done, ready.length, "Adding");
        else if (button) {
            button.disabled = true;
            button.textContent = "Adding…";
        }
    };
    showProgress(0);
    let done = 0;
    let failure = null;
    for (const item of ready) {
        const row = document.querySelector(`.statement-item[data-id="${item.id}"]`);
        if (row && row.classList) row.classList.add("is-saving");
        try {
            await saveStatementItem(item);
            done += 1;
            if (row && row.classList) {
                row.classList.remove("is-saving");
                row.classList.add("is-added");
            }
            showProgress(done);
        } catch (error) {
            console.error("Adding statement item failed:", error);
            if (row && row.classList) row.classList.remove("is-saving");
            failure = error;
            break;
        }
    }
    statementAddAllBusy = false;
    openStatementInbox();
    if (failure && typeof showActionToast === "function") {
        showActionToast(`Added ${done} of ${ready.length}. ${ready.length - done} still to add.`, "error", "Try the rest", () => addAllStatementItems(), 8000);
    } else {
        showStatus(done === ready.length ? `Added ${done} from your statement` : `Added ${done} of ${ready.length}. Check your connection and try the rest.`, done === ready.length ? "success" : "error");
    }
    if (typeof refreshAfterSave === "function") {
        await refreshAfterSave();
    } else {
        await loadData();
        await refreshUI();
    }
}
