// BASE_URL, apiGet and apiPost live in api.js.

let viewState = {
    year: null,
    month: null
};

function getViewYear() {
    return viewState.year || getSelectedYear();
}

function getViewMonth() {
    return viewState.month || "Jan";
}

function loadViewYearDropdown() {

    const dropdown =
        document.getElementById("viewYear");

    if (!dropdown) return;

    const years =
        [...new Set(
            (appData.transactions || [])
                .map(tx => {
                    const d =
                        new Date(
                            tx.Date ||
                            tx.date
                        );
    
                    return d.getFullYear();
                })
                .filter(Boolean)
        )]
        .sort();

    if (years.length === 0) {
        years.push(
            new Date().getFullYear()
        );
    }

    dropdown.innerHTML =
        years.map(year =>
            `<option value="${year}">
                ${year}
            </option>`
        ).join("");

    if (!viewState.year) {
        viewState.year =
            Math.max(...years);
    }

    dropdown.value =
        viewState.year;
}


function getCategoryTypeMap() {

    const map = {};

    appData.categories.forEach(cat => {
        map[cat.categoryName] = cat.budgetType;
    });

    return map;
}


let editingRowNumber = null;

const APP_MODE = {
    PERSONAL: "PERSONAL",
    TEST: "TEST"
};

let appMode =
    localStorage.getItem("appMode")
    || APP_MODE.PERSONAL;

let appData = {
    accounts: [],
    categories: [],
    goals: [],
    transactions: [],
    recurringBills: [],
    advisorMemory: [],
    monthlyPlans: []
};

function getSelectedYear() {
    return Number(
        document.getElementById("viewYear")?.value
    ) || new Date().getFullYear();
}

function getSelectedMonth() {
    return getViewMonth();
}

async function addCategory() {
    const categoryName = document.getElementById("categoryName")?.value;
    const budgetType = document.getElementById("budgetType")?.value;
    const group = document.getElementById("categoryGroup")?.value;
    const preferredFundingSource =
        document.getElementById(
            "preferredFundingSource"
        )?.value;
    
    if (
        !categoryName ||
        !group ||
        !preferredFundingSource
    ) {
    
        showStatus(
            "Please complete all fields.",
            "warning"
        );
    
        return;
    }
    const confirmed = await showConfirmDialog("Add Category", `Add category "${categoryName}"?`);
    if (!confirmed) return;
    await apiPost("addCategory", {
        mode: appMode,
        categoryName,
        budgetType,
        group,
        preferredFundingSource
    });
    await loadData();
    await loadCategoryDropdown();
    await loadScenarioCategories();
    showStatus(`Category ${categoryName} added successfully`, "success");
    document.getElementById("categoryName").value = "";
    document.getElementById("categoryGroup").value = "";
    document.getElementById("budgetType").selectedIndex = 0;
    document.getElementById("preferredFundingSource").selectedIndex = 0;
}

function loadFundingSources() {
    const dropdown =
        document.getElementById(
            "preferredFundingSource"
        );

    if (!dropdown) return;

    dropdown.innerHTML = "";

    appData.accounts.forEach(account => {

        const accountId =
            account.accountId;

        const name =
            account.accountName;

        dropdown.innerHTML += `
            <option value="${accountId}">
                ${name}
            </option>
        `;
    });
}

// AFTER (ID-based)
async function deleteCategory() {
    const categoryId = document.getElementById("deleteCategorySelect")?.value;
    if (!categoryId) return;

    const confirmDelete = await showConfirmDialog("Delete Category", `Delete this category?`);
    if (!confirmDelete) return;

    await apiPost("deleteCategory", {
        mode: appMode,
        categoryId
    });

    await loadData();
    await refreshUI();
    showStatus(`Category deleted`, "success");
}

async function deleteCategoryById(
    categoryId
) {

    const confirmed =
        await showConfirmDialog(
            "Delete Category",
            "Delete this category?"
        );

    if (!confirmed) return;

    showStatus("Deleting category…", "info");

    let result = {};
    try {
        const response =
            await apiPost("deleteCategory", {
                mode: appMode,
                categoryId
            });
        result = await response.json();
    } catch (error) {
        showStatus("Couldn't delete the category. Check your connection and try again.", "error");
        return;
    }

    if (!result.success) {

        showStatus(
            result.message || "Category cannot be deleted.",
            "warning"
        );

        return;
    }

    showStatus(
        "Category deleted",
        "success"
    );

    if (typeof refreshAfterSave === "function") {
        refreshAfterSave();
    } else {
        await loadData();
        await refreshUI();
    }
}

// Money moving into (+) or out of (-) each account for one
// transaction. Transfer, Savings and Debt payments move money
// from one account to another.
function getTransactionFlows(tx) {
    const accountId =
        tx.accountId ||
        tx["Account ID"];
    const transferToId =
        tx.transferToAccountId ||
        tx["Transfer To Account ID"];
    const amount = Number(
        tx.Amount ||
        tx.amount ||
        0
    );
    const budgetType =
        tx.budgetType ||
        tx["Budget Type"] ||
        "";

    if (
        budgetType === "Transfer" ||
        budgetType === "Savings" ||
        budgetType === "Debt"
    ) {
        return [[accountId, -amount], [transferToId, amount]];
    }
    if (budgetType === "Expense") {
        return [[accountId, -amount]];
    }
    if (budgetType === "Income") {
        return [[accountId, amount]];
    }
    return [];
}

// Replays every transaction from each account's opening
// balance. With onEach, also reports the balances right after
// each transaction (the running balance shown in Activity):
// onEach(tx, balanceAfter), where balanceAfter(accountId)
// gives { accountId, balance, isLiability } or null.
function replayAccountBalances(transactions, onEach) {

    const balances = {};
    const isLiability = {};

    appData.accounts.forEach(account => {
        balances[account.accountId] =
            Number(account.openingBalance || 0);
        isLiability[account.accountId] =
            account.netWorthType === "Liability";
    });

    // An asset's balance is money you have, so money in raises
    // it. A liability's balance is money you owe, so it works
    // the other way: spending on a credit card (money out)
    // raises what you owe, and a payment into it (money in)
    // lowers it.
    function applyFlow(accountId, amount) {
        if (!accountId || balances[accountId] === undefined) {
            return;
        }
        balances[accountId] +=
            isLiability[accountId]
                ? -amount
                : amount;
    }

    transactions.forEach(tx => {
        getTransactionFlows(tx).forEach(([accountId, amount]) =>
            applyFlow(accountId, amount)
        );
        if (onEach) {
            onEach(tx, accountId =>
                accountId && balances[accountId] !== undefined
                    ? {
                        accountId,
                        balance: Math.round(balances[accountId] * 100) / 100,
                        isLiability: isLiability[accountId]
                    }
                    : null
            );
        }
    });

    return balances;
}

function recalculateAccountBalances() {
    if (typeof clearEngineMemo === "function") clearEngineMemo();

    const balances =
        replayAccountBalances(appData.transactions);

    appData.accounts.forEach(account => {
        // Round to centavos: adding many decimal amounts leaves
        // tiny binary leftovers (639437.5300000004).
        account.currentBalance =
            Math.round(
                (balances[account.accountId] || 0) * 100
            ) / 100;
        account.balance =
            account.currentBalance;
    });
}

// Single aggregated API call to prevent fetch bottlenecks
// False when the last getAllData call failed, so an empty
// account list is not mistaken for a brand-new subscriber.
let lastLoadSucceeded = false;

// True while the screen shows the saved copy and the Sheet hasn't
// answered yet. Automatic saves (new recommendations, measured
// results, the new month's plan) wait for the fresh numbers so
// they never act on an old copy.
let showingSavedData = false;

// ---------- Saved copy for an instant start ----------
// The Sheet takes a few seconds to answer. The last good answer
// is kept on this device, so the app opens with it straight away
// and swaps in the fresh numbers once the Sheet replies. Stored
// per data mode (TEST / PERSONAL); cleared when the access key is
// refused (see clearSavedAppData in api.js).
const DATA_CACHE_PREFIX = "wpDataCache:";

function getDataCacheKey() {
    return DATA_CACHE_PREFIX + appMode;
}

function readSavedAppData() {
    try {
        const raw = localStorage.getItem(getDataCacheKey());
        if (!raw) return null;
        const saved = JSON.parse(raw);
        return saved && typeof saved.text === "string" ? saved : null;
    } catch (error) {
        return null;
    }
}

function writeSavedAppData(text) {
    try {
        localStorage.setItem(getDataCacheKey(), JSON.stringify({
            savedAt: Date.now(),
            text
        }));
    } catch (error) {
        // Storage full or blocked: the app still works, it just
        // waits for the Sheet next time.
    }
}

function applyAppData(result) {
    if (typeof clearEngineMemo === "function") clearEngineMemo();
    appData.accounts = result.accounts || [];
    appData.categories = result.categories || [];
    appData.goals = result.goals || [];
    appData.transactions = result.transactions || [];
    appData.recurringBills = result.recurringBills || [];
    appData.advisorMemory = result.advisorMemory || [];
    appData.monthlyPlans = result.monthlyPlans || [];
    // Saves still waiting on this phone stay on screen
    // (offline.js), and so does activity still saving (saving.js).
    if (typeof applyWaitingSaves === "function") applyWaitingSaves();
    if (typeof mergeLocalActivity === "function") mergeLocalActivity();
    recalculateAccountBalances();
}

// Fills appData from the saved copy. True when there was one.
function loadSavedAppData() {
    const saved = readSavedAppData();
    if (!saved) return false;
    try {
        const result = JSON.parse(saved.text);
        if (!result || result.success === false || result.error) return false;
        if (typeof rememberSavedCopy === "function") rememberSavedCopy(saved.text);
        applyAppData(result);
        lastLoadSucceeded = true;
        showingSavedData = true;
        return true;
    } catch (error) {
        return false;
    }
}

// Only the newest request may change appData, so a slow
// background refresh can't overwrite what a save just loaded.
let loadDataSeq = 0;

// Resolves to "changed", "same" (the Sheet matches what is on
// screen), "stale" (a newer load replaced this one) or "failed".
//
// After a save, Code.gs sends back only what the save changed
// (offline.js). Then this just redraws from the patched copy,
// with no trip to the Sheet. { full: true } always reloads all.
async function loadData(options = {}) {
    if (!options.full && typeof takeWaitingChanges === "function") {
        const patched = takeWaitingChanges();
        // Nothing saved since the last reload: nothing to fetch.
        if (patched === "same") return "same";
        if (patched) {
            applyAppData(patched);
            lastLoadSucceeded = true;
            return "changed";
        }
    }
    const seq = ++loadDataSeq;
    const sentAtSeq = typeof currentChangeSeq === "function" ? currentChangeSeq() : 0;
    const hadReloadDue = typeof wpNeedsFullReload !== "undefined" && wpNeedsFullReload;
    if (typeof noteFullLoad === "function") noteFullLoad(true);
    try {

        console.time("loadData");

        const response =
            await apiGet("getAllData", {
                mode: appMode
            });

        let text =
            await response.text();

        console.timeEnd("loadData");

        if (seq !== loadDataSeq) return "stale";

        let result =
            JSON.parse(text);

        if (!result || result.success === false || result.error) {
            throw new Error((result && result.error) || "getAllData failed");
        }

        const saved = readSavedAppData();
        const same = lastLoadSucceeded && saved && saved.text === text;

        // Saves that answered while this was loading go back on top.
        if (typeof rememberFullLoad === "function") {
            const merged = rememberFullLoad(result, text, sentAtSeq);
            result = merged.data;
            text = merged.text;
        }

        applyAppData(result);
        writeSavedAppData(text);

        lastLoadSucceeded = true;
        showingSavedData = false;

        return same ? "same" : "changed";

    } catch (error) {

        if (seq !== loadDataSeq) return "stale";

        if (hadReloadDue && typeof noteFullLoad === "function") noteFullLoad(false, false);
        lastLoadSucceeded = false;

        console.error(
            "Failed to load application data:",
            error
        );

        return "failed";
    }
}

// True while the person is in the middle of something a redraw
// would disturb: a form or sheet is open, or a field has focus.
function isUserBusy() {
    if (document.querySelector(".modal-overlay.show, .setup-overlay.show")) return true;
    const active = document.activeElement;
    return !!active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) && active.id !== "advisorQuestion";
}

// After the saved copy was shown: bring in the Sheet's answer.
async function finishFreshLoad(fresh) {
    const outcome = await fresh;
    if (outcome === "changed") {
        await whenUserIdle();
        await refreshUI();
    } else if (outcome === "same") {
        // Nothing to redraw; just run the saves that waited.
        if (typeof syncAdvisorMemory === "function") syncAdvisorMemory();
        if (typeof loadMonthlyWealthPlanCard === "function") loadMonthlyWealthPlanCard();
    } else if (outcome === "failed") {
        // Keep the saved numbers on screen rather than blanks.
        loadSavedAppData();
        const offline = typeof isOffline === "function" && isOffline();
        showStatus(offline
            ? "You're offline. Showing what's saved on this phone; changes save when you're back online."
            : "Showing your last saved numbers. Couldn't reach your sheet just now.", offline ? "info" : "warning");
    }
    // Fresh numbers are in: send anything that waited on this phone.
    if ((outcome === "changed" || outcome === "same") && typeof syncWaitingSaves === "function") {
        syncWaitingSaves({ quiet: true });
    }
    return outcome;
}

function whenUserIdle() {
    return new Promise(resolve => {
        const check = () => (isUserBusy() ? setTimeout(check, 800) : resolve());
        check();
    });
}

// THIS IS FOR SWITCHING FROM PERSONAL TO TEST DATA //
async function setAppMode(mode) {
    appMode = mode;
    localStorage.setItem("appMode", mode);
    // The demo profile (demoProfile.js) only applies to Test data.
    if (typeof applyProfileToConfig === "function") applyProfileToConfig(getSavedProfile());
    if (typeof updateProfileBadges === "function") updateProfileBadges();
    if (typeof forgetServerData === "function") forgetServerData();
    const fresh = loadData({ full: true });
    if (loadSavedAppData()) {
        await refreshUI();
        updateEnvironmentBanner();
        await finishFreshLoad(fresh);
        return;
    }
    await fresh;
    await refreshUI();
    updateEnvironmentBanner();
}

// The TEST / PERSONAL switch now lives in Profile & Settings.
function updateEnvironmentButton() {
    if (document.getElementById("settingsSheet")?.classList.contains("show") &&
        typeof renderSettings === "function") {
        renderSettings();
    }
}

function updateEnvironmentBanner() {
    const banner = document.getElementById("environmentBanner");
    if (!banner) return;
    if (appMode === APP_MODE.TEST) {
        banner.innerHTML = "Test data";
        banner.className = "environment-banner test";
    } else {
        // Your own data is the normal state: nothing to flag.
        banner.innerHTML = "";
        banner.className = "environment-banner personal";
    }
    updateEnvironmentButton();
}


async function loadScenarioCategories() {
    const dropdown = document.getElementById("scenarioCategory");
    if (!dropdown) return;
    dropdown.innerHTML = "";
    appData.categories.forEach(cat => {
        dropdown.innerHTML += `<option value="${cat.categoryName}">${cat.categoryName}</option>`;
    });
}

function getCurrentAmount(category) {

    const bill =
        (appData.recurringBills || [])
            .find(
                b =>
                    b.budgetPosition === category
            );

    return bill
        ? Number(
            bill.defaultAmount || 0
          )
        : 0;
}

function runScenario() {
    const category = document.getElementById("scenarioCategory")?.value;
    const scenarioAmount = Number(document.getElementById("scenarioAmount")?.value || 0);
    const currentAmount = getCurrentAmount(category);
    const difference = scenarioAmount - currentAmount;
    const categoryInfo = appData.categories.find(c => c.categoryName === category);
    const budgetType = categoryInfo ? categoryInfo.budgetType : "";
    let income = 0,
        expense = 0,
        savings = 0,
        debt = 0;
    const selectedYear = getViewYear();
    const selectedMonth = getViewMonth();
    appData.recurringBills.forEach(item => {
        const amount = Number(item.defaultAmount || 0);
        const type = item.budgetType || "";
        if (type === "Income") income += amount;
        if (type === "Expense") expense += amount;
        if (type === "Savings") savings += amount;
        if (type === "Debt") debt += amount;
    });
    const currentSurplus = income - expense - savings - debt;
    let scenarioSurplus = currentSurplus;
    if (budgetType === "Income") scenarioSurplus += difference;
    if (budgetType === "Expense" || budgetType === "Savings" || budgetType === "Debt") scenarioSurplus -= difference;
    const annualDifference = (scenarioSurplus - currentSurplus) * 12;
    const targetContainer = document.getElementById("scenarioResults") || document.getElementById("scenarioResult");
    if (!targetContainer) return;
targetContainer.innerHTML = `
<div class="advisor-action priority">

    <div class="action-title">
        ${icon("chart-column")} Scenario Result
    </div>

    <div class="metric-row">
        <span>Category</span>
        <strong>${category}</strong>
    </div>

    <div class="metric-row">
        <span>Current Amount</span>
        <strong>${formatCurrencyWhole(currentAmount)}</strong>
    </div>

    <div class="metric-row">
        <span>Scenario Amount</span>
        <strong>${formatCurrencyWhole(scenarioAmount)}</strong>
    </div>

    <div class="metric-row">
        <span>Difference</span>
        <strong>${formatCurrencyWhole(difference)}</strong>
    </div>

    <div class="metric-row">
        <span>Current Monthly Surplus</span>
        <strong>${formatCurrencyWhole(currentSurplus)}</strong>
    </div>

    <div class="metric-row">
        <span>Scenario Monthly Surplus</span>
        <strong>${formatCurrencyWhole(scenarioSurplus)}</strong>
    </div>

    <div class="metric-row">
        <span>Annual Impact</span>
        <strong>${formatCurrencyWhole(annualDifference)}</strong>
    </div>

</div>
`;
}

async function refreshFinancialViews() {
    await Promise.all([
        loadUpcomingBills(),
        loadBufferVsInvest(),
        loadFinancialHealthAdvisor(),       // DI-001
        loadFundingOptimizationAdvisor(),  // DI-002
        loadAssetAllocationAdvisor(),
        loadWealthProjectionAccelerator(), // DI-003
        loadNetWorthVelocity(),            // DI-004
        loadPurchaseEvaluator(),           // DI-006
        loadWealthSweep(),                 // DI-007
        loadCashFlowCommandCenter(), // DI-009 - DI-009 becomes the operational bridge between Wealth Sweep and Action Plan.
        loadGoalFundingOptimizer(),      // DI-010
        loadCapitalAllocationOptimizer(), // DI-011
        loadAdvisorDashboard(),           // DI-015
        loadWealthOpportunityEngine(), // DI-012
        loadMonthlyWealthActionPlan(),    // DI-008
        loadPayCycleCard(),
        loadSafeToSpendCard(),
        loadPaydayPlan(),
        loadScenarioWorkbench(),
        loadBillExecutionQueue()
        
    ]);
}

async function changeViewPeriod() {

    viewState.year =
        Number(
            document.getElementById("viewYear").value
        );

    viewState.month =
        document.getElementById("viewMonth").value;

    await Promise.all([
        loadFinancialHealthAdvisor(),       // DI-001
        loadFundingOptimizationAdvisor(),  // DI-002
        loadAssetAllocationAdvisor(),
        loadWealthProjectionAccelerator(), // DI-003
        loadNetWorthVelocity(),            // DI-004
        loadPurchaseEvaluator(),           // DI-006
        loadWealthSweep(),                 // DI-007
        loadCashFlowCommandCenter(),       // DI-009
        loadGoalFundingOptimizer(),        // DI-010
        loadCapitalAllocationOptimizer(),  // DI-011
        loadAdvisorDashboard(),            // DI-015
        loadWealthOpportunityEngine(), // DI-012
        loadMonthlyWealthActionPlan(),     // DI-008
        loadMonthlyWealthPlanCard(),
        loadPayCycleCard(),
        loadSafeToSpendCard(),
        loadPaydayPlan(),
        loadBufferVsInvest(),
        loadScenarioWorkbench()
    ]);
}

async function refreshUI() {
    // Each engine runs once for this redraw (debts.js, fix 7).
    if (typeof startEngineMemo === "function") startEngineMemo();
    try {
        await drawAllScreens();
    } finally {
        if (typeof endEngineMemo === "function") endEngineMemo();
    }
}

async function drawAllScreens() {
    loadViewYearDropdown();
    
    loadCategoryDropdown();
    loadCategoryManager();

    loadFundingSources();
    populateGoalAccounts();

    loadTransferAccounts();
    loadTransactionAccounts();
    loadTransactionPositions();

    loadRecurringBillAccounts();
    loadRecurringBillPositions();

    loadTransactions();
    registerTransactionFilters();
    loadScenarioCategories();

    await Promise.all([
        loadNetWorth(),
        loadCashRequirementPlan(),
        loadFinancialHealthAdvisor(),       // DI-001
        loadFundingOptimizationAdvisor(),  // DI-002
        loadAssetAllocationAdvisor(),
        loadWealthProjectionAccelerator(), // DI-003
        loadNetWorthVelocity(),            // DI-004
        loadPurchaseEvaluator(),           // DI-006
        loadWealthSweep(),                 // DI-007
        loadCashFlowCommandCenter(), // DI-009
        loadGoalFundingOptimizer(), // DI-010
        loadCapitalAllocationOptimizer(), // DI-011
        loadAdvisorDashboard(),
        loadWealthOpportunityEngine(), // DI-012
        loadMonthlyWealthActionPlan(),     // DI-008
        loadMonthlyWealthPlanCard(),
        loadPayCycleCard(),
        loadSafeToSpendCard(),
        loadPaydayPlan(),
        loadScenarioWorkbench(),
        loadBufferVsInvest(),
        loadUpcomingBills(),
        loadRecurringBills(),
        loadGoals(),
        loadAccounts(),
        loadReleasedCapitalCard(),
        loadBillExecutionQueue()
    ]);

    if (typeof renderBalanceCheckCard === "function") renderBalanceCheckCard();
    if (typeof renderPaydayRitualCard === "function") renderPaydayRitualCard();
    if (typeof renderBillWatchCard === "function") renderBillWatchCard();
    if (typeof renderDebtSetupCard === "function") renderDebtSetupCard();
    if (typeof renderHomeSummary === "function") renderHomeSummary();
    if (typeof renderPlanReviewCard === "function") renderPlanReviewCard();
    if (typeof renderActivitySummary === "function") renderActivitySummary();
    if (typeof renderStatementInboxCard === "function") renderStatementInboxCard();
    if (typeof loadSetupPrompt === "function") loadSetupPrompt();
    if (typeof maybeStartGuideTour === "function") maybeStartGuideTour();
}
// Header: today's date and a greeting for the time of day.
function renderHeroGreeting() {
    const now = new Date();
    const dateEl = document.getElementById("heroDate");
    const greetingEl = document.getElementById("heroGreeting");
    if (dateEl) {
        dateEl.textContent = now.toLocaleDateString("en-PH", {
            weekday: "long",
            day: "numeric",
            month: "long"
        });
    }
    if (greetingEl) {
        const hour = now.getHours();
        const part = hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
        const name = typeof getDisplayName === "function" ? getDisplayName() : "Ken";
        greetingEl.textContent = `Good ${part}, ${name}`;
    }
}

async function initializeApp() {
    renderHeroGreeting();

    // Open with the copy saved on this device, if there is one,
    // and fetch the fresh numbers at the same time.
    const fresh = loadData({ full: true });
    const fromSaved = loadSavedAppData();
    if (!fromSaved) {
        // Nothing saved on this device: grey shapes until the
        // numbers arrive (saving.js).
        if (typeof showFirstLoadSkeletons === "function") showFirstLoadSkeletons();
        await fresh;
    }
    
    // THIS IS FOR SWITCHING FROM PERSONAL TO TEST DATA //
    
    updateEnvironmentBanner();


    loadViewYearDropdown();
    
  const monthNames = [
     "Jan","Feb","Mar","Apr",
     "May","Jun","Jul","Aug",
     "Sep","Oct","Nov","Dec"
    ];
    
    document
    .getElementById("openTransactionModal")
    ?.addEventListener(
        "click",
        openTransactionModal
    );

    document
    .getElementById("openAccountModal")
    ?.addEventListener(
        "click",
        openAccountModal
    );

    document
    .getElementById("openGoalModal")
    ?.addEventListener(
        "click",
        openGoalModal
    );

    document
    .getElementById("openBillModal")
    ?.addEventListener(
        "click",
        openBillModal
    );

    viewState.month =
    monthNames[new Date().getMonth()];
    
    const viewMonthEl =
    document.getElementById("viewMonth");
    
    if (viewMonthEl) {
        viewMonthEl.value =
        viewState.month;
    }
    
    viewState.year =
    new Date().getFullYear();
    
    const viewYearEl =
    document.getElementById("viewYear");
    
    if (viewYearEl) {
        viewYearEl.value =
        viewState.year;
    }
    
    await refreshUI();
    showIntelTab('cash');
    // From here a reload shows "Updating", not a blank screen.
    if (typeof markScreenReady === "function") markScreenReady();

    if (fromSaved) await finishFreshLoad(fresh);
    else if (typeof syncWaitingSaves === "function") syncWaitingSaves({ quiet: true });
    if (typeof updateOutboxPill === "function") updateOutboxPill();

    if (typeof maybeStartSetup === "function") maybeStartSetup();


    toggleTransactionFields();
}
initializeApp();


function showIntelTab(tab) {

    document
        .querySelectorAll(".intel-panel")
        .forEach(panel => panel.classList.remove("active"));

    document
        .querySelectorAll(".intel-tabs button")
        .forEach(btn => btn.classList.remove("active"));

    document
        .getElementById(`tab-${tab}`)
        .classList.add("active");

    document
        .getElementById(`btn-${tab}`)
        .classList.add("active");
}

function loadCategoryDropdown() {
    const deleteSelect = document.getElementById("deleteCategorySelect");
    if (deleteSelect) deleteSelect.innerHTML = "";
    appData.categories.forEach(cat => {
        if (deleteSelect) {
            deleteSelect.innerHTML += `
                <option value="${cat.categoryId}">
                    ${cat.categoryName}
                </option>
            `;
        }
    });
}

function loadCategoryManager() {

    const container =
        document.getElementById(
            "categoryManagerList"
        );

    if (!container) return;

    container.innerHTML =
        appData.categories
            .sort((a, b) =>
                a.categoryName.localeCompare(
                    b.categoryName
                )
            )
            .map(cat => {

                const txCount =
                    appData.transactions.filter(
                        t =>
                            t.budgetPosition ===
                            cat.categoryName
                    ).length;

                const billCount =
                    appData.recurringBills.filter(
                        b =>
                            b.budgetPosition ===
                            cat.categoryName
                    ).length;

                const dependencyCount =
                    txCount + billCount;

                return `
                    <div class="commitment-card">

                        <div class="commitment-main-row">
                            <div>
                                <div class="commitment-name">
                                    ${cat.categoryName}
                                </div>

                                <div class="commitment-due">
                                    ${cat.budgetType}
                                    •
                                    ${cat.group}
                                </div>
                            </div>

                            <div>
                                ${
                                    dependencyCount > 0
                                    ? `<span style="color:var(--wp-attention);">
                                           ${icon("triangle-alert")}${dependencyCount}
                                       </span>`
                                    : `<span style="color:var(--wp-opportunity);">
                                           ${icon("circle-check")} Unused
                                       </span>`
                                }
                            </div>
                        </div>

                        <div
                            style="
                                display:flex;
                                gap:8px;
                                margin-top:12px;
                            ">

                            <button
                                class="btn-secondary"
                                onclick="
                                    editCategory(
                                        '${cat.categoryId}'
                                    )
                                ">
                                ${icon("pencil")} Edit
                            </button>

                            <button
                                class="btn-danger"
                                onclick="
                                    deleteCategoryById(
                                        '${cat.categoryId}'
                                    )
                                ">
                                ${icon("trash-2")} Delete
                            </button>

                        </div>

                    </div>
                `;
            })
            .join("");
}

function getCashRequirementPlan() {
    const categoryFundingMap = {};
    (appData.categories || []).forEach(cat => {
        categoryFundingMap[cat.categoryName] = {
        source:
        cat.preferredFundingSource || "",
            sourceId: cat.preferredFundingSourceId || ""
        };
    });
    const fundingSources = {};
    let cashRequirement = 0;
    (appData.recurringBills || []).filter(bill => bill.active !== false).forEach(bill => {
        const funding = categoryFundingMap[bill.budgetPosition];
        if (!funding) return;
        const source = funding.source;
        const amount = Number(bill.defaultAmount || 0);
        fundingSources[source] = (fundingSources[source] || 0) + amount;
        if (source && source.toLowerCase().includes("cash")) {
            cashRequirement += amount;
        }
    });
    return {
        cashRequirement,
        fundingSources
    };
}

function loadCashRequirementPlan() {
    const cashRequirement =
        (appData.recurringBills || [])
            .filter(bill => bill.active !== false)
            .filter(bill => {
    
                const account =
                    (appData.accounts || [])
                        .find(a =>
                            a.accountId === bill.accountId
                        );
    
                if (!account) {
                    return false;
                }
    
                const assetClass =
                    String(
                        account.assetClass ||
                        account.type ||
                        ""
                    ).toUpperCase();
    
                return assetClass === "CASH";
    
            })
            .reduce(
                (sum, bill) =>
                    sum +
                    Number(
                        bill.defaultAmount || 0
                    ),
                0
            );
    // Every active monthly bill, grouped by the account that pays
    // it. Only bills paid from a Cash account need withdrawing;
    // the rest leave their bank account or card directly.
    const isCashAccount = account =>
        String(account?.assetClass || account?.type || "").toUpperCase() === "CASH";
    const fundingSources = {};
    (appData.recurringBills || []).filter(bill => bill.active !== false).forEach(bill => {
        const account = (appData.accounts || []).find(a => a.accountId === bill.accountId);
        const name = account?.accountName || bill.account || "No account set";
        const entry = fundingSources[name] ||
            (fundingSources[name] = { amount: 0, bills: 0, cash: isCashAccount(account) });
        entry.amount += Number(bill.defaultAmount || 0);
        entry.bills += 1;
    });
    const cashContainer = document.getElementById("cashToWithdraw");
    const fundingContainer = document.getElementById("fundingPlanList");
    if (!cashContainer || !fundingContainer) {
        return;
    }
    cashContainer.textContent = formatCurrency(cashRequirement);

    const sources = Object.entries(fundingSources).sort((a, b) => b[1].amount - a[1].amount);
    const cashNames = sources.filter(([, entry]) => entry.cash).map(([name]) => name);
    const total = sources.reduce((sum, [, entry]) => sum + entry.amount, 0);

    const note = document.getElementById("cashToWithdrawNote");
    if (note) {
        note.textContent = cashNames.length
            ? `For the bills paid from ${cashNames.join(" and ")}. Bills paid from a bank account or card aren't withdrawn.`
            : "No bills are paid in cash, so there's nothing to withdraw.";
    }
    const hint = document.getElementById("hint-cashPlanner");
    if (hint) {
        hint.textContent = "To withdraw this month";
        if (typeof setDetailFigure === "function") {
            setDetailFigure(hint, { value: formatCurrencyWhole(cashRequirement) });
        }
    }

    fundingContainer.innerHTML = sources.map(
        ([source, entry]) => `
                <div class="funding-row">
                    <span class="label">
                        ${escapeHtml(source)}
                        <small class="funding-meta">
                            ${entry.bills} ${entry.bills === 1 ? "bill" : "bills"}${entry.cash ? " · withdraw" : ""}
                        </small>
                    </span>
                    <span class="amount">
                        ${formatCurrency(entry.amount)}
                    </span>
                </div>
            `).join("") + (sources.length ? `
                <div class="funding-row funding-total">
                    <span class="label">All monthly bills</span>
                    <span class="amount">${formatCurrency(total)}</span>
                </div>` : `<div class="funding-row"><span class="label">No recurring bills yet</span></div>`);
}

// ====================
// Shared UI Helpers
// ====================

function scrollToCardStart(elementId, offset = 100) {
    const el = document.getElementById(elementId);

    if (!el) return;

    // Each tab is its own screen (tabs.js): open the card's tab
    // first, and leave the Ask chat if it is open.
    if (typeof closeAskSheet === "function") closeAskSheet();
    if (typeof showTabFor === "function" && showTabFor(el)) {
        requestAnimationFrame(() => scrollToCardStart(elementId, offset));
        return;
    }

    const top =
        el.getBoundingClientRect().top +
        window.pageYOffset -
        offset;

    window.scrollTo({
        top,
        behavior: "smooth"
    });
}
