/**
 * ============================================================
 * DEBT SCREENS (debts.js does the maths)
 * ============================================================
 *
 *   - "How you pay it" fields, in the account form for a
 *     liability and in the Set up sheet from Home
 *   - Home: "Set up your debts" (once per debt)
 *   - Account detail: next due, statement check
 *   - Home: "Check a purchase" (the one purchase answer)
 *   - Plan: "Bill arrived" for bills that change (Meralco)
 *   - Activity: a Debt payment TO a card or loan links its bill
 *
 * ============================================================
 */

// ---------- "How you pay it" fields ----------

let debtForm = null;

function debtFormDefaults(account) {
    const s = typeof suggestDebtSetup === "function" && account
        ? suggestDebtSetup(account)
        : { kind: DEBT_KIND.CARD, statementDay: 12, dueDay: 3, dueDate: "", payPlan: PAY_PLAN.FULL, paymentAmount: 0, minimumPercent: DEBT_DEFAULTS.minimumPercent, payFromAccountId: "", linkBillId: "" };
    return {
        ...s,
        splitInterest: !!account?.splitInterest
    };
}

function debtPayFromOptions(selected) {
    return (appData.accounts || [])
        .filter(a => a.netWorthType === "Asset" && a.active !== false)
        .map(a => `<option value="${escapeHtml(a.accountId)}"${a.accountId === selected ? " selected" : ""}>${escapeHtml(a.accountName || a.name)}</option>`)
        .join("");
}

function debtSeg(name, value, options) {
    return `<div class="segmented segmented-fill debt-seg" role="radiogroup" data-debt-seg="${name}">
        ${options.map(([v, label]) => `<button type="button" role="radio" aria-checked="${v === value}" class="${v === value ? "on" : ""}" data-value="${v}" onclick="setDebtFormValue('${name}', '${v}')">${label}</button>`).join("")}
    </div>`;
}

// One line saying what bill this setup makes.
function describeDebtFormBill(state, accountName) {
    const name = `${accountName || "This debt"} payment`;
    if (state.kind === DEBT_KIND.CARD) {
        const day = state.dueDay ? `due the ${debtOrdinal(state.dueDay)}` : "due each month";
        return `Bill: ${name}, ${day}, amount from each statement (${describePayPlan(state).toLowerCase()}).`;
    }
    if (state.kind === DEBT_KIND.LOAN) {
        const amount = state.paymentAmount > 0 ? formatCurrencyWhole(state.paymentAmount) : "the monthly payment";
        return `Bill: ${name}, ${amount} due the ${debtOrdinal(state.dueDay || 1)} of each month.`;
    }
    return `Bill: ${name}, everything you owe, due ${state.dueDate ? formatShortDate(debtParseYmd(state.dueDate)) : "on the date you pick"}.`;
}

function debtOrdinal(n) {
    const v = Number(n) || 0;
    const s = ["th", "st", "nd", "rd"];
    const r = v % 100;
    return v + (s[(r - 20) % 10] || s[r] || s[0]);
}

// The fields, drawn into `box`. The same fields serve the account
// form and the Set up sheet.
function renderDebtFields(box, account, accountName) {
    if (!box) return;
    if (!debtForm) debtForm = debtFormDefaults(account);
    const st = debtForm;
    const kindRow = debtSeg("kind", st.kind, [[DEBT_KIND.CARD, "Credit card"], [DEBT_KIND.LOAN, "Loan"], [DEBT_KIND.ONE_TIME, "One-time"]]);
    let dates;
    if (st.kind === DEBT_KIND.CARD) {
        dates = `<div class="debt-two">
            <div class="form-group"><label for="debtStatementDay">Statement day</label>
                <input id="debtStatementDay" type="number" inputmode="numeric" min="1" max="31" value="${st.statementDay || ""}" oninput="setDebtFormValue('statementDay', this.value, true)"></div>
            <div class="form-group"><label for="debtDueDay">Due day</label>
                <input id="debtDueDay" type="number" inputmode="numeric" min="1" max="31" value="${st.dueDay || ""}" oninput="setDebtFormValue('dueDay', this.value, true)"></div>
        </div>`;
    } else if (st.kind === DEBT_KIND.LOAN) {
        dates = `<div class="debt-two">
            <div class="form-group"><label for="debtPaymentAmount">Monthly payment</label>
                <input id="debtPaymentAmount" type="text" inputmode="decimal" data-money value="${st.paymentAmount || ""}" oninput="setDebtFormValue('paymentAmount', this.value, true)"></div>
            <div class="form-group"><label for="debtDueDay">Due day</label>
                <input id="debtDueDay" type="number" inputmode="numeric" min="1" max="31" value="${st.dueDay || ""}" oninput="setDebtFormValue('dueDay', this.value, true)"></div>
        </div>`;
    } else {
        dates = `<div class="form-group"><label for="debtDueDate">Pay it back by</label>
            <input id="debtDueDate" type="date" value="${escapeHtml(st.dueDate || "")}" oninput="setDebtFormValue('dueDate', this.value, true)"></div>`;
    }
    const plan = st.kind === DEBT_KIND.CARD
        ? `<div class="form-group"><label>I usually pay</label>
            ${debtSeg("payPlan", st.payPlan, [[PAY_PLAN.FULL, "Full statement"], [PAY_PLAN.MINIMUM, "Minimum"], [PAY_PLAN.FIXED, "Fixed ₱"]])}
            ${st.payPlan === PAY_PLAN.FIXED ? `<input id="debtPaymentAmount" class="debt-under" type="text" inputmode="decimal" data-money placeholder="Amount each month" value="${st.paymentAmount || ""}" oninput="setDebtFormValue('paymentAmount', this.value, true)">` : ""}
            ${st.payPlan === PAY_PLAN.MINIMUM ? `<div class="debt-under debt-inline"><input id="debtMinimumPercent" type="number" inputmode="decimal" min="1" max="100" step="0.5" value="${st.minimumPercent || DEBT_DEFAULTS.minimumPercent}" oninput="setDebtFormValue('minimumPercent', this.value, true)"><span>% of the statement, at least ${formatCurrencyWhole(DEBT_DEFAULTS.minimumFloor)}. Paying only the minimum keeps interest running.</span></div>` : ""}
          </div>`
        : "";
    const split = st.kind === DEBT_KIND.LOAN
        ? `<label class="debt-check"><input type="checkbox" id="debtSplitInterest" ${st.splitInterest ? "checked" : ""} onchange="setDebtFormValue('splitInterest', this.checked, true)"><span>Record the interest part as an expense<small>Needs the interest rate above</small></span></label>`
        : "";
    box.innerHTML = `<div class="debt-fields" id="debtFields">
        <div class="debt-fields-title">How you pay it</div>
        <div class="form-group"><label>Kind of debt</label>${kindRow}</div>
        ${dates}
        ${plan}
        <div class="form-group"><label for="debtPayFrom">Pay from</label>
            <select id="debtPayFrom" onchange="setDebtFormValue('payFromAccountId', this.value, true)">
                <option value="">Choose an account</option>${debtPayFromOptions(st.payFromAccountId)}
            </select></div>
        ${split}
        <p class="form-help debt-bill-line" id="debtBillLine">${escapeHtml(describeDebtFormBill(st, accountName))}</p>
    </div>`;
    box.dataset.accountName = accountName || "";
    if (typeof upgradeMoneyFields === "function") upgradeMoneyFields(box);
}

// A tap or a keystroke in the fields. Typing only updates the
// bill line, so the cursor stays where it is; a tap redraws.
function setDebtFormValue(name, value, quiet) {
    if (!debtForm) return;
    if (["statementDay", "dueDay"].includes(name)) value = Math.floor(Number(value) || 0);
    if (["paymentAmount", "minimumPercent"].includes(name)) {
        value = typeof readAmount === "function" ? (readAmount(value) || 0) : Number(String(value).replace(/[^\d.]/g, "")) || 0;
    }
    debtForm[name] = value;
    const box = document.getElementById("debtFields")?.parentElement ||
        document.getElementById("debtSheetFields") ||
        document.getElementById("debtSetupFields");
    if (quiet) {
        const line = document.getElementById("debtBillLine");
        if (line) line.textContent = describeDebtFormBill(debtForm, box?.dataset?.accountName);
        return;
    }
    renderDebtFields(box, null, box?.dataset?.accountName);
}

// Problems with the fields, each under its own field.
function checkDebtFields(scopeId) {
    const st = debtForm;
    if (!st) return true;
    const day = n => Number.isInteger(n) && n >= 1 && n <= 31;
    const checks = [];
    if (st.kind === DEBT_KIND.CARD) {
        checks.push({ field: "debtStatementDay", ok: day(st.statementDay), message: "Enter the statement (cut-off) day, 1 to 31." });
        checks.push({ field: "debtDueDay", ok: day(st.dueDay), message: "Enter the payment due day, 1 to 31." });
        if (st.payPlan === PAY_PLAN.FIXED) checks.push({ field: "debtPaymentAmount", ok: st.paymentAmount > 0, message: "Enter how much you pay each month." });
    } else if (st.kind === DEBT_KIND.LOAN) {
        checks.push({ field: "debtPaymentAmount", ok: st.paymentAmount > 0, message: "Enter the monthly payment." });
        checks.push({ field: "debtDueDay", ok: day(st.dueDay), message: "Enter the due day, 1 to 31." });
    } else {
        checks.push({ field: "debtDueDate", ok: !!debtParseYmd(st.dueDate), message: "Pick the date you'll pay it back." });
    }
    checks.push({ field: "debtPayFrom", ok: !!st.payFromAccountId, message: "Pick the account you pay it from." });
    return typeof checkFields === "function" ? checkFields(checks, scopeId) : checks.every(c => c.ok);
}

// What saveDebtSetup gets (Code.gs).
function buildDebtSetupParams(accountId, extra = {}) {
    const st = debtForm;
    const account = getAccountById(accountId);
    const rate = typeof getSavedDebtRate === "function" ? getSavedDebtRate(accountId) : null;
    const billAmount = st.kind === DEBT_KIND.LOAN || (st.kind === DEBT_KIND.CARD && st.payPlan === PAY_PLAN.FIXED)
        ? st.paymentAmount
        : st.kind === DEBT_KIND.ONE_TIME ? getDebtOwed(account) : "";
    return {
        mode: typeof appMode !== "undefined" ? appMode : "PERSONAL",
        accountId,
        debtKind: st.kind,
        statementDay: st.kind === DEBT_KIND.CARD ? st.statementDay : "",
        dueDay: st.kind === DEBT_KIND.ONE_TIME ? "" : st.dueDay,
        dueDate: st.kind === DEBT_KIND.ONE_TIME ? st.dueDate : "",
        payPlan: st.kind === DEBT_KIND.CARD ? st.payPlan : PAY_PLAN.FIXED,
        paymentAmount: st.paymentAmount || "",
        minimumPercent: st.kind === DEBT_KIND.CARD && st.payPlan === PAY_PLAN.MINIMUM ? st.minimumPercent : "",
        payFromAccountId: st.payFromAccountId,
        splitInterest: st.kind === DEBT_KIND.LOAN && !!st.splitInterest,
        interestRate: rate ? rate.rate : "",
        ratePer: rate ? rate.per : "",
        billAmount,
        category: st.kind === DEBT_KIND.CARD ? "Credit Card Payment" : (account?.assetClass || ""),
        linkBillId: st.linkBillId || "",
        ...extra
    };
}

// Puts the new setup on this phone's copy right away, so screens
// redraw before the Sheet answers.
function applyDebtSetupLocally(params, billId) {
    const account = getAccountById(params.accountId);
    if (account) {
        Object.assign(account, {
            debtKind: params.debtKind,
            statementDay: Number(params.statementDay || 0),
            debtDueDay: Number(params.dueDay || 0),
            debtDueDate: params.dueDate || "",
            payPlan: params.payPlan,
            paymentAmount: Number(params.paymentAmount || 0),
            minimumPercent: Number(params.minimumPercent || 0),
            payFromAccountId: params.payFromAccountId,
            splitInterest: !!params.splitInterest
        });
    }
    const id = billId || params.linkBillId;
    const bill = (appData.recurringBills || []).find(b => b.billId === id);
    if (bill && account) {
        bill.transferToAccountId = account.accountId;
        bill.commitmentType = "DEBT";
        if (params.dueDay) bill.dueDay = Number(params.dueDay);
        if (params.billAmount !== "" && params.billAmount !== undefined) bill.defaultAmount = Number(params.billAmount);
    }
}

async function saveDebtFields(accountId, button) {
    const params = buildDebtSetupParams(accountId);
    const result = await apiSave("saveDebtSetup", params);
    applyDebtSetupLocally(params, result && result.billId);
    return result;
}

// ---------- account form hook ----------

// Shows "How you pay it" for a liability and hides the asset-only
// fields (Protected, Minimum Balance).
function updateDebtSetupSection() {
    const isLiability = document.getElementById("netWorthType")?.value === "Liability";
    const group = document.getElementById("debtSetupGroup");
    ["accountProtectedGroup", "minimumBalanceGroup"].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.hidden = isLiability;
    });
    if (!group) return;
    group.hidden = !isLiability;
    if (!isLiability) return;
    const accountId = typeof editingAccountId !== "undefined" ? editingAccountId : null;
    const account = accountId ? getAccountById(accountId) : null;
    const typed = document.getElementById("accountType")?.value || "";
    if (!debtForm || debtForm.forAccount !== (accountId || "new")) {
        debtForm = debtFormDefaults(account || { assetClass: typed });
        if (account && isDebtSetUp(account)) {
            const saved = getDebtSetup(account);
            Object.assign(debtForm, {
                kind: saved.kind, statementDay: saved.statementDay, dueDay: saved.dueDay,
                dueDate: saved.dueDate, payPlan: saved.payPlan, paymentAmount: saved.paymentAmount,
                minimumPercent: saved.minimumPercent, payFromAccountId: saved.payFromAccountId,
                splitInterest: saved.splitInterest
            });
        }
        debtForm.forAccount = accountId || "new";
    }
    renderDebtFields(document.getElementById("debtSetupFields"), null,
        document.getElementById("accountName")?.value || account?.accountName || "");
}

function resetDebtForm() {
    debtForm = null;
}

// ---------- Home: Set up your debts ----------

function getDebtSetupSnoozed() {
    if (typeof readUserSettingObject !== "function") return {};
    const all = readUserSettingObject("debtSetupLater", {}) || {};
    return all[cashNeedsMode()] || {};
}

function renderDebtSetupCard() {
    const box = document.getElementById("debtSetupCard");
    if (!box) return;
    const snoozed = getDebtSetupSnoozed();
    const list = (typeof getDebtsToSetUp === "function" ? getDebtsToSetUp() : [])
        .filter(a => !snoozed[a.accountId]);
    if (!list.length) {
        box.innerHTML = "";
        return;
    }
    const account = list[0];
    const total = list.length + Object.keys(snoozed).filter(id => getDebtsToSetUp().some(a => a.accountId === id)).length;
    const index = total - list.length + 1;
    box.innerHTML = `<div class="card debt-setup-card">
        <div class="debt-setup-eyebrow">Set up your debts · ${index} of ${total}</div>
        <div class="debt-setup-name">${escapeHtml(account.accountName || account.name)}</div>
        <p>You owe <b class="money">${formatCurrencyWhole(getDebtOwed(account))}</b>. Tell us when it's due and how you pay, so Safe to Spend can hold it back on time.</p>
        <div class="debt-setup-actions">
            <button type="button" class="btn-secondary" onclick="snoozeDebtSetup('${escapeHtml(account.accountId)}')">Later</button>
            <button type="button" class="btn-primary" onclick="openDebtSetup('${escapeHtml(account.accountId)}')">Set up</button>
        </div>
    </div>`;
}

function snoozeDebtSetup(accountId) {
    const snoozed = { ...getDebtSetupSnoozed(), [accountId]: new Date().toISOString() };
    const all = { ...(readUserSettingObject("debtSetupLater", {}) || {}), [cashNeedsMode()]: snoozed };
    writeUserSettingObject("debtSetupLater", all);
    renderDebtSetupCard();
}

// The Set up sheet: the same fields as the account form.
function openDebtSetup(accountId) {
    const account = getAccountById(accountId);
    if (!account) return;
    debtForm = debtFormDefaults(account);
    if (isDebtSetUp(account)) {
        const saved = getDebtSetup(account);
        Object.assign(debtForm, {
            kind: saved.kind, statementDay: saved.statementDay, dueDay: saved.dueDay,
            dueDate: saved.dueDate, payPlan: saved.payPlan, paymentAmount: saved.paymentAmount,
            minimumPercent: saved.minimumPercent, payFromAccountId: saved.payFromAccountId,
            splitInterest: saved.splitInterest
        });
    }
    debtForm.forAccount = accountId;
    const name = account.accountName || account.name;
    openDetailSheet(`How you pay ${name}`, `<div class="debt-sheet" id="debtSetupSheet">
        <p class="debt-lead">You owe <b class="money">${formatCurrencyWhole(getDebtOwed(account))}</b>. ${debtForm.linkBillId ? "Your existing payment bill will be linked to it." : "We'll make one payment bill for it."}</p>
        <div id="debtSheetFields"></div>
        <button type="button" class="btn-primary debt-save" id="debtSetupSave" onclick="saveDebtSetupSheet('${escapeHtml(accountId)}')">Save</button>
    </div>`);
    // One set of fields on the page at a time (the account form
    // has its own copy).
    const formBox = document.getElementById("debtSetupFields");
    if (formBox) formBox.innerHTML = "";
    renderDebtFields(document.getElementById("debtSheetFields"), null, name);
}

async function saveDebtSetupSheet(accountId) {
    if (!checkDebtFields("detailSheet")) return;
    const outcome = await runVisibleSave({
        button: document.getElementById("debtSetupSave"),
        key: "debtSetup",
        save: () => saveDebtFields(accountId)
    });
    if (!outcome.ok) return;
    closeDetailSheet();
    const account = getAccountById(accountId);
    showStatus(`${account?.accountName || "Debt"} is set up. Safe to Spend now holds what's due on it.`, "success");
    debtForm = null;
    if (typeof refreshAfterSave === "function") refreshAfterSave();
}

// ---------- account detail ----------

// The debt part of an account's detail sheet.
function renderDebtDetail(account) {
    if (!isLiabilityAccount(account)) return "";
    if (!isDebtSetUp(account)) {
        return `<div class="debt-detail">
            <div class="debt-detail-title">How you pay it</div>
            <p>Not set up yet, so Safe to Spend doesn't hold anything for it.</p>
            <button type="button" class="btn-primary" onclick="openDebtSetup('${escapeHtml(account.accountId)}')">Set up</button>
        </div>`;
    }
    const setup = getDebtSetup(account);
    const due = getDebtDueInCycle(account);
    const bill = getDebtBill(account);
    const rows = [`<div class="bw-kv"><span>Kind</span><b>${describeDebtKind(setup.kind)}</b></div>`];
    if (setup.kind === DEBT_KIND.CARD) {
        rows.push(`<div class="bw-kv"><span>Statement day · due day</span><b>${debtOrdinal(setup.statementDay)} · ${debtOrdinal(setup.dueDay)}</b></div>`);
        rows.push(`<div class="bw-kv"><span>You usually pay</span><b>${escapeHtml(describePayPlan(setup))}</b></div>`);
    } else if (setup.kind === DEBT_KIND.LOAN) {
        rows.push(`<div class="bw-kv"><span>Monthly payment</span><b>${formatCurrencyWhole(setup.paymentAmount || bill?.defaultAmount || 0)}</b></div>`);
        const payment = setup.paymentAmount || Number(bill?.defaultAmount || 0);
        if (payment > 0) rows.push(`<div class="bw-kv"><span>Payments left (at least)</span><b>${Math.ceil(getDebtOwed(account) / payment)}</b></div>`);
    }
    rows.push(`<div class="bw-kv"><span>This pay cycle</span><b>${escapeHtml(describeDebtDue(due))}</b></div>`);
    if (bill) rows.push(`<div class="bw-kv"><span>Payment bill</span><b>${escapeHtml(bill.billName)}</b></div>`);
    let statement = "";
    if (setup.kind === DEBT_KIND.CARD) {
        const latest = getLatestCardStatement(account);
        if (latest) {
            statement = `<div class="debt-statement">
                <div><span>${formatShortDate(latest.closeDate)} statement${latest.confirmed ? " (checked)" : ""}</span><b class="money">${formatCurrencyWhole(latest.balance)}</b></div>
                <small>Due ${formatShortDate(latest.dueDate)}. ${latest.left > 0 ? `${formatCurrencyWhole(latest.left)} left to pay.` : "Paid."}</small>
                <button type="button" class="btn-secondary" onclick="openStatementCheck('${escapeHtml(account.accountId)}')">Does this match your statement?</button>
            </div>`;
        }
    }
    return `<div class="debt-detail">
        <div class="debt-detail-title">How you pay it</div>
        ${rows.join("")}
        ${statement}
        <button type="button" class="btn-secondary" onclick="openDebtSetup('${escapeHtml(account.accountId)}')">Change how you pay it</button>
    </div>`;
}

// The statement check: confirm or type the amount on the paper
// statement. Only the account is saved (no bill change).
function openStatementCheck(accountId) {
    const account = getAccountById(accountId);
    const latest = account && getLatestCardStatement(account);
    if (!latest) return;
    openDetailSheet(`${formatShortDate(latest.closeDate)} statement`, `<div class="debt-sheet" id="debtStatementSheet">
        <p class="debt-lead">From your activity, you owed <b class="money">${formatCurrencyWhole(latest.balance)}</b> on ${formatShortDate(latest.closeDate)}. If your statement says something else (a charge you didn't record, interest, a fee), type what it says.</p>
        <div class="form-group"><label for="debtStatementAmount">Statement balance</label>
            <input id="debtStatementAmount" type="text" inputmode="decimal" data-money value="${latest.balance}"></div>
        <button type="button" class="btn-primary debt-save" id="debtStatementSave" onclick="saveStatementCheck('${escapeHtml(accountId)}', '${debtYmd(latest.closeDate)}')">Save</button>
    </div>`);
    if (typeof upgradeMoneyFields === "function") upgradeMoneyFields(document.getElementById("debtStatementSheet"));
}

async function saveStatementCheck(accountId, closeYmd) {
    const text = document.getElementById("debtStatementAmount")?.value || "";
    const amount = typeof readAmount === "function" ? readAmount(text) : Number(text);
    if (typeof checkFields === "function") {
        if (!checkFields([{ field: "debtStatementAmount", ok: Number.isFinite(amount) && amount >= 0, message: "Enter the balance on your statement, or 0." }], "detailSheet")) return;
    }
    const params = { mode: appMode, accountId, lastStatementDate: closeYmd, lastStatementAmount: amount, saveBill: "0" };
    const outcome = await runVisibleSave({
        button: document.getElementById("debtStatementSave"),
        key: "debtStatement",
        save: () => apiSave("saveDebtSetup", params)
    });
    if (!outcome.ok) return;
    const account = getAccountById(accountId);
    if (account) Object.assign(account, { lastStatementDate: closeYmd, lastStatementAmount: amount });
    closeDetailSheet();
    showStatus("Statement saved. Safe to Spend holds this amount.", "success");
    if (typeof refreshAfterSave === "function") refreshAfterSave();
}

// ---------- Home: Check a purchase ----------

function openCheckPurchase() {
    openDetailSheet("Can I buy this?", `<div class="debt-sheet" id="purchaseSheet">
        <p class="debt-lead">Type the price. The answer uses your Safe to Spend, the same number on Home.</p>
        <div class="form-group"><label for="purchaseCheckAmount">Price</label>
            <input id="purchaseCheckAmount" type="text" inputmode="decimal" data-money placeholder="₱0" oninput="showPurchaseVerdict()"></div>
        <div id="purchaseVerdict" aria-live="polite"></div>
    </div>`);
    if (typeof upgradeMoneyFields === "function") upgradeMoneyFields(document.getElementById("purchaseSheet"));
    document.getElementById("purchaseCheckAmount")?.focus();
}

const PURCHASE_WORDS = {
    YES: { badge: "Yes", tone: "opportunity", title: "Yes, you can buy it." },
    WAIT_FOR_BILL: { badge: "Wait for bill", tone: "attention", title: "Wait for your bill first." },
    TIGHT: { badge: "Tight", tone: "attention", title: "It's tight." },
    NO: { badge: "Not now", tone: "risk", title: "Not now." }
};

function renderPurchaseVerdict(check) {
    const words = PURCHASE_WORDS[check.verdict];
    let body;
    if (check.verdict === "YES") {
        body = `It fits in your Safe to Spend of ${formatCurrencyWhole(check.safeToSpend)} and leaves ${formatCurrencyWhole(check.leftAfter)} until payday.`;
    } else if (check.verdict === "WAIT_FOR_BILL") {
        const names = check.estimateBills.map(b => b.name).join(" and ");
        body = `It fits, but ${escapeHtml(names)} hasn't arrived and could run about ${formatCurrencyWhole(check.margin)} higher than we hold. Tap Bill arrived on Plan when it comes.`;
    } else if (check.verdict === "TIGHT") {
        body = `It's ${formatCurrencyWhole(check.shortBy)} more than Safe to Spend. Bills before payday are still covered, but it uses your small buffer or protected goal money.`;
    } else {
        body = `It would leave too little for the ${formatCurrencyWhole(check.billsHeld)} of bills due before payday.`;
    }
    const advice = check.usesReserveMoney
        ? `<p class="purchase-advice">Advice: your emergency fund still needs ${formatCurrencyWhole(check.reserveGap)}. Buying is fine; keep adding to it on payday.</p>`
        : "";
    return `<div class="purchase-verdict tone-${words.tone}">
        <span class="purchase-badge">${words.badge}</span>
        <strong>${words.title}</strong>
        <p>${body}</p>
        ${advice}
    </div>`;
}

function showPurchaseVerdict() {
    const box = document.getElementById("purchaseVerdict");
    if (!box) return;
    const text = document.getElementById("purchaseCheckAmount")?.value || "";
    const amount = typeof readAmount === "function" ? readAmount(text) : Number(text);
    if (!(amount > 0)) {
        box.innerHTML = "";
        return;
    }
    box.innerHTML = renderPurchaseVerdict(evaluatePurchase(amount));
}

// ---------- Safe to Spend card: next payday line ----------

function renderNextPayLine() {
    const check = getNextPaydayCheck();
    if (!check || check.skipped) return "";
    const when = formatShortDate(check.payday);
    if (check.needsTakeHome) {
        return `<button type="button" class="spend-card-nextpay" onclick="openNextPayCheck()"><span>Your ${when} pay needs about <b class="money">${formatCurrencyWhole(check.total)}</b>. Add your take-home pay to check it.</span><span class="tap-chev">${icon("chevron-right")}</span></button>`;
    }
    if (check.shortfall > 0) {
        return `<button type="button" class="spend-card-nextpay is-short" onclick="openNextPayCheck()"><span>Your ${when} pay is <b class="money">${formatCurrencyWhole(check.shortfall)}</b> short of what's due after it, so we hold that now.</span><span class="tap-chev">${icon("chevron-right")}</span></button>`;
    }
    return `<button type="button" class="spend-card-nextpay is-ok" onclick="openNextPayCheck()"><span>Your ${when} pay covers the <b class="money">${formatCurrencyWhole(check.total)}</b> due after it.</span><span class="tap-chev">${icon("chevron-right")}</span></button>`;
}

function renderNextPayRows(check) {
    return check.items.map(item => `<div class="bw-subrow"><span>${escapeHtml(item.name)} · ${formatShortDate(item.dueDate)}${item.estimate ? " <em>estimate</em>" : ""}</span><span>${formatCurrencyWhole(item.amount)}</span></div>`).join("");
}

function openNextPayCheck() {
    const check = getNextPaydayCheck();
    if (!check || check.skipped) return;
    const when = formatShortDate(check.payday);
    const pay = check.needsTakeHome
        ? `<div class="bw-why">Add your take-home pay in Your money profile so we can check it covers these.</div>
           <button type="button" class="btn-primary" onclick="closeDetailSheet(); if (typeof openSetup === 'function') openSetup({ start: 0 })">Add take-home pay</button>`
        : `<div class="bw-kv"><span>Your ${when} pay (about)</span><b>${formatCurrencyWhole(check.pay)}</b></div>
           <div class="bw-kv bw-total"><span>${check.shortfall > 0 ? "Short, held from today's money" : "Left after these"}</span><b>${formatCurrencyWhole(check.shortfall > 0 ? check.shortfall : check.pay - check.total)}</b></div>`;
    openDetailSheet(`Your ${when} pay`, `<div class="bw-sheet bw-breakdown">
        <p class="bw-lead">What falls due from ${when} until ${formatShortDate(check.until)}, paid from that pay.</p>
        <div class="bw-kv"><span>Due after payday</span><b>${formatCurrencyWhole(check.total)}</b></div>
        ${renderNextPayRows(check)}
        ${pay}
    </div>`);
}

// ---------- Plan: Bill arrived ----------

function openBillArrived(billId) {
    const bill = (appData.recurringBills || []).find(b => b.billId === billId);
    if (!bill) return;
    const due = getCycleDueDate(bill);
    const held = typeof getProtectedBillAmount === "function" ? getProtectedBillAmount(bill) : Number(bill.defaultAmount || 0);
    openDetailSheet(`${bill.billName} arrived`, `<div class="debt-sheet" id="billArrivedSheet">
        <p class="debt-lead">We're holding an estimate of <b class="money">${formatCurrencyWhole(held)}</b> for the bill due ${formatShortDate(due)}. Type the amount on the bill and Safe to Spend holds exactly that.</p>
        <div class="form-group"><label for="billArrivedAmount">Amount on the bill</label>
            <input id="billArrivedAmount" type="text" inputmode="decimal" data-money placeholder="₱0"></div>
        <button type="button" class="btn-primary debt-save" id="billArrivedSave" onclick="saveBillArrivedSheet('${escapeHtml(billId)}', '${debtYmd(due)}')">Save</button>
    </div>`);
    if (typeof upgradeMoneyFields === "function") upgradeMoneyFields(document.getElementById("billArrivedSheet"));
    document.getElementById("billArrivedAmount")?.focus();
}

async function saveBillArrivedSheet(billId, dueYmd) {
    const text = document.getElementById("billArrivedAmount")?.value || "";
    const amount = typeof readAmount === "function" ? readAmount(text) : Number(text);
    if (typeof checkFields === "function") {
        if (!checkFields([{ field: "billArrivedAmount", ok: amount > 0, message: "Enter the amount on the bill." }], "detailSheet")) return;
    }
    const outcome = await runVisibleSave({
        button: document.getElementById("billArrivedSave"),
        key: "billArrived",
        save: () => apiSave("saveBillArrived", { mode: appMode, billId, amount, dueDate: dueYmd })
    });
    if (!outcome.ok) return;
    const bill = (appData.recurringBills || []).find(b => b.billId === billId);
    if (bill) Object.assign(bill, { billedAmount: amount, billedDueDate: dueYmd });
    closeDetailSheet();
    showStatus(`${bill?.billName || "Bill"}: holding ${formatCurrencyWhole(amount)}.`, "success");
    if (typeof refreshAfterSave === "function") refreshAfterSave();
}

// ---------- Plan bill rows: tags ----------

// The small tag under a bill's amount on Plan.
function renderDebtBillTag(bill) {
    const account = typeof getDebtForBill === "function" ? getDebtForBill(bill) : null;
    if (account) {
        const view = typeof getDebtBillPlanView === "function" ? getDebtBillPlanView(bill) : null;
        const name = escapeHtml(account.accountName || account.name);
        let when = "";
        if (view && view.next && view.dueDate) {
            when = ` · next due ${formatShortDate(view.dueDate)}`;
        } else if (view && view.paid) {
            when = " · paid";
        }
        return `<span class="debt-tag">Pays ${name}${when}</span>`;
    }
    if (typeof isEstimateBill === "function" && isEstimateBill(bill) && !isBillPaidThisCycle(bill)) {
        return `<span role="button" tabindex="0" class="debt-tag is-estimate" onclick="event.stopPropagation(); openBillArrived('${escapeHtml(bill.billId)}')" onkeydown="if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); openBillArrived('${escapeHtml(bill.billId)}'); }" aria-label="Bill arrived? Add the amount">${icon("pencil", "ico-sm")} Bill arrived? Add amount</span>`;
    }
    const paidByCard = getBillPaidByCard(bill);
    if (paidByCard) return `<span class="debt-tag">Paid by card</span>`;
    return "";
}

// A bill paid this cycle with a credit card: it counts as paid,
// and the amount moves to the card's statement.
function getBillPaidByCard(bill) {
    const cycle = getCurrentPayCycle();
    return (appData.transactions || []).find(tx => {
        if (String(tx.recurringBillId || tx["Recurring Bill ID"] || "") !== String(bill.billId)) return false;
        const date = new Date(tx.Date || tx.date);
        if (date < cycle.cycleStart) return false;
        const account = getAccountById(tx.accountId || tx["Account ID"]);
        return account && isLiabilityAccount(account) && getDebtKind(account) === DEBT_KIND.CARD;
    }) || null;
}

// ---------- Activity: paying a card or loan ----------

// A Debt or Transfer TO a liability: link its bill, fill the
// category and suggest the amount due. Returns the hint text.
function suggestDebtPayment(toAccountId) {
    const account = getAccountById(toAccountId);
    if (!isLiabilityAccount(account)) return null;
    const bill = getDebtBill(account);
    const due = isDebtSetUp(account) ? getDebtDueInCycle(account) : null;
    const next = !due && isDebtSetUp(account) && getDebtKind(account) === DEBT_KIND.CARD
        ? getLatestCardStatement(account)
        : null;
    const amount = due && due.left > 0 ? due.left : next && next.left > 0 ? next.left : 0;
    return {
        account,
        bill,
        amount,
        category: bill?.budgetPosition || (getDebtKind(account) === DEBT_KIND.CARD ? "Credit Card Payment" : account.assetClass),
        text: bill
            ? `Linked to ${bill.billName}.${amount > 0 ? ` ${formatCurrencyWhole(amount)} is due.` : ""}`
            : `Lowers what you owe on ${account.accountName}.`
    };
}

// An Expense whose words look like paying a card: it should be a
// Debt payment TO the card, or the card balance won't go down.
function looksLikeCardPayment(details) {
    return /\b(credit\s*card|cc)\s*(payment|pymt|pmt|bayad)\b|\bpay(ment)?\s*(to\s*)?(credit\s*card|card)\b/i.test(String(details || ""));
}

// The hint under the activity form, and the fill-ins it makes.
function updateDebtPaymentHint() {
    const hint = document.getElementById("txDebtHint");
    if (!hint) return;
    const type = document.getElementById("txBudgetType")?.value || "";
    const to = document.getElementById("txToAccount")?.value || "";
    const details = document.getElementById("txDetails")?.value || "";
    let text = "";
    let warning = false;
    if (["Debt", "Transfer", "Savings"].includes(type) && to) {
        const s = suggestDebtPayment(to);
        if (s) {
            text = s.text;
            const category = document.getElementById("txBudgetPosition");
            if (type === "Debt" && category && s.category &&
                [...(category.options || [])].some(o => o.value === s.category)) {
                category.value = s.category;
            }
            const amount = document.getElementById("txAmount");
            if (amount && !String(amount.value || "").trim() && s.amount > 0) {
                amount.value = s.amount.toFixed(2);
            }
        }
    } else if (type === "Expense" && looksLikeCardPayment(details)) {
        text = "Paying a card? Choose Debt and pick the card under Transfer To, so what you owe goes down.";
        warning = true;
    }
    hint.textContent = text;
    hint.hidden = !text;
    hint.classList.toggle("is-warning", warning);
}

// The bill a payment to a card or loan pays, for the activity.
function getDebtPaymentBillId(budgetType, toAccountId) {
    if (!["Debt", "Transfer", "Savings"].includes(budgetType) || !toAccountId) return "";
    const account = getAccountById(toAccountId);
    if (!isLiabilityAccount(account)) return "";
    const bill = getDebtBill(account);
    return bill ? bill.billId : "";
}
