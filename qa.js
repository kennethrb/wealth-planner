let totalPassed = 0;
let totalFailed = 0;

async function runIntelligenceQA() {
    window.qaTraceLog = [];
    totalPassed = 0;
    totalFailed = 0;
    validateDateLineage();
    const testCases = [
        { year: 2026, month: "Jan" },
        { year: 2026, month: "Jun" },
        { year: 2026, month: "Dec" }
    ];
    
    console.clear();
    console.log("=================================");
    console.log("INTELLIGENCE QA RUNNER");
    console.log("=================================");
    
    for (const tc of testCases) {
        viewState.year = tc.year;
        viewState.month = tc.month;
        
        await loadBufferVsInvest();
        await loadNetWorthVelocity();
        await loadPersonalInflation();
        await loadPurchaseEvaluator();
        validatePurchaseEvaluatorNullHandling();
        await loadWealthSweep();
        await loadFinancialHealthAdvisor();
        await loadWealthProjectionAccelerator();
        await loadWealthAdvisor();
        // Add inside runIntelligenceQA() loop in qa.js:
        await loadMonthlyWealthActionPlan();


        
        // DI-005: Purchase Evaluator Threshold Tests
        const totalCash = window.qaBuffer.availableCash;
        const target = window.qaBuffer.bufferTarget;
        const excess = window.qaBuffer.excessCash;

        if (totalCash > 0) {
            // 1. Affordable (Safe within excess cash)
            const affordableAmt = excess > 0 ? Math.floor(excess * 0.5) : 0;
            await loadPurchaseEvaluator(affordableAmt);
            assertMetric(
                "Evaluator (Affordable)",
                window.qaPurchase.recommendation === "✅ Within Safe-To-Spend" ? 1 : 0,
                1
            );


            // 2. Impacts Buffer (Dips into emergency buffer)
            const impactAmt = excess > 0 ? excess + Math.floor(target * 0.5) : Math.floor(totalCash * 0.5);
            await loadPurchaseEvaluator(impactAmt);
            assertMetric(
                "Evaluator (Impacts Buffer)",
                window.qaPurchase.recommendation === "⚠️ Exceeds Safe-To-Spend" ? 1 : 0,
                1
            );

            // 3. Not Recommended (Exceeds total cash)
            await loadPurchaseEvaluator(totalCash + 50000);
            assertMetric(
                "Evaluator (Not Recommended)", 
                window.qaPurchase.recommendation === "🚨 Not Recommended" ? 1 : 0, 
                1
            );
        } else {
            console.warn("⚠️ Skipping DI-005 tests: window.qaBuffer.availableCash is 0.");
        }

        // --- DI-006: Wealth Sweep Automation Assertions ---
        // One shared split (getSpareCashSplit); no emergency share.
        const expectedSplit = getSpareCashSplit(window.qaSweep.excessCash);
        const expectedDebtSweep = expectedSplit.debtReduction;
        const expectedEmergencySweep = 0;
        const expectedInvestmentSweep = expectedSplit.investments;
        
        assertMetric("Wealth Sweep (Debt)", window.qaSweep.debtSweep, expectedDebtSweep);
        assertMetric("Wealth Sweep (Emergency)", window.qaSweep.emergencySweep, expectedEmergencySweep);
        assertMetric("Wealth Sweep (Investment)", window.qaSweep.investmentSweep, expectedInvestmentSweep);
        // Assert DI-008 Metrics
        assertMetric(
            "Action Plan Priority",
            !!window.qaActionPlan.topPriority ? 1 : 0,
            1
        );
        assertMetric(
            "Advisor Has Actions",
            window.qaWealthAdvisor.actions.length > 0 ? 1 : 0,
            1
        );
        
        assertMetric(
            "Advisor Recommendation Exists",
            !!window.qaWealthAdvisor.topRecommendation ? 1 : 0,
            1
        );

        assertMetric(
            "Advisor Action Alignment",
            window.qaActionPlan.totalActions > 0 ? 1 : 0,
            window.qaWealthAdvisor.topRecommendation ? 1 : 0
        );

        // ---
        
        const key = `${tc.year}-${tc.month}`;
        const expected = QA_EXPECTED[key];
        
        console.group(key);
        // qa.js -> inside runIntelligenceQA()
        if (window.qaInflation.hasHistoricalData) {
            assertMetric("Inflation", window.qaInflation.inflationRate, expected.inflation, 0.01);
        } else {
            console.warn("Skipping Inflation QA - no historical data");
        }
        assertMetric("Monthly Velocity", window.qaVelocity.monthlyVelocity, expected.monthlyVelocity);
        assertMetric("Annual Velocity", window.qaVelocity.annualVelocity, expected.annualVelocity);
        assertMetric("Buffer Target", window.qaBuffer.bufferTarget, expected.bufferTarget);
        assertMetric("Excess Cash", window.qaBuffer.excessCash, expected.excessCash);
        
        // Accelerator Assertions
        if (expected.investableAmount !== undefined && window.qaAccelerator) {
            assertMetric("Investable Amount", window.qaAccelerator.investableAmount, expected.investableAmount, 1);
            assertMetric("5-Yr Projection", window.qaAccelerator.fv5, expected.fv5, 1);
            assertMetric("10-Yr Projection", window.qaAccelerator.fv10, expected.fv10, 1);
            assertMetric("20-Yr Projection", window.qaAccelerator.fv20, expected.fv20, 1);
        }
        
        console.groupEnd();
        
        console.group(`${tc.month} ${tc.year}`);
        console.table(window.qaBuffer);
        console.table(window.qaVelocity);
        console.table(window.qaInflation);
        console.table(window.qaPurchase);
        console.table(window.qaSweep);
        if (window.qaAccelerator) console.table(window.qaAccelerator);
        console.groupEnd();
    }
    
    console.log("=================================");
    console.log("QA COMPLETE");
    console.log("=================================");
    console.log(`✅ PASSED: ${totalPassed}`);
    console.log(`❌ FAILED: ${totalFailed}`);
    console.log("=================================");

printQASummary();
printQAFailures();
}

// qa.js
const QA_EXPECTED = {
    "2026-Jan": {
        inflation: 5.0,
        monthlyVelocity: 40000,
        annualVelocity: 480000,
        bufferTarget: 259500,
        excessCash: 0,
        investableAmount: 12600,
        fv5: 902070.56,
        fv10: 2180868.57,
        fv20: 6563675.91
    },
    "2026-Jun": {
        inflation: 4.44,
        monthlyVelocity: 40000,
        annualVelocity: 480000,
        bufferTarget: 259500,
        excessCash: 0,
        investableAmount: 9100,
        fv5: 651495.40,
        fv10: 1575071.75,
        fv20: 4740432.60 // Updated from 4739321.49
    },
    "2026-Dec": {
        inflation: 3.92,
        monthlyVelocity: 40000,
        annualVelocity: 480000,
        bufferTarget: 259500,
        excessCash: 0,
        investableAmount: 4900,
        fv5: 350805.22,
        fv10: 848115.56,
        fv20: 2552540.63 // Updated from 2551942.34
    }
};

function assertMetric(label, actual, expected, tolerance = 1) {
    const passed = Math.abs(actual - expected) <= tolerance;
    logQATrace("ASSERT", label, {
        expected,
        tolerance
    }, {
        actual,
        difference: actual - expected
    }, passed);
    if (passed) {
        totalPassed++;
        console.log(`✅ ${label}`, {
            actual,
            expected
        });
    } else {
        totalFailed++;
        console.error(`❌ ${label}`, {
            actual,
            expected,
            difference: actual - expected
        });
    }
}

function validateDateLineage() {
    // Dates arrive as local midnight written in UTC.
    const parsed = parseTransactionDate(new Date(2024, 11, 31).toISOString());
    assertMetric("Date Lineage Year", parsed.year, 2024);
    assertMetric("Date Lineage Month", parsed.monthIndex, 11);
    assertMetric("Date Lineage Day", parsed.day, 31);
    // Month Boundary Test
    const boundary = parseTransactionDate(new Date(2025, 0, 31).toISOString());
    assertMetric("Boundary Year", boundary.year, 2025);
    assertMetric("Boundary Month", boundary.monthIndex, 0);
    assertMetric("Boundary Day", boundary.day, 31);

    console.table({
        parsedYear: parsed.year,
        parsedMonth: parsed.monthIndex,
        parsedDay: parsed.day
    });
}

function validatePurchaseEvaluatorNullHandling() {

    if (
        window.qaPurchase &&
        window.qaPurchase.monthsCovered === null
    ) {
        assertMetric(
            "Purchase Null Handling",
            1,
            1
        );
    } else {
        assertMetric(
            "Purchase Null Handling",
            0,
            1
        );
    }
}
