// ==================== FILE: goals.js ====================

let goalDisplayCount = 5;

function showMoreGoals() {
    goalDisplayCount += 5;
    loadGoals();
}

function collapseGoals() {
    goalDisplayCount = 5;
    loadGoals();

    requestAnimationFrame(() => {
        scrollToCardStart("financialGoals");
    });
}

function toggleGoalMenu(goalId) {

    const targetMenu =
        document.getElementById(
            `goal-menu-${goalId}`
        );

    if (!targetMenu) return;

    document
        .querySelectorAll(".goal-menu")
        .forEach(menu => {

            if (menu !== targetMenu) {
                menu.classList.add("hidden");
            }

        });

    targetMenu.classList.toggle(
        "hidden"
    );
}

function openGoalModal() {

    updateGoalFormFields();
    updateGoalTargetHint();

    document
        .getElementById("goalModal")
        ?.classList.add("show");

}

// An Emergency Reserve goal: say what the emergency target is
// (months of costs) and offer it as the goal's target.
function updateGoalTargetHint() {
    if (typeof document === "undefined") return;
    const hint = document.getElementById("goalTargetHint");
    if (!hint) return;
    const role = document.getElementById("goalProtectionRole")?.value;
    const position = role === "EMERGENCY" && typeof getCapitalPosition === "function" ? getCapitalPosition() : null;
    const suggested = Math.round(Number(position && position.suggestedTarget || 0));
    if (!suggested) {
        hint.hidden = true;
        hint.innerHTML = "";
        return;
    }
    const months = CONFIG.protection.emergencyFundMonths;
    hint.hidden = false;
    hint.innerHTML = `Your emergency target is <b class="money">${formatCurrencyWhole(suggested)}</b> (${months} months of costs). <button type="button" class="link-button" onclick="useSuggestedGoalTarget(${suggested})">Use it</button>`;
}

function useSuggestedGoalTarget(amount) {
    const input = document.getElementById("goalTarget");
    if (!input) return;
    input.value = amount;
    input.dispatchEvent(new Event("input", { bubbles: true }));
}

// Tracked goals show "Saved so far"; Separate-account goals show
// the linked account and say what will count as progress.
function updateGoalFormFields() {

    if (typeof document === "undefined") return;

    const mode =
        document.getElementById("goalMode")?.value || "VIRTUAL";

    const isSeparate =
        mode === "PROTECTED";

    const currentGroup =
        document.getElementById("goalCurrentGroup");

    const accountGroup =
        document.getElementById("goalAccountGroup");

    if (currentGroup) currentGroup.hidden = isSeparate;
    if (accountGroup) accountGroup.hidden = !isSeparate;

    // A payoff goal whose card or loan has a payment bill is paid
    // by that bill: no monthly contribution of its own, so the
    // same money is never counted twice.
    const paidBy = isSeparate
        ? getGoalPaidByBill(document.getElementById("goalAccountId")?.value || "")
        : null;
    const contributionGroup = document.getElementById("goalContributionGroup");
    const paidByGroup = document.getElementById("goalPaidByGroup");
    if (contributionGroup) contributionGroup.hidden = !!paidBy;
    if (paidByGroup) paidByGroup.hidden = !paidBy;
    if (paidBy) {
        const contribution = document.getElementById("goalContribution");
        if (contribution) contribution.value = 0;
        const note = document.getElementById("goalPaidByNote");
        if (note) {
            const monthly = typeof getDebtMonthlyAmount === "function" ? getDebtMonthlyAmount(paidBy) : Number(paidBy.defaultAmount || 0);
            note.textContent = `${paidBy.billName}, ${formatCurrencyWhole(monthly)} a month. Change the amount on the account's "How you pay it".`;
        }
    }

    const help =
        document.getElementById("goalAccountHelp");

    if (!help) return;

    help.textContent =
        isSeparate
        ? getGoalAccountHelpText(
            document.getElementById("goalAccountId")?.value || ""
        )
        : "";
}

// The payment bill of the card or loan a goal is linked to, or null.
function getGoalPaidByBill(accountId) {
    const account = (appData.accounts || []).find(a => a.accountId === accountId);
    if (!account || account.netWorthType !== "Liability" || typeof getDebtBill !== "function") return null;
    return getDebtBill(account);
}

function getGoalAccountHelpText(accountId) {

    const account =
        (appData.accounts || [])
            .find(a => a.accountId === accountId);

    if (!account) {
        return "Pick the account that holds this goal's money, or the loan or card you want to pay off.";
    }

    const balance =
        Math.abs(Number(account.currentBalance || 0));

    if (account.netWorthType === "Liability") {
        return `Payoff goal: progress is your Target minus what you still owe (${formatCurrencyWhole(balance)} now). Set the Target to the full loan amount. It moves when this account's balance goes down.`;
    }

    return `Progress is this account's balance (${formatCurrencyWhole(balance)} now). It moves when money goes into or out of this account.`;
}

function closeGoalModal() {

    editingGoalId = null;

    const form =
        document.getElementById(
            "addGoalForm"
        );

    if (form) form.reset();

    const role =
        document.getElementById(
            "goalProtectionRole"
        );

    if (role) {
        role.value = "OPTIONAL";
    }

    const title =
        document.getElementById(
            "goalFormTitle"
        );

    const submitBtn =
        document.getElementById(
            "goalFormSubmitBtn"
        );

    if (title) {
        title.textContent =
            "Add Goal";
    }

    if (submitBtn) {
        submitBtn.textContent =
            "Add Goal";
    }

    document
        .getElementById("goalModal")
        ?.classList.remove("show");
}

// "Saved so far" is used for Tracked goals. A Separate-account
// goal follows its account, so its stored amount is kept as is.
function getGoalFormCurrent(goalMode, existingGoal) {
    if (goalMode !== "PROTECTED") {
        const typed = parseFloat(document.getElementById("goalCurrent")?.value);
        return Number.isFinite(typed) && typed > 0 ? typed : 0;
    }
    return existingGoal ? Number(existingGoal.current || 0) : 0;
}

function cancelGoalEdit() {
    closeGoalModal();
}

//Create a single source of truth lifecycle function.
function getGoalLifecycleState(goal) {

    const current =
        getGoalCurrent(goal);

    const target =
        Number(goal.target || 0);

    const explicitStatus =
        String(goal.status || "")
        .toUpperCase();

    if (explicitStatus === "ARCHIVED") {
        return "ARCHIVED";
    }

    if (explicitStatus === "GRADUATED") {
        return "GRADUATED";
    }

    if (target > 0 && current >= target) {
        return "FUNDED";
    }

    return "ACTIVE";
}
async function graduateGoal(goalId) {
    const confirmed = await showConfirmDialog("Graduate Goal", "Has this goal been completed?");
    if (!confirmed) return;
    await saveGoalStatus("graduateGoal", goalId, "Goal graduated", () => graduateGoal(goalId));
}

async function markGoalFunded(goalId) {
    await saveGoalStatus("markGoalFunded", goalId, "Goal funded", () => markGoalFunded(goalId));
}

async function saveGoalStatus(action, goalId, doneText, retry) {
    showStatus("Saving…", "info");
    try {
        await apiSave(action, { mode: getCurrentMode(), goalId });
    } catch (error) {
        console.error(`${action} error:`, error);
        showActionToast("Couldn't save that. Check your connection.", "error", "Retry", retry, 8000);
        return;
    }
    showStatus(doneText, "success");
    refreshAfterSave();
}

// Tracks whether the form is in "Add" mode (null) or "Edit" mode (goalId)
let editingGoalId = null;

document.addEventListener("DOMContentLoaded", () => {
    const form = document.getElementById("addGoalForm");
    if (form) {
        form.addEventListener("submit", handleGoalFormSubmit);
    }
});

/**
 * READ: Renders active and graduated goals using the original card design
 */
function loadGoals() {

    const container =
        document.getElementById(
            "financialGoals"
        );

    if (!container) return;

    const allGoals =
        (appData.goals || [])
        .filter(
            g =>
                getGoalLifecycleState(g)
                !== "ARCHIVED"
        );

    if (!allGoals.length) {

        container.innerHTML = `
            ${renderEmptyState({
                iconName: "target",
                title: "No goals yet",
                text: "Set a goal, like an emergency fund or a trip, and the advisor will tell you how much to put in each month.",
                actionLabel: "Add goal",
                actionTarget: "openGoalModal"
            })}
        `;

        return;
    }

    const visibleGoals =
        allGoals.slice(
            0,
            goalDisplayCount
        );

    const totalRemaining =
        allGoals.reduce(
            (sum, goal) => {

                const current =
                    getGoalCurrent(goal);

                const target =
                    Number(
                        goal.target || 0
                    );

                return (
                    sum +
                    Math.max(
                        0,
                        target - current
                    )
                );

            },
            0
        );

    container.innerHTML = `

        <div class="commitment-summary">

            <div class="commitment-label">
                GOAL PORTFOLIO
            </div>

            <div class="commitment-total">
                ${formatCurrencyWhole(totalRemaining)}
            </div>

            <div class="commitment-meta">
                ${allGoals.length}
                Active Goals
            </div>

        </div>

        <div class="commitment-grid">

            ${visibleGoals.map(goal => {

                const goalId =
                    goal.goalId ||
                    goal.id;

                const name =
                    goal.goal ||
                    "Goal";

                const current =
                    getGoalCurrent(goal);

                const target =
                    Number(
                        goal.target || 0
                    );

                const remaining =
                    Math.max(
                        0,
                        target - current
                    );

                const progress =
                    target > 0
                    ? Math.round(
                        (current / target) *
                        100
                    )
                    : 0;

                const status =
                    getGoalLifecycleState(
                        goal
                    );

                const isDebtGoal =
                    isGoalLinkedToDebt(goal);

                let forecast =
                    "";

                if (
                    status === "FUNDED"
                ) {

                    forecast =
                        "100% Complete";

                }
                else if (
                    status ===
                    "GRADUATED"
                ) {

                    forecast =
                        "Completed";

                }
                else {

                    forecast =
                        isDebtGoal
                        ? `${progress}% paid off`
                        : `${progress}% Complete`;

                }

                let subtitle =
                    "";

                if (
                    status ===
                    "FUNDED"
                ) {

                    subtitle =
                        isDebtGoal
                        ? "Paid off"
                        : "Protected";

                }
                else {

                    subtitle =
                        isDebtGoal
                        ? `${formatCurrencyWhole(
                            remaining
                        )} left to pay`
                        : `${formatCurrencyWhole(
                            remaining
                        )} to go`;

                }

                return `

                    <div class="commitment-card goal-card">

                        ${typeof renderProgressRing === "function"
                            ? renderProgressRing(progress, status === "FUNDED" || remaining <= 0 ? "opportunity" : (isDebtGoal ? "info" : "opportunity"))
                            : ""}

                        <div class="goal-card-text">
                            <div class="goal-card-row">
                                <div class="commitment-name">${escapeHtml(name)}</div>
                                <div class="commitment-amount">${subtitle}</div>
                            </div>
                            ${(() => {
                                if (typeof getGoalFinish !== "function" || status === "FUNDED" || status === "GRADUATED") {
                                    return `<div class="commitment-due">${forecast}</div>`;
                                }
                                const finish = getGoalFinish(goal, remaining);
                                return `<div class="commitment-due goal-finish tone-${finish.tone}"><span class="sr-only">${forecast}. </span>${escapeHtml(finish.text)}</div>`;
                            })()}
                        </div>

                        <button
                            class="commitment-menu-btn"
                            aria-label="Goal options"
                            onclick="toggleGoalMenu('${goalId}')"
                        >
                            ${icon("ellipsis-vertical")}
                        </button>

                        <div
                            id="goal-menu-${goalId}"
                            class="goal-menu bill-menu hidden"
                        >
                        
                            <button onclick="editGoal('${goalId}')">
                                ${icon("pencil")} Edit Goal
                            </button>
                        
                            <button onclick="archiveGoal('${goalId}')">
                                ${icon("archive")} Archive Goal
                            </button>
                        
                            ${status === "FUNDED"
                                ? `
                                <button onclick="graduateGoal('${goalId}')">
                                    ${icon("graduation-cap")} Graduate Goal
                                </button>
                                `
                                : ""
                            }
                        
                            <button onclick="deleteGoal('${goalId}')">
                                ${icon("trash-2")} Delete Goal
                            </button>
                        
                        </div>

                    </div>

                `;

            }).join("")}

        </div>

        ${
        allGoals.length > 5
        ? `
        <div class="show-more-container">
        
            <div class="show-more-label">
                Showing
                ${Math.min(
                    goalDisplayCount,
                    allGoals.length
                )}
                of
                ${allGoals.length}
                goals
            </div>
        
            ${
                goalDisplayCount <
                allGoals.length
        
                ? `
                <button
                    class="btn-secondary"
                    onclick="
                        showMoreGoals()
                    ">
                    View More Goals
                </button>
                `
        
                : `
                <button
                    class="btn-secondary"
                    onclick="
                        collapseGoals()
                    ">
                    Collapse Goals
                </button>
                `
            }
        
        </div>
        `
        : ""
        }

    `;
}

/**
 * Switch form to EDIT state and populate fields
 */
function editGoal(goalId) {
    const goals = (typeof appData !== "undefined" && appData.goals) ? appData.goals : [];
    const goal = goals.find(g => (g.goalId || g.id) === goalId);
    const elGoalAccount =
        document.getElementById(
            "goalAccountId"
        );
    
    if (elGoalAccount) {
        elGoalAccount.value =
            goal.goalAccountId || "";
    }
    if (!goal) {
        showStatus("Goal not found", "error");
        return;
    }
    const elProtectionRole =
        document.getElementById(
            "goalProtectionRole"
        );
    
    if (elProtectionRole) {
        elProtectionRole.value =
            goal.protectionRole ||
            "OPTIONAL";
    }

    editingGoalId = goalId;

    // 1. Populate Form Inputs
    const elName = document.getElementById("goalName");
    const elTarget = document.getElementById("goalTarget");
    const elContribution = document.getElementById("goalContribution");
    const elGoalMode = document.getElementById("goalMode");

    if (elName) elName.value = goal.goal || goal.goalName || "";
    if (elTarget) elTarget.value = goal.target || 0;
    if (elContribution) elContribution.value = goal.monthlyContribution || 0;
    if (elGoalMode) {
        elGoalMode.value =
            goal.goalMode || "VIRTUAL";
    }
    const elCurrent = document.getElementById("goalCurrent");
    if (elCurrent) elCurrent.value = Number(goal.current || 0) || "";

    // 2. Update Form Action Controls
    const formTitle = document.getElementById("goalFormTitle");
    const submitBtn = document.getElementById("goalFormSubmitBtn");

    if (formTitle) formTitle.textContent = "Edit Goal";
    if (submitBtn) submitBtn.textContent = "Save Changes";



    openGoalModal();
}



/**
 * Unified Form Handler (Dispatches to CREATE or UPDATE based on state)
 */
async function handleGoalFormSubmit(event) {
    if (event) event.preventDefault();
    const goalAccountId =
        document.getElementById(
            "goalAccountId"
        )?.value || "";
    const goalMode =
        document.getElementById(
            "goalMode"
        )?.value || "VIRTUAL";

    const goalName = document.getElementById("goalName")?.value.trim() || "";
    const target = parseFloat(document.getElementById("goalTarget")?.value) || 0;
    const goalModeValue = document.getElementById("goalMode")?.value || "VIRTUAL";
    const paidByBill = goalModeValue === "PROTECTED"
        ? getGoalPaidByBill(document.getElementById("goalAccountId")?.value || "")
        : null;
    // Paid by its debt's bill: no contribution of its own.
    const monthlyContribution = paidByBill ? 0 : (parseFloat(document.getElementById("goalContribution")?.value) || 0);

    const goalProtectionRole =
        document.getElementById(
            "goalProtectionRole"
        )?.value || "OPTIONAL";

    if (typeof checkFields === "function") {
        // Every problem under its own field (formCheck.js).
        const text = id => document.getElementById(id)?.value || "";
        const sameName = (appData?.goals || []).some(g => (g.goalId || g.id) !== editingGoalId &&
            String(g.status || "").toUpperCase() !== "ARCHIVED" &&
            String(g.goal || "").trim().toLowerCase() === goalName.toLowerCase());
        const ok = checkFields([
            { field: "goalName", ok: !!goalName, message: "Give the goal a name, like Japan trip." },
            { field: "goalName", ok: !sameName, message: "You already have a goal with this name. Use a different one." },
            { field: "goalTarget", ok: isPositiveAmount(text("goalTarget")), message: text("goalTarget") ? "Enter a target above zero." : "Enter how much you need." },
            { field: "goalContribution", ok: isZeroOrMore(text("goalContribution")), message: "Enter 0 or more. Type 0 if you're not adding to it each month." },
            { field: "goalCurrent", ok: goalMode === "PROTECTED" || isZeroOrMore(text("goalCurrent")), message: "Enter 0 or more." },
            { field: "goalAccountId", ok: goalMode !== "PROTECTED" || !!goalAccountId, message: "Choose the account that holds this goal's money." }
        ], "goalModal");
        if (!ok) return;
    } else if (!goalName) {
        showStatus("Please enter a goal name", "warning");
        return;
    }

    const mode = getCurrentMode();

    // The button spins and the form locks until the Sheet answers;
    // a failure keeps the form open with "Try again" (saving.js).
    const wasEditing = !!editingGoalId;
    const goals = (typeof appData !== "undefined" && appData.goals) ? appData.goals : [];
    const existingGoal = wasEditing ? goals.find(g => (g.goalId || g.id) === editingGoalId) : null;
    const params = {
        mode: mode,
        goal: goalName,
        target: target,
        current: getGoalFormCurrent(goalMode, existingGoal || null),
        monthlyContribution: monthlyContribution,
        goalMode: goalMode,
        protectionRole: goalProtectionRole,
        goalAccountId: goalAccountId
    };
    if (wasEditing) params.goalId = editingGoalId;

    const outcome = await runVisibleSave({
        button: document.getElementById("goalFormSubmitBtn"),
        key: "goalForm",
        save: () => apiSave(wasEditing ? "updateGoal" : "addGoal", params)
    });
    if (!outcome.ok) return;

    showStatus(wasEditing ? "Goal updated" : "Goal added", "success");
    cancelGoalEdit();
    refreshAfterSave();
}

/**
 * ARCHIVE: Soft-archive goal
 */
async function archiveGoal(goalId) {
    const confirmed = typeof showConfirmDialog === "function" 
        ? await showConfirmDialog("Archive Goal", "Archive this goal? It will be moved out of your active view.")
        : confirm("Archive this goal?");

    if (!confirmed) return;

    showStatus("Archiving goal…", "info");

    try {
        const mode = getCurrentMode();

        const params = new URLSearchParams({
            action: "archiveGoal",
            mode: mode,
            goalId: goalId
        });

        const response = await apiPostSearchParams(params);
        const result = await response.json();

        if (result.success) {
            showStatus("Goal archived", "success");
            if (editingGoalId === goalId) cancelGoalEdit();
            refreshAfterSave();
        } else {
            showStatus("Archive failed: " + (result.error || result.message), "error");
        }
    } catch (error) {
        console.error("archiveGoal error:", error);
        showActionToast("Couldn't archive the goal. Check your connection.", "error", "Retry", () => archiveGoal(goalId), 8000);
    }
}

/**
 * DELETE: Hard delete goal
 */
async function deleteGoal(goalId) {
    const confirmed = typeof showConfirmDialog === "function" 
        ? await showConfirmDialog("Delete Goal", "Are you sure you want to permanently delete this goal?")
        : confirm("Permanently delete this goal?");

    if (!confirmed) return;

    showStatus("Deleting goal…", "info");

    try {
        const mode = getCurrentMode();

        const params = new URLSearchParams({
            action: "deleteGoal",
            mode: mode,
            goalId: goalId
        });

        const response = await apiPostSearchParams(params);
        const result = await response.json();

        if (result.success) {
            showStatus("Goal deleted", "success");
            if (editingGoalId === goalId) cancelGoalEdit();
            refreshAfterSave();
        } else {
            showStatus("Delete failed: " + (result.error || result.message), "error");
        }
    } catch (error) {
        console.error("deleteGoal error:", error);
        showActionToast("Couldn't delete the goal. Check your connection.", "error", "Retry", () => deleteGoal(goalId), 8000);
    }
}

function populateGoalAccounts() {

    const select =
        document.getElementById(
            "goalAccountId"
        );

    if (!select) return;

    select.innerHTML =
        '<option value="">No Linked Account</option>';

    (appData.accounts || []).forEach(account => {

        select.innerHTML += `
            <option value="${account.accountId}">
                ${account.accountName}
            </option>
        `;
    });

}

// The account a Separate-account goal is linked to, or null.
function getGoalLinkedAccount(goal) {

    const mode =
        String(
            goal.goalMode || "VIRTUAL"
        ).toUpperCase();

    if (
        mode !== "PROTECTED" ||
        !goal.goalAccountId
    ) {
        return null;
    }

    return (appData.accounts || [])
        .find(
            a =>
            a.accountId ===
            goal.goalAccountId
        ) || null;
}

// A Separate-account goal linked to a card or loan is a payoff
// goal: its target is the full amount to pay, and the balance
// is what is still owed.
function isGoalLinkedToDebt(goal) {

    const account =
        getGoalLinkedAccount(goal);

    return Boolean(
        account &&
        account.netWorthType === "Liability"
    );
}

// How far a goal has come, in pesos.
//   Tracked goal: the amount saved so far, as entered.
//   Separate account (savings): that account's balance.
//   Separate account (card or loan): the part already paid off,
//     target minus what is still owed (never below 0).
// Neither kind moves on its own from recorded activity: a
// Tracked goal changes when you edit it, a Separate-account goal
// follows its account's balance.
function getGoalCurrent(goal) {

    const account =
        getGoalLinkedAccount(goal);

    if (account) {

        const balance =
            Number(
                account.currentBalance || 0
            );

        if (account.netWorthType === "Liability") {

            const owed =
                Math.abs(balance);

            return Math.max(
                0,
                Number(goal.target || 0) - owed
            );
        }

        return balance;
    }

    return Number(goal.current || 0);
}
