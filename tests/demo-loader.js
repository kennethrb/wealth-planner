// Loads DemoData.gs (the Apps Script demo story) and turns its
// rows into the objects Code.gs getAllData() sends the app.
process.env.TZ = "Asia/Manila";
const path = require("path");
const demo = require(path.join(__dirname, "..", "DemoData.gs"));

// Sheets stores "2026-11-15" as midnight Manila; getAllData
// sends it as an ISO string (the day before, 16:00Z).
function sheetDateFromText(text) {
    const [y, m, d] = text.split("-").map(Number);
    return new Date(y, m - 1, d).toISOString();
}

function toAppData(rows) {
    return {
        accounts: rows.Accounts.map(r => ({
            accountId: r["Account ID"],
            accountName: r["Account Name"],
            name: r["Account Name"],
            type: r["Type"],
            assetClass: r["Asset Class"],
            openingBalance: Number(r["Opening Balance"] || 0),
            currentBalance: 0,
            balance: 0,
            active: r["Active"] === "Yes",
            netWorthType: r["Net Worth Type"],
            lastReconciledDate: "",
            lastReconciledBalance: 0,
            protected: String(r["Protected"]).toLowerCase() === "true",
            minimumBalance: Number(r["Minimum Balance"] || 0),
            icon: r["Icon"] !== undefined ? String(r["Icon"] || "") : null,
            reconciled: false,
            // Same fields as Code.gs getAccounts.
            debtKind: String(r["Debt Kind"] || "").toUpperCase(),
            statementDay: Number(r["Statement Day"] || 0),
            debtDueDay: Number(r["Due Day"] || 0),
            payPlan: String(r["Pay Plan"] || "").toUpperCase(),
            paymentAmount: Number(r["Payment Amount"] || 0),
            minimumPercent: Number(r["Minimum Percent"] || 0),
            payFromAccountId: String(r["Pay From Account ID"] || ""),
            debtDueDate: String(r["Due Date"] || ""),
            splitInterest: String(r["Split Interest"]).toLowerCase() === "true",
            lastStatementDate: String(r["Last Statement Date"] || ""),
            lastStatementAmount: r["Last Statement Amount"] === "" || r["Last Statement Amount"] === undefined ? null : Number(r["Last Statement Amount"]),
            interestRate: r["Interest Rate"] === "" || r["Interest Rate"] === undefined ? null : Number(r["Interest Rate"]),
            ratePer: String(r["Rate Per"] || "")
        })),
        categories: rows.Categories.map(r => ({
            categoryId: r["Category ID"],
            budgetType: r["Budget Type"],
            group: r["Group"],
            categoryName: r["Category Name"],
            preferredFundingSource: r["Preferred Funding Source"],
            preferredFundingSourceId: r["Preferred Funding Source ID"]
        })),
        goals: rows.Goals.map(r => ({
            goalId: r["Goal ID"],
            goal: r["Goal"],
            target: Number(r["Target"] || 0),
            current: Number(r["Current"] || 0),
            monthlyContribution: Number(r["Monthly Contribution"] || 0),
            goalMode: r["Goal Mode"],
            protectionRole: r["Protection Role"],
            goalAccountId: r["Goal Account ID"],
            status: r["Status"],
            graduatedDate: "",
            archivedDate: ""
        })),
        recurringBills: rows.RecurringBills.map(r => ({
            billId: r["Bill ID"],
            billName: r["Bill Name"],
            commitmentType: r["Commitment Type"],
            budgetType: r["Budget Type"],
            budgetPosition: r["Budget Position"],
            amountType: r["Amount Type"],
            defaultAmount: Number(r["Default Amount"]),
            dueDay: Number(r["Due Day"]),
            account: r["Account"],
            accountId: r["Account ID"],
            transferToAccount: r["Transfer To Account"],
            transferToAccountId: r["Transfer To Account ID"],
            active: r["Active"],
            billedAmount: r["Billed Amount"] === "" || r["Billed Amount"] === undefined ? null : Number(r["Billed Amount"]),
            billedDueDate: String(r["Billed Due Date"] || "")
        })),
        transactions: rows.Transactions.map((r, i) => ({
            rowNumber: i + 2,
            ...r,
            Date: sheetDateFromText(r["Date"]),
            transactionId: r["Transaction ID"],
            Amount: Number(r["Amount"]),
            Details: r["Details"],
            Account: r["Account"],
            budgetType: r["Budget Type"],
            budgetPosition: r["Budget Position"],
            transferToAccount: r["Transfer To Account"],
            recurringBillId: r["Recurring Bill ID"],
            accountId: r["Account ID"],
            transferToAccountId: r["Transfer To Account ID"]
        })),
        advisorMemory: rows.AdvisorMemory.map(r => ({
            recommendationId: r["Recommendation ID"],
            createdDate: r["Created Date"],
            recommendation: r["Recommendation"],
            confidence: Number(r["Confidence"]),
            status: r["Status"],
            outcome: r["Outcome"],
            recommendationType: r["Recommendation Type"],
            reason: r["Reason"],
            priorityRank: Number(r["Priority Rank"]),
            statusDate: r["Status Date"],
            completedVia: r["Completed Via"],
            baselineSnapshot: JSON.parse(r["Baseline Snapshot"]),
            outcomeMetric: r["Outcome Metric"],
            outcomeSnapshot: JSON.parse(r["Outcome Snapshot"]),
            measuredDate: r["Measured Date"],
            metricChange: r["Metric Change"],
            wealthImpact: r["Wealth Impact"],
            outcomeResult: r["Outcome Result"]
        })),
        monthlyPlans: rows.MonthlyPlans.map(r => ({
            planId: r["Plan ID"],
            createdDate: r["Created Date"],
            financialMonth: r["Financial Month"],
            financialYear: Number(r["Financial Year"]),
            primaryAction: r["Primary Action"],
            secondaryAction: r["Secondary Action"],
            wealthImpact: Number(r["Wealth Impact"]),
            advisorReason: r["Advisor Reason"],
            status: r["Status"],
            confidence: Number(r["Confidence"]),
            risk: r["Risk"],
            wealthImpactNarrative: r["Wealth Impact Narrative"],
            alternatives: JSON.parse(r["Alternatives"]),
            executionSteps: JSON.parse(r["Execution Steps"]),
            completedSteps: Number(r["Completed Steps"]),
            totalSteps: Number(r["Total Steps"])
        }))
    };
}

function buildDemoAppData(todayIso, story) {
    return toAppData(demo.demoBuildDataset_(new Date(todayIso), story));
}

module.exports = { demo, toAppData, buildDemoAppData };
