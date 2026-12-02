// ==================== FILE: opportunityDetectors.js ====================

function detectGoalCompletionOpportunities() {

    const opportunities = [];

    const opportunityCapital =
        Number(
            getOpportunityCapital().opportunity || 0
        );

    (appData.goals || [])
        .filter(goal =>
            getGoalLifecycleState(goal) === "ACTIVE"
        )
        .forEach(goal => {

            const remaining =
                Math.max(
                    0,
                    Number(goal.target || 0)
                    - getGoalCurrent(goal)
                );

            if (
                remaining > 0 &&
                remaining <= opportunityCapital
            ) {

                opportunities.push(
                    createOpportunity({

                        type:
                            OpportunityType.GOAL_COMPLETION,

                        title:
                            `Complete ${goal.goal}`,

                        description:
                            "Goal can be completed immediately.",

                        wealthImpact:
                            remaining,

                        priority:
                            OpportunityPriority.HIGH,

                        confidence:
                            CONFIG.opportunity.confidence.goalCompletion,

                        action:
                            `Fund ${goal.goal} with ${formatCurrency(remaining)}`
                    })
                );
            }
        });

    return opportunities;
}


function detectCapitalReleaseOpportunities() {

    const opportunities = [];

    const released =
        getReleasedCapitalSummary();

    if (
        released &&
        released.totalReleasedCapital > 0
    ) {

        opportunities.push(
            createOpportunity({

                type:
                    OpportunityType.CAPITAL_RELEASE,

                title:
                    "Deploy Released Capital",

                description:
                    "Graduated goals released recurring capital.",

                wealthImpact:
                    Number(
                        released.tenYearImpact || 0
                    ),

                priority:
                    OpportunityPriority.HIGH,

                confidence:
                    CONFIG.opportunity.confidence.capitalRelease,

                action:
                    released.recommendation
            })
        );
    }

    return opportunities;
}


function detectIdleCashOpportunities() {

    const opportunities = [];

    const capital =
        getOpportunityCapital();

    if (
        Number(capital.opportunity || 0) >
        CONFIG.opportunity.thresholds.idleCashThreshold
    ) {

        opportunities.push(
            createOpportunity({

                type:
                    OpportunityType.IDLE_CASH,

                title:
                    "Deploy Idle Capital",

                description:
                    "Available capital exceeds protection requirements.",

                wealthImpact:
                    Number(
                        capital.opportunity || 0
                    ),

                priority:
                    OpportunityPriority.MEDIUM,

                confidence:
                    CONFIG.opportunity.confidence.idleCash,

                action:
                    `Deploy ${formatCurrency(capital.opportunity)}`
            })
        );
    }

    return opportunities;
}


// ==================== OPPORTUNITY EXPANSION ====================
//
// Debt Reduction, Protection Gap, Investment Deployment and
// Windfall (ROADMAP phase 6). Every amount comes from the one
// spare cash figure (getSpareCash) and the emergency reserve
// position (getCapitalPosition), so the cards agree with the
// Spare Cash and Reserve Gap tiles. They are suggestions: the
// app never moves money. You answer with Done / Later / Skip.

function getAccountBalance(account) {
    return Math.max(
        0,
        Number(account.currentBalance ?? account.balance ?? 0)
    );
}

function isCreditCardAccount(account) {
    const kind = String(
        account.assetClass || account.type || account.accountType || ""
    ).toLowerCase();
    return kind.includes("credit");
}

// The debt to pay first: the one charging the highest rate
// (your real rate when saved, else the typical card or loan
// rate), and the most owed when rates tie. With no rates saved
// that is the card with the most owed, else the largest loan.
// True unless the debt is a set-up card paid in full each month.
function debtCarriesInterest(account) {
    if (typeof isDebtSetUp !== "function" || !isDebtSetUp(account)) return true;
    const setup = getDebtSetup(account);
    return !(setup.kind === DEBT_KIND.CARD && setup.payPlan === PAY_PLAN.FULL);
}

function getDebtToPayFirst() {
    const owed = (appData.accounts || [])
        .filter(account =>
            account.netWorthType === "Liability" &&
            account.active !== false &&
            getAccountBalance(account) > 0
        )
        .map(account => ({ account, rate: getDebtRate(account).monthlyRate, carried: debtCarriesInterest(account) }))
        // A card paid on the minimum carries its balance and builds
        // interest; one paid in full each month doesn't, so it goes
        // last (debts.js).
        .sort((a, b) =>
            (Number(b.carried) - Number(a.carried)) ||
            (b.rate - a.rate) ||
            (getAccountBalance(b.account) - getAccountBalance(a.account))
        );
    return owed.length ? owed[0].account : null;
}

function formatPercent(rate) {
    const value = Math.round(Number(rate || 0) * 1000) / 10;
    return `${value}%`;
}

function getAccountLabel(account) {
    return account.accountName || account.name || "your loan";
}

function detectDebtReductionOpportunities() {

    const spare = getSpareCash();
    const target = getDebtToPayFirst();
    if (!target) return [];

    // The loans share of spare cash, never more than this debt
    // owes: one clear payment on the dearest debt.
    const amount = roundMoney(Math.min(
        spare.split.debtReduction,
        getAccountBalance(target)
    ));
    if (amount < CONFIG.opportunity.thresholds.minimumOpportunityImpact) {
        return [];
    }

    const isCard = isCreditCardAccount(target);
    const rateInfo = getDebtRate(target);
    const monthlyRate = rateInfo.monthlyRate;
    const interestSaved = roundMoney(amount * monthlyRate * 12);
    const owed = getAccountBalance(target);
    const name = getAccountLabel(target);
    const whole = formatCurrencyWhole(amount);
    const paysOff = amount >= roundMoney(owed);

    return [createOpportunity({
        type: OpportunityType.DEBT_REDUCTION,
        title: paysOff
            ? `Pay off ${name} with ${whole}`
            : `Pay ${whole} extra on ${name}`,
        description: paysOff
            ? `That clears ${isCard ? "the card" : "the loan"}, so it stops charging you interest.`
            : `You owe ${formatCurrencyWhole(owed)}. Paying this now cuts what ` +
              `${isCard ? "the card" : "the loan"} charges you every month.`,
        wealthImpact: amount,
        priority: OpportunityPriority.HIGH,
        confidence: CONFIG.opportunity.confidence.debtReduction,
        action: paysOff ? `Pay off ${name} with ${whole}` : `Pay ${whole} extra on ${name}`,
        facts: [
            { label: "Pay extra", value: whole },
            { label: "Interest saved", value: `≈ ${formatCurrencyWhole(interestSaved)} / yr`, tone: "opportunity" }
        ],
        note:
            `${describeDebtRate(target)} Your loans share of spare cash is ` +
            `${formatPercent(spare.split.weights.debtReduction)}.`,
        details: {
            accountId: target.accountId || "",
            amount,
            owed,
            monthlyRate,
            rateEstimated: rateInfo.estimated,
            interestSaved
        }
    })];
}

function detectInvestmentDeploymentOpportunities() {

    const spare = getSpareCash();
    const amount = roundMoney(spare.split.investments);
    if (
        !spare.reserveTargetMet ||
        amount < CONFIG.opportunity.thresholds.minimumOpportunityImpact
    ) {
        return [];
    }

    const annualReturn = Number(CONFIG.investmentsDomain.wealthSweep.projectedReturn || 0);
    const years = CONFIG.opportunity.investmentDeployment.projectionYears;
    const projected = roundMoney(amount * Math.pow(1 + annualReturn, years));
    const payday = getCurrentPayCycle().nextPayday;
    const whole = formatCurrencyWhole(amount);
    const fromProfile =
        typeof hasSavedProfile === "function" && hasSavedProfile();

    return [createOpportunity({
        type: OpportunityType.INVESTMENT_DEPLOYMENT,
        title: `Move ${whole} to investments this payday`,
        description:
            "Your reserve is full and bills are covered, so this cash is free to grow.",
        wealthImpact: amount,
        priority: OpportunityPriority.MEDIUM,
        confidence: CONFIG.opportunity.confidence.investmentDeployment,
        action: `Invest ${whole} by ${formatShortDate(payday)}`,
        facts: [
            { label: "Invest by", value: formatShortDate(payday) },
            { label: `In ${years} years`, value: `≈ ${formatCurrencyWhole(projected)}`, tone: "opportunity" }
        ],
        note:
            `At ${fromProfile ? "the" : "an assumed"} ${formatPercent(annualReturn)} a year` +
            `${fromProfile ? " from your profile" : ""}. Your investing share of spare cash is ` +
            `${formatPercent(spare.split.weights.investments)}.`,
        details: {
            amount,
            annualReturn,
            years,
            projected,
            investBy: payday
        }
    })];
}

// Income left over each month, without one-off windfalls.
function getRegularMonthlySurplus() {
    const flow = getWealthFlowSummary();
    const windfallThisMonth = getWindfallTransactions({ viewMonthOnly: true })
        .reduce((sum, tx) => sum + Number(tx.Amount || tx.amount || 0), 0);
    return roundMoney(flow.monthlySurplus - windfallThisMonth);
}

function detectProtectionGapOpportunities() {

    if ((appData.accounts || []).length === 0) return [];

    const position = getCapitalPosition();
    const gap = roundMoney(position.bufferShortfall);
    if (gap < CONFIG.opportunity.thresholds.minimumOpportunityImpact) {
        return [];
    }

    const targetMonths = CONFIG.protection.emergencyFundMonths;
    // Months of real costs (bills, debts, cash needs, lifestyle),
    // whatever the target is.
    const monthly = Number(position.monthlyObligations || 0) ||
        (targetMonths > 0 ? position.bufferTarget / targetMonths : 0);
    const saved = roundMoney(Math.min(position.reserveTotal, position.bufferTarget));
    const monthsSaved = monthly > 0 ? Math.floor((saved / monthly) * 10) / 10 : 0;
    const surplus = getRegularMonthlySurplus();
    const monthsToFill = surplus > 0 ? Math.ceil(gap / surplus) : null;
    const fromGoal = !!position.targetFromGoal;

    return [createOpportunity({
        type: OpportunityType.PROTECTION_GAP,
        title: "Fill your emergency fund first",
        description: fromGoal
            ? `You have ${formatCurrencyWhole(saved)} of your ${formatCurrencyWhole(position.bufferTarget)} Emergency Fund goal (about ${monthsSaved} months of costs). Until it's full, ` +
              "extra money goes here before goals or investing."
            : `You have ${monthsSaved} of a suggested ${targetMonths} months saved. Until it's full, ` +
              "extra money goes here before goals or investing.",
        wealthImpact: gap,
        priority: OpportunityPriority.HIGH,
        confidence: CONFIG.opportunity.confidence.protectionGap,
        action: `Add ${formatCurrencyWhole(gap)} to your emergency fund`,
        facts: [
            { label: "Still needed", value: formatCurrencyWhole(gap), tone: "attention" },
            monthsToFill
                ? { label: `At ${formatCurrencyWhole(surplus)} / mo`, value: `${monthsToFill} month${monthsToFill === 1 ? "" : "s"}` }
                : { label: "Left over / mo", value: "Not yet" }
        ],
        note: monthsToFill
            ? `${formatCurrencyWhole(surplus)} is what you have left over this month.`
            : "Record this month's income to see how long it will take.",
        details: {
            gap,
            saved,
            target: roundMoney(position.bufferTarget),
            monthsSaved,
            targetMonths,
            targetFromGoal: fromGoal,
            suggestedTarget: roundMoney(position.suggestedTarget || 0),
            monthlySurplus: surplus,
            monthsToFill
        }
    })];
}

// ---------- Windfall ----------

function isWindfallIncome(tx) {
    const type = String(tx["Budget Type"] || tx.budgetType || "");
    if (type !== "Income") return false;
    const policy = CONFIG.windfall;
    const category = String(tx.budgetPosition || tx["Budget Position"] || tx.Category || "").trim().toLowerCase();
    const details = String(tx.Details || tx.details || "").toLowerCase();
    if (policy.categories.some(name => name.toLowerCase() === category)) return true;
    return policy.keywords.some(word =>
        category.includes(word) || details.includes(word)
    );
}

// Windfall income from the last CONFIG.windfall.lookbackDays
// (or, with viewMonthOnly, from the month being viewed).
function getWindfallTransactions(options = {}) {
    const now = new Date();
    const oldest = now.getTime() - CONFIG.windfall.lookbackDays * DAY_MS;
    return (appData.transactions || []).filter(tx => {
        if (!isWindfallIncome(tx)) return false;
        const date = new Date(tx.Date || tx.date);
        if (isNaN(date.getTime())) return false;
        if (options.viewMonthOnly) {
            return date.getFullYear() === getViewYear() &&
                date.toLocaleString("en-US", { month: "short" }) === getViewMonth();
        }
        return date.getTime() >= oldest && date.getTime() <= now.getTime();
    });
}

// Where a windfall goes: the reserve gap first, then goals /
// debt / investing / for you. A share with nowhere to go moves
// to investing. Rounded to the centavo; investing takes the
// remainder so the parts always add up to the total.
// With { alreadyInCash: false } (a "what if I get a bonus?"
// question) the money isn't in your cash yet, so the gap it must
// fill is today's gap.
function getWindfallSplit(amount, options = {}) {
    const policy = CONFIG.windfall;
    const total = roundMoney(Math.max(0, Number(amount || 0)));
    const alreadyInCash = options.alreadyInCash !== false;

    // A received windfall already sits in your cash and counts
    // toward the reserve, so the gap it must fill is the gap
    // without it.
    let reserve = 0;
    if (policy.fillReserveFirst) {
        const position = getCapitalPosition();
        const reserveWithout = alreadyInCash
            ? Math.max(0, position.reserveTotal - total)
            : position.reserveTotal;
        const gapWithout = Math.max(
            0,
            position.bufferTarget - reserveWithout
        );
        reserve = roundMoney(Math.min(total, gapWithout));
    }

    const rest = roundMoney(total - reserve);
    const weights = {
        goals: policy.goalWeight,
        debtReduction: policy.debtWeight,
        investments: policy.investWeight,
        personal: policy.personalWeight
    };
    if (!hasDebt()) {
        weights.investments += weights.debtReduction;
        weights.debtReduction = 0;
    }
    if (!hasGoalsToFund()) {
        weights.investments += weights.goals;
        weights.goals = 0;
    }
    const goals = roundMoney(rest * weights.goals);
    const debtReduction = roundMoney(rest * weights.debtReduction);
    const personal = roundMoney(rest * weights.personal);
    const investments = roundMoney(rest - goals - debtReduction - personal);

    return { total, reserve, rest, goals, debtReduction, investments, personal, weights };
}

function getWindfallLabel(transactions) {
    const names = [...new Set(transactions.map(tx => {
        const category = String(tx.budgetPosition || tx["Budget Position"] || "").trim();
        const known = CONFIG.windfall.categories
            .find(name => name.toLowerCase() === category.toLowerCase());
        return known || "windfall";
    }))];
    return names.length === 1 ? names[0].toLowerCase() : "windfall";
}

function detectWindfallOpportunities() {

    const received = getWindfallTransactions();
    const amount = roundMoney(received.reduce(
        (sum, tx) => sum + Number(tx.Amount || tx.amount || 0), 0
    ));
    if (amount < CONFIG.windfall.minimumAmount) return [];

    const split = getWindfallSplit(amount);
    const label = getWindfallLabel(received);
    const whole = formatCurrencyWhole(amount);

    return [createOpportunity({
        type: OpportunityType.WINDFALL,
        title: `${whole} ${label}: here's a split`,
        description: split.reserve > 0
            ? "Your reserve is topped up first, then the rest is shared out."
            : "Your reserve is already full, so all of it is shared out.",
        wealthImpact: amount,
        priority: OpportunityPriority.HIGH,
        confidence: CONFIG.opportunity.confidence.windfall,
        action: `Split your ${whole} ${label}`,
        details: { ...split, label, transactionIds: received.map(tx => tx.transactionId || tx.id || "") }
    })];
}

// The windfall card is its own plan for the same cash, so the
// spare-cash cards listed in heldDuringWindfall wait while it is
// open. Investment Deployment replaces Idle Cash (same money).
function applyOpportunityOverlaps(opportunities) {
    const types = opportunities.map(item => item.type);
    const held = types.includes(OpportunityType.WINDFALL)
        ? CONFIG.opportunity.visibility.heldDuringWindfall
        : [];
    return opportunities.filter(item => {
        if (held.includes(item.type)) return false;
        if (
            item.type === OpportunityType.IDLE_CASH &&
            (types.includes(OpportunityType.INVESTMENT_DEPLOYMENT) ||
                types.includes(OpportunityType.WINDFALL))
        ) {
            return false;
        }
        return true;
    });
}

// Cards waiting for the reserve (shown under Protection Gap).
function getOpportunitiesWaitingForReserve() {
    const waiting = [];
    if (hasDebt()) waiting.push("Debt Reduction");
    waiting.push("Investment Deployment");
    return waiting;
}


/*
AI-016: Opportunities must respect Wealth State.
While protection requirements are unmet, every opportunity
type listed in CONFIG.opportunity.visibility
.suppressDuringProtectionGap is held back (Protect First).
*/
function applyProtectionGapHold(opportunities) {

    if (
        getWealthState() !==
        AdvisorStates.PROTECTION_GAP
    ) {
        return opportunities;
    }

    const suppressed =
        CONFIG.opportunity.visibility
            .suppressDuringProtectionGap;

    return opportunities.filter(item =>
        !suppressed.includes(item.type)
    );
}

function getDetectedOpportunities() {

    return applyProtectionGapHold(applyOpportunityOverlaps([

        ...detectProtectionGapOpportunities(),

        ...detectWindfallOpportunities(),

        ...detectGoalCompletionOpportunities(),

        ...detectCapitalReleaseOpportunities(),

        ...detectDebtReductionOpportunities(),

        ...detectInvestmentDeploymentOpportunities(),

        ...detectIdleCashOpportunities()

    ]));

}

function debugOpportunityEngine() {

    console.group(
        "Opportunity Engine"
    );

    console.log(
        "Capital",
        getOpportunityCapital()
    );

    console.log(
        "Detected",
        getDetectedOpportunities()
    );

    console.log(
        "Ranked",
        getRankedOpportunities()
    );

    console.groupEnd();

}
