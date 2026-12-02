// ==================== FILE: billWatch.js ====================
//
// Bill watch: keeps each bill's protected amount honest, using
// what you actually paid.
//
//   1. Smart amount. For a bill that changes (electricity, water)
//      Safe to Spend protects the higher of your 3-month average
//      and last month's payment, never less than the amount you
//      typed. A hot month never catches you short.
//   2. Change alerts. A changing bill more than 10% away from its
//      3-month average, or a fixed bill (rent, Netflix) whose
//      price changed at all.
//   3. One-tap fixes. Update to the new amount, use your average,
//      or keep yours. The choice is remembered on this device, and
//      the alert only comes back when a newer payment moves 10%
//      more than the one you answered.
//   4. Forgotten bills. The same payee paid once a month for 3
//      months in a row at about the same amount, that isn't a bill
//      yet: "Add it?"
//
// Display and protection only: nothing is saved to the Sheet
// unless you tap a fix, and then through the same
// updateRecurringBill / addRecurringBill the bill form uses, so
// no Code.gs change.

const BILL_WATCH = {
    changeLimit: 0.10,        // variable bills: alert past 10% vs average
    averageMonths: 3,         // months in the average
    historyDays: 120,         // payments older than this are ignored
    recentDays: 45,           // latest payment must be this fresh
    forgottenMonths: 3,       // months in a row for a forgotten bill
    forgottenSpread: 0.10,    // amounts within 10% of each other
    homeRows: 3               // rows on the Home card
};

// ---------- Small helpers ----------

function bwState() {
    const saved = typeof readUserSettingObject === "function"
        ? readUserSettingObject("billWatch", null)
        : null;
    return {
        choices: (saved && saved.choices) || {},
        dismissed: (saved && saved.dismissed) || {}
    };
}

function bwSaveState(state) {
    if (typeof writeUserSettingObject === "function") {
        writeUserSettingObject("billWatch", state);
    }
    bwCache = null;
}

function bwTime(tx) {
    if (typeof getActivityTime === "function") return getActivityTime(tx);
    const t = Date.parse(tx.Date || tx.date);
    return isFinite(t) ? t : 0;
}

function bwMonthKey(time) {
    const d = new Date(time);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function bwMonthLabel(key) {
    const [y, m] = key.split("-").map(Number);
    return new Date(y, m - 1, 1).toLocaleString("en-US", { month: "short" });
}

function bwMonthIndex(key) {
    const [y, m] = key.split("-").map(Number);
    return y * 12 + (m - 1);
}

function bwAmount(tx) {
    return Math.abs(Number(tx.Amount ?? tx.amount ?? 0)) || 0;
}

function bwIsSpend(tx) {
    const type = tx.budgetType || tx["Budget Type"];
    if (type !== "Expense" && type !== "Debt") return false;
    const position = String(tx.budgetPosition || tx["Budget Position"] || "");
    return !/balance adjustment/i.test(position);
}

function bwNorm(text) {
    return String(text || "")
        .toLowerCase()
        .replace(/[#*]?\s*\d{3,}\b/g, " ")     // reference numbers
        .replace(/[^a-z0-9ñ ]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function bwBillIdOf(tx) {
    return String(tx.recurringBillId || tx["Recurring Bill ID"] || "").trim();
}

function bwMatchesBill(tx, bill) {
    const id = bwBillIdOf(tx);
    if (id) return id === String(bill.billId).trim();
    const details = String(tx.Details || tx.details || "").trim().toLowerCase();
    return !!details && details === String(bill.billName || "").trim().toLowerCase();
}

function bwRound(n) {
    return Math.round(Number(n) || 0);
}

function bwPct(from, to) {
    return from > 0 ? (to - from) / from : 0;
}

// Cached per data load: Safe to Spend asks for every bill's
// amount several times while the screen draws.
let bwCache = null;

function bwCacheFor() {
    const tx = appData.transactions || [];
    const bills = appData.recurringBills || [];
    const day = new Date().toDateString();
    if (!bwCache || bwCache.tx !== tx || bwCache.bills !== bills ||
        bwCache.txCount !== tx.length || bwCache.day !== day) {
        bwCache = { tx, bills, txCount: tx.length, day, info: {}, forgotten: null };
    }
    return bwCache;
}

// ---------- 1 + 2: one bill ----------

// Payments for a bill, one total per month, newest first.
function getBillPaymentMonths(bill) {
    const since = Date.now() - BILL_WATCH.historyDays * 86400000;
    const byMonth = {};
    (appData.transactions || []).forEach(tx => {
        if (!bwIsSpend(tx) || !bwMatchesBill(tx, bill)) return;
        const time = bwTime(tx);
        if (!(time >= since) || time > Date.now() + 86400000) return;
        const key = bwMonthKey(time);
        const entry = byMonth[key] || (byMonth[key] = { key, amount: 0, time: 0 });
        entry.amount += bwAmount(tx);
        entry.time = Math.max(entry.time, time);
    });
    return Object.values(byMonth)
        .map(entry => ({ ...entry, amount: Math.round(entry.amount * 100) / 100, label: bwMonthLabel(entry.key) }))
        .sort((a, b) => b.time - a.time);
}

function getBillWatchInfo(bill) {
    if (!bill) return null;
    const cache = bwCacheFor();
    if (cache.info[bill.billId]) return cache.info[bill.billId];

    const typed = Number(bill.defaultAmount || 0);
    const months = getBillPaymentMonths(bill).slice(0, BILL_WATCH.averageMonths);
    const latest = months[0] || null;
    const fresh = !!latest && (Date.now() - latest.time) <= BILL_WATCH.recentDays * 86400000;
    const amounts = months.map(m => m.amount);
    const average = amounts.length >= 2
        ? Math.round(amounts.reduce((s, a) => s + a, 0) / amounts.length)
        : null;
    // A Fixed bill counts as changing only when its earlier months
    // already differed; one new amount is a price change.
    const earlier = amounts.slice(1);
    const varies = String(bill.amountType || "").toLowerCase() === "variable" ||
        (earlier.length >= 2 && Math.max(...earlier) - Math.min(...earlier) >= 1);
    const kind = varies ? "changes" : "fixed";

    // The alert, if any.
    let alert = null;
    if (fresh && kind === "changes" && average) {
        const change = bwPct(average, latest.amount);
        if (Math.abs(change) > BILL_WATCH.changeLimit) {
            alert = { type: "average", change, from: average, to: latest.amount };
        }
    } else if (fresh && kind === "fixed" && typed > 0 && Math.abs(latest.amount - typed) >= 1) {
        alert = { type: "price", change: bwPct(typed, latest.amount), from: typed, to: latest.amount };
    }

    // A remembered answer quiets it until a newer payment moves
    // 10% more than the one you answered.
    const choice = bwState().choices[bill.billId] || null;
    const answered = !!choice && !!latest && (
        choice.key === latest.key ||
        Math.abs(bwPct(Number(choice.ref) || 0, latest.amount)) <= BILL_WATCH.changeLimit
    );
    if (answered) alert = null;

    // What Safe to Spend protects.
    let protect = typed;
    let smartReason = "";
    if (fresh && !answered) {
        if (kind === "changes" && average) {
            const safe = Math.max(average, latest.amount);
            if (safe > typed) {
                protect = Math.ceil(safe);
                smartReason = safe === latest.amount ? "last month" : "your 3-month average";
            }
        } else if (kind === "fixed" && latest.amount > typed) {
            protect = Math.ceil(latest.amount);
            smartReason = "the new price";
        }
    }

    const info = {
        bill, typed, months, latest, average, kind, alert, choice: answered ? choice : null,
        protect, smart: protect > typed, extra: Math.max(0, protect - typed), smartReason
    };
    cache.info[bill.billId] = info;
    return info;
}

// What Safe to Spend sets aside for a bill (protectionEngine.js).
function getProtectedBillAmount(bill) {
    if (!bill) return 0;
    // A set-up debt holds what is left to pay on it (debts.js).
    if (typeof getLinkedDebtDue === "function") {
        const due = getLinkedDebtDue(bill);
        if (due) return due.left;
    }
    // The bill arrived: hold its real amount for that due date.
    const billed = getBilledAmount(bill);
    if (billed !== null) return billed;
    const info = getBillWatchInfo(bill);
    return info ? info.protect : Number(bill.defaultAmount || 0);
}

// The amount typed with "Bill arrived" for the due date in this
// pay cycle, or null (fix 5).
function getBilledAmount(bill, cycle) {
    if (!bill || bill.billedAmount === null || bill.billedAmount === undefined || bill.billedAmount === "") return null;
    const amount = Number(bill.billedAmount);
    if (!Number.isFinite(amount) || amount < 0) return null;
    const billedDue = String(bill.billedDueDate || "").slice(0, 10);
    if (!billedDue || typeof getCycleDueDate !== "function") return null;
    const due = getCycleDueDate(bill, cycle || getCurrentPayCycle());
    return typeof debtYmd === "function" && debtYmd(due) === billedDue ? amount : null;
}

// An unpaid bill that changes each month, due before payday, with
// no real amount yet: Safe to Spend is holding an estimate.
function isEstimateBill(bill) {
    if (!bill || getBilledAmount(bill) !== null) return false;
    if (typeof getDebtForBill === "function" && getDebtForBill(bill)) return false;
    // Cash needs and everyday spending are budgets you set, not
    // bills that arrive with a new amount.
    const kind = String(bill.commitmentType || "").toUpperCase();
    if (kind === "CASH_REQUIREMENT" || kind === "LIFESTYLE") return false;
    return String(bill.amountType || "").toLowerCase() === "variable";
}

function getBillWatchAlerts() {
    return (appData.recurringBills || [])
        .filter(bill => bill.active !== false)
        // Card and loan payments follow the debt, not a pattern.
        .filter(bill => !(typeof getDebtForBill === "function" && getDebtForBill(bill)))
        .map(getBillWatchInfo)
        .filter(info => info && info.alert)
        .sort((a, b) => Math.abs(b.alert.to - b.alert.from) - Math.abs(a.alert.to - a.alert.from));
}

// Headline for an alert: "Meralco is up 18%" / "Netflix price went up".
function describeBillAlert(info) {
    const name = info.bill.billName || "Bill";
    const pct = Math.round(Math.abs(info.alert.change) * 100);
    const up = info.alert.to > info.alert.from;
    if (info.alert.type === "average") {
        return {
            title: `${name} is ${up ? "up" : "down"} ${pct}%`,
            pct, up,
            text: `${formatCurrencyWhole(info.alert.to)} last month vs your 3-month average of ${formatCurrencyWhole(info.alert.from)}`
        };
    }
    return {
        title: `${name} price went ${up ? "up" : "down"}`,
        pct, up,
        text: `${formatCurrencyWhole(info.alert.from)} to ${formatCurrencyWhole(info.alert.to)}, ${up ? "up" : "down"} ${pct}%. Update the bill?`
    };
}

// The fixes offered for an alert, safest (highest) first marked.
function getBillFixOptions(info) {
    const opts = [];
    const latest = bwRound(info.latest.amount);
    opts.push({ mode: "update", amount: latest, label: `Update to ${formatCurrencyWhole(latest)}`,
        note: info.alert.type === "average" ? "Matches last month" : "The new price" });
    if (info.alert.type === "average" && info.average) {
        opts.push({ mode: "average", amount: bwRound(info.average), label: `Use my average (${formatCurrencyWhole(info.average)})`,
            note: "Smooths out an unusual month" });
    }
    opts.push({ mode: "keep", amount: bwRound(info.typed), label: `Keep ${formatCurrencyWhole(info.typed)}`,
        note: "We'll ask again only if it moves 10% more" });
    const seen = new Set();
    const unique = opts.filter(o => (o.mode === "keep" || !seen.has(o.amount)) && seen.add(o.amount));
    const top = Math.max(...unique.map(o => o.amount));
    const safest = unique.find(o => o.amount === top);
    if (safest) safest.safest = true;
    return unique;
}

// ---------- 4: forgotten bills ----------

function getForgottenBills() {
    const cache = bwCacheFor();
    if (cache.forgotten) return cache.forgotten;

    const bills = (appData.recurringBills || []);
    const billNames = bills.map(b => bwNorm(b.billName)).filter(Boolean);
    const dismissed = bwState().dismissed;
    const since = Date.now() - BILL_WATCH.historyDays * 86400000;
    const thisMonth = bwMonthIndex(bwMonthKey(Date.now()));
    const groups = {};

    (appData.transactions || []).forEach(tx => {
        if (!bwIsSpend(tx) || bwBillIdOf(tx)) return;
        // Money moved to your own card or loan account is a payment
        // between your accounts, not a bill to someone else.
        if (tx.transferToAccountId || tx["Transfer To Account ID"]) return;
        const time = bwTime(tx);
        if (!(time >= since)) return;
        const key = bwNorm(tx.Details || tx.details);
        if (key.length < 3) return;
        // Already a bill under a similar name ("PLDT" vs "PLDT Fibr").
        if (billNames.some(name => name === key || name.includes(key) || key.includes(name))) return;
        (groups[key] || (groups[key] = [])).push({ tx, time, amount: bwAmount(tx), month: bwMonthKey(time) });
    });

    const found = [];
    Object.entries(groups).forEach(([key, items]) => {
        if (dismissed[key]) return;
        const byMonth = {};
        items.forEach(item => (byMonth[item.month] || (byMonth[item.month] = [])).push(item));
        // One payment a month, for the last 3 months in a row,
        // ending this month or last month.
        const keys = Object.keys(byMonth).sort((a, b) => bwMonthIndex(b) - bwMonthIndex(a));
        const newest = keys[0];
        if (!newest || thisMonth - bwMonthIndex(newest) > 1) return;
        const run = [];
        for (let i = 0; i < BILL_WATCH.forgottenMonths; i++) {
            const want = bwMonthIndex(newest) - i;
            const k = keys.find(m => bwMonthIndex(m) === want);
            if (!k || byMonth[k].length !== 1) return;
            run.push(byMonth[k][0]);
        }
        const amounts = run.map(r => r.amount);
        const lo = Math.min(...amounts);
        const hi = Math.max(...amounts);
        if (!(lo > 0) || (hi - lo) / lo > BILL_WATCH.forgottenSpread) return;
        const latest = run[0];
        const days = run.map(r => new Date(r.time).getDate()).sort((a, b) => a - b);
        found.push({
            key,
            name: String(latest.tx.Details || latest.tx.details || "").trim(),
            amount: Math.round(latest.amount * 100) / 100,
            fixed: hi - lo < 1,
            dueDay: days[Math.floor(days.length / 2)],
            budgetType: latest.tx.budgetType || latest.tx["Budget Type"] || "Expense",
            budgetPosition: latest.tx.budgetPosition || latest.tx["Budget Position"] || "",
            accountId: latest.tx.accountId || latest.tx["Account ID"] || "",
            months: run.map(r => ({ key: r.month, label: bwMonthLabel(r.month), amount: r.amount, time: r.time }))
        });
    });

    cache.forgotten = found.sort((a, b) => b.amount - a.amount);
    return cache.forgotten;
}

// Everything to check, alerts first.
function getBillWatchItems() {
    const alerts = getBillWatchAlerts().map(info => ({ type: "alert", info }));
    const forgotten = getForgottenBills().map(item => ({ type: "forgotten", item }));
    return alerts.concat(forgotten);
}

// ---------- Rows (Home card and Plan) ----------

function billBadgeText(name) {
    const words = String(name || "").trim().split(/\s+/).filter(Boolean);
    const text = words.length > 1 ? words[0][0] + words[1][0] : (words[0] || "?").slice(0, 2);
    return escapeHtml(text.toUpperCase());
}

function renderBillWatchRow(entry) {
    if (entry.type === "alert") {
        const info = entry.info;
        const d = describeBillAlert(info);
        const title = info.alert.type === "average"
            ? `${escapeHtml(info.bill.billName)} is ${d.up ? "up" : "down"} <span class="bw-change">${d.pct}%</span>`
            : escapeHtml(d.title);
        return `<button type="button" class="bw-row" onclick="openBillWatchFix('${escapeHtml(info.bill.billId)}')">
            <span class="bw-badge">${billBadgeText(info.bill.billName)}<i class="bw-dot"></i></span>
            <span class="bw-row-text"><strong>${title}</strong><span>${escapeHtml(d.text)}</span></span>
            <span class="row-chevron">${icon("chevron-right")}</span>
        </button>`;
    }
    const item = entry.item;
    return `<button type="button" class="bw-row" onclick="openForgottenBill('${escapeHtml(item.key)}')">
        <span class="bw-badge bw-badge-new">${billBadgeText(item.name)}</span>
        <span class="bw-row-text"><strong>${escapeHtml(item.name)} isn't a bill yet</strong><span>You paid ${formatCurrencyWhole(item.amount)} ${item.months.length} months in a row. Add it?</span></span>
        <span class="row-chevron">${icon("chevron-right")}</span>
    </button>`;
}

function renderBillWatchCard() {
    const box = document.getElementById("billWatchCard");
    if (!box) return;
    const items = getBillWatchItems();
    if (!items.length) {
        box.innerHTML = "";
        return;
    }
    const protectsMore = (appData.recurringBills || []).some(bill => getBillWatchInfo(bill)?.smart);
    box.innerHTML = `<div class="card bw-card">
        <div class="bw-head">
            <h3 class="bw-title">${typeof tapLabel === "function" ? tapLabel("Bill watch", "billWatch") : "Bill watch"}</h3>
            <span class="bw-count">${items.length} to check</span>
        </div>
        <div class="bw-rows">${items.slice(0, BILL_WATCH.homeRows).map(renderBillWatchRow).join("")}</div>
        ${items.length > BILL_WATCH.homeRows ? `<button type="button" class="bw-more" onclick="showTab('plan')">See all ${items.length} on Plan</button>` : ""}
        ${protectsMore ? `<div class="bw-foot">${icon("shield-check")}<span>Safe to Spend already protects the higher amounts.</span></div>` : ""}
    </div>`;
}

// Plan: the same rows above the bill list.
function renderBillWatchPlanBlock() {
    const items = getBillWatchItems();
    if (!items.length) return "";
    return `<div class="bw-plan">
        <div class="bw-plan-head"><span>${icon("gauge")} Bill watch</span><span class="bw-count">${items.length} to check</span></div>
        <div class="bw-rows">${items.map(renderBillWatchRow).join("")}</div>
    </div>`;
}

// Plan bill card: the protected amount, with what you typed
// crossed out when Bill watch protects more.
function renderBillWatchAmount(bill) {
    // A set-up debt shows what its debt says (a statement, a
    // loan payment); a bill that arrived shows its real amount.
    if (typeof getDebtForBill === "function" && getDebtForBill(bill)) {
        const view = getDebtBillPlanView(bill);
        return formatCurrencyWhole(view ? view.amount : getDebtMonthlyAmount(bill));
    }
    const billed = getBilledAmount(bill);
    if (billed !== null) return formatCurrencyWhole(billed);
    const info = getBillWatchInfo(bill);
    if (!info || !info.smart) return formatCurrency(bill.defaultAmount);
    return `<s class="bw-typed">${formatCurrencyWhole(info.typed)}</s> ${formatCurrencyWhole(info.protect)}`;
}

function renderBillWatchTag(bill) {
    const info = getBillWatchInfo(bill);
    if (!info) return "";
    if (info.alert) {
        const d = describeBillAlert(info);
        return `<span class="bw-tag bw-tag-alert">${icon(d.up ? "trending-up" : "trending-down")} ${d.up ? "Up" : "Down"} ${d.pct}%</span>`;
    }
    if (info.smart) return `<span class="bw-tag">${icon("gauge")} Smart</span>`;
    if (info.choice && info.choice.mode === "keep") return `<span class="bw-tag">${icon("pin")} Kept</span>`;
    return "";
}

// ---------- 3: the fix sheet ----------

let bwSelectedMode = null;

function renderBillChart(info) {
    const bars = [{ label: "Your bill", amount: info.typed, typed: true }]
        .concat(info.months.slice().reverse().map((m, i, list) => ({ label: m.label, amount: m.amount, now: i === list.length - 1 })));
    const top = Math.max(...bars.map(b => b.amount), info.average || 0) || 1;
    const h = a => Math.max(6, Math.round((a / top) * 96));
    const avg = info.alert.type === "average" && info.average
        ? `<i class="bw-avg" style="bottom:${h(info.average)}px"></i>` : "";
    return `<div class="bw-chart" aria-hidden="true">
            ${bars.map(b => `<span class="bw-bar${b.typed ? " is-typed" : ""}${b.now ? " is-now" : ""}" style="height:${h(b.amount)}px"></span>`).join("")}
            ${avg}
        </div>
        <div class="bw-chart-labels">${bars.map(b => `<span>${escapeHtml(b.label)}<b>${formatCurrencyWhole(b.amount)}</b></span>`).join("")}</div>
        ${avg ? `<div class="bw-legend"><i></i>Your ${info.months.length}-month average, ${formatCurrencyWhole(info.average)}</div>` : ""}`;
}

function openBillWatchFix(billId) {
    const bill = (appData.recurringBills || []).find(b => b.billId === billId);
    const info = bill && getBillWatchInfo(bill);
    if (!info || !info.alert) return;
    const d = describeBillAlert(info);
    const options = getBillFixOptions(info);
    bwSelectedMode = (options.find(o => o.safest) || options[0]).mode;
    const lead = info.alert.type === "average"
        ? `Last month was <b>${formatCurrencyWhole(info.latest.amount)}</b>, <span class="bw-change">${d.pct}% ${d.up ? "above" : "below"}</span> your ${info.months.length}-month average of ${formatCurrencyWhole(info.average)}. Your bill is set to ${formatCurrencyWhole(info.typed)}.`
        : `You paid <b>${formatCurrencyWhole(info.latest.amount)}</b> last time, <span class="bw-change">${d.up ? "up" : "down"} ${d.pct}%</span> from the ${formatCurrencyWhole(info.typed)} on your bill.`;
    const name = info.bill.billName || "Bill";
    openDetailSheet(info.alert.type === "average" ? `${name} went ${d.up ? "up" : "down"}` : `${name} changed price`, `
        <div class="bw-sheet" id="bwFixSheet">
            <p class="bw-lead">${lead}</p>
            ${renderBillChart(info)}
            <div class="bw-options" role="radiogroup" aria-label="What to do">
                ${options.map(o => `<button type="button" role="radio" class="bw-option${o.mode === bwSelectedMode ? " is-selected" : ""}" data-mode="${o.mode}" aria-checked="${o.mode === bwSelectedMode}" onclick="selectBillFix('${o.mode}')">
                    <span class="bw-radio"></span>
                    <span class="bw-option-text"><strong>${o.label}</strong><span>${o.note}</span></span>
                    ${o.safest ? `<span class="bw-safest">Safest</span>` : ""}
                </button>`).join("")}
            </div>
            <button type="button" class="btn-primary bw-save" id="bwFixSave" onclick="saveBillFix('${escapeHtml(billId)}')">Save</button>
            <p class="bw-note">We remember your choice, so this won't keep coming back.</p>
        </div>`);
}

function selectBillFix(mode) {
    bwSelectedMode = mode;
    document.querySelectorAll("#bwFixSheet .bw-option").forEach(button => {
        const on = button.dataset.mode === mode;
        button.classList.toggle("is-selected", on);
        button.setAttribute("aria-checked", String(on));
    });
}

async function saveBillFix(billId, mode = bwSelectedMode) {
    const bill = (appData.recurringBills || []).find(b => b.billId === billId);
    const info = bill && getBillWatchInfo(bill);
    if (!info || !info.alert) return;
    const option = getBillFixOptions(info).find(o => o.mode === mode);
    if (!option) return;

    if (option.amount !== bwRound(info.typed)) {
        const params = {
            mode: appMode,
            billId: bill.billId,
            billName: bill.billName,
            commitmentType: bill.commitmentType,
            budgetType: bill.budgetType,
            budgetPosition: bill.budgetPosition,
            amountType: bill.amountType,
            amount: option.amount,
            dueDay: bill.dueDay,
            account: bill.accountId || bill.account
        };
        const outcome = await runVisibleSave({
            button: document.getElementById("bwFixSave"),
            key: "billWatchFix",
            save: () => apiSave("updateRecurringBill", params)
        });
        if (!outcome.ok) return;
        bill.defaultAmount = option.amount;
    }

    const state = bwState();
    state.choices[bill.billId] = {
        mode: option.mode,
        amount: option.amount,
        key: info.latest.key,
        ref: info.latest.amount,
        at: new Date().toISOString()
    };
    bwSaveState(state);
    closeDetailSheet();
    showStatus(option.mode === "keep"
        ? `Kept ${bill.billName} at ${formatCurrencyWhole(option.amount)}`
        : `${bill.billName} updated to ${formatCurrencyWhole(option.amount)}`, "success");
    refreshBillWatchViews();
    if (option.mode !== "keep" && typeof refreshAfterSave === "function") refreshAfterSave();
}

// ---------- 4: add a forgotten bill ----------

let bwForgottenFixed = true;

function openForgottenBill(key) {
    const item = getForgottenBills().find(f => f.key === key);
    if (!item) return;
    bwForgottenFixed = item.fixed;
    openDetailSheet(`Add ${item.name} as a bill?`, `
        <div class="bw-sheet" id="bwAddSheet">
            <p class="bw-lead">You paid ${escapeHtml(item.name)} ${item.months.length} months in a row, but it isn't a bill yet, so Safe to Spend isn't protecting it.</p>
            <div class="bw-months">
                ${item.months.slice().reverse().map(m => `<div><span>${escapeHtml(m.label)}</span><b>${formatCurrencyWhole(m.amount)}</b><small>${escapeHtml(formatShortDate(new Date(m.time)))}</small></div>`).join("")}
            </div>
            <div class="form-group">
                <label for="bwAddAmount">Amount</label>
                <input id="bwAddAmount" type="text" inputmode="decimal" data-money value="${item.amount}">
            </div>
            <div class="form-group">
                <label for="bwAddDay">Due every month on day</label>
                <input id="bwAddDay" type="number" inputmode="numeric" min="1" max="31" value="${item.dueDay}">
            </div>
            <div class="form-group">
                <label>Amount type</label>
                <div class="segmented segmented-fill bw-seg" role="radiogroup">
                    <button type="button" class="${item.fixed ? "on" : ""}" data-fixed="1" onclick="setForgottenFixed(true)">Same each month</button>
                    <button type="button" class="${item.fixed ? "" : "on"}" data-fixed="0" onclick="setForgottenFixed(false)">Changes</button>
                </div>
            </div>
            <button type="button" class="btn-primary bw-save" id="bwAddSave" onclick="addForgottenBill('${escapeHtml(key)}')">Add bill</button>
            <button type="button" class="bw-dismiss" onclick="dismissForgottenBill('${escapeHtml(key)}')">Not a bill</button>
        </div>`);
    if (typeof upgradeMoneyFields === "function") upgradeMoneyFields(document.getElementById("bwAddSheet"));
}

function setForgottenFixed(fixed) {
    bwForgottenFixed = fixed;
    document.querySelectorAll("#bwAddSheet .bw-seg button").forEach(button => {
        button.classList.toggle("on", (button.dataset.fixed === "1") === fixed);
    });
}

async function addForgottenBill(key) {
    const item = getForgottenBills().find(f => f.key === key);
    if (!item) return;
    const amountInput = document.getElementById("bwAddAmount");
    const dayInput = document.getElementById("bwAddDay");
    const amount = Number(String(amountInput?.value || "").replace(/[^\d.]/g, ""));
    const day = Number(dayInput?.value);
    if (typeof checkFields === "function") {
        const ok = checkFields([
            { field: "bwAddAmount", ok: amount > 0, message: "Enter an amount above zero." },
            { field: "bwAddDay", ok: Number.isInteger(day) && day >= 1 && day <= 31, message: "Enter a day of the month from 1 to 31." }
        ], "detailSheet");
        if (!ok) return;
    } else if (!(amount > 0) || !(day >= 1 && day <= 31)) {
        return;
    }
    const params = {
        mode: appMode,
        billName: item.name,
        commitmentType: "BILL",
        budgetType: item.budgetType === "Debt" ? "Debt" : "Expense",
        budgetPosition: item.budgetPosition,
        amountType: bwForgottenFixed ? "Fixed" : "Variable",
        amount,
        dueDay: day,
        account: item.accountId
    };
    const outcome = await runVisibleSave({
        button: document.getElementById("bwAddSave"),
        key: "billWatchAdd",
        save: () => apiSave("addRecurringBill", params)
    });
    if (!outcome.ok) return;
    closeDetailSheet();
    showStatus(`${item.name} added to your bills`, "success");
    if (typeof refreshAfterSave === "function") refreshAfterSave();
}

function dismissForgottenBill(key) {
    const state = bwState();
    state.dismissed[key] = new Date().toISOString();
    bwSaveState(state);
    closeDetailSheet();
    showStatus("Got it. We won't suggest it again.", "success");
    refreshBillWatchViews();
}

function refreshBillWatchViews() {
    bwCache = null;
    renderBillWatchCard();
    if (typeof loadRecurringBills === "function") loadRecurringBills();
    // Safe to Spend and the advice change with the protected
    // amounts, so the whole screen redraws from the same data.
    if (typeof refreshUI === "function") {
        Promise.resolve(refreshUI()).catch(error => console.error(error));
    }
}

// ---------- 5: Safe to Spend breakdown ----------

function getSafeToSpendBreakdown() {
    const status = getUnifiedProtectionStatus(appData.accounts, appData.recurringBills, appData.goals, []);
    const bills = getOutstandingCycleBills().map(bill => {
        const debt = typeof getLinkedDebtDue === "function" ? getLinkedDebtDue(bill) : null;
        if (debt) {
            return { name: bill.billName, amount: debt.left, extra: 0, choice: null, debt, estimate: !!debt.estimate };
        }
        const info = getBillWatchInfo(bill);
        const billed = getBilledAmount(bill);
        return {
            name: bill.billName,
            amount: billed !== null ? billed : info.protect,
            extra: billed !== null ? 0 : info.extra,
            choice: info.choice,
            billed: billed !== null,
            estimate: isEstimateBill(bill)
        };
    }).sort((a, b) => b.amount - a.amount);
    const safe = getSafeToSpend();
    // Card statements due after payday: shown, not held today
    // (the next-payday check covers them).
    const cardsLater = (typeof getLiabilityAccounts === "function" ? getLiabilityAccounts() : [])
        .filter(a => isDebtSetUp(a) && getDebtKind(a) === DEBT_KIND.CARD)
        .map(a => {
            const after = getCardStatements(a, 0, 2).find(st => st.dueDate > getCurrentPayCycle().cycleEnd && st.left > 0);
            return after ? { name: a.accountName, statement: after } : null;
        })
        .filter(Boolean);
    return {
        cash: Number(status.totalCash || 0),
        bills,
        billsTotal: Number(status.tier1.totalDue || 0),
        coveredBySetAside: Number(status.tier1.coveredBySetAside || 0),
        billsHeld: Math.max(0, Number(status.tier1.requiredAmount || 0) - Number(status.tier1.cashNeedsHeld || 0)),
        cashNeeds: typeof getCycleCashNeeds === "function" ? getCycleCashNeeds(getCurrentPayCycle(), { includeOff: true }) : [],
        cashNeedsHeld: Number(status.tier1.cashNeedsHeld || 0),
        buffer: Number(status.tier2.requiredAmount || 0),
        goals: Number(status.tier3.requiredAmount || 0),
        nextPay: status.nextPayday || null,
        nextPayShortfall: Number(status.nextPayShortfall || 0),
        cardsLater,
        extra: bills.reduce((s, b) => s + b.extra, 0),
        safe: Number(safe.safeToSpend || 0)
    };
}

function openSafeToSpendBreakdown() {
    const b = getSafeToSpendBreakdown();
    const minus = n => (Number(n) > 0 ? `−${formatCurrencyWhole(n)}` : formatCurrencyWhole(0));
    const billRows = b.bills.map(bill => `<div class="bw-subrow"><span>${escapeHtml(bill.name)}${bill.extra > 0 ? ` <em>+${formatCurrencyWhole(bill.extra)}</em>` : ""}${bill.estimate ? " <em>estimate</em>" : ""}${bill.debt && bill.debt.overdue ? " <em>overdue</em>" : ""}</span><span>${formatCurrencyWhole(bill.amount)}</span></div>`).join("");
    const needRows = b.cashNeeds.map(need => {
        const status = need.skipped ? "skipped" : need.left <= 0 ? "paid" : formatCurrencyWhole(need.left);
        const tag = need.skipped
            ? ` <span class="bw-need-pill">Skipped until ${formatShortDate(getCurrentPayCycle().nextPayday)}</span>`
            : need.spent > 0 ? ` <em>${formatCurrencyWhole(need.spent)} spent</em>` : "";
        return `<button type="button" class="bw-need-row${need.skipped ? " is-skipped" : ""}" onclick="openCashNeed('${escapeHtml(need.billId)}')">
            <span class="bw-need-name">${escapeHtml(need.name)}${tag}</span>
            <span class="bw-need-value">${status}</span>
            <span class="tap-chev">${icon("chevron-right")}</span>
        </button>`;
    }).join("");
    const later = b.cardsLater.map(c => `<div class="bw-why"><b>On ${escapeHtml(c.name)}, due after payday: ${formatCurrencyWhole(c.statement.left)}.</b> ${formatShortDate(c.statement.closeDate)} statement${c.statement.closed ? "" : " so far"}, due ${formatShortDate(c.statement.dueDate)}. Not taken from today's money; your next pay covers it.</div>`).join("");
    const np = b.nextPay;
    openDetailSheet(`How we got ${formatCurrencyWhole(b.safe)}`, `
        <div class="bw-sheet bw-breakdown">
            <div class="bw-kv"><span>Everyday cash</span><b>${formatCurrencyWhole(b.cash)}</b></div>
            <div class="bw-kv"><span>Bills and debts until payday</span><b>${minus(b.billsHeld)}</b></div>
            ${billRows}
            ${b.coveredBySetAside > 0 ? `<div class="bw-subrow"><span>Already in set-aside accounts</span><span>${minus(b.coveredBySetAside)}</span></div>` : ""}
            ${b.cashNeeds.length ? `<div class="bw-kv"><span>Cash needs until payday</span><b>${minus(b.cashNeedsHeld)}</b></div>${needRows}<p class="bw-need-note">What you log in Activity since ${formatShortDate(getCurrentPayCycle().cycleStart)} comes off each one. Tap one to choose its categories or skip it until payday.</p>` : ""}
            <div class="bw-kv"><span>Small buffer</span><b>${minus(b.buffer)}</b></div>
            ${b.goals > 0 ? `<div class="bw-kv"><span>Protected goal money</span><b>${minus(b.goals)}</b></div>` : ""}
            ${b.nextPayShortfall > 0 ? `<div class="bw-kv"><span>Gap in your next pay</span><b>${minus(b.nextPayShortfall)}</b></div>` : ""}
            <div class="bw-kv bw-total"><span>Safe to spend</span><b>${formatCurrencyWhole(b.safe)}</b></div>
            ${later}
            ${np && !np.skipped ? `<button type="button" class="bw-next-pay" onclick="openNextPayCheck()"><span>Your ${formatShortDate(np.payday)} pay needs about <b>${formatCurrencyWhole(np.total)}</b>${np.needsTakeHome ? "" : np.shortfall > 0 ? `, ${formatCurrencyWhole(np.shortfall)} more than it brings` : ", and covers it"}</span><span class="tap-chev">${icon("chevron-right")}</span></button>` : ""}
            ${b.extra > 0
                ? `<div class="bw-why"><b>Bill watch added ${formatCurrencyWhole(b.extra)}.</b> Some bills cost more than the amount you set, so we protect what you actually pay. For bills that change, that's the higher of your 3-month average and last month.</div>`
                : `<div class="bw-why">Every bill is protected at the amount you set. Bill watch adds more only when what you actually pay runs higher.</div>`}
        </div>`);
}

// ---------- one cash need: categories and skip ----------

function getCashNeedView(billId) {
    const cycle = getCurrentPayCycle();
    const need = getCycleCashNeeds(cycle, { includeOff: true }).find(n => String(n.billId) === String(billId));
    if (need) return { need, cycle };
    const bill = (appData.recurringBills || []).find(b => String(b.billId) === String(billId));
    if (!bill) return null;
    // Not due this pay period: still lets you pick its categories.
    const spent = getCashNeedSpent(bill, cycle);
    return { need: { bill, billId: bill.billId, name: bill.billName, amount: Number(bill.defaultAmount || 0), spent, held: true, skipped: false, left: 0, notDue: true }, cycle };
}

// Expense categories to choose from: the ones already counting
// first, then the rest A to Z.
function getCashNeedCategoryChoices(bill) {
    const own = String(bill.budgetPosition || "").trim();
    const picked = getCashNeedCategories(bill);
    const names = (appData.categories || [])
        .filter(c => String(c.budgetType || "Expense") === "Expense")
        .map(c => String(c.categoryName || "").trim())
        .filter(Boolean);
    const all = [...new Set([own, ...picked, ...names].filter(Boolean))];
    const on = name => name === own || picked.includes(name);
    return all
        .map(name => ({ name, on: on(name), own: name === own }))
        .sort((a, b) => (b.on - a.on) || (b.own - a.own) || a.name.localeCompare(b.name));
}

// Sheets showing every category (after "More categories").
const cashNeedAllCategories = new Set();
const CASH_NEED_FIRST_CHOICES = 8;

function showAllCashNeedCategories(billId) {
    cashNeedAllCategories.add(String(billId));
    const body = document.getElementById("detailSheetBody");
    if (body) body.innerHTML = renderCashNeedBody(billId);
}

function renderCashNeedBody(billId) {
    const view = getCashNeedView(billId);
    if (!view) return "";
    const { need, cycle } = view;
    const bill = need.bill;
    const id = escapeHtml(String(billId));
    const payday = formatShortDate(cycle.nextPayday);
    const choices = getCashNeedCategoryChoices(bill);
    const onCount = choices.filter(c => c.on).length;
    const showAll = cashNeedAllCategories.has(String(billId)) || choices.length <= onCount + CASH_NEED_FIRST_CHOICES;
    const shown = showAll ? choices : choices.slice(0, onCount + CASH_NEED_FIRST_CHOICES);
    const hidden = choices.length - shown.length;
    const chips = shown.map(c => c.own
        ? `<span class="cn-chip on is-own" title="Its own category always counts">${icon("check", "ico-sm")}${escapeHtml(c.name)}</span>`
        : `<button type="button" class="cn-chip${c.on ? " on" : ""}" aria-pressed="${c.on}" onclick="toggleCashNeedCategory('${id}', this.dataset.name)" data-name="${escapeHtml(c.name)}">${c.on ? icon("check", "ico-sm") : ""}${escapeHtml(c.name)}</button>`
    ).join("") + (hidden > 0
        ? `<button type="button" class="cn-chip cn-more" onclick="showAllCashNeedCategories('${id}')">${icon("plus", "ico-sm")}${hidden} more</button>`
        : "");
    const held = need.notDue
        ? "Not due this pay period"
        : need.skipped ? `Skipped until ${payday}` : need.left <= 0 ? "Paid" : formatCurrencyWhole(need.left);
    const action = need.notDue
        ? ""
        : need.skipped
            ? `<button type="button" class="btn-secondary cn-skip" onclick="skipCashNeed('${id}', false)">Hold it again</button>`
            : `<button type="button" class="btn-secondary cn-skip" onclick="skipCashNeed('${id}', true)">Skip until ${payday}</button>`;
    return `<div class="bw-sheet cn-sheet">
        <p class="cn-meta">${formatCurrencyWhole(need.amount)} each pay period · due on the ${escapeHtml(formatDueDay(bill.dueDay).replace(/^Due on the /i, ""))}</p>
        <div class="bw-kv"><span>Spent since ${formatShortDate(cycle.cycleStart)}</span><b>${formatCurrencyWhole(need.spent)}</b></div>
        <div class="bw-kv"><span>Still held</span><b>${held}</b></div>
        <div class="cn-label">Counts spending in</div>
        <div class="cn-chips">${chips || `<span class="cn-empty">No categories yet. Add some in Manage Categories.</span>`}</div>
        <p class="cn-help">Activity filed under these categories, or named "${escapeHtml(need.name)}", comes off what's held.</p>
        ${action ? `<div class="cn-label">This pay period</div>${action}` : ""}
        ${need.skipped || need.notDue ? "" : `<p class="cn-help">Skipping stops holding it until ${payday}. It's held again from then on, and your ${payday} pay still plans for it.</p>`}
        <button type="button" class="btn-primary cn-done" onclick="openSafeToSpendBreakdown()">Done</button>
    </div>`;
}

function openCashNeed(billId) {
    const view = getCashNeedView(billId);
    if (!view) return;
    openDetailSheet(view.need.name, renderCashNeedBody(billId));
}

// Redraw the app's numbers, then the sheet in place (no jump).
function redrawCashNeed(billId) {
    const draw = () => {
        const body = document.getElementById("detailSheetBody");
        if (body && body.querySelector(".cn-sheet")) body.innerHTML = renderCashNeedBody(billId);
    };
    if (typeof clearEngineMemo === "function") clearEngineMemo();
    if (typeof refreshUI === "function") {
        return Promise.resolve(refreshUI()).then(draw).catch(error => console.error(error));
    }
    draw();
    return Promise.resolve();
}

function toggleCashNeedCategory(billId, name) {
    const bill = (appData.recurringBills || []).find(b => String(b.billId) === String(billId));
    if (!bill || !name) return;
    const list = getCashNeedCategories(bill);
    setCashNeedCategories(bill.billId, list.includes(name) ? list.filter(c => c !== name) : [...list, name]);
    return redrawCashNeed(billId);
}

function skipCashNeed(billId, skipped) {
    setCashNeedSkipped(billId, skipped);
    if (typeof showStatus === "function") {
        const payday = formatShortDate(getCurrentPayCycle().nextPayday);
        showStatus(skipped ? `Skipped until ${payday}` : "Held again");
    }
    return redrawCashNeed(billId);
}
