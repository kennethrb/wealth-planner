// ==================== FILE: opportunity.config.js ====================

const OpportunityConfig = {

    scoring: {
        wealthImpact: 0.35,
        confidence: 0.15,
        priority: 0.15,
        protectionAlignment: 0.20,
        goalAcceleration: 0.15
    },

    thresholds: {
        minimumOpportunityImpact: 1000,

        idleCashThreshold: 50000,

        opportunityRichThreshold: 100000
    },

    confidence: {
        goalCompletion: 90,
        capitalRelease: 95,
        idleCash: 85
    },

    // Opportunity Priority enum per DATA_MODEL_REGISTRY:
    // HIGH / MEDIUM / LOW.
    priorityMap: {
        HIGH: 75,
        MEDIUM: 50,
        LOW: 25
    },

    // Component scores used by getOpportunityScore().
    alignmentScores: {
        protectionAligned: 100,
        protectionMisaligned: 0,
        goalAcceleration: 100,
        noGoalAcceleration: 0
    },

    visibility: {
        // AI-016: types held back while Wealth State is
        // PROTECTION_GAP. Remove a type to let it through.
        suppressDuringProtectionGap: [
            "GOAL_COMPLETION",
            "CAPITAL_RELEASE",
            "IDLE_CASH"
        ]
    }
};
