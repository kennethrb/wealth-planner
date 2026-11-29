// ==================== FILE: opportunityEngine.js ====================

// Enums per DATA_MODEL_REGISTRY (Opportunities entity).
// New values need registry change governance first; debt,
// windfall, protection and investment opportunities are
// planned for the Opportunity Expansion phase (ROADMAP.md).

const OpportunityType = {
    GOAL_COMPLETION: "GOAL_COMPLETION",
    CAPITAL_RELEASE: "CAPITAL_RELEASE",
    IDLE_CASH: "IDLE_CASH"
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
    action = ""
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

        action
    };
}
