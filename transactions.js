// One sign rule for activity amounts on phone cards and the
// desktop table: money in gets "+", money out gets "−", and a
// transfer between your own accounts gets no sign.
function formatActivityAmount(budgetType, amount) {
    const text = formatCurrency(Math.abs(Number(amount) || 0));
    if (budgetType === "Income") return `+${text}`;
    if (budgetType === "Transfer") return text;
    return `−${text}`;
}

const ACTIVITY_PAGE_SIZE = 8;
let transactionDisplayCount = ACTIVITY_PAGE_SIZE;
let transactionSearchTerm = "";
let transactionFilter = "ALL";
let transactionAccountFilter = "ALL";

function loadTransactionAccounts() {
    const dropdown = document.getElementById("txAccount");
    if (!dropdown) return;

    dropdown.innerHTML = "";

    appData.accounts.forEach(account => {
        const accountId = account.accountId || account["Account ID"];
        const name = account.accountName || account.name || account["Account Name"];

        dropdown.innerHTML += `
            <option value="${accountId}">
                ${name}
            </option>
        `;
    });
}

function loadTransactionPositions() {
    const type = document.getElementById("txBudgetType")?.value;
    const dropdown = document.getElementById("txBudgetPosition");
    if (!dropdown) return;
    dropdown.innerHTML = "";
    const names = (appData.categories || [])
        .filter(c => c.budgetType === type)
        .map(c => c.categoryName);
    // Income always offers the windfall categories (Bonus, 13th
    // Month Pay, Tax Refund), even before they are created.
    if (type === "Income") {
        CONFIG.windfall.categories.forEach(name => {
            if (!names.some(existing => existing.toLowerCase() === name.toLowerCase())) {
                names.push(name);
            }
        });
    }
    names.forEach(name => {
        dropdown.innerHTML += `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`;
    });
    renderWindfallPicker();
}

// ---------- Marking income as a windfall ----------
//
// A bonus, 13th month pay or tax refund is marked by its
// category, so the advisor can suggest a split
// (detectWindfallOpportunities) instead of treating it as salary.

function renderWindfallPicker() {
    const box = document.getElementById("txWindfallPicker");
    if (!box) return;
    const type = document.getElementById("txBudgetType")?.value;
    if (type !== "Income") {
        box.innerHTML = "";
        return;
    }
    const current = String(document.getElementById("txBudgetPosition")?.value || "").toLowerCase();
    box.innerHTML = `<div class="windfall-chips" role="group" aria-label="Mark as a windfall">
            ${CONFIG.windfall.categories.map(name => {
                const on = name.toLowerCase() === current;
                return `<button type="button" class="windfall-chip${on ? " on" : ""}"
                    aria-pressed="${on}"
                    onclick="selectWindfallCategory('${escapeHtml(name)}')">${on ? icon("check", "ico-sm") : ""}${escapeHtml(name)}</button>`;
            }).join("")}
        </div>
        <div class="windfall-hint">${icon("gem", "ico-sm")}<span>Bonus, 13th month pay and tax refunds count as a windfall, so the advisor suggests a split instead of treating it as salary.</span></div>`;
}

function selectWindfallCategory(name) {
    const select = document.getElementById("txBudgetPosition");
    if (!select) return;
    select.value = name;
    renderWindfallPicker();
}

// Saves a windfall category the first time it is used, so it
// shows up under Manage Categories too. Best effort: the income
// is saved with its category name either way.
async function ensureWindfallCategory(budgetType, name) {
    if (budgetType !== "Income" || !name) return;
    const isWindfall = CONFIG.windfall.categories
        .some(item => item.toLowerCase() === String(name).toLowerCase());
    const exists = (appData.categories || []).some(cat =>
        cat.budgetType === "Income" &&
        String(cat.categoryName).toLowerCase() === String(name).toLowerCase()
    );
    if (!isWindfall || exists) return;
    try {
        await apiPost("addCategory", {
            mode: appMode,
            categoryName: name,
            budgetType: "Income",
            group: "Windfall",
            preferredFundingSource: ""
        });
    } catch (error) {
        console.warn("Couldn't save the windfall category", error);
    }
}

function toggleTransactionFields() {

    const type =
        document.getElementById(
            "txBudgetType"
        )?.value;

    if (typeof updateDebtPaymentHint === "function") updateDebtPaymentHint();

    renderRecentPlaces();

    const positionContainer =
        document.getElementById(
            "txBudgetPosition"
        )?.closest(".form-group");

    const transferContainer =
        document.getElementById(
            "txTransferContainer"
        );

    if (type === "Transfer") {

        if (positionContainer) {
            positionContainer.style.display =
                "none";
        }

        if (transferContainer) {
            transferContainer.style.display =
                "flex";
        }

    } else if (type === "Debt") {

        if (positionContainer) {
            positionContainer.style.display =
                "flex";
        }

        if (transferContainer) {
            transferContainer.style.display =
                "flex";
        }

        loadTransactionPositions();
        
        setTimeout(() => {
        
            const category =
                document.getElementById(
                    "txBudgetPosition"
                );
        
            if (
                category &&
                category.options.length > 0 &&
                !category.value
            ) {
                category.selectedIndex = 0;
            }

            if (typeof updateDebtPaymentHint === "function") updateDebtPaymentHint();
        
        }, 0);

    } else {

        if (positionContainer) {
            positionContainer.style.display =
                "flex";
        }

        if (transferContainer) {
            transferContainer.style.display =
                "none";
        }

        loadTransactionPositions();
        
        setTimeout(() => {
        
            const category =
                document.getElementById(
                    "txBudgetPosition"
                );
        
            if (
                category &&
                category.options.length > 0 &&
                !category.value
            ) {
                category.selectedIndex = 0;
            }
        
        }, 0);
    }
}

// Replace addTransaction in script.js
async function addTransaction() {
    const date = document.getElementById("txDate")?.value;
    const amount = document.getElementById("txAmount")?.value;
    const details = document.getElementById("txDetails")?.value;
    const account = document.getElementById("txAccount")?.value;
    const budgetType = document.getElementById("txBudgetType")?.value;
    let budgetPosition = document.getElementById("txBudgetPosition")?.value || "";
    const transferToAccount =
    (
        budgetType === "Transfer" ||
        budgetType === "Debt" ||
        budgetType === "Savings"
    )
        ? (
            document.getElementById(
                "txToAccount"
            )?.value || ""
          )
        : "";
    
    if (budgetType === "Transfer") {
        budgetPosition = "";
    }
    
    // Each problem shows under its own field; a move bigger than
    // the account holds offers what it has instead (formCheck.js).
    if (typeof validateTransactionForm === "function") {
        if (!validateTransactionForm()) return;
    } else if (!date || !amount || !account) {
        showStatus("Please complete all required fields.", "warning");
        return;
    }
    
    const action = editingTransactionId ? "updateTransaction" : "addTransaction";
    
    const payload = {
        mode: appMode,
        date,
        amount,
        details,
        account,
        budgetType,
        budgetPosition,
        transferToAccount
    };
    
    // Pass 'id' so backend updateTransaction(params) can read params.id
    if (editingTransactionId) {
        payload.id = editingTransactionId;
    } else if (typeof getDebtPaymentBillId === "function") {
        // A payment to a card or loan pays its bill (debtsUi.js).
        const billId = getDebtPaymentBillId(budgetType, transferToAccount);
        if (billId) payload.recurringBillId = billId;
    }
    
    // Saved from the advice's Do-it button: the advice is done.
    const adviceRecordId =
        typeof pendingAdviceRecordId !== "undefined" ? pendingAdviceRecordId : null;
    const markAdviceDone = async () => {
        if (adviceRecordId && typeof updateAdvisorStatus === "function") {
            await updateAdvisorStatus(adviceRecordId, AdvisorMemoryStatus.COMPLETED);
        }
    };
    const doneText = adviceRecordId ? "Done. The advisor will measure the result." : "";

    // A new activity shows at once and saves in the background
    // (saving.js); an edit waits for the Sheet with the button
    // spinning, so the old values never flash back.
    if (!editingTransactionId && typeof saveActivityInstantly === "function") {
        await ensureWindfallCategory(budgetType, budgetPosition);
        if (typeof pendingAdviceRecordId !== "undefined") pendingAdviceRecordId = null;
        closeTransactionModal();
        return saveActivityInstantly(payload, {
            successText: doneText || `Saved: ${details || budgetPosition || budgetType} ${formatCurrency(Number(amount))}`,
            onSaved: markAdviceDone
        });
    }

    const button = document.querySelector('button[onclick="addTransaction()"]');
    const save = async () => {
        await ensureWindfallCategory(budgetType, budgetPosition);
        if (typeof apiSave === "function") await apiSave(action, payload);
        else await apiPost(action, payload);
    };
    if (typeof runVisibleSave === "function") {
        const outcome = await runVisibleSave({ button, key: "transactionForm", save });
        if (!outcome.ok) return;
    } else {
        await save();
    }

    if (typeof pendingAdviceRecordId !== "undefined") pendingAdviceRecordId = null;
    const wasEditing = !!editingTransactionId;
    closeTransactionModal();
    if (button) button.innerHTML = "Save Activity";
    showStatus(doneText || (wasEditing ? "Changes saved" : "Transaction recorded"), "success");
    await markAdviceDone();
    if (typeof refreshAfterSave === "function") {
        refreshAfterSave();
    } else {
        await loadData();
        await refreshUI();
    }
}

function syncSavingsDestination()
{
    const budgetType =
        document.getElementById(
            "txBudgetType"
        )?.value;

    if (budgetType !== "Savings")
        return;

    const category =
        document.getElementById(
            "txBudgetPosition"
        )?.value;

    const destination =
        appData.accounts.find(
            a =>
                a.accountName === category
        );

    if (
        destination &&
        document.getElementById("txToAccount")
    )
    {
        document.getElementById(
            "txToAccount"
        ).value =
        destination.accountId;
    }
}

// ---------- Activity list ----------
//
// Newest first, grouped by day. Under each amount is the
// account's balance right after it (like a bank statement),
// replayed from the account's opening balance, so it always
// ends at the balance shown in Accounts.

function getActivityTime(tx) {
    const parsed = parseTransactionDate(tx.Date || tx.date);
    return parsed
        ? new Date(parsed.year, parsed.monthIndex, parsed.day).getTime()
        : 0;
}

function getActivityLedger() {
    const chronological =
        (appData.transactions || [])
            .map((tx, index) => ({ tx, index, time: getActivityTime(tx) }))
            .sort((a, b) => (a.time - b.time) || (a.index - b.index))
            .map(entry => entry.tx);

    // For each transaction: the balance of its own account and,
    // for transfers and payments, of the account it went to.
    const running = new Map();
    replayAccountBalances(chronological, (tx, balanceAfter) => running.set(tx, {
        source: balanceAfter(tx.accountId || tx["Account ID"]),
        destination: balanceAfter(tx.transferToAccountId || tx["Transfer To Account ID"])
    }));

    return {
        newestFirst: chronological.slice().reverse(),
        running
    };
}

function getActivityIcon(tx) {
    const budgetType = tx["Budget Type"] || tx.budgetType || "";
    if (tx.recurringBillId || tx["Recurring Bill ID"]) return "calendar-check";
    if (budgetType === "Income") return "hand-coins";
    if (budgetType === "Savings") return "piggy-bank";
    if (budgetType === "Debt") return "credit-card";
    if (budgetType === "Transfer") return "arrow-left-right";
    return "receipt-text";
}

// "Bal ₱86,312.40" for money you have, "Owed ₱24,880.20" for a
// card or loan.
function formatRunningBalance(info) {
    if (!info) return "";
    return `${info.isLiability ? "Owed" : "Bal"} ${formatCurrency(info.balance)}`;
}

function getActivityDayLabel(tx) {
    const time = getActivityTime(tx);
    if (!time) return "No date";
    const today = new Date();
    const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
    const day = formatShortDate(new Date(time));
    if (time === startOfToday) return `Today · ${day}`;
    if (time === startOfToday - 86400000) return `Yesterday · ${day}`;
    return formatTransactionDate(tx.Date || tx.date);
}

// The balance to show on a row: the account being viewed when
// the list is filtered to the receiving account of a transfer,
// otherwise the account the money left.
function pickRunningBalance(tx, running) {
    const entry = running.get(tx);
    if (!entry) return null;
    if (entry.destination && transactionAccountFilter !== "ALL" &&
        entry.destination.accountId === transactionAccountFilter) {
        return entry.destination;
    }
    return entry.source;
}

// The account's current name (it may have been renamed since the
// entry was saved), falling back to the name stored on the entry.
function getTxAccountName(tx) {
    const id = tx.accountId || tx["Account ID"];
    const account = id && (appData.accounts || []).find(a => a.accountId === id);
    return (account && (account.accountName || account.name)) ||
        tx.Account || tx.account || tx["Account Name"] || "Account";
}

function getActivityMeta(tx) {
    const budgetType = tx["Budget Type"] || tx.budgetType || "";
    const account = getTxAccountName(tx);
    const to = tx.transferToAccount || tx["Transfer To Account"] || "";
    return to && budgetType !== "Expense" && budgetType !== "Income"
        ? `${budgetType} · ${account} → ${to}`
        : `${budgetType} · ${account}`;
}

function getTransactionId(tx) {
    return tx.transactionId || tx["Transaction ID"] || "";
}

function renderTransactionCards(visible, running) {

    let lastDay = null;

    return visible.map(tx => {

        const budgetType =
            tx["Budget Type"] ||
            tx.budgetType ||
            "";

        const account =
            getTxAccountName(tx);

        const details =
            tx.Details ||
            tx.details ||
            "Transaction";

        const info = pickRunningBalance(tx, running);
        const dayLabel = getActivityDayLabel(tx);
        const dayHeader = dayLabel !== lastDay
            ? `<div class="activity-day">${escapeHtml(dayLabel)}</div>`
            : "";
        lastDay = dayLabel;

        return `${dayHeader}
        <button type="button" class="activity-row${typeof getActivitySaveClass === "function" ? getActivitySaveClass(tx) : ""}"
            onclick="openTransactionDetail('${escapeHtml(getTransactionId(tx))}')">
            ${(() => {
                // Coloured by category group (premium.js).
                if (typeof getCategoryLook !== "function") {
                    return `<span class="activity-row-icon">${icon(getActivityIcon(tx))}</span>`;
                }
                const look = getCategoryLook(tx);
                const iconName = (tx.recurringBillId || tx["Recurring Bill ID"]) ? "calendar-check" : look.icon;
                return `<span class="activity-row-icon cat-tint-${look.hue}">${icon(iconName)}</span>`;
            })()}
            <span class="activity-row-text">
                <span class="activity-row-title">${escapeHtml(details)}</span>
                <span class="activity-row-meta">${(typeof getActivitySaveNote === "function" && getActivitySaveNote(tx)) || escapeHtml(getActivityMeta(tx))}</span>
            </span>
            <span class="activity-row-amount">
                <span class="activity-row-value">${formatActivityAmount(budgetType, tx.Amount || tx.amount)}</span>
                ${info ? `<span class="activity-row-balance${info.balance < 0 && !info.isLiability ? " tone-risk" : ""}">${formatRunningBalance(info)}</span>` : ""}
            </span>
        </button>`;
    }).join("");
}

function renderTransactionTable(container, recent, running) {
    container.innerHTML = `
    <div class="table-responsive">
      <table>
        <tr>
          <th>Date</th>
          <th>Amount</th>
          <th>Balance after</th>
          <th>Account</th>
          <th>Flow / Category</th>
          <th>Details</th>
          <th></th>
        </tr>
        ${recent.map(tx => {
            const budgetType =
                tx["Budget Type"] ||
                tx.budgetType ||
                "";
            const account =
                getTxAccountName(tx);
            const transferTo =
                tx["Transfer To Account"] ||
                tx.transferToAccount ||
                "";
            let flowDisplay =
                escapeHtml(
                    tx["Budget Position"] ||
                    tx.budgetPosition ||
                    tx.category ||
                    ""
                );
            if (budgetType === "Transfer") {
                flowDisplay = `
                    <strong>${escapeHtml(account)}</strong>
                    <br>
                    → ${escapeHtml(transferTo)}
                `;
            }
            const amountClass =
                budgetType === "Income" ? "amount-income" :
                budgetType === "Expense" ? "amount-expense" :
                budgetType === "Savings" ? "amount-savings" :
                budgetType === "Debt" ? "amount-debt" :
                budgetType === "Transfer" ? "amount-transfer" :
                "";
            const amountText =
                formatActivityAmount(budgetType, tx.Amount || tx.amount);
            const id = escapeHtml(getTransactionId(tx));
            return `
                <tr class="activity-table-row${typeof getActivitySaveClass === "function" ? getActivitySaveClass(tx) : ""}" onclick="if (!event.target.closest('button')) openTransactionDetail('${id}')">
                    <td>
                        ${formatTransactionDate(tx.Date || tx.date)}
                    </td>
                    <td class="${amountClass}">
                        ${amountText}
                    </td>
                    <td class="running-balance">${(info => info ? `${formatCurrency(info.balance)}${info.isLiability ? " owed" : ""}` : "")(pickRunningBalance(tx, running))}</td>
                    <td>${escapeHtml(account)}</td>
                    <td>${flowDisplay}</td>
                    <td>${escapeHtml(tx.Details || tx.details || "")}${typeof getActivitySaveNote === "function" ? getActivitySaveNote(tx) : ""}</td>
                    <td class="action-cell">
                  <button
                      class="btn-delete-row"
                      aria-label="Edit activity"
                      onclick="editTransaction('${id}')">
                      ${icon("pencil")}
                  </button>
                  <button
                      class="btn-delete-row"
                      aria-label="Delete activity"
                      onclick="deleteTransactionRecord('${id}')">
                      ${icon("trash-2")}
                  </button>
                </td>
            </tr>
            `;
        }).join("")}
      </table>
    </div>
  `;
}

function setTransactionFilter(event, type){
    transactionFilter = type;
    document
        .querySelectorAll(
            ".activity-chip"
        )
        .forEach(chip =>
            chip.classList.remove(
                "active"
            )
        );
    (event.currentTarget || event.target).classList.add(
        "active"
    );
    transactionDisplayCount = ACTIVITY_PAGE_SIZE;
    loadTransactions();
}

function setTransactionAccountFilter(accountId) {
    transactionAccountFilter = accountId || "ALL";
    const select = document.getElementById("transactionAccountFilter");
    if (select && select.value !== transactionAccountFilter) {
        select.value = transactionAccountFilter;
    }
    updateTransactionAccountLabel();
    transactionDisplayCount = ACTIVITY_PAGE_SIZE;
    loadTransactions();
}

// The account filter lists active accounts; a filter on an
// account that no longer exists goes back to all accounts.
function loadTransactionAccountFilter() {
    const select = document.getElementById("transactionAccountFilter");
    if (!select) return;
    const accounts = (appData.accounts || []).filter(a => a.active !== false);
    if (!accounts.some(a => a.accountId === transactionAccountFilter)) {
        transactionAccountFilter = "ALL";
    }
    select.innerHTML =
        `<option value="ALL">All accounts</option>` +
        accounts.map(a => `<option value="${escapeHtml(a.accountId)}">${escapeHtml(a.accountName || a.name || "Account")}</option>`).join("");
    select.value = transactionAccountFilter;
    updateTransactionAccountLabel();
}

// The account button shows the chosen account's name.
function updateTransactionAccountLabel() {
    const select = document.getElementById("transactionAccountFilter");
    const label = document.getElementById("transactionAccountLabel");
    if (!select || !label) return;
    const option = select.options && select.options[select.selectedIndex];
    label.textContent = option ? option.text : "All accounts";
}

function registerTransactionFilters() {
    const search =
        document.getElementById(
            "transactionSearch"
        );
    loadTransactionAccountFilter();
    if (!search) return;
    search.oninput = (e) => {
        transactionSearchTerm =
            e.target.value
                .toLowerCase();
        transactionDisplayCount = ACTIVITY_PAGE_SIZE;
        loadTransactions();
    };
}

function showMoreTransactions() {
    transactionDisplayCount += ACTIVITY_PAGE_SIZE;
    loadTransactions();
}

function collapseTransactions() {
    transactionDisplayCount = ACTIVITY_PAGE_SIZE;
    loadTransactions();
    requestAnimationFrame(() => {
        scrollToCardStart("execution");
    });
}

function loadTransactions() {
    const container =
        document.getElementById(
            "transactionsList"
        );
    const MAX_ACTIVITY_ROWS = 60;
    if (!container) return;

    const { newestFirst, running } = getActivityLedger();
    let recent = newestFirst;

    if (transactionAccountFilter !== "ALL") {
        recent =
            recent.filter(tx =>
                (tx.accountId || tx["Account ID"]) === transactionAccountFilter ||
                (tx.transferToAccountId || tx["Transfer To Account ID"]) === transactionAccountFilter
            );
    }

    if (transactionFilter !== "ALL") {
        recent =
            recent.filter(tx =>
                (
                    tx["Budget Type"]
                    || tx.budgetType
                ) === transactionFilter
            );
    }

    if (transactionSearchTerm) {
        recent =
            recent.filter(tx => {
                const searchText =
                `
                ${tx.Details || tx.details || ""}
                ${tx.Account || tx.account || ""}
                ${tx["Budget Type"] || tx.budgetType || ""}
                ${tx.budgetPosition || tx["Budget Position"] || ""}
                `
                .toLowerCase();
                return searchText.includes(
                    transactionSearchTerm
                );
            });
    }

    recent = recent.slice(0, MAX_ACTIVITY_ROWS);

    const filtered =
        transactionFilter !== "ALL" ||
        transactionAccountFilter !== "ALL" ||
        !!transactionSearchTerm;

    if (!recent.length) {
        container.innerHTML = renderEmptyState({
            iconName: "arrow-left-right",
            title: filtered
                ? "No matching activity"
                : "No activity yet",
            text: filtered
                ? "Try another account, filter or search."
                : "Record income, spending and transfers to keep your advice current.",
            actionLabel: filtered ? "" : "Record activity",
            actionTarget: "recordActivityLauncher"
        });
        return;
    }

    if (window.innerWidth > 768) {
        renderTransactionTable(container, recent, running);
        return;
    }

    const visible =
        recent.slice(
            0,
            transactionDisplayCount
        );

    container.innerHTML = `
        <div class="activity-list">
            ${renderTransactionCards(visible, running)}
        </div>
    `;

    if (recent.length > ACTIVITY_PAGE_SIZE) {
        container.innerHTML += `
            <div class="show-more-container">
                <div class="show-more-label">
                    Showing
                    ${Math.min(
                        transactionDisplayCount,
                        recent.length
                    )}
                    of
                    ${recent.length}
                    activities
                </div>
                ${transactionDisplayCount < recent.length
                    ? `
                        <button
                            class="btn-secondary"
                            onclick="showMoreTransactions()">
                            View More Activities
                        </button>
                      `
                    : `
                        <button
                            class="btn-secondary"
                            onclick="collapseTransactions()">
                            Collapse Activities
                        </button>
                      `
                }
            </div>
        `;
    }
}

// One activity as label and value rows, with Edit and Delete,
// in place of the old ⋮ menu.
function openTransactionDetail(transactionId) {
    const { running } = getActivityLedger();
    const tx = (appData.transactions || []).find(t => getTransactionId(t) === transactionId);
    if (!tx) return;

    const budgetType = tx["Budget Type"] || tx.budgetType || "";
    const entry = running.get(tx) || {};
    const info = entry.source;
    const destinationInfo = entry.destination;
    const billId = tx.recurringBillId || tx["Recurring Bill ID"];
    const bill = billId
        ? (appData.recurringBills || []).find(b => b.billId === billId)
        : null;
    const transferTo = tx.transferToAccount || tx["Transfer To Account"] || "";
    const position = tx.budgetPosition || tx["Budget Position"] || "";
    const id = escapeHtml(transactionId);

    openDetailSheet(tx.Details || tx.details || "Activity", `
        <div class="sheet-hero">
            <div class="sheet-hero-label">${escapeHtml(budgetType || "Amount")}</div>
            <div class="sheet-hero-value">${formatActivityAmount(budgetType, tx.Amount || tx.amount)}</div>
            <div class="sheet-hero-note">${escapeHtml(formatTransactionDate(tx.Date || tx.date))}</div>
        </div>
        ${renderDetailRows([
            { label: "Account", value: getTxAccountName(tx) },
            transferTo ? { label: budgetType === "Transfer" ? "To" : "Paid to", value: transferTo } : null,
            position && budgetType !== "Transfer" ? { label: "Category", value: position } : null,
            bill ? { label: "Recurring bill", value: bill.billName } : null,
            info ? {
                label: destinationInfo ? `${getTxAccountName(tx)} after` : "Balance after",
                value: formatCurrency(info.balance),
                note: info.isLiability ? "Still owed on this account" : "Left in this account"
            } : null,
            destinationInfo ? {
                label: `${transferTo || "Destination"} after`,
                value: formatCurrency(destinationInfo.balance),
                note: destinationInfo.isLiability ? "Still owed on this account" : "Now in this account"
            } : null
        ])}
        <div class="sheet-actions">
            <button class="btn-secondary" onclick="closeDetailSheet(); editTransaction('${id}')">${icon("pencil")} Edit activity</button>
            <button class="btn-secondary sheet-danger" onclick="closeDetailSheet(); deleteTransactionRecord('${id}')">${icon("trash-2")} Delete</button>
        </div>
    `);
}

// Quick actions under the advisor.
//
// Add expense opens the same Record Activity choice as
// "+ Record Activity" (Manual Entry or Scan Receipt); Manual
// Entry then opens the form already set to Expense and today.
// Log income goes straight to that form set to Income, because
// income has no receipt to scan.
function quickAddExpense() {
    if (typeof openQuickEntry === "function") {
        openQuickEntry();
        return;
    }
    openActivityMethodModal("Expense");
}

function quickAddActivity(budgetType) {
    if (typeof closeActivityMethodModal === "function") closeActivityMethodModal();
    resetTransactionForm();
    const typeSelect = document.getElementById("txBudgetType");
    if (typeSelect) {
        typeSelect.value = budgetType;
        toggleTransactionFields();
    }
    const dateInput = document.getElementById("txDate");
    if (dateInput) dateInput.value = todayInputValue();
    openTransactionModal();
    setTimeout(() => document.getElementById("txAmount")?.focus(), 50);
}

// ---------- Recent places ----------
// The last places you paid, as one-tap chips over Details. A tap
// fills in the name, category and account you used last time,
// so a repeat expense (Grab, the grocery, the toll) is amount +
// Save.
const RECENT_PLACES_LIMIT = 6;

function getRecentPlaces(limit = RECENT_PLACES_LIMIT) {
    const seen = new Set();
    const places = [];
    (appData.transactions || [])
        .filter(tx => (tx.budgetType || tx["Budget Type"]) === "Expense")
        .map(tx => ({ tx, time: getActivityTime(tx) }))
        .sort((a, b) => b.time - a.time)
        .forEach(({ tx }) => {
            const name = String(tx.Details || tx.details || "").trim();
            const key = name.toLowerCase();
            if (!name || seen.has(key) || places.length >= limit) return;
            seen.add(key);
            places.push({
                name,
                category: String(tx.budgetPosition || tx["Budget Position"] || ""),
                accountId: tx.accountId || tx["Account ID"] || ""
            });
        });
    return places;
}

function renderRecentPlaces() {
    const box = document.getElementById("txRecentPlaces");
    if (!box) return;
    const type = document.getElementById("txBudgetType")?.value;
    const places = type === "Expense" && !editingTransactionId ? getRecentPlaces() : [];
    box.hidden = !places.length;
    box.innerHTML = places.length
        ? `<span class="recent-places-label">Recent</span>` + places.map((place, i) =>
            `<button type="button" class="recent-place" onclick="pickRecentPlace(${i})">${escapeHtml(place.name)}</button>`
        ).join("")
        : "";
}

function pickRecentPlace(index) {
    const place = getRecentPlaces()[index];
    if (!place) return;
    const details = document.getElementById("txDetails");
    if (details) details.value = place.name;
    const account = document.getElementById("txAccount");
    if (account && [...account.options].some(o => o.value === place.accountId)) account.value = place.accountId;
    const category = document.getElementById("txBudgetPosition");
    if (category && [...category.options].some(o => o.value === place.category)) category.value = place.category;
    document.querySelectorAll("#txRecentPlaces .recent-place").forEach((chip, i) =>
        chip.classList.toggle("is-on", i === index));
    const amount = document.getElementById("txAmount");
    if (amount && !amount.value) amount.focus();
}

// Opens Record Activity filled in: type, amount, from and to
// account, details. Used by the advice's "Move ₱15,500 now"
// button (dashboard.js), so saving is the only step left.
function openPrefilledActivity({ budgetType, amount, details, fromAccountId, toAccountId }) {
    quickAddActivity(budgetType);
    const set = (id, value) => {
        const el = document.getElementById(id);
        if (el && value !== undefined && value !== null && value !== "") el.value = value;
    };
    set("txAmount", amount ? Number(amount).toFixed(2) : "");
    set("txDetails", details);
    if (fromAccountId) set("txAccount", fromAccountId);
    if (budgetType === "Savings" && toAccountId) {
        // A Savings category is named after its account.
        const account = (appData.accounts || []).find(a => a.accountId === toAccountId);
        const position = document.getElementById("txBudgetPosition");
        if (account && position && [...position.options].some(o => o.value === account.accountName)) {
            position.value = account.accountName;
        }
    }
    if (toAccountId) set("txToAccount", toAccountId);
    renderRecentPlaces();
    // Too much for the account? Say so before Save is tapped.
    if (typeof refreshTxFundsNotice === "function") refreshTxFundsNotice();
    // Focus the choice that comes next: the fix when the account is
    // short, otherwise Save.
    if (amount) setTimeout(() => (document.querySelector("#txFundsNotice .funds-notice-use") ||
        document.querySelector('#transactionModal button[onclick="addTransaction()"]'))?.focus(), 60);
}

// Fix potential date timezone offsets when editing transactions
// Replace editTransaction in script.js
let editingTransactionId = null;

function resetTransactionForm() {
    editingTransactionId = null;
    if (typeof clearFormErrors === "function") clearFormErrors("transactionModal");
    const fundsNotice = document.getElementById("txFundsNotice");
    if (fundsNotice) fundsNotice.innerHTML = "";
    document.getElementById("txAmount")?.classList.remove("field-short");
    if (typeof pendingAdviceRecordId !== "undefined") pendingAdviceRecordId = null;
    document.getElementById("txDate").value = "";
    document.getElementById("txAmount").value = "";
    document.getElementById("txDetails").value = "";
    if (document.getElementById("txBudgetType")) {
        document.getElementById("txBudgetType").selectedIndex = 0;
    }
    if (document.getElementById("txBudgetPosition")) {
        document.getElementById("txBudgetPosition").selectedIndex = 0;
    }
    if (document.getElementById("txAccount")) {
        document.getElementById("txAccount").selectedIndex = 0;
    }
    if (document.getElementById("txToAccount")) {
        document.getElementById("txToAccount").selectedIndex = 0;
    }
    toggleTransactionFields();
    const saveButton = document.querySelector('button[onclick="addTransaction()"]');
    if (saveButton) {
        saveButton.innerHTML =
            "Save Activity";
    }

}

function editTransaction(transactionId) {
    const tx = appData.transactions.find(t => (t.transactionId || t['Transaction ID']) === transactionId);
    if (!tx) return;
    
    // Store the actual unique ID instead of the row number
    editingTransactionId = tx.transactionId || tx['Transaction ID'];
    
    const rawDate = tx.Date || tx.date || "";
    let formattedDate = "";
    if (rawDate) {
        const parsed =
            parseTransactionDate(
                rawDate
            );
        
        if (parsed) {
        
            formattedDate =
                `${parsed.year}-${
                    String(
                        parsed.monthIndex + 1
                    ).padStart(2, "0")
                }-${
                    String(
                        parsed.day
                    ).padStart(2, "0")
                }`;
        }
    }
    
    document.getElementById("txDate").value = formattedDate;
    document.getElementById("txAmount").value = tx.Amount || 0;
    document.getElementById("txDetails").value = tx.Details || "";
    document.getElementById("txAccount").value =
    tx["Account ID"] ||
    tx.accountId ||
    "";
    document.getElementById("txBudgetType").value = tx["Budget Type"] || tx.budgetType || "";
    toggleTransactionFields();
    document.getElementById("txBudgetPosition").value = tx["Budget Position"] || tx.budgetPosition || "";
    renderWindfallPicker();
    
    const transferTo =
    tx["Transfer To Account ID"] ||
    tx.transferToAccountId ||
    "";
    if (document.getElementById("txToAccount")) {
        document.getElementById("txToAccount").value = transferTo;
    }
    
    const button = document.querySelector('button[onclick="addTransaction()"]');
    if (button) {
        button.innerHTML = "Save Changes";
    }
    
    openTransactionModal();
}

async function deleteTransactionRecord(transactionId) {
    // Gone at once, with Undo in the toast (saving.js).
    if (typeof deleteActivityInstantly === "function") {
        return deleteActivityInstantly(transactionId);
    }
    const confirmed = await showConfirmDialog("Delete Transaction", "Delete this transaction?");
    if (!confirmed) return;
    
    // Updated 'transactionId=' to 'id='
    await apiPost("deleteTransaction", {
        mode: appMode,
        id: transactionId
    });
    
    await loadData();
    
    await refreshUI();
    showStatus("Transaction deleted", "success");
}

function loadTransferAccounts() {
    const dropdown = document.getElementById("txToAccount");
    if (!dropdown) return;

    dropdown.innerHTML = "";

    appData.accounts.forEach(account => {
        const accountId =
            account.accountId ||
            account["Account ID"];

        const name =
            account.accountName ||
            account.name ||
            account["Account Name"];

        dropdown.innerHTML += `
            <option value="${accountId}">
                ${name}
            </option>
        `;
    });
}

function openTransactionModal() {
    document
        .getElementById("transactionModal")
        .classList.add("show");
}

function closeTransactionModal() {
    document
        .getElementById("transactionModal")
        .classList.remove("show");
    resetTransactionForm()
}

let editingCategoryId = null;

function openCategoryModal() {

    const budgetType =
        document.getElementById(
            "txBudgetType"
        )?.value || "Expense";

    document.getElementById(
        "modalBudgetType"
    ).value = budgetType;

    const funding =
        document.getElementById(
            "modalFundingSource"
        );

    if (funding) {
        funding.innerHTML = "";

        appData.accounts.forEach(account => {
            funding.innerHTML += `
                <option value="${account.accountId}">
                    ${account.accountName}
                </option>
            `;
        });
    }

    document
        .getElementById("categoryModal")
        .classList.add("show");
}

function closeCategoryModal() {

    document
        .getElementById("categoryModal")
        .classList.remove("show");

    document.getElementById(
        "modalCategoryName"
    ).value = "";

    document.getElementById(
        "modalCategoryGroup"
    ).value = "Other";

    const deleteButton =
        document.getElementById(
            "deleteCategoryButton"
        );
    
    if (deleteButton)
    {
        deleteButton.remove();
    }

    const actionBar =
        document.querySelector(
            ".category-modal-actions"
        );
    
    if (actionBar)
    {
        const saveButton =
            actionBar.querySelector(
                "button:not(#deleteCategoryButton)"
            );
    
        if (saveButton)
        {
            actionBar.parentNode.insertBefore(
                saveButton,
                actionBar
            );
        }
    
        actionBar.remove();
    }

    editingCategoryId = null;

    const title =
        document.querySelector(
            "#categoryModal h2"
        );

    if (title) {
        title.textContent =
            "Create Category";
    }

    // After editing a category the button said "Save Changes".
    const saveButton =
        document.querySelector(
            "#categoryModal button[onclick=\"saveCategoryFromModal()\"]"
        );

    if (saveButton) {
        saveButton.textContent =
            "Save Category";
    }
}

async function saveCategoryFromModal() {

    const categoryName =
        document.getElementById(
            "modalCategoryName"
        )?.value?.trim();

    const budgetType =
        document.getElementById(
            "modalBudgetType"
        )?.value;

    const group =
        document.getElementById(
            "modalCategoryGroup"
        )?.value || "Other";

    const fundingSource =
        document.getElementById(
            "modalFundingSource"
        )?.value;

    if (typeof checkFields === "function") {
        const sameName = (appData?.categories || []).some(c => c.categoryId !== editingCategoryId &&
            c.budgetType === budgetType &&
            String(c.categoryName || "").trim().toLowerCase() === String(categoryName || "").toLowerCase());
        const ok = checkFields([
            { field: "modalCategoryName", ok: !!categoryName, message: "Give the category a name, like Groceries." },
            { field: "modalCategoryName", ok: !sameName, message: `You already have a ${String(budgetType || "").toLowerCase()} category with this name.` }
        ], "categoryModal");
        if (!ok) return;
    } else if (!categoryName) {
        showStatus(
            "Category name required",
            "warning"
        );
        return;
    }

    const action =
        editingCategoryId
            ? "updateCategory"
            : "addCategory";

    const payload = {
        mode: appMode,
        categoryName,
        budgetType,
        group,
        preferredFundingSource: fundingSource
    };

    if (editingCategoryId) {
        payload.categoryId = editingCategoryId;
    }

    // The new category has to be in the lists before it can be
    // picked, so the button spins until the Sheet's copy is back.
    const saved = await saveWithSpinner(
        'button[onclick="saveCategoryFromModal()"]',
        "categoryForm",
        async () => {
            await apiSave(action, payload);
            await loadData();
        }
    );
    if (!saved) return;

    // Refresh BOTH consumers
    loadTransactionPositions();
    loadRecurringBillPositions();

    // Reselect newly-created category
    setTimeout(() => {

        const txCategory =
            document.getElementById(
                "txBudgetPosition"
            );

        if (txCategory) {
            txCategory.value = categoryName;
        }

        const billCategory =
            document.getElementById(
                "billBudgetPosition"
            );

        if (billCategory) {
            billCategory.value = categoryName;
        }

        // Opened from Scan Receipt: pick it there too.
        if (
            budgetType === "Expense" &&
            document.getElementById("receiptModal")?.classList.contains("show") &&
            typeof pickReceiptCategory === "function"
        ) {
            pickReceiptCategory(categoryName);
        }

    }, 10);

    showStatus(
        editingCategoryId
            ? "Category updated"
            : "Category created",
        "success"
    );

    editingCategoryId = null;

    closeCategoryModal();
}


function editCategory(categoryId) {

    const category =
        appData.categories.find(
            c => c.categoryId === categoryId
        );

    if (!category) return;

    editingCategoryId = categoryId;

    const funding =
        document.getElementById(
            "modalFundingSource"
        );

    if (funding) {

        funding.innerHTML = "";

        appData.accounts.forEach(account => {

            funding.innerHTML += `
                <option value="${account.accountId}">
                    ${account.accountName}
                </option>
            `;
        });
    }

    document.getElementById(
        "modalCategoryName"
    ).value =
        category.categoryName || "";

    document.getElementById(
        "modalBudgetType"
    ).value =
        category.budgetType || "Expense";

    document.getElementById(
        "modalCategoryGroup"
    ).value =
        category.group || "Other";

    document.getElementById(
        "modalFundingSource"
    ).value =
        category.preferredFundingSourceId || "";

    document.querySelector(
        "#categoryModal h2"
    ).textContent =
        "Edit Category";

    document.querySelector(
        "#categoryModal button[onclick=\"saveCategoryFromModal()\"]"
    ).textContent =
        "Save Changes";

    injectCategoryDeleteButton(category);

    document
        .getElementById("categoryModal")
        .classList.add("show");
}

// The Save button is found by what it does, not as "the first
// button": the header's X is a button too (it used to be renamed
// "Save Changes" and the Delete bar was built around it).
function injectCategoryDeleteButton(category){
    let existingDelete =
        document.getElementById(
            "deleteCategoryButton"
        );

    if (existingDelete)
    {
        existingDelete.remove();
    }

    let actionBar =
        document.querySelector(
            ".category-modal-actions"
        );

    const saveButton =
        document.querySelector(
            "#categoryModal button[onclick=\"saveCategoryFromModal()\"]"
        );

    if (!saveButton)
        return;

    if (!actionBar)
    {
        actionBar =
            document.createElement(
                "div"
            );

        actionBar.className =
            "category-modal-actions";

        saveButton.parentNode.insertBefore(
            actionBar,
            saveButton
        );

        actionBar.appendChild(
            saveButton
        );
    }

    const deleteButton =
        document.createElement(
            "button"
        );

    deleteButton.id =
        "deleteCategoryButton";

    deleteButton.type =
        "button";

    deleteButton.className =
        "btn-danger";

    deleteButton.textContent =
        "Delete Category";

    deleteButton.onclick =
        async () =>
    {
        await deleteCategoryFromManager(
            category.categoryId,
            category.categoryName
        );

        closeCategoryModal();
        closeCategoryManagerModal();
    };

    actionBar.appendChild(
        deleteButton
    );
}

// Which form opened Manage Categories ("transaction", "bill" or
// "receipt" for Scan Receipt), so a new category is picked there
// straight away.
let categoryManagerContext = "transaction";

function getCategoryFormContext()
{
    if (document.getElementById("receiptModal")?.classList.contains("show")) return "receipt";
    if (document.getElementById("billModal")?.classList.contains("show")) return "bill";
    return "transaction";
}

function openCategoryManagerModal()
{
    categoryManagerContext = getCategoryFormContext();
    renderCategoryManager();

    document
        .getElementById(
            "categoryManagerModal"
        )
        .classList.add("show");
}

function closeCategoryManagerModal()
{
    document
        .getElementById(
            "categoryManagerModal"
        )
        .classList.remove("show");
}

function renderCategoryManager()
{
    const container =
        document.getElementById(
            "categoryManagerList"
        );

    if (!container)
        return;

    const categories =
        appData.categories || [];

    const addForm = renderQuickCategoryForm();

    if (!categories.length)
    {
        container.innerHTML =
            addForm + "<p class=\"category-empty\">No categories yet. Add your first one above.</p>";

        return;
    }

    const grouped = {};

    categories.forEach(category =>
    {
        const type =
            category.budgetType ||
            category["Budget Type"] ||
            "Other";

        if (!grouped[type])
        {
            grouped[type] = [];
        }

        grouped[type].push(category);
    });

    let html = addForm;

    Object.keys(grouped)
        .sort()
        .forEach(type =>
    {
        html += `
            <div class="category-group">

                <div class="category-group-title">
                    ${escapeHtml(type)}
                </div>
        `;

        grouped[type]
            .forEach(category =>
        {
            const categoryId =
                category.categoryId ||
                category["Category ID"] ||
                "";

            const categoryName =
                category.categoryName ||
                category["Category Name"] ||
                "Unnamed Category";
            
            const used =
                isCategoryUsed(
                    categoryName
                );

            html += `
                <div class="category-manager-row" data-category-id="${escapeHtml(category.categoryId || "")}">

            <div>
            
                <div class="category-name">
                    ${escapeHtml(categoryName)}
                </div>
            
                <div class="
                    category-badge
                    ${used ? 'used' : 'unused'}
                ">
                    ${used ? 'USED' : 'UNUSED'}
                </div>
            
            </div>

            <button
                class="btn-secondary"
                onclick="
                    closeCategoryManagerModal();
                    editCategory('${categoryId}');
                ">
                ${icon("pencil")}
            </button>

                </div>
            `;
        });

        html += `</div>`;
    });

    container.innerHTML = html;
}

function isCategoryUsed(categoryName)
{
    const usedInTransactions =
        appData.transactions.some(
            tx =>
                (
                    tx["Budget Position"] ||
                    tx.budgetPosition
                ) === categoryName
        );

    const usedInBills =
        appData.recurringBills.some(
            bill =>
                (
                    bill["Budget Position"] ||
                    bill.budgetPosition
                ) === categoryName
        );

    return (
        usedInTransactions ||
        usedInBills
    );
}

async function deleteCategoryFromManager(
    categoryId,
    categoryName
)
{
    const confirmed =
        await showConfirmDialog(
            "Delete Category",
            `Delete "${categoryName}"?`
        );

    if (!confirmed)
        return;

    const row = document.querySelector(`[data-category-id="${categoryId}"]`);
    if (row) row.classList.add("is-removing");
    showStatus("Deleting category…", "info");

    try
    {
        await apiSave("deleteCategory", {
            mode: appMode,
            categoryId
        });
    }
    catch (error)
    {
        if (row) row.classList.remove("is-removing");
        showStatus(
            (error && error.message && error.message !== "Not saved" && !isConnectionError(error))
                ? error.message
                : "Couldn't delete the category. Check your connection and try again.",
            "warning"
        );
        return;
    }

    await loadData();

    renderCategoryManager();

    loadTransactionPositions();

    loadRecurringBillPositions();

    showStatus(
        "Category deleted",
        "success"
    );
}

// ---------- Adding a category from Manage Categories ----------
//
// A short form at the top of Manage Categories: a name and a type
// (the type of the form you came from), then "Add category". The
// new category is saved to the Categories tab of your Sheet (the
// same addCategory call the full Create Category form uses) and
// picked in the form you came from.

const QUICK_CATEGORY_TYPES = ["Expense", "Income", "Savings", "Debt"];

function renderQuickCategoryForm()
{
    // A scanned receipt is always an expense.
    const formType =
        categoryManagerContext === "receipt"
            ? "Expense"
            : categoryManagerContext === "bill"
                ? document.getElementById("billBudgetType")?.value
                : document.getElementById("txBudgetType")?.value;
    const type = QUICK_CATEGORY_TYPES.includes(formType) ? formType : "Expense";

    return `
        <form class="category-quick-add" onsubmit="event.preventDefault(); createQuickCategory();">
            <label for="quickCategoryName">New category</label>
            <div class="category-quick-row">
                <input type="text" id="quickCategoryName" maxlength="40"
                    placeholder="e.g. Eyewear" autocomplete="off" />
                <select id="quickCategoryType" aria-label="Budget type">
                    ${QUICK_CATEGORY_TYPES.map(t =>
                        `<option value="${t}"${t === type ? " selected" : ""}>${t}</option>`).join("")}
                </select>
            </div>
            <button type="submit" class="btn-primary category-quick-save" id="quickCategorySave">
                ${icon("plus")} Add category
            </button>
            <button type="button" class="category-more-link"
                onclick="closeCategoryManagerModal(); openCategoryModal();">
                More options (group, funding source)
            </button>
        </form>
    `;
}

// Checks a new category name: { error } or { name }.
function validateNewCategoryName(rawName, budgetType)
{
    const name = String(rawName || "").replace(/\s+/g, " ").trim();
    if (!name) return { error: "Type a name for the category." };
    if (name.length > 40) return { error: "Keep the name under 40 letters." };
    const existing = (appData.categories || []).find(c =>
        String(c.categoryName || c["Category Name"] || "").trim().toLowerCase() === name.toLowerCase() &&
        String(c.budgetType || c["Budget Type"] || "") === budgetType);
    if (existing) return { error: `"${existing.categoryName || name}" is already a ${budgetType} category.`, existing };
    return { name };
}

// Picks a category in the form Manage Categories was opened from.
function pickCategoryInForm(name, budgetType)
{
    if (categoryManagerContext === "receipt")
    {
        // Scan Receipt lists expense categories only.
        if (budgetType === "Expense" && typeof pickReceiptCategory === "function")
        {
            pickReceiptCategory(name);
        }
        else if (typeof refreshReceiptCategories === "function")
        {
            refreshReceiptCategories();
        }
        return;
    }
    const ids = categoryManagerContext === "bill"
        ? { type: "billBudgetType", list: "billBudgetPosition", reload: loadRecurringBillPositions }
        : { type: "txBudgetType", list: "txBudgetPosition", reload: loadTransactionPositions };
    const typeSelect = document.getElementById(ids.type);
    if (typeSelect && typeSelect.value !== budgetType) typeSelect.value = budgetType;
    ids.reload();
    const list = document.getElementById(ids.list);
    if (list) list.value = name;
}

let quickCategorySaving = false;

async function createQuickCategory()
{
    if (quickCategorySaving) return;
    const budgetType = document.getElementById("quickCategoryType")?.value || "Expense";
    const check = validateNewCategoryName(document.getElementById("quickCategoryName")?.value, budgetType);
    if (check.error)
    {
        if (check.existing || typeof showFieldError !== "function") showStatus(check.error, "warning");
        if (check.existing)
        {
            closeCategoryManagerModal();
            pickCategoryInForm(check.existing.categoryName, budgetType);
        }
        else
        {
            if (typeof showFieldError === "function") showFieldError("quickCategoryName", check.error);
            document.getElementById("quickCategoryName")?.focus();
        }
        return;
    }

    quickCategorySaving = true;
    const button = document.getElementById("quickCategorySave");
    if (typeof setButtonBusy === "function") setButtonBusy(button, true, "Adding…");
    else if (button) { button.disabled = true; button.textContent = "Adding…"; }

    try
    {
        // Paid from the account chosen in the form, if any.
        const fundingId = {
            bill: "billAccount",
            receipt: "ocrAccount",
            transaction: "txAccount"
        }[categoryManagerContext];
        const fundingValue = document.getElementById(fundingId)?.value;
        const response = await apiPost("addCategory", {
            mode: appMode,
            categoryName: check.name,
            budgetType,
            group: "Other",
            preferredFundingSource: fundingValue || ""
        });
        const result = response && typeof response.json === "function"
            ? await response.json().catch(() => ({}))
            : response || {};
        if (result.success === false)
        {
            throw new Error(result.message || result.error || "Not saved");
        }

        await loadData();
        closeCategoryManagerModal();
        pickCategoryInForm(check.name, budgetType);
        showStatus(`Category added: ${check.name}`, "success");
    }
    catch (error)
    {
        console.error("Adding a category failed:", error);
        showStatus("Couldn't add the category. Check your connection and try again.", "error");
    }
    finally
    {
        quickCategorySaving = false;
        if (typeof setButtonBusy === "function") setButtonBusy(button, false);
        if (button) { button.disabled = false; button.innerHTML = `${icon("plus")} Add category`; }
    }
}
