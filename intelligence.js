/**
 * Wealth Planner Intelligence Engine
 */

function getCommitmentSummary() {
    const activeBills = (appData.recurringBills || []).filter(bill => bill.active !== false);
    const protectedBills = activeBills.filter(bill => bill.commitmentType === "BILL").reduce(
        (sum, bill) => sum + Number(bill.defaultAmount || 0), 0);
    // A set-up debt counts at what a month of it really costs
    // (a card's statement by plan, a loan's payment); a one-time
    // debt is not monthly and adds nothing (debts.js).
    const protectedDebt = activeBills.filter(bill => bill.commitmentType === "DEBT").reduce(
        (sum, bill) => sum + (typeof getDebtMonthlyAmount === "function"
            ? Number(getDebtMonthlyAmount(bill) || 0)
            : Number(bill.defaultAmount || 0)), 0);
    const cashRequirements = activeBills.filter(bill => bill.commitmentType === "CASH_REQUIREMENT").reduce(
        (sum, bill) => sum + Number(bill.defaultAmount || 0), 0);
    const lifestyleCommitments = activeBills.filter(bill => bill.commitmentType === "LIFESTYLE").reduce(
        (sum, bill) => sum + Number(bill.defaultAmount || 0), 0);
    const goalFunding = (appData.goals || []).filter(goal => {
    
        const current =
            Number(goal.current || 0);
    
        const target =
            Number(goal.target || 0);
    
        const goalMode =
            String(
                goal.goalMode || "VIRTUAL"
            ).toUpperCase();
    
        return (
            current < target &&
            goalMode === "PROTECTED" &&
            // A payoff goal is paid by its debt's bill, which is
            // already counted above.
            !(typeof isPaidByDebtBill === "function" && isPaidByDebtBill(goal))
        );
    }).reduce(
        (sum, goal) => sum + Number(goal.monthlyContribution || 0), 0);
    // What a month of living costs: bills, debts, cash needs and
    // lifestyle. Goal contributions are savings, not costs, so the
    // emergency reserve leaves them out (fix 6).
    const monthlyCosts = protectedBills + protectedDebt + cashRequirements + lifestyleCommitments;
    const totalCommitments = monthlyCosts + goalFunding;
    const availableCash = getTotalLiquidAssets(appData.accounts || []);
    const availableCapital = Math.max(0, availableCash - protectedBills - protectedDebt - goalFunding);
    return {
        protectedBills,
        protectedDebt,
        cashRequirements,
        lifestyleCommitments,
        goalFunding,
        monthlyCosts,
        totalCommitments,
        availableCash,
        availableCapital
    };
}

function getWealthFlowSummary() {
    const transactions = appData.transactions || [];
    const currentYear = getViewYear();
    const currentMonth = getViewMonth();
    let income = 0;
    let expense = 0;
    let debt = 0;
    transactions.forEach(tx => {
        const txDate = new Date(tx.Date || tx.date);
        if (txDate.getFullYear() !== currentYear) return;
        const txMonth = txDate.toLocaleString("en-US", {
            month: "short"
        });
        if (txMonth !== currentMonth) return;
        const amount = Number(tx.Amount || tx.amount || 0);
        const type = String(tx["Budget Type"] || tx.budgetType || "");
        if (type === "Income") income += amount;
        if (type === "Expense") expense += amount;
        if (type === "Debt") debt += amount;
    });
        const goalFunding = (appData.goals || []).filter(goal => {
        
            const current =
                Number(goal.current || 0);
        
            const target =
                Number(goal.target || 0);
        
            const goalMode =
                String(
                    goal.goalMode || "VIRTUAL"
                ).toUpperCase();
        
            return (
                current < target &&
                goalMode === "PROTECTED"
            );
        }).reduce((sum, goal) => sum + Number(goal.monthlyContribution || 0), 0);
    // One formula everywhere (fix 4): what you kept after spending
    // and debt payments. Money moved to goals is still yours, so it
    // is part of the surplus, not taken from it.
    const monthlySurplus = income - expense - debt;
    return {
        income,
        expense,
        debt,
        goalFunding,
        monthlySurplus
    };
}

// Income, spending and debt payments for one calendar month.
function getMonthFlow(year, monthIndex) {
    let income = 0;
    let expense = 0;
    let debt = 0;
    (appData.transactions || []).forEach(tx => {
        const date = new Date(tx.Date || tx.date);
        if (date.getFullYear() !== year || date.getMonth() !== monthIndex) return;
        const amount = Number(tx.Amount || tx.amount || 0);
        const type = String(tx["Budget Type"] || tx.budgetType || "");
        if (type === "Income") income += amount;
        if (type === "Expense") expense += amount;
        if (type === "Debt") debt += amount;
    });
    return { income, expense, debt };
}

// A steady month for the health check (fix 4). Early in a month
// only part of it has happened (often no salary yet), which made
// the savings rate swing. So the health check reads the average
// of the last 3 full months that had income, or the last full
// month, and only falls back to this month when there is no
// earlier month at all.
function getSteadyFlowSummary() {
    const today = new Date();
    const months = [];
    for (let back = 1; back <= 3; back++) {
        const date = new Date(today.getFullYear(), today.getMonth() - back, 1);
        const flow = getMonthFlow(date.getFullYear(), date.getMonth());
        if (flow.income > 0) months.push({ ...flow, date });
    }
    if (!months.length) {
        return { ...getWealthFlowSummary(), basis: "THIS_MONTH", months: 0 };
    }
    const avg = key => roundMoney(months.reduce((s, m) => s + m[key], 0) / months.length);
    const income = avg("income");
    const expense = avg("expense");
    const debt = avg("debt");
    return {
        income,
        expense,
        debt,
        goalFunding: 0,
        monthlySurplus: roundMoney(income - expense - debt),
        basis: months.length > 1 ? "AVERAGE" : "LAST_MONTH",
        months: months.length
    };
}

// What you owe now, and what you paid on debts this calendar
// month: the health check shows both, so "debt" isn't only the
// payments (fix 4).
function getDebtPicture() {
    const today = new Date();
    return {
        owed: roundMoney(typeof getTotalDebt === "function" ? getTotalDebt() : 0),
        paidThisMonth: roundMoney(getMonthFlow(today.getFullYear(), today.getMonth()).debt)
    };
}

// Active Emergency goals (the reserve you are building).
function getEmergencyGoals() {
    return (appData.goals || []).filter(goal =>
        String(goal.protectionRole || "").toUpperCase() === "EMERGENCY" &&
        getGoalLifecycleState(goal) !== "ARCHIVED" &&
        Number(goal.target || 0) > 0
    );
}

// The emergency target: months of costs (6 by default), the same
// figure everywhere. An Emergency goal's money counts toward it;
// its own target is used only while there are no costs to count.
function getEmergencyTarget(monthlyCosts = getCommitmentSummary().monthlyCosts) {
    const goals = getEmergencyGoals();
    const suggested = roundMoney(monthlyCosts * CONFIG.protection.emergencyFundMonths);
    const goalTarget = roundMoney(goals.reduce((s, g) => s + Number(g.target || 0), 0));
    const saved = roundMoney(goals.reduce((s, g) => s + Math.max(0, getGoalCurrent(g)), 0));
    const useGoal = suggested <= 0 && goalTarget > 0;
    return {
        fromGoal: useGoal,
        goals,
        target: useGoal ? goalTarget : suggested,
        goalTarget,
        saved,
        suggested
    };
}

// Protected reserve accounts that no Emergency goal is linked to
// (their money counts toward the reserve on its own).
function getUnlinkedReserve(emergencyGoals = []) {
    const linked = new Set(emergencyGoals
        .map(g => (getGoalLinkedAccount(g) || {}).accountId)
        .filter(Boolean));
    return (appData.accounts || [])
        .filter(account =>
            account.netWorthType === "Asset" &&
            isLiquidAccount(account) &&
            account.protected &&
            !linked.has(account.accountId) &&
            (typeof countsTowardReserve !== "function" || countsTowardReserve(account))
        )
        .reduce((sum, account) => sum + Math.max(
            0,
            Number(account.currentBalance ?? account.balance ?? 0) -
            Number(account.minimumBalance ?? 0)
        ), 0);
}

//Create Capital Position Engine
function getCapitalPosition() {

    const protection =
        getUnifiedProtectionStatus(
            appData.accounts,
            appData.recurringBills,
            appData.goals,
            []
        );

    const commitments =
        getCommitmentSummary();

    // A month of costs (bills, debts, cash needs, lifestyle).
    // Goal contributions are left out: they are savings.
    const monthlyObligations =
        commitments.monthlyCosts;

    const emergency =
        getEmergencyTarget(monthlyObligations);

    // The emergency target is months of costs (getEmergencyTarget).
    const bufferTarget =
        emergency.target;

    // Money in protected cash accounts (an emergency fund kept
    // apart) can't be spent or invested, but it does count toward
    // the safety cushion. An account set aside for something else
    // (loan payments) is still protected but is not the cushion.
    const protectedReserve =
        (appData.accounts || [])
            .filter(account =>
                account.netWorthType === "Asset" &&
                isLiquidAccount(account) &&
                account.protected &&
                (typeof countsTowardReserve !== "function" || countsTowardReserve(account))
            )
            .reduce(
                (sum, account) =>
                    sum + Math.max(
                        0,
                        Number(account.currentBalance ?? account.balance ?? 0) -
                        Number(account.minimumBalance ?? 0)
                    ),
                0
            );

    // What is saved toward it: the Emergency goals' money (wherever
    // it sits) plus protected reserve accounts no Emergency goal
    // already counts. Everyday cash is spending money, so it never
    // counts as saved.
    const reserveTotal =
        roundMoney(emergency.saved + getUnlinkedReserve(emergency.goals));

    const bufferShortfall =
        roundMoney(
            Math.max(
                0,
                bufferTarget - reserveTotal
            )
        );

    // Spare cash: the ONE figure every card uses for money that
    // can go to goals, investments or debt (Payday Plan, Cash Flow
    // Command Center, Wealth Sweep, Action Plan, advisor tile).
    // It is everyday cash after everything that must stay put:
    //   - bills due before payday (not covered by a set-aside account)
    //   - protected goal money sitting in everyday cash
    //   - the larger of the pay-cycle safety buffer and the part of
    //     the 6-month reserve that protected accounts don't hold yet
    // Emergency-goal money in everyday cash already counts toward
    // the reserve, so it isn't held back twice. Spare cash is never
    // more than Safe-To-Spend, which leaves out the 6-month reserve.
    const billsBeforePayday =
        protection.protectedObligations;

    const safetyBuffer =
        protection.protectedBuffer;

    const protectedGoalMoney =
        protection.strategicProtection;

    // The same gap the reserve card shows (one figure).
    const reserveStillNeeded =
        bufferShortfall;

    const nextPayShortfall =
        protection.nextPayShortfall || 0;

    const heldBack =
        billsBeforePayday +
        protectedGoalMoney +
        nextPayShortfall +
        Math.max(safetyBuffer, reserveStillNeeded);

    const excessCash =
        roundMoney(
            Math.max(0, protection.totalCash - heldBack)
        );

    return {

        availableCash:
            protection.totalCash,

        monthlyObligations,

        bufferTarget,

        targetFromGoal:
            emergency.fromGoal,

        suggestedTarget:
            emergency.suggested,

        emergencyGoalTarget:
            emergency.goalTarget,

        protectedReserve,

        reserveTotal,

        bufferShortfall,

        billsBeforePayday,

        safetyBuffer,

        protectedGoalMoney,

        nextPayShortfall,

        reserveStillNeeded,

        heldBack,

        excessCash,

        commitmentDriven: true,

        protectionDriven: false

    };

}

function getOpportunityCapital() {
    const availableCash = getTotalLiquidAssets(appData.accounts || []);
    const commitments =
        getCommitmentSummary();
    
    // Months of costs that cash covers. Goal savings are not
    // costs (fix 6), so they are left out here too.
    const protectedRecurringBills =
        commitments.monthlyCosts;
    const remainingBills = getOutstandingCycleBills().reduce(
        (sum, bill) => sum + Number(bill.defaultAmount || 0), 0);
    // Months of commitments that cash covers. With no
    // commitments yet, any cash counts as unlimited coverage.
    const coverage =
        protectedRecurringBills > 0
            ? availableCash / protectedRecurringBills
            : availableCash > 0
                ? CONFIG.cashFlowDomain.cashFlow.unlimitedCoverage
                : 0;
    const capitalPosition =
        getCapitalPosition();
    
    const surplus =
        capitalPosition.excessCash;
    
    // No extra haircut: the reserve, buffer and bills are already
    // held back, so the deployable amount IS spare cash.
    const opportunity =
        surplus;
    return {
        availableCash,
        remainingBills,
    
        protectedRecurringBills,
    
        // backwards compatibility
        totalRecurringBills:
            protectedRecurringBills,
    
        coverage,
        surplus,
        opportunity
    };
}


// True when cash doesn't cover the Protection Layer: bills due
// before payday, the safety buffer and protected goal money.
// This, not "months of commitments in cash", is what decides a
// shortfall, Protection Mode and spending holds (one rule).
function hasRealProtectionGap() {
    return getUnifiedProtectionStatus(
        appData.accounts,
        appData.recurringBills,
        appData.goals,
        []
    ).protectionGap > 0;
}

// Total owed across liability accounts (credit cards, loans).
function getTotalDebt() {
    return (appData.accounts || [])
        .filter(account => account.netWorthType === "Liability")
        .reduce(
            (sum, account) =>
                sum + Math.max(
                    0,
                    Number(account.currentBalance ?? account.balance ?? 0)
                ),
            0
        );
}

function hasDebt() {
    return getTotalDebt() > 0;
}

// Spare cash and where it goes, in one place. Every card that
// shows spare cash or splits it reads this, so the numbers agree.
function getSpareCash() {
    const position = getCapitalPosition();
    return {
        amount: position.excessCash,
        everydayCash: position.availableCash,
        billsBeforePayday: position.billsBeforePayday,
        safetyBuffer: position.safetyBuffer,
        protectedGoalMoney: position.protectedGoalMoney,
        reserveStillNeeded: position.reserveStillNeeded,
        heldBack: position.heldBack,
        reserveTargetMet: position.bufferShortfall === 0,
        split: getSpareCashSplit(position.excessCash)
    };
}

// Goals that still need money.
function hasGoalsToFund() {
    return (appData.goals || []).some(goal =>
        getGoalLifecycleState(goal) === "ACTIVE" &&
        getGoalCurrent(goal) < Number(goal.target || 0)
    );
}

// Splits spare cash by CONFIG.capitalAllocationDomain.spareCashSplit.
// A share with nowhere to go (no debt, no goal to fund) moves to
// investments. Pesos are rounded to the centavo and investments
// takes the remainder, so the parts always add up to the total.
function getSpareCashSplit(amount) {
    const base = Math.max(0, Number(amount || 0));
    const weights = { ...CONFIG.capitalAllocationDomain.spareCashSplit };
    if (!hasDebt()) {
        weights.investments += weights.debtReduction;
        weights.debtReduction = 0;
    }
    if (!hasGoalsToFund()) {
        weights.investments += weights.goals;
        weights.goals = 0;
    }
    const goals = roundMoney(base * weights.goals);
    const debtReduction = roundMoney(base * weights.debtReduction);
    const investments = roundMoney(base - goals - debtReduction);
    return { total: roundMoney(base), goals, debtReduction, investments, weights };
}

// These are shares of spare cash, not single payments: the debt
// share can be more than one card's balance (the Debt Reduction
// card pays that card off, the rest goes to the next debt). Say
// so, so the two figures don't look like they disagree.
function renderSpareCashShareNote(split) {
    const w = split.weights || {};
    const pct = value => `${Math.round(Number(value || 0) * 100)}%`;
    return `<div class="opp-note">${icon("info", "ico-sm")}<span>Shares of your spare cash from your money profile: goals ${pct(w.goals)}, debt ${pct(w.debtReduction)}, investing ${pct(w.investments)}. Each opportunity card shows the exact amount for one goal or debt.</span></div>`;
}

// The split rows, rendered the same way on every card.
function renderSpareCashSplit(split, options = {}) {
    const rows = [
        { iconName: "target", label: "Fund Goals", amount: split.goals },
        { iconName: "credit-card", label: "Reduce Debt", amount: split.debtReduction },
        { iconName: "trending-up", label: "Invest", amount: split.investments }
    ];
    const heading = options.heading === false
        ? ""
        : `<h3>${icon("coins")} Where Spare Cash Goes</h3>`;
    return `
        <div class="spare-cash-split">
            ${heading}
            ${rows.map((row, index) => `
            <div class="metric-row">
                <span>${icon(row.iconName)} ${options.numbered ? `${index + 1}. ` : ""}${row.label}</span>
                <strong>${formatCurrencyWhole(row.amount)}</strong>
            </div>`).join("")}
            <div class="metric-row">
                <span>Spare Cash</span>
                <strong>${formatCurrencyWhole(split.total)}</strong>
            </div>
            ${renderSpareCashShareNote(split)}
        </div>
    `;
}

function getCapitalAllocationPlan() {
    const spare = getSpareCash();
    return {
        opportunity: spare.amount,
        // Spare cash only exists once the 6-month reserve is met,
        // so none of it is sent to the emergency fund.
        emergencyAllocation: 0,
        debtAllocation: spare.split.debtReduction,
        goalAllocation: spare.split.goals,
        investmentAllocation: spare.split.investments
    };
}

/**
 * ============================================================
 * DI-011 CAPITAL RECOMMENDATION ENGINE
 * ============================================================
 *
 * PURPOSE
 * Generate all available capital deployment opportunities.
 *
 * This engine does NOT determine priority.
 *
 * Priority selection is handled by:
 *
 * getCapitalAllocationPriority()
 *
 * Output:
 * Available Wealth Opportunities
 *
 * Future Consumer:
 * - DI-011 Smart Priority Rules
 * - DI-015 Wealth Advisor Copilot
 *
 * ============================================================
 */
function getCapitalAllocationRecommendation() {
    const plan = getCapitalAllocationPlan();
    const recommendations = [];
    const emergencyStatus = getEmergencyFundGap();
    if (!emergencyStatus.fullyFunded && plan.emergencyAllocation > 0) {
        recommendations.push({
            eligible: true,
            category: "Emergency Fund",
            amount: Number(plan.emergencyAllocation.toFixed(2)),
            action: `Allocate ${formatCurrency(plan.emergencyAllocation)} to Emergency Fund`
        });
    }
    if (plan.debtAllocation > 0) {
        recommendations.push({
            eligible: true,
            category: "Debt Reduction",
            amount: Number(plan.debtAllocation.toFixed(2)),
            action: `Pay ${formatCurrency(plan.debtAllocation)} toward debt`
        });
    }
    if (plan.goalAllocation > 0) {
        recommendations.push({
            eligible: true,
            category: "Goals",
            amount: Number(plan.goalAllocation.toFixed(2)),
            action: `Fund goals with ${formatCurrency(plan.goalAllocation)}`
        });
    }
    if (plan.investmentAllocation > 0) {
        recommendations.push({
            eligible: true,
            category: "Investments",
            amount: Number(plan.investmentAllocation.toFixed(2)),
            action: `Invest ${formatCurrency(plan.investmentAllocation)}`
        });
    }

    return recommendations;
}

function getRecommendationScores() {
    const scores = [];
    const cashFlow = getOpportunityCapital();
    const emergency = getEmergencyFundGap();
    const goal = window.qaGoalFundingOptimizer;
    const sweep = window.qaSweep;
    //
    // Emergency Fund
    //
    const scoring = CONFIG.advisor.priorityScoring;
    let emergencyScore = 0;
    if (!emergency.fullyFunded) {
        emergencyScore += scoring.emergencyFund.base;
        emergencyScore += Math.min(
            emergency.gap / scoring.emergencyFund.gapDivisor,
            scoring.emergencyFund.gapCap
        );
    }
    scores.push({
        category: "Emergency Fund",
        score: emergencyScore,
        action: "Increase emergency fund reserves"
    });
    //
    // Goal Completion
    //
    let goalScore = 0;
    if (
        goal &&
        goal.completable &&
        cashFlow.coverage >= CONFIG.cashFlowDomain.cashFlow.healthyCoverage
    ) {
    
        goalScore += scoring.goalCompletion.base;
    
    }
    scores.push({
        category: "Goal Completion",
        score: goalScore,
        action: goal?.priorityAction
    });
    //
    // Investment Growth
    //
    let investScore = 0;
    if (sweep && sweep.total3YrBenefit > 0) {
        investScore += scoring.investments.base;
        investScore += Math.min(
            sweep.total3YrBenefit / scoring.investments.benefitDivisor,
            scoring.investments.benefitCap
        );
    }
    scores.push({
        category: "Investments",
        score: investScore,
        action: "Deploy available capital into growth assets"
    });
    //
    // Debt Reduction
    //
    let debtScore = 0;
    if (sweep && sweep.debtSweep > 0) {
        debtScore += scoring.debtReduction.base;
        debtScore += Math.min(
            sweep.debtSweep / scoring.debtReduction.sweepDivisor,
            scoring.debtReduction.sweepCap
        );
    }
    scores.push({
        category: "Debt Reduction",
        score: debtScore,
        action: `Apply ${formatCurrency(
                sweep?.debtSweep || 0
            )} toward debt`
    });

    let cashFlowScore = 0;
    if (cashFlow.coverage < CONFIG.cashFlowDomain.cashFlow.minimumCoverage) {
        cashFlowScore = scoring.cashFlowProtection.overrideScore;
    }
    scores.push({
        category: "Cash Flow Protection",
        score: cashFlowScore,
        action: "Protect liquidity"
    });
    
    scores.sort(
        (a, b) => b.score - a.score);
    return scores;
}

/**
 * ============================================================
 * DI-011 SMART PRIORITY ENGINE
 * ============================================================
 *
 * PURPOSE
 * Determine the highest-priority wealth action
 * based on the user's current financial position.
 * ============================================================
 */
function getCapitalAllocationPriority() {
    const scores = getRecommendationScores();
    const winner = scores[0];
    return {
        priority: 1,
        category: winner.category,
        action: winner.action,
        priorityScore: winner.score
    };
}

/**
 * ============================================================
 * TOP WEALTH ACTION
 * ============================================================
 *
 * PURPOSE
 * Returns the highest priority wealth action available.
 *
 * Future Consumer:
 * DI-015 Wealth Advisor Copilot
 *
 * ============================================================
 */
function getTopWealthAction() {
    return getCapitalAllocationPriority();
}


/**
 * =========================================================
 * DI-028 Released Capital Engine
 * =========================================================
 */
function getReleasedGoalCapital() {
    const graduation = getGraduatedGoals();
    return {
        sourceType: "GOAL",
        totalReleasedCapital: graduation.releasedMonthlyContribution,
        sources: graduation.goals.map(goal => ({
            type: "GOAL",
            name: goal.goal,
            amount: Number(goal.monthlyContribution || 0)
        }))
    };
}

function getReleasedCapitalSummary() {
    const goalCapital = getReleasedGoalCapital();
    const totalReleasedCapital = goalCapital.totalReleasedCapital;
    const annualImpact =
        totalReleasedCapital * 12;
    
    const tenYearImpact =
        totalReleasedCapital * 12 * 10;
    
    const emergency =
        getEmergencyFundGap();
    
    const allocation =
        getCapitalAllocationPlan();
    
    let destination =
        "Wealth Priority";
    
    let recommendation =
        "Redirect released capital to highest priority wealth objective";

    
    if (!emergency.fullyFunded) {
    
        destination =
            "Emergency Fund";
    
        recommendation =
            "Strengthen Emergency Reserve";
    }
    return {
        state:
            totalReleasedCapital > 0
                ? "ACTIVE"
                : "NO_DATA",
    
        totalReleasedCapital,
    
        annualImpact,
    
        tenYearImpact,
    
        recommendation,
        destination,
        allocation,
    
        sources:
            goalCapital.sources
    };
}

function loadReleasedCapitalCard() {
    const data = getReleasedCapitalSummary();
    const container = document.getElementById("releasedCapital");
    if (!container) return;
    if (data.state === "NO_DATA") {
        container.innerHTML = "";
        return;
    }
    container.innerHTML = `
    <div class="card">
    
        <h2>${icon("recycle")} Released Capital</h2>
    
        <div class="advisor-action priority">
            <div class="action-title action-label">
                PRIMARY DECISION
            </div>
        
            <p>
                Capital has been released and is available for redeployment.
            </p>
        </div>
        
        <div class="advisor-action">
            <div class="action-title action-label">
                ${icon("pin")} WHY NOW
            </div>
        
            <p>
                One or more completed or inactive funding commitments have released deployable capital.
            </p>
        </div>
        
        <div class="advisor-action success">
            <div class="action-title action-label">
                ${icon("trending-up")} WEALTH IMPACT
            </div>
        
            <p>
                Released capital can now be redirected toward higher-priority goals,
                investments, debt reduction, or wealth-building opportunities.
            </p>
        </div>
        
        <div class="advisor-action warning">
            <div class="action-title action-label">
                ${icon("triangle-alert")} RISK
            </div>
        
            <p>
                Idle released capital may reduce long-term wealth acceleration.
            </p>
        </div>

        <div class="metric-row">
            <span>
                Destination
            </span>
        
            <strong>
                ${data.destination}
            </strong>
        </div>
    
    </div>
    `;
}

// The evidence engines only need to rerun when the data or the
// month being viewed changes. loadData() replaces every list, so
// comparing the lists themselves tells whether anything changed.
// (Without this, one dashboard load reran them about 20 times.)
let advisorEvidenceKey = null;

function getAdvisorEvidenceKey() {
    return [
        appData.accounts,
        appData.transactions,
        appData.goals,
        appData.recurringBills,
        getViewMonth(),
        getViewYear(),
        // applyProfileToConfig (profile.js) puts in a new split
        // object every time a profile is saved, loaded or
        // removed, so the advice is worked out again with it.
        CONFIG.capitalAllocationDomain.spareCashSplit
    ];
}

function isAdvisorEvidenceStale() {
    const key = getAdvisorEvidenceKey();
    return (
        !advisorEvidenceKey ||
        !window.qaBuffer ||
        !window.qaFinancialHealthAdvisor ||
        !window.qaSweep ||
        key.some((part, index) => part !== advisorEvidenceKey[index])
    );
}

function markAdvisorEvidenceFresh() {
    advisorEvidenceKey = getAdvisorEvidenceKey();
}

function getPrimaryRecommendation()
{
    /*
    Refresh the evidence engines from the current data before
    ranking, every time. Reusing whatever an earlier refresh left
    behind made the advisor answer from old numbers after a
    change. (These run synchronously: none of them awaits.)
    */

    if (isAdvisorEvidenceStale()) {
        loadBufferVsInvest();
        loadFinancialHealthAdvisor();
        loadWealthSweep();
        markAdvisorEvidenceFresh();
    }

    const recommendations =
        getRankedRecommendations();

    if (!recommendations.length)
    {
        return {
            id: "NO_ACTION",
            priority: 0,
            title: "Maintain Stability",
            reason:
                "No critical action detected."
        };
    }

    return recommendations[0];
}

function getUnifiedAdvisorOutput() {

    // Recommendation first: it refreshes the evidence that the
    // context and wealth state read.
    const recommendation =
        getPrimaryRecommendation();

    const context =
        getAdvisorContext();

    const wealthState =
        getWealthState();

    const opportunities =
        getWealthOpportunities();

    return {

        context,

        wealthState,

        recommendation,

        opportunities,

        generatedAt:
            new Date().toISOString()
    };
}

/*******************************************************
 * DI-015 Wealth Advisor
 *
 * Purpose:
 * Aggregate all intelligence engines into a single
 * advisor view.
 *
 * Consumes:
 * DI-009 Cash Flow Command Center
 * DI-010 Goal Funding Optimizer
 * DI-011 Capital Allocation Optimizer
 * DI-012 Wealth Opportunity Engine
 *
 * Outputs:
 * Top Action
 * Action Queue
 * Warnings
 * Opportunities
 *******************************************************/
function getWealthAdvisorSummary() {

    const advisorOutput =
        getUnifiedAdvisorOutput();
    
    const topRecommendation =
        advisorOutput.recommendation;

    const actions =
        getWealthAdvisorActions();



    // Advisor warnings
    const warnings = [];
    // DI-012 Wealth Opportunity Engine
    const opportunityEngine = getWealthOpportunities();
    const graduation =
        getGoalGraduationRecommendation();
    const safeSpend =
        getSafeToSpend();

    /**
     * Cash Flow Warning
     *
     * Detect cash that doesn't cover the bills due
     * before payday and protection requirements.
     */
    if ((appData.accounts || []).length > 0 && hasRealProtectionGap()) {
        warnings.push({
            category: "Cash Flow",
            message: "Available cash is insufficient for upcoming obligations"
        });
    }
    return {
        generatedAt: new Date().toISOString(),
        status: "ACTIVE",
        topRecommendation,
        actions,
        warnings,
        safeToSpend: safeSpend.safeToSpend,
        goalGraduation: graduation,
        opportunities: opportunityEngine.opportunities
    };
}

function getAdvisorNarrative(recommendationOverride) {
    const advisor = getWealthAdvisorSummary();

    const recommendation =
        recommendationOverride ||
        advisor.topRecommendation;

    let narrative = {
        recommendation:
            recommendation?.title || "",
        reason:
            recommendation?.reason || "",
        urgency: "MEDIUM",
        wealthImpact: "",
        riskIfIgnored: "",
        alternativeActions: [],
        confidenceFactors: []
    };

    if (!recommendation) {
        narrative.reason =
            "No actionable opportunity detected.";

        narrative.wealthImpact =
            "Current position appears optimized.";

        narrative.riskIfIgnored =
            "No immediate risk detected.";

        return narrative;
    }

    switch (recommendation.state) {

        case AdvisorStates.PROTECTION_GAP:

            narrative.urgency = "HIGH";

            narrative.wealthImpact =
                "Protects liquidity and prevents future cash flow stress.";

            narrative.riskIfIgnored =
                "Protection requirements may remain underfunded.";

            break;

        case "EMERGENCY_RESERVE":

            narrative.urgency = "MEDIUM";

            narrative.wealthImpact =
                "Builds a cushion so a lost income or a big surprise bill doesn't push you into debt.";

            narrative.riskIfIgnored =
                "A large unexpected cost could force borrowing.";

            break;

        case AdvisorStates.CASH_CONSTRAINED:

            narrative.urgency = "HIGH";

            narrative.wealthImpact =
                "Improves cash buffer resilience.";

            narrative.riskIfIgnored =
                "Risk of short-term liquidity pressure.";

            break;

        case AdvisorStates.GOAL_ACCELERATION:

            narrative.wealthImpact =
                "Accelerates goal completion and releases future capital.";

            narrative.riskIfIgnored =
                "Goal completion may be delayed.";

            break;

        case AdvisorStates.CAPITAL_DEPLOYMENT:

            narrative.wealthImpact =
                "Deploys idle capital toward growth objectives.";

            narrative.riskIfIgnored =
                "Cash remains underutilized.";

            break;

        case AdvisorStates.OPPORTUNITY_RICH:

            narrative.wealthImpact =
                "Captures high-value wealth opportunities.";

            narrative.riskIfIgnored =
                "Potential growth opportunities may be missed.";

            break;

        default:

            narrative.wealthImpact =
                "Supports long-term wealth optimization.";

            narrative.riskIfIgnored =
                "Opportunity cost from inaction.";

            break;
    }

    narrative.alternativeActions =
        advisor.actions
            .slice(1)
            .map(action => action.action);

    return narrative;
}

/**
 * =========================================================
 * DI-012 Wealth Opportunity Engine
 * =========================================================
 *
 * Purpose:
 * Detect wealth-building opportunities using existing
 * Decision Intelligence outputs.
 *
 * Goal:
 * Answer:
 * "What opportunities am I currently missing?"
 *
 * Dependencies:
 * DI-009 Cash Flow Command Center
 * DI-010 Goal Funding Optimizer
 * DI-011 Capital Allocation Optimizer
 * DI-007 Wealth Sweep
 *
 * Output:
 * {
 *     opportunities: [],
 *     estimatedImpact: number
 * }
 *
 */
function getWealthOpportunities() {

    const opportunities =
        getRankedOpportunities();

    return {

        count:
            opportunities.length,

        estimatedImpact:

            opportunities.reduce(

                (sum, item) =>

                    sum +
                    Number(item.wealthImpact || 0),

                0

            ),

        opportunities

    };

}


/*******************************************************
 * DI-012 Wealth Opportunity Engine
 *
 * Purpose:
 * Detect missed wealth opportunities.
 *
 * Answers:
 *
 * "What opportunities am I missing?"
 *
 *******************************************************/
function loadWealthOpportunityEngine() {
    const output = getWealthOpportunities();
    logQATrace("DI-012", "loadWealthOpportunityEngine", {}, output, true);
    return output;
}

function getWealthAdvisorActions() {

    const actions = [];

    const recommendation =
        getPrimaryRecommendation();

    if (recommendation) {

        actions.push({
            priority:
                recommendation.priority || 1,

            category:
                recommendation.state || "ADVISOR",

            action:
                recommendation.title ||
                recommendation.reason,

            source: "AB-006"
        });

    }

    return actions.sort(
        (a, b) => a.priority - b.priority
    );
}

function getRecommendationEvidence(recommendation)
{
    const evidence = [
        ...(window.qaFinancialHealthAdvisor?.evidence || []),
        ...(window.qaBuffer?.evidence || []),
        ...(window.qaSweep?.evidence || []),
        ...(window.qaPurchase?.evidence || [])
    ];

    if (!recommendation)
    {
        return {
            recommendationId: null,
            evidence: [],
            supportingEvidenceCount: 0,
            conflictingEvidenceCount: 0,
            confidenceRaw: 0,
            confidenceAdjusted: 0
        };
    }

    const recommendationEvidenceMap = {
        PROTECT_LIQUIDITY: [
            "BUFFER_PRIORITY",
            "PROTECTION_BREACH"
        ],

        IMPROVE_SAVINGS_RATE: [
            "SAVINGS_GAP"
        ],

        COMPLETE_GOAL: [
            "SURPLUS_AVAILABLE",
            "DEPLOYABLE_CAPITAL"
        ],

        DEPLOY_CAPITAL: [
            "DEPLOYABLE_CAPITAL",
            "GROWTH_OPPORTUNITY",
            "DEPLOYMENT_CAPACITY"
        ],

        DEFER_PURCHASE: [
            "PROTECTION_BREACH",
            "SAFE_SPEND_EXCEEDED"
        ]
    };

    const matchingEvidenceTypes =
        recommendationEvidenceMap[
            recommendation.id
        ] || [];

    const supportingEvidence =
        evidence.filter(e =>
            matchingEvidenceTypes.includes(
                e.type
            )
        );

    const conflictingEvidence =
        evidence.filter(e =>
            !matchingEvidenceTypes.includes(
                e.type
            )
        );

    const confidencePolicy =
        CONFIG.advisor.confidence;

    let confidenceRaw = 0;

    supportingEvidence.forEach(e =>
    {
        confidenceRaw +=
            Number(e.confidence || 0);
    });

    confidenceRaw =
        supportingEvidence.length > 0
            ? confidenceRaw /
              supportingEvidence.length
            : confidencePolicy.noEvidenceBaseline;

    const severityBonus =
        supportingEvidence.reduce(
            (total, e) =>
            {
                const bonus =
                    confidencePolicy.severityBonus;

                if (e.severity === "HIGH")
                    return total + bonus.HIGH;

                if (e.severity === "MEDIUM")
                    return total + bonus.MEDIUM;

                return total + bonus.LOW;
            },
            0
        );

    const conflictPenalty =
        conflictingEvidence.length *
        confidencePolicy.conflictPenalty;

    const confidenceAdjusted =
        Math.max(
            confidencePolicy.min,
            Math.min(
                confidencePolicy.max,
                confidenceRaw +
                severityBonus -
                conflictPenalty
            )
        );

    return {
        recommendationId:
            recommendation.id,

        evidence:
            supportingEvidence,

        supportingEvidenceCount:
            supportingEvidence.length,

        conflictingEvidenceCount:
            conflictingEvidence.length,

        confidenceRaw:
            Math.round(confidenceRaw),

        confidenceAdjusted:
            Math.round(confidenceAdjusted)
    };
}

function getRecommendationConfidence(recommendation)
{
    const result =
        getRecommendationEvidence(
            recommendation
        );

    const score =
        result.confidenceAdjusted;

    const bands =
        CONFIG.advisor.confidence.bands;

    let level = "LOW";

    if (score >= bands.high)
    {
        level = "HIGH";
    }
    else if (score >= bands.medium)
    {
        level = "MEDIUM";
    }

    return {
        score,
        level,
        supportingEvidence:
            result.supportingEvidenceCount,
        conflictingEvidence:
            result.conflictingEvidenceCount
    };
}

function loadWealthAdvisor() {
    const advisor = getWealthAdvisorSummary();
    window.qaWealthAdvisor = advisor;
    logQATrace(
        "DI-015",
        "loadWealthAdvisor",
        {},
        {
            topRecommendation:
                advisor.topRecommendation?.title,
    
            totalActions:
                advisor.actions.length,
    
            recommendationState:
                advisor.topRecommendation?.state,
    
            warnings:
                advisor.warnings.length,
            safeToSpend: 
                advisor.safeToSpend,
    
            opportunities:
                advisor.opportunities.length
        },
        true
    );
    return advisor;
}


function getRecommendationConfidenceBreakdown(
    recommendation
)
{
    const evidenceResult =
        getRecommendationEvidence(
            recommendation
        );

    return {
        score:
            evidenceResult.confidenceAdjusted,

        factors:
            evidenceResult.evidence.map(e => ({
                category: e.type,

                score:
                    Number(
                        e.confidence || 0
                    ),

                message:
                    e.message || "",

                status:
                    e.severity === "HIGH"
                        ? "GOOD"
                        : e.severity === "MEDIUM"
                        ? "FAIR"
                        : "INFO"
            }))
    };
}


function getConfidenceReason(score) {
    const bands = CONFIG.advisor.confidence.bands;
    if (score >= bands.high) return "Strong financial data supports this recommendation.";
    if (score >= bands.medium) return "Healthy liquidity and available deployable capital support this recommendation.";
    return "Recommendation is based on limited supporting indicators.";
}

function getAdvisorState() {

    const wealthState =
        getWealthState();

    switch (wealthState) {

        case AdvisorStates.PROTECTION_GAP:
            return {
                state: "PROTECTION MODE",
                objective: "Protect Liquidity"
            };

        // Bills due before payday are covered, but cash is under
        // one month of commitments: careful, not Protection Mode.
        case AdvisorStates.CASH_CONSTRAINED:
            return {
                state: "CAUTION MODE",
                objective: "Build Cash Buffer"
            };

        case AdvisorStates.GOAL_ACCELERATION:
            return {
                state: "ACCELERATION MODE",
                objective: "Accelerate Goal Completion"
            };

        case AdvisorStates.CAPITAL_DEPLOYMENT:
            return {
                state: "OPTIMIZATION MODE",
                objective: "Deploy Available Capital"
            };

        case AdvisorStates.OPPORTUNITY_RICH:
            return {
                state: "OPTIMIZATION MODE",
                objective: "Capture Wealth Opportunities"
            };

        default:
            return {
                state: "STABLE MODE",
                objective: "Maintain Wealth Position"
            };

    }

}

// The brief only changes when the data or the viewed month
// changes (same rule as the evidence engines above). Redrawing
// the advisor card after a plan tick or a status change reuses
// it instead of rerunning every engine.
let monthlyBriefCache = { key: null, brief: null };

function isMonthlyBriefFresh() {
    const key = getAdvisorEvidenceKey();
    return (
        !!monthlyBriefCache.brief &&
        !!monthlyBriefCache.key &&
        key.every((part, index) => part === monthlyBriefCache.key[index])
    );
}

function getMonthlyWealthBrief() {
    if (isMonthlyBriefFresh()) {
        return monthlyBriefCache.brief;
    }
    const brief = buildMonthlyWealthBrief();
    monthlyBriefCache = { key: getAdvisorEvidenceKey(), brief };
    return brief;
}

function buildMonthlyWealthBrief() {
    const advisor = getWealthAdvisorSummary();
    const advisorState =
    getAdvisorState();
    const opportunity =
        getOpportunityCapital().opportunity;
    const safeSpend =
        getSafeToSpend();
    
    const projectedBenefit =
        window.qaSweep?.total3YrBenefit || 0;
    const advisorReason =
        advisor.topRecommendation?.reason ||
        getAdvisorExplanation();
    const confidence =
        getRecommendationConfidence(
            advisor.topRecommendation
        );
    
    const confidenceBreakdown =
        getRecommendationConfidenceBreakdown(
            advisor.topRecommendation
        );
    const opportunityEngine =
        getWealthOpportunities();
    const narrative =
        getAdvisorNarrative();

    const protectionRequired =
    advisorState.state === "PROTECTION MODE";

    
    return {
    
        generatedAt:
            new Date().toISOString(),

        advisorState:
            advisorState.state,
        
        advisorObjective:
            advisorState.objective,
    
        headline:
            advisor.topRecommendation?.title
            || "Maintain Stability",
        
        confidenceLevel:
            confidence.level,
        
        confidenceScore:
            confidence.score,
        
        confidenceBreakdown,
        
        confidenceReason:
            getConfidenceReason(
                confidence.score
            ),
    
        advisorReason,
    
        summary:
        protectionRequired
            ? `Liquidity protection is currently required.
               Available cash should remain reserved
               for obligations and protection targets.`
            : `You can safely spend
               ${formatCurrency(
                   safeSpend.safeToSpend
               )}
               before your next payday while
               keeping obligations protected.`,
    
        projectedImpact:
        projectedBenefit <= 0
            ? "No deployable capital currently available."
            : `Potential 3-Year Wealth Benefit:
               ${formatCurrency(projectedBenefit)}`,
    
        topActions:
            advisor.actions.slice(0, 3),
    
        warnings:
            advisor.warnings,
    
        opportunities:
            opportunityEngine.opportunities,
        
        narrative
    };
}

function getExecutiveWealthBrief() {
    const brief = getMonthlyWealthBrief();
    const opportunities = brief.opportunities?.length || 0;
    const risks = brief.warnings?.length || 0;
    return {
        currentMode: brief.advisorState,
        topAction: brief.headline,
        confidence: brief.confidenceScore,
        opportunities,
        risks,
        safeToSpend: getSafeToSpend().safeToSpend,
        projectedBenefit: window.qaSweep?.total3YrBenefit || 0
    };
}

function loadMonthlyWealthBrief() {
    // Same data as the last load (a redraw after a plan tick or a
    // status change): reuse the brief, don't sync or log again.
    if (isMonthlyBriefFresh() && window.qaWealthBrief === monthlyBriefCache.brief) {
        return monthlyBriefCache.brief;
    }
    const brief = getMonthlyWealthBrief();
    const executiveBrief =
        getExecutiveWealthBrief();
    window.qaWealthBrief = brief;
    window.qaExecutiveBrief =
        executiveBrief;
    // Save every current recommendation and measure due outcomes
    // (advisorMemory.js). Runs in the background.
    syncAdvisorMemory();
    logQATrace("DI-015", "loadMonthlyWealthBrief", {}, {
        headline: brief.headline,
        confidenceLevel: brief.confidenceLevel,
        confidenceScore: brief.confidenceScore,
        advisorReason: brief.advisorReason,
        summary: brief.summary,
        projectedImpact: brief.projectedImpact,
        topActions: brief.topActions.length,
        warnings: brief.warnings.length,
        opportunities: brief.opportunities.length
        
    }, true);
    return brief;
}

function getAdvisorExplanation() {

    const advisor =
        getWealthAdvisorSummary();

    const recommendation =
        advisor.topRecommendation;

    if (!recommendation) {
        return "No recommendation available.";
    }

    switch (recommendation.state) {

        case AdvisorStates.PROTECTION_GAP:
            return "Liquidity protection is currently the highest priority because available reserves are below protection requirements.";

        case "EMERGENCY_RESERVE":
            return "Bills due before payday are covered, but your cash is below your 6-month emergency target, so building that reserve comes before investing.";

        case AdvisorStates.CASH_CONSTRAINED:
            return "Cash coverage remains below target levels and additional liquidity should be accumulated before capital deployment.";

        case AdvisorStates.GOAL_ACCELERATION:
            return "Available capital can immediately accelerate goal completion and improve wealth velocity.";

        case AdvisorStates.CAPITAL_DEPLOYMENT:
            return "Protection requirements have been satisfied and available capital can be deployed toward higher-value opportunities.";

        case AdvisorStates.OPPORTUNITY_RICH:
            return "Multiple high-impact opportunities are available and capital deployment is likely to improve long-term wealth outcomes.";

        default:
            return recommendation.reason ||
                "Continue executing your current wealth strategy.";
    }
}




/**
 * ============================================================
 * EMERGENCY FUND GAP ENGINE
 * ============================================================
 *
 * PURPOSE
 * Determine how much emergency funding is still needed.
 *
 * Formula:
 * Target Emergency Fund
 * minus
 * Existing Emergency Savings
 *
 * ============================================================
 */
function getEmergencyFundGap() {
    // One emergency reserve rule for every engine: the 6-month
    // target from getCapitalPosition, met by everyday cash plus
    // protected cash accounts. (It used to count only goals named
    // "emergency", so it could ask for more reserve while the
    // sweep was deploying "excess" cash.)
    const position = getCapitalPosition();
    const targetEmergencyFund = position.bufferTarget;
    const currentEmergencyFund = position.reserveTotal;
    const gap = position.bufferShortfall;
    return {
        targetEmergencyFund,
        currentEmergencyFund,
        gap,
        fullyFunded: gap === 0
    };
}


function loadCapitalAllocationOptimizer() {
    const plan = getCapitalAllocationPlan();
    const recommendations = getCapitalAllocationRecommendation();
    logQATrace("DI-011", "loadCapitalAllocationOptimizer", {
        opportunity: plan.opportunity
    }, {
        plan,
        recommendations
    }, plan.opportunity >= 0);
    window.qaCapitalAllocation = plan;
    window.qaCapitalAllocationRecommendations = recommendations;
    return {
        plan,
        recommendations
    };
}

function isLiquidAccount(account) {
    const type = String(account.assetClass || account.type || account["Type"] || "").trim().toLowerCase();
    return ["cash", "checking", "savings"].includes(type);
}

/**
 * Calculates total liquid assets.
 *
 * @param {Array<Object>} accounts
 * @returns {number}
 */
function getTotalLiquidAssets(accounts = []) {
    return accounts
        .filter(account =>
            account.netWorthType === "Asset" &&
            isLiquidAccount(account) &&
            !account.protected
        )
        .reduce((total, account) => {

            const balance =
                Number(
                    account.currentBalance ??
                    account.balance ??
                    0
                );

            const minimumBalance =
                Number(
                    account.minimumBalance ??
                    0
                );

            return total +
                Math.max(
                    0,
                    balance - minimumBalance
                );

        }, 0);
}

/**
 * WPOS-001
 * Calculate current pay cycle boundaries.
 *
 * Paydays come from CONFIG.protection.payCycle: `paydays` (one or
 * two days, from the money profile) or the single `paydayDay`.
 * A payday past the end of a short month falls on its last day
 * (the 30th in February is the 28th or 29th). The cycle starts on
 * the latest payday up to today and ends the day before the next.
 */
function getPaydayDays() {
    const payCycle = CONFIG.protection.payCycle;
    const days = (Array.isArray(payCycle.paydays) && payCycle.paydays.length
        ? payCycle.paydays
        : [payCycle.paydayDay])
        .map(day => Math.floor(Number(day)))
        .filter(day => day >= 1 && day <= 31);
    const unique = [...new Set(days)].sort((a, b) => a - b);
    return unique.length ? unique : [15];
}

function getPaydayInMonth(year, month, day) {
    const lastDay = new Date(year, month + 1, 0).getDate();
    return new Date(year, month, Math.min(day, lastDay));
}

function getCurrentPayCycle() {
    // Money comes in at different times: no payday to count on
    // (incomePattern.js).
    if (typeof isIrregularIncome === "function" && isIrregularIncome()) {
        return getIrregularPayCycle();
    }
    const today = new Date();
    const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const candidates = [];
    [-1, 0, 1].forEach(offset => {
        getPaydayDays().forEach(day => {
            candidates.push(getPaydayInMonth(today.getFullYear(), today.getMonth() + offset, day));
        });
    });
    candidates.sort((a, b) => a - b);
    const cycleStart = candidates.filter(date => date <= todayStart).pop();
    const nextPayday = candidates.find(date => date > todayStart);
    const cycleEnd = new Date(nextPayday);
    cycleEnd.setDate(cycleEnd.getDate() - 1);
    const daysRemaining = Math.ceil(
        (nextPayday - today) / (1000 * 60 * 60 * 24));
    return {
        cycleStart,
        cycleEnd,
        nextPayday,
        daysRemaining
    };
}

/**
 * WPOS-001
 * Returns active bills for pay cycle analysis.
 *
 * NOTE:
 * Due day logic will be enhanced
 * in Phase 2.
 */
// The date a bill falls due inside the current pay cycle.
function getCycleDueDate(bill, cycle = getCurrentPayCycle()) {
    // A bill that pays a set-up debt is due when the debt says:
    // a card on its statement's due date, a one-time debt on its
    // date (debts.js).
    if (bill && bill.billId && typeof getLinkedDebtDue === "function") {
        const due = getLinkedDebtDue(bill, cycle);
        if (due && due.dueDate) return new Date(due.dueDate);
    }
    const dueDay = Number(bill.dueDay);
    return dueDay >= cycle.cycleStart.getDate()
        ? new Date(cycle.cycleStart.getFullYear(), cycle.cycleStart.getMonth(), dueDay)
        : new Date(cycle.cycleEnd.getFullYear(), cycle.cycleEnd.getMonth(), dueDay);
}

function getCycleBills() {

    const cycle =
        getCurrentPayCycle();

    return (appData.recurringBills || [])
        .filter(
            bill =>
                bill.active !== false
        )
        .filter(
            bill =>
                bill.commitmentType === "BILL" ||
                bill.commitmentType === "DEBT"
        )
        .filter(bill => isBillDueInCycle(bill, cycle));

}

// True when a bill falls due in a pay cycle. A set-up debt counts
// when something is due on it in the cycle, or an earlier amount
// is still unpaid (debts.js).
function isBillDueInCycle(bill, cycle = getCurrentPayCycle()) {
    if (typeof getLinkedDebtDue === "function") {
        const due = getLinkedDebtDue(bill, cycle);
        if (due) return !!due.inCycle;
    }
    const dueDate = getCycleDueDate(bill, cycle);
    return (
        dueDate >= cycle.cycleStart &&
        dueDate <= cycle.cycleEnd
    );
}

function getOutstandingCycleBills() {

    return getCycleBills()
        .filter(
            bill =>
                !isBillPaidThisCycle(
                    bill
                )
        );
}

/**
 * DI-017
 * Safe spendable cash before next payday.
 */
function getSafeToSpend() {

    const protection =
        getUnifiedProtectionStatus(
            appData.accounts,
            appData.recurringBills,
            appData.goals,
            []
        );

    const availableCash =
        protection.totalCash;

    const protectedBills =
        protection.protectedObligations;

    const protectedBuffer =
        protection.protectedBuffer;

    const strategicProtection =
        protection.tier3.requiredAmount;

    // What your next pay can't cover of the bills due right after
    // payday (fix 3).
    const nextPayShortfall =
        protection.nextPayShortfall || 0;
    
    const safeToSpend =
        Math.round(
            Math.max(
                0,
                availableCash -
                protectedBills -
                protectedBuffer -
                strategicProtection -
                nextPayShortfall
            ) * 100
        ) / 100;

    return {
        availableCash,
        protectedBills,
        protectedBuffer,
        strategicProtection,
        nextPayShortfall,
        safeToSpend
    };
}

// "Can I buy this?" (fix 1): ONE answer used by Ask, the
// purchase check and Home. It reads Safe to Spend, the same
// number on the Home card:
//   YES            fits in Safe to Spend with room to spare.
//   WAIT_FOR_BILL  fits, but a bill that changes (Meralco) hasn't
//                  arrived yet and could eat the room left. Tap
//                  "Bill arrived" when it comes, then check again.
//   TIGHT          goes past Safe to Spend: bills before payday
//                  are still covered, but the small buffer or
//                  protected goal money gets used.
//   NO             would leave too little for bills before payday.
// The emergency reserve is advice, never a blocker: when the
// price is more than spare cash, the answer says how much the
// reserve still needs.
function evaluatePurchase(amount) {
    const price = Math.max(0, Number(amount || 0));
    const status = getUnifiedProtectionStatus(appData.accounts, appData.recurringBills, appData.goals, []);
    const safe = getSafeToSpend().safeToSpend;
    const cash = Number(status.totalCash || 0);
    const billsHeld = Number(status.tier1.requiredAmount || 0);
    const estimateBills = getOutstandingCycleBills()
        .filter(bill => typeof isEstimateBill === "function" && isEstimateBill(bill))
        .map(bill => {
            const held = typeof getProtectedBillAmount === "function"
                ? getProtectedBillAmount(bill)
                : Number(bill.defaultAmount || 0);
            return { billId: bill.billId, name: bill.billName, amount: held };
        });
    // How much an estimate could still move: a fifth of what it
    // holds (bills that change rarely jump more than that).
    const margin = roundMoney(estimateBills.reduce((sum, b) => sum + b.amount * 0.2, 0));
    const leftAfter = roundMoney(safe - price);
    let verdict = "YES";
    if (price > 0 && cash - price < billsHeld) {
        verdict = "NO";
    } else if (price > safe) {
        verdict = "TIGHT";
    } else if (estimateBills.length && leftAfter < margin) {
        verdict = "WAIT_FOR_BILL";
    }
    const position = getCapitalPosition();
    const spare = position.excessCash;
    const reserveGap = Math.max(0, Number(position.bufferShortfall || 0));
    return {
        verdict,
        amount: price,
        safeToSpend: safe,
        leftAfter,
        cash,
        billsHeld,
        shortBy: roundMoney(Math.max(0, price - safe)),
        estimateBills,
        margin,
        spare,
        // The price dips into money your reserve still needs.
        usesReserveMoney: verdict !== "NO" && reserveGap > 0 && price > spare,
        reserveGap
    };
}

function getProtectionStatus() {

    const result =
        getUnifiedProtectionStatus(
            appData.accounts,
            appData.recurringBills,
            appData.goals,
            []
        );

    return {
        availableCash:
            result.totalCash,

        requiredProtection:
            result.requiredProtection,

        protectionGap:
            result.protectionGap,

        protectionState:
            result.state
    };
}

/**
 * P3 Payday Engine Phase 1
 * Generates recommended allocation plan
 * for the current pay cycle.
 */
function getPaydayPlan() {

    const cycle =
        getCurrentPayCycle();

    const safeSpend =
        getSafeToSpend();

    const allocation =
        getCapitalAllocationPlan();

    const topRecommendation =
        getPrimaryRecommendation();

    return {
        nextPayday: cycle.nextPayday,
        daysRemaining: cycle.daysRemaining,
        safeToSpend: safeSpend.safeToSpend,

        emergencyFund:
            allocation.emergencyAllocation,

        debtReduction:
            allocation.debtAllocation,

        goals:
            allocation.goalAllocation,

        investments:
            allocation.investmentAllocation,

        opportunityCapital:
            allocation.opportunity,

        topRecommendation
    };
}

/**
 * DI-019
 * Detect completed goals and
 * released contribution capacity.
 */
function getGraduatedGoals() {
    const goals = appData.goals || [];
    const graduated = goals.filter(goal => {
    
        const goalMode =
            String(
                goal.goalMode || "VIRTUAL"
            ).toUpperCase();
    
        return (
            String(goal.status)
                .toUpperCase() === "GRADUATED"
            &&
            goalMode === "PROTECTED"
        );
    
    });
    const releasedMonthlyContribution = graduated.reduce(
        (sum, goal) => sum + Number(goal.monthlyContribution || 0), 0);
    return {
        graduatedCount: graduated.length,
        releasedMonthlyContribution,
        goals: graduated
    };
}

/**
 * DI-019
 * Recommend where released goal
 * contributions should go next.
 */
function getGoalGraduationRecommendation() {
    const graduation = getGraduatedGoals();
    if (
        graduation.graduatedCount === 0 ||
        graduation.releasedMonthlyContribution <= 0
    ) {
        return {
            status: "NONE"
        };
    }
    return {
        status: "ACTIVE",
        releasedMonthlyContribution: graduation.releasedMonthlyContribution,
        recommendedDestination: "Investments",
        action: `Redirect ${formatCurrency(
                graduation.releasedMonthlyContribution
            )} per month to Investments.`
    };
}

/**
 * P3 Payday Engine Phase 2
 * Render payday allocation plan.
 */
function loadPaydayPlan() {
    const plan = getPaydayPlan();
    const graduation = getGoalGraduationRecommendation();
    const cycle = getCurrentPayCycle();
    const container = document.getElementById("paydayPlan");
    if (!container) return;
    const safeSpend = getSafeToSpend();
    const protection = getProtectionStatus();
    const requiredProtection = protection.requiredProtection;
    const protectionGap = protection.protectionGap;
    const protectedCash = (appData.accounts || []).filter(account => account.netWorthType === "Asset" && isLiquidAccount(account) && account.protected).reduce(
        (sum, account) => sum + Number(account.currentBalance || account.balance || 0), 0);
    const preservationMode = plan.opportunityCapital <= 0;
    if (preservationMode) {
        container.innerHTML = `
            <div class="card">

                <h2>${icon("coins")} Payday Plan</h2>
                ${typeof renderPaydayRitualLink === "function" ? renderPaydayRitualLink() : ""}

                <div class="advisor-action warning">

                    <div class="action-title">
                        ${icon("shield")} Capital Preservation Mode
                    </div>

                    <p>
                        No deployable capital is currently available.
                        Available cash must remain protected for
                        upcoming obligations and reserve targets.
                    </p>

                </div>

                <div class="metric-row">
                    <span>Protected Reserves</span>
                    <strong>
                        ${formatCurrencyWhole(
                            protectedCash
                        )}
                    </strong>
                </div>

                <div class="metric-row">
                    <span>Upcoming Bills</span>
                    <strong>
                        ${formatCurrencyWhole(
                            safeSpend.protectedBills
                        )}
                    </strong>
                </div>

                <div class="metric-row">
                    <span>Protected Buffer</span>
                    <strong>
                        ${formatCurrencyWhole(
                            safeSpend.protectedBuffer
                        )}
                    </strong>
                </div>

                <div class="metric-row">
                    <span>Available Cash</span>
                    <strong>
                        ${formatCurrencyWhole(
                            safeSpend.availableCash
                        )}
                    </strong>
                </div>
                
                <div class="metric-row">
                    <span>Required Protection</span>
                    <strong>
                        ${formatCurrencyWhole(
                            requiredProtection
                        )}
                    </strong>
                </div>
                
                <div class="metric-row">
                    <span>Protection Gap</span>
                    <strong class="text-danger">
                        ${formatCurrencyWhole(
                            protectionGap
                        )}
                    </strong>
                </div>

                <hr>

                <div class="advisor-action priority">
                    <div class="action-title action-label">
                        PRIMARY DECISION
                    </div>
                
                    <p>
                        Preserve liquidity until the next payday.
                    </p>
                </div>
                
                <div class="advisor-action">
                    <div class="action-title action-label">
                        ${icon("pin")} WHY NOW
                    </div>
                
                    <p>
                        Available cash is currently committed to upcoming obligations
                        and protection requirements.
                    </p>
                </div>
                
                <div class="advisor-action warning">
                    <div class="action-title action-label">
                        ${icon("triangle-alert")} RISK
                    </div>
                
                    <p>
                        Discretionary spending may reduce required protection coverage.
                    </p>
                </div>

                <div class="metric-row">
                    <span>Highest Priority</span>
                    <strong>
                        ${plan.topRecommendation?.title}
                    </strong>
                </div>

            </div>
        `;
        return;
    }
    container.innerHTML = `
        <div class="card">

            <h2>${icon("coins")} Payday Plan</h2>
                ${typeof renderPaydayRitualLink === "function" ? renderPaydayRitualLink() : ""}

            <h3>${icon("star")} Recommended Execution Order</h3>

            ${renderSpareCashSplit(getSpareCashSplit(plan.opportunityCapital), { heading: false, numbered: true })}

            <hr>

            <div class="advisor-action priority">

                <div class="action-title">
                    ${icon("target")} Highest Priority
                </div>

                <p>
                    ${plan.topRecommendation?.title}
                </p>

            </div>

            ${
                graduation.status === "ACTIVE"
                    ? `
                    <hr>

                    <div class="advisor-action success">

                        <div class="action-title">
                            ${icon("graduation-cap")} Goal Graduated
                        </div>

                        <p>
                            ${graduation.action}
                        </p>

                        <div class="allocation-row">
                            <span>
                                Released Monthly Contribution
                            </span>

                            <strong>
                                ${formatCurrencyWhole(
                                    graduation.releasedMonthlyContribution
                                )}
                            </strong>
                        </div>

                    </div>
                    `
                    : ""
            }

        </div>
    `;
}

/**
 * WPOS-001
 * Pay cycle dashboard card.
 */
function loadPayCycleCard() {
    const cycle = getCurrentPayCycle();
    const container = document.getElementById("payCycleCard");
    if (!container) return;
    container.innerHTML = `
        <div class="card">
    
        <div class="card-header">
            <h2>${icon("calendar-days")} Pay Cycle</h2>
        
            <button
                class="info-button"
                onclick="showFeatureGuide('payCycle')">
                ?
            </button>
        </div>
    
            <div class="metric-row">
                <span>Cycle</span>
                <strong>
                    ${formatShortDate(cycle.cycleStart)}
                    –
                    ${formatShortDate(cycle.cycleEnd)}
                </strong>
            </div>
    
            <div class="metric-row">
                <span>Next Payday</span>
                <strong>
                    ${formatShortDate(cycle.nextPayday)}
                </strong>
            </div>
    
            <div class="metric-row">
                <span>Days Remaining</span>
                <strong>
                    ${cycle.daysRemaining}
                </strong>
            </div>
    
        </div>
    `;
}

/**
 * DI-017
 * Safe-To-Spend card.
 */
function loadSafeToSpendCard() {
    const result = getSafeToSpend();
    const container = document.getElementById("safeToSpendCard");
    if (!container) return;
    const protection = getProtectionStatus();
    const requiredProtection = protection.requiredProtection;
    const protectionGap = protection.protectionGap;
    const spendingHold = result.safeToSpend <= 0;
    if (spendingHold) {
        container.innerHTML = `
            <div class="card">

                <div class="card-header">

                    <h2>
                        ${icon("banknote")} Safe To Spend
                    </h2>

                    <button
                        class="info-button"
                        onclick="showFeatureGuide('safeToSpend')">
                        ?
                    </button>

                </div>

                <div class="advisor-action warning">

                    <div class="action-title">
                        ${icon("shield")} Spending Hold
                    </div>

                    <p>
                        Available cash is currently
                        insufficient to safely cover
                        obligations and protection
                        targets.
                    </p>

                </div>

                <div class="metric-row">
                    <span>Available Cash</span>
                    <strong>
                        ${formatCurrencyWhole(
                            result.availableCash
                        )}
                    </strong>
                </div>

                <div class="metric-row">
                    <span>Protected Bills</span>
                    <strong>
                        ${formatCurrencyWhole(
                            result.protectedBills
                        )}
                    </strong>
                </div>

                <div class="metric-row">
                    <span>Protected Buffer</span>
                    <strong>
                        ${formatCurrencyWhole(
                            result.protectedBuffer
                        )}
                    </strong>
                </div>

                <div class="metric-row">
                    <span>Required Protection</span>
                    <strong>
                        ${formatCurrencyWhole(
                            requiredProtection
                        )}
                    </strong>
                </div>

                <div class="metric-row">
                    <span>Protection Gap</span>
                    <strong class="text-danger">
                        ${formatCurrencyWhole(
                            protectionGap
                        )}
                    </strong>
                </div>

                <hr>

                <div class="advisor-action priority">

                <div class="action-title action-label">
                    PRIMARY DECISION
                </div>

                <p>
                    Preserve liquidity until obligations are fully protected.
                </p>

                <div class="advisor-action">
                    <div class="action-title action-label">
                        ${icon("pin")} WHY NOW
                    </div>
                
                    <p>
                        Current protection requirements exceed available deployable cash.
                    </p>
                </div>
                
                <div class="advisor-action warning">
                    <div class="action-title action-label">
                        ${icon("triangle-alert")} RISK
                    </div>
                
                    <p>
                        Premature spending may increase short-term liquidity pressure.
                    </p>
                </div>

                </div>

            </div>
        `;
        return;
    }
    container.innerHTML = `
        <div class="card">

            <div class="card-header">

                <h2>
                    ${icon("banknote")} Safe To Spend
                </h2>

                <button
                    class="info-button"
                    onclick="showFeatureGuide('safeToSpend')">
                    ?
                </button>

            </div>

            <!-- The amount is in the row's summary and the last line
                 below, so no big number at the top. -->

            <div class="metric-row">
                <span>Available Cash</span>
                <strong>
                    ${formatCurrencyWhole(
                        result.availableCash
                    )}
                </strong>
            </div>

            <div class="metric-row">
                <span>Protected Bills</span>
                <strong>
                    ${formatCurrencyWhole(
                        result.protectedBills
                    )}
                </strong>
            </div>

            <div class="metric-row">
                <span>Protected Buffer</span>
                <strong>
                    ${formatCurrencyWhole(
                        result.protectedBuffer
                    )}
                </strong>
            </div>

            <div class="metric-row">
                <span>Safe-To-Spend</span>
                <strong style="color:var(--wp-info);">
                    ${formatCurrencyWhole(
                        result.safeToSpend
                    )}
                </strong>
            </div>

        </div>
    `;
}

function roundMoney(value) {
    return Number(value.toFixed(2));
}

// Example Debug Wrapper for Personal Inflation Index
function calculatePersonalInflation() {
    const currentYearSpend = getCurrentYearSpending(appData.transactions);
    const previousYearSpend = getPreviousYearSpending(appData.transactions);
    
    let rate = 0;
    if (previousYearSpend > 0) {
        rate = (currentYearSpend - previousYearSpend) / previousYearSpend;
    } else {
        rate = null; // Triggers N/A root cause
    }

    if (DEBUG_QA) {
        console.group("WI-005 / DI-005 Personal Inflation Trace");
        console.log("Current Year Spend:", currentYearSpend);
        console.log("Previous Year Spend:", previousYearSpend);
        console.log("Calculated Inflation Rate:", rate);
        console.log("Status:", rate === null ? "FAILED (Insufficient Historical Data)" : "PASS");
        console.groupEnd();
    }

    return rate;
}

async function loadBufferVsInvest() {

    const container =
        document.getElementById(
            "bufferVsInvest"
        );

    const capital =
        getCapitalPosition();

    const availableCash =
        capital.availableCash;

    const monthlyObligations =
        capital.monthlyObligations;

    const bufferTarget =
        capital.bufferTarget;

    const excessCash =
        capital.excessCash;

    const evidence = [];

    const bufferShortfall =
        capital.bufferShortfall;

    if (bufferShortfall > 0) {

        evidence.push({
            type: "BUFFER_PRIORITY",
            confidence: CONFIG.advisor.evidenceConfidence.BUFFER_PRIORITY,
            severity: "HIGH",
            message:
                "Emergency reserve remains below its 6-month target."
        });

    } else {

        evidence.push({
            type: "DEPLOYMENT_CAPACITY",
            confidence: CONFIG.advisor.evidenceConfidence.DEPLOYMENT_CAPACITY,
            severity: "LOW",
            message:
                "Capital available for future deployment."
        });

    }

    window.qaBuffer = {
        availableCash,
        monthlyObligations,
        bufferTarget,
        bufferShortfall,
        excessCash,
        evidence
    };

    logQATrace(
        "DI-003",
        "loadBufferVsInvest",
        {
            availableCash,
            monthlyObligations
        },
        {
            bufferTarget,
            excessCash
        },
        true
    );

    // The numbers above feed the advisor even when this card
    // isn't on the page.
    if (!container) return;

    const primaryDecision =
        bufferShortfall > 0
            ? "Emergency reserve is below its 6-month target."
            : "Emergency reserve target has been met.";

    const confidence =
        evidence[0].confidence;

    const whyNow =
        evidence[0].message;

    const wealthImpact =
        bufferShortfall > 0
            ? bufferShortfall
            : excessCash;

    const risk =
        bufferShortfall > 0
            ? "Insufficient protection may increase future cash flow stress."
            : "Idle capital may reduce wealth growth potential.";

    const alternatives =
        bufferShortfall > 0
            ? [
                "Increase liquidity",
                "Reduce obligations",
                "Build reserves"
              ]
            : [
                "Monitor opportunities",
                "Preserve liquidity",
                "Wait for advisor recommendation"
              ];

    container.innerHTML = `
        <div class="card">

            <h2>
                ${icon("shield")} Protection Capacity Evidence
            </h2>

            <div class="advisor-action priority">
                <div class="action-title action-label">
                    PRIMARY DECISION
                </div>
                <p>${primaryDecision}</p>
            </div>

            <div class="advisor-action">
                <div class="action-title action-label">
                    ${icon("target")} CONFIDENCE
                </div>
                <p>${confidence}%</p>
            </div>

            <div class="advisor-action">
                <div class="action-title action-label">
                    ${icon("pin")} WHY NOW
                </div>
                <p>${whyNow}</p>
            </div>

            <div class="advisor-action success">
                <div class="action-title action-label">
                    ${icon("trending-up")} WEALTH IMPACT
                </div>
                <p>
                    ${formatCurrencyWhole(wealthImpact)}
                    influences current protection capacity.
                </p>
            </div>

            <div class="advisor-action warning">
                <div class="action-title action-label">
                    ${icon("triangle-alert")} RISK
                </div>
                <p>${risk}</p>
            </div>

            <div class="advisor-action">
                <div class="action-title action-label">
                    ${icon("shuffle")} ALTERNATIVES
                </div>
                <p>
                    ${alternatives.join("<br>")}
                </p>
            </div>

        </div>
    `;
}

async function loadNetWorthVelocity() {

    const container =
        document.getElementById(
            "netWorthVelocity"
        );

    if (!container) return;

    let assets = 0;
    let liabilities = 0;

    appData.accounts.forEach(account => {

        const balance =
            Number(
                account.currentBalance ||
                account.balance ||
                0
            );

        if (
            account.netWorthType ===
            "Asset"
        ) {
            assets += balance;
        }

        if (
            account.netWorthType ===
            "Liability"
        ) {
            liabilities += balance;
        }

    });

    const netWorth =
        assets - liabilities;

    const flow =
        getWealthFlowSummary();

    // Net worth added this month: income minus expenses. Paying
    // a loan or moving money into savings or a goal shifts money
    // between your own accounts, so it doesn't change net worth
    // (the same way the Net Worth card counts it).
    const monthlyVelocity =
        flow.income -
        flow.expense;

    const annualVelocity =
        monthlyVelocity * 12;

    const projectedNetWorth =
        netWorth +
        annualVelocity;

    const evidence = [];

    if (
        monthlyVelocity > 0
    ) {

        evidence.push({
            type: "WEALTH_GROWING",
            severity: "LOW",
            confidence: CONFIG.advisor.evidenceConfidence.WEALTH_GROWING,
            message:
                "Current behavior contributes positively to wealth growth."
        });

    } else {

        evidence.push({
            type: "GROWTH_STALLED",
            severity: "HIGH",
            confidence: CONFIG.advisor.evidenceConfidence.GROWTH_STALLED,
            message:
                "Limited wealth contribution detected."
        });

    }

    window.qaVelocity = {

        netWorth,
        monthlyVelocity,
        annualVelocity,
        projectedNetWorth,
        evidence

    };

    logQATrace(
        "DI-004",
        "loadNetWorthVelocity",
        {
            assets,
            liabilities
        },
        {
            netWorth,
            annualVelocity,
            projectedNetWorth
        },
        true
    );

    container.innerHTML = `

        <div class="card">

            <h2>
                ${icon("trending-up")} Wealth Growth Evidence
            </h2>

            <div class="advisor-action priority">

                <div class="action-title action-label">
                    PRIMARY DECISION
                </div>

                <p>
                    ${
                        monthlyVelocity > 0
                        ? "Current wealth trajectory is improving."
                        : "Wealth growth requires attention."
                    }
                </p>

            </div>

            <div class="advisor-action">

                <div class="action-title action-label">
                    ${icon("target")} CONFIDENCE
                </div>

                <p>
                    ${evidence[0].confidence}%
                </p>

            </div>

            <div class="advisor-action">

                <div class="action-title action-label">
                    ${icon("pin")} WHY NOW
                </div>

                <p>
                    ${evidence[0].message}
                </p>

            </div>

            <div class="advisor-action success">

                <div class="action-title action-label">
                    ${icon("trending-up")} WEALTH IMPACT
                </div>

                <p>
                    Annual contribution pace:
                    ${formatCurrencyWhole(annualVelocity)}
                </p>

            </div>

            <div class="advisor-action warning">

                <div class="action-title action-label">
                    ${icon("triangle-alert")} RISK
                </div>

                <p>
                    Slower wealth accumulation may delay future opportunities.
                </p>

            </div>

            <div class="advisor-action">

                <div class="action-title action-label">
                    ${icon("shuffle")} ALTERNATIVES
                </div>

                <p>
                    Increase savings<br>
                    Reduce debt<br>
                    Improve capital allocation
                </p>

            </div>

        </div>
    `;
}


// Plain words for what the health check is based on.
function describeHealthBasis(flow) {
    if (flow.basis === "AVERAGE") return `Based on your last ${flow.months} full months (average).`;
    if (flow.basis === "LAST_MONTH") return "Based on your last full month.";
    return "Based on this month so far (no full month recorded yet).";
}

/*---ADVISOR---*/
async function loadFinancialHealthAdvisor() {

    const container =
        document.getElementById(
            "financialHealthAdvisor"
        );

    // A steady month (last full month or a 3-month average), not
    // a half-finished one (fix 4).
    const flow =
        getSteadyFlowSummary();

    const debtPicture =
        getDebtPicture();

    const income =
        flow.income;

    const expenses =
        flow.expense;

    const debt =
        flow.debt;

    // Savings = what you actually kept this month: income minus
    // spending and debt payments (money moved to savings or goals
    // is still yours, so it counts as saved). With no income
    // recorded yet there is no rate to judge, so no savings gap.
    const savings =
        income - expenses - debt;

    const monthlySurplus =
        flow.monthlySurplus;

    const savingsRate =
        income > 0
            ? (savings / income) * 100
            : null;

    // Extra saving a month that would reach the target rate.
    const savingsGapAmount =
        income > 0
            ? Math.max(
                0,
                income *
                CONFIG.advisor.financialHealth.savingsTargetRate / 100 -
                savings
              )
            : 0;

    const debtRate =
        income > 0
            ? (debt / income) * 100
            : 0;

    const evidence = [];

    if (
        savingsRate !== null &&
        savingsRate <
        CONFIG.advisor.financialHealth.savingsTargetRate
    ) {

        evidence.push({
            type: "SAVINGS_GAP",
            severity: "HIGH",
            confidence: CONFIG.advisor.evidenceConfidence.SAVINGS_GAP,
            message:
                "Savings rate remains below the configured target."
        });

    }

    if (
        debtRate >
        CONFIG.advisor.financialHealth.maxDebtRate
    ) {

        evidence.push({
            type: "DEBT_PRESSURE",
            severity: "HIGH",
            confidence: CONFIG.advisor.evidenceConfidence.DEBT_PRESSURE,
            message:
                "Debt payments consume too much income."
        });

    }

    if (
        monthlySurplus > 0
    ) {

        evidence.push({
            type: "SURPLUS_AVAILABLE",
            severity: "LOW",
            confidence: CONFIG.advisor.evidenceConfidence.SURPLUS_AVAILABLE,
            message:
                "Monthly surplus is available for future capital deployment."
        });

    }

    const wealthImpact =
        monthlySurplus * 12 * 10;

    window.qaFinancialHealthAdvisor = {

        income,
        expenses,
        savings,
        debt,

        savingsRate,
        debtRate,

        monthlySurplus,
        savingsGapAmount,
        wealthImpact,

        // What the numbers are based on, and the debt picture.
        basis: flow.basis,
        basisMonths: flow.months,
        debtOwed: debtPicture.owed,
        debtPaidThisMonth: debtPicture.paidThisMonth,

        evidence

    };

    logQATrace(
        "DI-001",
        "loadFinancialHealthAdvisor",
        {
            income,
            expenses,
            savings,
            debt
        },
        {
            savingsRate,
            debtRate,
            monthlySurplus,
            wealthImpact,
            evidenceCount:
                evidence.length
        },
        true
    );

    // The numbers above feed the advisor even when this card
    // isn't on the page.
    if (!container) return;

    if (
        evidence.length === 0
    ) {

        container.style.display =
            "none";

        container.innerHTML = "";

        return;

    }

    container.style.display = "";

    const savingsGap =
        evidence.some(e => e.type === "SAVINGS_GAP");

    const debtPressure =
        debtRate >
        CONFIG.advisor.financialHealth.maxDebtRate;

    let primaryDecision =
        "Financial Health Stable";

    if (savingsGap) {

        primaryDecision =
            "Savings behavior is limiting long-term wealth growth";

    }

    if (debtPressure) {

        primaryDecision =
            "Debt obligations are reducing capital allocation capacity";

    }

    const confidence =
        Math.max(
            ...evidence.map(
                e => e.confidence
            ),
            80
        );

    const whyNow =
        evidence[0]?.message ||
        "No significant financial health risks detected.";

    const risk =
        (savingsGap || debtPressure)
            ? "Current behavior may reduce future opportunity capital."
            : "No significant financial health risk detected.";

    const alternatives = [];

    if (savingsGap) {
        alternatives.push(
            "Increase savings allocation"
        );
    }

    if (debtPressure) {
        alternatives.push(
            "Reduce debt obligations"
        );
    }

    if (
        monthlySurplus > 0
    ) {
        alternatives.push(
            "Preserve surplus for advisor-directed deployment"
        );
    }

    container.innerHTML = `

        <div class="card">

            <h2>
                ${icon("target")} Financial Health Evidence
            </h2>

            <p class="health-basis">${describeHealthBasis(flow)} Debt: ${formatCurrencyWhole(debtPicture.owed)} owed, ${formatCurrencyWhole(debtPicture.paidThisMonth)} paid this month.</p>

            <div class="advisor-action priority">

                <div class="action-title action-label">
                    PRIMARY DECISION
                </div>

                <p>
                    ${primaryDecision}
                </p>

            </div>

            <div class="advisor-action">

                <div class="action-title action-label">
                    ${icon("target")} CONFIDENCE
                </div>

                <p>
                    ${confidence}%
                </p>

            </div>

            <div class="advisor-action">

                <div class="action-title action-label">
                    ${icon("pin")} WHY NOW
                </div>

                <p>
                    ${whyNow}
                </p>

            </div>

            <div class="advisor-action success">

                <div class="action-title action-label">
                    ${icon("trending-up")} WEALTH IMPACT
                </div>

                <p>
                    Potential long-term wealth contribution of
                    ${formatCurrencyWhole(wealthImpact)}.
                </p>

            </div>

            <div class="advisor-action warning">

                <div class="action-title action-label">
                    ${icon("triangle-alert")} RISK
                </div>

                <p>
                    ${risk}
                </p>

            </div>

            <div class="advisor-action">

                <div class="action-title action-label">
                    ${icon("shuffle")} ALTERNATIVES
                </div>

                <p>
                    ${alternatives.join("<br>")}
                </p>

            </div>

        </div>

    `;
}

async function loadFundingOptimizationAdvisor() {

    const container =
        document.getElementById(
            "fundingOptimizationAdvisor"
        );

    if (!container) return;

    const capital =
        getCapitalPosition();

    const totalObligations =
        capital.monthlyObligations;

    const bufferTarget =
        capital.bufferTarget;

    const totalAvailableCash =
        capital.availableCash;

    const excessCash =
        capital.excessCash;

    const evidence = [];

    const accounts =
        appData.accounts || [];

    accounts.forEach(account => {

        const balance =
            Math.max(
                0,
                Number(
                    account.currentBalance ||
                    account.balance ||
                    0
                ) -
                Number(
                    account.minimumBalance ||
                    0
                )
            );

        if (
            account.netWorthType ===
            "Liability"
        ) {
            return;
        }

        const accountAllocated =
            (appData.fundingAllocations || [])
                .filter(item =>
                    item.accountId === account.id ||
                    item.accountName === account.name
                )
                .reduce(
                    (sum, item) =>
                        sum +
                        Number(
                            item.amount || 0
                        ),
                    0
                );

        if (
            accountAllocated > 0 &&
            balance < accountAllocated
        ) {

            evidence.push({
                type:
                    "ACCOUNT_FUNDING_DEFICIT",

                account:
                    account.name,

                confidence: CONFIG.advisor.evidenceConfidence.ACCOUNT_FUNDING_DEFICIT,

                severity:
                    "HIGH",

                required:
                    accountAllocated,

                current:
                    balance,

                shortfall:
                    accountAllocated -
                    balance,

                message:
                    "Funding deficit detected."
            });

        }

    });

    if (
        excessCash > 0
    ) {

        evidence.push({

            type:
                "IDLE_CAPITAL",

            confidence: CONFIG.advisor.evidenceConfidence.IDLE_CAPITAL,

            severity:
                "MEDIUM",

            excessAmount:
                excessCash,

            goalAllocation:
                getSpareCashSplit(excessCash).goals,

            investAllocation:
                getSpareCashSplit(excessCash).investments,

            message:
                "Idle capital available for future deployment."

        });

    }

    window.qaFundingAdvisor = {

        totalObligations,
        bufferTarget,
        totalAvailableCash,
        excessCash,

        deficitCount:
            evidence.filter(
                e =>
                    e.type ===
                    "ACCOUNT_FUNDING_DEFICIT"
            ).length,

        idleCashCount:
            evidence.filter(
                e =>
                    e.type ===
                    "IDLE_CAPITAL"
            ).length,

        evidence

    };

    logQATrace(
        "DI-002",
        "loadFundingOptimizationAdvisor",
        {
            totalObligations,
            totalAvailableCash
        },
        {
            bufferTarget,
            excessCash,
            evidenceCount:
                evidence.length
        },
        true
    );

    if (
        evidence.length === 0
    ) {

        container.style.display =
            "none";

        container.innerHTML = "";

        return;

    }

    container.style.display = "";

    const fundingDeficits =
        evidence.filter(
            e =>
                e.type ===
                "ACCOUNT_FUNDING_DEFICIT"
        );

    const idleCapital =
        evidence.find(
            e =>
                e.type ===
                "IDLE_CAPITAL"
        );

    let primaryDecision =
        "Funding position is healthy.";

    if (
        fundingDeficits.length > 0
    ) {

        primaryDecision =
            "Funding inefficiencies detected.";

    }
    else if (
        idleCapital
    ) {

        primaryDecision =
            "Idle capital is available.";

    }

    const confidence =
        Math.max(
            ...evidence.map(
                e => e.confidence
            ),
            80
        );

    const whyNow =
        evidence[0]?.message ||
        "No material funding issues detected.";

    const risk =
        fundingDeficits.length > 0
            ? "Funding shortfalls may reduce liquidity flexibility."
            : "Idle capital may reduce long-term wealth growth if left unused.";

    const wealthImpact =
        idleCapital
            ? idleCapital.excessAmount
            : fundingDeficits.reduce(
                (sum, e) =>
                    sum + e.shortfall,
                0
              );

    const alternatives = [];

    if (
        fundingDeficits.length > 0
    ) {

        alternatives.push(
            "Review account funding allocations"
        );

        alternatives.push(
            "Review account minimum balances"
        );

    }

    if (
        idleCapital
    ) {

        alternatives.push(
            "Monitor idle capital"
        );

        alternatives.push(
            "Review capital deployment opportunities"
        );

    }

    container.innerHTML = `

        <div class="card">

            <h2>
                ${icon("zap")} Funding Optimization Evidence
            </h2>

            <div class="advisor-action priority">

                <div class="action-title action-label">
                    PRIMARY DECISION
                </div>

                <p>
                    ${primaryDecision}
                </p>

            </div>

            <div class="advisor-action">

                <div class="action-title action-label">
                    ${icon("target")} CONFIDENCE
                </div>

                <p>
                    ${confidence}%
                </p>

            </div>

            <div class="advisor-action">

                <div class="action-title action-label">
                    ${icon("pin")} WHY NOW
                </div>

                <p>
                    ${whyNow}
                </p>

            </div>

            <div class="advisor-action success">

                <div class="action-title action-label">
                    ${icon("trending-up")} WEALTH IMPACT
                </div>

                <p>
                    ${formatCurrencyWhole(
                        wealthImpact
                    )}
                    currently influences funding efficiency.
                </p>

            </div>

            <div class="advisor-action warning">

                <div class="action-title action-label">
                    ${icon("triangle-alert")} RISK
                </div>

                <p>
                    ${risk}
                </p>

            </div>

            <div class="advisor-action">

                <div class="action-title action-label">
                    ${icon("shuffle")} ALTERNATIVES
                </div>

                <p>
                    ${alternatives.join("<br>")}
                </p>

            </div>

        </div>

    `;
}

function getAssetAllocationRecommendation() {
    const allocation = getAssetAllocation();
    const cashAmount = allocation.Cash?.amount || 0;
    const cashPercent = allocation.Cash?.percent || 0;
    const totalAssets = Object.values(allocation).reduce(
        (sum, item) => sum + item.amount, 0);
    const targetCashPercent = CONFIG.investmentsDomain.assetAllocation.targetCashPercent;
    const targetCashAmount = totalAssets * (targetCashPercent / 100);
    const excessCash = Math.max(0, cashAmount - targetCashAmount);
    return {
        status: cashPercent > CONFIG.investmentsDomain.assetAllocation.warningCashPercent ? "warning" : "good",
        title: cashPercent > CONFIG.investmentsDomain.assetAllocation.warningCashPercent ? "High Cash Allocation" : "Asset Allocation Healthy",
        currentPercent: cashPercent,
        targetPercent: targetCashPercent,
        cashAmount,
        excessCash
    };
}

async function loadWealthProjectionAccelerator() {
        const container = document.getElementById("wealthProjectionAccelerator");
        if (!container) return;
        const flow = getWealthFlowSummary();
        const monthlySurplus = flow.monthlySurplus;
        const investableAmount = Math.max(0, monthlySurplus * CONFIG.investmentsDomain.wealthProjection.investableRatio); // Assume 70% sweep into investments
        const annualReturnRate =
            CONFIG.investmentsDomain.wealthProjection.annualReturn; // Assumed 7% conservative annual return

    // Future Value Formula: FV = P * (((1 + r/n)^(n*t) - 1) / (r/n))
    const calculateFV = (years) => {
        const r = annualReturnRate / 12; // Monthly rate
        const n = years * 12;            // Total months
        if (r === 0) return investableAmount * n;
        return investableAmount * ((Math.pow(1 + r, n) - 1) / r);
    };

    const fv5 = calculateFV(5);
    const fv10 = calculateFV(10);
    const fv20 = calculateFV(20);

    // Expose QA Metrics for qa.js
    window.qaAccelerator = {
        investableAmount,
        fv5,
        fv10,
        fv20
    };

    logQATrace(
        "DI-003",
        "loadWealthProjectionAccelerator",
        {
            monthlySurplus
        },
        {
            investableAmount,
            fv5,
            fv10,
            fv20
        },
        fv20 >= fv10 && fv10 >= fv5
    );

    container.innerHTML = `
        <div class="card">
            <h2>${icon("rocket")} Wealth Projection Accelerator</h2>
            <div class="metric-row">
                <span>Monthly Investable Surplus</span>
                <strong>${formatCurrencyWhole(investableAmount)}</strong>
            </div>
            <div class="metric-row">
                <span>Assumed Return (CAGR)</span>
                <strong>${(CONFIG.investmentsDomain.wealthProjection.annualReturn * 100).toFixed(1)}%</strong>
            </div>

            <hr>

            <div class="metric-row">
                <span>5-Year Projection</span>
                <strong style="color:var(--wp-info);">${formatCurrencyWhole(fv5)}</strong>
            </div>
            <div class="metric-row">
                <span>10-Year Projection</span>
                <strong style="color:var(--wp-info);">${formatCurrencyWhole(fv10)}</strong>
            </div>
            <div class="metric-row">
                <span>20-Year Projection</span>
                <strong style="color:var(--wp-info);">${formatCurrencyWhole(fv20)}</strong>
            </div>
        </div>
    `;
}


// intelligence.js -> DI-005 Purchase Evaluator
async function loadPurchaseEvaluator(testAmount = null) {

    const container =
        document.getElementById(
            "purchaseEvaluator"
        );

    const inputVal =
        document.getElementById(
            "purchaseAmount"
        )?.value;

    const purchaseAmount =
        testAmount !== null
            ? testAmount
            : Number(inputVal || 0);

    const capital =
        getCapitalPosition();

    const safeSpend =
        getSafeToSpend();

    const availableCash =
        capital.availableCash;

    const monthlyObligations =
        capital.monthlyObligations;

    const bufferTarget =
        capital.bufferTarget;

    const cashAfterPurchase =
        availableCash -
        purchaseAmount;

    const safeSpendAfterPurchase =
        safeSpend.safeToSpend -
        purchaseAmount;

    const bufferRemaining =
        cashAfterPurchase -
        bufferTarget;

    const monthsCovered =
        monthlyObligations > 0
            ? cashAfterPurchase /
              monthlyObligations
            : null;

    const evidence = [];

    let purchaseState =
        "PURCHASE_SAFE";

    const purchaseConfidence =
        CONFIG.advisor.purchaseConfidence;

    let confidence = purchaseConfidence.PURCHASE_SAFE;

    // Three outcomes:
    // SAFE    fits within Safe-To-Spend.
    // STRETCH goes past Safe-To-Spend (eats into the safety
    //         buffer or protected goal money), but the bills due
    //         before payday are still covered.
    // RISK    leaves too little cash for the bills due before
    //         payday.
    const billsDueBeforePayday =
        safeSpend.protectedBills;

    const coversBillsDue =
        cashAfterPurchase >= billsDueBeforePayday;

    // The one purchase answer (evaluatePurchase), mapped to the
    // card's states: YES → SAFE, TIGHT or WAIT_FOR_BILL → STRETCH,
    // NO → RISK.
    const purchaseCheck =
        evaluatePurchase(purchaseAmount);

    if (
        purchaseCheck.verdict === "WAIT_FOR_BILL"
    ) {

        purchaseState =
            "PURCHASE_STRETCH";

        confidence = purchaseConfidence.PURCHASE_STRETCH;

        evidence.push({
            type: "ESTIMATE_BILL_PENDING",
            severity: "MEDIUM",
            confidence: CONFIG.advisor.evidenceConfidence.SAFE_SPEND_EXCEEDED,
            message:
                "A bill that changes hasn't arrived yet; wait for it before buying."
        });

    }

    if (
        purchaseAmount >
        safeSpend.safeToSpend
    ) {

        purchaseState =
            "PURCHASE_STRETCH";

        confidence = purchaseConfidence.PURCHASE_STRETCH;

        evidence.push({
            type: "SAFE_SPEND_EXCEEDED",
            severity: "MEDIUM",
            confidence: CONFIG.advisor.evidenceConfidence.SAFE_SPEND_EXCEEDED,
            message:
                "Purchase exceeds current Safe-To-Spend capacity."
        });

    }

    if (
        purchaseAmount > 0 &&
        !coversBillsDue
    ) {

        purchaseState =
            "PURCHASE_RISK";

        confidence = purchaseConfidence.PURCHASE_RISK;

        evidence.push({
            type: "PROTECTION_BREACH",
            severity: "HIGH",
            confidence: CONFIG.advisor.evidenceConfidence.PROTECTION_BREACH,
            message:
                "Purchase would leave too little cash for bills due before payday."
        });

    }

    if (
        bufferRemaining < 0
    ) {

        evidence.push({
            type: "BUFFER_REDUCTION",
            severity: "HIGH",
            confidence: CONFIG.advisor.evidenceConfidence.BUFFER_REDUCTION,
            message:
                "Purchase reduces available protection reserves."
        });

    }

    const wealthImpact =
        Math.max(
            0,
            purchaseAmount
        );

    window.qaPurchase = {

        purchaseAmount,

        availableCash,

        monthlyObligations,

        bufferTarget,

        cashAfterPurchase,

        bufferRemaining,

        safeSpendAfterPurchase,

        monthsCovered:
            Number(
                (monthsCovered || 0)
                    .toFixed(2)
            ),

        purchaseState,

        verdict:
            purchaseCheck.verdict,

        purchaseCheck,

        confidence,

        evidence

    };

    logQATrace(
        "DI-006",
        "loadPurchaseEvaluator",
        {
            purchaseAmount,
            availableCash,
            bufferTarget
        },
        {
            cashAfterPurchase,
            bufferRemaining,
            monthsCovered,
            purchaseState
        },
        true
    );

    if (!container) return;

    let primaryDecision =
        "Purchase fits within current wealth capacity.";

    let whyNow =
        "Purchase remains within available Safe-To-Spend capacity.";

    let risk =
        "Low financial impact detected.";

    let alternatives =
        [
            "Proceed as planned"
        ];

    if (
        purchaseState ===
        "PURCHASE_STRETCH"
    ) {

        primaryDecision =
            "Purchase may reduce deployment flexibility.";

        whyNow =
            "Purchase exceeds available Safe-To-Spend capacity.";

        risk =
            "Opportunity capital may be reduced.";

        alternatives = [
            "Delay purchase",
            "Reduce purchase amount",
            "Increase available liquidity"
        ];

    }

    if (
        purchaseState ===
        "PURCHASE_RISK"
    ) {

        primaryDecision =
            "Purchase introduces liquidity risk.";

        whyNow =
            "Bills due before payday would no longer be fully covered.";

        risk =
            "Liquidity protection may be compromised.";

        alternatives = [
            "Delay purchase",
            "Build liquidity first",
            "Wait for additional income"
        ];

    }

    const showResults =
        purchaseAmount > 0;

    container.innerHTML = `

        <div class="card">

            <h2>
                ${icon("shopping-cart")} Can I Afford It?
            </h2>

            <div class="form-group">

                <label for="purchaseAmount">How much is it?</label>
                <input
                    type="number"
                    inputmode="decimal"
                    id="purchaseAmount"
                    placeholder="₱0"
                    value="${purchaseAmount || ""}">

                <button onclick="loadPurchaseEvaluator()">
                    Evaluate
                </button>

            </div>

            ${
                showResults
                ? `

                <hr>

                <div class="advisor-action priority">

                    <div class="action-title action-label">
                        PRIMARY DECISION
                    </div>

                    <p>
                        ${primaryDecision}
                    </p>

                </div>

                <div class="advisor-action">

                    <div class="action-title action-label">
                        ${icon("target")} CONFIDENCE
                    </div>

                    <p>
                        ${confidence}%
                    </p>

                </div>

                <div class="advisor-action">

                    <div class="action-title action-label">
                        ${icon("pin")} WHY NOW
                    </div>

                    <p>
                        ${whyNow}
                    </p>

                </div>

                <div class="advisor-action success">

                    <div class="action-title action-label">
                        ${icon("trending-up")} WEALTH IMPACT
                    </div>

                    <p>
                        ${formatCurrencyWhole(
                            wealthImpact
                        )}
                        of capital would be committed.
                    </p>

                </div>

                <div class="advisor-action warning">

                    <div class="action-title action-label">
                        ${icon("triangle-alert")} RISK
                    </div>

                    <p>
                        ${risk}
                    </p>

                </div>

                <div class="advisor-action">

                    <div class="action-title action-label">
                        ${icon("shuffle")} ALTERNATIVES
                    </div>

                    <p>
                        ${alternatives.join("<br>")}
                    </p>

                </div>

                <hr>

                <div class="metric-row">
                    <span>
                        Cash After Purchase
                    </span>
                    <strong>
                        ${formatCurrencyWhole(
                            cashAfterPurchase
                        )}
                    </strong>
                </div>

                <div class="metric-row">
                    <span>
                        Safe-To-Spend Remaining
                    </span>
                    <strong>
                        ${formatCurrencyWhole(
                            safeSpendAfterPurchase
                        )}
                    </strong>
                </div>

                <div class="metric-row">
                    <span>
                        Months Covered
                    </span>
                    <strong>
                        ${
                            monthsCovered
                                ? monthsCovered.toFixed(1)
                                : "N/A"
                        }
                    </strong>
                </div>

                `
                : `

                <hr>

                <p>
                    Enter a purchase amount to evaluate its wealth impact.
                </p>

                `
            }

        </div>

    `;
}

// intelligence.js -> DI-006 Wealth Sweep Automation
async function loadWealthSweep() {

    const container =
        document.getElementById(
            "wealthSweep"
        );

    const capital =
        getCapitalPosition();

    const availableCash =
        capital.availableCash;

    const bufferTarget =
        capital.bufferTarget;

    const excessCash =
        capital.excessCash;

    // Same split as Payday Plan and Cash Flow Command Center.
    const split =
        getSpareCashSplit(excessCash);

    const debtSweep =
        split.debtReduction;

    const goalSweep =
        split.goals;

    // The 6-month reserve is already met before anything is spare.
    const emergencySweep = 0;

    const investmentSweep =
        split.investments;

    const estimated3YrReturn =
        investmentSweep *
        (
            Math.pow(
                1 +
                CONFIG.investmentsDomain
                    .wealthSweep
                    .projectedReturn,
                3
            ) - 1
        );

    // The benefit is the growth the invested money earns. Moving
    // your own cash into an investment or onto a debt is not a
    // gain in itself, so the amounts moved are not added. (Interest
    // saved on debt isn't counted: loan interest rates aren't
    // recorded yet.)
    const total3YrBenefit =
        estimated3YrReturn;

    const evidence = [];

    if (excessCash > 0) {

        evidence.push({

            type:
                "DEPLOYABLE_CAPITAL",

            severity:
                "MEDIUM",

            confidence: CONFIG.advisor.evidenceConfidence.DEPLOYABLE_CAPITAL,

            amount:
                excessCash,

            message:
                "Deployable capital detected."

        });

    }

    if (investmentSweep > 0) {

        evidence.push({

            type:
                "GROWTH_OPPORTUNITY",

            severity:
                "LOW",

            confidence: CONFIG.advisor.evidenceConfidence.GROWTH_OPPORTUNITY,

            projectedBenefit:
                total3YrBenefit,

            message:
                "Growth opportunity available."

        });

    }

    window.qaSweep = {

        excessCash,

        debtSweep,

        goalSweep,

        emergencySweep,

        investmentSweep,

        estimated3YrReturn:
            Number(
                estimated3YrReturn.toFixed(2)
            ),

        total3YrBenefit:
            Number(
                total3YrBenefit.toFixed(2)
            ),

        evidence

    };

    logQATrace(
        "DI-007",
        "loadWealthSweep",
        {
            availableCash,
            bufferTarget,
            excessCash
        },
        {
            evidenceCount:
                evidence.length,

            total3YrBenefit
        },
        true
    );

    if (!container) return;

    if (excessCash <= 0) {

        container.style.display = "none";
        container.innerHTML = "";

        return;

    }

    const confidence =
        Math.max(
            ...evidence.map(
                e => e.confidence
            ),
            80
        );

    const primaryDecision =
        "Deployable capital opportunity detected.";

    const whyNow =
        "Current liquidity exceeds protection targets.";

    const wealthImpact =
        total3YrBenefit;

    const risk =
        "Idle capital may reduce long-term wealth growth potential.";

    const alternatives = [

        "Preserve excess liquidity",

        "Delay deployment",

        "Monitor future opportunities"

    ];

    container.style.display = "";

    container.innerHTML = `

        <div class="card">

            <h2>
                ${icon("wand-sparkles")} Capital Deployment Evidence
            </h2>

            <div class="advisor-action priority">

                <div class="action-title action-label">
                    PRIMARY DECISION
                </div>

                <p>
                    ${primaryDecision}
                </p>

            </div>

            <div class="advisor-action">

                <div class="action-title action-label">
                    ${icon("target")} CONFIDENCE
                </div>

                <p>
                    ${confidence}%
                </p>

            </div>

            <div class="advisor-action">

                <div class="action-title action-label">
                    ${icon("pin")} WHY NOW
                </div>

                <p>
                    ${whyNow}
                </p>

            </div>

            ${renderSpareCashSplit(split)}

            <div class="advisor-action success">

                <div class="action-title action-label">
                    ${icon("trending-up")} WEALTH IMPACT
                </div>

                <p>
                    About
                    ${formatCurrencyWhole(
                        wealthImpact
                    )}
                    of estimated investment growth over 3 years.
                </p>

            </div>

            <div class="advisor-action warning">

                <div class="action-title action-label">
                    ${icon("triangle-alert")} RISK
                </div>

                <p>
                    ${risk}
                </p>

            </div>

            <div class="advisor-action">

                <div class="action-title action-label">
                    ${icon("shuffle")} ALTERNATIVES
                </div>

                <p>
                    ${alternatives.join("<br>")}
                </p>

            </div>

        </div>

    `;
}





// intelligence.js -> DI-008: Monthly Wealth Action Plan
async function loadMonthlyWealthActionPlan() {

    const container = document.getElementById("monthlyWealthActionPlan");

    // Ensure prerequisite modules are updated
    await loadBufferVsInvest();
    await loadFinancialHealthAdvisor();
    await loadFundingOptimizationAdvisor();
    await loadWealthSweep();
    await loadGoalFundingOptimizer();

    // Read the advisor only after the engines above refreshed.
    const advisor =
        getWealthAdvisorSummary();
    
    const recommendation =
        advisor.topRecommendation;

    const actions = [];

    if (recommendation) {
    
        actions.push({
            priority: 0,
            badge: "Advisor",
            title: recommendation.title,
            detail: recommendation.reason,
            impact: "Primary Advisor Recommendation"
        });
    
    }


    const released =
        getReleasedCapitalSummary();
    
    if (
        released.state === "ACTIVE"
    ) {
    
        actions.push({
            priority: 2,
            badge: "Released Capital",
    
            title:
                `Redirect ${formatCurrencyWhole(
                    released.totalReleasedCapital
                )}/month`,
    
            detail:
                `Allocate toward ${released.destination}`,
    
            impact:
                `${formatCurrencyWhole(
                    released.tenYearImpact
                )} potential wealth impact`
        });
    
    }

    // 1. High Priority: Funding Deficits
    if (window.qaFundingAdvisor?.deficitCount > 0){
        actions.push({
            priority: 1,
            badge: "Critical Deficit",
            title: "Resolve Account Funding Shortfalls",
            detail: "Address projected account deficits to prevent overdrafts on scheduled obligations.",
            impact: "Avoids penalty fees and keeps budget on track"
        });
    }

    // 2. High Priority: Savings Gap
    if (window.qaFinancialHealthAdvisor?.evidence?.some(e => e.type === "SAVINGS_GAP")) {
        // Closing the monthly gap to the target rate, for 10 years.
        const gap = window.qaFinancialHealthAdvisor.savingsGapAmount * 12 * 10;
        actions.push({
            priority: 3,
            badge: "Savings Gap",
            title: "Increase Monthly Savings Rate",
            detail: `Current savings rate is ${Math.round(window.qaFinancialHealthAdvisor.savingsRate)}%, under the ${CONFIG.advisor.financialHealth.savingsTargetRate}% target.`,
            impact: `10-Year Net Worth Impact: +${formatCurrencyWhole(gap)}`
        });
    }

    // 3. Medium Priority: Wealth Sweep Capital Deployment
    if (window.qaSweep?.excessCash > 0) {
        const excess = window.qaSweep.excessCash;
        const invest = window.qaSweep.investmentSweep;
        const debt = window.qaSweep.debtSweep;
        const benefit = window.qaSweep.total3YrBenefit;

        actions.push({
            priority: 2,
            badge: "Wealth Sweep",
            title: `Deploy ${formatCurrencyWhole(excess)} Spare Cash`,
            detail: "Allocate " + [
                    window.qaSweep.goalSweep > 0 ? `${formatCurrencyWhole(window.qaSweep.goalSweep)} to goals` : "",
                    invest > 0 ? `${formatCurrencyWhole(invest)} to investments` : "",
                    debt > 0 ? `${formatCurrencyWhole(debt)} to debt payoff` : ""
                ].filter(Boolean).join(", ") + ".",
            impact: `Estimated 3-Yr Return: +${formatCurrencyWhole(benefit)}`
        });
    }

    // Only when cash really doesn't cover bills due before payday
    // (less than a month of all commitments is not a shortfall
    // while those bills are covered).
    if (
        (appData.accounts || []).length > 0 &&
        hasRealProtectionGap()
    ) {
    
        actions.unshift({
            priority: 0,
            badge: "Cash Flow Risk",
            title: "Resolve Immediate Cash Flow Shortfall",
            detail:
                "Available cash is insufficient for upcoming obligations.",
            impact:
                "Prevents overdrafts and missed payments"
        });
    
    }

    if (window.qaGoalFundingOptimizer) {
    
        actions.push({
    
            priority: 1,
    
            badge: "Goal Funding",
    
            title:
                window.qaGoalFundingOptimizer.priorityAction,
    
            detail:
                window.qaGoalFundingOptimizer.reason,
    
            impact:
                "Accelerates goal completion and improves wealth momentum"
    
        });
    
    }
        const emergencyGap =
            getEmergencyFundGap();
        
        if (!emergencyGap.fullyFunded) {
        
            actions.push({
                priority: 1,
                badge: "Emergency Fund",
                title: "Increase Emergency Fund Reserves",
                detail: `Current gap: ${formatCurrencyWhole(emergencyGap.gap)}`,
                impact: "Improves financial resilience and protection"
            });
        
        }

    // Sort actions by priority
    actions.sort((a, b) => a.priority - b.priority);

    // Expose QA Metrics for qa.js
    window.qaActionPlan = {
        totalActions: actions.length,
        topPriority: actions[0]?.title || "Fully Optimized"
    };

logQATrace(
    "DI-008",
    "loadMonthlyWealthActionPlan",
    {
        fundingAlerts:
            window.qaFundingAdvisor?.insightsCount || 0,

        savingsRate:
            window.qaFinancialHealthAdvisor?.savingsRate || 0,

        excessCash:
            window.qaSweep?.excessCash || 0
    },
    {
        totalActions:
            actions.length,

        topPriority:
            actions[0]?.title || "Fully Optimized"
    },
    !isNaN(actions.length)
);

    if (!container) return;

    container.innerHTML = `
        <div class="card">
        <div class="card-header">
            <h2>${icon("clipboard-list")} Monthly Wealth Action Plan</h2>
        
            <button
                class="info-button"
                onclick="showFeatureGuide('monthlyActionPlan')">
                ?
            </button>
        </div>
            ${actions.length === 0 ? `
                <div class="advisor-action">
                    <div class="action-title">${icon("circle-check")} Everything is Optimized!</div>
                    <p style="color: var(--text-muted); font-size: 0.85rem;">
                        No critical actions required for this period. Keep executing your current plan.
                    </p>
                </div>
            ` : ""}

            ${actions.map(act => `
                <div class="advisor-action priority-${act.priority}">
                    <div class="action-header">
                        <div class="action-title">${act.title}</div>
                        <span class="action-badge">${act.badge}</span>
                    </div>
                    <p class="action-detail">${act.detail}</p>
                    <div class="action-impact">
                        <span class="action-label">${icon("trending-up")} Wealth Impact</span>
                        <span class="action-impact-value">${act.impact}</span>
                    </div>
                </div>
            `).join("")}
        </div>
    `;
}

async function loadScenarioWorkbench() {

    const container =
        document.getElementById("scenarioWorkbench");

    if (!container) return;

    container.innerHTML = `
        <div class="card">

            <h2>${icon("flask-conical")} Scenario Simulator</h2>

            <div class="form-group">
                <label for="scenarioCategory">${labelWithHelp("Category", "category")}</label>
                <select id="scenarioCategory"></select>
            </div>

            <div class="form-group">
                <label for="scenarioAmount">Amount to try</label>
                <input
                    type="number"
                    inputmode="decimal"
                    id="scenarioAmount"
                    placeholder="Enter new amount">
            </div>

            <div class="action-buttons">
                <button onclick="runScenario()">
                    ${icon("chart-column")} Run Scenario
                </button>
            </div>

            <div id="scenarioResults"></div>

        </div>
    `;

    await loadScenarioCategories();
}


async function loadCashFlowCommandCenter() {

    const container =
        document.getElementById(
            "cashFlowCommandCenter"
        );

    if (!container) return;

    const capital =
        getOpportunityCapital();

    const availableCash =
        capital.availableCash;

    const remainingBills =
        capital.remainingBills;

    const coverage =
        capital.coverage;

    const protectedRecurringBills =
        capital.protectedRecurringBills;

    const surplus =
        capital.surplus;

    const opportunity =
        capital.opportunity;

    const protection =
        getUnifiedProtectionStatus(
            appData.accounts,
            appData.recurringBills,
            appData.goals,
            []
        );
    const requiredProtection = protection.requiredProtection;
    const protectionGap = protection.protectionGap;

    // Same split as Payday Plan and Wealth Sweep.
    const deploymentSplit =
        getSpareCashSplit(opportunity);

    const reserveTargetMet =
        getCapitalPosition().bufferShortfall === 0;

    let status;
    let recommendation;

    if (
        protectionGap > 0
    ) {

        status =
            "Liquidity Protection Mode";

        recommendation =
            "Protect liquidity before deploying capital.";

    } else if (
        // Spare cash is what is left after bills and the reserve,
        // so with spare cash the position is not tight, whatever
        // the coverage ratio says. One story on every card.
        opportunity <= 0 &&
        coverage <
        CONFIG.cashFlowDomain.cashFlow.healthyCoverage
    ) {

        status =
            "Tight Cash Flow";

        recommendation =
            "Maintain liquidity and avoid major purchases until obligations are covered.";

    } else {

        status =
            "Healthy Position";

        recommendation =
            `You can safely deploy ${formatCurrencyWhole(opportunity)} today without impacting upcoming obligations.`;

    }

    window.qaCashFlow = {
        availableCash,
        remainingBills,
        surplus,
        opportunity,
        coverage,
        status,
        recommendation
    };

    logQATrace(
        "DI-009",
        "loadCashFlowCommandCenter",
        {
            availableCash,
            remainingBills
        },
        {
            surplus,
            opportunity,
            coverage,
            status
        },
        coverage >= 0
    );

    // Only a real protection gap is "Liquidity Protection Mode".
    // With bills due before payday covered but the 6-month
    // reserve still filling (even under one month of all
    // commitments), there is simply nothing spare to deploy yet.
    const protectionMode =
        protectionGap > 0;

    if (!protectionMode && opportunity <= 0) {

        container.innerHTML = `
        <div class="card">

            <div class="card-header">

                <h2>
                    ${icon("coins")} Cash Flow Command Center
                </h2>

                <button
                    class="info-button"
                    onclick="showFeatureGuide('cashFlow')">
                    ?
                </button>

            </div>

            <div class="advisor-status ${status === "Tight Cash Flow" ? "warning" : "info"}">
                ${status}
            </div>

            <div class="advisor-action priority">
                <div class="action-title action-label">
                    PRIMARY DECISION
                </div>
                <p>
                    ${reserveTargetMet
                        ? "Hold your cash until payday."
                        : "Keep building your emergency reserve."}
                </p>
            </div>

            <div class="advisor-action">
                <div class="action-title action-label">
                    ${icon("pin")} WHY NOW
                </div>
                <p>
                    ${reserveTargetMet
                        ? "Your emergency reserve is met, but everyday cash is needed for bills due before payday and your safety buffer, so nothing is spare to deploy yet."
                        : `Bills due before payday are covered, but cash is
                    below your ${CONFIG.protection.emergencyFundMonths}-month
                    emergency target, so nothing is spare to deploy yet.`}
                </p>
            </div>

            <hr>

            <div class="metric-row">
                <span>Available Cash</span>
                <strong>
                    ${formatCurrencyWhole(availableCash)}
                </strong>
            </div>

            <div class="metric-row">
                <span>Upcoming Bills</span>
                <strong>
                    ${formatCurrencyWhole(remainingBills)}
                </strong>
            </div>

            <div class="metric-row">
                <span>Coverage Ratio</span>
                <strong>
                    ${coverage.toFixed(1)}x
                </strong>
            </div>

        </div>
        `;

        return;
    }

    if (protectionMode) {

        container.innerHTML = `
        <div class="card">

            <div class="card-header">

                <h2>
                    ${icon("coins")} Cash Flow Command Center
                </h2>

                <button
                    class="info-button"
                    onclick="showFeatureGuide('cashFlow')">
                    ?
                </button>

            </div>

            <div class="advisor-status danger">
                ${icon("octagon-alert")} Liquidity Protection Mode
            </div>

            <div class="advisor-action priority">
                <div class="action-title action-label">
                    PRIMARY DECISION
                </div>
            
                <p>
                    Liquidity protection is currently required.
                </p>
            </div>
            
            <div class="advisor-action">
                <div class="action-title action-label">
                    ${icon("pin")} WHY NOW
                </div>
            
                <p>
                    Available cash is currently insufficient to
                    satisfy protection requirements.
                </p>
            </div>
            
            <div class="advisor-action warning">
                <div class="action-title action-label">
                    ${icon("triangle-alert")} RISK
                </div>
            
                <p>
                    Deploying capital before closing the protection
                    gap may create future cash flow stress.
                </p>
            </div>

            <hr>

            <div class="metric-row">
                <span>Available Cash</span>
                <strong>
                    ${formatCurrencyWhole(
                        availableCash
                    )}
                </strong>
            </div>

            <div class="metric-row">
                <span>Upcoming Bills</span>
                <strong>
                    ${formatCurrencyWhole(
                        remainingBills
                    )}
                </strong>
            </div>

            <div class="metric-row">
                <span>Protected Buffer</span>
                <strong>
                    ${formatCurrencyWhole(
                        protection.tier2.requiredAmount
                    )}
                </strong>
            </div>

            <div class="metric-row">
                <span>Required Protection</span>
                <strong>
                    ${formatCurrencyWhole(
                        requiredProtection
                    )}
                </strong>
            </div>

            <div class="metric-row">
                <span>Protection Gap</span>
                <strong class="text-danger">
                    ${formatCurrencyWhole(
                        protectionGap
                    )}
                </strong>
            </div>

            <div class="metric-row">
                <span>Coverage Ratio</span>
                <strong>
                    ${coverage.toFixed(1)}x
                </strong>
            </div>

        </div>
        `;

        return;
    }

    container.innerHTML = `
    <div class="card">

        <div class="card-header">

            <h2>
                ${icon("coins")} Cash Flow Command Center
            </h2>

            <button
                class="info-button"
                onclick="showFeatureGuide('cashFlow')">
                ?
            </button>

        </div>

        <div class="advisor-status ${status === "Tight Cash Flow" ? "warning" : "info"}">
            ${status}
        </div>

        <div class="advisor-action priority">
            <div class="action-title action-label">
                PRIMARY DECISION
            </div>
        
            <p>
                Capital is available for deployment.
            </p>
        </div>
        
        <div class="advisor-action">
            <div class="action-title action-label">
                ${icon("pin")} WHY NOW
            </div>
        
            <p>
                Your bills before payday and your emergency cushion are covered, so this cash is free to use.
            </p>
        </div>
        
        <div class="advisor-action success">
            <div class="action-title action-label">
                ${icon("trending-up")} WEALTH IMPACT
            </div>
        
            <p>
                ${formatCurrencyWhole(opportunity)}
                is currently available for deployment toward
                goals, investments, or debt reduction.
            </p>
        </div>
        
        <div class="advisor-action warning">
            <div class="action-title action-label">
                ${icon("triangle-alert")} RISK
            </div>
        
            <p>
                Leaving available capital idle may reduce
                long-term wealth growth potential.
            </p>
        </div>


        <hr>

        <div class="hero-metric">

            <div class="hero-label">
                Spare Cash
            </div>

            <div class="hero-value">
                ${formatCurrencyWhole(
                    opportunity
                )}
            </div>

        </div>

        <hr>

        <h3>
            Recommended Deployment Plan
        </h3>

        ${renderSpareCashSplit(deploymentSplit, { heading: false })}

        <hr>

        <div class="metric-row">
            <span>Coverage Ratio</span>
            <strong>
                ${coverage.toFixed(1)}x
            </strong>
        </div>
        
        <div class="metric-row">
            <span>Protected Obligations</span>
            <strong>
                ${formatCurrencyWhole(
                    protectedRecurringBills
                )}
            </strong>
        </div>

    </div>
    `;
}

async function loadGoalFundingOptimizer() {

    try {

        const container =
            document.getElementById(
                "goalFundingOptimizer"
            );

        // Clear the last result so a goal that can no longer be
        // funded doesn't linger in the advisor or action plan.
        window.qaGoalFundingOptimizer = null;

        if (!container) return;

        const goals =
            appData.goals || [];

        const opportunity =
            getOpportunityCapital().opportunity;

        if (goals.length === 0) {
        
            container.style.display = "none";
            container.innerHTML = "";
        
            return;
        }
        
        if (opportunity <= 0) {
        
        
            const protection =
                getUnifiedProtectionStatus(
                    appData.accounts,
                    appData.recurringBills,
                    appData.goals,
                    []
                );
            const requiredProtection = protection.requiredProtection;
            const protectionGap = protection.protectionGap;
        
            container.style.display = "";
        
            container.innerHTML = `
        
                <div class="card">
        
                    <div class="card-header">
        
                        <h2>
                            ${icon("target")} Goal Funding Optimizer
                        </h2>
        
                        <button
                            class="info-button"
                            onclick="showFeatureGuide('goalFunding')">
                            ?
                        </button>
        
                    </div>
        
                    <div class="advisor-action warning">
        
                        <div class="action-title">
                            ${icon("clock")} Goal Funding Paused
                        </div>
        
                        <p>
                            No deployable capital is
                            currently available for
                            goal acceleration.
                        </p>
        
                    </div>
        
                    <div class="metric-row">
                        <span>Spare Cash</span>
                        <strong>
                            ${formatCurrencyWhole(opportunity)}
                        </strong>
                    </div>
        
                    <div class="metric-row">
                        <span>Required Protection</span>
                        <strong>
                            ${formatCurrencyWhole(
                                requiredProtection
                            )}
                        </strong>
                    </div>
        
                    <div class="metric-row">
                        <span>Protection Gap</span>
                        <strong class="text-danger">
                            ${formatCurrencyWhole(
                                protectionGap
                            )}
                        </strong>
                    </div>
        
                    <hr>
        
                    <div class="advisor-action priority">
        
                        <div class="action-title">
                            ${icon("target")} Recommended Action
                        </div>
        
                        <p>
                            Increase liquidity before
                            allocating capital toward
                            goals.
                        </p>
        
                    </div>
        
                </div>
        
            `;
        
            return;
        }
        container.style.display = "";

        const rankedGoals =
            goals
        
                .filter(goal =>
                    String(
                        goal.goalMode || "VIRTUAL"
                    ).toUpperCase() === "PROTECTED"
                )
        
                .map(goal => {

                    const current =
                        getGoalCurrent(goal);

                    const target =
                        Number(goal.target || 0);

                    const monthlyContribution =
                        Number(
                            goal.monthlyContribution || 1
                        );

                    const remaining =
                        Math.max(
                            0,
                            target - current
                        );

                    const completion =
                        target > 0
                            ? current / target
                            : 0;

                    const monthsToFinish =
                        remaining /
                        Math.max(
                            monthlyContribution,
                            1
                        );

                    const completable =
                        remaining <= opportunity;
                    
                    const score =
                        (completable ? 1000 : 0) +
                        (completion * 100);

                    const reason =
                        completable
                            ? "Can be completed immediately"
                            : "Highest progress toward completion";
                    
                    return {
                        ...goal,
                        remaining,
                        completion,
                        monthsToFinish,
                        completable,
                        score,
                        reason
                    };

                })
                .filter(goal => {
                    const state = getGoalLifecycleState(goal);
                
                    return state === "ACTIVE";
                })
                .sort(
                    (a, b) =>
                        b.score - a.score
                );

        const bestGoal =
            rankedGoals[0];

        if (!bestGoal) {
        
            container.innerHTML = `
                <div class="card">
        
                    <h2>${icon("target")} Goal Funding Optimizer</h2>
        
                    <div class="advisor-action">
        
                        <div class="action-title">
                            No Protected Goals
                        </div>
        
                        <p>
                            Create a Protected Goal to
                            participate in capital allocation
                            recommendations.
                        </p>
        
                    </div>
        
                </div>
            `;
        
            return;
        }

        container.style.display = "";

        const suggestedFunding =
            Math.min(
                opportunity,
                bestGoal.remaining
            );

        const newRemaining =
            bestGoal.remaining -
            suggestedFunding;
        
        const completed =
            newRemaining <= 0;

        const remainingOpportunity =
            opportunity -
            suggestedFunding;

        window.qaGoalFundingOptimizer = {
            goal: bestGoal.goal,
            opportunity,
            suggestedFunding,
            remaining: bestGoal.remaining,
            completion: bestGoal.completion,
            reason: bestGoal.reason,
            completable: bestGoal.completable
        };

        window.qaGoalFundingOptimizer.priorityAction =
            `Fund ${bestGoal.goal} with ${formatCurrency(suggestedFunding)}`;

        logQATrace(
            "DI-010",
            "loadGoalFundingOptimizer",
            {
                goals: goals.length,
                opportunity
            },
            {
                selectedGoal:
                    bestGoal.goal,
                suggestedFunding
            },
            true
        );

        container.innerHTML = `

            <div class="card">

                <div class="card-header">
                    <h2>${icon("target")} Goal Funding Optimizer</h2>
                
                    <button
                        class="info-button"
                        onclick="showFeatureGuide('goalFunding')">
                        ?
                    </button>
                </div>

                <div class="advisor-action priority">
                    <div class="action-title action-label">
                        PRIMARY DECISION
                    </div>
                    <p>
                        <strong>
                            ${bestGoal.goal}
                        </strong>
                            can be accelerated immediately
                    </p>
                </div>

                <div class="metric-row">
                    <span>Progress</span>
                    <strong>
                        ${(bestGoal.completion * 100).toFixed(1)}%
                    </strong>
                </div>

                <div class="metric-row">
                    <span>Remaining</span>
                    <strong>
                        ${formatCurrencyWhole(bestGoal.remaining)}
                    </strong>
                </div>

                <div class="metric-row">
                    <span>Available Capital</span>
                    <strong style="color:var(--wp-opportunity);">
                        ${formatCurrencyWhole(opportunity)}
                    </strong>
                </div>

                <div class="metric-row">
                    <span>Suggested Funding</span>
                    <strong>
                        ${formatCurrencyWhole(suggestedFunding)}
                    </strong>
                </div>

                <div class="metric-row">
                    <span>Outcome</span>
                    <strong>
                        ${
                            completed
                                ? "Goal Complete"
                                : formatCurrencyWhole(newRemaining) + " Remaining"
                        }
                    </strong>
                </div>

                <div class="metric-row">
                    <span>Remaining Opportunity</span>
                    <strong style="color:var(--wp-opportunity);">
                        ${formatCurrencyWhole(remainingOpportunity)}
                    </strong>
                </div>
                
                <hr>
                
                <div class="advisor-action">
                    <div class="action-title action-label">
                        ${icon("pin")} WHY NOW
                    </div>
                
                    <p>
                        ${bestGoal.reason}
                    </p>
                </div>
                
                <div class="advisor-action success">
                    <div class="action-title action-label">
                        ${icon("trending-up")} WEALTH IMPACT
                    </div>
                
                    <p>
                        Funding this goal would reduce the remaining gap by
                        ${formatCurrencyWhole(suggestedFunding)}
                        and increase goal completion velocity.
                    </p>
                </div>
                
                <div class="advisor-action warning">
                    <div class="action-title action-label">
                        ${icon("triangle-alert")} RISK
                    </div>
                
                    <p>
                        Delaying deployment of available capital may slow goal completion.
                    </p>
                </div>

            </div>

        `;

    } catch(error) {

        console.error(
            "DI-010 Failed",
            error
        );

    }

}

/**
 * ============================================================
 * DI-016 Conversational Wealth Advisor
 * ============================================================
 */

const ADVISOR_ROUTES = {
    explanation: ["why", "why should", "why is", "explain", "reason"],
    // DI-015 Wealth Advisor
    advisor: ["next", "focus", "priority", "recommend", "best action", "should i do", "top action"],
    // DI-012 Opportunities
    opportunity: ["opportunity", "opportunities", "missing", "improve", "optimize", "optimization"],
    // DI-010 Goals
    goal: ["goal", "fund", "target", "save for"],
    // DI-011 Investments
    investment: ["invest", "investment", "allocation", "portfolio"],
    // DI-006 Purchase
    purchase: ["purchase", "afford", "buy", "spender"],
    // DI-009 Cash Flow
    cashflow: [
        "cash flow",
        "cashflow",
        "liquidity",
        "cash position",
    
        "how much can i spend",
        "safe to spend",
        "safe-to-spend",
        "spend",
        "spending",
        "available cash",
        "how much available"
    ]
};


function routeAdvisorQuestion(question) {
    const q = String(question || "").toLowerCase();
    for (const [route, keywords] of Object.entries(ADVISOR_ROUTES)) {
        if (keywords.some(keyword => q.includes(keyword))) {
            return route;
        }
    }
    return "advisor";
}

function askWealthAdvisor(question) {
    const route = routeAdvisorQuestion(question);
    switch (route) {
        case "opportunity":
            return buildOpportunityResponse();
        case "goal":
            return buildGoalResponse();
        case "purchase":
            return buildPurchaseResponse();
        case "investment":
            return buildInvestmentResponse();
        case "cashflow":
            return buildCashFlowResponse();
        case "explanation":
            return buildExplanationResponse();
        default:
            return buildAdvisorResponse();
    }
}

function buildAdvisorResponse() {
    const brief = getMonthlyWealthBrief();
    return {
        answer: brief.headline,
        confidence: brief.confidenceScore,
        source: "DI-015",
        generatedAt: new Date().toISOString()
    };
}

function buildOpportunityResponse() {
    const result = getWealthOpportunities();
    const item = result.opportunities[0];
    return {
        answer: item ? item.action : "No opportunities detected",
        confidence: CONFIG.advisor.responseConfidence.opportunity,
        source: "DI-012",
        generatedAt: new Date().toISOString()
    };
}

function buildGoalResponse() {
    const goal = window.qaGoalFundingOptimizer;
    return {
        answer: goal ? goal.priorityAction : "No goal recommendation available",
        confidence: CONFIG.advisor.responseConfidence.goal,
        source: "DI-010",
        generatedAt: new Date().toISOString()
    };
}

function buildInvestmentResponse() {

    const advisor =
        getWealthAdvisorSummary();

    const recommendation =
        advisor.topRecommendation;

    return {
        answer:
            recommendation?.title ||
            "No investment recommendation available",

        confidence: CONFIG.advisor.responseConfidence.investment,

        source: "AB-006",

        generatedAt:
            new Date().toISOString()
    };
}

function buildCashFlowResponse() {
    const safeSpend = getSafeToSpend();
    const payCycle = getCurrentPayCycle();
    return {
        answer: `You can safely spend
        ${formatCurrencyWhole(
            safeSpend.safeToSpend
        )}
        before your next payday
        in ${payCycle.daysRemaining}
        days.`,
        confidence: CONFIG.advisor.responseConfidence.safeToSpend,
        source: "DI-017",
        generatedAt: new Date().toISOString()
    };
}

function buildPurchaseResponse() {
    const purchase = window.qaPurchase;
    const safeToSpend = getSafeToSpend().safeToSpend;
    let answer;
    if (!purchase || !(purchase.purchaseAmount > 0)) {
        answer =
            `Enter the price in the Purchase check to see if it fits. ` +
            `Right now you can safely spend ${formatCurrencyWhole(safeToSpend)} before your next payday.`;
    } else if (purchase.purchaseState === "PURCHASE_RISK") {
        answer =
            `Not now: a ${formatCurrencyWhole(purchase.purchaseAmount)} purchase would leave too little cash for bills due before payday.`;
    } else if (purchase.purchaseState === "PURCHASE_STRETCH") {
        answer =
            `A ${formatCurrencyWhole(purchase.purchaseAmount)} purchase is a stretch: it goes past your safe-to-spend of ${formatCurrencyWhole(safeToSpend)} and dips into your safety buffer.`;
    } else {
        answer =
            `Yes: a ${formatCurrencyWhole(purchase.purchaseAmount)} purchase fits within your safe-to-spend of ${formatCurrencyWhole(safeToSpend)}.`;
    }
    return {
        answer,
        confidence: CONFIG.advisor.responseConfidence.purchase,
        source: "DI-006",
        generatedAt: new Date().toISOString()
    };
}

function loadConversationalAdvisorQA(question) {
    const result = askWealthAdvisor(question);
    window.qaConversationalAdvisor = result;
    console.log("🧪 DI-016", question, result);
    return result;
}

function buildExplanationResponse() {
    const advisor = getWealthAdvisorSummary();
    const explanation = getAdvisorExplanation();
    return {
        answer: explanation,
        confidence:
            getRecommendationConfidence(
                advisor.topRecommendation
            ).score,
        source: "DI-015",
        generatedAt: new Date().toISOString()
    };
}

function getTotalRecurringBills() {
    return (appData.recurringBills || []).filter(bill => bill.active !== false).reduce(
        (sum, bill) => sum + Number(bill.defaultAmount || 0), 0);
}

// Advisor Memory (saving recommendations, execution state,
// measured outcomes and effectiveness) lives in advisorMemory.js.
