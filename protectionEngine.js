/**
 * ==========================================
 * Protection Engine
 * DI-027
 * Single Source of Truth
 * ==========================================
 */

const ProtectionState = {
  NO_DATA: "NO_DATA",
  ACTIVE: "ACTIVE",
  PROTECTION: "PROTECTION",
  OPTIMIZED: "OPTIMIZED",
  PAUSED: "PAUSED"
};

function getUnifiedProtectionStatus(
    accounts = [],
    recurringBills = [],
    goals = [],
    debts = []
) {

    const totalCash =
        getTotalLiquidAssets(accounts);

    const commitments =
        getCommitmentSummary();

    const tier1 =
        getTier1Protection();

    const tier2 =
        getTier2Protection(
            commitments
        );

    const tier3 =
        getTier3Protection(
            goals
        );

  const protectionRequirement =
      tier1.requiredAmount +
      tier2.requiredAmount +
      tier3.requiredAmount;

  const protectionGap =
      Math.max(0, protectionRequirement - totalCash);

  const availableCapital =
      Math.max(0, totalCash - protectionRequirement);

  let state = ProtectionState.ACTIVE;

  if (accounts.length === 0) {
      state = ProtectionState.NO_DATA;
  } else if (protectionGap > 0) {
      state = ProtectionState.PROTECTION;
  } else if (availableCapital === 0) {
      state = ProtectionState.OPTIMIZED;
  }

  const recommendation =
      getProtectionRecommendation(
          state,
          protectionGap,
          availableCapital
      );

  return {
      state,
      totalCash,
  
      requiredProtection:
          protectionRequirement,
  
      protectionGap,
  
      availableCapital,
  
      protectedObligations:
          tier1.requiredAmount,
  
      protectedBuffer:
          tier2.requiredAmount,
  
      strategicProtection:
          tier3.requiredAmount,
  
      tier1,
      tier2,
      tier3,
  
      recommendation
  };
}

function getTier1Protection() {

    const outstandingBills =
        getOutstandingCycleBills();

    const requiredAmount =
        outstandingBills.reduce(
            (sum, bill) =>
                sum +
                Number(
                    bill.defaultAmount || 0
                ),
            0
        );

    return {
        tier: "TIER_1",
        name: "Outstanding Obligations",
        requiredAmount
    };
}

function getTier2Protection(commitments)
{
  const protectedCommitments =
      commitments.protectedBills +
      commitments.protectedDebt;
  
  return {
      tier: "TIER_2",
      name: "Liquidity Protection",
      requiredAmount:
          Math.round(
              protectedCommitments *
              CONFIG.protection.payCycle.bufferReserveRatio *
              100
          ) / 100
  };
}

// Goal money that must stay untouched (Emergency, Safety and
// Committed goals). It is only held back from available cash
// when the goal's money actually sits in that cash. Money kept
// in its own protected or non-cash account is already left out
// of available cash, so reserving it again would count it twice.
function isGoalMoneyInAvailableCash(goal) {

    const accountId =
        goal.goalAccountId;

    if (!accountId) {
        return true;
    }

    const account =
        (appData.accounts || [])
            .find(item => item.accountId === accountId);

    if (!account) {
        return true;
    }

    return (
        account.netWorthType === "Asset" &&
        isLiquidAccount(account) &&
        !account.protected
    );
}

function getTier3Protection(goals = []) {

    const protectedGoals =
        goals.filter(goal =>
            [
                "EMERGENCY",
                "SAFETY",
                "COMMITTED"
            ].includes(
                String(goal.protectionRole || "")
                    .toUpperCase()
            ) &&
            getGoalLifecycleState(goal) !== "ARCHIVED"
        );

    const requiredAmount =
        protectedGoals
            .filter(isGoalMoneyInAvailableCash)
            .reduce(
                (sum, goal) =>
                    sum + getGoalCurrent(goal),
                0
            );

    return {
        tier: "TIER_3",
        name: "Strategic Protection",
        requiredAmount,
        protectedGoalCount:
            protectedGoals.length
    };

}

function getProtectionRecommendation(
    state,
    protectionGap,
    availableCapital
) {

    switch(state) {

        case "NO_DATA":
            return {
                priority: "HIGH",
                action:
                    "Create your first account"
            };

        case "PROTECTION":
            return {
                priority: "CRITICAL",
                action:
                    `Increase protected reserves by ₱${protectionGap}`
            };

        case "OPTIMIZED":
            return {
                priority: "MEDIUM",
                action:
                    "Continue executing wealth plan"
            };

        case "ACTIVE":
            return {
                priority: "HIGH",
                action:
                    `Deploy ₱${availableCapital} toward highest priority goal`
            };

        default:
            return null;
    }
}
