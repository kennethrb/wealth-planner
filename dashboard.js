

function getAssetClassTotals() {
    const totals = {};
    appData.accounts.forEach(account => {
        if (account.netWorthType !== "Asset") {
            return;
        }
        const assetClass = account.assetClass || "Unclassified";
        const balance = Number(account.currentBalance || account.balance || 0);
        totals[assetClass] = (totals[assetClass] || 0) + balance;
    });
    return totals;
}

function getAssetAllocation() {
    const totals = getAssetClassTotals();
    const totalAssets = Object.values(totals).reduce((sum, value) => sum + value, 0);
    const allocation = {};
    Object.entries(totals).forEach(([assetClass, value]) => {
        allocation[assetClass] = {
            amount: value,
            percent: totalAssets > 0 ? Number(
                ((value / totalAssets) * 100).toFixed(1)) : 0
        };
    });
    return allocation;
}

function loadAssetAllocationAdvisor() {

    const container =
        document.getElementById(
            "assetAllocationAdvisor"
        );

    if (!container) {
        return;
    }

    const recommendation =
        getAssetAllocationRecommendation();

    container.innerHTML = `
        <div class="card">

            <h2>${icon("target")} Asset Allocation Advisor</h2>

            <div class="metric-row">
                <span>Status</span>
                <strong>
                    ${recommendation.title}
                </strong>
            </div>

            <div class="metric-row">
                <span>Current Cash</span>
                <strong>
                    ${recommendation.currentPercent}%
                </strong>
            </div>

            <div class="metric-row">
                <span>Target Cash</span>
                <strong>
                    ${recommendation.targetPercent}%
                </strong>
            </div>

            <div class="metric-row">
                <span>Cash Above Target Mix</span>
                <strong>
                    ${formatCurrency(
                        recommendation.excessCash
                    )}
                </strong>
            </div>

        </div>
    `;
}




async function loadNetWorth() {

    let assets = 0,
        liabilities = 0;
    appData.accounts.forEach(account => {
        const balance = Number(account.currentBalance || account.balance || 0);
        if (account.netWorthType === "Asset") assets += balance;
        if (account.netWorthType === "Liability") liabilities += balance;
    });
    const netWorth = assets - liabilities;

    // Big number, change over the chosen range and the chart
    // (premium.js). The eye hides every amount in the app.
    document.getElementById("networth").innerHTML =
        typeof renderNetWorthHero === "function"
            ? renderNetWorthHero(netWorth, assets, liabilities)
            : `<div class="networth-strip-value">${formatCurrencyWhole(netWorth)}</div>`;
    if (typeof updateBalanceToggles === "function") updateBalanceToggles();
}

// ==================== ONE ADVISOR ====================
//
// The dashboard's single advisor (roadmap phase 4). It leads
// with the one action that matters most, then the numbers that
// back it, then everything else on request. Open
// recommendations and advisor results render into
// #advisorReview, below the Monthly Plan.

// The saved, still-open recommendation behind the headline, so
// Done / Later / Skip update the same record as the list below.
function getOpenHeadlineRecord(headline) {
    const title = String(headline || "").trim();
    if (!title || typeof getAdvisorMemoryHistory !== "function") return null;
    return getAdvisorMemoryHistory()
        .filter(record =>
            (record.status || AdvisorMemoryStatus.PENDING) === AdvisorMemoryStatus.PENDING &&
            String(record.recommendation || "").trim() === title
        )
        .sort((a, b) => String(b.createdDate).localeCompare(String(a.createdDate)))[0] || null;
}

function getAdvisorModeTone(mode) {
    if (mode === "PROTECTION MODE") return "risk";
    if (mode === "CAUTION MODE") return "attention";
    return "info";
}

function formatPayday(date) {
    return formatShortDate(date);
}

// Third tile: the reserve gap while the emergency target isn't
// met, otherwise the capital that can be put to work.
function getAdvisorThirdTile() {
    const capital = getCapitalPosition();
    if (capital.bufferShortfall > 0) {
        return {
            label: "Reserve Gap",
            value: formatCurrencyWhole(capital.bufferShortfall),
            note: `to ${CONFIG.protection.emergencyFundMonths} months`,
            tone: "attention"
        };
    }
    return {
        label: "Spare Cash",
        value: formatCurrencyWhole(getSpareCash().amount),
        note: "reserve target met",
        tone: "opportunity"
    };
}

// After Done / Later / Skip the buttons give way to a note on
// what was chosen and when its result is measured.
function renderAdvisorDecisionNote(headline) {
    const title = String(headline || "").trim();
    if (!title || typeof getAdvisorMemoryHistory !== "function") return "";
    const record = getAdvisorMemoryHistory()
        .filter(item =>
            String(item.recommendation || "").trim() === title &&
            isAwaitingMeasurement(item)
        )
        .sort((a, b) => String(b.statusDate).localeCompare(String(a.statusDate)))[0];
    if (!record) return "";
    const labels = {
        COMPLETED: "Marked done",
        DEFERRED: "Moved to later",
        IGNORED: "Skipped"
    };
    const due = getMeasurementDueDate(record);
    return `<div class="advisor-decision-note">
        ${labels[record.status] || escapeHtml(record.status)}${due ? ` · result measured ${formatShortDate(due)}` : ""}
    </div>`;
}

// ---------- Do it now ----------
// The advice gets a button that does it: the transfer is filled
// in (amount, from, to) and only needs a tap on Save. Saving it
// marks the advice Done. Advice with nothing to fill in (save
// more, wait) has no button.

// The account most Savings moves came from in the last 90 days,
// else the biggest everyday account (not protected, not owed).
function getUsualFundingAccountId() {
    const accounts = (appData.accounts || []).filter(a => a.active !== false);
    const since = Date.now() - 90 * 24 * 60 * 60 * 1000;
    const counts = {};
    (appData.transactions || []).forEach(tx => {
        const type = tx.budgetType || tx["Budget Type"];
        if (type !== "Savings") return;
        const time = typeof getActivityTime === "function" ? getActivityTime(tx) : Date.parse(tx.Date);
        if (time < since) return;
        const id = tx.accountId || tx["Account ID"];
        if (id) counts[id] = (counts[id] || 0) + 1;
    });
    const usual = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
    if (usual && accounts.some(a => a.accountId === usual)) return usual;
    const everyday = accounts
        .filter(a => a.netWorthType !== "Liability" && a.protected !== true)
        .sort((a, b) => Number(b.currentBalance || 0) - Number(a.currentBalance || 0))[0];
    return everyday ? everyday.accountId : "";
}

// What the button does for this headline, or null.
function getAdviceAction(headline) {
    const title = String(headline || "").trim();
    const goalPlan = window.qaGoalFundingOptimizer;

    // "Fund Japan Trip with ₱15,500": move the money to the goal.
    if (goalPlan && goalPlan.priorityAction === title && goalPlan.suggestedFunding > 0) {
        const goal = (appData.goals || []).find(g => g.goal === goalPlan.goal);
        if (!goal) return null;
        const amount = Math.round(Number(goalPlan.suggestedFunding) * 100) / 100;
        const account = typeof getGoalLinkedAccount === "function" ? getGoalLinkedAccount(goal) : null;
        if (account && account.netWorthType !== "Liability") {
            return {
                kind: "move",
                label: `Move ${formatCurrencyWhole(amount)} now`,
                budgetType: "Savings",
                amount,
                details: `${goal.goal} goal`,
                fromAccountId: getUsualFundingAccountId(),
                toAccountId: account.accountId
            };
        }
        if (account) {
            return {
                kind: "move",
                label: `Pay ${formatCurrencyWhole(amount)} now`,
                budgetType: "Debt",
                amount,
                details: `${goal.goal} payment`,
                fromAccountId: getUsualFundingAccountId(),
                toAccountId: account.accountId
            };
        }
        // A Tracked goal has no account: update what's saved.
        return { kind: "goal", label: `Update ${goal.goal}`, goalId: goal.goalId };
    }

    // Below the emergency target: top up the emergency account.
    if (title === "Build Emergency Reserve") {
        const reserveGoal = (appData.goals || []).find(g =>
            String(g.protectionRole || "").toUpperCase() === "EMERGENCY" && g.goalAccountId);
        const toAccountId = reserveGoal?.goalAccountId ||
            (appData.accounts || []).find(a => a.protected === true && a.netWorthType !== "Liability")?.accountId;
        if (!toAccountId) return null;
        // The amount still needed, from the Protection Gap numbers
        // the engine already worked out; editable before saving.
        // Only money the protection layer doesn't need: never the
        // bills, the buffer or what you'll live on until payday. The
        // full gap stays in the progress ring above the button.
        const plan = getReserveTopUpPlan();
        if (plan && !plan.canAddNow) {
            return { kind: "wait", label: plan.waitText, plan };
        }
        const amount = plan ? plan.amount : 0;
        return {
            kind: "move",
            label: amount > 0 ? `Add ${formatCurrencyWhole(amount)} now` : "Add to your emergency fund",
            budgetType: "Savings",
            amount,
            details: "Emergency fund top-up",
            fromAccountId: plan ? plan.fromAccountId : getUsualFundingAccountId(),
            toAccountId
        };
    }

    // Spare cash to put to work: show where it can go.
    if (title === "Deploy Available Capital" && document.getElementById("advisorOpportunities")?.children.length) {
        return { kind: "scroll", label: "See where it can go", target: "advisorOpportunities" };
    }

    return null;
}

// ---------- How much to add to the emergency fund now ----------
//
// The reserve gap can be far bigger than the money you can spare
// today (₱217,182 to go with ₱11,993 safe to spend). The button
// only suggests what is free right now:
//   Safe to Spend (already after bills and the buffer)
//   less what you usually spend until payday, and never more than
//   half of Safe to Spend
//   capped by what the account it comes from can give, and by the gap
// rounded down to the nearest 100. Less than the smallest useful
// amount: no button, just "Nothing spare this time. Next payday:
// add ₱X", where X is your payday share of what you usually have
// left over each month. Display only: the engines' gap is unchanged.

const RESERVE_TOP_UP_STEP = 100;

// What you usually spend a day on everyday things (bills are
// already set aside), from the last 60 days of expenses.
function getUsualDailySpend() {
    const days = 60;
    const since = Date.now() - days * 24 * 60 * 60 * 1000;
    const total = (appData.transactions || []).reduce((sum, tx) => {
        const type = tx.budgetType || tx["Budget Type"];
        if (type !== "Expense") return sum;
        if (tx.recurringBillId || tx["Recurring Bill ID"]) return sum;
        const position = String(tx.budgetPosition || tx["Budget Position"] || "");
        if (/balance adjustment/i.test(position)) return sum;
        const time = typeof getActivityTime === "function" ? getActivityTime(tx) : Date.parse(tx.Date);
        if (!(time >= since)) return sum;
        return sum + Math.abs(Number(tx.Amount || tx.amount || 0));
    }, 0);
    return total / days;
}

function getReserveTopUpPlan() {
    const gapItem = typeof getRankedOpportunities === "function"
        ? getRankedOpportunities().find(item => item.type === "PROTECTION_GAP")
        : null;
    const gap = Number(gapItem?.details?.gap || 0);
    if (!(gap > 0)) return null;

    const brief = window.qaExecutiveBrief;
    const safe = Math.max(0, typeof getSafeToSpend === "function"
        ? Number(getSafeToSpend().safeToSpend || 0)
        : Number(brief?.safeToSpend || 0));
    const cycle = typeof getCurrentPayCycle === "function" ? getCurrentPayCycle() : null;
    const days = Math.max(1, Number(cycle?.daysRemaining) || 1);
    const keepForSpending = Math.max(getUsualDailySpend() * days, safe / 2);
    const free = Math.max(0, safe - keepForSpending);

    const fromAccountId = getUsualFundingAccountId();
    const funds = typeof getAvailableToMove === "function" ? getAvailableToMove(fromAccountId) : null;
    const accountCanGive = funds ? funds.available : free;
    const round = value => Math.floor(Math.max(0, value) / RESERVE_TOP_UP_STEP) * RESERVE_TOP_UP_STEP;
    const amount = round(Math.min(gap, free, accountCanGive));
    const minimum = Number(CONFIG?.opportunity?.thresholds?.minimumOpportunityImpact || 1000);

    // Next payday: your share of what's usually left each month.
    const surplus = typeof getRegularMonthlySurplus === "function" ? Number(getRegularMonthlySurplus() || 0) : 0;
    const paydays = typeof getPaydayDays === "function" ? getPaydayDays().length : 1;
    const nextAmount = round(Math.min(gap, surplus / Math.max(1, paydays)));
    const nextPayday = cycle?.nextPayday ? new Date(cycle.nextPayday) : null;
    const when = cycle?.irregular || !nextPayday
        ? "When money comes in"
        : `Next payday${typeof formatShortDate === "function" ? ` (${formatShortDate(nextPayday)})` : ""}`;
    const waitText = nextAmount >= minimum
        ? `Nothing spare this time. ${when}: add ${formatCurrencyWhole(nextAmount)}.`
        : `Nothing spare this time. ${when}, the advisor will suggest an amount.`;

    return {
        gap,
        safeToSpend: safe,
        keepForSpending: Math.round(keepForSpending),
        free: Math.round(free),
        fromAccountId,
        accountCanGive,
        amount,
        canAddNow: amount >= Math.min(minimum, gap),
        nextAmount,
        waitText
    };
}

// The advice record that saving the filled-in transfer marks Done.
let pendingAdviceRecordId = null;

function runAdviceAction(recordId) {
    const advisor = window.qaWealthBrief;
    const action = advisor ? getAdviceAction(advisor.headline) : null;
    if (!action || action.kind === "wait") return;
    if (action.kind === "scroll") {
        scrollToCardStart(action.target, 24);
        return;
    }
    if (action.kind === "goal") {
        if (typeof openGoalModal === "function") openGoalModal();
        if (typeof editGoal === "function") editGoal(action.goalId);
        return;
    }
    openPrefilledActivity(action);
    pendingAdviceRecordId = recordId || null;
}

function renderAdviceActionButton(record, headline) {
    const action = getAdviceAction(headline);
    if (!action) return "";
    // Nothing to move now: say when instead of a button that can't
    // be used.
    if (action.kind === "wait") {
        return `<p class="advice-wait">${icon("calendar-days", "ico-sm")}<span>${escapeHtml(action.label)}</span></p>`;
    }
    const id = record ? escapeHtml(record.recommendationId) : "";
    return `<button type="button" class="btn-primary advice-do-it" onclick="runAdviceAction('${id}')">
        ${icon(action.kind === "scroll" ? "arrow-down" : "arrow-right")}<span>${escapeHtml(action.label)}</span>
    </button>`;
}

// The advice as one sentence you can act on: "Fund Japan Trip
// with ₱15,500.00" reads "Move ₱15,500 to your Japan Trip". The
// stored headline stays as it is (Advisor Memory matches it).
function getAdviceTitle(headline) {
    const action = getAdviceAction(headline);
    const goalPlan = window.qaGoalFundingOptimizer;
    if (action && action.kind === "move" && goalPlan && goalPlan.priorityAction === String(headline || "").trim()) {
        const verb = action.budgetType === "Debt" ? "Pay" : "Move";
        const to = action.budgetType === "Debt" ? "toward" : "to your";
        return `${verb} ${formatCurrencyWhole(action.amount)} ${to} ${goalPlan.goal}`;
    }
    return wholePesoText(plainText(headline));
}

// Why, in pesos, for a goal the spare cash can finish: how much
// sooner, and what the monthly amount is free for afterwards.
function getAdviceReason(headline) {
    const goalPlan = window.qaGoalFundingOptimizer;
    if (!goalPlan || goalPlan.priorityAction !== String(headline || "").trim()) return "";
    const goal = (appData.goals || []).find(g => g.goal === goalPlan.goal);
    if (!goal) return "";
    const monthly = Number(goal.monthlyContribution || 0);
    if (!goalPlan.completable) {
        return `It's the goal closest to done. This brings it ${formatCurrencyWhole(goalPlan.suggestedFunding)} nearer.`;
    }
    if (monthly <= 0) return "That finishes the goal today with spare cash you already have.";
    const months = Math.ceil(Number(goalPlan.remaining || 0) / monthly);
    const early = months > 1 ? `, about ${months} months early,` : "";
    return `That finishes the goal today${early} and frees ${formatCurrencyWhole(monthly)} a month for your other goals.`;
}

// Under the advice: one Do-it button with the amount on it, and
// a quiet ··· beside it that holds Later, Already done and Skip.
// "Why this" is the row at the bottom of the card. Advice with
// nothing to fill in keeps Done / Later / Skip.
function renderAdviceButtons(record, headline) {
    const note = renderAdvisorDecisionNote(headline);
    if (!record && note) return note;
    const action = getAdviceAction(headline);
    if (!action) return renderAdvisorDecisionButtons(record, headline);
    // The payday reminder (paydayRitual.js) sits in the ··· menu
    // too, so the card keeps one main button.
    const reminder = typeof renderPaydayReminderButton === "function"
        ? renderPaydayReminderButton(headline).replace('class="advisor-decision', 'role="menuitem" class="advice-more-item')
        : "";
    if (!record && !reminder) return renderAdviceActionButton(record, headline);
    const id = record ? escapeHtml(record.recommendationId) : "";
    const choices = record ? `
                    <button type="button" role="menuitem" onclick="updateAdvisorStatus('${id}', AdvisorMemoryStatus.DEFERRED)">${icon("clock", "ico-sm")} Later</button>
                    <button type="button" role="menuitem" onclick="updateAdvisorStatus('${id}', AdvisorMemoryStatus.COMPLETED)">${icon("check", "ico-sm")} Already done</button>
                    <hr>
                    <button type="button" role="menuitem" onclick="updateAdvisorStatus('${id}', AdvisorMemoryStatus.IGNORED)">${icon("x", "ico-sm")} Skip this advice</button>` : "";
    return `<div class="advice-actions">
            ${renderAdviceActionButton(record, headline)}
            <div class="advice-more">
                <button type="button" class="advice-more-btn" aria-haspopup="menu" aria-expanded="false"
                    aria-label="More choices" onclick="toggleAdviceMore(event)">${icon("ellipsis")}</button>
                <div class="advice-more-menu" role="menu" hidden>
                    ${reminder}${reminder && record ? "<hr>" : ""}${choices}
                </div>
            </div>
        </div>`;
}

function toggleAdviceMore(event, force) {
    event?.stopPropagation?.();
    const wrap = document.querySelector("#wealthAdvisor .advice-more");
    if (!wrap) return;
    const button = wrap.querySelector(".advice-more-btn");
    const menu = wrap.querySelector(".advice-more-menu");
    const open = typeof force === "boolean" ? force : menu.hidden;
    menu.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
    if (open) menu.querySelector("button")?.focus();
}

// Close the ··· menu on a tap anywhere else or on Escape.
document.addEventListener("click", event => {
    if (!event.target.closest?.(".advice-more")) toggleAdviceMore(null, false);
});
document.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    const menu = document.querySelector("#wealthAdvisor .advice-more-menu");
    if (menu && !menu.hidden) {
        toggleAdviceMore(null, false);
        document.querySelector("#wealthAdvisor .advice-more-btn")?.focus();
    }
});

// The advisor's confidence in words, with three dots, instead of
// a "100% sure" percentage. The number stays in Why this.
function renderAdviceMatch(confidence) {
    const value = Number(confidence) || 0;
    const level = value >= 80 ? 3 : value >= 60 ? 2 : 1;
    const words = level === 3 ? "Strong match" : level === 2 ? "Good match" : "Early read";
    const dots = [1, 2, 3].map(n => `<i class="${n <= level ? "on" : ""}"></i>`).join("");
    return `<span class="advice-match"><span class="advice-match-dots" aria-hidden="true">${dots}</span>${tapLabel(words, "confidence")}</span>`;
}

function renderAdvisorDecisionButtons(record, headline) {
    if (!record) return renderAdvisorDecisionNote(headline);
    const id = escapeHtml(record.recommendationId);
    const hasAction = !!getAdviceAction(headline);
    // With a Do-it button above, Done is a quiet "I already did it".
    return `<div class="advisor-decision-buttons${hasAction ? " has-action" : ""}">
        <button class="advisor-decision${hasAction ? "" : " primary"}"
            onclick="updateAdvisorStatus('${id}', AdvisorMemoryStatus.COMPLETED)">${icon("check")} ${hasAction ? "Already done" : "Done"}</button>
        <button class="advisor-decision"
            onclick="updateAdvisorStatus('${id}', AdvisorMemoryStatus.DEFERRED)">Later</button>
        <button class="advisor-decision"
            onclick="updateAdvisorStatus('${id}', AdvisorMemoryStatus.IGNORED)">Skip</button>
    </div>`;
}

function renderAdvisorDetails(advisor, executiveBrief) {
    const narrative = advisor.narrative || {};
    const factors = advisor.confidenceBreakdown?.factors || [];
    // Each driver: its status icon in front, in the colour of its
    // meaning (UI_DNA: blue healthy, amber watch, red risk).
    const statusIcon = status =>
        icon(status === "GOOD" ? "circle-check" : status === "FAIR" ? "clock" : "triangle-alert", "ico-sm");
    const statusTone = status =>
        status === "GOOD" ? "info" : status === "FAIR" ? "attention" : "risk";
    const statusWord = status =>
        status === "GOOD" ? "Good" : status === "FAIR" ? "Watch" : "Risk";

    return `
        <div class="advisor-section-card">
            <div class="advisor-section-title"> ${icon("trending-up")} Wealth Impact </div>
            <div class="advisor-section-text"> ${narrative.wealthImpact || "No impact available"} </div>
        </div>
        <div class="advisor-section-card">
            <div class="advisor-section-title"> ${icon("triangle-alert")} Risk If Ignored </div>
            <div class="advisor-section-text"> ${narrative.riskIfIgnored || "No risk available"} </div>
        </div>
        ${narrative.alternativeActions?.length ? `
        <div class="advisor-section-card">
            <div class="advisor-section-title"> ${icon("shuffle")} Alternative Actions </div>
            ${narrative.alternativeActions.map(action => `<div class="advisor-alt-item"> ${action} </div>`).join("")}
        </div>` : ""}
        <div class="advisor-section-card">
            <div class="advisor-section-title"> ${icon("circle-check")} Confidence Drivers </div>
            ${factors.length
                ? factors.map(factor => `
                    <div class="advisor-driver tone-${statusTone(factor.status)}">
                        <span class="advisor-driver-icon" role="img" aria-label="${statusWord(factor.status)}">${statusIcon(factor.status)}</span>
                        <span class="advisor-driver-text">${factor.message}</span>
                    </div>`).join("")
                : `<div class="advisor-section-text">No confidence factors available</div>`}
        </div>
        <div class="advisor-mini-grid">
            <div class="advisor-mini-card">
                <div class="advisor-mini-label"> Opportunities </div>
                <div class="advisor-mini-value"> ${executiveBrief.opportunities} </div>
            </div>
            <div class="advisor-mini-card">
                <div class="advisor-mini-label"> Risks </div>
                <div class="advisor-mini-value"> ${executiveBrief.risks} </div>
            </div>
        </div>
        ${renderAdvisorImpact(advisor.projectedImpact)}
    `;
}

// "What this could add": the 3-year figure in green (wealth
// impact), or a plain grey line when there is nothing to add yet.
function renderAdvisorImpact(text) {
    const raw = String(text || "").replace(/\s+/g, " ").trim();
    const match = raw.match(/Potential 3-Year Wealth Benefit:\s*(₱[\d,]+(?:\.\d+)?)/);
    const value = match
        ? `<div class="impact-value has-impact">${escapeHtml(wholePesoText(match[1]))} <span>in 3 years</span></div>`
        : `<div class="impact-value">${escapeHtml(plainText(raw) || "No spare cash to put to work yet.")}</div>`;
    return `<div class="advisor-impact">
            <div class="impact-label">${icon("trending-up", "ico-sm")} What this could add</div>
            ${value}
        </div>`;
}

// Live one-line summaries on the Advisor Details rows, so each
// row says something useful before it is opened.
function renderAdvisorDetailHints(executiveBrief, cycle, third) {
    const setHint = (id, text, figure) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.textContent = text;
        // Kept on the hint too, so every row's figure can be checked.
        if (el.dataset) el.dataset.figure = figure && figure.value ? figure.value : "";
        setDetailFigure(el, figure);
    };
    const billsDue = getOutstandingCycleBills()
        .reduce((sum, bill) => sum + Number(bill.defaultAmount || 0), 0);

    setHint("hint-safeToSpend", "After bills and buffer",
        { value: formatCurrencyWhole(executiveBrief.safeToSpend) });
    setHint("hint-payCycle", cycle.irregular ? "Bills covered for 30 days" : `Next payday ${formatPayday(cycle.nextPayday)}`,
        { value: String(cycle.daysRemaining), caption: cycle.daysRemaining === 1 ? "day left" : "days left" });
    const dueWhen = cycle.irregular ? "in the next 30 days" : "before payday";
    setHint("hint-upcomingBills", billsDue > 0 ? `Due ${dueWhen}` : `Nothing due ${dueWhen}`,
        billsDue > 0 ? { value: formatCurrencyWhole(billsDue), tone: "attention" } : null);
    setHint("hint-bufferVsInvest",
        `${third.label}: ${third.value}`);

    // One spare-cash figure, shown the same on every card that
    // deploys it.
    const spare = formatCurrencyWhole(getSpareCash().amount);
    const hasSpare = getSpareCash().amount > 0;
    const spareText = hasSpare ? "Spare cash to put to work" : "No spare cash yet";
    const spareFigure = hasSpare ? { value: spare } : null;
    setHint("hint-paydayPlan", spareText, spareFigure);
    setHint("hint-cashFlow", spareText, spareFigure);
    setHint("hint-wealthSweep", spareText, spareFigure);
}

// The key number of a Details row, on the right of its summary
// (₱65,880, or 14 "days left"). null clears it.
function setDetailFigure(hintEl, figure) {
    const summary = hintEl && hintEl.closest ? hintEl.closest("summary") : null;
    if (!summary) return;
    let el = summary.querySelector(".detail-item-figure");
    if (!figure || !figure.value) {
        if (el) el.remove();
        summary.classList.remove("has-figure");
        return;
    }
    if (!el) {
        el = document.createElement("span");
        el.className = "detail-item-figure";
        summary.appendChild(el);
    }
    el.classList.toggle("tone-attention", figure.tone === "attention");
    el.innerHTML = `<span class="detail-item-figure-value">${escapeHtml(figure.value)}</span>${figure.caption ? `<small>${escapeHtml(figure.caption)}</small>` : ""}`;
    summary.classList.add("has-figure");
}

function loadAdvisorDashboard() {
    const container = document.getElementById("wealthAdvisor");
    if (!container) return;
    const advisor = loadMonthlyWealthBrief();
    const executiveBrief = window.qaExecutiveBrief;
    const narrative = advisor.narrative || {};
    const cycle = getCurrentPayCycle();
    const third = getAdvisorThirdTile();
    const record = getOpenHeadlineRecord(advisor.headline);
    const mode = executiveBrief.currentMode;

    container.innerHTML = `<div class="card wealth-advisor-premium advisor-hero">
        <div class="card-header">
            <span class="advisor-mode advisor-mode-${getAdvisorModeTone(mode)}">
                ${escapeHtml(plainMode(mode))}
            </span>
            ${helpButton("moneyModes")}
        </div>
        <div class="advisor-hero-label"> Do this next </div>
        <div class="advisor-hero-title"> ${escapeHtml(getAdviceTitle(advisor.headline))} </div>
        <div class="advisor-hero-why"> ${escapeHtml(getAdviceReason(advisor.headline) || plainText(narrative.reason || advisor.advisorReason || ""))} </div>

        ${typeof renderHeadlineReserveProgress === "function" ? renderHeadlineReserveProgress() : ""}

        ${renderAdviceButtons(record, advisor.headline)}

        ${renderFold(
            "advisorWhy",
            `<span class="advice-why-row"><span>Why this</span>${renderAdviceMatch(executiveBrief.confidence)}</span>`,
            renderAdvisorDetails(advisor, executiveBrief)
        )}
    </div>
    ${typeof renderSafeToSpendCard === "function" ? renderSafeToSpendCard(executiveBrief, cycle, third) : ""}`;

    // Ask your advisor: its own card under the advice on Home,
    // and the chat sheet the Ask button opens on every tab.
    const askCard = document.getElementById("askAdvisorCard");
    if (askCard && typeof renderAskHomeCard === "function") askCard.innerHTML = renderAskHomeCard();
    if (typeof renderAskSheet === "function") renderAskSheet();

    renderAdvisorDetailHints(executiveBrief, cycle, third);

    if (typeof renderOpportunityCards === "function") renderOpportunityCards();

    const review = document.getElementById("advisorReview");
    if (review) {
        review.innerHTML = `<div class="card advisor-review-card">
            <div class="card-header">
                <h2>${icon("folder")} Your Recommendations</h2>
                ${helpButton("recommendations")}
            </div>
            ${renderAdvisorMemorySections()}
        </div>`;
    }
}

// ---------- Quick actions (under the advisor card) ----------

function quickPayBill() {
    scrollToCardStart(
        document.getElementById("billExecutionQueue")?.children.length
            ? "billExecutionQueue"
            : "billsSection",
        24
    );
}

// quickAskAdvisor() opens the Ask your advisor sheet (tabs.js).
// askAdvisorQuestion() and the answers live in askAdvisor.js.

