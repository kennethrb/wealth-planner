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

    // Advisor Memory effectiveness bands (success rate %).
    memoryEffectiveness: {
        high: 80,
        medium: 60
    }
};
