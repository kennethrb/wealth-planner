// ==================== FILE: advisorMemory.js ====================
//
// Advisor Memory (DATA_MODEL_REGISTRY: Advisor Memory,
// owner: Advisor Intelligence Domain).
//
// 1. Every ranked recommendation is saved, with a snapshot of
//    your wealth metrics at that moment (the baseline).
// 2. You mark it Completed, Deferred or Ignored (or finish the
//    matching Monthly Plan, which marks it Completed).
// 3. After CONFIG.advisor.memory.measurementWindowDays, the same
//    metrics are captured again and the real change is stored as
//    the outcome. Advisor effectiveness is built from those
//    measured outcomes, not from fixed text.
//
// Policy lives in CONFIG.advisor.memory (advisor.config.js).

const AdvisorMemoryStatus = {
    PENDING: "PENDING",
    COMPLETED: "COMPLETED",
    DEFERRED: "DEFERRED",
    IGNORED: "IGNORED"
};

const AdvisorOutcomeResult = {
    IMPROVED: "IMPROVED",
    NO_CHANGE: "NO_CHANGE",
    WORSENED: "WORSENED"
};

const AdvisorCompletedVia = {
    MANUAL: "MANUAL",
    MONTHLY_PLAN: "MONTHLY_PLAN"
};

const DAY_MS = 24 * 60 * 60 * 1000;

const advisorMemoryState = {
    pendingSave: null,
    pendingMeasure: null
};

function getAdvisorMemoryPolicy() {
    return CONFIG.advisor.memory;
}

function getAdvisorMemoryHistory() {
    return appData.advisorMemory || [];
}

function storeAdvisorMemoryRecords(records = []) {

    if (!appData.advisorMemory) {
        appData.advisorMemory = [];
    }

    records.forEach(record => {

        const index =
            appData.advisorMemory.findIndex(
                item => item.recommendationId === record.recommendationId
            );

        if (index >= 0) {
            appData.advisorMemory[index] = record;
        } else {
            appData.advisorMemory.push(record);
        }
    });
}

function parseAdvisorDate(value) {

    if (!value) return null;

    const date = new Date(value);

    return isNaN(date.getTime()) ? null : date;
}

function daysBetween(from, to) {
    return Math.floor((to.getTime() - from.getTime()) / DAY_MS);
}

function roundMetric(value) {
    return Math.round(Number(value || 0) * 100) / 100;
}

// ==================== SNAPSHOTS ====================
//
// Operational context: current balances only (AI-001), so a
// snapshot never depends on the month being viewed.

function getWealthMetricsSnapshot() {

    const accounts = appData.accounts || [];

    let assets = 0;
    let liabilities = 0;
    let investedAssets = 0;

    accounts.forEach(account => {

        const balance =
            Number(account.currentBalance ?? account.balance ?? 0);

        if (account.netWorthType === "Asset") {

            assets += balance;

            if (account.assetClass === "Investment") {
                investedAssets += balance;
            }
        }

        if (account.netWorthType === "Liability") {
            liabilities += balance;
        }
    });

    let protectionGap = 0;

    try {

        const position = getCapitalPosition();

        // How far cash (protected reserves included) is from the
        // 6-month emergency target.
        protectionGap =
            Number(position.bufferShortfall || 0);

    } catch (error) {
        console.warn("Protection gap unavailable for snapshot", error);
    }

    const goalSavings =
        (appData.goals || [])
            .filter(goal =>
                String(goal.status || "").toUpperCase() !== "ARCHIVED"
            )
            .reduce(
                (sum, goal) => sum + getGoalCurrent(goal),
                0
            );

    return {
        capturedAt: new Date().toISOString(),
        netWorth: roundMetric(assets - liabilities),
        liquidCash: roundMetric(getTotalLiquidAssets(accounts)),
        protectionGap: roundMetric(protectionGap),
        goalSavings: roundMetric(goalSavings),
        investedAssets: roundMetric(investedAssets),
        totalDebt: roundMetric(liabilities)
    };
}

function getOutcomeMetricKey(record) {

    const policy = getAdvisorMemoryPolicy();

    const key =
        record.outcomeMetric ||
        policy.outcomeMetricByType[record.recommendationType] ||
        policy.outcomeMetricByType.DEFAULT;

    return policy.metrics[key]
        ? key
        : policy.outcomeMetricByType.DEFAULT;
}

// Compares a record's baseline with a later snapshot.
// Returns null when the record has no baseline (saved before
// measuring started).
function compareWithBaseline(record, snapshot) {

    const baseline = record.baselineSnapshot;

    if (!baseline || !snapshot) return null;

    const policy = getAdvisorMemoryPolicy();
    const metricKey = getOutcomeMetricKey(record);
    const metric = policy.metrics[metricKey];

    if (
        baseline[metricKey] === undefined ||
        snapshot[metricKey] === undefined
    ) {
        return null;
    }

    const metricChange =
        roundMetric(snapshot[metricKey] - baseline[metricKey]);

    const wealthImpact =
        roundMetric(
            Number(snapshot.netWorth || 0) -
            Number(baseline.netWorth || 0)
        );

    const signedBenefit =
        metric.betterWhen === "LOWER"
            ? -metricChange
            : metricChange;

    let outcomeResult = AdvisorOutcomeResult.NO_CHANGE;

    if (Math.abs(metricChange) > policy.noChangeTolerance) {
        outcomeResult =
            signedBenefit > 0
                ? AdvisorOutcomeResult.IMPROVED
                : AdvisorOutcomeResult.WORSENED;
    }

    return {
        outcomeMetric: metricKey,
        metricLabel: metric.label,
        metricChange,
        wealthImpact,
        outcomeResult
    };
}

function formatSignedCurrency(value) {

    const amount = Number(value || 0);

    if (amount === 0) return formatCurrency(0);

    return `${amount > 0 ? "+" : "−"}${formatCurrency(Math.abs(amount))}`;
}

function describeComparison(comparison, days) {

    if (!comparison) return "";

    const change =
        comparison.metricChange === 0
            ? "unchanged"
            : `${comparison.metricChange > 0 ? "up" : "down"} ${formatCurrency(Math.abs(comparison.metricChange))}`;

    const period =
        days !== undefined && days !== null
            ? ` over ${days} day${days === 1 ? "" : "s"}`
            : "";

    return `${comparison.metricLabel} ${change}${period}` +
        (comparison.outcomeMetric === "netWorth"
            ? ""
            : `, net worth ${formatSignedCurrency(comparison.wealthImpact)}`);
}

// ==================== SAVING RECOMMENDATIONS ====================

function getRecommendationsToRecord() {

    const policy = getAdvisorMemoryPolicy();

    const recommendations = getRankedRecommendations()
        .filter(rec =>
            rec?.id &&
            rec?.title &&
            !policy.skipRecommendationTypes.includes(rec.id)
        )
        .map((rec, index) => ({
            type: rec.id,
            title: String(rec.title),
            reason: rec.reason || "",
            rank: index + 1,
            confidence:
                getRecommendationConfidence(rec)?.score || 0,
            outcomeMetric:
                policy.outcomeMetricByType[rec.id] ||
                policy.outcomeMetricByType.DEFAULT
        }));

    // Opportunity cards are saved too (type OPP_<TYPE>), so their
    // Done / Later / Skip is remembered and measured the same way.
    const opportunities = getOpportunityCards()
        .filter(item => item?.type && item?.title)
        .map((item, index) => {
            const type = "OPP_" + item.type;
            return {
                type,
                title: String(item.title),
                reason: item.description || "",
                rank: recommendations.length + index + 1,
                confidence: Number(item.confidence || 0),
                outcomeMetric:
                    policy.outcomeMetricByType[type] ||
                    policy.outcomeMetricByType.DEFAULT
            };
        });

    return [...recommendations, ...opportunities];
}

// Same rule Code.gs applies, checked here first so no request is
// sent when nothing is new.
function isRecommendationAlreadyRecorded(rec, history, now) {

    const repeatAfterMs =
        getAdvisorMemoryPolicy().repeatAfterDays * DAY_MS;

    return history.some(item => {

        const same =
            item.recommendationType
                ? item.recommendationType === rec.type
                : String(item.recommendation || "").trim() === rec.title.trim();

        if (!same) return false;

        if ((item.status || AdvisorMemoryStatus.PENDING) === AdvisorMemoryStatus.PENDING) {
            return true;
        }

        const created = parseAdvisorDate(item.createdDate);

        return created && now.getTime() - created.getTime() < repeatAfterMs;
    });
}

// Saves every current recommendation that is not already open.
// Resolves to true when new records were added.
function saveAdvisorRecommendations() {

    if (advisorMemoryState.pendingSave) {
        return advisorMemoryState.pendingSave;
    }

    const now = new Date();
    const history = getAdvisorMemoryHistory();

    const toRecord =
        getRecommendationsToRecord()
            .filter(rec => !isRecommendationAlreadyRecorded(rec, history, now));

    if (!toRecord.length) {
        return Promise.resolve(false);
    }

    advisorMemoryState.pendingSave =
        apiPost("saveAdvisorRecommendations", {
            mode: appMode,
            recommendations: JSON.stringify(toRecord),
            baselineSnapshot: JSON.stringify(getWealthMetricsSnapshot()),
            repeatAfterDays: getAdvisorMemoryPolicy().repeatAfterDays
        })
        .then(response => response.json())
        .then(result => {

            if (!result || result.success !== true) {
                throw new Error(result?.error || "saveAdvisorRecommendations failed");
            }

            storeAdvisorMemoryRecords(result.created || []);

            return (result.created || []).length > 0;
        })
        .catch(error => {
            console.error("Failed to save advisor recommendations:", error);
            return false;
        })
        .finally(() => {
            advisorMemoryState.pendingSave = null;
        });

    return advisorMemoryState.pendingSave;
}

// ==================== MEASURING OUTCOMES ====================

function getMeasurementDueDate(record) {

    const statusDate = parseAdvisorDate(record.statusDate);

    if (!statusDate) return null;

    return new Date(
        statusDate.getTime() +
        getAdvisorMemoryPolicy().measurementWindowDays * DAY_MS
    );
}

function isAwaitingMeasurement(record) {
    return (
        record.status !== AdvisorMemoryStatus.PENDING &&
        !!record.baselineSnapshot &&
        !record.measuredDate &&
        !!parseAdvisorDate(record.statusDate)
    );
}

function isMeasurementDue(record, now = new Date()) {

    if (!isAwaitingMeasurement(record)) return false;

    const due = getMeasurementDueDate(record);

    return !!due && now >= due;
}

// Measures every resolved recommendation whose window has passed.
// Resolves to true when outcomes were stored.
function measureDueAdvisorOutcomes() {

    if (advisorMemoryState.pendingMeasure) {
        return advisorMemoryState.pendingMeasure;
    }

    const now = new Date();

    const due =
        getAdvisorMemoryHistory()
            .filter(record => isMeasurementDue(record, now));

    if (!due.length) {
        return Promise.resolve(false);
    }

    const snapshot = getWealthMetricsSnapshot();

    const outcomes =
        due
            .map(record => {

                const comparison =
                    compareWithBaseline(record, snapshot);

                if (!comparison) return null;

                const created =
                    parseAdvisorDate(record.createdDate) || now;

                return {
                    recommendationId: record.recommendationId,
                    outcomeSnapshot: snapshot,
                    outcomeMetric: comparison.outcomeMetric,
                    metricChange: comparison.metricChange,
                    wealthImpact: comparison.wealthImpact,
                    outcomeResult: comparison.outcomeResult,
                    outcome: describeComparison(
                        comparison,
                        daysBetween(created, now)
                    )
                };
            })
            .filter(Boolean);

    if (!outcomes.length) {
        return Promise.resolve(false);
    }

    advisorMemoryState.pendingMeasure =
        apiPost("recordAdvisorOutcomes", {
            mode: appMode,
            outcomes: JSON.stringify(outcomes)
        })
        .then(response => response.json())
        .then(result => {

            if (!result || result.success !== true) {
                throw new Error(result?.error || "recordAdvisorOutcomes failed");
            }

            storeAdvisorMemoryRecords(result.updated || []);

            return (result.updated || []).length > 0;
        })
        .catch(error => {
            console.error("Failed to record advisor outcomes:", error);
            return false;
        })
        .finally(() => {
            advisorMemoryState.pendingMeasure = null;
        });

    return advisorMemoryState.pendingMeasure;
}

// Saves new recommendations and measures due outcomes, then
// redraws the advisor card once if anything changed.
function syncAdvisorMemory() {

    // Showing the saved copy: wait for the Sheet (app.js).
    if (typeof showingSavedData !== "undefined" && showingSavedData) return;

    Promise.all([
        saveAdvisorRecommendations(),
        measureDueAdvisorOutcomes()
    ])
    .then(([saved, measured]) => {
        if ((saved || measured) && typeof loadAdvisorDashboard === "function") {
            loadAdvisorDashboard();
        }
    });
}

// ==================== EXECUTION STATE ====================

async function updateAdvisorStatus(
    recommendationId,
    status,
    completedVia = AdvisorCompletedVia.MANUAL
) {

    try {

        const response =
            await apiPost("updateAdvisorMemory", {
                mode: appMode,
                recommendationId,
                status,
                completedVia
            });

        const result = await response.json();

        if (!result || result.success !== true) {
            throw new Error(result?.error || "updateAdvisorMemory failed");
        }

        if (result.record) {
            storeAdvisorMemoryRecords([result.record]);
        } else {
            // Older Code.gs: reload to pick up the change.
            await loadData();
        }

    } catch (error) {

        console.error("Failed to update recommendation:", error);

        // saving.js shows the failure with a Retry button.
        if (typeof setAdviceStatusInstantly !== "function") {
            showStatus(
                "Couldn't save that recommendation status. Please try again.",
                "warning"
            );
        }

        loadAdvisorDashboard();
        return false;
    }

    loadAdvisorDashboard();
    return true;
}

// Monthly Plan tie-in: finishing every step of a plan marks the
// pending recommendation with the same action as Completed.
async function completeRecommendationsFromPlan(plan) {

    const enabled =
        plan &&
        plan.status === MonthlyPlanStatus.COMPLETED &&
        getAdvisorMemoryPolicy().completeFromMonthlyPlan;

    const matches =
        !enabled
            ? []
            : getAdvisorMemoryHistory().filter(record =>
                record.status === AdvisorMemoryStatus.PENDING &&
                String(record.recommendation).trim() ===
                String(plan.primaryAction || "").trim()
            );

    if (!matches.length) {
        loadAdvisorDashboard();
        return;
    }

    for (const record of matches) {
        await updateAdvisorStatus(
            record.recommendationId,
            AdvisorMemoryStatus.COMPLETED,
            AdvisorCompletedVia.MONTHLY_PLAN
        );
    }
}

function getPlanForRecommendation(record) {

    const month = getViewMonth();
    const year = getViewYear();

    return (appData.monthlyPlans || []).find(plan =>
        plan.financialMonth === month &&
        Number(plan.financialYear) === Number(year) &&
        String(plan.primaryAction || "").trim() ===
        String(record.recommendation || "").trim()
    );
}

// ==================== REVIEWS ====================

function average(values) {

    if (!values.length) return null;

    return roundMetric(
        values.reduce((sum, value) => sum + value, 0) / values.length
    );
}

function summarizeAdvisorRecords(records) {

    const count = status =>
        records.filter(item => item.status === status).length;

    const completed = count(AdvisorMemoryStatus.COMPLETED);
    const deferred = count(AdvisorMemoryStatus.DEFERRED);
    const ignored = count(AdvisorMemoryStatus.IGNORED);
    const pending = count(AdvisorMemoryStatus.PENDING);

    const measured =
        records.filter(item => item.measuredDate && item.outcomeResult);

    const measuredActed =
        measured.filter(item => item.status === AdvisorMemoryStatus.COMPLETED);

    const measuredSkipped =
        measured.filter(item =>
            item.status === AdvisorMemoryStatus.DEFERRED ||
            item.status === AdvisorMemoryStatus.IGNORED
        );

    const improved =
        measuredActed.filter(item =>
            item.outcomeResult === AdvisorOutcomeResult.IMPROVED
        ).length;

    const total = records.length;

    return {
        total,
        completed,
        deferred,
        ignored,
        pending,
        // % of recommendations you acted on.
        executionRate:
            total > 0 ? Math.round((completed / total) * 100) : 0,
        measured: measured.length,
        measuredActed: measuredActed.length,
        improved,
        // % of measured, acted-on recommendations that improved
        // their outcome metric.
        positiveOutcomeRate:
            measuredActed.length > 0
                ? Math.round((improved / measuredActed.length) * 100)
                : null,
        awaitingMeasurement:
            records.filter(isAwaitingMeasurement).length,
        avgWealthImpactActed:
            average(measuredActed.map(item => Number(item.wealthImpact || 0))),
        avgWealthImpactSkipped:
            average(measuredSkipped.map(item => Number(item.wealthImpact || 0)))
    };
}

function getAdvisorEffectiveness() {

    const summary =
        summarizeAdvisorRecords(getAdvisorMemoryHistory());

    const policy = getAdvisorMemoryPolicy();
    const bands = CONFIG.advisor.memoryEffectiveness;

    let effectivenessLevel = "NOT YET MEASURED";

    if (summary.measuredActed >= policy.minimumMeasuredForPerformance) {
        effectivenessLevel =
            summary.positiveOutcomeRate >= bands.high
                ? "HIGH"
                : summary.positiveOutcomeRate >= bands.medium
                    ? "MEDIUM"
                    : "LOW";
    }

    return {
        ...summary,
        // Kept for older callers: success rate is the acted-on rate.
        successRate: summary.executionRate,
        effectivenessLevel
    };
}

function isInViewMonth(value) {

    const date = parseAdvisorDate(value);

    if (!date) return false;

    return (
        date.getFullYear() === Number(getViewYear()) &&
        date.toLocaleString("en-US", { month: "short" }) === getViewMonth()
    );
}

// Review of the month being viewed (analytics context).
function getMonthlyWealthReview() {

    const monthRecords =
        getAdvisorMemoryHistory()
            .filter(item => isInViewMonth(item.createdDate));

    const summary =
        summarizeAdvisorRecords(monthRecords);

    const measuredThisMonth =
        monthRecords
            .filter(item => item.measuredDate && item.outcome)
            .sort((a, b) =>
                String(b.measuredDate).localeCompare(String(a.measuredDate))
            );

    const topOutcome =
        measuredThisMonth.find(item =>
            item.status === AdvisorMemoryStatus.COMPLETED &&
            item.outcomeResult === AdvisorOutcomeResult.IMPROVED
        ) ||
        measuredThisMonth[0];

    const currentAdvisor = getMonthlyWealthBrief();

    return {
        recommended: summary.total,
        executed: summary.completed,
        deferred: summary.deferred,
        ignored: summary.ignored,
        successRate: summary.executionRate,
        awaitingMeasurement: summary.awaitingMeasurement,
        topOutcome:
            topOutcome
                ? `${topOutcome.recommendation}: ${topOutcome.outcome}`
                : "No outcomes measured yet",
        nextFocus:
            currentAdvisor.headline || "No recommendation available",
        // Average measured net worth change after acting on this
        // month's advice (null until something is measured).
        wealthImpactCreated: summary.avgWealthImpactActed
    };
}

// ==================== RENDERING ====================

// How a result reads: green only when the advice helped, amber
// when things moved the wrong way, grey when nothing changed.
const AdvisorResultTone = {
    IMPROVED: "good",
    WORSENED: "bad",
    NO_CHANGE: "flat"
};

const AdvisorResultIcon = {
    IMPROVED: "trending-up",
    WORSENED: "trending-down",
    NO_CHANGE: "minus"
};

// What each answer is called on screen, matching the
// Done / Later / Skip buttons on the advisor card.
const AdvisorStatusWord = {
    COMPLETED: "Done",
    DEFERRED: "Later",
    IGNORED: "Skipped",
    PENDING: "Open"
};

function formatSignedWhole(value) {

    const amount = Math.round(Number(value || 0));

    if (amount === 0) return formatCurrencyWhole(0);

    return `${amount > 0 ? "+" : "−"}${formatCurrencyWhole(Math.abs(amount))}`;
}

// Short, whole-peso version of describeComparison for the card
// (the saved outcome text keeps the full wording).
function describeComparisonShort(comparison) {

    const change =
        Math.round(comparison.metricChange) === 0
            ? "unchanged"
            : `${comparison.metricChange > 0 ? "up" : "down"} ${formatCurrencyWhole(Math.abs(comparison.metricChange))}`;

    return `${comparison.metricLabel} ${change}` +
        (comparison.outcomeMetric === "netWorth"
            ? ""
            : ` · net worth ${formatSignedWhole(comparison.wealthImpact)}`);
}

function renderAdvisorResultLine(result, text) {

    const tone = AdvisorResultTone[result] || "flat";

    return `<div class="rec-result rec-result-${tone}">
        ${icon(AdvisorResultIcon[result] || "minus", "ico-sm")}
        <span>${escapeHtml(text)}</span>
    </div>`;
}

// Outline buttons, the same words as the advisor card.
const AdvisorOutcomeButton = {
    COMPLETED: { label: "Done", iconName: "check" },
    DEFERRED: { label: "Later" },
    IGNORED: { label: "Skip" },
    PENDING: { label: "Undo" }
};

function renderAdvisorOutcomeButtons(record, statuses, className = "") {

    const id = escapeHtml(record.recommendationId);

    return `<div class="rec-actions ${className}">
        ${statuses.map(status => {
            const button = AdvisorOutcomeButton[status];
            return `<button type="button" class="rec-action"
                onclick="updateAdvisorStatus('${id}', AdvisorMemoryStatus.${status})">
                ${button.iconName ? icon(button.iconName, "ico-sm") : ""}${button.label}
            </button>`;
        }).join("")}
    </div>`;
}

function renderOpenRecommendation(record, snapshot) {

    const plan = getPlanForRecommendation(record);
    const comparison = compareWithBaseline(record, snapshot);
    const created = parseAdvisorDate(record.createdDate);

    const meta = [
        created ? `Recommended ${formatShortDate(created)}` : "",
        plan ? `Monthly Plan ${plan.completedSteps} of ${plan.totalSteps} steps` : ""
    ].filter(Boolean).join(" · ");

    return `<div class="rec-item">
        <div class="rec-title">${escapeHtml(record.recommendation)}</div>
        ${meta ? `<div class="rec-meta">${meta}</div>` : ""}
        ${comparison
            ? renderAdvisorResultLine(comparison.outcomeResult, `So far: ${describeComparisonShort(comparison)}`)
            : ""}
        ${renderAdvisorOutcomeButtons(record, [
            AdvisorMemoryStatus.COMPLETED,
            AdvisorMemoryStatus.DEFERRED,
            AdvisorMemoryStatus.IGNORED
        ])}
    </div>`;
}

function renderMeasuringRecommendation(record, snapshot) {

    const due = getMeasurementDueDate(record);
    const answered = parseAdvisorDate(record.statusDate);
    const comparison = compareWithBaseline(record, snapshot);
    const word = AdvisorStatusWord[record.status] || record.status;

    const meta = [
        `${word}${answered ? ` ${formatShortDate(answered)}` : ""}` +
            (record.completedVia === AdvisorCompletedVia.MONTHLY_PLAN ? " through Monthly Plan" : ""),
        `result ${due ? formatShortDate(due) : "soon"}`
    ].join(" · ");

    return `<div class="rec-item">
        <div class="rec-row">
            <div class="rec-title">${escapeHtml(record.recommendation)}</div>
            ${renderAdvisorOutcomeButtons(record, [AdvisorMemoryStatus.PENDING], "rec-actions-inline")}
        </div>
        <div class="rec-meta">${meta}</div>
        ${comparison
            ? renderAdvisorResultLine(comparison.outcomeResult, `So far: ${describeComparisonShort(comparison)}`)
            : ""}
    </div>`;
}

function renderMeasuredRecommendation(record) {

    const measured = parseAdvisorDate(record.measuredDate);
    const word = AdvisorStatusWord[record.status] || record.status;

    return `<div class="rec-item">
        <div class="rec-title">${escapeHtml(record.recommendation)}</div>
        <div class="rec-meta">${word}${measured ? ` · measured ${formatShortDate(measured)}` : ""}</div>
        ${renderAdvisorResultLine(record.outcomeResult, record.outcome)}
    </div>`;
}

// `bar`: a 0-100 figure draws a thin bar under the value, null
// draws an empty track (counts), undefined draws none.
function renderAdvisorStat(label, value, bar) {
    const barHtml = bar === undefined
        ? ""
        : `<div class="rec-stat-bar" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, Number(bar) || 0))}%"></i></div>`;
    return `<div class="rec-stat">
        <div class="rec-stat-label">${label}</div>
        <div class="rec-stat-value">${value}</div>
        ${barHtml}
    </div>`;
}

// "5/5 of your moves helped": the same measured moves the Home
// "Your advice is paying off" card counts. Hidden until one is
// measured.
function renderAdvisorProofHero() {
    if (typeof getAdviceProof !== "function") return "";
    const proof = getAdviceProof();
    if (!proof.count) return "";
    const signed = typeof formatSignedPesos === "function"
        ? formatSignedPesos(proof.total)
        : formatCurrencyWhole(proof.total);
    return `<div class="rec-proof">
        <div class="rec-proof-figure">${proof.improved}<span>/${proof.count}</span></div>
        <div class="rec-proof-text">
            <strong>of your moves helped</strong>
            <span>Net worth <span class="rec-proof-change ${proof.total >= 0 ? "is-up" : "is-down"}">${signed}</span> after them</span>
        </div>
    </div>`;
}

function renderAdvisorFigureRow(label, value) {

    const amount = value === null || value === undefined ? null : Math.round(Number(value));
    const tone = amount === null || amount === 0 ? "" : amount > 0 ? "rec-figure-good" : "rec-figure-bad";

    return `<div class="rec-figure">
        <span>${label}</span>
        <strong class="${tone}">${amount === null ? "—" : formatSignedWhole(amount)}</strong>
    </div>`;
}

function describeAdvisorPerformance(effectiveness) {

    const needed = getAdvisorMemoryPolicy().minimumMeasuredForPerformance;

    if (effectiveness.effectivenessLevel === "NOT YET MEASURED") {
        return `Building · ${Math.min(effectiveness.measuredActed, needed)} of ${needed} results`;
    }

    return { HIGH: "Strong", MEDIUM: "Mixed", LOW: "Weak" }[effectiveness.effectivenessLevel] ||
        effectiveness.effectivenessLevel;
}

// Only the newest saved recommendation of each kind is still
// current; an older one of the same kind (for example "Increase
// Protection Reserve" after it became "Build Emergency Reserve")
// is not listed again.
function isLatestOfType(record, history) {

    if (!record.recommendationType) return true;

    return !history.some(item =>
        item !== record &&
        item.recommendationType === record.recommendationType &&
        String(item.createdDate) > String(record.createdDate)
    );
}

function getHeadlineRecommendationRecord() {

    if (typeof getOpenHeadlineRecord !== "function") return null;

    try {
        return getOpenHeadlineRecord(getMonthlyWealthBrief()?.headline);
    } catch (error) {
        return null;
    }
}

function renderAdvisorMemorySections() {

    const policy = getAdvisorMemoryPolicy();
    const history = getAdvisorMemoryHistory();
    const snapshot = getWealthMetricsSnapshot();

    const byNewest = (a, b) =>
        String(b.createdDate).localeCompare(String(a.createdDate));

    // An open opportunity is answered on its own card, or on the
    // advisor card when that already covers it, so it is listed
    // here only once neither shows it.
    const cardTypes =
        getRankedOpportunities().map(item => "OPP_" + item.type);

    // The advisor's top priority is answered on the advisor card
    // above, so it (and older advice of the same kind) is not
    // listed a second time here.
    const headlineRecord = getHeadlineRecommendationRecord();
    const isHeadlineKind = item =>
        !!headlineRecord &&
        (item.recommendationId === headlineRecord.recommendationId ||
            (!!item.recommendationType &&
                item.recommendationType === headlineRecord.recommendationType));

    const open =
        history
            .filter(item => (item.status || AdvisorMemoryStatus.PENDING) === AdvisorMemoryStatus.PENDING)
            .filter(item => !cardTypes.includes(item.recommendationType))
            .filter(item => isLatestOfType(item, history))
            .filter(item => !isHeadlineKind(item))
            .sort((a, b) =>
                (Number(a.priorityRank) || Infinity) - (Number(b.priorityRank) || Infinity) ||
                byNewest(a, b)
            );

    const measuring =
        history.filter(isAwaitingMeasurement).sort(byNewest);

    const latestMeasured =
        history
            .filter(item => item.measuredDate && item.outcome)
            .sort((a, b) =>
                String(b.measuredDate).localeCompare(String(a.measuredDate))
            )[0];

    const effectiveness = getAdvisorEffectiveness();
    const monthlyReview = getMonthlyWealthReview();
    const shownOpen = open.slice(0, policy.maxOpenShown);

    const headlineNote = headlineRecord
        ? `<div class="rec-note">
            ${icon("arrow-up", "ico-sm")}
            <span>Your top priority, <strong>${escapeHtml(headlineRecord.recommendation)}</strong>, is on the advisor card above.</span>
        </div>`
        : "";

    const trackRecord = effectiveness.measured
        ? `
            <div class="rec-figure">
                <span>Results measured</span>
                <strong>${effectiveness.measured}</strong>
            </div>
            ${renderAdvisorFigureRow("Net worth change after acting", effectiveness.avgWealthImpactActed)}
            ${renderAdvisorFigureRow("Net worth change after skipping", effectiveness.avgWealthImpactSkipped)}
            <div class="rec-figure">
                <span>Advisor performance</span>
                <strong>${describeAdvisorPerformance(effectiveness)}</strong>
            </div>`
        : `<div class="rec-quiet">
            ${icon("clock", "ico-sm")}
            <span>No results yet. Each answer is measured ${policy.measurementWindowDays} days later and shows here.</span>
        </div>`;

    const hasTopOutcome =
        !/^No outcomes/.test(String(monthlyReview.topOutcome || ""));

    // One scorecard stays in view; everything measured folds out,
    // each figure shown once.
    return `
        ${renderAdvisorProofHero()}

        <div class="rec-score rec-tiles">
            ${renderAdvisorStat(tapLabel("Acted on", "actedOn"), `${effectiveness.executionRate}%`, effectiveness.executionRate)}
            ${renderAdvisorStat(tapLabel("Worked", "worked"), effectiveness.positiveOutcomeRate === null ? "—" : `${effectiveness.positiveOutcomeRate}%`, effectiveness.positiveOutcomeRate === null ? 0 : effectiveness.positiveOutcomeRate)}
            ${renderAdvisorStat(tapLabel("Measuring", "measuring"), effectiveness.awaitingMeasurement, null)}
        </div>

        <div class="rec-section">
            ${open.length ? `<div class="rec-section-title">Open · ${open.length}</div>` : ""}
            ${open.length
                ? shownOpen.map(record => renderOpenRecommendation(record, snapshot)).join("")
                : `<div class="rec-calm">
                    <span class="rec-calm-icon">${icon("check")}</span>
                    <span class="rec-calm-text">
                        <strong>You're all caught up</strong>
                        <span>${headlineRecord ? "Nothing else is waiting on you." : "New advice lands here the moment it's ready."}</span>
                    </span>
                </div>`}
            ${open.length > policy.maxOpenShown
                ? `<div class="rec-meta rec-more">+${open.length - policy.maxOpenShown} more</div>`
                : ""}
            ${headlineNote}
        </div>

        ${renderFold(
            "advisorReviewMore",
            "Results and track record",
            `
        ${measuring.length ? `
        <div class="rec-section">
            <div class="rec-section-title">Measuring · ${measuring.length}</div>
            ${measuring
                .slice(0, policy.maxOpenShown)
                .map(record => renderMeasuringRecommendation(record, snapshot))
                .join("")}
        </div>
        ` : ""}

        ${latestMeasured ? `
        <div class="rec-section">
            <div class="rec-section-title">Latest result</div>
            ${renderMeasuredRecommendation(latestMeasured)}
        </div>
        ` : ""}

        <div class="rec-section">
            <div class="rec-section-title">Track record</div>
            ${trackRecord}
        </div>

        <div class="rec-section">
            <div class="rec-section-title">This month</div>
            <div class="rec-score rec-score-quiet">
                ${renderAdvisorStat("Done", monthlyReview.executed)}
                ${renderAdvisorStat("Later", monthlyReview.deferred)}
                ${renderAdvisorStat("Skipped", monthlyReview.ignored)}
            </div>
            ${hasTopOutcome ? `
            <div class="rec-figure rec-figure-stack">
                <span>Best result</span>
                <strong>${escapeHtml(monthlyReview.topOutcome)}</strong>
            </div>` : ""}
        </div>
            `,
            "fold rec-fold"
        )}
    `;
}
