// ==================== FILE: monthlyPlan.config.js ====================
//
// CONFIG.monthlyPlan owns Monthly Wealth Plan policy
// (CONFIGURATION_STANDARD): maximum actions, minimum priority
// threshold, plan generation rules and default planning horizon.

const MonthlyPlanConfig = {

    // Most execution steps a plan may carry.
    maxActions: 3,

    // An opportunity must be at least this priority
    // (per CONFIG.opportunity.priorityMap) to become the
    // plan's secondary action.
    minimumOpportunityPriority: "MEDIUM",

    // A plan covers one financial month.
    planningHorizonMonths: 1,

    // Plan generation rules, keyed by recommendation id
    // from getRankedRecommendations(). DEFAULT applies to any
    // recommendation without its own entry.
    executionSteps: {
        PROTECT_LIQUIDITY: [
            "Preserve available cash reserves",
            "Avoid discretionary spending",
            "Increase liquidity coverage"
        ],
        DEPLOY_CAPITAL: [
            "Allocate deployable capital",
            "Prioritize highest ROI goal"
        ],
        DEFAULT: [
            "Maintain current wealth strategy"
        ]
    },

    wealthImpactNarrative: {
        PROTECT_LIQUIDITY:
            "Prevents future cash shortfalls and protects upcoming obligations.",
        COMPLETE_GOAL:
            "Accelerates goal completion and releases future capital.",
        DEFAULT:
            "Improves long-term wealth growth."
    },

    // How each plan status reads on the dashboard. Status follows
    // step progress: none done ACTIVE, some done IN_PROGRESS,
    // all done COMPLETED.
    statusLabels: {
        DRAFT: "Draft",
        ACTIVE: "Active",
        IN_PROGRESS: "In Progress",
        COMPLETED: "Completed",
        ABANDONED: "Abandoned"
    },

    fallback: {
        primaryAction: "Maintain Stability",
        secondaryAction: "No secondary action recommended",
        risk: "Protection requirements may remain underfunded."
    }
};
