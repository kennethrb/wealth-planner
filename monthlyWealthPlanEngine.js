// ==================== FILE: monthlyWealthPlanEngine.js ====================

const MonthlyPlanStatus = {
    DRAFT: "DRAFT",
    ACTIVE: "ACTIVE",
    IN_PROGRESS: "IN_PROGRESS",
    COMPLETED: "COMPLETED",
    ABANDONED: "ABANDONED"
};

function getMonthlyWealthPlan() {

    const advisor =
        getWealthAdvisorSummary();

    const excludedTypes =
        CONFIG.monthlyPlan.excludeRecommendationTypes || [];

    // The highest-ranked recommendation that can be a month's
    // plan (getWealthAdvisorSummary above refreshed the evidence).
    const recommendation =
        getRankedRecommendations()
            .find(rec => !excludedTypes.includes(rec.id)) ||
        advisor?.topRecommendation ||
        {};

    const opportunityEngine =
        getWealthOpportunities();

    const planPolicy =
        CONFIG.monthlyPlan;

    const priorityMap =
        CONFIG.opportunity.priorityMap;

    const minimumPriorityScore =
        priorityMap[
            planPolicy.minimumOpportunityPriority
        ] || 0;

    const topOpportunity =
        (opportunityEngine?.opportunities || [])
            .find(item =>
                (priorityMap[item.priority] || 0) >=
                minimumPriorityScore
            );

    const confidence =
        getRecommendationConfidence(
            recommendation
        );

    const narrative =
        getAdvisorNarrative(recommendation);

    const stepLabels =
        planPolicy.executionSteps[
            recommendation?.id
        ] ||
        planPolicy.executionSteps.DEFAULT;

    const executionSteps =
        stepLabels
            .slice(0, planPolicy.maxActions)
            .map((label, index) => ({
                id:
                    `STEP${String(index + 1).padStart(3, "0")}`,
                completed: false,
                label
            }));

    const wealthImpactNarrative =
        planPolicy.wealthImpactNarrative[
            recommendation?.id
        ] ||
        planPolicy.wealthImpactNarrative.DEFAULT;

    return {

        planId:
            `PLAN_${Date.now()}`,

        createdDate:
            new Date().toISOString(),

        financialMonth:
            getViewMonth(),

        financialYear:
            getViewYear(),

        primaryAction:
            recommendation?.title ||
            planPolicy.fallback.primaryAction,

        secondaryAction:
            topOpportunity?.action ||
            planPolicy.fallback.secondaryAction,

        advisorReason:
            recommendation?.reason ||
            "",

        wealthImpact:
            Number(
                topOpportunity?.wealthImpact || 0
            ),

        wealthImpactNarrative,

        confidence:
            confidence?.score || 0,

        risk:
            narrative?.riskIfIgnored ||
            planPolicy.fallback.risk,

        alternatives:
            narrative?.alternativeActions ||
            [],

        executionSteps,

        completedSteps: 0,

        totalSteps:
            executionSteps.length,

        status:
            MonthlyPlanStatus.ACTIVE
    };
}


// ==================== SAVED PLANS & PROGRESS ====================
//
// One plan is saved per financial month (MonthlyPlans sheet).
// The first time a month is opened, the generated plan is saved
// and stays fixed for that month; ticking a step saves progress.

const monthlyPlanState = {
    // null shows the current month; a Plan ID shows a past month.
    selectedPlanId: null,
    pendingSave: null,
    requestSeq: 0
};

// none done -> ACTIVE, some done -> IN_PROGRESS, all done -> COMPLETED
function deriveMonthlyPlanStatus(steps) {

    const total = steps.length;

    const done =
        steps.filter(step => step.completed === true).length;

    if (total > 0 && done === total) {
        return MonthlyPlanStatus.COMPLETED;
    }

    if (done > 0) {
        return MonthlyPlanStatus.IN_PROGRESS;
    }

    return MonthlyPlanStatus.ACTIVE;
}

function applyMonthlyPlanProgress(plan) {

    const steps =
        plan.executionSteps || [];

    plan.completedSteps =
        steps.filter(step => step.completed === true).length;

    plan.totalSteps =
        steps.length;

    if (
        plan.status !== MonthlyPlanStatus.ABANDONED &&
        plan.status !== MonthlyPlanStatus.DRAFT
    ) {
        plan.status =
            deriveMonthlyPlanStatus(steps);
    }

    return plan;
}

function getSavedMonthlyPlans() {
    return appData.monthlyPlans || [];
}

function findSavedMonthlyPlan(month, year) {

    return getSavedMonthlyPlans().find(plan =>
        plan.financialMonth === month &&
        Number(plan.financialYear) === Number(year)
    );
}

function storeMonthlyPlan(plan) {

    if (!appData.monthlyPlans) {
        appData.monthlyPlans = [];
    }

    const index =
        appData.monthlyPlans.findIndex(
            item => item.planId === plan.planId
        );

    if (index >= 0) {
        appData.monthlyPlans[index] = plan;
    } else {
        appData.monthlyPlans.push(plan);
    }

    return plan;
}

async function requestMonthlyPlanAction(action, params) {

    const response =
        await apiPost(action, {
            mode: appMode,
            ...params
        });

    const result =
        await response.json();

    if (!result || result.success !== true || !result.plan) {
        throw new Error(
            result?.error || `${action} failed`
        );
    }

    return result.plan;
}

function saveCurrentMonthlyPlan(plan) {

    if (monthlyPlanState.pendingSave) {
        return monthlyPlanState.pendingSave;
    }

    monthlyPlanState.pendingSave =
        requestMonthlyPlanAction(
            "saveMonthlyPlan",
            {
                plan: JSON.stringify({
                    financialMonth: plan.financialMonth,
                    financialYear: plan.financialYear,
                    primaryAction: plan.primaryAction,
                    secondaryAction: plan.secondaryAction,
                    wealthImpact: plan.wealthImpact,
                    advisorReason: plan.advisorReason,
                    confidence: plan.confidence,
                    risk: plan.risk,
                    wealthImpactNarrative: plan.wealthImpactNarrative,
                    alternatives: plan.alternatives,
                    executionSteps: plan.executionSteps
                })
            }
        )
        .then(saved =>
            storeMonthlyPlan(
                applyMonthlyPlanProgress(saved)
            )
        )
        .finally(() => {
            monthlyPlanState.pendingSave = null;
        });

    return monthlyPlanState.pendingSave;
}

async function loadMonthlyWealthPlanCard() {

    const month = getViewMonth();
    const year = getViewYear();

    const selected =
        monthlyPlanState.selectedPlanId &&
        getSavedMonthlyPlans().find(plan =>
            plan.planId === monthlyPlanState.selectedPlanId
        );

    const isPastSelection =
        selected &&
        !(
            selected.financialMonth === month &&
            Number(selected.financialYear) === Number(year)
        );

    if (isPastSelection) {
        renderMonthlyWealthPlanCard(
            applyMonthlyPlanProgress(selected),
            { readOnly: true }
        );
        return;
    }

    monthlyPlanState.selectedPlanId = null;

    const saved =
        findSavedMonthlyPlan(month, year);

    if (saved) {
        renderMonthlyWealthPlanCard(
            applyMonthlyPlanProgress(saved),
            {}
        );
        return;
    }

    // New month: show the fresh plan right away, then save it.
    const generated =
        getMonthlyWealthPlan();

    renderMonthlyWealthPlanCard(
        generated,
        { saving: true }
    );

    // Showing the saved copy: the plan is saved once the Sheet
    // answers, in case it already holds this month's plan.
    if (typeof showingSavedData !== "undefined" && showingSavedData) return;

    // Not awaited, so the rest of the dashboard isn't held up.
    saveCurrentMonthlyPlan(generated)
        .then(savedPlan => {
            if (monthlyPlanState.selectedPlanId === null) {
                renderMonthlyWealthPlanCard(savedPlan, {});
            }
        })
        .catch(error => {

            console.error(
                "Failed to save monthly plan:",
                error
            );

            if (monthlyPlanState.selectedPlanId === null) {
                renderMonthlyWealthPlanCard(
                    generated,
                    { saveFailed: true }
                );
            }
        });
}

async function toggleMonthlyPlanStep(planId, stepId, completed) {

    const plan =
        getSavedMonthlyPlans().find(
            item => item.planId === planId
        );

    if (!plan) return;

    const previousSteps =
        plan.executionSteps.map(step => ({ ...step }));

    plan.executionSteps =
        plan.executionSteps.map(step =>
            step.id === stepId
                ? { ...step, completed }
                : step
        );

    applyMonthlyPlanProgress(plan);
    renderMonthlyWealthPlanCard(plan, {});

    const seq =
        ++monthlyPlanState.requestSeq;

    try {

        const saved =
            await requestMonthlyPlanAction(
                "updateMonthlyPlanStep",
                {
                    planId,
                    stepId,
                    completed: completed ? "true" : "false"
                }
            );

        // Ignore an older reply if another tick happened since.
        if (seq !== monthlyPlanState.requestSeq) return;

        const storedPlan =
            storeMonthlyPlan(
                applyMonthlyPlanProgress(saved)
            );

        // Advisor Memory tie-in (advisorMemory.js): a finished plan
        // completes its matching recommendation; otherwise just
        // refresh the step count shown on the advisor card.
        if (storedPlan.status === MonthlyPlanStatus.COMPLETED) {
            completeRecommendationsFromPlan(storedPlan);
        } else {
            loadAdvisorDashboard();
        }

    } catch (error) {

        console.error(
            "Failed to save plan step:",
            error
        );

        plan.executionSteps = previousSteps;
        applyMonthlyPlanProgress(plan);

        if (typeof showActionToast === "function") {
            showActionToast(
                "Couldn't save that step. Check your connection.",
                "error",
                "Retry",
                () => toggleMonthlyPlanStep(planId, stepId, completed),
                8000
            );
        } else {
            showStatus(
                "Couldn't save that step. Please try again.",
                "warning"
            );
        }
    }

    await loadMonthlyWealthPlanCard();
}

function selectMonthlyPlanHistory(planId) {

    monthlyPlanState.selectedPlanId =
        planId || null;

    loadMonthlyWealthPlanCard();
}

function getMonthIndex(month) {
    return new Date(`${month} 1, 2000`).getMonth();
}

function getMonthlyPlanHistoryOptions() {

    const month = getViewMonth();
    const year = getViewYear();

    return getSavedMonthlyPlans()
        .filter(plan =>
            !(
                plan.financialMonth === month &&
                Number(plan.financialYear) === Number(year)
            )
        )
        .sort((a, b) =>
            Number(b.financialYear) - Number(a.financialYear) ||
            getMonthIndex(b.financialMonth) -
            getMonthIndex(a.financialMonth)
        );
}

function renderMonthlyPlanHistory(plan, readOnly) {

    const pastPlans =
        getMonthlyPlanHistoryOptions();

    if (!pastPlans.length) return "";

    const currentLabel =
        `${getViewMonth()} ${getViewYear()} (this month)`;

    return `
        <div class="metric-row">

            <span>${labelWithHelp("Month", "planMonth")}</span>

            <select
                class="plan-history-select"
                aria-label="Show the plan for month"
                onchange="selectMonthlyPlanHistory(this.value)"
            >
                <option value="" ${readOnly ? "" : "selected"}>
                    ${escapeHtml(currentLabel)}
                </option>
                ${pastPlans
                    .map(item => `
                        <option
                            value="${escapeHtml(item.planId)}"
                            ${readOnly && item.planId === plan.planId ? "selected" : ""}
                        >
                            ${escapeHtml(`${item.financialMonth} ${item.financialYear}`)}
                        </option>
                    `)
                    .join("")}
            </select>

        </div>
    `;
}

function renderMonthlyPlanSteps(plan, options) {

    const canEdit =
        !options.readOnly &&
        !options.saving &&
        !options.saveFailed &&
        Boolean(plan.planId) &&
        Boolean(findSavedMonthlyPlan(
            plan.financialMonth,
            plan.financialYear
        ));

    const nextIndex =
        plan.executionSteps.findIndex(step => !step.completed);

    return plan.executionSteps
        .map((step, index) => {
            // The first step not done yet is the one to do now.
            const isNext = !options.readOnly && index === nextIndex;
            return `
            <label class="plan-step ${step.completed ? "is-done" : ""} ${isNext ? "is-next" : ""}">

                <input
                    type="checkbox"
                    ${step.completed ? "checked" : ""}
                    ${canEdit ? "" : "disabled"}
                    onchange="toggleMonthlyPlanStep('${plan.planId}', '${step.id}', this.checked)"
                    aria-label="Step ${index + 1}: ${escapeHtml(plainText(step.label))}"
                >

                <span class="plan-step-num" aria-hidden="true">${step.completed ? icon("check") : index + 1}</span>

                <span class="plan-step-text">
                    <span class="plan-step-label">${step.label}</span>
                    ${isNext ? `<span class="plan-step-tag">Up next</span>` : ""}
                </span>

            </label>
        `;
        })
        .join("");
}

function renderMonthlyPlanNotice(options) {

    if (options.readOnly) {
        return `<p class="plan-note">
            Past month, shown as it was saved.
        </p>`;
    }

    if (options.saving) {
        return `<p class="plan-note">
            Saving this month's plan…
        </p>`;
    }

    if (options.saveFailed) {
        return `<p class="plan-note warning">
            We couldn't save this month's plan, so your ticks
            won't be kept yet. Pull down to refresh and try again.
        </p>`;
    }

    return "";
}

// "Fund Japan Trip with ₱15,500" → name "Fund Japan Trip" and a
// big amount. Any other wording shows whole, with no big amount.
function splitPlanPriority(primaryAction) {
    const text = wholePesoText(plainText(primaryAction || "")).trim();
    const match = text.match(/^(.+?)\s+with\s+(₱\s?[\d,]+(?:\.\d+)?)$/i);
    return match
        ? { title: match[1], amount: match[2] }
        : { title: text, amount: "" };
}

// The month's priority as its own panel: what, how much, why, and
// a ring for the steps done. Display only.
function renderMonthlyPlanPriority(plan, options, progressPercent) {
    const { title, amount } = splitPlanPriority(plan.primaryAction);
    const reason = wholePesoText(plainText(plan.advisorReason || "")).trim();
    const radius = 27;
    const circumference = 2 * Math.PI * radius;
    const offset = circumference * (1 - progressPercent / 100);
    return `
        <div class="plan-priority">
            <div class="plan-priority-main">
                <span class="plan-priority-label">${options.readOnly ? "Priority that month" : "This month's priority"}</span>
                <strong class="plan-priority-title">${escapeHtml(title)}</strong>
                ${amount ? `<div class="plan-priority-amount">${escapeHtml(amount)}</div>` : ""}
                ${reason ? `<p class="plan-priority-reason">${escapeHtml(reason)}</p>` : ""}
            </div>
            <div class="plan-ring" role="img" aria-label="${plan.completedSteps} of ${plan.totalSteps} steps done">
                <svg viewBox="0 0 64 64" aria-hidden="true">
                    <circle class="plan-ring-track" cx="32" cy="32" r="${radius}" fill="none" stroke-width="4"></circle>
                    <circle class="plan-ring-fill" cx="32" cy="32" r="${radius}" fill="none" stroke-width="4" stroke-linecap="round"
                        stroke-dasharray="${circumference.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"></circle>
                </svg>
                <span class="plan-ring-text">${plan.completedSteps}/${plan.totalSteps}<small>steps</small></span>
            </div>
        </div>
    `;
}

function renderMonthlyWealthPlanCard(plan, options = {}) {

    const container =
        document.getElementById(
            "monthlyWealthPlan"
        );

    if (!container) return;

    const statusLabel =
        CONFIG.monthlyPlan.statusLabels[plan.status] ||
        plan.status;

    const progressPercent =
        plan.totalSteps
            ? Math.round(
                (plan.completedSteps / plan.totalSteps) * 100
              )
            : 0;

    const title =
        `${plan.financialMonth} ${plan.financialYear} Plan`;

    // Steps lead (they are what the person acts on); the plan's
    // reasoning and past months fold out underneath.
    const details = `
        ${renderMonthlyPlanHistory(plan, options.readOnly)}

        <div class="metric-row">
            <span>Confidence</span>
            <strong>${plan.confidence}%</strong>
        </div>

        <div class="advisor-action">
            <div class="action-title action-label">SECONDARY ACTION</div>
            <p>${plan.secondaryAction}</p>
        </div>

        <div class="advisor-action">
            <div class="action-title action-label">WHY NOW</div>
            <p>${plan.advisorReason}</p>
        </div>

        <div class="advisor-action warning">
            <div class="action-title action-label">URGENCY</div>
            <p>Immediate Action Required</p>
        </div>

        <div class="advisor-action success">
            <div class="action-title action-label">WEALTH IMPACT</div>
            <p>${plan.wealthImpactNarrative}</p>
        </div>

        <div class="advisor-action warning">
            <div class="action-title action-label">RISK</div>
            <p>${plan.risk}</p>
        </div>

        <div class="advisor-action">
            <div class="action-title action-label">ALTERNATIVES</div>
            ${
                plan.alternatives.length
                ? plan.alternatives
                    .map(alt => `<p>• ${alt}</p>`)
                    .join("")
                : "<p>No alternatives available</p>"
            }
        </div>
    `;

    container.innerHTML = `

    <div class="card monthly-plan-card">

        <div class="card-header">
            <h2>${icon("clipboard-list")}${labelWithHelp(title, "monthlyPlan")}</h2>
            <strong class="plan-status plan-status-${String(plan.status).toLowerCase()}">
                ${statusLabel}
            </strong>
        </div>

        ${renderMonthlyPlanPriority(plan, options, progressPercent)}

        <div class="plan-steps">
            ${renderMonthlyPlanSteps(plan, options)}
            ${renderMonthlyPlanNotice(options)}
        </div>

        ${renderFold(
            "monthlyPlanDetails",
            options.readOnly
                ? "Plan details"
                : "Plan details, alternatives and past months",
            details
        )}

    </div>

    `;
}
