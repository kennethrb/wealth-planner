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
        idleCash: 85,
        debtReduction: 85,
        protectionGap: 95,
        investmentDeployment: 85,
        windfall: 90
    },

    // Debt Reduction: card and loan interest rates aren't stored
    // yet, so interest saved uses a typical rate, shown on the card.
    debtReduction: {
        // Credit cards in the Philippines: about 3% a month.
        cardMonthlyRate: 0.03,
        // Car, housing and personal loans: about 9% a year.
        loanMonthlyRate: 0.0075
    },

    // Investment Deployment: years of growth shown on the card,
    // at the assumed return from your profile.
    investmentDeployment: {
        projectionYears: 3
    },

    // Shown first, in this order, whatever their score: filling
    // the reserve comes before anything else, and a windfall's
    // split is the plan for that money.
    leadTypes: ["PROTECTION_GAP", "WINDFALL"],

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
        // PROTECTION_GAP (bills before payday not covered: the
        // advisor's Protect Liquidity headline comes first).
        // Remove a type to let it through.
        suppressDuringProtectionGap: [
            "GOAL_COMPLETION",
            "CAPITAL_RELEASE",
            "IDLE_CASH",
            "DEBT_REDUCTION",
            "PROTECTION_GAP",
            "INVESTMENT_DEPLOYMENT",
            "WINDFALL"
        ],

        // A windfall is its own plan for the same cash, so while
        // its card is open these spare-cash cards wait.
        // When the advisor's top action (the card at the top of
        // the Advisor page) already is this opportunity, it isn't
        // shown again as its own card: one action, one set of
        // Done / Later / Skip. Keys are recommendation ids.
        coveredByHeadline: {
            PROTECT_LIQUIDITY: ["PROTECTION_GAP"],
            // "Fund <goal>" in the advisor card is the goal completion:
            // one card, not the same action twice.
            COMPLETE_GOAL: ["GOAL_COMPLETION"]
        },

        heldDuringWindfall: [
            "DEBT_REDUCTION",
            "INVESTMENT_DEPLOYMENT"
        ]
    }
};
