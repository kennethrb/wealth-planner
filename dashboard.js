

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

            <h2>🎯 Asset Allocation Advisor</h2>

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
                <span>Excess Cash</span>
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

    
    document.getElementById("networth").innerHTML = `
    <div class="networth-banner ${isNegative ? 'negative' : 'positive'}">
    <div class="card-header">
        <h2> 💎 Net Worth </h2>
        <button class="info-button" onclick="showFeatureGuide('networth')"> ? </button>
    </div>
      <div class="big-amount">${formatCurrency(netWorth)}</div>
      <div class="networth-details">
        <span>Assets: <strong>${formatCurrency(assets)}</strong></span>
        <span>Liabilities: <strong>${formatCurrency(liabilities)}</strong></span>
      </div>
    </div>
  `;
}

function loadAdvisorDashboard() {
    const container = document.getElementById("wealthAdvisor");
    if (!container) return;
    const advisor = loadMonthlyWealthBrief();
    const executiveBrief =
        window.qaExecutiveBrief;
    const narrative =
        advisor.narrative || {};
    const confidenceBreakdown =
        advisor.confidenceBreakdown;
    container.innerHTML = ` <div class="card wealth-advisor-premium">
        <div class="card-header">
            <h2>🧠 Wealth Advisor</h2>
            <button class="info-button" onclick="showFeatureGuide('wealthAdvisor')"> ? </button>
        </div>
        <div class="advisor-recommendation">
            <div class="advisor-recommendation-label"> Recommended Action </div>
            <div class="advisor-recommendation-title"> ${advisor.headline} </div>
        </div>
        <div class="advisor-impact">
            <div class="impact-label"> Safe To Spend </div>
            <div class="impact-value"> ${formatCurrency( executiveBrief.safeToSpend )} </div>
        </div>
        <div class="advisor-mini-grid">
            <div class="advisor-mini-card">
                <div class="advisor-mini-label"> Current Mode </div>
                <div class="advisor-mini-value"> ${executiveBrief.currentMode} </div>
            </div>
            <div class="advisor-mini-card">
                <div class="advisor-mini-label"> Confidence </div>
                <div class="advisor-mini-value"> ${executiveBrief.confidence}% </div>
            </div>
            <div class="advisor-mini-card">
                <div class="advisor-mini-label"> Opportunities </div>
                <div class="advisor-mini-value"> ${executiveBrief.opportunities} </div>
            </div>
            <div class="advisor-mini-card">
                <div class="advisor-mini-label"> Risks </div>
                <div class="advisor-mini-value"> ${executiveBrief.risks} </div>
            </div>
        </div>
        <div class="advisor-section-card">
            <div class="advisor-section-title">
                Confidence Drivers
            </div>
            ${confidenceBreakdown.factors.map(factor => `
                <div class="allocation-row">
                    <span>
                        ${factor.message}
                    </span>
                    <strong>
                        ${
                            factor.status === "GOOD"
                                ? "✅"
                                : factor.status === "FAIR"
                                    ? "🟡"
                                    : "⚠️"
                        }
                    </strong>
                </div>
            `).join("")}
        </div>
        <div class="advisor-section-card">
            <div class="advisor-section-title"> 🎯 Why Now </div>
            <div class="advisor-section-text"> ${narrative.reason || "No explanation available"} </div>
        </div>
        <div class="advisor-section-card">
            <div class="advisor-section-title"> 📈 Wealth Impact </div>
            <div class="advisor-section-text"> ${narrative.wealthImpact || "No impact available"} </div>
        </div>
        <div class="advisor-section-card">
            <div class="advisor-section-title"> ⚠️ Risk If Ignored </div>
            <div class="advisor-section-text"> ${narrative.riskIfIgnored || "No risk available"} </div>
        </div> ${narrative.alternativeActions?.length ? ` <div class="advisor-section-card">
            <div class="advisor-section-title"> Alternative Actions </div> ${narrative.alternativeActions .map(action => ` <div class="advisor-alt-item"> ${action} </div> `) .join("")}
        </div> ` : ""} <div class="advisor-impact">
            <div class="impact-label"> Potential Wealth Impact </div>
            <div class="impact-value"> ${advisor.projectedImpact} </div>
        </div>
        ${renderAdvisorMemorySections()}
        <div class="advisor-chat-card">
            <div class="advisor-section-title"> Ask Wealth Advisor </div>
            <div class="advisor-chat">
                <input type="text" id="advisorQuestion" placeholder="What should I do next?" class="advisor-input">
                <button onclick="askAdvisorQuestion()" class="advisor-button"> Ask </button>
            </div>
            <div id="advisorResponse"></div>
        </div>
    </div> `;
}

function askAdvisorQuestion() {
    const question = document.getElementById("advisorQuestion")?.value || "";
    if (!question) return;
    const response = askWealthAdvisor(question);
    document.getElementById("advisorResponse").innerHTML = ` <div class="advisor-action priority">
    <div class="action-title"> ${response.answer} </div>
    <div class="allocation-row">
        <span> Confidence </span>
        <strong> ${response.confidence}% </strong>
    </div>
    <div class="allocation-row">
        <span> Source </span>
        <strong> ${response.source} </strong>
    </div>
</div> 
`;
}
