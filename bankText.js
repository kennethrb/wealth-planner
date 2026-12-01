/**
 * ============================================================
 * PASTE A BANK TEXT
 * ============================================================
 *
 * Most card and e-wallet payments in the Philippines send a text
 * (SMS) or a notification: "BDO: Your card ending 4821 was used
 * for PHP1,250.00 at SHELL C5 LIBIS on 11/30/26". Copy it, paste
 * it here, and the amount, store, date and card are filled in on
 * the same Check and save step the receipt scanner uses
 * (receipt.js), with the same category and account suggestions.
 *
 * No bank login, nothing sent anywhere: the text is read on the
 * phone, like a receipt photo.
 *
 * ============================================================
 */

// Banks and wallets whose name in the text points to an account
// with the same name ("BDO Visa", "GCash").
const BANK_TEXT_SOURCES = [
    { pattern: /\bg-?cash\b/i, name: "GCash", wallet: true },
    { pattern: /\b(pay)?maya\b/i, name: "Maya", wallet: true },
    { pattern: /\bgrabpay\b/i, name: "GrabPay", wallet: true },
    { pattern: /\bshopee\s?pay\b/i, name: "ShopeePay", wallet: true },
    { pattern: /\bbdo\b/i, name: "BDO" },
    { pattern: /\bbpi\b/i, name: "BPI" },
    { pattern: /\bmetrobank\b|\bmbtc\b/i, name: "Metrobank" },
    { pattern: /\bunion\s?bank\b|\bubp\b/i, name: "UnionBank" },
    { pattern: /\bsecurity\s?bank\b/i, name: "Security Bank" },
    { pattern: /\brcbc\b/i, name: "RCBC" },
    { pattern: /\beast\s?west\b/i, name: "EastWest" },
    { pattern: /\bchina\s?bank\b/i, name: "Chinabank" },
    { pattern: /\bpnb\b/i, name: "PNB" },
    { pattern: /\blandbank\b/i, name: "Landbank" },
    { pattern: /\bcimb\b/i, name: "CIMB" },
    { pattern: /\bhsbc\b/i, name: "HSBC" },
    { pattern: /\bcitibank\b|\bciti\b/i, name: "Citi" },
    { pattern: /\btonik\b/i, name: "Tonik" },
    { pattern: /\bgotyme\b/i, name: "GoTyme" },
    { pattern: /\bseabank\b/i, name: "SeaBank" },
    { pattern: /\bmari\s?bank\b/i, name: "MariBank" },
    { pattern: /\baub\b/i, name: "AUB" }
];

// Words that mean money came in, not a payment.
const BANK_TEXT_MONEY_IN =
    /\b(received|you've received|credited to your|has been credited|deposit(ed)?|cash[- ]?in|refund(ed)?|reversal)\b/i;

const BANK_TEXT_MONTHS = {
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
    jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12
};

function readBankTextAmount(text) {
    // PHP1,250.00 · PHP 1,250.00 · P250.00 · ₱250 · Php 99.50
    const money = /(?:\bPHP|\bPhp|₱|\bP)\s?(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?![\d,])/g;
    let m;
    while ((m = money.exec(text)) !== null) {
        const value = Number(m[1].replace(/,/g, ""));
        if (value > 0) return Math.round(value * 100) / 100;
    }
    // "amount of 1,250.00"
    const plain = text.match(/\bamount(?: of)?\s*:?\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+\.\d{2})/i);
    return plain ? Number(plain[1].replace(/,/g, "")) : 0;
}

function readBankTextCard(text) {
    const m = text.match(/(?:ending(?:\s+in)?|end(?:s|ing)?\s+in|card\s+(?:no\.?|number)?\s*[x*•.]*|[x*•]{2,}[-\s]?)\s*(\d{4})\b/i);
    const kind = /\bcredit\b/i.test(text) ? "credit" : /\bdebit\b/i.test(text) ? "debit" : "";
    return { last4: m ? m[1] : "", kind };
}

// The store: the words after "at" (cards) or "to" (wallets), up
// to "on", "using", "via", a date or the end of the sentence.
function readBankTextMerchant(text) {
    const stop = "(?=\\s+(?:on|using|via|with|thru|through|ref|reference|for|last|amounting|worth|was|has|is|dated|date)\\b|\\s+\\d{1,2}[\\/-]\\d{1,2}|[,;]|\\.(?:\\s|$)|$)";
    const tries = [
        new RegExp(`\\b(?:at|@)\\s+([A-Za-z0-9][^\\n]*?)${stop}`, "i"),
        new RegExp(`\\b(?:paid|sent|payment|transferred)\\b[^\\n]*?\\bto\\s+([A-Za-z0-9][^\\n]*?)${stop}`, "i"),
        new RegExp(`\\bto\\s+([A-Za-z0-9][^\\n]*?)${stop}`, "i"),
        new RegExp(`\\bmerchant\\s*:?\\s*([A-Za-z0-9][^\\n]*?)${stop}`, "i")
    ];
    for (const pattern of tries) {
        const m = text.match(pattern);
        if (!m) continue;
        let name = m[1]
            .replace(/\b0?9\d{2}[\s-]?\d{3}[\s-]?\d{4}\b/g, "") // mobile number
            .replace(/\b(?:\+63|63)\d{10}\b/g, "")
            .replace(/\s{2,}/g, " ")
            .trim();
        // "at 10:15 AM" is a time, not a store.
        if (!name || /^\d{1,2}:\d{2}/.test(name) || /^(your|the)\b/i.test(name)) continue;
        if (name.length > 40) name = name.slice(0, 40).trim();
        return name;
    }
    return "";
}

// Dates with a year go through the receipt reader's rules; "on
// Nov 30" or "11/30" with no year is this year (last year if
// that would be in the future).
function readBankTextDate(text, today) {
    const full = typeof extractReceiptDate === "function" ? extractReceiptDate(text, today) : { date: "" };
    if (full.date) return full.date;

    const pick = (month, day) => {
        let date = new Date(today.getFullYear(), month - 1, day);
        if (date.getMonth() !== month - 1) return "";
        if (date > today) date = new Date(today.getFullYear() - 1, month - 1, day);
        const pad = n => String(n).padStart(2, "0");
        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    };
    let m = text.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b/i);
    if (m) return pick(BANK_TEXT_MONTHS[m[1].toLowerCase()], Number(m[2]));
    m = text.match(/\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\b/i);
    if (m) return pick(BANK_TEXT_MONTHS[m[2].toLowerCase()], Number(m[1]));
    m = text.match(/\bon\s+(\d{1,2})[\/-](\d{1,2})\b(?![\/-]\d)/i);
    if (m) return pick(Number(m[1]), Number(m[2]));
    return "";
}

function readBankTextSource(text) {
    // A wallet named in the text wins over a bank ("BPI to GCash"
    // is still paid from GCash only when GCash is the sender, so
    // the first one named is used).
    let first = null;
    BANK_TEXT_SOURCES.forEach(source => {
        const m = text.match(source.pattern);
        if (m && (!first || m.index < first.index)) first = { source, index: m.index };
    });
    return first ? first.source : null;
}

// Reads one pasted text. Same shape as parseReceiptText, so the
// Check and save step works the same way.
function parseBankText(input, today = new Date()) {
    const text = String(input || "").replace(/\s+/g, " ").trim();
    const amount = readBankTextAmount(text);
    const card = readBankTextCard(text);
    const merchantRaw = readBankTextMerchant(text);
    const known = merchantRaw && typeof findKnownStore === "function" ? findKnownStore(merchantRaw) : null;
    const merchant = known ? known.name : tidyBankTextName(merchantRaw);
    const date = readBankTextDate(text, today);
    const source = readBankTextSource(text);
    return {
        merchant,
        amount,
        date,
        storeKind: known ? known.kind : "",
        found: { merchant: !!merchant, amount: !!amount, date: !!date },
        doubt: { merchant: !merchant, amount: !amount, date: !date, card: false },
        card,
        ref: (text.match(/\bref(?:erence)?\.?\s*(?:no\.?|#)?\s*:?\s*([A-Z0-9]{6,})/i) || [])[1] || "",
        sourceName: source ? source.name : "",
        moneyIn: BANK_TEXT_MONEY_IN.test(text),
        fromText: true,
        readAnything: text.length > 0
    };
}

// "SHELL C5 LIBIS" → "Shell C5 Libis"; short codes stay capitals.
function tidyBankTextName(name) {
    return String(name || "")
        .split(" ")
        .map(word => (/^[A-Z][A-Z'&.-]{3,}$/.test(word) && !/\.(com|ph|net)$/i.test(word))
            ? word.charAt(0) + word.slice(1).toLowerCase()
            : word)
        .join(" ")
        .trim();
}

// The account a bank or wallet name points to: one whose name
// has it, a card first for a card payment.
function findAccountForBankText(parsed) {
    if (!parsed || !parsed.sourceName) return "";
    const name = parsed.sourceName.toLowerCase();
    const accounts = (appData.accounts || []).filter(a =>
        a.active !== false && String(a.accountName || a.name || "").toLowerCase().includes(name));
    if (!accounts.length) return "";
    // A bank account's last 4 digits (kind "debit") never mean a
    // credit card.
    const wantsCard = parsed.card && (parsed.card.kind === "credit" || (parsed.card.last4 && parsed.card.kind !== "debit"));
    const card = wantsCard && typeof isCardAccount === "function"
        ? accounts.find(a => isCardAccount(a))
        : null;
    const bank = parsed.card?.kind === "debit" && typeof isCardAccount === "function"
        ? accounts.find(a => !isCardAccount(a))
        : null;
    return (card || bank || accounts[0]).accountId;
}

// ---------- The Paste step ----------

function openBankTextFlow() {
    if (typeof closeActivityMethodModal === "function") closeActivityMethodModal();
    openReceiptModal();
    receiptState.fromText = true;
    setReceiptModalTitle("text");
    const box = document.getElementById("bankTextInput");
    if (box) box.value = "";
    showReceiptStep("paste");
    setTimeout(() => box?.focus(), 60);
}

async function pasteBankTextFromClipboard() {
    const box = document.getElementById("bankTextInput");
    try {
        const text = await navigator.clipboard.readText();
        if (box && text) {
            box.value = text;
            readBankTextInput();
            return;
        }
    } catch (error) {
        // Clipboard blocked: paste by hand.
    }
    showStatus("Long-press in the box and tap Paste.", "info");
    box?.focus();
}

function readBankTextInput() {
    const text = document.getElementById("bankTextInput")?.value || "";
    if (!text.trim()) {
        showStatus("Paste the text from your bank or e-wallet first.", "warning");
        return;
    }
    const parsed = parseBankText(text);
    showReceiptReview(parsed);
}
