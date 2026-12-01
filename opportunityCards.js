// ==================== FILE: opportunityCards.js ====================
//
// The Opportunities list on the Advisor page: one card per
// ranked opportunity (getRankedOpportunities), each answered
// with Done / Later / Skip. Answers are saved to Advisor Memory
// like every other recommendation (type "OPP_<TYPE>"), so their
// outcome is measured 30 days later. Nothing here moves money.

const OPPORTUNITY_RECORD_PREFIX = "OPP_";

// How each type looks: label, icon and governance colour.
const OPPORTUNITY_LOOK = {
    GOAL_COMPLETION: { label: "Goal Completion", iconName: "target", tone: "opportunity", guide: "goalCompletion" },
    CAPITAL_RELEASE: { label: "Capital Release", iconName: "recycle", tone: "opportunity", guide: "capitalRelease" },
    IDLE_CASH: { label: "Idle Cash", iconName: "coins", tone: "opportunity", guide: "idleCash" },
    DEBT_REDUCTION: { label: "Debt Reduction", iconName: "credit-card", tone: "info", guide: "debtReduction" },
    PROTECTION_GAP: { label: "Protection Gap", iconName: "shield-alert", tone: "attention", guide: "protectionGap" },
    INVESTMENT_DEPLOYMENT: { label: "Investment Deployment", iconName: "trending-up", tone: "opportunity", guide: "investmentDeployment" },
    WINDFALL: { label: "Windfall", iconName: "gem", tone: "opportunity", guide: "windfall" }
};

const PRIORITY_LABELS = { HIGH: "High", MEDIUM: "Medium", LOW: "Low" };

function getOpportunityRecordType(opportunity) {
    return OPPORTUNITY_RECORD_PREFIX + opportunity.type;
}

function isOpportunityRecord(record) {
    return String(record?.recommendationType || "").startsWith(OPPORTUNITY_RECORD_PREFIX);
}

// The open Advisor Memory record behind a card, matched by type
// because the amounts in a title change from day to day.
function getOpenOpportunityRecord(opportunity) {
    if (typeof getAdvisorMemoryHistory !== "function") return null;
    const type = getOpportunityRecordType(opportunity);
    return getAdvisorMemoryHistory()
        .filter(record =>
            record.recommendationType === type &&
            (record.status || AdvisorMemoryStatus.PENDING) === AdvisorMemoryStatus.PENDING
        )
        .sort((a, b) => String(b.createdDate).localeCompare(String(a.createdDate)))[0] || null;
}

// The latest answered record of this type, for the note that
// replaces the buttons until the card is offered again.
function getAnsweredOpportunityRecord(opportunity) {
    if (typeof getAdvisorMemoryHistory !== "function") return null;
    const type = getOpportunityRecordType(opportunity);
    return getAdvisorMemoryHistory()
        .filter(record =>
            record.recommendationType === type &&
            isAwaitingMeasurement(record)
        )
        .sort((a, b) => String(b.statusDate).localeCompare(String(a.statusDate)))[0] || null;
}

function renderOpportunityDecision(opportunity) {
    const record = getOpenOpportunityRecord(opportunity);
    if (record) {
        const id = escapeHtml(record.recommendationId);
        return `<div class="advisor-decision-buttons">
            <button class="advisor-decision primary"
                onclick="updateAdvisorStatus('${id}', AdvisorMemoryStatus.COMPLETED)">${icon("check")} Done</button>
            <button class="advisor-decision"
                onclick="updateAdvisorStatus('${id}', AdvisorMemoryStatus.DEFERRED)">Later</button>
            <button class="advisor-decision"
                onclick="updateAdvisorStatus('${id}', AdvisorMemoryStatus.IGNORED)">Skip</button>
        </div>`;
    }
    const answered = getAnsweredOpportunityRecord(opportunity);
    if (!answered) return "";
    const labels = { COMPLETED: "Marked done", DEFERRED: "Moved to later", IGNORED: "Skipped" };
    const due = getMeasurementDueDate(answered);
    return `<div class="advisor-decision-note">
        ${labels[answered.status] || escapeHtml(answered.status)}${due ? ` · result measured ${formatShortDate(due)}` : ""}
    </div>`;
}

function renderOpportunityFacts(facts = []) {
    if (!facts.length) return "";
    return `<div class="opp-facts">
        ${facts.map(fact => `<div class="opp-fact">
            <div class="opp-fact-label">${escapeHtml(fact.label)}</div>
            <div class="opp-fact-value${fact.tone ? ` tone-${fact.tone}` : ""}">${escapeHtml(fact.value)}</div>
        </div>`).join("")}
    </div>`;
}

function renderReserveMeter(details) {
    const percent = details.target > 0
        ? Math.max(0, Math.min(100, Math.round((details.saved / details.target) * 100)))
        : 0;
    return `<div class="opp-meter" role="img" aria-label="${percent}% of your reserve saved">
            <i style="width:${percent}%"></i>
        </div>
        <div class="opp-meter-row">
            <span>${formatCurrencyWhole(details.saved)} saved</span>
            <span>${formatCurrencyWhole(details.target)} target</span>
        </div>`;
}

function renderWindfallSplit(split) {
    const rows = [
        { key: "reserve", label: "Top up reserve", sub: "fills your gap first", amount: split.reserve, weight: null },
        { key: "goals", label: "Fund goals", amount: split.goals, weight: split.weights.goals },
        { key: "debt", label: "Pay down debt", amount: split.debtReduction, weight: split.weights.debtReduction },
        { key: "invest", label: "Invest", amount: split.investments, weight: split.weights.investments },
        { key: "personal", label: "For you, guilt-free", amount: split.personal, weight: split.weights.personal }
    ].filter(row => row.amount > 0);

    return `<div class="opp-split-bar" aria-hidden="true">
            ${rows.map(row => `<i class="opp-split-${row.key}" style="flex:${row.amount}"></i>`).join("")}
        </div>
        <div class="opp-split">
            ${rows.map(row => `<div class="opp-split-row">
                <span class="opp-split-dot opp-split-${row.key}"></span>
                <span class="opp-split-label">${row.label}${row.sub ? `<small>${row.sub}</small>` : ""}</span>
                ${row.weight !== null ? `<span class="opp-split-pct">${Math.round(row.weight * 100)}%</span>` : ""}
                <strong>${formatCurrencyWhole(row.amount)}</strong>
            </div>`).join("")}
        </div>`;
}

function renderOpportunityCard(opportunity) {
    const look = OPPORTUNITY_LOOK[opportunity.type] ||
        { label: opportunity.type, iconName: "sparkles", tone: "opportunity" };
    const details = opportunity.details || {};

    let body = `<div class="opp-why">${escapeHtml(opportunity.description)}</div>`;
    if (opportunity.type === "PROTECTION_GAP") body += renderReserveMeter(details);
    if (opportunity.type === "WINDFALL") {
        body = renderWindfallSplit(details);
    }
    if (!opportunity.facts?.length && opportunity.type !== "WINDFALL") {
        body += renderOpportunityFacts([
            { label: "Action", value: wholePesoText(opportunity.action) },
            { label: "Impact", value: formatCurrencyWhole(opportunity.wealthImpact), tone: "opportunity" }
        ]);
    } else {
        body += renderOpportunityFacts(opportunity.facts);
    }

    return `<article class="card opp-card tone-border-${look.tone}">
        <div class="opp-kind tone-${look.tone}">
            ${icon(look.iconName, "ico-sm")}
            <span>${look.guide ? tapLabel(look.label, look.guide) : look.label}</span>
            <span class="opp-priority">${PRIORITY_LABELS[opportunity.priority] || ""}</span>
        </div>
        <div class="opp-title" role="heading" aria-level="3">${escapeHtml(opportunity.title)}</div>
        ${body}
        ${renderOpportunityDecision(opportunity)}
        ${opportunity.note ? `<div class="opp-note">${icon("info", "ico-sm")}<span>${escapeHtml(opportunity.note)}</span></div>` : ""}
    </article>`;
}

function renderWaitingForReserve() {
    return `<div class="opp-section-head"><span>${tapLabel("Waiting for your reserve", "paused")}</span></div>
        ${getOpportunitiesWaitingForReserve().map(label => `<div class="opp-held">
            ${icon("lock", "ico-sm")}<span>${label}</span><b>Paused</b>
        </div>`).join("")}
        <div class="opp-note">${icon("shield-check", "ico-sm")}<span>Protect first, then grow. These come back on their own when the reserve is full.</span></div>`;
}

// Reserve progress inside the advisor card, when its top action
// is building the reserve: the Protection Gap opportunity's
// numbers, shown there instead of on a second card.
function renderHeadlineReserveProgress() {
    if (!getOpportunityTypesCoveredByHeadline().includes("PROTECTION_GAP")) return "";
    const gap = getRankedOpportunities().find(item => item.type === "PROTECTION_GAP");
    if (!gap) return "";
    const d = gap.details || {};
    const percent = d.target > 0
        ? Math.max(0, Math.min(100, Math.round((d.saved / d.target) * 100)))
        : 0;
    const r = 30;
    const c = 2 * Math.PI * r;
    const ring = `<svg class="reserve-ring" viewBox="0 0 76 76" role="img" aria-label="${percent}% of your reserve saved">
            <circle cx="38" cy="38" r="${r}" fill="none" class="reserve-ring-track" stroke-width="7"/>
            <circle cx="38" cy="38" r="${r}" fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round"
                stroke-dasharray="${(c * percent / 100).toFixed(2)} ${c.toFixed(2)}" transform="rotate(-90 38 38)"/>
            <text x="38" y="39" text-anchor="middle" class="reserve-ring-value">${percent}%</text>
            <text x="38" y="53" text-anchor="middle" class="reserve-ring-label">saved</text>
        </svg>`;
    const months = Number(d.monthsSaved || 0);
    const savedLabel = `Saved (${months} month${months === 1 ? "" : "s"})`;
    // A finish month only when there is money left over each
    // month to fill it; otherwise just what is still to go.
    let full = "";
    if (d.monthsToFill) {
        const when = new Date();
        when.setDate(1);
        when.setMonth(when.getMonth() + d.monthsToFill);
        const months = Number(d.monthsToFill);
        full = `<div class="reserve-full">${icon("calendar-check", "ico-sm")}<span>About ${months} month${months === 1 ? "" : "s"} at this pace (${formatCurrencyWhole(d.monthlySurplus)} a month), full by ${when.toLocaleDateString("en-US", { month: "short", year: "numeric" })}</span></div>`;
    }
    return `<div class="advisor-reserve-progress">
        ${ring}
        <div class="reserve-stats">
            <div><span>${savedLabel}</span><b>${formatCurrencyWhole(d.saved)}</b></div>
            <div><span>${d.targetFromGoal ? "Target (your goal)" : `Target (suggested ${d.targetMonths} months)`}</span><b>${formatCurrencyWhole(d.target)}</b></div>
            ${d.targetFromGoal && d.suggestedTarget > 0 ? `<div class="reserve-suggest"><span>Suggested: ${d.targetMonths} months of costs</span><b>${formatCurrencyWhole(d.suggestedTarget)}</b></div>` : ""}
            <div class="reserve-to-go"><span>Still to go</span><b>${formatCurrencyWhole(d.gap)}</b></div>
            ${full}
        </div>
    </div>`;
}

function renderOpportunityCards() {
    const container = document.getElementById("advisorOpportunities");
    if (!container) return;

    const opportunities = getOpportunityCards();
    const hasGap = getRankedOpportunities()
        .some(item => item.type === "PROTECTION_GAP");

    if (!opportunities.length && !hasGap) {
        container.innerHTML = "";
        return;
    }

    container.innerHTML = `<div class="opp-list">
        ${opportunities.length ? `<div class="opp-section-head">
            <span>${tapLabel("Opportunities", "opportunities")}</span>
            <span class="opp-count">${opportunities.length}</span>
        </div>
        ${opportunities.map(renderOpportunityCard).join("")}` : ""}
        ${hasGap ? renderWaitingForReserve() : ""}
    </div>`;
}
