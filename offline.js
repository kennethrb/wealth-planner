/**
 * ============================================================
 * OFFLINE-FIRST: WORK ON THE PHONE, SYNC IN THE BACKGROUND
 * ============================================================
 *
 * The phone keeps a copy of the Sheet (app.js, "saved copy"), so
 * every screen opens from it at once. This file adds:
 *
 * 1. Fetch only what changed. A save asks Code.gs to send back
 *    what it changed (one activity row, or the one tab a save
 *    touched). The copy is patched with that, and the screen
 *    redraws without reloading the whole Sheet. With an older
 *    Code.gs the answer has no changes and the app reloads
 *    everything, exactly as before.
 *
 * 2. Saves made offline wait on the phone. Adding or deleting an
 *    activity and advice Done / Later / Skip happen on screen at
 *    once (saving.js). Without a connection they wait here, in
 *    order, and go to the Sheet by themselves once the phone is
 *    back online. Each new activity carries an ID made on the
 *    phone, so sending it twice can't add it twice.
 *
 * 3. A small status in the header: "Offline", "3 waiting" (tap
 *    to send now), then "All saved".
 *
 * Forms that change accounts, goals, bills, categories or a
 * balance still wait for the Sheet with a spinning button: they
 * are the ones where a clash or a mistake costs the most.
 *
 * The Sheet stays the source of truth: after every full reload
 * the copy is the Sheet's answer, plus only the saves still
 * waiting on this phone.
 * ============================================================
 */

// ---------- Saves Code.gs can answer with what changed ----------

// The same list as SAVE_CHANGES in Code.gs.
const WP_SAVE_ACTIONS = [
    "addTransaction", "updateTransaction", "deleteTransaction",
    "generateBills", "generateSingleBill",
    "addAccount", "updateAccount", "archiveAccount", "deleteAccount",
    "addGoal", "updateGoal", "markGoalFunded", "graduateGoal", "archiveGoal", "deleteGoal",
    "addCategory", "updateCategory", "deleteCategory",
    "addRecurringBill", "updateRecurringBill", "deleteRecurringBill",
    "addAdvisorMemory", "updateAdvisorMemory", "saveAdvisorRecommendations", "recordAdvisorOutcomes",
    "saveMonthlyPlan", "updateMonthlyPlanStep",
    "saveDebtSetup", "saveBillArrived"
];

const WP_TABLES = ["accounts", "categories", "goals", "transactions", "recurringBills", "advisorMemory", "monthlyPlans"];

// Set once this Sheet's Code.gs has answered a save with its
// changes: from then on activity IDs made on the phone are
// trusted to stop doubles (see mergeLocalActivity in saving.js).
const WP_SHEET_FEATURES_KEY = "wpSheetSendsChanges";

function sheetSendsChanges() {
    try {
        return localStorage.getItem(WP_SHEET_FEATURES_KEY) === "1";
    } catch (error) {
        return false;
    }
}

// ---------- The Sheet's copy, kept clean ----------
// wpServerData is the Sheet's last answer plus the changes saves
// sent back since. It never holds activity that is only on this
// phone; appData (what screens draw) is built from it each time.

let wpServerData = null;
let wpServerDataMode = "";
let wpChangeSeq = 0;
let wpChangeLog = [];
// Changes the copy has but appData doesn't yet.
let wpChangesWaiting = false;
// A save answered without its changes (older Code.gs): the next
// loadData must reload everything.
let wpNeedsFullReload = false;

function cloneData(data) {
    return JSON.parse(JSON.stringify(data));
}

function applyChangesTo(data, changes) {
    (changes || []).forEach(change => {
        if (!change || WP_TABLES.indexOf(change.table) < 0) return;
        if (Array.isArray(change.rows)) {
            data[change.table] = change.rows;
            return;
        }
        const key = change.key || "id";
        let list = Array.isArray(data[change.table]) ? data[change.table] : (data[change.table] = []);
        if (Array.isArray(change.remove) && change.remove.length) {
            const gone = new Set(change.remove.map(String));
            list = data[change.table] = list.filter(row => !gone.has(String(row && row[key])));
        }
        (change.upsert || []).forEach(row => {
            const index = list.findIndex(item => String(item && item[key]) === String(row[key]));
            if (index >= 0) list[index] = row;
            else list.push(row);
        });
    });
    return data;
}

// The saved copy as it came off this device at start-up.
function rememberSavedCopy(text) {
    try {
        wpServerData = JSON.parse(text);
        wpServerDataMode = appMode;
    } catch (error) {
        wpServerData = null;
    }
}

function currentChangeSeq() {
    return wpChangeSeq;
}

// A full reload came back. Changes from saves that answered after
// it left are put back on top, so a slow reload can't undo them.
// Returns { data, text } for appData and the saved copy.
function rememberFullLoad(result, text, sentAtSeq) {
    const later = wpChangeLog.filter(entry => entry.seq > sentAtSeq && entry.mode === appMode);
    wpChangeLog = later;
    wpNeedsFullReload = false;
    wpChangesWaiting = false;
    if (later.length) {
        later.forEach(entry => applyChangesTo(result, entry.changes));
        text = JSON.stringify(result);
    }
    wpServerData = JSON.parse(text);
    wpServerDataMode = appMode;
    return { data: result, text };
}

function recordServerChanges(changes, mode) {
    wpChangeSeq += 1;
    wpChangeLog.push({ seq: wpChangeSeq, mode, changes });
    if (wpChangeLog.length > 100) wpChangeLog = wpChangeLog.slice(-100);
    try {
        localStorage.setItem(WP_SHEET_FEATURES_KEY, "1");
    } catch (error) {
        // Storage blocked: only the duplicate check falls back.
    }
    if (!wpServerData || wpServerDataMode !== mode || mode !== appMode) return;
    applyChangesTo(wpServerData, changes);
    wpChangesWaiting = true;
    // The copy on this phone stays current too, so the next open
    // already shows this save.
    if (typeof writeSavedAppData === "function") writeSavedAppData(JSON.stringify(wpServerData));
}

// For loadData (app.js) after a save. Returns the patched copy
// when every save since the last reload sent back its changes,
// "same" when nothing was saved since, or null for "reload all"
// (no copy yet, or a save from an older Code.gs).
function takeWaitingChanges() {
    if (wpNeedsFullReload || !wpServerData || wpServerDataMode !== appMode) return null;
    if (!wpChangesWaiting) return "same";
    wpChangesWaiting = false;
    return cloneData(wpServerData);
}

// A full reload has left: a later save that wants one can wait
// for it instead of starting another. Put back if it fails.
function noteFullLoad(started, ok) {
    if (started) wpNeedsFullReload = false;
    else if (!ok) wpNeedsFullReload = true;
}

function forgetServerData() {
    wpServerData = null;
    wpServerDataMode = "";
    wpChangeLog = [];
    wpChangesWaiting = false;
}

// ---------- Connection ----------

let wpOffline = typeof navigator !== "undefined" && navigator.onLine === false;
let wpLastConnectionError = 0;

function isOffline() {
    return wpOffline || (typeof navigator !== "undefined" && navigator.onLine === false);
}

// True when the last save failed because the Sheet couldn't be
// reached (rather than the Sheet saying no).
function lastSaveLostConnection() {
    return isOffline() || Date.now() - wpLastConnectionError < 10000;
}

// Every call to the Sheet passes here: saves ask for their changes
// and the answer is recorded before the caller sees it.
if (typeof apiPost === "function") {
    const postToSheet = apiPost;
    // eslint-disable-next-line no-global-assign
    apiPost = async function (action, params = {}) {
        // Any call that isn't a read changes the Sheet.
        const isSave = !/^get/.test(action);
        const asksForChanges = WP_SAVE_ACTIONS.indexOf(action) >= 0;
        const mode = params.mode || appMode;
        let response;
        try {
            response = await postToSheet(action, asksForChanges ? { ...params, returnChanges: "1" } : params);
        } catch (error) {
            wpLastConnectionError = Date.now();
            if (!wpOffline) {
                wpOffline = true;
                updateOutboxPill();
            }
            throw error;
        }
        if (wpOffline) {
            wpOffline = false;
            updateOutboxPill();
        }
        if (!isSave || !response || typeof response.text !== "function") return response;
        const text = await response.text();
        try {
            const result = JSON.parse(text);
            const saved = result && !result.accessDenied && result.success !== false && !result.error;
            if (saved && Array.isArray(result.changes)) recordServerChanges(result.changes, mode);
            else if (saved) wpNeedsFullReload = true;
        } catch (error) {
            wpNeedsFullReload = true;
        }
        return new Response(text, { headers: { "Content-Type": "application/json" } });
    };
}

// ---------- Saves waiting on this phone ----------
// { id, action, params, label, at }. New activity waits in
// saving.js (wpLocalActivity) instead, where it shows in the list.

const WP_OUTBOX_KEY = "wpOutbox";
let wpOutbox = readOutbox();
let wpSyncing = false;

function readOutbox() {
    try {
        const list = JSON.parse(localStorage.getItem(WP_OUTBOX_KEY) || "[]");
        return Array.isArray(list) ? list : [];
    } catch (error) {
        return [];
    }
}

function writeOutbox() {
    try {
        if (wpOutbox.length) localStorage.setItem(WP_OUTBOX_KEY, JSON.stringify(wpOutbox));
        else localStorage.removeItem(WP_OUTBOX_KEY);
    } catch (error) {
        // Storage blocked: kept for this visit only.
    }
}

function newClientId() {
    try {
        if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
    } catch (error) {
        // Fall through to the plain version.
    }
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, char => {
        const n = Math.floor(Math.random() * 16);
        return (char === "x" ? n : (n & 0x3) | 0x8).toString(16);
    });
}

function queueOfflineSave(action, params, label) {
    // A newer change to the same advice replaces the older one.
    if (action === "updateAdvisorMemory") {
        wpOutbox = wpOutbox.filter(item => !(item.action === action &&
            item.params.recommendationId === params.recommendationId && item.params.mode === params.mode));
    }
    const entry = { id: newClientId(), action, params: { ...params }, label: label || "", at: Date.now() };
    wpOutbox.push(entry);
    writeOutbox();
    updateOutboxPill();
    return entry;
}

function cancelOfflineSave(match) {
    const before = wpOutbox.length;
    wpOutbox = wpOutbox.filter(item => !match(item));
    if (wpOutbox.length !== before) {
        writeOutbox();
        updateOutboxPill();
        return true;
    }
    return false;
}

function isDeleteWaiting(transactionId) {
    return wpOutbox.some(item => item.action === "deleteTransaction" &&
        item.params.mode === appMode && item.params.id === transactionId);
}

// Called by applyAppData (app.js) after the Sheet's rows are in:
// the saves still waiting here stay on screen.
function applyWaitingSaves() {
    if (typeof appData === "undefined") return;
    wpOutbox.forEach(item => {
        if (item.params.mode !== appMode) return;
        if (item.action === "deleteTransaction") {
            appData.transactions = (appData.transactions || []).filter(tx =>
                (tx.transactionId || tx["Transaction ID"]) !== item.params.id);
        } else if (item.action === "updateAdvisorMemory") {
            const record = (appData.advisorMemory || []).find(rec => rec.recommendationId === item.params.recommendationId);
            if (record) {
                record.status = item.params.status;
                record.statusDate = new Date(item.at).toISOString();
            }
        }
    });
}

function countWaitingSaves() {
    const local = typeof wpLocalActivity !== "undefined"
        ? wpLocalActivity.filter(entry => entry.state !== "saving").length
        : 0;
    return wpOutbox.length + local;
}

// Sends everything waiting, oldest first. Stops at the first
// connection problem; a save the Sheet refuses is dropped with a
// message (the Sheet's own copy then shows again).
async function syncWaitingSaves({ quiet = false } = {}) {
    if (wpSyncing) return false;
    const localWaiting = typeof wpLocalActivity !== "undefined"
        ? wpLocalActivity.filter(entry => entry.state === "waiting" && entry.mode === appMode)
        : [];
    const outbox = wpOutbox.filter(item => item.params.mode === appMode);
    if (!localWaiting.length && !outbox.length) return true;
    if (isOffline() && quiet) return false;

    wpSyncing = true;
    updateOutboxPill();
    let sent = 0;
    let lostConnection = false;
    try {
        for (const entry of localWaiting) {
            if (!wpLocalActivity.includes(entry) || entry.state !== "waiting") continue;
            const ok = await sendLocalActivity(entry, { quiet: true });
            if (ok) sent += 1;
            else if (entry.state === "waiting") { lostConnection = true; break; }
        }
        if (!lostConnection) {
            for (const item of outbox) {
                if (!wpOutbox.includes(item)) continue;
                try {
                    await apiSave(item.action, item.params);
                    sent += 1;
                } catch (error) {
                    if (isConnectionError(error)) { lostConnection = true; break; }
                    // Deleting something already gone is fine.
                    if (!(item.action === "deleteTransaction" && /not found/i.test(String(error.message)))) {
                        wpNeedsFullReload = true;
                        if (typeof showStatus === "function") {
                            showStatus(`Your sheet didn't take a change made offline${item.label ? ` (${escapeHtml(item.label)})` : ""}. Showing what your sheet has.`, "warning");
                        }
                    } else {
                        sent += 1;
                    }
                }
                wpOutbox = wpOutbox.filter(other => other !== item);
                writeOutbox();
                if (item.action === "deleteTransaction" && typeof wpDeletingActivity !== "undefined") {
                    wpDeletingActivity.delete(item.params.id);
                }
            }
        }
    } finally {
        wpSyncing = false;
    }
    updateOutboxPill(!lostConnection && sent > 0);
    if (sent > 0 && typeof refreshAfterSave === "function") await refreshAfterSave();
    if (lostConnection && !quiet && typeof showStatus === "function") {
        showStatus("Still offline. Your changes are safe on this phone and will save when you're back online.", "info");
    }
    return !lostConnection;
}

// ---------- Header status: Offline / 3 waiting / All saved ----------

let wpAllSavedTimer = null;

function updateOutboxPill(justFinished = false) {
    if (typeof document === "undefined" || !document.querySelector) return;
    const actions = document.querySelector(".hero-actions");
    if (!actions) return;
    let pill = document.querySelector(".outbox-pill");
    if (!pill && typeof actions.insertAdjacentHTML === "function") {
        actions.insertAdjacentHTML("afterbegin",
            `<button type="button" class="outbox-pill" onclick="tapOutboxPill()" aria-live="polite"></button>`);
        pill = document.querySelector(".outbox-pill");
    }
    if (!pill || !pill.classList) return;
    const waiting = countWaitingSaves();
    let html = "";
    let state = "";
    if (wpSyncing && waiting) {
        state = "is-syncing";
        html = `${icon("loader-circle", "ico-sm spin")}<span>Saving ${waiting}</span>`;
    } else if (waiting) {
        state = "is-waiting";
        html = `${icon("clock", "ico-sm")}<span>${waiting} waiting</span>`;
    } else if (isOffline()) {
        state = "is-offline";
        html = `<span class="outbox-dot" aria-hidden="true"></span><span>Offline</span>`;
    } else if (justFinished) {
        state = "is-done";
        html = `${icon("circle-check", "ico-sm")}<span>All saved</span>`;
        clearTimeout(wpAllSavedTimer);
        wpAllSavedTimer = setTimeout(() => updateOutboxPill(), 2500);
    }
    pill.className = `outbox-pill ${state}`.trim();
    if (document.body && document.body.classList) {
        document.body.classList.toggle("wp-has-outbox", state === "is-waiting" || state === "is-syncing");
    }
    pill.innerHTML = html;
    pill.setAttribute("aria-label", waiting
        ? `${waiting} ${waiting === 1 ? "change" : "changes"} waiting to save. Tap to save now.`
        : (isOffline() ? "Offline. Changes save when you're back online." : "All saved"));
}

function tapOutboxPill() {
    if (countWaitingSaves() && !isOffline()) {
        syncWaitingSaves();
        return;
    }
    if (typeof showStatus === "function") {
        showStatus(isOffline()
            ? "You're offline. You can keep adding activity; it saves by itself when you're back online."
            : "Everything is saved to your sheet.", "info");
    }
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("online", () => {
        wpOffline = false;
        updateOutboxPill();
        // Fresh numbers first (so nothing is sent twice), then the
        // waiting saves.
        if (typeof loadData === "function" && typeof showingSavedData !== "undefined") {
            loadData({ full: true }).then(outcome => {
                if (outcome === "changed" && typeof refreshUI === "function") refreshUI();
                syncWaitingSaves({ quiet: true });
            });
        }
    });
    window.addEventListener("offline", () => {
        wpOffline = true;
        updateOutboxPill();
    });
}

if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible" && countWaitingSaves() && !isOffline()) {
            syncWaitingSaves({ quiet: true });
        }
    });
}

// ---------- Removing your data from this phone ----------

const WP_DEVICE_DATA_KEYS = [
    "wpUnsavedActivity", WP_OUTBOX_KEY, WP_SHEET_FEATURES_KEY, "wpStatementInbox"
];

// Removes the copy of your money data, saves still waiting, and
// the access key from this browser. Your Sheet is not touched.
function clearDeviceData() {
    try {
        const names = new Set([...WP_DEVICE_DATA_KEYS, "wpDataCache:TEST", "wpDataCache:PERSONAL"]);
        Object.keys(localStorage)
            .filter(name => name.indexOf("wpDataCache:") === 0)
            .forEach(name => names.add(name));
        names.forEach(name => localStorage.removeItem(name));
    } catch (error) {
        // Storage blocked: nothing was kept either.
    }
    if (typeof storeAccessKey === "function") storeAccessKey("");
    wpOutbox = [];
    if (typeof wpLocalActivity !== "undefined") wpLocalActivity = [];
    forgetServerData();
}

async function confirmClearDeviceData() {
    const waiting = countWaitingSaves();
    const message = waiting
        ? `${waiting} ${waiting === 1 ? "change hasn't" : "changes haven't"} reached your sheet yet and will be lost. This removes your numbers and access key from this phone. Your sheet stays as it is.`
        : "This removes your numbers, anything not yet saved and your access key from this phone. Your sheet stays as it is. You'll be asked for the access key next time.";
    const ok = typeof showConfirmDialog === "function"
        ? await showConfirmDialog("Remove your data from this phone?", message)
        : true;
    if (!ok) return false;
    clearDeviceData();
    if (typeof location !== "undefined" && typeof location.reload === "function") location.reload();
    return true;
}
