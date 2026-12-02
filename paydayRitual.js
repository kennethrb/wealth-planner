/**
 * ============================================================
 * PAYDAY RITUAL
 * ============================================================
 *
 * On payday (your paydays from Profile & Settings, 15th and 30th
 * by default) Home shows "Your payday steps": a 2-minute guided
 * flow through what this pay should do, in four short steps:
 *
 *   1. Bills     bills due before the next payday, plus card
 *                payments you make every month
 *   2. Goals     the advisor's next step ("Move ₱15,500 to your
 *                Japan Trip", the same figure as Home) and your
 *                usual goal transfers
 *   3. MP2       your usual Pag-IBIG MP2 savings
 *   4. Investing your usual transfers to other investments
 *
 * Each item has a Done tap that records it right away: a bill is
 * recorded the way Plan's "Record selected payments" does, a
 * transfer is saved as Savings or Debt activity, and the advice
 * is marked Done so the advisor measures it.
 *
 * Amounts come from what you already do: the transfers you made
 * on this same payday in the last 3 months (at least 2 of them),
 * else a goal's monthly amount split over your paydays.
 *
 * Money that comes in at different times (incomePattern.js): the
 * steps show in any week money came in instead of on payday, the
 * bills are the ones due in the next 30 days, and each goal gets
 * its share of this week's money (money in ÷ usual monthly
 * take-home × the goal's monthly amount). There are no usual
 * payday transfers to copy then.
 *
 * "Remind me on payday" under the advice keeps it for the next
 * payday's steps (next week's, with irregular income). Skips, tracked-goal updates and reminders are
 * kept on this device per data mode. No Code.gs change.
 *
 * ============================================================
 */

const PAYDAY_RITUAL_WINDOW_DAYS = 3;
const PAYDAY_RITUAL_SECTIONS = [
    { key: "bills", title: "Bills", iconName: "calendar-check", lead: "Pay what's due before your next payday." },
    { key: "goals", title: "Goals", iconName: "target", lead: "Move this pay's share to your goals." },
    { key: "mp2", title: "MP2", iconName: "landmark", lead: "Your usual Pag-IBIG MP2 savings." },
    { key: "invest", title: "Investing", iconName: "trending-up", lead: "Your usual investing for this payday." }
];

// The section leads, worded for fixed paydays or for money that
// comes in at different times.
function getPaydaySectionLead(section, cycle) {
    if (!cycle || !cycle.irregular) return section.lead;
    return {
        bills: "Pay what's due in the next 30 days.",
        goals: "Move this money's share to your goals.",
        mp2: "Your usual Pag-IBIG MP2 savings.",
        invest: "Your usual investing."
    }[section.key] || section.lead;
}

// "Payday · Dec 15", or "Money in · this week".
function getPaydayRitualTitle(ritual) {
    return ritual.cycle && ritual.cycle.irregular
        ? "Money in · this week"
        : `Payday · ${formatShortDate(ritual.payday)}`;
}

function paydayRitualMode() {
    return typeof appMode !== "undefined" ? appMode : "PERSONAL";
}

function paydayDateKey(date) {
    const pad = n => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// ---------- Saved on this device ----------

function readPaydayRitualState(cycleKey) {
    const saved = readUserSettingObject("paydayRitual", {});
    const entry = saved[paydayRitualMode()] || {};
    if (entry.cycle !== cycleKey) return { cycle: cycleKey, done: [], skipped: [], finished: false };
    return { done: [], skipped: [], finished: false, ...entry };
}

function writePaydayRitualState(state) {
    const saved = readUserSettingObject("paydayRitual", {});
    saved[paydayRitualMode()] = state;
    writeUserSettingObject("paydayRitual", saved);
}

function getPaydayReminder() {
    const saved = readUserSettingObject("paydayReminder", {});
    return saved[paydayRitualMode()] || null;
}

function setPaydayReminder(value) {
    const saved = readUserSettingObject("paydayReminder", {});
    if (value) saved[paydayRitualMode()] = value;
    else delete saved[paydayRitualMode()];
    writeUserSettingObject("paydayReminder", saved);
}

// ---------- Pay cycles ----------

// The payday that starts the pay cycle a date falls in.
function getCycleStartFor(date) {
    const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const candidates = [];
    [-1, 0].forEach(offset => {
        getPaydayDays().forEach(payday => {
            candidates.push(getPaydayInMonth(day.getFullYear(), day.getMonth() + offset, payday));
        });
    });
    return candidates.sort((a, b) => a - b).filter(d => d <= day).pop();
}

// Which of the month's paydays a cycle start is (0 = first).
function getPaydaySlot(cycleStart) {
    return getPaydayDays().findIndex(payday =>
        getPaydayInMonth(cycleStart.getFullYear(), cycleStart.getMonth(), payday).getTime() === cycleStart.getTime());
}

function isPaydayWindow(cycle = getCurrentPayCycle(), today = new Date()) {
    if (cycle.irregular) return getMoneyInThisWeek(today).total > 0;
    const days = (today - cycle.cycleStart) / (24 * 60 * 60 * 1000);
    return days >= 0 && days < PAYDAY_RITUAL_WINDOW_DAYS;
}

// ---------- What you usually do on this payday ----------

function txField(tx, camel, sheet) {
    return tx[camel] !== undefined && tx[camel] !== "" ? tx[camel] : tx[sheet];
}

function txDate(tx) {
    return typeof getActivityTime === "function"
        ? new Date(getActivityTime(tx))
        : new Date(tx.Date || tx.date);
}

// Savings and Debt transfers made on this same payday in each of
// the last 3 months, per destination account. One that happened
// at least twice, the last time a month ago, is usual; its amount
// is the latest one.
function getUsualPaydayTransfers(cycle = getCurrentPayCycle()) {
    // No fixed paydays to compare with.
    if (cycle.irregular) return [];
    const slot = getPaydaySlot(cycle.cycleStart);
    const since = new Date(cycle.cycleStart.getFullYear(), cycle.cycleStart.getMonth() - 3, cycle.cycleStart.getDate());
    const byAccount = {};
    (appData.transactions || []).forEach(tx => {
        const budgetType = txField(tx, "budgetType", "Budget Type");
        if (budgetType !== "Savings" && budgetType !== "Debt") return;
        if (txField(tx, "recurringBillId", "Recurring Bill ID")) return;
        const toId = txField(tx, "transferToAccountId", "Transfer To Account ID") || txField(tx, "toAccountId", "Transfer To Account ID");
        if (!toId) return;
        const date = txDate(tx);
        if (!(date >= since) || date >= cycle.cycleStart) return;
        const start = getCycleStartFor(date);
        if (!start || getPaydaySlot(start) !== slot) return;
        const monthKey = `${start.getFullYear()}-${start.getMonth()}`;
        const entry = byAccount[toId] || (byAccount[toId] = { toAccountId: toId, budgetType, months: {}, last: null });
        entry.months[monthKey] = (entry.months[monthKey] || 0) + Number(tx.Amount || tx.amount || 0);
        if (!entry.last || date >= entry.last.date) {
            entry.last = {
                date,
                monthKey,
                fromAccountId: txField(tx, "accountId", "Account ID"),
                budgetPosition: txField(tx, "budgetPosition", "Budget Position") || "",
                details: txField(tx, "details", "Details") || ""
            };
        }
    });
    return Object.values(byAccount)
        // At least twice, and the last one on last month's same
        // payday (a transfer you've stopped making isn't usual).
        .filter(entry => Object.keys(entry.months).length >= 2 &&
            cycle.cycleStart - entry.last.date < 40 * 24 * 60 * 60 * 1000)
        .map(entry => ({
            toAccountId: entry.toAccountId,
            budgetType: entry.budgetType,
            amount: Math.round(entry.months[entry.last.monthKey] * 100) / 100,
            fromAccountId: entry.last.fromAccountId,
            budgetPosition: entry.last.budgetPosition,
            details: entry.last.details
        }));
}

// True when something already went into this account this cycle.
function hasTransferThisCycle(toAccountId, cycle) {
    return (appData.transactions || []).some(tx => {
        const budgetType = txField(tx, "budgetType", "Budget Type");
        if (budgetType !== "Savings" && budgetType !== "Debt") return false;
        const toId = txField(tx, "transferToAccountId", "Transfer To Account ID") || txField(tx, "toAccountId", "Transfer To Account ID");
        if (toId !== toAccountId) return false;
        const date = txDate(tx);
        return date >= cycle.cycleStart && date <= new Date(cycle.cycleEnd.getFullYear(), cycle.cycleEnd.getMonth(), cycle.cycleEnd.getDate(), 23, 59, 59);
    });
}

function findAccount(accountId) {
    return (appData.accounts || []).find(a => a.accountId === accountId) || null;
}

function accountLabel(accountId) {
    const account = findAccount(accountId);
    return account ? (account.accountName || account.name || "") : "";
}

// The category a transfer is saved under: the one named after the
// account (how Savings categories work), else the one used last.
function getTransferPosition(budgetType, toAccountId, fallback = "") {
    const name = accountLabel(toAccountId);
    const match = (appData.categories || []).find(cat =>
        cat.budgetType === budgetType && String(cat.categoryName).toLowerCase() === name.toLowerCase());
    return match ? match.categoryName : fallback;
}

function isMp2Account(account) {
    return /pag-?ibig|\bmp2\b/i.test(String(account?.accountName || account?.name || ""));
}

// ---------- The steps ----------

function getPaydayRitual(cycle = getCurrentPayCycle()) {
    const cycleKey = paydayDateKey(cycle.cycleStart);
    const state = readPaydayRitualState(cycleKey);
    const items = [];
    const goals = (appData.goals || []).filter(goal =>
        typeof getGoalLifecycleState !== "function" || getGoalLifecycleState(goal) === "ACTIVE");
    const goalByAccount = {};
    goals.forEach(goal => { if (goal.goalAccountId) goalByAccount[goal.goalAccountId] = goal; });

    // 1. Bills due before the next payday (paid ones show as done).
    (typeof getCycleBills === "function" ? getCycleBills() : []).forEach(bill => {
        const due = getCycleDueDate(bill, cycle);
        items.push({
            id: `bill:${bill.billId}`,
            section: "bills",
            kind: "bill",
            billId: bill.billId,
            title: bill.billName,
            note: `${formatBillDue(due)}${bill.accountId ? ` · from ${accountLabel(bill.accountId)}` : ""}`,
            // A changing bill (Meralco) gets an amount box: what you paid.
            changing: typeof isChangingBill === "function" && isChangingBill(bill),
            amount: typeof getBillRecordAmount === "function" ? getBillRecordAmount(bill) : Number(bill.defaultAmount || 0),
            done: isBillPaidThisCycle(bill),
            sort: due.getTime()
        });
    });

    // 2. The advisor's next step, with the same figure as Home.
    const brief = window.qaWealthBrief;
    const headline = brief ? brief.headline : "";
    const action = headline && typeof getAdviceAction === "function" ? getAdviceAction(headline) : null;
    let adviceAccountId = "";
    if (action && action.kind === "move" && Number(action.amount) > 0) {
        adviceAccountId = action.toAccountId;
        const record = typeof getOpenHeadlineRecord === "function" ? getOpenHeadlineRecord(headline) : null;
        items.push({
            id: "advice",
            section: "goals",
            kind: "move",
            advice: true,
            recordId: record ? record.recommendationId : "",
            title: typeof getAdviceTitle === "function" ? getAdviceTitle(headline) : action.label,
            note: `Your advisor's next step · from ${accountLabel(action.fromAccountId) || "your account"}`,
            amount: Number(action.amount),
            budgetType: action.budgetType,
            budgetPosition: getTransferPosition(action.budgetType, action.toAccountId),
            details: action.details,
            fromAccountId: action.fromAccountId,
            toAccountId: action.toAccountId,
            done: false
        });
    }

    // 3. Usual transfers on this payday: goals, MP2, investing,
    //    and card payments (with the bills).
    const usual = getUsualPaydayTransfers(cycle);
    const covered = new Set([adviceAccountId]);
    // A card or loan with a payment bill is paid by that bill (step
    // 1), so its usual transfer and its payoff goal aren't added
    // again (debts.js).
    (appData.accounts || []).forEach(account => {
        if (account.netWorthType === "Liability" && typeof getDebtBill === "function" && getDebtBill(account)) {
            covered.add(account.accountId);
        }
    });
    usual.forEach(transfer => {
        if (covered.has(transfer.toAccountId)) return;
        const account = findAccount(transfer.toAccountId);
        if (!account || account.active === false) return;
        const goal = goalByAccount[transfer.toAccountId];
        const owed = account.netWorthType === "Liability";
        const section = goal ? "goals" : owed ? "bills" : isMp2Account(account) ? "mp2" : "invest";
        covered.add(transfer.toAccountId);
        items.push({
            id: `move:${transfer.toAccountId}`,
            section,
            kind: "move",
            title: goal ? goal.goal : (owed ? `${accountLabel(transfer.toAccountId)} payment` : accountLabel(transfer.toAccountId)),
            note: `Same as your last paydays · from ${accountLabel(transfer.fromAccountId) || "your account"}`,
            amount: transfer.amount,
            budgetType: transfer.budgetType,
            budgetPosition: getTransferPosition(transfer.budgetType, transfer.toAccountId, transfer.budgetPosition),
            details: transfer.details || (goal ? `${goal.goal} goal` : accountLabel(transfer.toAccountId)),
            fromAccountId: transfer.fromAccountId,
            toAccountId: transfer.toAccountId,
            done: hasTransferThisCycle(transfer.toAccountId, cycle),
            sort: owed ? cycle.cycleEnd.getTime() : 0
        });
    });

    // Goals with a monthly amount but no transfers yet: this pay's
    // share of the monthly amount. A goal in its own account gets
    // a transfer; a tracked goal adds to what's saved.
    const paydaysPerMonth = getPaydayDays().length || 1;
    // Irregular income: each goal gets this week's money's share of
    // its monthly amount.
    const moneyIn = cycle.irregular ? getMoneyInThisWeek().total : 0;
    const moneyInShare = cycle.irregular ? getMoneyInShare(moneyIn) : 0;
    goals.forEach(goal => {
        const monthly = Number(goal.monthlyContribution || 0);
        if (monthly <= 0) return;
        if (goal.goalAccountId && covered.has(goal.goalAccountId)) return;
        if (typeof getGoalCurrent === "function" && getGoalCurrent(goal) >= Number(goal.target || 0)) return;
        const amount = cycle.irregular
            ? Math.round(monthly * moneyInShare)
            : Math.round(monthly / paydaysPerMonth);
        if (amount <= 0) return;
        const account = typeof getGoalLinkedAccount === "function" ? getGoalLinkedAccount(goal) : null;
        const share = cycle.irregular
            ? `${formatCurrencyWhole(monthly)} a month, shared by the money you bring in`
            : paydaysPerMonth > 1 ? `${formatCurrencyWhole(monthly)} a month, split over your paydays` : "Your monthly amount";
        if (account) {
            covered.add(account.accountId);
            const owed = account.netWorthType === "Liability";
            const budgetType = owed ? "Debt" : "Savings";
            const from = typeof getUsualFundingAccountId === "function" ? getUsualFundingAccountId() : "";
            items.push({
                id: `move:${account.accountId}`,
                section: "goals",
                kind: "move",
                title: goal.goal,
                note: share,
                amount,
                budgetType,
                budgetPosition: getTransferPosition(budgetType, account.accountId),
                details: `${goal.goal} goal`,
                fromAccountId: from,
                toAccountId: account.accountId,
                done: hasTransferThisCycle(account.accountId, cycle)
            });
            return;
        }
        items.push({
            id: `goal:${goal.goalId}`,
            section: "goals",
            kind: "tracked",
            goalId: goal.goalId,
            title: goal.goal,
            note: `${share} · adds to what's saved`,
            amount,
            done: false
        });
    });

    items.forEach(item => {
        if (state.done.includes(item.id)) item.done = true;
        item.skipped = !item.done && state.skipped.includes(item.id);
    });

    const sections = PAYDAY_RITUAL_SECTIONS
        .map(section => ({
            ...section,
            items: items
                .filter(item => item.section === section.key)
                .sort((a, b) => (b.advice ? 1 : 0) - (a.advice ? 1 : 0) || (a.sort || 0) - (b.sort || 0))
        }))
        .filter(section => section.items.length);
    const open = items.filter(item => !item.done && !item.skipped);
    return {
        cycle,
        cycleKey,
        payday: cycle.cycleStart,
        nextPayday: cycle.nextPayday,
        sections,
        items,
        open,
        moneyIn,
        openTotal: open.reduce((sum, item) => sum + item.amount, 0),
        finished: state.finished === true
    };
}

// ---------- Home card ----------

function getDueReminder(cycle = getCurrentPayCycle()) {
    const reminder = getPaydayReminder();
    if (!reminder || !reminder.payday) return null;
    return paydayDateKey(cycle.cycleStart) >= reminder.payday ? reminder : null;
}

function renderPaydayRitualCard() {
    const box = document.getElementById("paydayRitualCard");
    if (!box) return;
    const cycle = getCurrentPayCycle();
    const reminder = getDueReminder(cycle);
    if (!isPaydayWindow(cycle) && !reminder) {
        box.innerHTML = "";
        return;
    }
    const ritual = getPaydayRitual(cycle);
    if (ritual.finished || !ritual.open.length) {
        box.innerHTML = "";
        return;
    }
    const count = ritual.open.length;
    const summary = ritual.sections.map(section => section.title).join(", ");
    const remind = reminder ? `<span class="payday-card-remind">${icon("bell", "ico-sm")} You asked to be reminded: ${escapeHtml(reminder.title)}</span>` : "";
    const irregular = !!cycle.irregular;
    const label = irregular
        ? `Money in this week · ${formatCurrencyWhole(getMoneyInThisWeek().total)}`
        : `Payday · ${formatShortDate(ritual.payday)}`;
    box.innerHTML = `<div class="card payday-card">
        <div class="payday-card-top">
            <span class="payday-card-icon">${icon(irregular ? "hand-coins" : "calendar-days")}</span>
            <div class="payday-card-text">
                <span class="payday-card-label">${escapeHtml(label)}</span>
                <strong>${irregular ? "Your 2-minute money-in steps" : "Your 2-minute payday steps"}</strong>
                <span>${count} to do: ${escapeHtml(summary)} · ${formatCurrencyWhole(ritual.openTotal)}</span>
            </div>
        </div>
        ${remind}
        <button type="button" class="btn-primary payday-card-start" onclick="openPaydayRitual()">${icon("arrow-right")}<span>Start</span></button>
    </div>`;
}

// ---------- The flow ----------

let paydayRitualStep = 0;

function openPaydayRitual(step = 0) {
    paydayRitualStep = step;
    renderPaydayRitualSheet();
}

function renderPaydayRitualSheet() {
    const ritual = getPaydayRitual();
    const sections = ritual.sections;
    const last = sections.length;
    const step = Math.min(Math.max(0, paydayRitualStep), last);
    paydayRitualStep = step;
    const dots = [...sections.map(s => s.title), "Done"].map((title, index) =>
        `<span class="payday-dot${index < step ? " is-past" : ""}${index === step ? " is-on" : ""}">${escapeHtml(title)}</span>`).join("");
    const title = getPaydayRitualTitle(ritual);

    if (!sections.length) {
        openDetailSheet(title, ritual.cycle.irregular
            ? `<p class="payday-lead">Nothing to do with this week's money: no bills due in the next 30 days and no goal with a monthly amount yet. Add a monthly amount to a goal and it shows here.</p>`
            : `<p class="payday-lead">Nothing to do this payday: no bills due before ${escapeHtml(formatShortDate(ritual.nextPayday))} and no regular transfers yet. Add a monthly amount to a goal and it shows here.</p>`);
        return;
    }

    if (step === last) {
        openDetailSheet(title, `<div class="payday-steps">${dots}</div>${renderPaydayRitualFinish(ritual)}`);
        return;
    }

    const section = sections[step];
    const open = section.items.filter(item => !item.done && !item.skipped);
    const rows = section.items.map(item => renderPaydayRitualItem(item, ritual.cycle)).join("");
    const next = step + 1 < last ? sections[step + 1].title : "Finish";
    openDetailSheet(title, `
        <div class="payday-steps">${dots}</div>
        <div class="payday-section-head">
            <span class="payday-section-icon">${icon(section.iconName)}</span>
            <div>
                <strong>${step + 1}. ${escapeHtml(section.title)}</strong>
                <span>${escapeHtml(getPaydaySectionLead(section, ritual.cycle))}</span>
            </div>
        </div>
        <div class="payday-list">${rows}</div>
        ${open.length > 1 ? `<button type="button" class="btn-secondary payday-all" onclick="paydayRitualAllDone()">${icon("check")} All done</button>` : ""}
        <div class="payday-nav">
            ${step > 0 ? `<button type="button" class="btn-secondary" onclick="openPaydayRitual(${step - 1})">${icon("arrow-left")}<span>Back</span></button>` : ""}
            <button type="button" class="btn-primary" onclick="openPaydayRitual(${step + 1})"><span>Next: ${escapeHtml(next)}</span>${icon("arrow-right")}</button>
        </div>`);
}

function renderPaydayRitualItem(item, cycle = null) {
    const id = escapeHtml(item.id);
    const doneWord = item.kind === "bill" || item.budgetType === "Debt" ? "Paid" : item.kind === "tracked" ? "Added" : "Moved";
    const saving = typeof paydaySaving !== "undefined" && paydaySaving.has(item.id);
    const badge = saving
        ? `<span class="payday-done is-saving">${icon("loader-circle", "ico-sm spin")} Saving</span>`
        : item.done ? `<span class="payday-done">${icon("circle-check", "ico-sm")} ${doneWord}</span>` : "";
    let right = "";
    if (item.skipped) {
        right = `<button type="button" class="payday-link" onclick="paydayRitualUnskip('${id}')">Skipped · undo</button>`;
    } else if (!item.done) {
        right = `<button type="button" class="btn-primary payday-do" onclick="paydayRitualDone('${id}')">${icon("check", "ico-sm")}<span>Done</span></button>`;
    }
    const extra = !item.done && !item.skipped
        ? `<div class="payday-item-links">
            ${item.kind === "move" ? `<button type="button" class="payday-link" onclick="paydayRitualChange('${id}')">Change amount</button><span aria-hidden="true">·</span>` : ""}
            <button type="button" class="payday-link" onclick="paydayRitualSkip('${id}')">${cycle && cycle.irregular ? "Skip this time" : "Skip this payday"}</button>
        </div>`
        : "";
    return `<div class="payday-item${item.done ? " is-done" : ""}${item.skipped ? " is-skipped" : ""}${item.advice ? " is-advice" : ""}">
        <div class="payday-item-main">
            <div class="payday-item-text">
                ${item.advice ? `<span class="payday-tag">${icon("sparkles", "ico-sm")} Advisor</span>` : ""}
                <strong>${escapeHtml(item.title)}</strong>
                <span>${escapeHtml(item.note)}</span>
            </div>
            <div class="payday-amount-col">
                ${item.kind === "bill" && item.changing && !item.done && !item.skipped
                    ? `<input type="text" inputmode="decimal" data-money data-payday-paid="${escapeHtml(item.id)}" class="payday-paid-input"
                        value="${Number(item.amount).toFixed(2)}" aria-label="Amount you paid for ${escapeHtml(item.title)}">`
                    : `<span class="payday-amount">${formatCurrencyWhole(item.amount)}</span>`}
                ${badge}
            </div>
        </div>
        ${right ? `<div class="payday-item-actions">${extra}${right}</div>` : ""}
    </div>`;
}

function renderPaydayRitualFinish(ritual) {
    const sum = section => ritual.items
        .filter(item => item.done && (section === "saved" ? item.section !== "bills" : item.section === "bills"))
        .reduce((total, item) => total + item.amount, 0);
    const paid = sum("bills");
    const saved = sum("saved");
    const left = ritual.open.length;
    // The same figures as Home's Safe to Spend card.
    const brief = window.qaExecutiveBrief;
    const safe = brief && brief.safeToSpend !== undefined
        ? Number(brief.safeToSpend || 0)
        : (typeof getSafeToSpend === "function" ? getSafeToSpend().safeToSpend : 0);
    const days = Math.max(1, Number(ritual.cycle.daysRemaining) || 1);
    const irregular = !!ritual.cycle.irregular;
    const lead = irregular
        ? `That's about ${formatCurrencyWhole(Math.floor(safe / days * 7))} a week. Come back the next time money comes in.`
        : `That's about ${formatCurrencyWhole(Math.floor(safe / days))} a day. See you on ${escapeHtml(formatShortDate(ritual.nextPayday))}.`;
    return `<div class="payday-finish">
        <span class="payday-finish-icon">${icon(left ? "clock" : "party-popper")}</span>
        <strong>${left ? `${left} still open` : irregular ? "All set" : "Payday done"}</strong>
        <div class="payday-finish-rows">
            ${irregular ? `<div><span>Money in this week</span><strong>${formatCurrencyWhole(ritual.moneyIn)}</strong></div>` : ""}
            <div><span>Bills paid</span><strong>${formatCurrencyWhole(paid)}</strong></div>
            <div><span>Saved and invested</span><strong>${formatCurrencyWhole(saved)}</strong></div>
            <div><span>Safe to spend ${escapeHtml(describeCycleEnd(ritual.cycle))}</span><strong>${formatCurrencyWhole(safe)}</strong></div>
        </div>
        <p class="payday-lead">${lead}</p>
        <button type="button" class="btn-primary" onclick="finishPaydayRitual()">${icon("check")}<span>Finish</span></button>
    </div>`;
}

// ---------- Taps ----------

function findPaydayItem(itemId) {
    return getPaydayRitual().items.find(item => item.id === itemId) || null;
}

// The Sheet's answer, failing loudly when it didn't save.
function sendPaydaySave(action, params) {
    if (typeof apiSave === "function") return apiSave(action, params);
    return apiPost(action, params);
}

// Records one step. Resolves to a function that takes it back
// again (for Undo), or null when it can't be taken back here.
async function recordPaydayItem(item) {
    if (item.kind === "bill") {
        const paid = Number(item.paidAmount || (item.changing ? item.amount : 0));
        await sendPaydaySave("generateSingleBill", {
            billId: item.billId,
            mode: appMode,
            ...(paid > 0 ? { amount: paid.toFixed(2) } : {}),
            ...(typeof getDebtBillSaveParams === "function" ? getDebtBillSaveParams(item.billId, paid) : {})
        });
        return null;
    }
    if (item.kind === "tracked") {
        const goal = (appData.goals || []).find(g => g.goalId === item.goalId);
        if (!goal) return null;
        const before = typeof getGoalCurrent === "function" ? getGoalCurrent(goal) : Number(goal.current || 0);
        const goalParams = current => ({
            mode: appMode,
            goalId: goal.goalId,
            goal: goal.goal,
            target: goal.target,
            current: Math.round(current * 100) / 100,
            monthlyContribution: goal.monthlyContribution || 0,
            goalMode: goal.goalMode || "VIRTUAL",
            protectionRole: goal.protectionRole || "OPTIONAL",
            goalAccountId: goal.goalAccountId || ""
        });
        await sendPaydaySave("updateGoal", goalParams(before + item.amount));
        return () => sendPaydaySave("updateGoal", goalParams(before));
    }
    const result = await sendPaydaySave("addTransaction", {
        mode: appMode,
        date: todayInputValue(),
        amount: Number(item.amount).toFixed(2),
        details: item.details || item.title,
        account: item.fromAccountId,
        budgetType: item.budgetType,
        budgetPosition: item.budgetPosition || "",
        transferToAccount: item.toAccountId
    });
    const id = result && result.id;
    return id ? () => sendPaydaySave("deleteTransaction", { mode: appMode, id }) : null;
}

function markPaydayItems(ids, done) {
    const state = readPaydayRitualState(getPaydayRitual().cycleKey);
    ids.forEach(id => {
        state.done = state.done.filter(doneId => doneId !== id);
        if (done) state.done.push(id);
        state.skipped = state.skipped.filter(skippedId => skippedId !== id);
    });
    writePaydayRitualState(state);
}

function redrawPayday() {
    if (document.getElementById("detailSheet")?.classList.contains("show")) renderPaydayRitualSheet();
    renderPaydayRitualCard();
}

// Steps whose save is still running: ticked, with "Saving".
const paydaySaving = new Set();
// One save at a time, in the order they were tapped.
let paydaySaveChain = Promise.resolve();

// Done: ticked at once, saved in the background. "All done"
// shows "Recording 2 of 5…" on its button. A failed step is
// unticked again with Retry; Undo takes recorded steps back.
async function paydayRitualDone(itemId, options = {}) {
    const items = (Array.isArray(itemId) ? itemId : [itemId])
        .map(findPaydayItem)
        .filter(item => item && !item.done && !paydaySaving.has(item.id));
    if (!items.length) return;
    const missing = items.find(item => item.kind === "move" && !item.fromAccountId);
    if (missing) {
        paydayRitualChange(missing.id);
        return;
    }
    // A move bigger than its account holds opens in the form, which
    // says what's there and offers to move that instead.
    const uncovered = typeof findUncoveredMove === "function" ? findUncoveredMove(items) : null;
    if (uncovered) {
        paydayRitualChange(uncovered.id);
        return;
    }
    // What was typed in a changing bill's amount box, read before
    // the list redraws.
    items.forEach(item => {
        if (item.kind !== "bill" || !item.changing) return;
        const box = [...document.querySelectorAll("input[data-payday-paid]")]
            .find(el => el.dataset.paydayPaid === item.id);
        const typed = box ? Number(typeof cleanMoneyText === "function" ? cleanMoneyText(box.value) : box.value) : 0;
        if (typed > 0) item.paidAmount = typed;
    });
    const ids = items.map(item => item.id);
    const bulk = items.length > 1;
    ids.forEach(id => paydaySaving.add(id));
    markPaydayItems(ids, true);
    redrawPayday();
    const progressButton = () => document.querySelector("#detailSheetBody .payday-all");
    if (bulk && typeof setButtonProgress === "function") setButtonProgress(progressButton(), 0, items.length, "Recording");

    const run = async () => {
        const undos = [];
        let adviceRecordId = "";
        let failedAt = -1;
        let failure = null;
        for (let index = 0; index < items.length; index += 1) {
            const item = items[index];
            try {
                undos.push(await recordPaydayItem(item));
                paydaySaving.delete(item.id);
                if (item.advice && item.recordId) adviceRecordId = item.recordId;
                if (bulk && typeof setButtonProgress === "function") setButtonProgress(progressButton(), index + 1, items.length, "Recording");
                if (bulk) redrawPayday();
            } catch (error) {
                failedAt = index;
                failure = error;
                break;
            }
        }
        if (failedAt >= 0) {
            const notSaved = items.slice(failedAt).map(item => item.id);
            notSaved.forEach(id => paydaySaving.delete(id));
            markPaydayItems(notSaved, false);
        }
        if (bulk && typeof clearButtonProgress === "function") clearButtonProgress(progressButton());
        redrawPayday();

        if (adviceRecordId && typeof updateAdvisorStatus === "function") {
            await updateAdvisorStatus(adviceRecordId, AdvisorMemoryStatus.COMPLETED);
        }
        if (items.some((item, index) => item.advice && (failedAt < 0 || index < failedAt))) setPaydayReminder(null);

        if (failure) {
            console.error("Payday step failed:", failure);
            const saved = failedAt;
            const retry = () => paydayRitualDone(items.slice(failedAt).map(item => item.id));
            const text = saved
                ? `Recorded ${saved} of ${items.length}. Couldn't save the rest.`
                : `Couldn't save ${escapeHtml(items[0].title)}. Check your connection.`;
            if (typeof showActionToast === "function") showActionToast(text, "error", "Retry", retry, 8000);
            else if (typeof showStatus === "function") showStatus("Couldn't save that. Check your connection and try again.", "error");
        } else if (!options.quiet && typeof showStatus === "function") {
            const text = items.length === 1 ? `${escapeHtml(items[0].title)}: recorded` : `${items.length} recorded`;
            const canUndo = undos.length && undos.every(Boolean);
            if (canUndo && typeof showActionToast === "function") {
                showActionToast(text, "success", "Undo", () => undoPaydayItems(ids, undos));
            } else {
                showStatus(text, "success");
            }
        }

        if (typeof refreshAfterSave === "function") {
            await refreshAfterSave();
        } else {
            if (typeof loadData === "function") await loadData();
            if (typeof refreshUI === "function") await refreshUI();
        }
    };

    paydaySaveChain = paydaySaveChain.then(run, run);
    return paydaySaveChain;
}

async function undoPaydayItems(ids, undos) {
    markPaydayItems(ids, false);
    redrawPayday();
    try {
        for (const undo of undos) await undo();
        if (typeof showStatus === "function") showStatus("Taken back.", "success");
    } catch (error) {
        console.error("Undoing a payday step failed:", error);
        markPaydayItems(ids, true);
        redrawPayday();
        if (typeof showStatus === "function") showStatus("Couldn't take that back. Check your connection.", "error");
    }
    if (typeof refreshAfterSave === "function") await refreshAfterSave();
}

function paydayRitualAllDone() {
    const ritual = getPaydayRitual();
    const section = ritual.sections[paydayRitualStep];
    if (!section) return;
    const ids = section.items.filter(item => !item.done && !item.skipped).map(item => item.id);
    if (ids.length) paydayRitualDone(ids);
}

function paydayRitualSkip(itemId) {
    const state = readPaydayRitualState(getPaydayRitual().cycleKey);
    if (!state.skipped.includes(itemId)) state.skipped.push(itemId);
    writePaydayRitualState(state);
    renderPaydayRitualSheet();
    renderPaydayRitualCard();
}

function paydayRitualUnskip(itemId) {
    const state = readPaydayRitualState(getPaydayRitual().cycleKey);
    state.skipped = state.skipped.filter(id => id !== itemId);
    writePaydayRitualState(state);
    renderPaydayRitualSheet();
    renderPaydayRitualCard();
}

// A different amount: the usual Add activity form, filled in.
function paydayRitualChange(itemId) {
    const item = findPaydayItem(itemId);
    if (!item || item.kind !== "move") return;
    closeDetailSheet();
    openPrefilledActivity(item);
    if (item.advice && typeof pendingAdviceRecordId !== "undefined") pendingAdviceRecordId = item.recordId || null;
}

function finishPaydayRitual() {
    const ritual = getPaydayRitual();
    const state = readPaydayRitualState(ritual.cycleKey);
    state.finished = true;
    writePaydayRitualState(state);
    if (getDueReminder(ritual.cycle)) setPaydayReminder(null);
    closeDetailSheet();
    renderPaydayRitualCard();
    if (typeof showStatus === "function") {
        showStatus(ritual.cycle.irregular ? "All set. See you next time money comes in." : "Payday done. See you next payday.", "success");
    }
}

// ---------- Remind me on payday (under the advice) ----------

function renderPaydayReminderButton(headline) {
    const reminder = getPaydayReminder();
    if (reminder && reminder.headline === String(headline || "").trim()) {
        return `<button type="button" class="advisor-decision is-on" onclick="togglePaydayReminder()" aria-pressed="true">${icon("bell", "ico-sm")} Reminder for ${escapeHtml(formatShortDate(new Date(...reminder.payday.split("-").map((n, i) => Number(n) - (i === 1 ? 1 : 0)))))}</button>`;
    }
    const when = typeof isIrregularIncome === "function" && isIrregularIncome() ? "next week" : "on payday";
    return `<button type="button" class="advisor-decision" onclick="togglePaydayReminder()" aria-pressed="false">${icon("bell", "ico-sm")} Remind me ${when}</button>`;
}

function togglePaydayReminder() {
    const brief = window.qaWealthBrief;
    if (!brief) return;
    const headline = String(brief.headline || "").trim();
    const reminder = getPaydayReminder();
    if (reminder && reminder.headline === headline) {
        setPaydayReminder(null);
        if (typeof showStatus === "function") showStatus("Reminder removed.", "success");
    } else {
        const cycle = getCurrentPayCycle();
        // Irregular income: next week's steps (Monday).
        const remindOn = cycle.irregular ? cycle.nextWeek : cycle.nextPayday;
        setPaydayReminder({
            headline,
            title: typeof getAdviceTitle === "function" ? getAdviceTitle(headline) : headline,
            payday: paydayDateKey(remindOn),
            createdAt: new Date().toISOString()
        });
        if (typeof showStatus === "function") {
            showStatus(cycle.irregular
                ? `We'll bring this up in your steps from ${formatShortDate(remindOn)}.`
                : `We'll bring this up in your payday steps on ${formatShortDate(remindOn)}.`, "success");
        }
    }
    if (typeof loadAdvisorDashboard === "function") loadAdvisorDashboard();
    renderPaydayRitualCard();
}

// A link from Payday Plan (Details) to the steps, any day.
function renderPaydayRitualLink() {
    return `<button type="button" class="btn-secondary payday-plan-link" onclick="openPaydayRitual()">${icon("list-checks")}<span>Go through your payday steps</span></button>`;
}
