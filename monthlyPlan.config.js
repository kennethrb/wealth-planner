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

    // Recommendations that never become a month's plan: "Delay
    // Major Purchase" only reacts to a what-if amount typed into
    // the Purchase check, so the next recommendation is used.
    excludeRecommendationTypes: ["DEFER_PURCHASE"],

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
        COMPLETE_GOAL: [
            "Move the suggested amount into the goal",
            "Mark the goal funded once it reaches its target",
            "Redirect its monthly contribution to the next priority"
        ],
        IMPROVE_SAVINGS_RATE: [
            "Review this month's biggest expenses",
            "Set an automatic transfer to savings on payday",
            "Keep spending within Safe-To-Spend"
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
