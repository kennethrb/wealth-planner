// ==================== FILE: advisor.config.js ====================
//
// CONFIG.advisor owns advisor policy: health thresholds, how
// candidate actions are scored against each other, and how much
// confidence each kind of evidence carries.
// Engines read these values; they must not redefine them (AI-011).

const AdvisorConfig = {

    financialHealth: {
        savingsTargetRate: 20,
        maxDebtRate: 30
    },

    inflation: {
        warning: 5,
        critical: 10
    },

    // Ranking of advisor recommendations (recommendationRanking.js).
    // Higher wins. Protection comes first (Protect > Allocate > Grow).
    recommendationPriority: {
        PROTECT_LIQUIDITY: 1000,
        DEFER_PURCHASE: 900,
        COMPLETE_GOAL: 800,
        IMPROVE_SAVINGS_RATE: 700,
        DEPLOY_CAPITAL: 600,
        MAINTAIN_STABILITY: 1
    },

    // DI-011 Smart Priority Engine (getRecommendationScores).
    // Each category scores base + min(amount / divisor, cap).
    priorityScoring: {
        emergencyFund: {
            base: 50,
            gapDivisor: 10000,
            gapCap: 30
        },
        goalCompletion: {
            base: 100
        },
        investments: {
            base: 40,
            benefitDivisor: 100000,
            benefitCap: 20
        },
        debtReduction: {
            base: 25,
            sweepDivisor: 5000,
            sweepCap: 40
        },
        // Coverage below minimum always wins.
        cashFlowProtection: {
            overrideScore: 999
        }
    },

    // Recommendation confidence (getRecommendationEvidence /
    // getRecommendationConfidence / getConfidenceReason).
    confidence: {
        bands: {
            high: 90,
            medium: 70
        },
        noEvidenceBaseline: 50,
        severityBonus: {
            HIGH: 10,
            MEDIUM: 5,
            LOW: 2
        },
        conflictPenalty: 2,
        min: 0,
        max: 100
    },

    // Confidence attached to each evidence type the engines emit.
    evidenceConfidence: {
        BUFFER_PRIORITY: 98,
        DEPLOYMENT_CAPACITY: 95,
        WEALTH_GROWING: 95,
        GROWTH_STALLED: 95,
        SAVINGS_GAP: 95,
        DEBT_PRESSURE: 95,
        SURPLUS_AVAILABLE: 100,
        ACCOUNT_FUNDING_DEFICIT: 95,
        IDLE_CAPITAL: 90,
        BUFFER_REDUCTION: 95,
        DEPLOYABLE_CAPITAL: 95,
        GROWTH_OPPORTUNITY: 90,
        SAFE_SPEND_EXCEEDED: 90,
        PROTECTION_BREACH: 98
    },

    // Purchase Evaluator (DI-006) confidence per outcome.
    purchaseConfidence: {
        PURCHASE_SAFE: 95,
        PURCHASE_STRETCH: 90,
        PURCHASE_RISK: 98
    },

    // Rule-based Ask Advisor responses, by intent.
    responseConfidence: {
        opportunity: 90,
        goal: 85,
        investment: 85,
        safeToSpend: 95,
        purchase: 80
    },

    // Advisor performance bands: % of measured, acted-on
    // recommendations whose outcome metric improved.
    memoryEffectiveness: {
        high: 80,
        medium: 60
    },

    // Advisor Memory policy (advisorMemory.js): which
    // recommendations are saved, how often they repeat, and how
    // their real outcome is measured after you act on them.
    memory: {

        // Every ranked recommendation is saved except these:
        // the "nothing to do" fallback has no outcome to measure,
        // and "Delay Major Purchase" only reacts to a what-if
        // amount typed into the Purchase check.
        skipRecommendationTypes: ["MAINTAIN_STABILITY", "DEFER_PURCHASE"],

        // A recommendation type is saved again only once it is no
        // longer pending and its last save is at least this old.
        repeatAfterDays: 30,

        // Days after you mark a recommendation Completed, Deferred
        // or Ignored before its outcome is measured and locked in.
        measurementWindowDays: 30,

        // A metric change this small (either way) counts as
        // "no change" rather than improved or worsened.
        noChangeTolerance: 1000,

        // Fewest measured, acted-on recommendations before an
        // advisor performance level is shown.
        minimumMeasuredForPerformance: 3,

        // Ticking every step of a month's plan marks the matching
        // pending recommendation as Completed.
        completeFromMonthlyPlan: true,

        // Most open recommendations listed on the advisor card.
        maxOpenShown: 5,

        // The wealth metric that shows whether each kind of
        // recommendation worked. Keys are recommendation ids from
        // getRankedRecommendations(); DEFAULT covers the rest.
        outcomeMetricByType: {
            PROTECT_LIQUIDITY: "protectionGap",
            IMPROVE_SAVINGS_RATE: "netWorth",
            COMPLETE_GOAL: "goalSavings",
            DEPLOY_CAPITAL: "investedAssets",
            DEFER_PURCHASE: "liquidCash",
            OPP_GOAL_COMPLETION: "goalSavings",
            OPP_CAPITAL_RELEASE: "investedAssets",
            OPP_IDLE_CASH: "investedAssets",
            OPP_DEBT_REDUCTION: "totalDebt",
            OPP_PROTECTION_GAP: "protectionGap",
            OPP_INVESTMENT_DEPLOYMENT: "investedAssets",
            OPP_WINDFALL: "netWorth",
            DEFAULT: "netWorth"
        },

        // Metrics captured in each snapshot. betterWhen says which
        // direction counts as an improvement.
        metrics: {
            netWorth: {
                label: "Net worth",
                betterWhen: "HIGHER"
            },
            liquidCash: {
                label: "Available cash",
                betterWhen: "HIGHER"
            },
            protectionGap: {
                label: "Protection gap",
                betterWhen: "LOWER"
            },
            goalSavings: {
                label: "Goal savings",
                betterWhen: "HIGHER"
            },
            investedAssets: {
                label: "Investments",
                betterWhen: "HIGHER"
            },
            totalDebt: {
                label: "Debt",
                betterWhen: "LOWER"
            }
        }
    }
};
