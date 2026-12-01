/**
 * ============================================================
 * MONTHLY BALANCE CHECK
 * ============================================================
 *
 * We never connect to bank accounts, so once a month the app
 * asks for the real balance of each account (from the bank or
 * e-wallet app). Any difference is saved as one "Balance check"
 * activity on that account, so the app's numbers match the bank
 * again and the advice starts from the right place.
 *
 *   Asset  (bank, wallet, savings): more than the app → Income,
 *          less → Expense.
 *   Owed   (card, loan): owe more than the app → Expense on it,
 *          owe less → Income into it.
 *
 * The date of the last check is kept on this device, per data
 * mode (userSettings "balanceCheck"). No Code.gs change.
 *
 * ============================================================
 */

const BALANCE_CHECK_DAYS = 28;
const BALANCE_CHECK_CATEGORY = "Balance adjustment";

function balanceCheckMode() {
    return typeof appMode !== "undefined" ? appMode : "PERSONAL";
}

function getLastBalanceCheck() {
    const saved = readUserSettingObject("balanceCheck", {});
    return saved[balanceCheckMode()] || "";
}

function setLastBalanceCheck(dateText) {
    const saved = readUserSettingObject("balanceCheck", {});
    saved[balanceCheckMode()] = dateText;
    writeUserSettingObject("balanceCheck", saved);
}

function getBalanceCheckAccounts() {
    return (appData.accounts || []).filter(account => account.active !== false);
}

// Due when there are accounts and the last check was 28+ days
// ago, or never.
function isBalanceCheckDue(today = new Date()) {
    if (!getBalanceCheckAccounts().length) return false;
    const last = getLastBalanceCheck();
    if (!last) return true;
    const days = (today.getTime() - new Date(last).getTime()) / (24 * 60 * 60 * 1000);
    return !(days < BALANCE_CHECK_DAYS);
}

// The activity that makes the app's balance match the real one,
// or null when they already match (to the centavo).
function getBalanceAdjustment(account, realBalance) {
    const appBalance = Number(account.currentBalance || account.balance || 0);
    const diff = Math.round((Number(realBalance) - appBalance) * 100) / 100;
    if (!isFinite(diff) || Math.abs(diff) < 0.01) return null;
    const owed = account.netWorthType === "Liability";
    const up = diff > 0;
    return {
        budgetType: owed ? (up ? "Expense" : "Income") : (up ? "Income" : "Expense"),
        amount: Math.abs(diff),
        diff
    };
}

// ---------- Home card ----------

function renderBalanceCheckCard() {
    const box = document.getElementById("balanceCheckCard");
    if (!box) return;
    if (!isBalanceCheckDue()) {
        box.innerHTML = "";
        return;
    }
    const count = getBalanceCheckAccounts().length;
    box.innerHTML = `<div class="card balance-check-card">
        <span class="balance-check-icon">${icon("calendar-check")}</span>
        <div class="balance-check-text">
            <strong>2-minute balance check</strong>
            <span>Type ${count === 1 ? "1 balance" : `${count} balances`} from your bank apps so the advice starts from the right numbers.</span>
        </div>
        <button type="button" class="btn-primary balance-check-start" onclick="openBalanceCheck()">Start</button>
    </div>`;
}

// ---------- The check ----------

function openBalanceCheck() {
    const accounts = getBalanceCheckAccounts();
    const last = getLastBalanceCheck();
    const rows = accounts.map(account => {
        const id = escapeHtml(account.accountId);
        const balance = Number(account.currentBalance || account.balance || 0);
        const owed = account.netWorthType === "Liability";
        return `<div class="balance-check-row">
            <label for="bc-${id}">
                <span class="balance-check-name">${escapeHtml(account.accountName || account.name || "Account")}</span>
                <span class="balance-check-app">${owed ? "Owed in the app" : "In the app"}: ${formatCurrency(balance)}</span>
            </label>
            <input type="number" inputmode="decimal" step="0.01" id="bc-${id}"
                data-account-id="${id}" placeholder="${balance.toFixed(2)}"
                aria-label="Real ${owed ? "amount owed" : "balance"} for ${escapeHtml(account.accountName || "account")}">
        </div>`;
    }).join("");

    openDetailSheet("Balance check", `
        <p class="balance-check-intro">Open each bank or e-wallet app and type what it shows. Leave a box empty if it already matches.${last ? ` Last check: ${formatShortDate(new Date(last))}.` : ""}</p>
        <div class="balance-check-list">${rows}</div>
        <div class="form-actions">
            <button type="button" class="btn-primary" id="balanceCheckSave" onclick="saveBalanceCheck()">${icon("check")} Save balances</button>
        </div>
    `);
}

async function ensureBalanceCategory(budgetType) {
    const exists = (appData.categories || []).some(cat =>
        cat.budgetType === budgetType &&
        String(cat.categoryName).toLowerCase() === BALANCE_CHECK_CATEGORY.toLowerCase());
    if (exists) return;
    try {
        await apiPost("addCategory", {
            mode: appMode,
            categoryName: BALANCE_CHECK_CATEGORY,
            budgetType,
            group: "Adjustments",
            preferredFundingSource: ""
        });
    } catch (error) {
        console.warn("Couldn't add the balance adjustment category", error);
    }
}

// Moves balances by adding "Balance adjustment" activity, never by
// changing an account's opening balance: the current balance is
// opening balance + activity, so activity is where a correction
// belongs. Used by the balance check and by Edit account.
async function recordBalanceAdjustments(changes, details = "Balance check") {
    const types = [...new Set(changes.map(change => change.adjustment.budgetType))];
    for (const type of types) await ensureBalanceCategory(type);
    const date = todayInputValue();
    for (const { account, adjustment } of changes) {
        await (typeof apiSave === "function" ? apiSave : apiPost)("addTransaction", {
            mode: appMode,
            date,
            amount: adjustment.amount.toFixed(2),
            details,
            account: account.accountId,
            budgetType: adjustment.budgetType,
            budgetPosition: BALANCE_CHECK_CATEGORY,
            transferToAccount: ""
        });
    }
}

async function saveBalanceCheck() {
    const button = document.getElementById("balanceCheckSave");
    const inputs = [...document.querySelectorAll(".balance-check-row input[data-account-id]")];
    const changes = [];
    // Every box with something other than a number gets its own
    // message (formCheck.js), not just the first.
    if (typeof checkFields === "function") {
        const ok = checkFields(inputs.map(input => {
            if (!input.id) input.id = `balanceCheck-${input.dataset.accountId}`;
            const text = String(input.value || "").replace(/,/g, "").trim();
            return { field: input.id, ok: !text || isFinite(Number(text)), message: "Type numbers only, like 15250.50." };
        }), document.getElementById("detailSheetBody"));
        if (!ok) return;
    }
    for (const input of inputs) {
        const text = String(input.value || "").replace(/,/g, "").trim();
        if (!text) continue;
        const real = Number(text);
        if (!isFinite(real)) {
            showStatus("Type numbers only, like 15250.50.", "warning");
            input.focus();
            return;
        }
        const account = (appData.accounts || []).find(a => a.accountId === input.dataset.accountId);
        const adjustment = account ? getBalanceAdjustment(account, real) : null;
        if (adjustment) changes.push({ account, adjustment });
    }

    if (button && button.classList && button.classList.contains("is-busy")) return;
    if (typeof setButtonBusy === "function") setButtonBusy(button, true);
    else if (button) {
        button.disabled = true;
        button.textContent = "Saving…";
    }
    try {
        await recordBalanceAdjustments(changes);
        if (typeof setButtonBusy === "function") setButtonBusy(button, false);
        setLastBalanceCheck(new Date().toISOString());
        closeDetailSheet();
        if (changes.length) {
            if (typeof refreshAfterSave === "function") refreshAfterSave();
            else {
                await loadData();
                await refreshUI();
            }
        } else {
            renderBalanceCheckCard();
        }
        showStatus(changes.length
            ? `Balances updated on ${changes.length === 1 ? "1 account" : `${changes.length} accounts`}.`
            : "All balances match. Next check in about a month.", "success");
    } catch (error) {
        console.error("Balance check failed:", error);
        showStatus("Couldn't save the balances. Check your connection and try again.", "error");
        if (typeof setButtonBusy === "function") setButtonBusy(button, false);
        if (button) {
            button.disabled = false;
            button.innerHTML = `${icon("check")} Save balances`;
        }
    }
}
