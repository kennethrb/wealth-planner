// ==================== FILE: opportunityEngine.js ====================

// Enums per DATA_MODEL_REGISTRY (Opportunities entity).
// DEBT_REDUCTION, PROTECTION_GAP, INVESTMENT_DEPLOYMENT and
// WINDFALL were added in the Opportunity Expansion phase
// (ROADMAP.md, 2026-11-30); the registry doc needs them too.

const OpportunityType = {
    GOAL_COMPLETION: "GOAL_COMPLETION",
    CAPITAL_RELEASE: "CAPITAL_RELEASE",
    IDLE_CASH: "IDLE_CASH",
    DEBT_REDUCTION: "DEBT_REDUCTION",
    PROTECTION_GAP: "PROTECTION_GAP",
    INVESTMENT_DEPLOYMENT: "INVESTMENT_DEPLOYMENT",
    WINDFALL: "WINDFALL"
};

const OpportunityPriority = {
    HIGH: "HIGH",
    MEDIUM: "MEDIUM",
    LOW: "LOW"
};

function createOpportunity({
    type,
    title,
    description,
    wealthImpact = 0,
    priority = OpportunityPriority.MEDIUM,
    confidence = 50,
    action = "",
    // Optional, for the card: [{ label, value, tone }] figures,
    // a one-line footnote, and type-specific numbers (split rows,
    // reserve progress) that tests and the card read.
    facts = [],
    note = "",
    details = null
}) {
    return {
        id: `OPP_${Date.now()}_${Math.random()
            .toString(36)
            .substring(2, 8)}`,

        createdAt: new Date().toISOString(),

        type,
        title,
        description,

        wealthImpact,
        priority,
        confidence,

        action,

        facts,
        note,
        details
    };
}
