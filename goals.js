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

    document
        .getElementById("goalModal")
        ?.classList.add("show");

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
    const params = new URLSearchParams({
        action: "graduateGoal",
        mode: getCurrentMode(),
        goalId
    });
    const response = await apiPostSearchParams(params);
    const result = await response.json();
    if (result.success) {
        await loadData();
        await refreshUI();
        showStatus("Goal Graduated", "success");
    }
}

async function markGoalFunded(goalId) {
    const params = new URLSearchParams({
        action: "markGoalFunded",
        mode: getCurrentMode(),
        goalId
    });
    const response = await apiPostSearchParams(params);
    const result = await response.json();
    if (result.success) {
        await loadData();
        await refreshUI();
        showStatus("Goal Funded", "success");
    }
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
                        )} Remaining`;

                }

                return `

                    <div class="commitment-card">

                        <div class="commitment-top-row">

                            <div
                                class="
                                    commitment-badge
                                    commitment-bill
                                "
                            >
                                GOAL
                            </div>

                            <button
                                class="
                                    commitment-menu-btn
                                "
                                aria-label="Goal options"
                                onclick="
                                    toggleGoalMenu(
                                        '${goalId}'
                                    )
                                "
                            >
                                ${icon("ellipsis-vertical")}
                            </button>

                        </div>

                        <div
                            class="
                                commitment-name
                            "
                        >
                            ${escapeHtml(
                                name
                            )}
                        </div>

                        <div
                            class="
                                commitment-amount
                            "
                        >
                            ${subtitle}
                        </div>

                        <div class="goal-progress-line" aria-hidden="true">
                            <span style="width:${Math.min(Math.max(progress, 0), 100)}%"></span>
                        </div>

                        <div
                            class="
                                commitment-due
                            "
                        >
                            ${forecast}
                        </div>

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
    const monthlyContribution = parseFloat(document.getElementById("goalContribution")?.value) || 0;

    const goalProtectionRole =
        document.getElementById(
            "goalProtectionRole"
        )?.value || "OPTIONAL";

    if (!goalName) {
        showStatus("Please enter a goal name", "warning");
        return;
    }

    const mode = getCurrentMode();

    if (editingGoalId) {
        // --- UPDATE ROUTE ---
        showStatus("Updating goal...", "info");
        try {
            const goals = (typeof appData !== "undefined" && appData.goals) ? appData.goals : [];
            const existingGoal = goals.find(g => (g.goalId || g.id) === editingGoalId);
            const currentAmount = getGoalFormCurrent(goalMode, existingGoal);

            const params = new URLSearchParams({
                action: "updateGoal",
                mode: mode,
                goalId: editingGoalId,
                goal: goalName,
                target: target,
                current: currentAmount,
                monthlyContribution: monthlyContribution,
                goalMode: goalMode,
                protectionRole: goalProtectionRole,
                goalAccountId: goalAccountId
            });

            const response = await apiPostSearchParams(params);
            const result = await response.json();

            if (result.success) {
                showStatus("Goal updated successfully", "success");
                cancelGoalEdit();
                if (typeof loadData === "function") await loadData();
                if (typeof refreshUI === "function") await refreshUI();
            } else {
                showStatus("Update failed: " + (result.error || result.message), "error");
            }
        } catch (error) {
            console.error("updateGoal error:", error);
            showStatus("Failed to update goal", "error");
        }
    } else {
        // --- CREATE ROUTE ---
        showStatus("Saving new goal...", "info");
        try {
            const params = new URLSearchParams({
                action: "addGoal",
                mode: mode,
                goal: goalName,
                target: target,
                current: getGoalFormCurrent(goalMode, null),
                monthlyContribution: monthlyContribution,
                goalMode: goalMode,
                protectionRole: goalProtectionRole,
                goalAccountId: goalAccountId
            });

            const response = await apiPostSearchParams(params);
            const result = await response.json();

            if (result.success) {
                showStatus("Goal added successfully", "success");
                cancelGoalEdit();
                if (typeof loadData === "function") await loadData();
                if (typeof refreshUI === "function") await refreshUI();
            } else {
                showStatus("Backend Error: " + (result.error || result.message), "error");
            }
        } catch (error) {
            console.error("addGoal error:", error);
            showStatus("Failed to add goal: " + error.message, "error");
        }
    }
}

/**
 * ARCHIVE: Soft-archive goal
 */
async function archiveGoal(goalId) {
    const confirmed = typeof showConfirmDialog === "function" 
        ? await showConfirmDialog("Archive Goal", "Archive this goal? It will be moved out of your active view.")
        : confirm("Archive this goal?");

    if (!confirmed) return;

    showStatus("Archiving goal...", "info");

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
            if (typeof loadData === "function") await loadData();
            if (typeof refreshUI === "function") await refreshUI();
        } else {
            showStatus("Archive failed: " + (result.error || result.message), "error");
        }
    } catch (error) {
        console.error("archiveGoal error:", error);
        showStatus("Failed to archive goal", "error");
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

    showStatus("Deleting goal...", "info");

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
            if (typeof loadData === "function") await loadData();
            if (typeof refreshUI === "function") await refreshUI();
        } else {
            showStatus("Delete failed: " + (result.error || result.message), "error");
        }
    } catch (error) {
        console.error("deleteGoal error:", error);
        showStatus("Failed to delete goal", "error");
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
