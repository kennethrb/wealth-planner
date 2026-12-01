let billDisplayCount = 5;

function openBillModal() {

    if (!editingBillId) {

        document.getElementById(
            "billFormTitle"
        ).textContent =
            "Add Recurring Bill";

        document.getElementById(
            "billFormSubmitBtn"
        ).textContent =
            "Add Bill";
    }

    const modal =
        document.getElementById(
            "billModal"
        );

    if (modal) {
        modal.classList.add("show");
    }
}

function closeBillModal() {
    const formTitle =
        document.getElementById(
            "billFormTitle"
        );
    
    if (formTitle) {
        formTitle.textContent =
            "Add Recurring Bill";
    }

    editingBillId = null;

    document.getElementById("billName").value = "";
    document.getElementById("billAmount").value = "";
    document.getElementById("billDueDay").value = "";

    document.getElementById(
        "billCommitmentType"
    ).value = "BILL";

    document.getElementById(
        "billFormSubmitBtn"
    ).textContent = "Add Bill";

    const modal =
        document.getElementById(
            "billModal"
        );
    
    if (modal) {
        modal.classList.remove("show");
    }
}

function cancelRecurringBillEdit() {
    closeBillModal();
}

async function addRecurringBill() {
    const billNameInput = document.getElementById("billName");
    const commitmentType =
        document.getElementById(
            "billCommitmentType"
        )?.value || "BILL";
    const budgetTypeInput = document.getElementById("billBudgetType");
    const budgetPositionInput = document.getElementById("billBudgetPosition");
    const amountTypeInput = document.getElementById("billAmountType");
    const amountInput = document.getElementById("billAmount");
    const dueDayInput = document.getElementById("billDueDay");
    const accountInput = document.getElementById("billAccount");

    const billName = billNameInput?.value;
    const budgetType = budgetTypeInput?.value;
    const budgetPosition = budgetPositionInput?.value;
    const amountType = amountTypeInput?.value;
    const amount = amountInput?.value;
    const dueDay = dueDayInput?.value;
    const account = accountInput?.value;

    if (typeof checkFields === "function") {
        // Every problem under its own field (formCheck.js).
        const day = Number(dueDay);
        const needsTo = budgetType === "Savings" || budgetType === "Debt";
        const ok = checkFields([
            { field: "billName", ok: !!String(billName || "").trim(), message: "Give the bill a name, like Electricity." },
            { field: "billBudgetPosition", ok: !!budgetPosition, message: "Choose a category." },
            { field: "billAmount", ok: amountType === "Variable" ? isZeroOrMore(amount) && String(amount || "").trim() !== "" : isPositiveAmount(amount),
                message: amountType === "Variable" ? "Enter a usual amount. You can change it each month." : (amount ? "Enter an amount above zero." : "Enter the amount.") },
            { field: "billDueDay", ok: Number.isInteger(day) && day >= 1 && day <= 31, message: "Enter a day of the month from 1 to 31." },
            { field: "billAccount", ok: !!account, message: "Choose the account it's paid from." }
        ].filter(check => check.field !== "billBudgetPosition" || !needsTo || document.getElementById("billBudgetPosition")?.options.length), "billModal");
        if (!ok) return;
    } else if (!billName || !amount || !dueDay) {
        showStatus("Please complete all required fields.", "warning");
        return;
    }

    // The button spins and the form locks until the Sheet answers;
    // a failure keeps the form open with "Try again" (saving.js).
    const wasEditing = !!editingBillId;
    const params = {
        mode: appMode,
        billName,
        commitmentType,
        budgetType,
        budgetPosition,
        amountType,
        amount,
        dueDay,
        account
    };
    if (wasEditing) params.billId = editingBillId;

    const outcome = await runVisibleSave({
        button: document.getElementById("billFormSubmitBtn"),
        key: "billForm",
        save: () => apiSave(wasEditing ? "updateRecurringBill" : "addRecurringBill", params)
    });
    if (!outcome.ok) return;

    cancelRecurringBillEdit();

    showStatus(
        wasEditing
            ? "Recurring bill updated"
            : "Recurring bill created",
        "success"
    );

    refreshAfterSave();
}

async function deleteRecurringBill(billId) {
    const confirmed = await showConfirmDialog("Delete Recurring Bill", "Delete this recurring bill?");
    if (!confirmed) return;
    await sendRecurringBillDelete(billId);
}

async function sendRecurringBillDelete(billId) {
    showStatus("Deleting bill…", "info");
    try {
        await apiSave("deleteRecurringBill", {
            mode: appMode,
            billId
        });
    } catch (error) {
        console.error("deleteRecurringBill error:", error);
        showActionToast("Couldn't delete the bill. Check your connection.", "error", "Retry", () => sendRecurringBillDelete(billId), 8000);
        return;
    }
    showStatus("Recurring bill deleted", "success");
    refreshAfterSave();
}


// Edit recurring bill amount

let editingBillId = null;
function editRecurringBill(billId) {

    const formTitle =
        document.getElementById(
            "billFormTitle"
        );
    
    if (formTitle) {
        formTitle.textContent =
            "Edit Recurring Bill";
    }
    const bill =
        appData.recurringBills.find(
            b => b.billId === billId
        );

    if (!bill) return;

    editingBillId = billId;
    
    openBillModal();

    document.getElementById("billName").value =
        bill.billName;

    document.getElementById("billCommitmentType").value =
        bill.commitmentType || "BILL";

    document.getElementById("billBudgetType").value =
        bill.budgetType;

    loadRecurringBillPositions();

    document.getElementById("billBudgetPosition").value =
        bill.budgetPosition;

    document.getElementById("billAmountType").value =
        bill.amountType;

    document.getElementById("billAmount").value =
        bill.defaultAmount;

    document.getElementById("billDueDay").value =
        bill.dueDay;

    document.getElementById("billAccount").value =
        bill.accountId;

    document.getElementById(
        "billFormSubmitBtn"
    ).textContent =
        "Save Changes";

}


// Generate transactions from recurring bills
async function generateBills() {
  const confirmed = await showConfirmDialog("Generate Bills","Generate transactions from all active recurring bills?");
  if (!confirmed) return;

  showStatus("Recording bills…", "info");
  let result;
  try {
      result = await apiSave("generateBills", {
          mode: appMode
      });
  } catch (error) {
      console.error("generateBills error:", error);
      showActionToast("Couldn't record the bills. Check your connection.", "error", "Retry", () => generateBills(), 8000);
      return;
  }

  showStatus(`${result.count} bills generated`,"success");
  refreshAfterSave();
}

function loadUpcomingBills() {
  const container = document.getElementById("upcomingBills");
  if (!container) return;

const activeBills =
    (appData.recurringBills || [])
        .filter(bill =>
            bill.active &&
            (
                bill.commitmentType === "BILL" ||
                bill.commitmentType === "DEBT"
            )
        );

  if (!activeBills.length) {
    container.innerHTML = `
      <div class="card">
        <h2>${icon("calendar-days")} Upcoming Bills</h2>
        ${renderEmptyState({
            iconName: "calendar-days",
            title: "No bills due before payday",
            text: "Add a recurring bill and the advisor will plan cash for it automatically."
        })}
      </div>
    `;
    return;
  }

  const today = new Date();
  // Unpaid bills whose date in this pay cycle has already passed.
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const overdueIds = new Set(getOutstandingCycleBills()
      .filter(b => getCycleDueDate(b) < startOfToday)
      .map(b => b.billId));
  const currentDay = today.getDate();
  const currentMonth = today.getMonth();
  const currentYear = today.getFullYear();

  const checkIsPaid =
    isBillPaidThisCycle;

  // Helper: calculate raw remaining days for sorting
    const getDaysRemaining = (bill) => {
    
        if (checkIsPaid(bill))
            return 999;
    
        const dueDate =
            getNextDueDate(
                Number(bill.dueDay)
            );
    
        return Math.ceil(
            (dueDate - today) /
            (1000 * 60 * 60 * 24)
        );
    
    };

  // Sort by urgency: Overdue -> Due Soon -> Future -> Paid
  activeBills.sort((a, b) => getDaysRemaining(a) - getDaysRemaining(b));

  // Calculate totals BEFORE rendering HTML
  let paidCount = 0;
  let dueCount = 0;
  let overdueCount = 0;
  let totalBillsAmount = 0;
  let paidAmount = 0;

    activeBills.forEach(bill => {
        const isPaid = checkIsPaid(bill);
        const amount = Number(bill.defaultAmount || 0);
        totalBillsAmount += amount;
        if (isPaid) {
            paidCount++;
            paidAmount += amount;
        } else {
            const dueDate = getNextDueDate(Number(bill.dueDay));
            const daysRemaining = Math.ceil(
                (dueDate - today) / (1000 * 60 * 60 * 24));
            dueCount++;
            if (daysRemaining <= 0) {
                overdueCount++;
            }
        }
    });

  const remainingAmount = totalBillsAmount - paidAmount;
  // Find next unpaid bill due
    const nextBill = activeBills
        .filter(bill => !checkIsPaid(bill))
        .sort((a, b) => {
    
            const nextA =
                getNextDueDate(
                    Number(a.dueDay)
                );
    
            const nextB =
                getNextDueDate(
                    Number(b.dueDay)
                );
    
            return nextA - nextB;
    
        })[0];

    const nextBillDueDate =
        nextBill
            ? getNextDueDate(
                Number(nextBill.dueDay)
              )
            : null;
    
    const nextBillDays =
        nextBillDueDate
            ? Math.ceil(
                (nextBillDueDate - today) /
                (1000 * 60 * 60 * 24)
              )
            : null;
  // Calculate bill completion percentage
  const totalBills = activeBills.length;
  const completionPercent = totalBills > 0 ? Math.round((paidCount / totalBills) * 100) : 0;

  container.innerHTML = `
    <div class="card">
      <h2>${icon("bell")} Upcoming Bills</h2>
      <div class="funding-row">
      <span>Bill Completion</span>
      <span>${paidCount}/${totalBills} (${completionPercent}%)</span>
    </div>
    
    <div class="progress-mini">
      <div class="progress-mini-fill" style="width:${completionPercent}%"></div>
    </div>


      <div class="funding-row">
        <span>${icon("circle-check")} Paid Bills</span>
        <span>${paidCount}</span>
      </div>
      <div class="funding-row">
        <span>${icon("clock")} Remaining Bills</span>
        <span>${dueCount}</span>
      </div>
      <div class="funding-row">
        <span>${icon("triangle-alert")} Overdue Bills</span>
        <span>${overdueCount}</span>
      </div>
      <div class="funding-row">
        <span>Total Bills</span>
        <span>${formatCurrency(totalBillsAmount)}</span>
      </div>
      <div class="funding-row">
        <span>Paid Amount</span>
        <span>${formatCurrency(paidAmount)}</span>
      </div>
      <div class="funding-row">
        <span>Remaining Amount</span>
        <span>${formatCurrency(remainingAmount)}</span>
      </div>
      ${nextBill ? `
      <div class="funding-row">
        <span>${icon("calendar-days")} Next Bill Due</span>
        <span></span>
      </div>
      
      <div class="funding-row">
        <div>
          <div>${nextBill.billName}</div>
            <small>
            ${formatDueIn(nextBillDays)}
            </small>
        </div>
        <span>${formatCurrency(nextBill.defaultAmount)}</span>
      </div>
      ` : `
      <div class="funding-row">
        <span>${icon("party-popper")} All Bills Paid</span>
        <span>${icon("circle-check")}</span>
      </div>
      `}

      <hr>

      ${activeBills.map(bill => {
        const isPaid = checkIsPaid(bill);
        const dueDate =
            getNextDueDate(
                Number(bill.dueDay)
            );
        
        const daysRemaining =
            Math.ceil(
                (dueDate - today) /
                (1000 * 60 * 60 * 24)
            );
        let status = "";
        let statusClass = "";

        const overdueDate = !isPaid && overdueIds.has(bill.billId)
            ? getCycleDueDate(bill)
            : null;

        if (isPaid) {
            status = "Paid";
            statusClass = "text-success";
        } else if (overdueDate) {
            status = `${icon("triangle-alert")}${formatBillDue(overdueDate)}`;
            statusClass = "bill-overdue";
        } else if (daysRemaining <= 0) {
            status = "Due today";
            statusClass = "bill-overdue";
        } else if (daysRemaining <= 7) {
            status = `${icon("clock")}${formatDueIn(daysRemaining)}`;
            statusClass = "bill-due-soon";
        } else {
            status = `${icon("calendar-days")}${formatDueIn(daysRemaining)}`;
            statusClass = "bill-upcoming";
        }

        return `
          <div class="funding-row">
            <div>
              <div>${bill.billName}</div>
              <small class="${statusClass}">${status}</small>
            </div>
            <span class="amount">${formatCurrency(bill.defaultAmount)}</span>
          </div>
        `;
      }).join("")}
    </div>
  `;
}

function loadRecurringBills() {

    const container =
        document.getElementById(
            "recurringBillsList"
        );

    if (!container) return;

    const allBills =
        appData.recurringBills || [];
    
    const bills =
    allBills.slice(
        0,
        billDisplayCount
    );

    if (!bills.length) {

        container.innerHTML = `
            ${typeof renderBillWatchPlanBlock === "function" ? renderBillWatchPlanBlock() : ""}
            ${renderEmptyState({
                iconName: "repeat",
                title: "No recurring bills yet",
                text: "Add rent, loans, utilities and subscriptions once. The advisor keeps cash aside for each one.",
                actionLabel: "Add bill",
                actionTarget: "openBillModal"
            })}
        `;

        return;
    }

    const totalCommitments =
        allBills.reduce(
            (sum, bill) =>
                sum +
                Number(
                    bill.defaultAmount || 0
                ),
            0
        );

    const allBillsHtml = `

        <div
            class="commitment-summary">

            <div
                class="commitment-label">

                ALL MONTHLY BILLS

            </div>

            <div
                class="commitment-total">

                ${formatCurrencyWhole(
                    totalCommitments
                )}

            </div>

            <div
                class="commitment-meta">

            ${allBills.length}
            ${allBills.length === 1 ? "bill" : "bills"} a month

            </div>

        </div>

        <div class="commitment-grid">

            ${bills.map(bill => {

                const badgeClass =
                    (
                        bill.commitmentType
                        === "DEBT"
                    )
                    ? "commitment-debt"
                    : (
                        bill.commitmentType
                        === "CASH_REQUIREMENT"
                    )
                    ? "commitment-cash"
                    : (
                        bill.commitmentType
                        === "LIFESTYLE"
                    )
                    ? "commitment-lifestyle"
                    : "commitment-bill";

                return `

                    <button type="button"
                        class="commitment-card commitment-card-button"
                        onclick="openBillDetail('${escapeHtml(bill.billId)}')"
                        aria-label="${escapeHtml(bill.billName)} details">

                        <div class="commitment-top-row">

                            <div
                                class="
                                    commitment-badge
                                    ${badgeClass}
                                ">

                                ${bill.commitmentType
                                    .replaceAll(
                                        "_",
                                        " "
                                    )}

                            </div>

                            <span class="row-chevron">${icon("chevron-right")}</span>

                        </div>

                        <div class="commitment-main-row">

                            <div class="commitment-name">
                                ${escapeHtml(bill.billName)}
                            </div>

                            <div class="commitment-amount">
                                ${typeof renderBillWatchAmount === "function"
                                    ? renderBillWatchAmount(bill)
                                    : formatCurrency(bill.defaultAmount)}
                            </div>

                        </div>

                        <div class="commitment-footer-row">

                            <div class="commitment-due">
                                ${formatDueDay(bill.dueDay)}
                            </div>

                            ${typeof renderBillWatchTag === "function" ? renderBillWatchTag(bill) : ""}
                            ${typeof renderDebtBillTag === "function" ? renderDebtBillTag(bill) : ""}

                        </div>

                    </button>

                `;

            }).join("")}

        </div>

        ${
        allBills.length > 5
        ? `
        <div class="show-more-container">
        
            <div class="show-more-label">
                Showing
                ${Math.min(
                    billDisplayCount,
                    allBills.length
                )}
                of
                ${allBills.length}
                bills
            </div>
        
            ${
                billDisplayCount <
                allBills.length
        
                ? `
                <button
                    class="btn-secondary"
                    onclick="
                        showMoreBills()
                    ">
                    Show all bills
                </button>
                `
        
                : `
                <button
                    class="btn-secondary"
                    onclick="
                        collapseBills()
                    ">
                    Show fewer
                </button>
                `
            }
        
        </div>
        `
        : ""
        }

    `;

    // With bills due before payday listed above (Bills to pay),
    // the full list folds away so each bill shows once on Plan.
    const hasDueBills =
        typeof getOutstandingCycleBills === "function" &&
        getOutstandingCycleBills().length > 0;

    // Bill watch sits above the list, so a bill that changed is
    // seen even while the list is folded (billWatch.js).
    const watchHtml =
        typeof renderBillWatchPlanBlock === "function"
            ? renderBillWatchPlanBlock()
            : "";

    container.innerHTML = watchHtml + (hasDueBills
        ? renderFold(
            "allMonthlyBills",
            `<span class="bills-fold-label">All monthly bills</span>
             <span class="bills-fold-meta">${allBills.length} ${allBills.length === 1 ? "bill" : "bills"} · ${formatCurrencyWhole(totalCommitments)} a month</span>`,
            allBillsHtml,
            "fold bills-fold"
        )
        : allBillsHtml);
}

// One bill as label and value rows, with Edit and Delete in
// place of the old ⋮ menu.
function openBillDetail(billId) {
    const bill = (appData.recurringBills || []).find(b => b.billId === billId);
    if (!bill) return;

    const id = escapeHtml(billId);
    const today = new Date();
    const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const dueDate = getNextDueDate(Number(bill.dueDay) || 1);
    const daysToDue = Math.round((dueDate - startOfToday) / 86400000);
    const account = (appData.accounts || []).find(a => a.accountId === bill.accountId);
    const paid = isBillPaidThisCycle(bill);

    const payments = (appData.transactions || [])
        .filter(tx => String(tx.recurringBillId || tx["Recurring Bill ID"] || "").trim() === String(bill.billId).trim())
        .sort((a, b) => getActivityTime(b) - getActivityTime(a));
    const lastPaid = payments[0];

    const typeLabel = String(bill.commitmentType || "BILL").replaceAll("_", " ").toLowerCase();

    openDetailSheet(bill.billName || "Bill", `
        <div class="sheet-hero">
            <div class="sheet-hero-label">${escapeHtml(typeLabel)}</div>
            <div class="sheet-hero-value">${formatCurrency(bill.defaultAmount)}</div>
            <div class="sheet-hero-note">${escapeHtml(formatDueDay(bill.dueDay).replace("Due on", "Monthly on"))} · ${escapeHtml(formatDueIn(daysToDue))}</div>
        </div>
        ${renderDetailRows([
            { label: "This pay cycle", value: paid ? "Paid" : "Not paid yet", tone: paid ? "" : (daysToDue <= 3 ? "attention" : "") },
            { label: "Paid from", value: account ? (account.accountName || account.name) : (bill.account || "No account set") },
            bill.budgetPosition ? { label: "Category", value: bill.budgetPosition, note: bill.budgetType || "" } : null,
            { label: "Amount", value: bill.amountType === "Variable" ? "Varies" : "Fixed", note: bill.amountType === "Variable" ? "Planned at the amount above" : "" },
            lastPaid ? {
                label: "Last paid",
                value: formatShortDate(new Date(getActivityTime(lastPaid))),
                note: `${formatCurrency(lastPaid.Amount || lastPaid.amount)} from ${lastPaid.Account || lastPaid.account || "account"}`
            } : { label: "Last paid", value: "Not recorded yet" }
        ])}
        <div class="sheet-actions">
            <button class="btn-secondary" onclick="closeDetailSheet(); editRecurringBill('${id}')">${icon("pencil")} Edit bill</button>
            ${paid ? "" : `<button class="btn-secondary" onclick="closeDetailSheet(); quickPayBill()">${icon("calendar-check")} Pay bill</button>`}
        </div>
        <button class="sheet-link-danger" onclick="closeDetailSheet(); deleteRecurringBill('${id}')">${icon("trash-2")} Delete bill</button>
    `);
}

function showMoreBills() {

    billDisplayCount += 5;

    loadRecurringBills();

}

function collapseBills() {
    billDisplayCount = 5;
    loadRecurringBills();

    requestAnimationFrame(() => {
        scrollToCardStart("recurringBillsList");
    });
}

function loadRecurringBillAccounts() {
    const dropdown = document.getElementById("billAccount");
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

function loadRecurringBillPositions() {
    const type = document.getElementById("billBudgetType")?.value;
    const dropdown = document.getElementById("billBudgetPosition");
    if (!dropdown) return;
    dropdown.innerHTML = "";
    appData.categories.filter(cat => cat.budgetType === type).forEach(cat => {
        dropdown.innerHTML += `
        <option value="${cat.categoryName}">
          ${cat.categoryName}
        </option>
      `;
    });
}

function getNextDueDate(dueDay) {

    const today = new Date();

    let dueDate =
        new Date(
            today.getFullYear(),
            today.getMonth(),
            dueDay
        );

    if (dueDate < today) {

        dueDate =
            new Date(
                today.getFullYear(),
                today.getMonth() + 1,
                dueDay
            );

    }

    return dueDate;
}

function isBillPaidThisCycle(bill) {

    const cycle = getCurrentPayCycle();

    // A bill paying a set-up debt is paid once what is due on the
    // debt is covered: payments TO the card or loan count, even
    // when they weren't linked to the bill (debts.js).
    if (typeof getLinkedDebtDue === "function") {
        const due = getLinkedDebtDue(bill, cycle);
        if (due) return due.left <= 0;
    }

    return (appData.transactions || [])
        .some(tx => {

            const txDate =
                new Date(tx.Date || tx.date);

            if (
                txDate < cycle.cycleStart ||
                txDate > cycle.cycleEnd
            ) {
                return false;
            }

            const recurringMatch =
                String(
                    tx.recurringBillId ||
                    tx["Recurring Bill ID"] ||
                    ""
                ).trim() ===
                String(bill.billId).trim();

            if (recurringMatch) {
                return true;
            }

            const details =
                String(
                    tx.Details ||
                    tx.details ||
                    ""
                )
                .trim()
                .toLowerCase();

            return (
                details ===
                String(
                    bill.billName
                )
                .trim()
                .toLowerCase()
            );
        });
}

function loadBillExecutionQueue() {

    const container =
        document.getElementById(
            "billExecutionQueue"
        );

    if (!container) return;

    const unpaidBills =
        getOutstandingCycleBills();

    if (!unpaidBills.length) {

        container.innerHTML = `
            <div class="card payment-action-card">

                <div class="payment-action-label">
                    ${icon("circle-check")} Due before payday
                </div>

                <div class="payment-action-total">
                    All paid
                </div>

                <div class="payment-action-subtitle">
                    Every bill in this pay cycle is recorded.
                </div>

            </div>
        `;

        return;
    }

    const totalRequired =
        unpaidBills.reduce(
            (sum, bill) =>
                sum +
                getBillRecordAmount(bill),
            0
        );

    const count =
        unpaidBills.length;

    container.innerHTML = `

        <div class="card payment-action-card">

        <div class="payment-action-hero">
        
            <div class="payment-action-label">
                ${icon("calendar-check")} Due before payday
            </div>
        
            <div class="payment-action-total">
                ${formatCurrencyWhole(totalRequired)}
            </div>
        
            <div class="payment-action-count">
                ${count} ${count > 1 ? "bills" : "bill"} to pay.
                Tick the ones you've paid, then record them.
            </div>
        
        </div>

            ${unpaidBills.map(bill => `

                <label class="funding-row payment-bill-row">

                    <input
                        type="checkbox"
                        class="bill-selector"
                        value="${bill.billId}">

                    <div>

                        <div>
                            ${bill.billName}
                        </div>

                        <small class="text-muted">
                        
                        ${(() => {
                        
                            // Every bill here is unpaid in this pay
                            // cycle, so use its date in the cycle: one
                            // that has passed is overdue, not next month's.
                            return formatBillDue(getCycleDueDate(bill));
                        
                        })()}
                        
                        </small>

                    </div>

                    ${renderBillRecordAmount(bill)}

                </label>

            `).join("")}

            <button
                class="btn-primary"
                onclick="
                    generateSelectedBills()
                ">
                ${icon("hand-coins")} Record selected payments
            </button>

        </div>

    `;
}

// A bill that changes month to month (Meralco, water) is recorded
// at what you actually paid: its row has an amount box, filled in
// with Bill watch's figure (the higher of your 3-month average and
// last month), which you change to the amount on the bill.
function isChangingBill(bill) {
    if (!bill) return false;
    // A card statement or a loan payment comes from the debt, and
    // can be paid in part: always an amount box.
    if (typeof getDebtForBill === "function" && getDebtForBill(bill)) return true;
    if (String(bill.amountType || "").toLowerCase() === "variable") return true;
    const info = typeof getBillWatchInfo === "function" ? getBillWatchInfo(bill) : null;
    return !!info && info.kind === "changes";
}

// The amount a bill is expected to be when you record it.
function getBillRecordAmount(bill) {
    if (typeof getLinkedDebtDue === "function") {
        const due = getLinkedDebtDue(bill);
        if (due) return Number(due.left || due.amountDue || 0);
    }
    if (isChangingBill(bill) && typeof getProtectedBillAmount === "function") {
        return Number(getProtectedBillAmount(bill)) || Number(bill.defaultAmount || 0);
    }
    return Number(bill.defaultAmount || 0);
}

function renderBillRecordAmount(bill) {
    if (!isChangingBill(bill)) {
        return `<strong class="payment-bill-amount">${formatCurrency(bill.defaultAmount)}</strong>`;
    }
    const name = escapeHtml(bill.billName || "this bill");
    return `<span class="payment-bill-paid" onclick="event.stopPropagation()">
        <input type="text" inputmode="decimal" data-money data-bill-paid="${escapeHtml(bill.billId)}"
            value="${getBillRecordAmount(bill).toFixed(2)}" aria-label="Amount you paid for ${name}"
            oninput="const tick = this.closest('label')?.querySelector('.bill-selector'); if (tick) tick.checked = true;">
        <small>Amount you paid</small>
    </span>`;
}

// { amount } for a changing bill whose box holds a real amount;
// nothing otherwise, so Code.gs uses the bill's usual amount.
function getBillPaidAmountParams(billId) {
    const box = [...document.querySelectorAll("input[data-bill-paid]")]
        .find(el => el.dataset.billPaid === String(billId));
    if (!box) return {};
    const amount = Number(typeof cleanMoneyText === "function" ? cleanMoneyText(box.value) : box.value);
    return amount > 0 ? { amount: amount.toFixed(2) } : {};
}

async function generateSelectedBills() {

    const selectedIds =
        [...document.querySelectorAll(
            ".bill-selector:checked"
        )]
        .map(el => el.value);

    if (!selectedIds.length) {

        showStatus(
            "Select at least one bill.",
            "warning"
        );

        return;
    }

    // One after another, with "Recording 2 of 5…" on the button.
    const button = findButton('button[onclick*="generateSelectedBills"]');
    let done = 0;
    try {
        for (const billId of selectedIds) {
            setButtonProgress(button, done, selectedIds.length, "Recording");
            await apiSave("generateSingleBill", {
                billId,
                mode: appMode,
                ...getBillPaidAmountParams(billId),
                // A split loan payment: the interest part (debts.js).
                ...(typeof getDebtBillSaveParams === "function"
                    ? getDebtBillSaveParams(billId, getBillPaidAmountParams(billId).amount)
                    : {})
            });
            done += 1;
        }
    } catch (error) {
        console.error("generateSingleBill error:", error);
        clearButtonProgress(button);
        showStatus(
            done
                ? `Recorded ${done} of ${selectedIds.length}. Couldn't save the rest; tick them and try again.`
                : "Couldn't record the payments. Check your connection and try again.",
            "error"
        );
        refreshAfterSave();
        return;
    }
    clearButtonProgress(button);

    showStatus(
        done === 1 ? "Payment recorded" : `${done} payments recorded`,
        "success"
    );
    refreshAfterSave();
}

function openBillCategoryModal() {

    const billType =
        document.getElementById(
            "billBudgetType"
        )?.value || "Expense";

    document.getElementById(
        "modalBudgetType"
    ).value = billType;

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


