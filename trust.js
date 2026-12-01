/**
 * ============================================================
 * TRUST: your data, your bank password, and what the advice is
 * ============================================================
 *
 * Three promises a money app has to keep in plain words:
 *
 * 1. Download my data (Profile & Settings > Data). A full copy of
 *    everything the app keeps about you, as one file you can keep
 *    or move:
 *      - Everything (.json): accounts, activity, bills, goals,
 *        categories, advisor history, monthly plans, and the
 *        settings saved on this phone.
 *      - Activity (.csv): every activity row, for Excel, Numbers
 *        or Google Sheets.
 *    Privacy laws such as the Philippines' Data Privacy Act
 *    (RA 10173) and Europe's GDPR give people the right to a copy
 *    of their data in a form they can use. The access key and the
 *    app lock PIN are never in the file. Built on this phone from
 *    the copy the app already has: nothing is sent anywhere, so it
 *    works offline and needs no Code.gs change.
 *
 * 2. "We never ask for your bank password." Wealth Planner never
 *    connects to a bank or e-wallet (no bank syncing, ever), so it
 *    never needs a bank login, PIN or one-time code. Said on the
 *    first-run welcome, in Profile & Settings > Security, under
 *    statement import and in the footer, so a fake "Wealth Planner"
 *    asking for one is easy to spot.
 *
 * 3. Not financial advice. One short line where advice is given
 *    (Ask the advisor, the footer, the plan at the end of setup);
 *    "About the advice" opens the full notice in plain words.
 *    The words live in utils.js (ADVICE_NOTICE_*), so they read
 *    the same everywhere.
 *
 * ============================================================
 */

const EXPORT_FORMAT = "wealth-planner-export";
const EXPORT_VERSION = 1;

// The parts of the Sheet data that go in the file, with a
// friendly name for each.
const EXPORT_PARTS = [
    ["accounts", "Accounts"],
    ["transactions", "Activity"],
    ["recurringBills", "Recurring bills"],
    ["goals", "Goals"],
    ["categories", "Categories"],
    ["advisorMemory", "Advisor history"],
    ["monthlyPlans", "Monthly plans"]
];

// ---------- 1. Download my data ----------

function isTestDataMode() {
    return typeof appMode !== "undefined" && typeof APP_MODE !== "undefined" && appMode === APP_MODE.TEST;
}

function exportDateStamp(date = new Date()) {
    const pad = n => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function exportFileName(extension, date = new Date()) {
    const kind = isTestDataMode() ? "test-data" : "my-data";
    const part = extension === "csv" ? "-activity" : "";
    return `wealth-planner-${kind}${part}-${exportDateStamp(date)}.${extension}`;
}

// Settings saved on this phone, as values (JSON text read back
// into objects so the file is easy to read).
function getExportSettings() {
    const saved = typeof exportUserSettings === "function" ? exportUserSettings() : {};
    const settings = {};
    Object.keys(saved).forEach(name => {
        const value = saved[name];
        try {
            settings[name] = /^[\[{]/.test(String(value)) ? JSON.parse(value) : value;
        } catch (error) {
            settings[name] = value;
        }
    });
    return settings;
}

function countExportRows() {
    return EXPORT_PARTS.map(([key, label]) => ({
        key,
        label,
        count: Array.isArray(appData[key]) ? appData[key].length : 0
    }));
}

// Everything, as one object. Copies, so nothing in the app can be
// changed through it.
function buildDataExport(now = new Date()) {
    const data = {};
    EXPORT_PARTS.forEach(([key]) => {
        data[key] = JSON.parse(JSON.stringify(Array.isArray(appData[key]) ? appData[key] : []));
    });
    const waiting = typeof countWaitingSaves === "function" ? countWaitingSaves() : 0;
    return {
        format: EXPORT_FORMAT,
        version: EXPORT_VERSION,
        app: "Wealth Planner",
        exportedAt: now.toISOString(),
        dataMode: isTestDataMode() ? "Test data" : "Your data",
        about: "A full copy of what Wealth Planner keeps about you. Your access key and app lock PIN are never included.",
        counts: Object.fromEntries(countExportRows().map(part => [part.key, part.count])),
        changesWaitingToSave: waiting,
        data,
        settingsOnThisDevice: getExportSettings()
    };
}

// One CSV cell. Text that a spreadsheet would run as a formula
// (starting with = + - @) gets a leading ' so it stays text.
function csvCell(value) {
    if (value === null || value === undefined) return "";
    if (typeof value === "number") return String(value);
    let text = String(value);
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function exportField(row, camel, sheet) {
    return row[camel] !== undefined && row[camel] !== "" ? row[camel] : row[sheet];
}

function buildActivityCsv() {
    const names = {};
    (appData.accounts || []).forEach(account => {
        names[account.accountId] = account.accountName || account.name || account.accountId;
    });
    const header = ["Date", "Type", "Category", "Details", "Amount", "Account", "To account", "Activity ID"];
    const rows = (appData.transactions || []).map(tx => {
        const from = exportField(tx, "accountId", "Account ID") || "";
        const to = exportField(tx, "transferToAccountId", "Transfer To Account ID") || "";
        const amount = Number(exportField(tx, "amount", "Amount"));
        const time = typeof getActivityTime === "function" ? getActivityTime(tx) : 0;
        return [
            time ? exportDateStamp(new Date(time)) : (exportField(tx, "date", "Date") || ""),
            exportField(tx, "budgetType", "Budget Type") || "",
            exportField(tx, "budgetPosition", "Budget Position") || exportField(tx, "category", "Category") || "",
            exportField(tx, "details", "Details") || "",
            isFinite(amount) ? amount : "",
            names[from] || from,
            names[to] || to,
            exportField(tx, "transactionId", "Transaction ID") || ""
        ];
    });
    // A byte order mark so Excel reads ₱ and accents correctly.
    return "﻿" + [header, ...rows].map(row => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

// Hands a file to the browser to save.
function saveFileToDevice(fileName, text, type) {
    const blob = new Blob([text], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function downloadMyData(kind = "json") {
    try {
        if (kind === "csv") {
            saveFileToDevice(exportFileName("csv"), buildActivityCsv(), "text/csv;charset=utf-8");
        } else {
            saveFileToDevice(exportFileName("json"), JSON.stringify(buildDataExport(), null, 2), "application/json");
        }
        if (typeof showStatus === "function") {
            showStatus("Your file is downloading. Keep it somewhere safe: it has all your numbers.", "success");
        }
    } catch (error) {
        if (typeof showStatus === "function") {
            showStatus("Couldn't make the file on this phone. Try again, or try another browser.", "error");
        }
    }
}

function openDownloadMyData() {
    if (typeof closeSettings === "function") closeSettings();
    const parts = countExportRows();
    const activity = parts.find(part => part.key === "transactions");
    const list = parts
        .filter(part => part.count > 0)
        .map(part => `<li><span>${escapeHtml(part.label)}</span><strong>${part.count.toLocaleString("en-US")}</strong></li>`)
        .join("");
    const waiting = typeof countWaitingSaves === "function" ? countWaitingSaves() : 0;
    const testNote = isTestDataMode()
        ? `<p class="trust-note">${icon("flask-conical", "ico-sm")} You're on Test data, so this file has the sample numbers. Turn off "Use test data" to download your own.</p>`
        : "";
    const waitingNote = waiting
        ? `<p class="trust-note">${icon("clock", "ico-sm")} ${waiting} ${waiting === 1 ? "change is" : "changes are"} still waiting to save. ${waiting === 1 ? "It's" : "They're"} in the file too.</p>`
        : "";
    openDetailSheet("Download my data", `
        <div class="trust-sheet">
            <p class="trust-lead">A full copy of everything Wealth Planner keeps about you, in one file that's yours to keep or move to another app.</p>
            ${list ? `<ul class="trust-counts">${list}<li><span>Settings on this phone</span><strong>${icon("check", "ico-sm")}</strong></li></ul>` : `<p class="trust-note">Nothing saved yet. Add an account or some activity first.</p>`}
            ${testNote}${waitingNote}
            <div class="trust-actions">
                <button type="button" class="btn-primary" onclick="downloadMyData('json')">${icon("download")}<span>Everything</span><small>.json</small></button>
                <button type="button" class="btn-secondary" onclick="downloadMyData('csv')" ${activity && activity.count ? "" : "disabled"}>${icon("file-text")}<span>Activity for a spreadsheet</span><small>.csv</small></button>
            </div>
            <ul class="trust-points">
                <li>${icon("shield-check", "ico-sm")}<span>Made on this phone. Nothing is sent anywhere, and it works offline.</span></li>
                <li>${icon("key-round", "ico-sm")}<span>Your access key and app lock PIN are never in the file.</span></li>
                <li>${icon("info", "ico-sm")}<span>The file has all your numbers, so keep it somewhere private. Privacy laws such as the Philippines' Data Privacy Act and Europe's GDPR give you the right to this copy.</span></li>
            </ul>
        </div>`);
}

// ---------- 2. We never ask for your bank password ----------

const BANK_PASSWORD_PROMISE = "We never ask for your bank password.";
const BANK_PASSWORD_PROMISE_DETAIL =
    "Wealth Planner never connects to your bank or e-wallet. You type, scan or import your own numbers, "
    + "so we never need your bank login, PIN or one-time code. If anyone asks for them in our name, it isn't us.";

// A card: on the welcome screen ("card") or a slim line ("line").
function renderBankPasswordPromise(variant = "card") {
    if (variant === "line") {
        return `<p class="trust-promise-line">${icon("shield-check", "ico-sm")}<span>${escapeHtml(BANK_PASSWORD_PROMISE)}</span></p>`;
    }
    return `<div class="trust-promise">
        <span class="trust-promise-icon">${icon("shield-check")}</span>
        <span class="trust-promise-text">
            <strong>${escapeHtml(BANK_PASSWORD_PROMISE)}</strong>
            <span>${escapeHtml(BANK_PASSWORD_PROMISE_DETAIL)}</span>
        </span>
    </div>`;
}

// ---------- 3. Not financial advice ----------

function openAdviceNotice() {
    if (typeof closeSettings === "function") closeSettings();
    const points = ADVICE_NOTICE_POINTS.map(([iconName, title, text]) => `
        <li>${icon(iconName, "ico-sm")}<span><strong>${escapeHtml(title)}</strong>${escapeHtml(text)}</span></li>`).join("");
    openDetailSheet("About the advice", `
        <div class="trust-sheet">
            <p class="trust-lead">${escapeHtml(ADVICE_NOTICE_FULL)}</p>
            <ul class="trust-points roomy">${points}</ul>
        </div>`);
}

// The short notice with an "About the advice" link, for the
// places advice is given.
function renderAdviceNoticeLine(extraClass = "") {
    return `<p class="advice-notice-line ${extraClass}">${escapeHtml(ADVICE_NOTICE_SHORT)}
        <button type="button" class="term-link advice-notice-link" onclick="openAdviceNotice()">About the advice</button></p>`;
}

// The footer at the bottom of every tab: both promises.
function renderTrustFooter() {
    const box = document.getElementById("trustFooter");
    if (!box) return;
    box.innerHTML = `${renderBankPasswordPromise("line")}${renderAdviceNoticeLine("in-footer")}`;
}

if (typeof document !== "undefined" && document.addEventListener) {
    document.addEventListener("DOMContentLoaded", () => renderTrustFooter());
}
