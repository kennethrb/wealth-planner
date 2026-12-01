/**
 * ============================================================
 * SHARE A SCREENSHOT TO THE APP (Android)
 * ============================================================
 *
 * In GCash, Maya or the photo gallery: Share → Wealth Planner.
 * The picture opens straight in Scan Receipt and is read on the
 * phone, like any receipt photo. Nothing is uploaded.
 *
 * How it gets here:
 *   1. manifest.webmanifest lists the app as a share target, so
 *      Android shows Wealth Planner in the Share menu once the
 *      app is installed on the home screen.
 *   2. Android sends the picture to ./share-receipt. sw.js (the
 *      service worker) catches it, keeps it on this phone for a
 *      moment, and opens the app at ./?shared=receipt.
 *   3. This file picks the picture up, removes it, and starts
 *      Scan Receipt with it. A shared text (a bank SMS) opens
 *      Paste a bank text instead, already filled in.
 *
 * It also holds the reading rules for wallet screenshots
 * (GCash, Maya…), which look nothing like a paper receipt:
 * "Paid to" over the store, "Total Amount Sent", "Recipient",
 * the wallet's name, the reference number.
 *
 * ============================================================
 */

// Where sw.js keeps a shared picture until the app opens it.
// Must match sw.js.
const SHARE_CACHE = "wp-share-inbox";
const SHARE_FILE_KEY = "./share-inbox/file";
const SHARE_TEXT_KEY = "./share-inbox/text";

// ---------- Reading a wallet screenshot ----------

// Wallet receipts have these words; paper receipts don't.
const WALLET_SCREEN_SIGNS =
    /\b(sent\s+via|paid\s+via|paid\s+to|sent\s+to|you\s+paid|sent\s+money|payment\s+successful|total\s+amount\s+(sent|paid)|express\s+send|scan\s+to\s+pay|transaction\s+successful|you\s+have\s+(sent|received))\b/i;

// The label in front of (or above) who was paid.
const WALLET_PAYEE_LABELS = [
    // "You paid Mercury Drug Ayala"
    { pattern: /^\W*you\s+paid\s+(?:₱|P|PHP)?\s*[\d,.]*\s*(?:to\s+)?(.*)$/i, kind: "store" },
    { pattern: /^\W*(?:paid\s+to|pay\s+to|merchant(?:\s+name)?|biller|store)\b\W*(.*)$/i, kind: "store" },
    { pattern: /^\W*(?:sent\s+to|recipient|transfer(?:red)?\s+to|receiver)\b\W*(.*)$/i, kind: "person" }
];

// Lines that are never the payee.
const WALLET_NOT_PAYEE =
    /^\W*$|\b(sent|paid)\s+via\b|\bref\b|\breference\b|\bamount\b|\btotal\b|\bdate\b|\bpayment\s+(method|successful)|\bsuccessful\b|\bmobile\b|\bwallet\b|^\W*\+?\d[\d\s*•x-]{6,}\W*$/i;

// Words that mean the money came in.
const WALLET_MONEY_IN =
    /\b(you\s+have\s+received|you\s+received|received\s+(money|from)|cash[\s-]?in\b|money\s+received|refund(ed)?)\b/i;

// An amount with or without the peso sign. The reader often sees
// ₱ as P, $, £ or €.
const WALLET_MONEY =
    /(?:^|[\s:])(?:₱|PHP|Php|P|\$|£|€|F|R)?\s?(\d{1,3}(?:,\d{3})+(?:\.\d{2})|\d+\.\d{2})(?![\d,])/g;

function walletAmounts(line) {
    const found = [];
    let m;
    WALLET_MONEY.lastIndex = 0;
    while ((m = WALLET_MONEY.exec(line)) !== null) found.push(Number(m[1].replace(/,/g, "")));
    return found.filter(value => value > 0 && value < 10000000);
}

function isWalletScreenshot(text) {
    return WALLET_SCREEN_SIGNS.test(String(text || ""));
}

// "JU**N D." stays as it is; "MARIA SANTOS" becomes "Maria Santos".
function tidyWalletPayee(raw) {
    let name = String(raw || "")
        .replace(/\b0?9\d{2}[\s-]?[\d*•x]{3}[\s-]?\d{4}\b/gi, "")
        .replace(/\+?63\s?\d{3}[\s-]?[\d*•x]{3}[\s-]?\d{4}/gi, "")
        .replace(/\s{2,}/g, " ")
        .replace(/^[\W_]+|[\s,;:|]+$/g, "")
        .trim()
        .slice(0, 40);
    if (/\*/.test(name)) return name;
    if (typeof tidyStoreName === "function") name = tidyStoreName(name);
    return name;
}

// Who was paid: a store ("Paid to", "Merchant", "You paid…") or
// a person ("Sent to", "Recipient", or the masked name above the
// mobile number on a GCash send).
function readWalletPayee(lines) {
    for (const label of WALLET_PAYEE_LABELS) {
        for (let i = 0; i < lines.length; i++) {
            const m = lines[i].text.match(label.pattern);
            if (!m) continue;
            let value = m[1].trim();
            let at = i;
            if (!value || WALLET_NOT_PAYEE.test(value)) {
                const next = lines[i + 1];
                if (!next || WALLET_NOT_PAYEE.test(next.text)) continue;
                value = next.text;
                at = i + 1;
            }
            const name = tidyWalletPayee(value);
            if (name.length >= 2) return { name, kind: label.kind, at };
        }
    }
    // GCash send: the masked name sits above the mobile number.
    const phone = lines.findIndex(line => /^\W*\+?63\s?\d{3}\s?[\d*•x]{3}\s?\d{4}\W*$|^\W*0?9\d{2}\s?[\d*•x]{3}\s?\d{4}\W*$/i.test(line.text));
    if (phone > 0 && !WALLET_NOT_PAYEE.test(lines[phone - 1].text)) {
        const name = tidyWalletPayee(lines[phone - 1].text);
        if (name.length >= 2) return { name, kind: "person", at: phone - 1 };
    }
    return null;
}

// The amount paid: "Total Amount Sent/Paid", "Amount", or the
// big amount on its own line. Two places agreeing makes it sure.
function readWalletAmount(lines, sureLine) {
    const picks = [];
    lines.forEach((line, i) => {
        const text = line.text;
        if (/\b(fee|balance|discount|cash\s*back|points|available)\b/i.test(text)) return;
        const values = walletAmounts(text);
        if (!values.length) return;
        const value = values[values.length - 1];
        if (/\btotal\s+amount\b|\btotal\b/i.test(text)) picks.push({ value, rank: 0, at: i });
        else if (/^\W*amount\b/i.test(text)) picks.push({ value, rank: 1, at: i });
        else if (/^\W*(?:₱|PHP|Php|P|\$|£|€|F|R)?\s?[\d,.]+\W*$/.test(text.trim())) picks.push({ value, rank: 1, at: i });
        else if (/^\W*you\s+(paid|sent)\b/i.test(text)) picks.push({ value, rank: 1, at: i });
    });
    if (!picks.length) return null;
    picks.sort((a, b) => a.rank - b.rank);
    const best = picks[0];
    const agree = picks.filter(p => Math.abs(p.value - best.value) < 0.005).length >= 2;
    return { value: best.value, doubt: !agree && !sureLine(best.at) };
}

function readWalletRef(lines) {
    for (const line of lines) {
        const m = line.text.match(/\b(?:ref(?:erence)?\.?\s*(?:no\.?|number|id|#)?)\s*[:#.]?\s*([A-Z0-9][A-Z0-9 ]{5,24}[A-Z0-9])/i);
        if (!m) continue;
        const value = m[1].replace(/\s+/g, " ").split(/\s{1}(?=[A-Z][a-z])/)[0].replace(/\s/g, "");
        const digitsOnly = value.match(/^\d+/);
        // "5012 345 678901 Dec 1" → the number before the date.
        const ref = /^\d/.test(value) && digitsOnly ? digitsOnly[0] : value;
        if (/\d{4,}/.test(ref)) return ref.toUpperCase();
    }
    return "";
}

// Puts the wallet rules over what the receipt rules read. `lines`
// is the reader's lines ({ text, confidence }) or plain text.
function applyWalletScreenshot(parsed, input) {
    const { lines: texts, conf } = typeof receiptLinesOf === "function"
        ? receiptLinesOf(input)
        : { lines: String(input || "").split("\n").map(s => s.trim()).filter(Boolean), conf: [] };
    const text = texts.join("\n");
    // A card terminal slip (TID, MID, batch…) is never a wallet screenshot.
    const cardSlip = typeof RECEIPT_TERMINAL_START !== "undefined" && texts.some(t => RECEIPT_TERMINAL_START.test(t));
    if (!parsed || cardSlip || !isWalletScreenshot(text)) return parsed;
    const lines = texts.map((t, i) => ({ text: t, confidence: conf[i] }));
    const sureLine = i => conf[i] === undefined || conf[i] >= (typeof RECEIPT_SURE_LINE === "number" ? RECEIPT_SURE_LINE : 70);
    const out = JSON.parse(JSON.stringify(parsed));
    out.wallet = true;

    const source = typeof readBankTextSource === "function" ? readBankTextSource(text) : null;
    if (source && source.wallet) out.sourceName = source.name;

    const payee = readWalletPayee(lines);
    if (payee) {
        const known = typeof findKnownStore === "function" ? findKnownStore(payee.name) : null;
        out.merchant = known ? known.name : payee.name;
        out.storeKind = known ? known.kind : "";
        // Money sent to a person: the name is right, but worth a
        // look (and the category is up to you).
        out.doubt.merchant = !sureLine(payee.at) || (payee.kind === "person" && !known);
        out.found.merchant = true;
    } else if (out.merchant && (/^\W*(sent|paid)\b|successful|received/i.test(out.merchant) ||
        (source && new RegExp(`^\\W*${source.name}\\W*$`, "i").test(out.merchant)))) {
        // "Sent via GCash" or "Payment successful" is never the store.
        out.merchant = "";
        out.found.merchant = false;
        out.doubt.merchant = true;
    }

    const amount = readWalletAmount(lines, sureLine);
    if (amount) {
        out.amount = amount.value;
        out.found.amount = true;
        out.doubt.amount = amount.doubt;
    }

    // A wallet screenshot has no card on it.
    out.doubt.card = false;
    out.card = { last4: "", kind: "" };

    const ref = readWalletRef(lines);
    if (ref) out.ref = { ...(out.ref || {}), rrn: ref };

    out.moneyIn = WALLET_MONEY_IN.test(text);
    return out;
}

// ---------- Picking up a shared picture ----------

// Opens Scan Receipt with a picture (a shared screenshot).
function startReceiptFromFile(file) {
    if (!file || typeof openReceiptModal !== "function") return;
    if (typeof closeActivityMethodModal === "function") closeActivityMethodModal();
    openReceiptModal();
    receiptState.file = file;
    receiptState.shared = true;
    receiptState.previewUrl = URL.createObjectURL(file);
    showReceiptThumbs(receiptState.previewUrl);
    readReceipt();
}

// Opens Paste a bank text with a shared text already in the box.
function startBankTextFromShare(text) {
    if (typeof openBankTextFlow !== "function") return;
    openBankTextFlow();
    const box = document.getElementById("bankTextInput");
    if (box) box.value = text;
}

async function takeSharedItem() {
    if (typeof caches === "undefined") return null;
    try {
        const cache = await caches.open(SHARE_CACHE);
        const fileResponse = await cache.match(SHARE_FILE_KEY);
        const textResponse = await cache.match(SHARE_TEXT_KEY);
        await cache.delete(SHARE_FILE_KEY);
        await cache.delete(SHARE_TEXT_KEY);
        if (fileResponse) {
            const blob = await fileResponse.blob();
            const name = decodeURIComponent(fileResponse.headers.get("X-File-Name") || "shared-screenshot");
            const type = blob.type || fileResponse.headers.get("Content-Type") || "image/png";
            const file = typeof File === "function" ? new File([blob], name, { type }) : blob;
            return { file };
        }
        if (textResponse) {
            const text = (await textResponse.text()).trim();
            return text ? { text } : null;
        }
    } catch (error) {
        console.error("Couldn't open the shared item:", error);
    }
    return null;
}

// The address the app was opened at after a share. Returns
// "receipt", "failed" or "".
function sharedArrival(search) {
    const value = new URLSearchParams(search || "").get("shared");
    return value === "receipt" || value === "failed" ? value : "";
}

async function openSharedItem() {
    const arrival = sharedArrival(window.location.search);
    if (!arrival) return;
    // Take ?shared= off the address so a reload doesn't repeat it.
    const url = new URL(window.location.href);
    url.searchParams.delete("shared");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);

    const item = arrival === "receipt" ? await takeSharedItem() : null;
    if (item?.file) startReceiptFromFile(item.file);
    else if (item?.text) startBankTextFromShare(item.text);
    else if (typeof showStatus === "function") {
        showStatus("That didn't come through. Open Scan Receipt and choose the screenshot instead.", "error");
    }
}

function registerShareWorker() {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    if (!/^https:|^http:\/\/localhost|^http:\/\/127\./.test(window.location.href)) return;
    navigator.serviceWorker.register("sw.js").catch(error =>
        console.error("Couldn't set up sharing to the app:", error));
}

if (typeof window !== "undefined" && typeof document !== "undefined" && document.addEventListener) {
    document.addEventListener("DOMContentLoaded", () => {
        registerShareWorker();
        // The Share tip only where sharing works (Android).
        const tip = document.getElementById("receiptShareTip");
        if (tip && /Android/i.test(navigator.userAgent || "")) tip.hidden = false;
        // After the app's own start-up has opened the first screen.
        setTimeout(openSharedItem, 0);
    });
}

if (typeof module !== "undefined" && module.exports) {
    module.exports = { applyWalletScreenshot, isWalletScreenshot, sharedArrival, readWalletRef };
}
