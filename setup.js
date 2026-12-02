/**
 * ============================================================
 * FIRST-RUN SETUP
 * ============================================================
 *
 * A full-screen, five-step flow that gets a new subscriber from
 * an empty app to tailored advice in a few minutes:
 *
 *   0 Welcome
 *   1 Accounts and their jobs  -> addAccount / updateAccount
 *   2 Income and bills         -> addRecurringBill
 *   3 Goals                    -> addGoal
 *   4 How you manage money     -> profile.js (this device)
 *   5 Your plan                -> tailored targets + first move
 *
 * Accounts, bills and goals are saved to the Sheet with the same
 * Code.gs actions the normal forms use, so no Code.gs change is
 * needed. The money profile (risk, cushion, ranking, paydays,
 * account jobs) is saved on this device by profile.js.
 *
 * It opens by itself when there are no accounts yet. People who
 * already have data get a "Personalize your advisor" prompt on
 * the advisor home and a "Your money profile" row in Settings.
 *
 * ============================================================
 */

const SETUP_DISMISSED_KEY = "setupDismissed"; // setting name in userSettings.js
const SETUP_STEPS = 5;

// "like" finds a goal you already have under another name, so the
// suggestion shows as added instead of making a second one.
const GOAL_SUGGESTIONS = [
    { name: "House down payment", iconName: "house", like: /down ?payment|\b(house|home|condo)\b/, unless: /\bpay ?off\b|\bpayoff\b|\bloan\b/ },
    { name: "Travel", iconName: "plane", like: /\b(travel|trip|vacation|holiday)\b/ },
    { name: "Pay off a loan early", iconName: "credit-card", like: /\bpay ?off\b|\bpayoff\b/ },
    { name: "Child's education", iconName: "graduation-cap", like: /\b(education|tuition|school|college)\b/ },
    { name: "Retirement", iconName: "piggy-bank", like: /\bretire/ },
    { name: "New car", iconName: "car", like: /\b(car|vehicle)\b/, unless: /\bpay ?off\b|\bpayoff\b|\bloan\b/ }
];

const DEBT_KINDS = ["Credit Card", "Car Loan", "Housing Loan", "Personal Loan", "Student Loan", "Other Debt"];

let setupState = null;

// ---------- Small helpers ----------

function setupParseMoney(value) {
    const number = parseFloat(String(value || "").replace(/[₱,\s]/g, ""));
    return Number.isFinite(number) ? number : 0;
}

function setupMoneyInput(value) {
    return value ? Number(value).toLocaleString("en-US", { maximumFractionDigits: 2 }) : "";
}

function setupOrdinal(day) {
    const n = Number(day);
    const suffix = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th");
    return `${n}${suffix}`;
}

function setupIsLiquid(account) {
    return account.netWorthType !== "Liability" &&
        ["cash", "checking", "savings"].includes(String(account.assetClass || account.type || "").toLowerCase());
}

function setupMonthsUntil(monthValue) {
    if (!/^\d{4}-\d{2}$/.test(String(monthValue || ""))) return 0;
    const [year, month] = monthValue.split("-").map(Number);
    const now = new Date();
    return Math.max(1, (year - now.getFullYear()) * 12 + (month - 1 - now.getMonth()));
}

function setupMonthLabel(monthValue) {
    if (!/^\d{4}-\d{2}$/.test(String(monthValue || ""))) return "";
    const [year, month] = monthValue.split("-").map(Number);
    return new Date(year, month - 1, 1).toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

function setupGoalMonthly(goal) {
    const months = setupMonthsUntil(goal.by);
    if (!months || !goal.target) return 0;
    return Math.ceil(Math.max(0, goal.target) / months / 100) * 100;
}

function setupMonthlyBills() {
    return setupState.bills.reduce((sum, bill) => sum + Number(bill.amount || 0), 0);
}

function wasSetupDismissed() {
    return readUserSetting(SETUP_DISMISSED_KEY, "false") === "true";
}

function setSetupDismissed(value) {
    writeUserSetting(SETUP_DISMISSED_KEY, value ? "true" : "false");
}

// ---------- Opening and closing ----------

function buildSetupState(options = {}) {
    const profile = getSavedProfile() || {};
    const targets = getProfileTargets(hasSavedProfile() ? profile : null);
    const accounts = (appData.accounts || [])
        .filter(account => account.active !== false)
        .map(account => ({
            accountId: account.accountId,
            name: account.accountName || account.name,
            balance: Number(account.currentBalance ?? account.balance ?? 0),
            netWorthType: account.netWorthType || "Asset",
            assetClass: account.assetClass || account.type || "Cash",
            protected: !!account.protected,
            liquid: setupIsLiquid(account),
            role: getAccountRole(account, profile),
            savedRole: getAccountRole(account, profile),
            setAsideFor: getAccountSetAsideFor(account, profile),
            isNew: false
        }));
    const bills = (appData.recurringBills || [])
        .filter(bill => bill.active !== false)
        .map(bill => ({
            billId: bill.billId,
            name: bill.billName || bill.name || "Bill",
            amount: Number(bill.defaultAmount || 0),
            dueDay: Number(bill.dueDay || 0),
            accountId: bill.accountId || "",
            variable: String(bill.amountType || "").toLowerCase() === "variable",
            isNew: false
        }));
    const goals = (appData.goals || [])
        .filter(goal => typeof getGoalLifecycleState !== "function" || getGoalLifecycleState(goal) !== "ARCHIVED")
        .map(goal => ({
            goalId: goal.goalId || goal.id,
            name: goal.goal || goal.name || "Goal",
            target: Number(goal.target || 0),
            current: Number(goal.current || 0),
            monthly: Number(goal.monthlyContribution || 0),
            isNew: false
        }));
    const paydays = targets.paydays;
    return {
        mode: options.mode || (accounts.length ? "personalize" : "full"),
        step: options.start || 0,
        saving: false,
        expanded: null,
        accountDraft: null,
        billDraft: null,
        accounts,
        bills,
        goals,
        income: {
            takeHome: Number(profile.takeHome || 0),
            frequency: typeof isIrregularIncome === "function" && isIrregularIncome()
                ? "irregular"
                : paydays.length > 1 ? "twice" : "monthly",
            paydays: paydays.length > 1 ? paydays : [paydays[0], 30],
            stability: INCOME_STABILITY[profile.stability] ? profile.stability : "some"
        },
        profile: {
            risk: RISK_LEVELS[profile.risk] ? profile.risk : "balanced",
            dependents: Math.max(0, Math.floor(Number(profile.dependents) || 0)),
            reserveMonths: Number(profile.reserveMonths) || null,
            priorities: normalizePriorities(profile.priorities)
        },
        plan: null
    };
}

function openSetup(options = {}) {
    setupState = buildSetupState(options);
    const overlay = document.getElementById("setupFlow");
    if (!overlay) return;
    overlay.classList.add("show");
    document.documentElement.classList.add("setup-open");
    renderSetup();
}

function closeSetup(dismiss = true) {
    if (dismiss) setSetupDismissed(true);
    document.getElementById("setupFlow")?.classList.remove("show");
    document.documentElement.classList.remove("setup-open");
    setupState = null;
    loadSetupPrompt();
}

function openProfileSetup() {
    if (typeof closeSettings === "function") closeSettings();
    openSetup({ mode: "personalize", start: 4 });
}

// Called after the first load: a brand-new subscriber (no
// accounts, data loaded fine) goes straight into setup.
function maybeStartSetup() {
    if (typeof lastLoadSucceeded !== "undefined" && !lastLoadSucceeded) return;
    const hasAccounts = (appData.accounts || []).some(account => account.active !== false);
    if (!hasAccounts && !wasSetupDismissed()) openSetup({ mode: "full" });
}

// The prompt above the advisor card while no profile is saved.
function loadSetupPrompt() {
    const slot = document.getElementById("setupPrompt");
    if (!slot) return;
    if (hasSavedProfile()) {
        slot.innerHTML = "";
        return;
    }
    slot.innerHTML = `<button type="button" class="setup-prompt" onclick="openSetup({ mode: 'personalize' })">
        <span class="setup-prompt-icon">${icon("sparkles")}</span>
        <span class="setup-prompt-text">
            <span class="setup-prompt-title">Personalize your advisor</span>
            <span class="setup-prompt-desc">2 minutes. Your cushion, returns and priorities instead of standard rules.</span>
        </span>
        <span class="setup-prompt-chevron">${icon("chevron-right")}</span>
    </button>`;
}

// ---------- Navigation ----------

function setupGo(step) {
    setupState.step = Math.max(0, Math.min(SETUP_STEPS, step));
    setupState.expanded = null;
    setupState.accountDraft = null;
    setupState.billDraft = null;
    renderSetup();
    const scroller = document.querySelector("#setupFlow .setup-scroll");
    if (scroller) scroller.scrollTop = 0;
}

function setupBack() {
    setupGo(setupState.step - 1);
}

async function setupContinue() {
    if (!setupState || setupState.saving) return;
    const step = setupState.step;
    try {
        setupState.saving = true;
        renderSetup();
        if (step === 1) await saveSetupAccounts();
        if (step === 2) await saveSetupBills();
        if (step === 3) await saveSetupGoals();
        if (step === 4) await finishSetupProfile();
        setupState.saving = false;
        setupGo(step + 1);
    } catch (error) {
        console.error("Setup save failed:", error);
        setupState.saving = false;
        renderSetup();
        if (typeof showStatus === "function") {
            showStatus("Couldn't save that step. Check your connection and try again.", "error");
        }
    }
}

// ---------- Saving each step ----------

async function setupApi(action, params) {
    const response = await apiPost(action, { mode: appMode, ...params });
    const result = await response.json();
    if (!result || result.success === false) {
        throw new Error((result && (result.error || result.message)) || `${action} failed`);
    }
    return result;
}

async function saveSetupAccounts() {
    for (const account of setupState.accounts) {
        const isProtected = account.role === "emergency" || account.role === "setaside";
        if (account.isNew) {
            const result = await setupApi("addAccount", {
                name: account.name,
                netWorthType: account.netWorthType,
                assetClass: account.assetClass,
                type: account.assetClass,
                openingBalance: account.balance,
                currentBalance: account.balance,
                protected: isProtected,
                minimumBalance: 0
            });
            account.accountId = result.accountId || account.accountId;
            account.isNew = false;
            account.protected = isProtected;
            account.savedRole = account.role;
            setupState.dirty = true;
        } else if (account.liquid && account.protected !== isProtected) {
            await setupApi("updateAccount", { accountId: account.accountId, protected: isProtected });
            account.protected = isProtected;
            setupState.dirty = true;
        }
    }
}

function setupDefaultExpenseCategory() {
    const category = (appData.categories || []).find(cat => cat.budgetType === "Expense");
    return category ? category.categoryName : "";
}

async function saveSetupBills() {
    for (const bill of setupState.bills) {
        if (!bill.isNew) continue;
        await setupApi("addRecurringBill", {
            billName: bill.name,
            commitmentType: "BILL",
            budgetType: "Expense",
            budgetPosition: bill.category || setupDefaultExpenseCategory(),
            amountType: bill.variable ? "Variable" : "Fixed",
            amount: bill.amount,
            dueDay: bill.dueDay,
            account: bill.accountId || ""
        });
        bill.isNew = false;
        setupState.dirty = true;
    }
}

async function saveSetupGoals() {
    for (const goal of setupState.goals) {
        if (!goal.isNew) continue;
        if (!goal.name || !goal.target) continue;
        // Typed a goal you already have: keep the one you have.
        if (setupFindExistingGoal(goal.name, goal)) {
            goal.isNew = false;
            goal.duplicate = true;
            continue;
        }
        const result = await setupApi("addGoal", {
            goal: goal.name,
            target: goal.target,
            current: 0,
            monthlyContribution: setupGoalMonthly(goal),
            goalMode: "VIRTUAL",
            protectionRole: "OPTIONAL",
            goalAccountId: ""
        });
        goal.goalId = result.goalId || goal.goalId;
        goal.isNew = false;
        setupState.dirty = true;
    }
    setupState.goals = setupState.goals.filter(goal => !goal.isNew && !goal.duplicate);
}

function getSetupProfile() {
    const income = setupState.income;
    const accountRoles = {};
    setupState.accounts.forEach(account => {
        if (!account.accountId || !account.liquid) return;
        accountRoles[account.accountId] = {
            role: account.role,
            setAsideFor: account.role === "setaside" ? account.setAsideFor || "" : ""
        };
    });
    return {
        takeHome: income.takeHome,
        stability: income.stability,
        paydays: income.frequency === "twice" ? income.paydays.slice(0, 2) : [income.paydays[0]],
        risk: setupState.profile.risk,
        dependents: setupState.profile.dependents,
        reserveMonths: setupState.profile.reserveMonths,
        priorities: setupState.profile.priorities,
        accountRoles,
        completedAt: new Date().toISOString()
    };
}

async function finishSetupProfile() {
    saveProfile(getSetupProfile());
    if (typeof setIncomePattern === "function") {
        setIncomePattern(setupState.income.frequency === "irregular" ? "irregular" : "paydays", { quiet: true });
    }
    if (setupState.dirty && typeof loadData === "function") await loadData();
    setupState.dirty = false;
    if (typeof refreshUI === "function") await refreshUI();
    setupState.plan = buildSetupPlan();
}

function buildSetupPlan() {
    const targets = getProfileTargets(getSavedProfile());
    const position = getCapitalPosition();
    const accounts = appData.accounts || [];
    const protectedTotal = accounts
        .filter(account => account.netWorthType === "Asset" && isLiquidAccount(account) && account.protected)
        .reduce((sum, account) => sum + Math.max(0,
            Number(account.currentBalance ?? account.balance ?? 0) - Number(account.minimumBalance ?? 0)), 0);
    const protectedNames = accounts
        .filter(account => account.netWorthType === "Asset" && isLiquidAccount(account) && account.protected)
        .map(account => account.accountName || account.name);
    const brief = window.qaWealthBrief || {};
    return {
        targets,
        cushion: position.bufferTarget,
        stillNeeded: position.reserveStillNeeded,
        monthlyExpenses: position.monthlyObligations,
        protectedTotal,
        protectedNames,
        spareCash: position.excessCash,
        headline: brief.headline || "",
        reason: (brief.narrative && brief.narrative.reason) || brief.advisorReason || ""
    };
}

// ---------- Step 1: accounts ----------

function setupToggleAccount(index) {
    setupState.expanded = setupState.expanded === index ? null : index;
    renderSetup();
}

function setupSetRole(index, role) {
    const account = setupState.accounts[index];
    if (!account || !account.liquid) return;
    account.role = role;
    renderSetup();
}

function setupSetAsideFor(index, value) {
    const account = setupState.accounts[index];
    if (account) account.setAsideFor = value;
}

function setupStartAccount() {
    setupState.expanded = null;
    setupState.accountDraft = { name: "", balance: "", role: "everyday", debtKind: "Credit Card", setAsideFor: "" };
    renderSetup();
    document.getElementById("setupAccountName")?.focus();
}

function setupDraftField(field, value) {
    if (setupState.accountDraft) setupState.accountDraft[field] = value;
}

function setupDraftRole(role) {
    if (!setupState.accountDraft) return;
    setupState.accountDraft.role = role;
    renderSetup();
}

function setupAddAccount() {
    const draft = setupState.accountDraft;
    if (!draft) return;
    const name = String(draft.name || "").trim();
    if (typeof checkFields === "function") {
        const balanceText = String(draft.balance || "").replace(/[₱,\s]/g, "");
        const ok = checkFields([
            { field: "setupAccountName", ok: !!name, message: "Give the account a name, e.g. BPI Savings." },
            { field: "setupAccountBalance", ok: !balanceText || (Number.isFinite(Number(balanceText)) && Number(balanceText) >= 0),
                message: "Type the amount in numbers, like 15250.50." }
        ], document.getElementById("setupFlow"));
        if (!ok) return;
    } else if (!name) {
        showStatus("Give the account a name, e.g. BPI Savings.", "warning");
        return;
    }
    const isDebt = draft.role === "debt";
    const assetClass = isDebt ? draft.debtKind : draft.role === "investing" ? "Investment" : "Savings";
    setupState.accounts.push({
        accountId: "",
        name,
        balance: setupParseMoney(draft.balance),
        netWorthType: isDebt ? "Liability" : "Asset",
        assetClass,
        protected: false,
        liquid: !isDebt && draft.role !== "investing",
        role: draft.role,
        setAsideFor: draft.role === "setaside" ? draft.setAsideFor : "",
        isNew: true
    });
    setupState.accountDraft = null;
    renderSetup();
}

function setupRemoveNewAccount(index) {
    if (setupState.accounts[index]?.isNew) setupState.accounts.splice(index, 1);
    setupState.expanded = null;
    renderSetup();
}

function renderRoleChips(current, roles, handler) {
    return `<div class="setup-chips">${roles.map(role => {
        const meta = ACCOUNT_ROLES[role];
        const on = role === current;
        return `<button type="button" class="setup-chip ${on ? "on" : ""}" aria-pressed="${on}"
            onclick="${handler}('${role}')">${on ? icon(meta.iconName) : ""}${escapeHtml(meta.label)}</button>`;
    }).join("")}</div>`;
}

function renderSetupAccounts() {
    const rows = setupState.accounts.map((account, index) => {
        const meta = ACCOUNT_ROLES[account.role] || ACCOUNT_ROLES.everyday;
        const open = setupState.expanded === index;
        const tag = account.role === "setaside" && account.setAsideFor
            ? `Set aside: ${account.setAsideFor}`
            : meta.long;
        const balance = account.netWorthType === "Liability"
            ? `${formatCurrency(Math.abs(account.balance))}`
            : formatCurrency(account.balance);
        const editor = open && account.liquid ? `
            <div class="setup-role">
                <div class="setup-flabel">${labelWithHelp("What is this account for?", "accountRoles")}</div>
                ${renderRoleChips(account.role, ["everyday", "emergency", "setaside"], `setupSetRole.bind(null, ${index})`)}
                ${account.role === "setaside" ? `
                    <label class="setup-flabel" for="setupAside${index}">Set aside for</label>
                    <input id="setupAside${index}" class="setup-input" type="text" placeholder="e.g. Car loan payments"
                        value="${escapeHtml(account.setAsideFor || "")}" oninput="setupSetAsideFor(${index}, this.value)">` : ""}
                ${account.isNew ? `<button type="button" class="setup-link" onclick="setupRemoveNewAccount(${index})">Remove</button>` : ""}
            </div>` : "";
        return `<div class="setup-card ${open ? "open" : ""}">
            <button type="button" class="setup-row" ${account.liquid ? `onclick="setupToggleAccount(${index})"` : "disabled"}>
                <span class="setup-ic">${icon(meta.iconName)}</span>
                <span class="setup-row-text">
                    <span class="setup-n">${escapeHtml(account.name)}${account.isNew ? ' <span class="setup-new">New</span>' : ""}</span>
                    <span class="setup-tag ${meta.tone ? `tone-${meta.tone}` : ""}">${escapeHtml(tag)}</span>
                </span>
                <span class="setup-amt">${balance}</span>
            </button>
            ${editor}
        </div>`;
    }).join("");

    const draft = setupState.accountDraft;
    const draftForm = draft ? `
        <div class="setup-card open">
            <label class="setup-flabel" for="setupAccountName" style="margin-top:0">Account name</label>
            <input id="setupAccountName" class="setup-input" type="text" placeholder="e.g. BPI Savings"
                value="${escapeHtml(draft.name)}" oninput="setupDraftField('name', this.value)">
            <label class="setup-flabel" for="setupAccountBalance">${draft.role === "debt" ? "Amount owed" : "Balance today"}</label>
            <div class="setup-input-wrap"><span class="setup-pre">₱</span><input id="setupAccountBalance" class="setup-input" type="text" inputmode="decimal"
                placeholder="0" value="${escapeHtml(draft.balance)}" oninput="setupDraftField('balance', this.value)"></div>
            <div class="setup-flabel">${labelWithHelp("Its job", "accountRoles")}</div>
            ${renderRoleChips(draft.role, Object.keys(ACCOUNT_ROLES), "setupDraftRole")}
            ${draft.role === "setaside" ? `
                <label class="setup-flabel" for="setupDraftAside">Set aside for</label>
                <input id="setupDraftAside" class="setup-input" type="text" placeholder="e.g. Car loan payments"
                    value="${escapeHtml(draft.setAsideFor)}" oninput="setupDraftField('setAsideFor', this.value)">` : ""}
            ${draft.role === "debt" ? `
                <label class="setup-flabel" for="setupDebtKind">${labelWithHelp("Kind", "accountCategory")}</label>
                <select id="setupDebtKind" class="setup-input" onchange="setupDraftField('debtKind', this.value)">
                    ${DEBT_KINDS.map(kind => `<option ${kind === draft.debtKind ? "selected" : ""}>${kind}</option>`).join("")}
                </select>` : ""}
            <div class="setup-inline-actions">
                <button type="button" class="setup-btn-secondary" onclick="setupState.accountDraft = null; renderSetup()">Cancel</button>
                <button type="button" class="setup-btn-secondary strong" onclick="setupAddAccount()">Add account</button>
            </div>
        </div>` : `<button type="button" class="setup-add" onclick="setupStartAccount()">${icon("plus")} Add ${setupState.accounts.length ? "another" : "an"} account</button>`;

    return `
        <h1 class="setup-h1">Your accounts</h1>
        <p class="setup-lead">Give each account a job, so your advisor knows which money it can move. Tap an account to change its job.</p>
        <div class="setup-list">${rows || ""}${draftForm}</div>
        <p class="setup-note">${icon("shield-check")} Emergency fund and set-aside money is protected: the advisor never counts it as spare cash.</p>`;
}

// ---------- Step 2: income and bills ----------

function setupIncome(field, value) {
    const income = setupState.income;
    if (field === "takeHome") income.takeHome = setupParseMoney(value);
    if (field === "payday0" || field === "payday1") {
        const day = Math.max(1, Math.min(31, Math.floor(Number(value) || 1)));
        income.paydays[field === "payday0" ? 0 : 1] = day;
    }
}

function setupIncomeChoice(field, value) {
    setupState.income[field] = value;
    renderSetup();
}

function setupStartBill() {
    const firstEveryday = setupState.accounts.find(account => account.liquid && account.accountId);
    setupState.billDraft = {
        name: "", amount: "", dueDay: "", variable: false,
        accountId: firstEveryday ? firstEveryday.accountId : "",
        category: setupDefaultExpenseCategory()
    };
    renderSetup();
    document.getElementById("setupBillName")?.focus();
}

function setupBillField(field, value) {
    if (setupState.billDraft) setupState.billDraft[field] = value;
}

function setupAddBill() {
    const draft = setupState.billDraft;
    if (!draft) return;
    const amount = setupParseMoney(draft.amount);
    const dueDay = Math.floor(Number(draft.dueDay));
    if (typeof checkFields === "function") {
        const day = Number(draft.dueDay);
        const ok = checkFields([
            { field: "setupBillName", ok: !!String(draft.name).trim(), message: "Give the bill a name, like Rent." },
            { field: "setupBillAmount", ok: amount > 0, message: "Enter an amount above zero." },
            { field: "setupBillDue", ok: Number.isInteger(day) && day >= 1 && day <= 31, message: "Enter a day from 1 to 31." }
        ], document.getElementById("setupFlow"));
        if (!ok) return;
    } else if (!String(draft.name).trim() || !amount || !(dueDay >= 1 && dueDay <= 31)) {
        showStatus("Add a name, an amount and a due day (1 to 31).", "warning");
        return;
    }
    setupState.bills.push({
        billId: "",
        name: String(draft.name).trim(),
        amount,
        dueDay,
        accountId: draft.accountId,
        category: draft.category,
        variable: !!draft.variable,
        isNew: true
    });
    setupState.billDraft = null;
    renderSetup();
}

function setupRemoveBill(index) {
    if (setupState.bills[index]?.isNew) setupState.bills.splice(index, 1);
    renderSetup();
}

function renderSegment(field, options, current) {
    return `<div class="setup-seg" role="radiogroup" style="grid-template-columns:repeat(${options.length},1fr)">
        ${options.map(([value, label]) => `<button type="button" role="radio" aria-checked="${value === current}"
            class="${value === current ? "on" : ""}" onclick="setupIncomeChoice('${field}', '${value}')">${escapeHtml(label)}</button>`).join("")}
    </div>`;
}

function renderSetupIncome() {
    const income = setupState.income;
    const total = setupMonthlyBills();
    const share = income.takeHome > 0 ? Math.round(total / income.takeHome * 100) : 0;
    const accountName = id => (setupState.accounts.find(account => account.accountId === id) || {}).name || "";
    const bills = setupState.bills.map((bill, index) => `
        <div class="setup-bill">
            <span class="setup-ic">${icon(bill.variable ? "zap" : "receipt-text")}</span>
            <span class="setup-row-text">
                <span class="setup-n">${escapeHtml(bill.name)}${bill.isNew ? ' <span class="setup-new">New</span>' : ""}</span>
                <span class="setup-m">Due the ${setupOrdinal(bill.dueDay)}${bill.variable ? " · varies" : ""}${accountName(bill.accountId) ? ` · paid from ${escapeHtml(accountName(bill.accountId))}` : ""}</span>
            </span>
            <span class="setup-amt">${bill.variable ? "~" : ""}${formatCurrencyWhole(bill.amount)}</span>
            ${bill.isNew ? `<button type="button" class="setup-x" aria-label="Remove ${escapeHtml(bill.name)}" onclick="setupRemoveBill(${index})">${icon("x")}</button>` : ""}
        </div>`).join("");

    const draft = setupState.billDraft;
    const payable = setupState.accounts.filter(account => account.liquid && account.accountId);
    const categories = (appData.categories || []).filter(cat => cat.budgetType === "Expense");
    const draftForm = draft ? `
        <div class="setup-card open" style="margin-top:12px">
            <label class="setup-flabel" for="setupBillName" style="margin-top:0">Bill</label>
            <input id="setupBillName" class="setup-input" type="text" placeholder="e.g. Rent" value="${escapeHtml(draft.name)}" oninput="setupBillField('name', this.value)">
            <div class="setup-two">
                <div><label class="setup-flabel" for="setupBillAmount">Amount</label>
                    <div class="setup-input-wrap"><span class="setup-pre">₱</span><input id="setupBillAmount" class="setup-input" type="text" inputmode="decimal" placeholder="0" value="${escapeHtml(draft.amount)}" oninput="setupBillField('amount', this.value)"></div></div>
                <div><label class="setup-flabel" for="setupBillDue">Due day</label>
                    <input id="setupBillDue" class="setup-input" type="number" min="1" max="31" inputmode="numeric" placeholder="1 to 31" value="${escapeHtml(draft.dueDay)}" oninput="setupBillField('dueDay', this.value)"></div>
            </div>
            ${payable.length ? `<label class="setup-flabel" for="setupBillAccount">${labelWithHelp("Paid from", "whichAccount")}</label>
            <select id="setupBillAccount" class="setup-input" onchange="setupBillField('accountId', this.value)">
                ${payable.map(account => `<option value="${escapeHtml(account.accountId)}" ${account.accountId === draft.accountId ? "selected" : ""}>${escapeHtml(account.name)}</option>`).join("")}
            </select>` : ""}
            ${categories.length ? `<label class="setup-flabel" for="setupBillCategory">${labelWithHelp("Category", "category")}</label>
            <select id="setupBillCategory" class="setup-input" onchange="setupBillField('category', this.value)">
                ${categories.map(cat => `<option ${cat.categoryName === draft.category ? "selected" : ""}>${escapeHtml(cat.categoryName)}</option>`).join("")}
            </select>` : ""}
            <label class="setup-check"><input type="checkbox" ${draft.variable ? "checked" : ""} onchange="setupBillField('variable', this.checked)"> The amount changes each month</label>
            <div class="setup-inline-actions">
                <button type="button" class="setup-btn-secondary" onclick="setupState.billDraft = null; renderSetup()">Cancel</button>
                <button type="button" class="setup-btn-secondary strong" onclick="setupAddBill()">Add bill</button>
            </div>
        </div>` : `<button type="button" class="setup-add" style="margin-top:12px" onclick="setupStartBill()">${icon("plus")} Add a bill</button>`;

    return `
        <h1 class="setup-h1">Income and bills</h1>
        <label class="setup-flabel" for="setupTakeHome">${income.frequency === "irregular" ? "Usual monthly income, a rough average" : "Monthly take-home pay"}</label>
        <div class="setup-input-wrap"><span class="setup-pre">₱</span><input id="setupTakeHome" class="setup-input" type="text" inputmode="decimal" placeholder="0"
            value="${setupMoneyInput(income.takeHome)}" oninput="setupIncome('takeHome', this.value)"><span class="setup-suf">after tax</span></div>
        <div class="setup-flabel">${labelWithHelp("You're paid", "payFrequency")}</div>
        ${renderSegment("frequency", [["monthly", "Once a month"], ["twice", "Twice a month"], ["irregular", "It varies"]], income.frequency)}
        ${income.frequency === "irregular" ? `
        <p class="setup-note">${icon("hand-coins")} No fixed payday. Safe to Spend keeps back 30 days of bills, and your steps start in any week money comes in.</p>` : `
        <div class="setup-flabel">${income.frequency === "twice" ? "Paydays (day of the month)" : "Payday (day of the month)"}</div>
        <div class="setup-two">
            <input class="setup-input" type="number" min="1" max="31" inputmode="numeric" aria-label="First payday" value="${income.paydays[0]}" oninput="setupIncome('payday0', this.value)">
            ${income.frequency === "twice" ? `<input class="setup-input" type="number" min="1" max="31" inputmode="numeric" aria-label="Second payday" value="${income.paydays[1]}" oninput="setupIncome('payday1', this.value)">` : "<span></span>"}
        </div>`}
        <div class="setup-flabel">${labelWithHelp("How steady is your income?", "incomeStability")}</div>
        ${renderSegment("stability", Object.entries(INCOME_STABILITY).map(([key, meta]) => [key, meta.label]), income.stability)}
        <div class="setup-sh"><span>Monthly bills</span><span class="setup-sh-right">${formatCurrencyWhole(total)}${share ? ` · ${share}% of pay` : ""}</span></div>
        <div class="setup-bills">${bills || `<p class="setup-m" style="padding:10px 0">No bills yet. Add rent, utilities and loan payments so the advisor keeps cash for them.</p>`}</div>
        ${draftForm}`;
}

// ---------- Step 3: goals ----------

// A goal you already have, matched by name ("Retirement" matches
// "Retirement Fund"), so a suggestion never adds it twice.
function setupGoalKey(name) {
    return String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function setupFindExistingGoal(name, skip) {
    const key = setupGoalKey(name);
    if (!key) return null;
    const suggestion = GOAL_SUGGESTIONS.find(item => item.name === name);
    return (setupState.goals || []).find(goal => {
        if (goal === skip || goal.isNew) return false;
        const other = setupGoalKey(goal.name);
        if (!other) return false;
        if (other === key || ` ${other} `.includes(` ${key} `) || ` ${key} `.includes(` ${other} `)) return true;
        return !!(suggestion && suggestion.like && suggestion.like.test(other) &&
            !(suggestion.unless && suggestion.unless.test(other)));
    }) || null;
}

function setupToggleSuggestion(suggestionIndex) {
    const name = (GOAL_SUGGESTIONS[suggestionIndex] || {}).name;
    if (!name) return;
    if (setupFindExistingGoal(name)) return;
    const existing = setupState.goals.findIndex(goal => goal.isNew && goal.name === name);
    if (existing >= 0) {
        setupState.goals.splice(existing, 1);
    } else {
        const suggestion = GOAL_SUGGESTIONS.find(item => item.name === name);
        setupState.goals.push({ name, target: 0, by: "", isNew: true, iconName: suggestion ? suggestion.iconName : "target" });
    }
    renderSetup();
}

function setupAddCustomGoal() {
    setupState.goals.push({ name: "", target: 0, by: "", isNew: true, custom: true, iconName: "target" });
    renderSetup();
}

function setupGoalField(index, field, value) {
    const goal = setupState.goals[index];
    if (!goal) return;
    if (field === "target") goal.target = setupParseMoney(value);
    else goal[field] = value;
    const hint = document.getElementById(`setupGoalHint${index}`);
    if (hint) hint.innerHTML = renderGoalHint(goal);
}

function setupRemoveGoal(index) {
    if (setupState.goals[index]?.isNew) setupState.goals.splice(index, 1);
    renderSetup();
}

function renderGoalHint(goal) {
    const have = goal.custom ? setupFindExistingGoal(goal.name, goal) : null;
    if (have) return `${icon("info")} You already have ${escapeHtml(have.name)}, so this won't be added twice.`;
    const monthly = setupGoalMonthly(goal);
    if (!monthly) return `${icon("target")} Add an amount and a date to see the monthly saving.`;
    const pay = setupState.income.takeHome;
    const share = pay > 0 ? `, or ${Math.round(monthly / pay * 100)}% of your pay` : "";
    return `${icon("target")} About ${formatCurrencyWhole(monthly)} a month${share}.`;
}

function renderSetupGoals() {
    const chosen = new Set(setupState.goals.filter(goal => goal.isNew).map(goal => goal.name));
    const chips = GOAL_SUGGESTIONS.map((item, suggestionIndex) => {
        const have = setupFindExistingGoal(item.name);
        if (have) {
            return `<button type="button" class="setup-chip have" disabled aria-disabled="true" title="You already have ${escapeHtml(have.name)}">${icon("check")}${escapeHtml(item.name)} · added</button>`;
        }
        const on = chosen.has(item.name);
        return `<button type="button" class="setup-chip ${on ? "on" : ""}" aria-pressed="${on}"
            onclick="setupToggleSuggestion(${suggestionIndex})">${on ? icon("check") : ""}${escapeHtml(item.name)}</button>`;
    }).join("") + `<button type="button" class="setup-chip" onclick="setupAddCustomGoal()">${icon("plus")}Other</button>`;

    const cards = setupState.goals.map((goal, index) => {
        if (!goal.isNew) {
            return `<div class="setup-card"><div class="setup-row static">
                <span class="setup-ic">${icon("target")}</span>
                <span class="setup-row-text"><span class="setup-n">${escapeHtml(goal.name)}</span>
                <span class="setup-m">${formatCurrencyWhole(goal.current)} of ${formatCurrencyWhole(goal.target)}${goal.monthly ? ` · ${formatCurrencyWhole(goal.monthly)} a month` : ""}</span></span>
            </div></div>`;
        }
        return `<div class="setup-card open">
            <div class="setup-row static">
                <span class="setup-ic">${icon(goal.iconName || "target")}</span>
                ${goal.custom
                    ? `<input class="setup-input" type="text" placeholder="Goal name" aria-label="Goal name" value="${escapeHtml(goal.name)}" oninput="setupGoalField(${index}, 'name', this.value)">`
                    : `<span class="setup-n">${escapeHtml(goal.name)}</span>`}
                <button type="button" class="setup-x" aria-label="Remove goal" onclick="setupRemoveGoal(${index})">${icon("x")}</button>
            </div>
            <div class="setup-two goal">
                <div><label class="setup-flabel" for="setupGoalTarget${index}">Target</label>
                    <div class="setup-input-wrap"><span class="setup-pre">₱</span><input id="setupGoalTarget${index}" class="setup-input" type="text" inputmode="decimal" placeholder="0"
                        value="${setupMoneyInput(goal.target)}" oninput="setupGoalField(${index}, 'target', this.value)"></div></div>
                <div><label class="setup-flabel" for="setupGoalBy${index}">By</label>
                    <input id="setupGoalBy${index}" class="setup-input" type="month" value="${escapeHtml(goal.by || "")}" onchange="setupGoalField(${index}, 'by', this.value)" oninput="setupGoalField(${index}, 'by', this.value)"></div>
            </div>
            <div class="setup-hint" id="setupGoalHint${index}">${renderGoalHint(goal)}</div>
        </div>`;
    }).join("");

    return `
        <h1 class="setup-h1">What are you working towards?</h1>
        <p class="setup-lead">Pick any that fit, or add your own.</p>
        <div class="setup-chips" style="margin-top:16px">${chips}</div>
        ${cards ? `<div class="setup-sh"><span>Your goals</span></div><div class="setup-list">${cards}</div>` : ""}
        <div class="setup-card dashed"><div class="setup-row static">
            <span class="setup-ic">${icon("shield-check")}</span>
            <span class="setup-row-text"><span class="setup-n soft">Safety cushion</span>
            <span class="setup-m">Handled for you. Its size is set in the next step.</span></span>
        </div></div>`;
}

// ---------- Step 4: how you manage money ----------

function setupProfileChoice(field, value) {
    const profile = setupState.profile;
    if (field === "risk") profile.risk = value;
    if (field === "dependents") profile.dependents = Math.max(0, Math.min(10, profile.dependents + value));
    if (field === "reserve") {
        const current = profile.reserveMonths || suggestReserveMonths(setupState.income.stability, profile.dependents);
        profile.reserveMonths = Math.max(1, Math.min(MAX_RESERVE_MONTHS, current + value));
    }
    if (field === "useSuggested") profile.reserveMonths = null;
    renderSetup();
}

function setupMovePriority(index, direction) {
    const list = setupState.profile.priorities;
    const target = index + direction;
    if (target < 0 || target >= list.length) return;
    [list[index], list[target]] = [list[target], list[index]];
    renderSetup();
}

function renderSetupProfile() {
    const profile = setupState.profile;
    const suggested = suggestReserveMonths(setupState.income.stability, profile.dependents);
    const months = profile.reserveMonths || suggested;
    const reason = getReserveReason(setupState.income.stability, profile.dependents);
    const risk = Object.entries(RISK_LEVELS).map(([key, meta]) => `
        <button type="button" class="setup-opt ${key === profile.risk ? "on" : ""}" aria-pressed="${key === profile.risk}" onclick="setupProfileChoice('risk', '${key}')">
            <span class="setup-opt-t">${meta.label}</span>
            <span class="setup-opt-d">${meta.note}</span>
            <span class="setup-opt-r">${Math.round(meta.annualReturn * 100)}%</span>
        </button>`).join("");
    const ranks = profile.priorities.map((key, index) => `
        <div class="setup-rank">
            <span class="setup-rank-no">${index + 1}</span>
            <span class="setup-rank-label">${PRIORITY_ITEMS[key].label}</span>
            <span class="setup-rank-pct">${Math.round(PRIORITY_WEIGHTS[index] * 100)}%${index === 0 ? " of spare cash" : ""}</span>
            <button type="button" class="setup-icon-btn" aria-label="Move ${PRIORITY_ITEMS[key].label} up" ${index === 0 ? "disabled" : ""} onclick="setupMovePriority(${index}, -1)">${icon("arrow-up")}</button>
            <button type="button" class="setup-icon-btn" aria-label="Move ${PRIORITY_ITEMS[key].label} down" ${index === profile.priorities.length - 1 ? "disabled" : ""} onclick="setupMovePriority(${index}, 1)">${icon("arrow-down")}</button>
        </div>`).join("");

    return `
        <h1 class="setup-h1">How you manage money</h1>
        <div class="setup-flabel">${labelWithHelp("Comfort with investment ups and downs", "investingStyle")}</div>
        <div class="setup-opts">${risk}</div>
        <p class="setup-m" style="margin-top:6px">Yearly return the advisor assumes in projections.</p>
        <div class="setup-two">
            <div><div class="setup-flabel">${labelWithHelp("People who rely on you", "dependents")}</div>
                <div class="setup-stepper">
                    <button type="button" aria-label="Fewer" onclick="setupProfileChoice('dependents', -1)">${icon("minus")}</button>
                    <span>${profile.dependents}</span>
                    <button type="button" aria-label="More" onclick="setupProfileChoice('dependents', 1)">${icon("plus")}</button>
                </div></div>
            <div><div class="setup-flabel">${labelWithHelp("Safety cushion", "emergencyCushion")}</div>
                <div class="setup-stepper">
                    <button type="button" aria-label="Fewer months" onclick="setupProfileChoice('reserve', -1)">${icon("minus")}</button>
                    <span>${months} mo</span>
                    <button type="button" aria-label="More months" onclick="setupProfileChoice('reserve', 1)">${icon("plus")}</button>
                </div></div>
        </div>
        <div class="setup-hint">${icon("info")}<span>We suggest ${suggested} months of expenses: ${escapeHtml(reason)}.
            ${profile.reserveMonths && profile.reserveMonths !== suggested ? ` <button type="button" class="setup-link inline" onclick="setupProfileChoice('useSuggested')">Use ${suggested} months</button>` : ""}</span></div>
        <div class="setup-flabel" style="margin-top:20px">${labelWithHelp("Rank what matters most after safety", "spareCashSplit")}</div>
        <div class="setup-rank lock">${icon("lock")}<span class="setup-rank-label">Safety cushion always comes first</span></div>
        ${ranks}`;
}

// ---------- Step 5: your plan ----------

function renderSetupPlan() {
    const plan = setupState.plan || buildSetupPlan();
    const targets = plan.targets;
    const order = targets.priorities;
    const tones = { debt: "attention", goals: "info", invest: "opportunity" };
    const split = order.map(key => Math.round(targets.split[PRIORITY_ITEMS[key].splitKey] * 100));
    const cushionValue = plan.cushion > 0 ? formatCurrencyWhole(plan.cushion) : `${targets.reserveMonths} months`;
    const cushionNote = plan.cushion > 0
        ? `${targets.reserveMonths} months of expenses. ${targets.reserveReason ? targets.reserveReason.charAt(0).toUpperCase() + targets.reserveReason.slice(1) + "." : ""}`
        : "Add your bills so the advisor can size it in pesos.";
    const shortNote = plan.stillNeeded > 0
        ? `${formatCurrencyWhole(plan.stillNeeded)} still to set aside.`
        : plan.cushion > 0 ? "Already fully set aside." : "";

    return `
        <h1 class="setup-h1">Your plan is ready.</h1>
        <p class="setup-lead">Set from your answers. Change any of it in Profile &amp; Settings.</p>
        <div class="setup-card hero">
            <div class="setup-label">Your targets</div>
            <div class="setup-kv"><span class="setup-k">Safety cushion</span><span class="setup-v">${cushionValue}<small>${escapeHtml(cushionNote)} ${escapeHtml(shortNote)}</small></span></div>
            <div class="setup-kv"><span class="setup-k">Assumed return</span><span class="setup-v">${Math.round(targets.annualReturn * 100)}% a year<small>${escapeHtml(targets.riskLabel)} comfort level</small></span></div>
            <div class="setup-kv"><span class="setup-k">Spare cash</span><span class="setup-v">${split.join(" / ")}
                <span class="setup-bar">${order.map((key, index) => `<i class="tone-bg-${tones[key]}" style="flex:${split[index]}"></i>`).join("")}</span>
                <small>${order.map(key => PRIORITY_ITEMS[key].short).join(" / ")}, from your ranking</small></span></div>
            ${setupState.income.frequency === "irregular"
                ? `<div class="setup-kv"><span class="setup-k">Income</span><span class="setup-v">Comes in at different times<small>30 days of bills are kept back first</small></span></div>`
                : `<div class="setup-kv"><span class="setup-k">Paydays</span><span class="setup-v">${targets.paydays.map(setupOrdinal).join(" and ")}<small>Bills due before payday are kept back first</small></span></div>`}
            ${plan.protectedTotal > 0 ? `<div class="setup-kv"><span class="setup-k">Protected</span><span class="setup-v">${formatCurrencyWhole(plan.protectedTotal)}<small>${escapeHtml(plan.protectedNames.join(" and "))} ${plan.protectedNames.length === 1 ? "is" : "are"} never counted as spare</small></span></div>` : ""}
        </div>
        ${plan.headline ? `<div class="setup-card">
            <div class="setup-label">First move</div>
            <div class="setup-n" style="font-size:15.5px;margin-top:6px">${escapeHtml(plan.headline)}</div>
            ${plan.reason ? `<div class="setup-m" style="margin-top:6px;line-height:1.5">${plan.reason}</div>` : ""}
        </div>` : ""}
        <p class="setup-note">${icon("info")} ${escapeHtml(ADVICE_NOTICE_SHORT)} The full notice is in Profile &amp; Settings &gt; Help.</p>`;
}

// ---------- Welcome ----------

function renderSetupWelcome() {
    const personalize = setupState.mode === "personalize";
    const steps = [
        ["Accounts and their jobs", "Which money is for spending, safety or a loan"],
        ["Income and bills", "Your payday and what's due each month"],
        ["Goals", "What you're working towards, and by when"],
        ["How you manage money", "Risk comfort, safety cushion, priorities"],
        ["Your plan", "Tailored targets and your first move"]
    ];
    return `
        <div class="setup-brand">Wealth Planner<small>Private</small></div>
        <h1 class="setup-h1 big">${personalize ? "Personalize<br>your advisor." : "Let's build<br>your plan."}</h1>
        <p class="setup-lead big">${personalize
            ? "Your accounts, bills and goals are already filled in. Check them, then tell the advisor how you like to manage money."
            : "Five short steps. Your advisor uses your answers to set targets that fit your life, instead of generic rules."}</p>
        <div class="setup-steps">${steps.map(([title, text], index) => `
            <div class="setup-steps-li"><span class="setup-steps-no">${index + 1}</span><span><span class="setup-n">${title}</span><span class="setup-m">${text}</span></span></div>`).join("")}
        </div>
        ${typeof renderBankPasswordPromise === "function" ? renderBankPasswordPromise("card") : ""}
        <p class="setup-note">${icon("lock")} Your figures stay private. You can change any answer later in Profile &amp; Settings.</p>`;
}

// ---------- Frame ----------

function renderSetup() {
    const overlay = document.getElementById("setupFlow");
    if (!overlay || !setupState) return;
    const step = setupState.step;
    const saving = setupState.saving;
    const bodies = [renderSetupWelcome, renderSetupAccounts, renderSetupIncome, renderSetupGoals, renderSetupProfile, renderSetupPlan];
    const primary = ["Begin", "Continue", "Continue", "Continue", "See my plan", "Open my advisor"][step];
    const top = step === 0 ? "" : `
        <div class="setup-top">
            <button type="button" class="setup-icon-btn" aria-label="Back" onclick="setupBack()">${icon("arrow-left")}</button>
            <span>Step ${step} of ${SETUP_STEPS}</span>
            ${step < 4 ? `<button type="button" class="setup-skip" onclick="setupGo(${step + 1})">Skip</button>` : ""}
            <button type="button" class="setup-icon-btn" aria-label="Close setup" onclick="closeSetup()">${icon("x")}</button>
        </div>
        <div class="setup-prog">${Array.from({ length: SETUP_STEPS }, (_, i) => `<i class="${i < step ? "on" : ""}"></i>`).join("")}</div>`;
    const action = step === SETUP_STEPS ? "closeSetup(); window.scrollTo(0, 0)" : step === 0 ? "setupGo(1)" : "setupContinue()";
    const later = step === 0
        ? `<button type="button" class="setup-later" onclick="closeSetup()">${setupState.mode === "personalize" ? "Not now" : "I'll do this later"}</button>`
        : "";

    overlay.innerHTML = `
        <div class="setup-frame" role="dialog" aria-modal="true" aria-label="Set up your plan">
            <div class="setup-scroll"><div class="setup-page">${top}${bodies[step]()}</div></div>
            <div class="setup-foot">
                <button type="button" class="setup-btn" ${saving ? "disabled" : ""} onclick="${action}">
                    ${saving ? `${icon("loader-circle", "spin")} Saving…` : `${primary}${step === 0 ? ` ${icon("arrow-right")}` : ""}`}
                </button>
                ${later}
            </div>
        </div>`;
}

if (typeof document !== "undefined" && document.addEventListener) {
    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && setupState && !setupState.saving) closeSetup();
    });
}
