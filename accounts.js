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
    if (typeof resetDebtForm === "function") resetDebtForm();

    const form = document.getElementById("addAccountForm");
    if (form) form.reset();

    const formTitle = document.getElementById("accountFormTitle");
    const submitBtn = document.getElementById("accountFormSubmitBtn");

    if (formTitle) formTitle.textContent = "Add Account";
    if (submitBtn) submitBtn.textContent = "Add Account";
    setBalanceFieldMode(false);
    if (typeof setAccountIconForm === "function") setAccountIconForm(null);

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
    updateDebtRateField();
}

// The interest rate field shows for cards and loans only. A
// blank rate follows the account kind: cards are quoted a
// month, loans a year.
function updateDebtRateField() {
    if (typeof updateDebtSetupSection === "function") updateDebtSetupSection();
    const group = document.getElementById("debtRateGroup");
    if (!group) return;
    const isLiability = document.getElementById("netWorthType")?.value === "Liability";
    group.hidden = !isLiability;
    if (!isLiability) return;

    const kind = document.getElementById("accountType")?.value || "";
    const isCard = isCardAccount({ assetClass: kind });
    const rateInput = document.getElementById("debtRate");
    const perSelect = document.getElementById("debtRatePer");
    if (perSelect && rateInput && !rateInput.value.trim()) {
        perSelect.value = isCard ? "month" : "year";
    }
    const help = document.getElementById("debtRateHelp");
    if (help) {
        const typical = getDebtRate({ assetClass: kind }).label;
        help.textContent =
            `From your statement. Leave blank to use a typical ${isCard ? "card" : "loan"} rate of ${typical}. Saved on this device.`;
    }
}

// Reads the rate field. Returns { ok, entry } where entry is
// null for a blank field; shows a warning and ok:false when the
// rate can't be right.
function readDebtRateField() {
    if (document.getElementById("netWorthType")?.value !== "Liability") {
        return { ok: true, entry: null };
    }
    try {
        return {
            ok: true,
            entry: cleanDebtRate(
                document.getElementById("debtRate")?.value,
                document.getElementById("debtRatePer")?.value
            )
        };
    } catch (error) {
        if (typeof showFieldError === "function") {
            showFieldError("debtRate", error.message);
            document.getElementById("debtRate")?.focus();
        } else {
            showStatus(error.message, "warning");
            document.getElementById("debtRate")?.focus();
        }
        return { ok: false, entry: null };
    }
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

    document.getElementById("accountType")
        ?.addEventListener("change", updateDebtRateField);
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

    const renderRow = account => {
        const id = account.accountId || account.id;
        const name = account.accountName || account.name || "Unnamed Account";
        const balance = Number(
            account.currentBalance !== undefined ? account.currentBalance : (account.openingBalance || account.balance || 0)
        );
        const type = account.netWorthType || "Asset";
        const rate = type === "Liability" ? getDebtRate(account) : null;
        const rateText = rate && !rate.estimated ? ` · ${rate.label}` : "";
        const owed = type === "Liability";
        const badge = typeof renderBankBadge === "function"
            ? renderBankBadge(account)
            : `<span class="account-icon">${getAccountIcon(account)}</span>`;

        return `
                    <button type="button" class="goal-item account-row" id="account-card-${id}"
                        onclick="openAccountDetail('${id}')" aria-label="${escapeHtml(name)} details">
                        <div class="account-row-main">
                            ${badge}
                            <div class="account-text">
                                <div class="item-title">${escapeHtml(name)}</div>
                                <div class="account-meta">
                                    ${escapeHtml(account.type || account.assetClass || "")}${escapeHtml(rateText)}
                                </div>
                            </div>
                            <span class="item-value">
                                ${owed && balance > 0 ? "−" : ""}${formatCurrencyWhole(balance)}
                            </span>
                            <span class="row-chevron">${icon("chevron-right")}</span>
                        </div>
                    </button>
                `;
    };

    // Grouped like a bank app: Cash & bank, Savings &
    // investments, Owed, each with its subtotal (premium.js).
    const groups = typeof ACCOUNT_GROUPS !== "undefined" && typeof getAccountGroup === "function"
        ? ACCOUNT_GROUPS
            .map(group => ({ ...group, accounts: activeAccounts.filter(a => getAccountGroup(a) === group.key) }))
            .filter(group => group.accounts.length)
        : [{ key: "all", title: "", accounts: activeAccounts }];

    container.innerHTML = `
        <div class="goals-container account-groups">
            ${groups.map(group => {
                const subtotal = group.accounts.reduce((sum, a) => sum + Number(a.currentBalance || 0), 0);
                return `
                <div class="account-group">
                    ${group.title ? `<div class="account-group-head">
                        <span>${escapeHtml(group.title)}</span>
                        <span class="money">${group.key === "owed" && subtotal > 0 ? "−" : ""}${formatCurrencyWhole(subtotal)}</span>
                    </div>` : ""}
                    ${group.accounts.map(renderRow).join("")}
                </div>`;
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
            isLiability ? getDebtRateDetailRow(account) : null,
            getAccountCardLast4(accountId) ? { label: "Card", value: `•••• ${getAccountCardLast4(accountId)}`, note: "Scanned receipts with this card pick this account" } : null,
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
        ${isLiability && typeof renderDebtDetail === "function" ? renderDebtDetail(account) : ""}
        <div class="sheet-actions">
            <button class="btn-secondary" onclick="closeDetailSheet(); editAccount('${id}')">${icon("pencil")} Edit account</button>
            <button class="btn-secondary" onclick="viewAccountActivity('${id}')">${icon("arrow-left-right")} View activity</button>
        </div>
        <button class="sheet-link-danger" onclick="closeDetailSheet(); deleteAccount('${id}')">${icon("trash-2")} Delete account</button>
    `);
}

function getDebtRateDetailRow(account) {
    const info = getDebtRate(account);
    return info.estimated
        ? { label: "Interest rate", value: "Not set", note: `Advice uses a typical ${info.label}. Edit the account to add the real rate.` }
        : { label: "Interest rate", value: info.label, note: "Used for payoff dates and interest saved" };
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

// Adding an account: the field is its opening balance. Editing:
// the field is the CURRENT balance, and a change is saved as a
// balance adjustment in Activity (like Check balances). The
// opening balance is never overwritten, because current balance
// = opening balance + activity.
function setBalanceFieldMode(editing) {
    const label = document.getElementById("openingBalanceLabel");
    const help = document.getElementById("openingBalanceHelp");
    if (label) label.textContent = editing ? "Current Balance" : "Opening Balance";
    if (help) {
        help.hidden = !editing;
        help.textContent = editing
            ? "Type what your bank app shows. A change is added to Activity as a balance adjustment, like Check balances. Your opening balance stays the same."
            : "";
    }
}

async function adjustEditedBalance(accountId, newBalance) {
    const account = (appData.accounts || []).find(a => (a.accountId || a.id) === accountId);
    if (!account || typeof getBalanceAdjustment !== "function") return;
    const adjustment = getBalanceAdjustment(account, newBalance);
    if (!adjustment) return;
    await recordBalanceAdjustments([{ account, adjustment }], "Balance edit");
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
    setBalanceFieldMode(true);
    if (elProtected) elProtected.value = account.protected === true ? "true" : "false";
    if (elMinBalance) elMinBalance.value = account.minimumBalance || 0;

    const elCard = document.getElementById("cardLast4");
    if (elCard) elCard.value = getAccountCardLast4(accountId);

    const savedRate = getSavedDebtRate(accountId);
    const elRate = document.getElementById("debtRate");
    const elRatePer = document.getElementById("debtRatePer");
    if (elRate) elRate.value = savedRate ? String(savedRate.rate) : "";
    if (elRatePer && savedRate) elRatePer.value = savedRate.per;
    updateDebtRateField();
    if (typeof setAccountIconForm === "function") setAccountIconForm(account);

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

    const cardLast4 = String(document.getElementById("cardLast4")?.value || "").replace(/\D/g, "");
    if (typeof checkFields === "function") {
        // Every problem under its own field (formCheck.js).
        const balanceText = document.getElementById("openingBalance")?.value || "";
        const balanceValue = readAmount(balanceText);
        const minimumText = document.getElementById("minimumBalance")?.value || "";
        const sameName = (appData?.accounts || []).some(a => a.accountId !== editingAccountId &&
            String(a.accountName || a.name || "").trim().toLowerCase() === name.toLowerCase());
        const typedLast4 = String(document.getElementById("cardLast4")?.value || "").trim();
        const ok = checkFields([
            { field: "accountName", ok: !!name, message: "Give the account a name, like the bank or e-wallet." },
            { field: "accountName", ok: !sameName, message: "You already have an account with this name. Use a different one." },
            { field: "openingBalance", ok: balanceText.trim() !== "" && Number.isFinite(balanceValue), message: balanceText.trim() ? "Type numbers only, like 15250.50." : "Enter the balance. Type 0 if it's empty." },
            { field: "openingBalance", ok: netWorthType !== "Liability" || !(balanceValue < 0), message: "Enter what you owe as a positive amount." },
            { field: "minimumBalance", ok: isZeroOrMore(minimumText), message: "Enter 0 or more." },
            { field: "cardLast4", ok: !typedLast4 || /^\d{4}$/.test(typedLast4), message: "Enter only the last 4 digits of the card, or leave it blank." }
        ], "accountModal");
        if (!ok) return;
    } else if (!name) {
        showStatus("Please enter an account name", "warning");
        return;
    }

    const rateField = readDebtRateField();
    if (!rateField.ok) return;

    // How a card or loan gets paid (debtsUi.js).
    const withDebt = netWorthType === "Liability" && typeof checkDebtFields === "function" &&
        document.getElementById("debtFields");
    if (withDebt && !checkDebtFields("accountModal")) return;

    if (cardLast4 && cardLast4.length !== 4) {
        showStatus("Enter only the last 4 digits of the card, or leave it blank", "warning");
        document.getElementById("cardLast4")?.focus();
        return;
    }

    const accountIcon = typeof getAccountIconFormValue === "function" ? getAccountIconFormValue() : "";
    const mode = getCurrentMode();

    // The button spins and the form locks until the Sheet answers;
    // a failure keeps the form open with "Try again" (saving.js).
    const button = document.getElementById("accountFormSubmitBtn");
    const wasEditing = !!editingAccountId;
    const outcome = await runVisibleSave({
        button,
        key: "accountForm",
        save: async () => {
            if (wasEditing) {
                // --- UPDATE ROUTE ---
                const params = {
                    mode: mode,
                    accountId: editingAccountId,
                    name: name,
                    netWorthType: netWorthType,
                    assetClass: assetClass,
                    type: assetClass,
                    protected: isProtected,
                    minimumBalance: minimumBalance,
                    icon: accountIcon
                };
                await apiSave("updateAccount", params);
                await adjustEditedBalance(editingAccountId, balance);
                saveDebtRate(editingAccountId, rateField.entry);
                setAccountCardLast4(editingAccountId, cardLast4);
                if (typeof setAccountIconLocal === "function") setAccountIconLocal(editingAccountId, accountIcon);
                if (withDebt) await saveDebtFields(editingAccountId);
                return;
            }
            // --- CREATE ROUTE ---
            const params = {
                mode: mode,
                name: name,
                netWorthType: netWorthType,
                assetClass: assetClass,
                type: assetClass,
                openingBalance: balance,
                currentBalance: balance,
                protected: isProtected,
                minimumBalance: minimumBalance,
                icon: accountIcon
            };
            const result = await apiSave("addAccount", params);
            if (result.accountId) {
                saveDebtRate(result.accountId, rateField.entry);
                setAccountCardLast4(result.accountId, cardLast4);
                if (typeof setAccountIconLocal === "function") setAccountIconLocal(result.accountId, accountIcon);
                if (withDebt) await saveDebtFields(result.accountId);
            }
        }
    });
    if (!outcome.ok) return;

    showStatus(wasEditing ? "Account updated" : "Account added", "success");
    cancelAccountEdit();
    closeAccountModal();
    refreshAfterSave();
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

    showStatus("Deleting account…", "info");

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
            showStatus("Account deleted", "success");
            if (editingAccountId === accountId) cancelAccountEdit();
            refreshAfterSave();
        } else {
            showStatus("Delete failed: " + (result.error || result.message), "error");
        }
    } catch (error) {
        console.error("deleteAccount error:", error);
        showActionToast("Couldn't delete the account. Check your connection.", "error", "Retry", () => deleteAccount(accountId, forceDelete), 8000);
    }
}

