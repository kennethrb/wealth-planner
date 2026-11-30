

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

    console.log("NETWORTH ACCOUNTS");
    console.table(
        appData.accounts.map(a => ({
            name: a.accountName,
            type: a.netWorthType,
            balance: a.currentBalance
        }))
    );
    let assets = 0,
        liabilities = 0;
    appData.accounts.forEach(account => {
        const balance = Number(account.currentBalance || account.balance || 0);
        if (account.netWorthType === "Asset") assets += balance;
        if (account.netWorthType === "Liability") liabilities += balance;
    });
    const netWorth = assets - liabilities;
    const isNegative = netWorth < 0;

        
    console.log({
        assets,
        liabilities,
        netWorth
    });

    
    // Net worth sits below the advisor's decisions (UI DNA:
    // decision first, metric underneath). The eye hides every
    // amount in the app, like a banking app's balance card.
    document.getElementById("networth").innerHTML = `
    <div class="networth-strip ${isNegative ? 'negative' : 'positive'}">
      <div class="networth-strip-top">
        <span class="networth-strip-label">Net Worth${helpButton("netWorth", { inline: true })}</span>
        <span class="networth-strip-tools">
          <button type="button" class="balance-toggle" data-balance-toggle onclick="toggleBalances()" aria-pressed="false" aria-label="Hide balances">
            <span class="balance-toggle-icon">${icon("eye")}</span><span class="balance-toggle-label">Hide</span>
          </button>
        </span>
      </div>
      <div class="networth-strip-value">${formatCurrency(netWorth)}</div>
      <div class="networth-details">
        <span>Assets <strong>${formatCurrency(assets)}</strong></span>
        <span>Owed <strong>${formatCurrency(liabilities)}</strong></span>
      </div>
    </div>
  `;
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

function renderAdvisorDecisionButtons(record, headline) {
    if (!record) return renderAdvisorDecisionNote(headline);
    const id = escapeHtml(record.recommendationId);
    return `<div class="advisor-decision-buttons">
        <button class="advisor-decision primary"
            onclick="updateAdvisorStatus('${id}', AdvisorMemoryStatus.COMPLETED)">${icon("check")} Done</button>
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
    const setHint = (id, text) => {
        const el = document.getElementById(id);
        if (el) el.textContent = text;
    };
    const billsDue = getOutstandingCycleBills()
        .reduce((sum, bill) => sum + Number(bill.defaultAmount || 0), 0);

    setHint("hint-safeToSpend",
        `${formatCurrencyWhole(executiveBrief.safeToSpend)} after bills and buffer`);
    setHint("hint-payCycle",
        `Next payday ${formatPayday(cycle.nextPayday)} · ${cycle.daysRemaining} days left`);
    setHint("hint-upcomingBills",
        `${formatCurrencyWhole(billsDue)} due before payday`);
    setHint("hint-bufferVsInvest",
        `${third.label}: ${third.value}`);

    // One spare-cash figure, shown the same on every card that
    // deploys it.
    const spare = formatCurrencyWhole(getSpareCash().amount);
    const spareHint = getSpareCash().amount > 0
        ? `${spare} spare cash to put to work`
        : "No spare cash yet";
    setHint("hint-paydayPlan", spareHint);
    setHint("hint-cashFlow", spareHint);
    setHint("hint-wealthSweep", spareHint);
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
                ● ${escapeHtml(plainMode(mode))}${advisor.advisorObjective ? ` · ${escapeHtml(plainText(advisor.advisorObjective))}` : ""}
            </span>
            ${helpButton("moneyModes")}
        </div>
        <div class="advisor-hero-label"> Do this next </div>
        <div class="advisor-hero-title"> ${escapeHtml(wholePesoText(plainText(advisor.headline)))} </div>
        <div class="advisor-hero-why"> ${plainText(narrative.reason || advisor.advisorReason || "")} </div>

        <div class="advisor-kpis">
            <div class="advisor-kpi">
                <div class="advisor-kpi-label">${labelWithHelp("Safe to Spend", "safeToSpend")}</div>
                <div class="advisor-kpi-value tone-info"> ${formatCurrencyWhole(executiveBrief.safeToSpend)} </div>
                <div class="advisor-kpi-note"> until payday </div>
            </div>
            <div class="advisor-kpi">
                <div class="advisor-kpi-label">${labelWithHelp("Next Payday", "payCycle")}</div>
                <div class="advisor-kpi-value tone-info"> ${formatPayday(cycle.nextPayday)} </div>
                <div class="advisor-kpi-note"> ${cycle.daysRemaining} days left </div>
            </div>
            <div class="advisor-kpi">
                <div class="advisor-kpi-label">${labelWithHelp(third.label, third.label === "Reserve Gap" ? "reserveGap" : "spareCash")}</div>
                <div class="advisor-kpi-value tone-${third.tone}"> ${third.value} </div>
                <div class="advisor-kpi-note"> ${third.note} </div>
            </div>
        </div>

        ${typeof renderHeadlineReserveProgress === "function" ? renderHeadlineReserveProgress() : ""}

        ${renderAdvisorDecisionButtons(record, advisor.headline)}

        ${renderFold(
            "advisorWhy",
            `<span>${labelWithHelp(`Why, impact and risk · confidence ${executiveBrief.confidence}%`, "confidence")}</span>`,
            renderAdvisorDetails(advisor, executiveBrief)
        )}
    </div>`;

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

