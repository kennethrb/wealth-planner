/**
 * ============================================================
 * SAVING AND LOADING STATES
 * ============================================================
 *
 * Every save goes to the Google Sheet through Apps Script, which
 * takes a few seconds. This file decides what the person sees
 * while that happens, in one of three ways:
 *
 * 1. Instant: the screen changes at once and the save runs in
 *    the background (adding an expense, deleting an activity,
 *    advice Done / Later / Skip, payday Done). A failed save
 *    says so and offers Retry; a delete offers Undo.
 *
 * 2. Visible saving: the Sheet has to answer first (accounts,
 *    goals, bills, categories, edits). The button spins, the
 *    form locks so a second tap can't save twice, and the form
 *    closes once it's saved. If it fails, the form stays open
 *    with everything typed and a "Try again" button.
 *
 * 3. Progress: several saves in a row ("Adding 4 of 12…").
 *
 * Plus a thin line at the top while anything talks to the
 * Sheet, an "Updating" pill while fresh numbers load in the
 * background, skeletons on a first open, and a warning before
 * leaving the page with a save still running.
 *
 * Nothing here changes what is saved or how advice is worked
 * out; it only changes what the screen shows meanwhile.
 * ============================================================
 */

// ---------- Talking to the Sheet ----------

let wpReadsInFlight = 0;
let wpSavesInFlight = 0;
// True once the first screen is drawn: from then on a reload is
// a background refresh ("Updating"), not a first load.
let wpScreenReady = false;

const WP_READ_ACTIONS = ["getAllData"];

function wpBody() {
    return typeof document !== "undefined" && document.body && document.body.classList
        ? document.body
        : null;
}

function updateSyncIndicators() {
    const body = wpBody();
    if (!body) return;
    ensureSyncIndicators();
    body.classList.toggle("wp-syncing", wpReadsInFlight + wpSavesInFlight > 0);
    body.classList.toggle("wp-updating", wpScreenReady && wpReadsInFlight > 0);
}

// The top line and the header pill are added once, by script,
// so index.html stays as it is.
function ensureSyncIndicators() {
    if (typeof document === "undefined" || !document.getElementById) return;
    if (document.querySelector && document.querySelector(".sync-line")) return;
    const body = wpBody();
    if (!body || typeof body.insertAdjacentHTML !== "function") return;
    body.insertAdjacentHTML("afterbegin", `<div class="sync-line" aria-hidden="true"><i></i></div>`);
    const actions = document.querySelector(".hero-actions");
    if (actions && typeof actions.insertAdjacentHTML === "function") {
        actions.insertAdjacentHTML("afterbegin",
            `<span class="sync-pill" role="status" aria-live="polite">${icon("loader-circle", "ico-sm spin")}<span>Updating</span></span>`);
    }
}

if (typeof apiPost === "function") {
    const sendToSheet = apiPost;
    // eslint-disable-next-line no-global-assign
    apiPost = async function (action, params) {
        const isRead = WP_READ_ACTIONS.includes(action);
        if (isRead) wpReadsInFlight += 1; else wpSavesInFlight += 1;
        updateSyncIndicators();
        try {
            return await sendToSheet(action, params);
        } finally {
            if (isRead) wpReadsInFlight -= 1; else wpSavesInFlight -= 1;
            updateSyncIndicators();
        }
    };
}

function markScreenReady() {
    wpScreenReady = true;
    updateSyncIndicators();
}

// Saves one thing and returns the Sheet's answer. Throws when the
// Sheet can't be reached or says it didn't save, so every caller
// can show a clear failure instead of carrying on silently.
async function apiSave(action, params = {}) {
    const response = await apiPost(action, params);
    let result = {};
    try {
        result = response && typeof response.json === "function" ? await response.json() : (response || {});
    } catch (error) {
        throw new Error("The sheet sent back an answer we couldn't read.");
    }
    if (!result || result.success === false || result.accessDenied || (result.error && result.success !== true)) {
        throw new Error((result && (result.error || result.message)) || "Not saved");
    }
    return result;
}

function isConnectionError(error) {
    const text = String(error && (error.message || error) || "");
    return (error && error.name === "TypeError") || /fetch|network|load failed|offline/i.test(text);
}

function describeSaveError(error) {
    if (isConnectionError(error) || (typeof navigator !== "undefined" && navigator.onLine === false)) {
        return "Couldn't reach your sheet. Everything you typed is still here.";
    }
    const reason = String(error && error.message || "").trim();
    return reason && reason !== "Not saved"
        ? `Your sheet didn't save it: ${reason}`
        : "Your sheet didn't save it. Everything you typed is still here.";
}

// After a save: bring in the Sheet's copy without holding up the
// screen. The top line shows meanwhile; the redraw waits until no
// form is open so it can't disturb typing.
async function refreshAfterSave() {
    if (typeof loadData !== "function") return;
    const outcome = await loadData();
    if (outcome === "stale") return;
    if (typeof whenUserIdle === "function") await whenUserIdle();
    if (typeof refreshUI === "function") await refreshUI();
}

// ---------- Toasts with an action (Undo, Retry) ----------

const wpToastActions = {};
let wpToastSeq = 0;

function showActionToast(message, type, actionLabel, onAction, duration = 6000) {
    if (typeof showStatus !== "function") return;
    const id = `t${++wpToastSeq}`;
    Object.keys(wpToastActions).forEach(key => delete wpToastActions[key]);
    wpToastActions[id] = onAction;
    showStatus(`${message} <button type="button" class="status-action" onclick="runToastAction('${id}')">${escapeHtml(actionLabel)}</button>`, type);
    // Longer than a plain toast, so there is time to tap Undo.
    const status = document.getElementById && document.getElementById("globalStatus");
    if (status && status.style && typeof setTimeout === "function") {
        clearTimeout(status.timeoutId);
        status.timeoutId = setTimeout(() => {
            if (status.classList) status.classList.add("hide");
            setTimeout(() => {
                status.style.display = "none";
                if (status.classList) status.classList.remove("hide");
            }, 300);
        }, duration);
    }
}

function runToastAction(id) {
    const action = wpToastActions[id];
    delete wpToastActions[id];
    const status = document.getElementById("globalStatus");
    if (status && status.style) status.style.display = "none";
    if (typeof action === "function") action();
}

// ---------- Visible saving: button, form lock, retry ----------

function setButtonBusy(button, busy, label = "Saving…") {
    if (!button || !button.dataset) return;
    if (busy) {
        if (button.dataset.idleHtml === undefined) button.dataset.idleHtml = button.innerHTML;
        button.disabled = true;
        if (button.classList) button.classList.add("is-busy");
        if (button.setAttribute) button.setAttribute("aria-busy", "true");
        button.innerHTML = `${icon("loader-circle", "spin")}<span>${escapeHtml(label)}</span>`;
        return;
    }
    button.disabled = false;
    if (button.classList) button.classList.remove("is-busy");
    if (button.removeAttribute) button.removeAttribute("aria-busy");
    if (button.dataset.idleHtml !== undefined) {
        button.innerHTML = button.dataset.idleHtml;
        delete button.dataset.idleHtml;
    }
}

function isButtonBusy(button) {
    return !!(button && button.classList && button.classList.contains("is-busy"));
}

// Fields can't be changed while saving; their values stay.
function lockScope(scope, locked) {
    if (!scope || !scope.querySelectorAll) return;
    if (scope.classList) scope.classList.toggle("is-saving", locked);
    if (scope.setAttribute) {
        if (locked) scope.setAttribute("aria-busy", "true");
        else scope.removeAttribute("aria-busy");
    }
    scope.querySelectorAll("input, select, textarea").forEach(field => {
        if (locked) {
            if (field.dataset.wpLocked) return;
            field.dataset.wpLocked = field.disabled ? "was-disabled" : "1";
            field.disabled = true;
        } else if (field.dataset.wpLocked) {
            if (field.dataset.wpLocked !== "was-disabled") field.disabled = false;
            delete field.dataset.wpLocked;
        }
    });
}

function findSaveScope(button) {
    if (!button || typeof button.closest !== "function") return null;
    return button.closest(".modal-content, .confirm-card, .setup-card, .sheet-body, form, .modal-overlay, .card") || null;
}

function clearSaveError(scope) {
    if (!scope || !scope.querySelectorAll) return;
    scope.querySelectorAll(".save-error").forEach(box => box.remove());
    scope.querySelectorAll("[data-wp-retry]").forEach(button => {
        if (button.dataset.idleHtml !== undefined) button.innerHTML = button.dataset.idleHtml;
        delete button.dataset.idleHtml;
        delete button.dataset.wpRetry;
    });
}

function showSaveError(scope, button, message) {
    if (!scope || typeof document === "undefined" || !document.createElement) {
        if (typeof showStatus === "function") showStatus(`Not saved yet. ${message}`, "error");
        return;
    }
    clearSaveError(scope);
    const box = document.createElement("div");
    box.className = "save-error";
    box.setAttribute("role", "alert");
    box.innerHTML = `${icon("triangle-alert", "ico-sm")}<div><strong>Not saved yet</strong><span>${escapeHtml(message)}</span></div>`;
    const anchor = button && typeof button.closest === "function"
        ? (button.closest(".form-actions, .sheet-actions, .confirm-actions, .modal-actions, .setup-actions") || button)
        : null;
    if (anchor && anchor.parentNode && scope.contains && scope.contains(anchor)) {
        anchor.parentNode.insertBefore(box, anchor);
    } else if (scope.appendChild) {
        scope.appendChild(box);
    }
    if (button && button.dataset) {
        button.dataset.idleHtml = button.innerHTML;
        button.dataset.wpRetry = "1";
        button.innerHTML = `${icon("refresh-cw")}<span>Try again</span>`;
    }
    // Bring the message and the button into view together.
    const target = button || box;
    if (target && typeof target.scrollIntoView === "function") {
        target.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
    watchScopeClose(scope);
}

// Closing the form clears the failure, so it opens fresh next time.
function watchScopeClose(scope) {
    if (typeof MutationObserver === "undefined" || !scope || scope.dataset?.wpWatched) return;
    const overlay = scope.closest ? scope.closest(".modal-overlay, .modal, .confirm-modal, .setup-overlay, .detail-sheet") : null;
    if (!overlay) return;
    scope.dataset.wpWatched = "1";
    new MutationObserver(() => {
        if (!overlay.classList.contains("show")) clearSaveError(scope);
    }).observe(overlay, { attributes: true, attributeFilter: ["class"] });
}

// Runs one save with the button spinning and the form locked.
// Resolves { ok, value } or { ok: false, error }; a second tap
// while saving is ignored ({ busy: true }).
const wpSavesByKey = new Set();

async function runVisibleSave({ button, scope, label = "Saving…", key, save }) {
    const guard = key || (button && button.id) || null;
    if (isButtonBusy(button) || (guard && wpSavesByKey.has(guard))) return { ok: false, busy: true };
    if (guard) wpSavesByKey.add(guard);
    const area = scope || findSaveScope(button);
    clearSaveError(area);
    setButtonBusy(button, true, label);
    lockScope(area, true);
    try {
        const value = await save();
        return { ok: true, value };
    } catch (error) {
        console.error("Save failed:", error);
        setButtonBusy(button, false);
        lockScope(area, false);
        showSaveError(area, button, describeSaveError(error));
        return { ok: false, error };
    } finally {
        if (guard) wpSavesByKey.delete(guard);
        if (button && isButtonBusy(button)) setButtonBusy(button, false);
        lockScope(area, false);
    }
}

// A button found by its onclick, for forms without an id.
function findButton(selector) {
    return typeof document !== "undefined" && document.querySelector ? document.querySelector(selector) : null;
}

// ---------- Progress: several saves in a row ----------

function setButtonProgress(button, done, total, verb = "Adding") {
    if (!button || !button.dataset) return;
    if (button.dataset.idleHtml === undefined) button.dataset.idleHtml = button.innerHTML;
    button.disabled = true;
    if (button.classList) button.classList.add("is-busy", "has-progress");
    if (button.setAttribute) button.setAttribute("aria-busy", "true");
    const share = total ? Math.round((done / total) * 100) : 0;
    button.innerHTML = `${icon("loader-circle", "spin")}<span>${escapeHtml(verb)} ${Math.min(done + 1, total)} of ${total}…</span><span class="button-progress" aria-hidden="true"><i style="width:${share}%"></i></span>`;
}

function clearButtonProgress(button) {
    if (!button) return;
    if (button.classList) button.classList.remove("has-progress");
    setButtonBusy(button, false);
}

// ---------- Instant activity: shows now, saves in background ----------

// Activities not yet in the Sheet: { tempId, mode, payload, state }
// where state is "saving", "waiting" (no connection: it goes by
// itself once back online, offline.js) or "failed" (the Sheet said
// no: tap to retry). All are kept on this device so a reload
// doesn't lose them. payload.id is made on the phone, so the Sheet
// can tell a retry from a new activity.
const WP_LOCAL_ACTIVITY_KEY = "wpUnsavedActivity";
let wpLocalActivity = readLocalActivity();
// Activities being deleted: hidden even if a reload still has them.
const wpDeletingActivity = new Set();

function readLocalActivity() {
    try {
        const list = JSON.parse(localStorage.getItem(WP_LOCAL_ACTIVITY_KEY) || "[]");
        // A save still running when the page closed may or may not
        // have reached the Sheet: it waits to be sent again, and
        // drops out by itself if the Sheet has it
        // (mergeLocalActivity).
        return Array.isArray(list)
            ? list.map(entry => ({ ...entry, state: entry.state === "failed" ? "failed" : "waiting" }))
            : [];
    } catch (error) {
        return [];
    }
}

function writeLocalActivity() {
    try {
        if (wpLocalActivity.length) {
            localStorage.setItem(WP_LOCAL_ACTIVITY_KEY, JSON.stringify(wpLocalActivity.map(entry => ({
                tempId: entry.tempId, mode: entry.mode, payload: entry.payload, state: entry.state,
                statementItemId: entry.statementItemId || ""
            }))));
        } else {
            localStorage.removeItem(WP_LOCAL_ACTIVITY_KEY);
        }
    } catch (error) {
        // Storage blocked: kept for this visit only.
    }
}

function isLocalActivityId(id) {
    return String(id || "").indexOf("local-") === 0;
}

function findAccountName(accountId) {
    const account = (appData.accounts || []).find(item => item.accountId === accountId);
    return account ? (account.accountName || account.name || "") : "";
}

function buildLocalTransaction(entry) {
    const p = entry.payload || {};
    return {
        transactionId: entry.tempId,
        "Transaction ID": entry.tempId,
        Date: p.date ? `${p.date}T00:00:00` : new Date().toISOString(),
        Amount: Number(p.amount || 0),
        Details: p.details || "",
        Account: findAccountName(p.account),
        accountId: p.account || "",
        budgetType: p.budgetType || "",
        "Budget Type": p.budgetType || "",
        budgetPosition: p.budgetPosition || "",
        transferToAccount: findAccountName(p.transferToAccount),
        transferToAccountId: p.transferToAccount || "",
        recurringBillId: p.recurringBillId || "",
        _saveState: entry.state
    };
}

function toInputDate(value) {
    const date = value instanceof Date ? value : new Date(value);
    if (isNaN(date.getTime())) return "";
    const pad = n => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function sameActivity(tx, payload) {
    // Same ID: the Sheet has this very activity.
    if (payload.id && (tx.transactionId || tx["Transaction ID"]) === payload.id) return true;
    // A Sheet that keeps phone-made IDs: only the ID counts, so two
    // identical coffees on one day both stay.
    if (payload.id && typeof sheetSendsChanges === "function" && sheetSendsChanges()) return false;
    return toInputDate(tx.Date || tx.date) === payload.date &&
        Math.abs(Number(tx.Amount || tx.amount || 0) - Number(payload.amount || 0)) < 0.005 &&
        String(tx.Details || tx.details || "").trim() === String(payload.details || "").trim() &&
        (tx.accountId || tx["Account ID"] || "") === (payload.account || "") &&
        !isLocalActivityId(tx.transactionId);
}

// Called by applyAppData (app.js) each time data comes in: keeps
// unsaved activity on screen and deleted activity off it.
function mergeLocalActivity() {
    if (typeof appData === "undefined") return;
    let list = appData.transactions || (appData.transactions = []);
    if (wpDeletingActivity.size) {
        list = appData.transactions = list.filter(tx => !wpDeletingActivity.has(tx.transactionId || tx["Transaction ID"]));
    }
    let changed = false;
    wpLocalActivity = wpLocalActivity.filter(entry => {
        // One not being sent that the Sheet turns out to have: it
        // got there.
        if (entry.state !== "saving" && list.some(tx => sameActivity(tx, entry.payload))) {
            changed = true;
            return false;
        }
        return true;
    });
    if (changed) writeLocalActivity();
    wpLocalActivity
        .filter(entry => entry.mode === appMode)
        .forEach(entry => {
            if (!list.some(tx => tx.transactionId === entry.tempId)) list.push(buildLocalTransaction(entry));
        });
}

function syncLocalTransaction(entry) {
    const tx = (appData.transactions || []).find(item => item.transactionId === entry.tempId);
    if (tx) tx._saveState = entry.state;
}

async function redrawAfterLocalChange() {
    if (typeof recalculateAccountBalances === "function") recalculateAccountBalances();
    if (typeof refreshUI === "function") await refreshUI();
}

function describeActivity(payload) {
    const amount = typeof formatCurrency === "function" ? formatCurrency(Number(payload.amount || 0)) : payload.amount;
    return `${payload.details || "Activity"} ${amount}`;
}

// Shows the activity at once and saves it in the background.
// options: successText, onSaved(result), statementItemId.
// Resolves true once saved, false if it failed (it then waits on
// the Activity list with "Not saved · tap to retry").
function saveActivityInstantly(payload, options = {}) {
    const entry = {
        tempId: `local-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
        mode: payload.mode || appMode,
        payload: { ...payload, id: payload.id || (typeof newClientId === "function" ? newClientId() : undefined) },
        state: "saving",
        statementItemId: options.statementItemId || "",
        options
    };
    wpLocalActivity.push(entry);
    writeLocalActivity();
    (appData.transactions || (appData.transactions = [])).push(buildLocalTransaction(entry));
    redrawAfterLocalChange();
    return sendLocalActivity(entry);
}

// Offline toasts: once per stretch offline, not once per item.
let wpOfflineToastShown = false;

async function sendLocalActivity(entry, { quiet = false } = {}) {
    if (!entry.payload.id && typeof newClientId === "function") entry.payload.id = newClientId();
    entry.state = "saving";
    syncLocalTransaction(entry);
    const options = entry.options || {};
    try {
        const result = await apiSave("addTransaction", entry.payload);
        wpLocalActivity = wpLocalActivity.filter(item => item !== entry);
        writeLocalActivity();
        // Keep the row where it is until the Sheet's copy arrives.
        const tx = (appData.transactions || []).find(item => item.transactionId === entry.tempId);
        if (tx) {
            delete tx._saveState;
            if (result && result.id) {
                tx.transactionId = result.id;
                tx["Transaction ID"] = result.id;
            }
        }
        if (typeof options.onSaved === "function") {
            try {
                await options.onSaved(result);
            } catch (error) {
                console.error("After-save step failed:", error);
            }
        }
        wpOfflineToastShown = false;
        if (typeof updateOutboxPill === "function") updateOutboxPill();
        if (quiet) return true;
        if (typeof showStatus === "function") {
            showStatus(escapeHtml(options.successText || `Saved: ${describeActivity(entry.payload)}`), "success");
        }
        refreshAfterSave();
        return true;
    } catch (error) {
        console.error("Saving activity failed:", error);
        const noConnection = isConnectionError(error) || (typeof isOffline === "function" && isOffline());
        entry.state = noConnection ? "waiting" : "failed";
        writeLocalActivity();
        syncLocalTransaction(entry);
        await redrawAfterLocalChange();
        if (typeof updateOutboxPill === "function") updateOutboxPill();
        if (noConnection) {
            if (!quiet && !wpOfflineToastShown && typeof showStatus === "function") {
                wpOfflineToastShown = true;
                showStatus(`You're offline. ${escapeHtml(entry.payload.details || "It")} is kept on this phone and saves by itself when you're back online.`, "info");
            }
            return false;
        }
        showActionToast(
            `Couldn't save ${escapeHtml(entry.payload.details || "that")} yet. ${isConnectionError(error) ? "Check your connection." : ""}`,
            "error", "Retry", () => retryLocalActivity(entry.tempId), 8000
        );
        return false;
    }
}

function retryLocalActivity(tempId) {
    const entry = wpLocalActivity.find(item => item.tempId === tempId);
    if (!entry || entry.state === "saving") return;
    wpOfflineToastShown = false;
    entry.state = "saving";
    syncLocalTransaction(entry);
    redrawAfterLocalChange();
    return sendLocalActivity(entry);
}

function removeLocalActivity(tempId) {
    const entry = wpLocalActivity.find(item => item.tempId === tempId);
    if (!entry) return;
    wpLocalActivity = wpLocalActivity.filter(item => item !== entry);
    writeLocalActivity();
    appData.transactions = (appData.transactions || []).filter(tx => tx.transactionId !== tempId);
    if (entry.statementItemId && typeof setStatementItem === "function") {
        setStatementItem(entry.statementItemId, { status: "todo" });
    }
    redrawAfterLocalChange();
    showActionToast(`Removed ${escapeHtml(entry.payload.details || "it")}`, "success", "Undo", () => {
        wpLocalActivity.push({ ...entry, state: "failed" });
        writeLocalActivity();
        if (entry.statementItemId && typeof setStatementItem === "function") {
            setStatementItem(entry.statementItemId, { status: "added" });
        }
        retryLocalActivity(entry.tempId);
    });
}

// A tap on an activity that isn't in the Sheet yet.
async function openLocalActivity(tempId) {
    const entry = wpLocalActivity.find(item => item.tempId === tempId);
    if (!entry) return;
    if (entry.state === "saving") {
        showStatus("Still saving this one…", "info");
        return;
    }
    const waiting = entry.state === "waiting";
    const retry = await showChoiceDialog(
        waiting ? "Waiting to save" : "Not saved yet",
        waiting
            ? `${describeActivity(entry.payload)} is on this phone and goes to your sheet by itself when you're online.`
            : `${describeActivity(entry.payload)} isn't in your sheet yet.`,
        waiting ? "Save now" : "Try again",
        "Remove it"
    );
    if (retry) retryLocalActivity(tempId);
    else removeLocalActivity(tempId);
}

// The confirm dialog with its own button words.
async function showChoiceDialog(title, message, okLabel, cancelLabel) {
    const ok = document.getElementById("confirmOk");
    const cancel = document.getElementById("confirmCancel");
    const before = ok && cancel ? [ok.textContent, cancel.textContent, ok.className] : null;
    if (before) {
        ok.textContent = okLabel;
        cancel.textContent = cancelLabel;
        ok.className = "btn-primary";
    }
    try {
        return await showConfirmDialog(title, message);
    } finally {
        if (before) {
            ok.textContent = before[0];
            cancel.textContent = before[1];
            ok.className = before[2];
        }
    }
}

// What an activity row shows while it isn't in the Sheet yet
// (transactions.js adds these to the row).
function getActivitySaveClass(tx) {
    if (!tx || !tx._saveState) return "";
    if (tx._saveState === "failed") return " is-unsaved";
    return tx._saveState === "waiting" ? " is-waiting" : " is-saving";
}

function getActivitySaveNote(tx) {
    if (!tx || !tx._saveState) return "";
    if (tx._saveState === "failed") {
        return `<span class="row-save-state is-failed">${icon("triangle-alert", "ico-sm")} Not saved · tap to retry</span>`;
    }
    if (tx._saveState === "waiting") {
        return `<span class="row-save-state is-waiting">${icon("clock", "ico-sm")} Saves when online</span>`;
    }
    return `<span class="row-save-state">${icon("loader-circle", "ico-sm spin")} Saving</span>`;
}

// The Sheet's activity as the payload that would add it again.
function activityPayloadFromTx(tx) {
    return {
        mode: appMode,
        date: toInputDate(tx.Date || tx.date),
        amount: String(Number(tx.Amount || tx.amount || 0)),
        details: tx.Details || tx.details || "",
        account: tx.accountId || tx["Account ID"] || "",
        budgetType: tx.budgetType || tx["Budget Type"] || "",
        budgetPosition: tx.budgetPosition || tx["Budget Position"] || "",
        transferToAccount: tx.transferToAccountId || tx["Transfer To Account ID"] || "",
        recurringBillId: tx.recurringBillId || tx["Recurring Bill ID"] || ""
    };
}

// Delete at once, save in the background, Undo puts it back.
function deleteActivityInstantly(transactionId) {
    if (isLocalActivityId(transactionId)) {
        removeLocalActivity(transactionId);
        return Promise.resolve(true);
    }
    const list = appData.transactions || [];
    const tx = list.find(item => (item.transactionId || item["Transaction ID"]) === transactionId);
    if (!tx) return Promise.resolve(false);
    const details = tx.Details || tx.details || "activity";
    wpDeletingActivity.add(transactionId);
    appData.transactions = list.filter(item => item !== tx);
    redrawAfterLocalChange();

    const deleted = apiSave("deleteTransaction", { mode: appMode, id: transactionId })
        .then(() => {
            refreshAfterSave().finally(() => wpDeletingActivity.delete(transactionId));
            return true;
        })
        .catch(async error => {
            console.error("Deleting activity failed:", error);
            // No connection: the delete waits on this phone and goes
            // once back online (offline.js). The row stays hidden.
            if ((isConnectionError(error) || (typeof isOffline === "function" && isOffline())) &&
                typeof queueOfflineSave === "function") {
                queueOfflineSave("deleteTransaction", { mode: appMode, id: transactionId }, details);
                return "waiting";
            }
            wpDeletingActivity.delete(transactionId);
            appData.transactions = [...(appData.transactions || []), tx];
            await redrawAfterLocalChange();
            showActionToast(`Couldn't delete ${escapeHtml(details)}. It's back in your list.`, "error", "Retry",
                () => deleteActivityInstantly(transactionId), 8000);
            return false;
        });

    showActionToast(`Deleted ${escapeHtml(details)}`, "success", "Undo", async () => {
        // Still waiting on this phone: just don't send it.
        if (typeof cancelOfflineSave === "function" && cancelOfflineSave(item =>
            item.action === "deleteTransaction" && item.params.id === transactionId)) {
            wpDeletingActivity.delete(transactionId);
            appData.transactions = [...(appData.transactions || []), tx];
            await redrawAfterLocalChange();
            showStatus(`Restored ${escapeHtml(details)}`, "success");
            return;
        }
        if (await deleted) saveActivityInstantly(activityPayloadFromTx(tx), { successText: `Restored ${details}` });
    });
    return deleted;
}

// Wraps the activity actions so rows that aren't in the Sheet yet
// open the retry choice instead.
if (typeof openTransactionDetail === "function") {
    const openSheetActivity = openTransactionDetail;
    // eslint-disable-next-line no-global-assign
    openTransactionDetail = function (transactionId) {
        if (isLocalActivityId(transactionId)) return openLocalActivity(transactionId);
        return openSheetActivity(transactionId);
    };
}
if (typeof editTransaction === "function") {
    const editSheetActivity = editTransaction;
    // eslint-disable-next-line no-global-assign
    editTransaction = function (transactionId) {
        if (isLocalActivityId(transactionId)) return openLocalActivity(transactionId);
        return editSheetActivity(transactionId);
    };
}

// ---------- Advice: Done / Later / Skip at once ----------

const ADVICE_STATUS_WORDS = {
    COMPLETED: "Marked as done",
    DEFERRED: "Saved for later",
    IGNORED: "Skipped"
};

// Changes the advice on screen at once and saves in the
// background. Undo puts it back to open.
async function setAdviceStatusInstantly(recommendationId, status, completedVia, send) {
    const records = appData.advisorMemory || [];
    const record = records.find(item => item.recommendationId === recommendationId);
    const before = record ? { ...record } : null;
    if (record) {
        storeAdvisorMemoryRecords([{ ...record, status, statusDate: new Date().toISOString() }]);
        redrawAdvice();
    }
    const ok = await send();
    if (!ok && typeof lastSaveLostConnection === "function" && lastSaveLostConnection() &&
        typeof queueOfflineSave === "function") {
        // Offline: keep it on screen, send it once back online.
        queueOfflineSave("updateAdvisorMemory", { mode: appMode, recommendationId, status, completedVia: completedVia || "MANUAL" },
            ADVICE_STATUS_WORDS[status] || "advice");
        if (record) storeAdvisorMemoryRecords([{ ...record, status, statusDate: new Date().toISOString() }]);
        redrawAdvice();
        if (typeof showStatus === "function") {
            showStatus(`${ADVICE_STATUS_WORDS[status] || "Saved"} on this phone. It reaches your sheet when you're back online.`, "info");
        }
        return true;
    }
    if (!ok) {
        if (before) storeAdvisorMemoryRecords([before]);
        redrawAdvice();
        showActionToast("Couldn't save that. Check your connection.", "error", "Retry",
            () => updateAdvisorStatus(recommendationId, status, completedVia), 8000);
        return false;
    }
    if (ADVICE_STATUS_WORDS[status] && before && before.status !== status) {
        showActionToast(ADVICE_STATUS_WORDS[status], "success", "Undo", () => {
            updateAdvisorStatus(recommendationId, before.status || AdvisorMemoryStatus.PENDING, completedVia);
        });
    }
    return true;
}

function redrawAdvice() {
    if (typeof refreshUI === "function") {
        refreshUI();
    } else if (typeof loadAdvisorDashboard === "function") {
        loadAdvisorDashboard();
    }
}

// ---------- First open: skeletons ----------

function skeletonRows(count) {
    return Array.from({ length: count }, () => `
        <div class="skeleton-list-row">
            <span class="skeleton" style="width:38px;height:38px;border-radius:11px"></span>
            <span class="skeleton-lines"><span class="skeleton" style="width:60%;height:12px"></span><span class="skeleton" style="width:38%;height:10px"></span></span>
            <span class="skeleton" style="width:64px;height:12px"></span>
        </div>`).join("");
}

// Fills empty places with grey shapes until the first numbers
// arrive (only when nothing was saved on this device).
function showFirstLoadSkeletons() {
    const fill = (id, html) => {
        const el = document.getElementById(id);
        if (el && !String(el.innerHTML || "").trim()) el.innerHTML = html;
    };
    const card = rows => `<div class="card skeleton-card" aria-busy="true" aria-label="Loading">${rows}</div>`;
    fill("homeSummary", card(`<span class="skeleton" style="width:40%;height:10px"></span><span class="skeleton" style="width:55%;height:26px"></span><span class="skeleton" style="width:100%;height:8px"></span>`));
    fill("activitySummary", card(`<span class="skeleton" style="width:35%;height:10px"></span><span class="skeleton" style="width:100%;height:10px"></span><span class="skeleton" style="width:80%;height:10px"></span>`));
    fill("transactionsList", `<div class="skeleton-list" aria-busy="true" aria-label="Loading activity">${skeletonRows(5)}</div>`);
    fill("recurringBillsList", `<div class="skeleton-list" aria-busy="true" aria-label="Loading bills">${skeletonRows(3)}</div>`);
}

// ---------- Don't leave with a save running ----------

// Waiting saves are kept on this phone, so only a save that is
// being sent right now makes leaving risky.
function hasUnsavedWork() {
    return wpSavesInFlight > 0 || wpLocalActivity.some(entry => entry.state === "saving");
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("beforeunload", event => {
        if (!hasUnsavedWork()) return;
        event.preventDefault();
        event.returnValue = "";
    });
}

if (typeof updateAdvisorStatus === "function") {
    const saveAdviceStatus = updateAdvisorStatus;
    // eslint-disable-next-line no-global-assign
    updateAdvisorStatus = function (recommendationId, status, completedVia) {
        return setAdviceStatusInstantly(recommendationId, status, completedVia,
            () => saveAdviceStatus(recommendationId, status, completedVia));
    };
}

// Shorthand for a form save: spins the button found by
// `selector`, runs `save`, and resolves true when it worked.
async function saveWithSpinner(selector, key, save, label = "Saving…") {
    const button = typeof selector === "string" ? findButton(selector) : selector;
    const outcome = await runVisibleSave({ button, key, label, save });
    return outcome.ok;
}
