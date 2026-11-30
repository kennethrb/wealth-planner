// ==================== FILE: accounts.js ====================

// Tracks whether the form is in "Add" mode (null) or "Edit" mode (accountId)
let editingAccountId = null;


function openAccountModal() {
    document
        .getElementById("accountModal")
        ?.classList.add("show");
}

function closeAccountModal() {
    editingAccountId = null;

    const form = document.getElementById("addAccountForm");
    if (form) form.reset();

    const formTitle = document.getElementById("accountFormTitle");
    const submitBtn = document.getElementById("accountFormSubmitBtn");

    if (formTitle) formTitle.textContent = "Add Account";
    if (submitBtn) submitBtn.textContent = "Add Account";

    loadAccountTypes();
    document
        .getElementById("accountModal")
        ?.classList.remove("show");
}

function cancelAccountEdit() {
    closeAccountModal();
}


/**
 * Populate account type dropdown based on selected net worth type
 */
function loadAccountTypes() {
    const netWorthTypeSelect = document.getElementById("netWorthType");
    const dropdown = document.getElementById("accountType");
    if (!netWorthTypeSelect || !dropdown || typeof ACCOUNT_TYPES === "undefined") return;

    const netWorthType = netWorthTypeSelect.value;
    const previousVal = dropdown.value;
    dropdown.innerHTML = "";

    Object.values(ACCOUNT_TYPES)
        .filter(type => type.netWorthType === netWorthType)
        .forEach(type => {
            dropdown.innerHTML += `
                <option value="${type.name}">
                    ${type.name}
                </option>
            `;
        });

    if (previousVal) dropdown.value = previousVal;
}

document.addEventListener("DOMContentLoaded", () => {
    const form = document.getElementById("addAccountForm");
    if (form) {
        form.addEventListener("submit", handleAccountFormSubmit);
    }

    const netWorthTypeSelect = document.getElementById("netWorthType");
    if (netWorthTypeSelect) {
        netWorthTypeSelect.addEventListener("change", loadAccountTypes);
        loadAccountTypes();
    }
});

/**
 * READ: Renders active accounts list
 */
function loadAccounts() {
    const container = document.getElementById("accounts");
    if (!container) return;

    const accounts = (typeof appData !== "undefined" && appData.accounts) ? appData.accounts : [];
    const activeAccounts = accounts.filter(acc => acc.active !== false);

    if (activeAccounts.length === 0) {
        container.innerHTML = `
            ${renderEmptyState({
                iconName: "landmark",
                title: "No accounts yet",
                text: "Add your bank, e-wallet, investment and loan accounts so the advisor can see your full position.",
                actionLabel: "Add account",
                actionTarget: "openAccountModal"
            })}
        `;
        return;
    }

    container.innerHTML = `
        <div class="goals-container">
            ${activeAccounts.map(account => {
                const id = account.accountId || account.id;
                const name = account.accountName || account.name || "Unnamed Account";
                const balance = Number(
                    account.currentBalance !== undefined ? account.currentBalance : (account.openingBalance || account.balance || 0)
                );
                const type = account.netWorthType || "Asset";

                return `
                    <button type="button" class="goal-item account-row" id="account-card-${id}"
                        onclick="openAccountDetail('${id}')" aria-label="${escapeHtml(name)} details">
                        <div class="account-row-main">
                            <span class="account-icon">${getAccountIcon(account)}</span>
                            <div class="account-text">
                                <div class="item-title">${escapeHtml(name)}</div>
                                <div class="account-meta">
                                    ${escapeHtml(account.type || account.assetClass || "")}${(account.type || account.assetClass) ? " · " : ""}${type}
                                </div>
                            </div>
                            <span class="item-value">
                                ${typeof formatCurrency === "function" ? formatCurrency(balance) : balance}
                            </span>
                            <span class="row-chevron">${icon("chevron-right")}</span>
                        </div>
                    </button>
                `;
            }).join("")}
        </div>
    `;
}

// Money into and out of one account in the current calendar
// month. For a card or loan, "in" is payments and "out" is new
// charges.
function getAccountMonthFlows(accountId) {
    const now = new Date();
    let moneyIn = 0;
    let moneyOut = 0;
    (appData.transactions || []).forEach(tx => {
        const parsed = parseTransactionDate(tx.Date || tx.date);
        if (!parsed || parsed.year !== now.getFullYear() || parsed.monthIndex !== now.getMonth()) return;
        getTransactionFlows(tx).forEach(([id, amount]) => {
            if (id !== accountId) return;
            if (amount > 0) moneyIn += amount;
            else moneyOut += -amount;
        });
    });
    return { moneyIn, moneyOut };
}

// One account as label and value rows (Metrobank style), with
// Edit, View activity and Delete in place of the old ⋮ menu.
function openAccountDetail(accountId) {
    const account = (appData.accounts || []).find(a => (a.accountId || a.id) === accountId);
    if (!account) return;

    const id = escapeHtml(accountId);
    const isLiability = account.netWorthType === "Liability";
    const balance = Number(account.currentBalance !== undefined ? account.currentBalance : (account.openingBalance || 0));
    const kind = account.type || account.assetClass || "";
    const { moneyIn, moneyOut } = getAccountMonthFlows(accountId);

    const { newestFirst } = getActivityLedger();
    const last = newestFirst.find(tx =>
        (tx.accountId || tx["Account ID"]) === accountId ||
        (tx.transferToAccountId || tx["Transfer To Account ID"]) === accountId
    );

    const today = new Date();
    const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());

    const bills = (appData.recurringBills || [])
        .filter(bill => bill.active !== false && bill.accountId === accountId)
        .map(bill => ({ bill, due: getNextDueDate(Number(bill.dueDay) || 1) }))
        .sort((a, b) => a.due - b.due);

    const goals = (appData.goals || [])
        .filter(goal => goal.goalAccountId === accountId && String(goal.status || "ACTIVE").toUpperCase() === "ACTIVE");

    openDetailSheet(account.accountName || account.name || "Account", `
        <div class="sheet-hero">
            <div class="sheet-hero-label">${isLiability ? "Amount owed" : "Balance"}</div>
            <div class="sheet-hero-value${balance < 0 && !isLiability ? " tone-risk" : ""}">${formatCurrency(balance)}</div>
            <div class="sheet-hero-note">${escapeHtml(kind)}${kind ? " · " : ""}${isLiability ? "Liability" : "Asset"}</div>
        </div>
        ${renderDetailRows([
            { label: "Counts as", value: isLiability ? "Liability" : "Asset", note: isLiability ? "Subtracted from net worth" : "Added to net worth" },
            !isLiability ? { label: "Protected", value: account.protected === true ? "Yes" : "No", note: account.protected === true ? "Kept out of safe to spend" : "" } : null,
            Number(account.minimumBalance) > 0 ? { label: "Minimum balance", value: formatCurrency(account.minimumBalance) } : null,
            { label: isLiability ? "Paid this month" : "In this month", value: `+${formatCurrency(moneyIn)}` },
            { label: isLiability ? "Charged this month" : "Out this month", value: `−${formatCurrency(moneyOut)}` },
            last ? {
                label: "Last activity",
                value: last.Details || last.details || "Activity",
                note: `${formatShortDate(new Date(getActivityTime(last)))} · ${formatActivityAmount(last.budgetType || last["Budget Type"] || "", last.Amount || last.amount)}`
            } : { label: "Last activity", value: "None yet" },
            goals.length ? { label: goals.length === 1 ? "Linked goal" : "Linked goals", value: goals.map(goal => goal.goal).join(", ") } : null
        ])}
        ${bills.length ? `
            <div class="sheet-section-label">Bills paid from this account</div>
            ${renderDetailRows(bills.map(({ bill, due }) => ({
                label: bill.billName,
                value: formatCurrency(bill.defaultAmount),
                note: `${formatShortDate(due)} · ${formatDueIn(Math.round((due - startOfToday) / 86400000))}`
            })))}` : ""}
        <div class="sheet-actions">
            <button class="btn-secondary" onclick="closeDetailSheet(); editAccount('${id}')">${icon("pencil")} Edit account</button>
            <button class="btn-secondary" onclick="viewAccountActivity('${id}')">${icon("arrow-left-right")} View activity</button>
        </div>
        <button class="sheet-link-danger" onclick="closeDetailSheet(); deleteAccount('${id}')">${icon("trash-2")} Delete account</button>
    `);
}

function viewAccountActivity(accountId) {
    closeDetailSheet();
    setTransactionAccountFilter(accountId);
    requestAnimationFrame(() => scrollToCardStart("execution", 24));
}

// One icon per kind of account, so a housing loan doesn't show
// the same card icon as a wallet.
function getAccountIcon(account) {
    const kind = String(account.type || account.assetClass || "").toLowerCase();
    if (kind.includes("credit")) return icon("credit-card");
    if (kind.includes("housing") || kind.includes("property") || kind.includes("real estate")) return icon("house");
    if (kind.includes("car") || kind.includes("vehicle")) return icon("car");
    if (kind.includes("loan") || kind.includes("debt")) return icon("receipt");
    if (kind.includes("invest") || kind.includes("retirement")) return icon("trending-up");
    if (kind === "cash") return icon("banknote");
    return icon("landmark");
}

/**
 * Switch form to EDIT state and populate fields
 */
function editAccount(accountId) {
    const accounts = (typeof appData !== "undefined" && appData.accounts) ? appData.accounts : [];
    const account = accounts.find(a => (a.accountId || a.id) === accountId);
    if (!account) {
        showStatus("Account not found", "error");
        return;
    }

    editingAccountId = accountId;

    // 1. Populate Form Inputs
    const elName = document.getElementById("accountName");
    const elNetWorthType = document.getElementById("netWorthType");
    const elAccountType = document.getElementById("accountType");
    const elBalance = document.getElementById("openingBalance");
    const elProtected = document.getElementById("accountProtected");
    const elMinBalance = document.getElementById("minimumBalance");

    if (elName) elName.value = account.accountName || account.name || "";
    if (elNetWorthType) {
        elNetWorthType.value = account.netWorthType || "Asset";
        loadAccountTypes();
    }
    if (elAccountType) elAccountType.value = account.assetClass || account.type || "Cash";
    if (elBalance) elBalance.value = account.currentBalance !== undefined ? account.currentBalance : (account.openingBalance || 0);
    if (elProtected) elProtected.value = account.protected === true ? "true" : "false";
    if (elMinBalance) elMinBalance.value = account.minimumBalance || 0;

    // 2. Update Form Action Controls
    const formTitle = document.getElementById("accountFormTitle");
    const submitBtn = document.getElementById("accountFormSubmitBtn");

    if (formTitle) formTitle.textContent = "Edit Account";
    if (submitBtn) submitBtn.textContent = "Save Changes";

    openAccountModal();
}


/**
 * Unified Form Handler (Dispatches to CREATE or UPDATE based on state)
 */
async function handleAccountFormSubmit(event) {
    if (event) event.preventDefault();

    const name = document.getElementById("accountName")?.value.trim() || "";
    const netWorthType = document.getElementById("netWorthType")?.value || "Asset";
    const assetClass = document.getElementById("accountType")?.value || "Cash";
    const balance = parseFloat(document.getElementById("openingBalance")?.value) || 0;
    const protectedSelect = document.getElementById("accountProtected");
    const isProtected = protectedSelect ? protectedSelect.value === "true" : false;
    const minimumBalance = parseFloat(document.getElementById("minimumBalance")?.value) || 0;

    if (!name) {
        showStatus("Please enter an account name", "warning");
        return;
    }

    const mode = getCurrentMode();

    if (editingAccountId) {
        // --- UPDATE ROUTE ---
        showStatus("Updating account...", "info");
        try {
            const params = new URLSearchParams({
                action: "updateAccount",
                mode: mode,
                accountId: editingAccountId,
                name: name,
                netWorthType: netWorthType,
                assetClass: assetClass,
                type: assetClass,
                currentBalance: balance,
                openingBalance: balance,
                protected: isProtected,
                minimumBalance: minimumBalance
            });

            const response = await apiPostSearchParams(params);
            const result = await response.json();

            if (result.success) {
                showStatus("Account updated successfully", "success");
                cancelAccountEdit();
                closeAccountModal();
                if (typeof loadData === "function") await loadData();
                if (typeof refreshUI === "function") await refreshUI();
            } else {
                showStatus("Update failed: " + (result.error || result.message), "error");
            }
        } catch (error) {
            console.error("updateAccount error:", error);
            showStatus("Failed to update account", "error");
        }
    } else {
        // --- CREATE ROUTE ---
        showStatus("Saving new account...", "info");
        try {
            const params = new URLSearchParams({
                action: "addAccount",
                mode: mode,
                name: name,
                netWorthType: netWorthType,
                assetClass: assetClass,
                type: assetClass,
                openingBalance: balance,
                currentBalance: balance,
                protected: isProtected,
                minimumBalance: minimumBalance
            });

            const response = await apiPostSearchParams(params);
            const result = await response.json();

            if (result.success) {
                showStatus("Account added successfully", "success");
                cancelAccountEdit();
                closeAccountModal();
                if (typeof loadData === "function") await loadData();
                if (typeof refreshUI === "function") await refreshUI();
            } else {
                showStatus("Backend Error: " + (result.error || result.message), "error");
            }
        } catch (error) {
            console.error("addAccount error:", error);
            showStatus("Failed to add account: " + error.message, "error");
        }
    }
}

/**
 * DELETE: Soft delete with cascade safety check
 */
async function deleteAccount(accountId, forceDelete = false) {
    if (!forceDelete) {
        const confirmed = typeof showConfirmDialog === "function" 
            ? await showConfirmDialog("Delete Account", "Are you sure you want to delete this account?")
            : confirm("Are you sure you want to delete this account?");
        if (!confirmed) return;
    }

    showStatus("Deleting account...", "info");

    try {
        const mode = getCurrentMode();

        const params = new URLSearchParams({
            action: "deleteAccount",
            mode: mode,
            accountId: accountId,
            forceDelete: forceDelete ? "true" : "false"
        });

        const response = await apiPostSearchParams(params);
        const result = await response.json();

        if (!result.success && result.requiresConfirmation) {
            const proceed = typeof showConfirmDialog === "function"
                ? await showConfirmDialog("Cascade Dependency Warning", `${result.message}\n\nDo you still want to force delete this account?`)
                : confirm(`CASCADE WARNING:\n\n${result.message}\n\nDo you still want to force delete this account?`);
            
            if (proceed) {
                await deleteAccount(accountId, true);
            } else {
                showStatus("Deletion canceled", "info");
            }
            return;
        }

        if (result.success) {
            showStatus("Account deleted successfully", "success");
            if (editingAccountId === accountId) cancelAccountEdit();
            if (typeof loadData === "function") await loadData();
            if (typeof refreshUI === "function") await refreshUI();
        } else {
            showStatus("Delete failed: " + (result.error || result.message), "error");
        }
    } catch (error) {
        console.error("deleteAccount error:", error);
        showStatus("Failed to delete account", "error");
    }
}

