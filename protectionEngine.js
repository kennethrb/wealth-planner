/**
 * ==========================================
 * Protection Engine
 * DI-027
 * Single Source of Truth
 * ==========================================
 */

const ProtectionState = {
  NO_DATA: "NO_DATA",
  ACTIVE: "ACTIVE",
  PROTECTION: "PROTECTION",
  OPTIMIZED: "OPTIMIZED",
  PAUSED: "PAUSED"
};

function getUnifiedProtectionStatus(
    accounts = [],
    recurringBills = [],
    goals = [],
    debts = []
) {

    const totalCash =
        getTotalLiquidAssets(accounts);

    const commitments =
        getCommitmentSummary();

    const tier1 =
        getTier1Protection();

    const tier2 =
        getTier2Protection(
            commitments
        );

    const tier3 =
        getTier3Protection(
            goals
        );

  const protectionRequirement =
      tier1.requiredAmount +
      tier2.requiredAmount +
      tier3.requiredAmount;

  const protectionGap =
      Math.max(0, protectionRequirement - totalCash);

  const availableCapital =
      Math.max(0, totalCash - protectionRequirement);

  let state = ProtectionState.ACTIVE;

  if (accounts.length === 0) {
      state = ProtectionState.NO_DATA;
  } else if (protectionGap > 0) {
      state = ProtectionState.PROTECTION;
  } else if (availableCapital === 0) {
      state = ProtectionState.OPTIMIZED;
  }

  const recommendation =
      getProtectionRecommendation(
          state,
          protectionGap,
          availableCapital
      );

  // A gap between your next pay and what falls due right after it
  // is held from today's cash (fix 3).
  const nextPayday =
      getNextPaydayCheck();

  return {
      state,
      totalCash,

      nextPayday,

      nextPayShortfall:
          nextPayday.shortfall || 0,
  
      requiredProtection:
          protectionRequirement,
  
      protectionGap,
  
      availableCapital,
  
      protectedObligations:
          tier1.requiredAmount,
  
      protectedBuffer:
          tier2.requiredAmount,
  
      strategicProtection:
          tier3.requiredAmount,
  
      tier1,
      tier2,
      tier3,
  
      recommendation
  };
}

// Bills due before payday that everyday cash has to cover. A bill
// paid from a protected account (money set aside for it, such as a
// loan-payment account) is covered by that account first, since
// its money is already left out of available cash. Only the part
// it can't cover falls on everyday cash.
function getTier1Protection() {

    const outstandingBills =
        getOutstandingCycleBills();

    // Bill watch (billWatch.js): a bill that changes is protected
    // at the higher of its 3-month average and last month, never
    // less than the amount typed.
    const billAmount = bill =>
        typeof getProtectedBillAmount === "function"
            ? getProtectedBillAmount(bill)
            : Number(bill.defaultAmount || 0);

    const totalDue =
        outstandingBills.reduce(
            (sum, bill) =>
                sum +
                billAmount(bill),
            0
        );

    const dueBySetAsideAccount = {};

    outstandingBills.forEach(bill => {

        const account =
            (appData.accounts || [])
                .find(item => item.accountId === bill.accountId);

        if (
            account &&
            account.protected &&
            account.netWorthType === "Asset" &&
            isLiquidAccount(account)
        ) {
            dueBySetAsideAccount[account.accountId] =
                (dueBySetAsideAccount[account.accountId] || 0) +
                billAmount(bill);
        }
    });

    const coveredBySetAside =
        Object.entries(dueBySetAsideAccount)
            .reduce((sum, [accountId, due]) => {

                const account =
                    appData.accounts.find(item => item.accountId === accountId);

                const available =
                    Math.max(
                        0,
                        Number(account.currentBalance ?? account.balance ?? 0) -
                        Number(account.minimumBalance ?? 0)
                    );

                return sum + Math.min(due, available);

            }, 0);

    // Cash needs (gas, market, allowance) due before payday are
    // held like bills, at their usual amount less what you already
    // spent on them this cycle (fix 2).
    const cashNeeds =
        getCycleCashNeeds();

    const cashNeedsHeld =
        cashNeeds.reduce((sum, need) => sum + need.left, 0);

    return {
        tier: "TIER_1",
        name: "Outstanding Obligations",
        totalDue,
        coveredBySetAside,
        cashNeeds,
        cashNeedsHeld,
        requiredAmount:
            Math.max(0, totalDue - coveredBySetAside) + cashNeedsHeld
    };
}

// ---------- cash needs (fix 2) ----------

// Cash needs on this device, kept per data mode so Test and
// Personal bills never mix:
//   skips       a cash need skipped for one pay period; it is held
//               again from the next payday on its own
//   categories  more categories whose spending counts toward it
function cashNeedsMode() {
    return typeof getCurrentMode === "function" ? getCurrentMode() : "PERSONAL";
}

function readCashNeedSetting(name) {
    if (typeof readUserSettingObject !== "function") return {};
    const all = readUserSettingObject(name, {}) || {};
    return all[cashNeedsMode()] || {};
}

function writeCashNeedSetting(name, value) {
    if (typeof writeUserSettingObject !== "function") return;
    const all = { ...(readUserSettingObject(name, {}) || {}), [cashNeedsMode()]: value };
    writeUserSettingObject(name, all);
}

// One pay period, named by the day it starts.
function cashNeedCycleKey(cycle = getCurrentPayCycle()) {
    const d = new Date(cycle.cycleStart);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function isCashNeedSkipped(bill, cycle = getCurrentPayCycle()) {
    return readCashNeedSetting("cashNeedSkips")[bill.billId] === cashNeedCycleKey(cycle);
}

function isCashNeedHeld(bill, cycle = getCurrentPayCycle()) {
    return !isCashNeedSkipped(bill, cycle);
}

// Skip (or hold again) for the current pay period only.
function setCashNeedSkipped(billId, skipped, cycle = getCurrentPayCycle()) {
    const key = cashNeedCycleKey(cycle);
    const skips = {};
    // Skips from earlier pay periods have run out: drop them.
    Object.entries(readCashNeedSetting("cashNeedSkips")).forEach(([id, value]) => {
        if (value === key && id !== String(billId)) skips[id] = value;
    });
    if (skipped) skips[billId] = key;
    writeCashNeedSetting("cashNeedSkips", skips);
}

function setCashNeedHeld(billId, held) {
    setCashNeedSkipped(billId, !held);
}

// The categories you added to a cash need (its own category always
// counts and isn't listed here).
function getCashNeedCategories(bill) {
    const list = readCashNeedSetting("cashNeedCategories")[bill.billId];
    return Array.isArray(list) ? list.filter(Boolean).map(String) : [];
}

function setCashNeedCategories(billId, categories) {
    const all = { ...readCashNeedSetting("cashNeedCategories") };
    const list = [...new Set((categories || []).map(c => String(c).trim()).filter(Boolean))];
    if (list.length) all[billId] = list;
    else delete all[billId];
    writeCashNeedSetting("cashNeedCategories", all);
}

// What you spent on a cash need in a pay cycle: its category,
// or payments linked to it.
function getCashNeedSpent(bill, cycle) {
    const start = cycle.cycleStart;
    const end = new Date(cycle.cycleEnd.getFullYear(), cycle.cycleEnd.getMonth(), cycle.cycleEnd.getDate(), 23, 59, 59, 999);
    const norm = value => String(value || "").trim().toLowerCase();
    // Activity is the record: spending this pay period counts when
    // it is linked to the item, filed under its category, or named
    // like it ("Gas", "Gas - Petron").
    const names = [norm(bill.budgetPosition), norm(bill.billName)].filter(Boolean);
    // Categories you picked for it count too (by category only).
    const extra = (typeof getCashNeedCategories === "function" ? getCashNeedCategories(bill) : []).map(norm).filter(Boolean);
    const nameInText = text => names.some(name =>
        text === name || new RegExp(`(^|[^a-z0-9])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`).test(text)
    );
    return (appData.transactions || []).reduce((sum, tx) => {
        const type = String(tx.budgetType || tx["Budget Type"] || "");
        if (type !== "Expense") return sum;
        const date = new Date(tx.Date || tx.date);
        if (date < start || date > end) return sum;
        const linked = String(tx.recurringBillId || tx["Recurring Bill ID"] || "").trim() === String(bill.billId);
        const categories = [
            tx.budgetPosition, tx["Budget Position"], tx.categoryName, tx["Category Name"], tx.Category
        ].map(norm).filter(Boolean);
        const byCategory = categories.some(c => names.includes(c) || extra.includes(c));
        const byName = nameInText(norm(tx.Details || tx.details));
        if (linked || byCategory || byName) {
            return sum + Number(tx.Amount || tx.amount || 0);
        }
        return sum;
    }, 0);
}

// Cash needs due in a pay cycle, each with what is left to hold.
function getCycleCashNeeds(cycle = getCurrentPayCycle(), { includeOff = false } = {}) {
    return (appData.recurringBills || [])
        .filter(bill =>
            bill.active !== false &&
            String(bill.commitmentType || "").toUpperCase() === "CASH_REQUIREMENT" &&
            Number(bill.defaultAmount || 0) > 0
        )
        .filter(bill => {
            const due = getCycleDueDate(bill, cycle);
            return due >= cycle.cycleStart && due <= cycle.cycleEnd;
        })
        .map(bill => {
            const amount = Number(bill.defaultAmount || 0);
            const spent = Math.round(getCashNeedSpent(bill, cycle) * 100) / 100;
            const held = isCashNeedHeld(bill, cycle);
            return {
                bill,
                billId: bill.billId,
                name: bill.billName,
                amount,
                spent,
                held,
                skipped: !held,
                left: held ? Math.max(0, Math.round((amount - spent) * 100) / 100) : 0
            };
        })
        .filter(need => includeOff || need.held);
}

// ---------- next payday check (fix 3) ----------

// The pay cycle after this one: next payday to the day before the
// one after it.
function getNextPayCycle(cycle = getCurrentPayCycle()) {
    const start = new Date(cycle.nextPayday);
    const days = typeof getPaydayDays === "function" ? getPaydayDays() : [15];
    const candidates = [];
    [0, 1, 2].forEach(offset => days.forEach(day =>
        candidates.push(getPaydayInMonth(start.getFullYear(), start.getMonth() + offset, day))
    ));
    candidates.sort((a, b) => a - b);
    const following = candidates.find(date => date > start);
    const end = new Date(following);
    end.setDate(end.getDate() - 1);
    return { cycleStart: start, cycleEnd: end, nextPayday: following };
}

// Does your next pay cover what falls due before the payday after
// it (bills, card statements, loan payments, cash needs)? A bill
// due right after payday (Meralco on the 1st, a card due on the
// 3rd) is paid from the next pay, so when that pay is too small
// the gap must come from today's cash. Any gap is held in Safe to
// Spend with this reason. Skipped when money comes in at
// different times (no payday to count on).
function getNextPaydayCheck() {
    const cycle = getCurrentPayCycle();
    if (cycle.irregular) return { skipped: true, reason: "irregular", shortfall: 0, items: [] };
    const next = getNextPayCycle(cycle);
    const items = [];
    (appData.recurringBills || [])
        .filter(bill => bill.active !== false && ["BILL", "DEBT"].includes(String(bill.commitmentType || "").toUpperCase()))
        .forEach(bill => {
            if (!isBillDueInCycle(bill, next)) return;
            let amount;
            let estimate = false;
            const due = typeof getLinkedDebtDue === "function" ? getLinkedDebtDue(bill, next) : null;
            if (due) {
                amount = due.left;
                estimate = !!due.estimate;
            } else {
                const billed = typeof getBilledAmount === "function" ? getBilledAmount(bill, next) : null;
                amount = billed !== null
                    ? billed
                    : typeof getBillWatchInfo === "function"
                        ? getBillWatchInfo(bill).protect
                        : Number(bill.defaultAmount || 0);
                estimate = billed === null && String(bill.amountType || "").toLowerCase() === "variable";
            }
            if (amount > 0) {
                items.push({ name: bill.billName, amount, dueDate: getCycleDueDate(bill, next), estimate, kind: due ? "debt" : "bill" });
            }
        });
    getCycleCashNeeds(next).forEach(need => {
        items.push({ name: need.name, amount: need.amount, dueDate: getCycleDueDate(need.bill, next), estimate: false, kind: "cash" });
    });
    items.sort((a, b) => a.dueDate - b.dueDate);
    const total = Math.round(items.reduce((s, i) => s + i.amount, 0) * 100) / 100;
    const profile = typeof getSavedProfile === "function" ? getSavedProfile() : null;
    const takeHome = Number(profile && profile.takeHome) || 0;
    const paydaysPerMonth = (typeof getPaydayDays === "function" ? getPaydayDays() : [15]).length || 1;
    const pay = Math.round(takeHome / paydaysPerMonth * 100) / 100;
    if (!(takeHome > 0)) {
        return { skipped: false, needsTakeHome: true, payday: next.cycleStart, until: next.cycleEnd, items, total, pay: 0, shortfall: 0 };
    }
    return {
        skipped: false,
        needsTakeHome: false,
        payday: next.cycleStart,
        until: next.cycleEnd,
        items,
        total,
        pay,
        covered: total <= pay,
        shortfall: Math.round(Math.max(0, total - pay) * 100) / 100
    };
}

function getTier2Protection(commitments)
{
  const protectedCommitments =
      commitments.protectedBills +
      commitments.protectedDebt;
  
  return {
      tier: "TIER_2",
      name: "Liquidity Protection",
      requiredAmount:
          Math.round(
              protectedCommitments *
              CONFIG.protection.payCycle.bufferReserveRatio *
              100
          ) / 100
  };
}

// Goal money that must stay untouched (Emergency, Safety and
// Committed goals). It is only held back from available cash
// when the goal's money actually sits in that cash. Money kept
// in its own protected or non-cash account is already left out
// of available cash, so reserving it again would count it twice.
function isGoalMoneyInAvailableCash(goal) {

    const accountId =
        goal.goalAccountId;

    if (!accountId) {
        return true;
    }

    const account =
        (appData.accounts || [])
            .find(item => item.accountId === accountId);

    if (!account) {
        return true;
    }

    return (
        account.netWorthType === "Asset" &&
        isLiquidAccount(account) &&
        !account.protected
    );
}

function getTier3Protection(goals = []) {

    const protectedGoals =
        goals.filter(goal =>
            [
                "EMERGENCY",
                "SAFETY",
                "COMMITTED"
            ].includes(
                String(goal.protectionRole || "")
                    .toUpperCase()
            ) &&
            getGoalLifecycleState(goal) !== "ARCHIVED"
        );

    const requiredAmount =
        protectedGoals
            .filter(isGoalMoneyInAvailableCash)
            .reduce(
                (sum, goal) =>
                    sum + getGoalCurrent(goal),
                0
            );

    return {
        tier: "TIER_3",
        name: "Strategic Protection",
        requiredAmount,
        protectedGoalCount:
            protectedGoals.length
    };

}

function getProtectionRecommendation(
    state,
    protectionGap,
    availableCapital
) {

    switch(state) {

        case "NO_DATA":
            return {
                priority: "HIGH",
                action:
                    "Create your first account"
            };

        case "PROTECTION":
            return {
                priority: "CRITICAL",
                action:
                    `Increase protected reserves by ₱${protectionGap}`
            };

        case "OPTIMIZED":
            return {
                priority: "MEDIUM",
                action:
                    "Continue executing wealth plan"
            };

        case "ACTIVE":
            return {
                priority: "HIGH",
                action:
                    `Deploy ₱${availableCapital} toward highest priority goal`
            };

        default:
            return null;
    }
}
