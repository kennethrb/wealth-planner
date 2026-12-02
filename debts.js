/**
 * ============================================================
 * DEBTS: cards, loans and one-time debts
 * ============================================================
 *
 * A liability account (credit card, loan, money you owe someone)
 * can say how it gets paid. Those facts live on the account row
 * (Code.gs saveDebtSetup): what kind of debt it is, the card's
 * statement day, the due day or date, how you pay it (full,
 * minimum or a fixed amount) and the account you pay from.
 *
 * Each set-up debt has ONE payment bill, linked to it by the
 * bill's "Transfer To Account ID". That bill is what Safe to
 * Spend, Plan and the payday steps already understand, so a debt
 * flows through the same protection layers as any other bill.
 * What changes is the amount and the "paid" check:
 *
 *   Card      The statement amount (what you owed on the
 *             statement day), by your pay plan, minus payments
 *             made to the card since the statement.
 *   Loan      The monthly payment, minus payments made to the
 *             loan in this pay cycle.
 *   One-time  What is still owed, once its due date is near.
 *
 * A payment only lowers a debt when it is recorded as a Debt or
 * Transfer TO the liability account. A charge on a card (an
 * Expense from the card) raises what you owe, as before.
 *
 * A debt that is not set up yet (no Debt Kind) changes nothing:
 * its old payment bill, if any, works exactly as it did.
 *
 * ============================================================
 */

const DEBT_KIND = { CARD: "CARD", LOAN: "LOAN", ONE_TIME: "ONE_TIME" };
const PAY_PLAN = { FULL: "FULL", MINIMUM: "MINIMUM", FIXED: "FIXED" };

// What a minimum payment usually is in the Philippines: a share
// of the statement, never less than a floor (or the whole
// balance when that is smaller). Banks differ, so it is always
// shown as an estimate unless you type the real amount.
const DEBT_DEFAULTS = {
    minimumPercent: 3,
    minimumFloor: 500,
    // A card statement this much bigger than usual gets a note.
    bigStatementRatio: 1.5
};

// ---------- engine memo (fix 7) ----------
//
// While refreshUI redraws the screen, many cards ask for the same
// numbers (Safe to Spend, the capital position, a card's
// statement). The memo keeps each answer for that one redraw, so
// every engine runs once per data change. Outside a redraw
// nothing is kept, so a save always reads fresh numbers.

let engineMemoStore = null;

function startEngineMemo() {
    engineMemoStore = new Map();
}

function endEngineMemo() {
    engineMemoStore = null;
}

// Data changed in the middle of a redraw: forget what was kept.
function clearEngineMemo() {
    if (engineMemoStore) engineMemoStore = new Map();
}

function engineMemo(key, compute) {
    if (!engineMemoStore) return compute();
    if (engineMemoStore.has(key)) return engineMemoStore.get(key);
    const value = compute();
    engineMemoStore.set(key, value);
    return value;
}

// ---------- small helpers ----------

function debtDayStart(date) {
    const d = new Date(date);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function debtDayEnd(date) {
    const d = new Date(date);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
}

// A day of the month, moved to the last day in short months.
function debtDateIn(year, month, day) {
    const last = new Date(year, month + 1, 0).getDate();
    return new Date(year, month, Math.min(Math.max(1, day), last));
}

function debtYmd(date) {
    const d = new Date(date);
    const pad = n => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// "2026-12-03" as a local date (not UTC midnight).
function debtParseYmd(text) {
    const match = String(text || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return null;
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function debtRound(n) {
    return Math.round(Number(n || 0) * 100) / 100;
}

function debtTxDate(tx) {
    return new Date(tx.Date || tx.date);
}

function debtTxAmount(tx) {
    return Number(tx.Amount || tx.amount || 0);
}

function debtTxType(tx) {
    return String(tx.budgetType || tx["Budget Type"] || "");
}

function debtTxTo(tx) {
    return String(tx.transferToAccountId || tx["Transfer To Account ID"] || "").trim();
}

function debtTxBillId(tx) {
    return String(tx.recurringBillId || tx["Recurring Bill ID"] || "").trim();
}

function debtTxId(tx) {
    return String(tx.transactionId || tx["Transaction ID"] || "");
}

// ---------- which debt, which kind ----------

function isLiabilityAccount(account) {
    return !!account && account.netWorthType === "Liability";
}

// The kind saved on the account, or a guess from its type when it
// is not set up yet (used to prefill the form).
function guessDebtKind(account) {
    const type = String(account?.assetClass || account?.type || "").toLowerCase();
    if (type.includes("credit")) return DEBT_KIND.CARD;
    if (type.includes("loan")) return DEBT_KIND.LOAN;
    return DEBT_KIND.ONE_TIME;
}

function getDebtKind(account) {
    const saved = String(account?.debtKind || "").toUpperCase();
    return DEBT_KIND[saved] ? saved : guessDebtKind(account);
}

// True once the person has said how this debt gets paid.
function isDebtSetUp(account) {
    return isLiabilityAccount(account) && !!DEBT_KIND[String(account.debtKind || "").toUpperCase()];
}

function getDebtSetup(account) {
    const kind = getDebtKind(account);
    const plan = String(account?.payPlan || "").toUpperCase();
    return {
        kind,
        configured: isDebtSetUp(account),
        statementDay: Number(account?.statementDay || 0),
        dueDay: Number(account?.debtDueDay || 0),
        dueDate: account?.debtDueDate || "",
        // A card with no plan yet is paid in full: the safest
        // amount to hold (you can change it on the account).
        payPlan: PAY_PLAN[plan] ? plan : (kind === DEBT_KIND.CARD ? PAY_PLAN.FULL : PAY_PLAN.FIXED),
        paymentAmount: Number(account?.paymentAmount || 0),
        minimumPercent: Number(account?.minimumPercent || 0) || DEBT_DEFAULTS.minimumPercent,
        payFromAccountId: account?.payFromAccountId || "",
        splitInterest: !!account?.splitInterest,
        lastStatementDate: account?.lastStatementDate || "",
        lastStatementAmount: account?.lastStatementAmount ?? null
    };
}

function getLiabilityAccounts() {
    return (appData.accounts || []).filter(isLiabilityAccount);
}

function getAccountById(accountId) {
    return (appData.accounts || []).find(a => a.accountId === accountId) || null;
}

// What you owe on a liability right now (never negative).
function getDebtOwed(account) {
    return Math.max(0, Number(account?.currentBalance ?? account?.balance ?? 0));
}

// The payment bill for a debt: the active DEBT bill paying into
// it. Older bills (made before debts had a link) are matched by
// their category being the account's type, but only for a loan
// with a single such bill, so a guess never doubles up.
function getDebtBill(account) {
    if (!account) return null;
    const bills = (appData.recurringBills || []).filter(b => b.active !== false);
    const linked = bills.find(b =>
        String(b.commitmentType || "").toUpperCase() === "DEBT" &&
        String(b.transferToAccountId || "").trim() === account.accountId
    );
    if (linked) return linked;
    if (getDebtKind(account) !== DEBT_KIND.LOAN) return null;
    const legacy = bills.filter(b =>
        String(b.commitmentType || "").toUpperCase() === "DEBT" &&
        !String(b.transferToAccountId || "").trim() &&
        b.budgetPosition && b.budgetPosition === account.assetClass
    );
    return legacy.length === 1 ? legacy[0] : null;
}

// The set-up debt a bill pays, or null. Only debts that are set
// up change how their bill is held.
function getDebtForBill(bill) {
    if (!bill) return null;
    const to = String(bill.transferToAccountId || "").trim();
    let account = to ? getAccountById(to) : null;
    if (!account) {
        account = getLiabilityAccounts().find(a => {
            const linked = getDebtBill(a);
            return linked && linked.billId === bill.billId;
        }) || null;
    }
    return isDebtSetUp(account) ? account : null;
}

// ---------- payments and balances ----------

// Payments into a debt (Debt, Transfer or Savings TO it), plus
// payments linked to its bill, between two dates. Each payment
// counts once.
function getDebtPayments(account, from, to) {
    const bill = getDebtBill(account);
    const billId = bill ? String(bill.billId) : "";
    const start = from ? new Date(from) : null;
    const end = to ? new Date(to) : null;
    return (appData.transactions || []).filter(tx => {
        const type = debtTxType(tx);
        if (!["Debt", "Transfer", "Savings"].includes(type)) return false;
        const date = debtTxDate(tx);
        if (start && date < start) return false;
        if (end && date > end) return false;
        if (debtTxTo(tx) === account.accountId) return true;
        return !!billId && debtTxBillId(tx) === billId && !debtTxTo(tx);
    }).concat(!billId ? [] : (appData.transactions || []).filter(tx => {
        // The interest part of a split loan payment.
        if (debtTxType(tx) !== "Expense" || debtTxBillId(tx) !== billId) return false;
        if (String(tx.accountId || tx["Account ID"] || "") === account.accountId) return false;
        const date = debtTxDate(tx);
        return !(start && date < start) && !(end && date > end);
    }));
}

function sumDebtPayments(account, from, to) {
    const seen = new Set();
    return debtRound(getDebtPayments(account, from, to).reduce((sum, tx) => {
        const id = debtTxId(tx);
        if (id && seen.has(id)) return sum;
        if (id) seen.add(id);
        return sum + debtTxAmount(tx);
    }, 0));
}

// What you owed on a debt at the end of a day: the opening
// balance plus every activity up to then.
function getDebtOwedAt(account, endOfDay) {
    const end = debtDayEnd(endOfDay);
    return engineMemo(`owedAt:${account.accountId}:${end.getTime()}`, () => {
        const upTo = (appData.transactions || []).filter(tx => debtTxDate(tx) <= end);
        const balances = replayAccountBalances(upTo);
        return Math.max(0, debtRound(balances[account.accountId] || 0));
    });
}

// ---------- cards ----------

function getCardStatementClose(year, month, setup) {
    return debtDateIn(year, month, setup.statementDay);
}

// The due date for a statement closing on `close`: the next due
// day after it (Nov 12 statement, due day 3 → Dec 3).
function getCardDueAfter(close, setup) {
    const dueDay = setup.dueDay || setup.statementDay;
    let due = debtDateIn(close.getFullYear(), close.getMonth(), dueDay);
    if (due <= close) due = debtDateIn(close.getFullYear(), close.getMonth() + 1, dueDay);
    return due;
}

// What the plan says to pay on a statement balance.
function getPlanAmount(setup, statementBalance) {
    const balance = Math.max(0, Number(statementBalance || 0));
    if (balance <= 0) return { amount: 0, estimate: false };
    if (setup.payPlan === PAY_PLAN.MINIMUM) {
        const share = balance * setup.minimumPercent / 100;
        const amount = Math.min(balance, Math.max(share, DEBT_DEFAULTS.minimumFloor));
        return { amount: debtRound(Math.ceil(amount)), estimate: true };
    }
    if (setup.payPlan === PAY_PLAN.FIXED && setup.paymentAmount > 0) {
        return { amount: debtRound(Math.min(balance, setup.paymentAmount)), estimate: false };
    }
    return { amount: debtRound(balance), estimate: false };
}

// One card statement: what you owed on its statement day, what
// your plan says to pay, what you paid since, and what is left.
// A statement that hasn't closed yet shows what you owe so far.
function getCardStatement(account, close) {
    const setup = getDebtSetup(account);
    const now = new Date();
    const closeEnd = debtDayEnd(close);
    const closed = closeEnd < now;
    const due = getCardDueAfter(close, setup);
    let balance = closed ? getDebtOwedAt(account, close) : getDebtOwed(account);
    let confirmed = false;
    if (closed && setup.lastStatementDate === debtYmd(close) && setup.lastStatementAmount !== null) {
        balance = Math.max(0, Number(setup.lastStatementAmount));
        confirmed = true;
    }
    const plan = getPlanAmount(setup, balance);
    const paid = closed ? sumDebtPayments(account, new Date(closeEnd.getTime() + 1), null) : 0;
    const left = debtRound(Math.max(0, plan.amount - paid));
    return {
        accountId: account.accountId,
        closeDate: debtDayStart(close),
        dueDate: due,
        closed,
        confirmed,
        balance: debtRound(balance),
        amountDue: plan.amount,
        estimate: plan.estimate || !closed,
        paid,
        left
    };
}

// The statements around today, oldest first.
function getCardStatements(account, monthsBack = 3, monthsAhead = 2) {
    const setup = getDebtSetup(account);
    if (!setup.statementDay) return [];
    return engineMemo(`statements:${account.accountId}:${monthsBack}:${monthsAhead}`, () => {
        const today = new Date();
        const list = [];
        for (let offset = -monthsBack; offset <= monthsAhead; offset++) {
            const close = getCardStatementClose(today.getFullYear(), today.getMonth() + offset, setup);
            list.push(getCardStatement(account, close));
        }
        return list;
    });
}

// The latest statement that has closed.
function getLatestCardStatement(account) {
    return getCardStatements(account).filter(s => s.closed).pop() || null;
}

// ---------- what is due in a pay cycle ----------

// What a set-up debt needs from you in a pay cycle (or any date
// range with cycleStart and cycleEnd):
//   dueDate    the earliest due date that counts
//   amountDue  what to pay in that range
//   paid       what you already paid toward it
//   left       what is still to pay (held by Safe to Spend)
//   overdue    an earlier amount that is still unpaid
//   inCycle    true when something falls due in the range
function getDebtDueInCycle(account, cycle = getCurrentPayCycle()) {
    if (!isDebtSetUp(account)) return null;
    const start = debtDayStart(cycle.cycleStart);
    const end = debtDayEnd(cycle.cycleEnd);
    const key = `due:${account.accountId}:${start.getTime()}:${end.getTime()}`;
    return engineMemo(key, () => {
        const setup = getDebtSetup(account);
        const owed = getDebtOwed(account);
        const today = debtDayStart(new Date());

        if (setup.kind === DEBT_KIND.CARD) {
            const statements = getCardStatements(account);
            const inRange = statements.filter(s => s.dueDate >= start && s.dueDate <= end);
            // An earlier statement still unpaid after its due date.
            const overdue = statements.filter(s =>
                s.closed && s.dueDate < start && s.dueDate < today && s.left > 0
            ).slice(-1);
            const counted = [...overdue, ...inRange];
            if (!counted.length) return null;
            const amountDue = debtRound(counted.reduce((s, x) => s + x.amountDue, 0));
            const paid = debtRound(counted.reduce((s, x) => s + x.paid, 0));
            const left = debtRound(Math.min(owed, counted.reduce((s, x) => s + x.left, 0)) || 0);
            return {
                kind: setup.kind,
                account,
                dueDate: counted[0].dueDate,
                amountDue,
                paid,
                left: Math.max(0, left),
                overdue: overdue.length > 0,
                estimate: counted.some(x => x.estimate),
                statements: counted,
                inCycle: true
            };
        }

        if (setup.kind === DEBT_KIND.ONE_TIME) {
            const due = debtParseYmd(setup.dueDate);
            if (!due || owed <= 0) return null;
            // Held once its due date is in (or before) the range.
            if (due > end) return null;
            return {
                kind: setup.kind,
                account,
                dueDate: due,
                amountDue: owed,
                paid: 0,
                left: owed,
                overdue: due < today,
                estimate: false,
                inCycle: true
            };
        }

        // Loan: one monthly payment, due on its due day.
        const bill = getDebtBill(account);
        const payment = setup.paymentAmount || Number(bill?.defaultAmount || 0);
        const dueDay = setup.dueDay || Number(bill?.dueDay || 0);
        if (!dueDay || payment <= 0 || owed <= 0) return null;
        const dueDate = getCycleDueDate({ dueDay }, { cycleStart: start, cycleEnd: end });
        if (dueDate < start || dueDate > end) return null;
        const paid = sumDebtPayments(account, start, end);
        const amountDue = debtRound(Math.min(payment, owed + paid));
        return {
            kind: setup.kind,
            account,
            dueDate,
            amountDue,
            paid,
            left: debtRound(Math.max(0, amountDue - paid)),
            overdue: false,
            estimate: false,
            inCycle: true
        };
    });
}

// The debt side of a bill in a pay cycle, or null for a bill that
// doesn't pay a set-up debt.
function getLinkedDebtDue(bill, cycle = getCurrentPayCycle()) {
    const account = getDebtForBill(bill);
    if (!account) return null;
    return getDebtDueInCycle(account, cycle) || {
        kind: getDebtKind(account), account, dueDate: null, amountDue: 0,
        paid: 0, left: 0, overdue: false, estimate: false, inCycle: false
    };
}

// What one month of a debt usually costs, for the small safety
// buffer: a card's latest statement by plan, a loan's payment.
// A one-time debt is not monthly, so it adds nothing.
function getDebtMonthlyAmount(bill) {
    const account = getDebtForBill(bill);
    if (!account) return Number(bill?.defaultAmount || 0);
    const setup = getDebtSetup(account);
    if (setup.kind === DEBT_KIND.ONE_TIME) return 0;
    if (setup.kind === DEBT_KIND.CARD) {
        const latest = getLatestCardStatement(account);
        const amount = latest ? latest.amountDue : 0;
        return amount > 0 ? amount : Number(bill.defaultAmount || 0);
    }
    return setup.paymentAmount || Number(bill.defaultAmount || 0);
}

// What the Plan list shows for a debt's payment bill: what is due
// this pay cycle; for a card with nothing due now, the next
// statement so far, with its due date.
function getDebtBillPlanView(bill) {
    const account = getDebtForBill(bill);
    if (!account) return null;
    const due = getLinkedDebtDue(bill);
    if (due && due.inCycle && due.amountDue > 0) {
        return { amount: due.amountDue, dueDate: due.dueDate, next: false, paid: due.left <= 0 };
    }
    if (getDebtKind(account) === DEBT_KIND.CARD) {
        const cycle = getCurrentPayCycle();
        const end = debtDayEnd(cycle.cycleEnd);
        const next = getCardStatements(account).find(st => st.dueDate > end && st.amountDue > 0);
        if (next) return { amount: next.amountDue, dueDate: next.dueDate, closeDate: next.closeDate, next: true, estimate: !next.closed };
    }
    return { amount: getDebtMonthlyAmount(bill), dueDate: null, next: false };
}

// ---------- interest split (loans) ----------

// The interest part of a loan payment, when the loan says to
// split it and its rate is known: one month of interest on what
// is owed, never more than the payment. Recorded as an Expense
// ("Interest and Fees"); the rest lowers the loan.
function getDebtInterestSplit(bill, amount) {
    const account = getDebtForBill(bill);
    if (!account || getDebtKind(account) !== DEBT_KIND.LOAN || !account.splitInterest) return 0;
    const saved = typeof getSavedDebtRate === "function" ? getSavedDebtRate(account.accountId) : null;
    if (!saved || !(saved.rate > 0)) return 0;
    const monthly = saved.per === "year" ? saved.rate / 100 / 12 : saved.rate / 100;
    const payment = Number(amount || 0);
    const interest = debtRound(getDebtOwed(account) * monthly);
    return interest > 0 && interest < payment ? interest : 0;
}

// Extra save fields for recording a debt bill: the interest part.
function getDebtBillSaveParams(billId, amount) {
    const bill = (appData.recurringBills || []).find(b => b.billId === billId);
    if (!bill) return {};
    const paid = Number(amount || 0) || Number(typeof getBillRecordAmount === "function" ? getBillRecordAmount(bill) : bill.defaultAmount) || 0;
    const interest = getDebtInterestSplit(bill, paid);
    return interest > 0 ? { interest: interest.toFixed(2), interestCategory: "Interest and Fees" } : {};
}

// ---------- payoff goals ----------

// A goal linked to a liability is a payoff goal. When that debt
// has a payment bill, the bill IS the monthly contribution, so
// the goal's own monthly amount must not be counted again.
function getPayoffGoalBill(goal) {
    const accountId = goal?.goalAccountId;
    if (!accountId) return null;
    const account = getAccountById(accountId);
    if (!isLiabilityAccount(account)) return null;
    return getDebtBill(account);
}

function isPaidByDebtBill(goal) {
    return !!getPayoffGoalBill(goal);
}

// ---------- card statement notes ----------

// A card statement much bigger than usual (bill watch).
function getBigStatementAlert(account) {
    const closed = getCardStatements(account, 4, 0).filter(s => s.closed && s.balance > 0);
    if (closed.length < 2) return null;
    const latest = closed[closed.length - 1];
    const earlier = closed.slice(0, -1);
    const usual = earlier.reduce((s, x) => s + x.balance, 0) / earlier.length;
    if (usual > 0 && latest.balance >= usual * DEBT_DEFAULTS.bigStatementRatio) {
        return { account, latest, usual: debtRound(usual) };
    }
    return null;
}

// ---------- plain words ----------

function describePayPlan(setup) {
    if (setup.payPlan === PAY_PLAN.MINIMUM) return `Minimum (about ${setup.minimumPercent}%)`;
    if (setup.payPlan === PAY_PLAN.FIXED) return `${formatCurrencyWhole(setup.paymentAmount)} a month`;
    return "Full statement";
}

function describeDebtKind(kind) {
    return kind === DEBT_KIND.CARD ? "Credit card"
        : kind === DEBT_KIND.LOAN ? "Long-term loan"
        : "One-time debt";
}

function formatDebtDate(date) {
    if (!date) return "";
    return formatShortDate(new Date(date));
}

// A short line for Plan and the account: "Due Dec 3 · ₱10,005 left".
function describeDebtDue(due) {
    if (!due || !due.dueDate) return "Nothing due this pay cycle";
    const when = `${due.overdue ? "Overdue since" : "Due"} ${formatDebtDate(due.dueDate)}`;
    if (due.left <= 0) return `${when} · paid`;
    return `${when} · ${formatCurrencyWhole(due.left)} left${due.estimate ? " (estimate)" : ""}`;
}

// ---------- debts not set up yet ----------

// Liabilities that still owe money but have no pay plan, for the
// Home "Set up your debts" card.
function getDebtsToSetUp() {
    return getLiabilityAccounts().filter(a => !isDebtSetUp(a) && getDebtOwed(a) > 0);
}

// A sensible first setup for one debt, so the form opens filled.
function suggestDebtSetup(account) {
    const kind = getDebtKind(account);
    // A DEBT bill whose payments already went to this debt is its
    // bill (your House Loan bill paying the Housing Loan).
    const paidHere = billId => (appData.transactions || []).some(tx =>
        debtTxBillId(tx) === String(billId) && debtTxTo(tx) === account.accountId);
    const bill = (appData.recurringBills || []).find(b =>
        b.active !== false &&
        String(b.commitmentType || "").toUpperCase() === "DEBT" &&
        !String(b.transferToAccountId || "").trim() &&
        paidHere(b.billId)
    ) || (appData.recurringBills || []).find(b =>
        b.active !== false &&
        String(b.commitmentType || "").toUpperCase() === "DEBT" &&
        (String(b.transferToAccountId || "") === account.accountId ||
            // An older loan bill matched by its category, only when
            // it doesn't already pay another debt.
            (kind === DEBT_KIND.LOAN && !String(b.transferToAccountId || "").trim() &&
                b.budgetPosition && b.budgetPosition === account.assetClass))
    ) || null;
    const everyday = (appData.accounts || []).find(a =>
        a.netWorthType === "Asset" && !a.protected &&
        /check|payroll|debit|savings/i.test(`${a.assetClass} ${a.accountName}`)
    );
    return {
        kind,
        statementDay: Number(account.statementDay || 0) || (kind === DEBT_KIND.CARD ? 12 : 0),
        dueDay: Number(account.debtDueDay || 0) || Number(bill?.dueDay || 0) || (kind === DEBT_KIND.CARD ? 3 : 0),
        dueDate: account.debtDueDate || "",
        payPlan: String(account.payPlan || "") || (kind === DEBT_KIND.CARD ? PAY_PLAN.FULL : PAY_PLAN.FIXED),
        paymentAmount: Number(account.paymentAmount || 0) || Number(bill?.defaultAmount || 0),
        minimumPercent: Number(account.minimumPercent || 0) || DEBT_DEFAULTS.minimumPercent,
        payFromAccountId: account.payFromAccountId || bill?.accountId || everyday?.accountId || "",
        linkBillId: bill ? bill.billId : ""
    };
}

// ---------- run each engine once per redraw (fix 7) ----------
//
// During refreshUI, these engines are asked for the same numbers
// by many cards. Wrapping them in the memo means each runs once
// per redraw. A call with other data than appData (tests, what-if
// answers) always runs fresh.
(function memoizeEngines() {
    const scope = typeof window !== "undefined" ? window : globalThis;
    const usesAppData = (name, args) => {
        if (!args.length) return true;
        if (name === "getUnifiedProtectionStatus") {
            return args[0] === appData.accounts &&
                args[1] === appData.recurringBills &&
                args[2] === appData.goals;
        }
        return false;
    };
    ["getUnifiedProtectionStatus", "getCommitmentSummary", "getCapitalPosition", "getSafeToSpend", "getSpareCash", "getNextPaydayCheck"]
        .forEach(name => {
            const original = scope[name];
            if (typeof original !== "function" || original.memoized) return;
            const wrapped = function (...args) {
                if (!engineMemoStore || !usesAppData(name, args)) return original.apply(this, args);
                return engineMemo(`engine:${name}`, () => original.apply(this, args));
            };
            wrapped.memoized = true;
            wrapped.original = original;
            scope[name] = wrapped;
        });
})();
