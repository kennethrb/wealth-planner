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

// Bills due before payday that everyday cash has to cover. A bill
// paid from a protected account (money set aside for it, such as a
// loan-payment account) is covered by that account first, since
// its money is already left out of available cash. Only the part
// it can't cover falls on everyday cash.
function getTier1Protection() {

    const outstandingBills =
        getOutstandingCycleBills();

    // Bill watch (billWatch.js): a bill that changes is protected
    // at the higher of its 3-month average and last month, never
    // less than the amount typed.
    const billAmount = bill =>
        typeof getProtectedBillAmount === "function"
            ? getProtectedBillAmount(bill)
            : Number(bill.defaultAmount || 0);

    const totalDue =
        outstandingBills.reduce(
            (sum, bill) =>
                sum +
                billAmount(bill),
            0
        );

    const dueBySetAsideAccount = {};

    outstandingBills.forEach(bill => {

        const account =
            (appData.accounts || [])
                .find(item => item.accountId === bill.accountId);

        if (
            account &&
            account.protected &&
            account.netWorthType === "Asset" &&
            isLiquidAccount(account)
        ) {
            dueBySetAsideAccount[account.accountId] =
                (dueBySetAsideAccount[account.accountId] || 0) +
                billAmount(bill);
        }
    });

    const coveredBySetAside =
        Object.entries(dueBySetAsideAccount)
            .reduce((sum, [accountId, due]) => {

                const account =
                    appData.accounts.find(item => item.accountId === accountId);

                const available =
                    Math.max(
                        0,
                        Number(account.currentBalance ?? account.balance ?? 0) -
                        Number(account.minimumBalance ?? 0)
                    );

                return sum + Math.min(due, available);

            }, 0);

    return {
        tier: "TIER_1",
        name: "Outstanding Obligations",
        totalDue,
        coveredBySetAside,
        requiredAmount:
            Math.max(0, totalDue - coveredBySetAside)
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
