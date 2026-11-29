// ==================== FILE: recommendationRanking.js ====================

function getRankedRecommendations()
{
    const wealthState = getWealthState();

    const priorities =
        CONFIG.advisor.recommendationPriority;

    const recommendations = [];

    //
    // NO DATA YET
    //
    // Without accounts there is nothing to protect or deploy, so
    // the only useful advice is to start entering data.
    if ((appData.accounts || []).length === 0)
    {
        return [{
            id: "MAINTAIN_STABILITY",
            priority: priorities.MAINTAIN_STABILITY,
            title: "Add your first account",
            reason:
                "Add your accounts, bills and goals so the advisor can see your position.",
            state: AdvisorStates.STABLE
        }];
    }

    //
    // EVIDENCE COLLECTION
    //

    const healthEvidence =
        window.qaFinancialHealthAdvisor?.evidence || [];

    const protectionEvidence =
        window.qaBuffer?.evidence || [];

    const deploymentEvidence =
        window.qaSweep?.evidence || [];

    const purchaseEvidence =
        window.qaPurchase?.evidence || [];

    //
    // PROTECTION FIRST
    //

    // A real Protection Gap (bills due before payday, the safety
    // buffer or protected goal money not covered) comes first.
    // Below the 6-month emergency target with those covered is
    // the same priority, worded as building a reserve.
    const hasProtectionGap =
        wealthState === AdvisorStates.PROTECTION_GAP;

    const belowEmergencyTarget =
        protectionEvidence.some(
            e => e.type === "BUFFER_PRIORITY"
        );

    if (hasProtectionGap)
    {
        recommendations.push({
            id: "PROTECT_LIQUIDITY",
            priority: priorities.PROTECT_LIQUIDITY,
            title: "Increase Protection Reserve",
            reason:
                "Protection Gap detected. Available cash doesn't cover bills due before payday and protection requirements.",
            state: AdvisorStates.PROTECTION_GAP
        });
    }
    else if (belowEmergencyTarget)
    {
        recommendations.push({
            id: "PROTECT_LIQUIDITY",
            priority: priorities.PROTECT_LIQUIDITY,
            title: "Build Emergency Reserve",
            reason:
                `Bills due before payday are covered, but cash is below your ${CONFIG.protection.emergencyFundMonths}-month emergency target.`,
            state: "EMERGENCY_RESERVE"
        });
    }

    //
    // CASH FLOW
    //

    const hasSavingsGap =
        healthEvidence.some(
            e => e.type === "SAVINGS_GAP"
        );

    if (hasSavingsGap)
    {
        recommendations.push({
            id: "IMPROVE_SAVINGS_RATE",
            priority: priorities.IMPROVE_SAVINGS_RATE,
            title: "Increase Savings Rate",
            reason:
                "Current savings behavior is limiting long‑term wealth growth.",
            state: "SAVINGS_GAP"
        });
    }

    //
    // GOAL ACCELERATION
    //

    if (
        wealthState === AdvisorStates.GOAL_ACCELERATION &&
        window.qaGoalFundingOptimizer?.completable
    )
    {
        recommendations.push({
            id: "COMPLETE_GOAL",
            priority: priorities.COMPLETE_GOAL,
            title:
                window.qaGoalFundingOptimizer.priorityAction,
            reason:
                window.qaGoalFundingOptimizer.reason,
            state: AdvisorStates.GOAL_ACCELERATION
        });
    }

    //
    // CAPITAL DEPLOYMENT
    //

    const hasDeploymentCapacity =
        deploymentEvidence.some(
            e => e.type === "DEPLOYABLE_CAPITAL"
        );

    if (
        wealthState === AdvisorStates.CAPITAL_DEPLOYMENT ||
        hasDeploymentCapacity
    )
    {
        recommendations.push({
            id: "DEPLOY_CAPITAL",
            priority: priorities.DEPLOY_CAPITAL,
            title: "Deploy Available Capital",
            reason:
                "Protected capital is available for wealth acceleration.",
            state: AdvisorStates.CAPITAL_DEPLOYMENT
        });
    }

    //
    // PURCHASE RISK
    //

    const hasPurchaseRisk =
        purchaseEvidence.some(
            e => e.type === "PROTECTION_BREACH"
        );

    if (hasPurchaseRisk)
    {
        recommendations.push({
            id: "DEFER_PURCHASE",
            priority: priorities.DEFER_PURCHASE,
            title: "Delay Major Purchase",
            reason:
                "Purchase would reduce protected liquidity below required levels.",
            state: "PURCHASE_RISK"
        });
    }

    //
    // FALLBACK
    //

    if (recommendations.length === 0)
    {
        recommendations.push({
            id: "MAINTAIN_STABILITY",
            priority: priorities.MAINTAIN_STABILITY,
            title: "Maintain Stability",
            reason:
                "No critical action detected.",
            state: AdvisorStates.STABLE
        });
    }

    return recommendations.sort(
        (a, b) => b.priority - a.priority
    );
}
