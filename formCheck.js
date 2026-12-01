// ==================== FILE: formCheck.js ====================
//
// Checks every form before it saves, with the message right under
// the field that needs fixing (not a toast at the top), like a
// banking app:
//
//   - required fields, amounts above zero, real dates
//   - money that leaves an account can't be more than the account
//     has. A transfer, savings move or debt payment that's too big
//     shows "Not enough in BPI Payroll" with one tap to move
//     everything that's there instead.
//
// Display and flow only: the advisor engines and the Sheet are
// never changed here. Wording stays general (any currency).

// ---------- Field messages ----------

function getFieldGroup(field) {
    return field?.closest?.(".form-group, .setup-field, .receipt-field, .qe-field") || field?.parentElement || null;
}

// Shows `message` under the field and marks it, until it's edited.
function showFieldError(fieldOrId, message) {
    const field = typeof fieldOrId === "string" ? document.getElementById(fieldOrId) : fieldOrId;
    if (!field || typeof field.insertAdjacentElement !== "function") return null;
    clearFieldError(field);
    field.classList.add("field-invalid");
    field.setAttribute("aria-invalid", "true");
    const note = document.createElement("p");
    note.className = "field-error";
    if (!field.id) field.id = `field-${Math.random().toString(36).slice(2, 9)}`;
    note.id = `${field.id}-error`;
    note.setAttribute("role", "alert");
    note.innerHTML = `${typeof icon === "function" ? icon("circle-alert", "ico-sm") : ""}<span></span>`;
    note.querySelector("span").textContent = message;
    field.setAttribute("aria-describedby", note.id);
    // After the field (or after a wrapper such as the % rate box).
    const anchor = field.closest(".rate-input, .category-quick-row, .balance-check-row, .setup-input-wrap") || field;
    anchor.insertAdjacentElement("afterend", note);
    const clear = () => clearFieldError(field);
    field.addEventListener("input", clear, { once: true });
    field.addEventListener("change", clear, { once: true });
    return note;
}

function clearFieldError(fieldOrId) {
    const field = typeof fieldOrId === "string" ? document.getElementById(fieldOrId) : fieldOrId;
    if (!field || typeof field.removeAttribute !== "function") return;
    field.classList.remove("field-invalid");
    field.removeAttribute("aria-invalid");
    const id = field.getAttribute("aria-describedby");
    if (id && id.endsWith("-error")) {
        document.getElementById(id)?.remove?.();
        field.removeAttribute("aria-describedby");
    }
}

function clearFormErrors(scope) {
    const root = typeof scope === "string" ? document.getElementById(scope) : scope;
    root?.querySelectorAll?.(".field-invalid").forEach(clearFieldError);
}

// Runs the checks in order. Every failing field gets its message;
// the first one is scrolled to and focused. True when all pass.
//   checks: [{ field: "txAmount", ok: amount > 0, message: "…" }]
function checkFields(checks, scope) {
    if (scope) clearFormErrors(scope);
    const failed = checks.filter(check => !check.ok);
    const seen = new Set();
    failed.forEach(check => {
        if (seen.has(check.field)) return;
        seen.add(check.field);
        showFieldError(check.field, check.message);
    });
    if (failed.length) {
        const first = document.getElementById(failed[0].field);
        first?.scrollIntoView?.({ block: "center", behavior: "smooth" });
        setTimeout(() => first?.focus?.({ preventScroll: true }), 60);
    }
    return failed.length === 0;
}

// ---------- Value tests ----------

// A number from a typed amount ("1,250.50" or "1250.5"), or NaN.
function readAmount(value) {
    const text = String(value ?? "").replace(/[,\s]/g, "");
    if (!text) return NaN;
    return /^-?\d*\.?\d+$/.test(text) ? Number(text) : NaN;
}

function isPositiveAmount(value) {
    const amount = readAmount(value);
    return Number.isFinite(amount) && amount > 0;
}

function isZeroOrMore(value) {
    if (String(value ?? "").trim() === "") return true;
    const amount = readAmount(value);
    return Number.isFinite(amount) && amount >= 0;
}

// "2026-12-01" that is a real day, between 2000 and a year from now.
function isRealDate(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
    if (!match) return false;
    const [y, m, d] = match.slice(1).map(Number);
    const date = new Date(y, m - 1, d);
    if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return false;
    const yearAhead = new Date();
    yearAhead.setFullYear(yearAhead.getFullYear() + 1);
    return y >= 2000 && date <= yearAhead;
}

function dateMessage(value) {
    return value ? "Check this date. It doesn't look right." : "Choose the date.";
}

// ---------- Money available in an account ----------

const MONEY_OUT_TYPES = ["Expense", "Transfer", "Savings", "Debt"];
// Money moved between your own accounts must be there to move.
const MONEY_MOVE_TYPES = ["Transfer", "Savings", "Debt"];

// What the account can give right now. `ignoreTransactionId` is
// the activity being edited: its old amount goes back first.
// Returns null for accounts with no limit we can check (credit
// cards and loans, which can go further into what you owe).
function getAvailableToMove(accountId, { ignoreTransactionId = null } = {}) {
    const account = (appData?.accounts || []).find(a => a.accountId === accountId);
    if (!account || account.netWorthType === "Liability") return null;
    let balance = Number(account.currentBalance ?? account.balance ?? 0);
    if (ignoreTransactionId && typeof getTransactionFlows === "function") {
        const old = (appData.transactions || []).find(tx => (tx.transactionId || tx["Transaction ID"]) === ignoreTransactionId);
        if (old) {
            getTransactionFlows(old).forEach(([id, amount]) => {
                if (id === accountId) balance -= Number(amount) || 0;
            });
        }
    }
    const minimum = Math.max(0, Number(account.minimumBalance || 0));
    const available = Math.max(0, Math.floor((balance - minimum) * 100) / 100);
    return {
        account,
        name: account.accountName || account.name || "This account",
        balance: Math.round(balance * 100) / 100,
        minimum,
        available
    };
}

// { short, available, … } when `amount` is more than the account
// can give, otherwise null.
function getShortfall(accountId, amount, options) {
    const value = Number(amount);
    if (!accountId || !(value > 0)) return null;
    const funds = getAvailableToMove(accountId, options);
    if (!funds) return null;
    if (value <= funds.available + 0.004) return null;
    return { ...funds, amount: value, short: Math.round((value - funds.available) * 100) / 100 };
}

function moneyText(amount) {
    return typeof formatCurrency === "function" ? formatCurrency(amount) : String(amount);
}

// The panel under the amount. `move` blocks saving and offers the
// most the account can give; an expense only warns, since it was
// already spent and the app's balance may be behind.
function renderFundsNotice(shortfall, { move, onUseAll, onUseOther }) {
    const keep = shortfall.minimum > 0 ? ` after keeping its ${moneyText(shortfall.minimum)} minimum` : "";
    const has = shortfall.available > 0
        ? `${escapeHtml(shortfall.name)} has ${moneyText(shortfall.available)} available${keep}.`
        : `${escapeHtml(shortfall.name)} has no money available to move${keep}.`;
    if (!move) {
        return `<div class="funds-notice is-warning" role="status">
            <span class="funds-notice-icon">${icon("triangle-alert", "ico-sm")}</span>
            <div class="funds-notice-text">
                <strong>More than ${escapeHtml(shortfall.name)} has</strong>
                <span>${escapeHtml(shortfall.name)} shows ${moneyText(shortfall.balance)} in the app. You can still save it if the balance here is behind.</span>
            </div>
        </div>`;
    }
    const useAll = shortfall.available > 0 && onUseAll
        ? `<button type="button" class="btn-primary funds-notice-use" onclick="${onUseAll}"><span>Move ${moneyText(shortfall.available)}, all that's available</span></button>`
        : "";
    const other = shortfall.alternative && onUseOther
        ? `<button type="button" class="btn-secondary funds-notice-use" onclick="${onUseOther}"><span>Move it from ${escapeHtml(shortfall.alternative.name)} instead</span></button>`
        : "";
    return `<div class="funds-notice is-blocking" role="alert">
            <span class="funds-notice-icon">${icon("circle-alert", "ico-sm")}</span>
            <div class="funds-notice-text">
                <strong>Not enough in ${escapeHtml(shortfall.name)}</strong>
                <span>${has} Move less, or choose another account.</span>
            </div>
            ${useAll}${other}
        </div>`;
}

// ---------- Record Activity form ----------

function getTxFormState() {
    const value = id => document.getElementById(id)?.value || "";
    return {
        date: value("txDate"),
        amountText: value("txAmount"),
        amount: readAmount(value("txAmount")),
        account: value("txAccount"),
        budgetType: value("txBudgetType"),
        budgetPosition: value("txBudgetPosition"),
        toAccount: value("txToAccount")
    };
}

// Another everyday account (cash, e-wallet or bank, not protected,
// not the one it goes to) that holds the whole amount, fullest first.
function findAccountThatCovers(amount, { exclude = [] } = {}) {
    return (appData?.accounts || [])
        .filter(a => a.active !== false && a.netWorthType !== "Liability" && a.protected !== true && !exclude.includes(a.accountId))
        // Everyday money only (cash, e-wallet, bank), never an investment.
        .filter(a => typeof isLiquidAccount !== "function" || isLiquidAccount(a))
        .map(a => getAvailableToMove(a.accountId))
        .filter(funds => funds && funds.available >= amount)
        .sort((a, b) => b.available - a.available)[0] || null;
}

// The shortfall for what the form holds now, or null.
function getTxShortfall(state = getTxFormState()) {
    if (!MONEY_OUT_TYPES.includes(state.budgetType)) return null;
    const editing = typeof editingTransactionId !== "undefined" ? editingTransactionId : null;
    const shortfall = getShortfall(state.account, state.amount, { ignoreTransactionId: editing });
    if (shortfall && MONEY_MOVE_TYPES.includes(state.budgetType)) {
        shortfall.alternative = findAccountThatCovers(shortfall.amount, { exclude: [state.account, state.toAccount] });
    }
    return shortfall;
}

// Live: shown as soon as the form opens (from the advisor's button
// too) and kept up to date while you type or switch account.
function refreshTxFundsNotice() {
    const amountField = document.getElementById("txAmount");
    if (!amountField) return;
    let slot = document.getElementById("txFundsNotice");
    if (!slot) {
        slot = document.createElement("div");
        slot.id = "txFundsNotice";
        slot.setAttribute("aria-live", "polite");
        const group = getFieldGroup(amountField);
        group?.appendChild(slot);
    }
    const state = getTxFormState();
    const shortfall = getTxShortfall(state);
    if (!shortfall) {
        slot.innerHTML = "";
        amountField.classList.remove("field-short");
        return;
    }
    const move = MONEY_MOVE_TYPES.includes(state.budgetType);
    slot.innerHTML = renderFundsNotice(shortfall, { move, onUseAll: "useAllAvailableInTx()", onUseOther: "useOtherAccountInTx()" });
    amountField.classList.toggle("field-short", move);
}

function useAllAvailableInTx() {
    const state = getTxFormState();
    const editing = typeof editingTransactionId !== "undefined" ? editingTransactionId : null;
    const funds = getAvailableToMove(state.account, { ignoreTransactionId: editing });
    if (!funds || !(funds.available > 0)) return;
    const field = document.getElementById("txAmount");
    field.value = funds.available.toFixed(2);
    clearFieldError(field);
    refreshTxFundsNotice();
    document.querySelector('#transactionModal button[onclick="addTransaction()"]')?.focus();
}

function useOtherAccountInTx() {
    const shortfall = getTxShortfall();
    if (!shortfall?.alternative) return;
    const field = document.getElementById("txAccount");
    field.value = shortfall.alternative.account.accountId;
    clearFieldError(field);
    clearFieldError("txAmount");
    refreshTxFundsNotice();
    document.querySelector('#transactionModal button[onclick="addTransaction()"]')?.focus();
}

// All the checks for Save Activity. True when it may save.
function validateTransactionForm() {
    const state = getTxFormState();
    const needsTo = MONEY_MOVE_TYPES.includes(state.budgetType);
    const needsCategory = state.budgetType !== "Transfer";
    const checks = [
        { field: "txDate", ok: isRealDate(state.date), message: dateMessage(state.date) },
        { field: "txAmount", ok: isPositiveAmount(state.amountText), message: state.amountText ? "Enter an amount above zero." : "Enter the amount." },
        { field: "txAccount", ok: !!state.account, message: "Choose the account." },
        { field: "txBudgetPosition", ok: !needsCategory || !!state.budgetPosition, message: "Choose a category." },
        { field: "txToAccount", ok: !needsTo || !!state.toAccount, message: "Choose where the money goes." },
        { field: "txToAccount", ok: !needsTo || !state.toAccount || state.toAccount !== state.account, message: "Choose a different account from the one it comes from." }
    ];
    if (!checkFields(checks, "transactionModal")) return false;
    const shortfall = getTxShortfall(state);
    if (shortfall && MONEY_MOVE_TYPES.includes(state.budgetType)) {
        refreshTxFundsNotice();
        const field = document.getElementById("txAmount");
        field.classList.add("field-invalid");
        field.addEventListener("input", () => field.classList.remove("field-invalid"), { once: true });
        document.getElementById("txFundsNotice")?.scrollIntoView?.({ block: "center", behavior: "smooth" });
        return false;
    }
    return true;
}

// Keep the panel in step with the form.
document.addEventListener("input", event => {
    if (event.target?.id === "txAmount") refreshTxFundsNotice();
});
document.addEventListener("change", event => {
    if (["txAccount", "txBudgetType", "txAmount", "txToAccount"].includes(event.target?.id)) refreshTxFundsNotice();
});

// ---------- Payday steps and other one-tap moves ----------

// The first money move in `items` the accounts can't cover,
// counting moves from the same account together.
function findUncoveredMove(items) {
    const used = {};
    for (const item of items) {
        if (item.kind !== "move" || !item.fromAccountId || !MONEY_MOVE_TYPES.includes(item.budgetType)) continue;
        const funds = getAvailableToMove(item.fromAccountId);
        if (!funds) continue;
        used[item.fromAccountId] = (used[item.fromAccountId] || 0) + Number(item.amount || 0);
        if (used[item.fromAccountId] > funds.available + 0.004) return item;
    }
    return null;
}

// ---------- Tidy up ----------

// A form opens clean: messages from last time go when its pop-up
// closes. The forms check themselves, so the browser's own bubbles
// (which look different on every phone) are turned off.
document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll(".modal-overlay form").forEach(form => form.setAttribute("novalidate", ""));
    if (typeof MutationObserver !== "function") return;
    const watch = new MutationObserver(records => {
        records.forEach(record => {
            const overlay = record.target;
            if (!overlay.classList.contains("show")) {
                clearFormErrors(overlay);
                overlay.querySelectorAll(".funds-notice").forEach(notice => notice.remove());
                overlay.querySelectorAll(".field-short").forEach(field => field.classList.remove("field-short"));
            }
        });
    });
    document.querySelectorAll(".modal-overlay, .confirm-modal").forEach(overlay =>
        watch.observe(overlay, { attributes: true, attributeFilter: ["class"] }));
});
