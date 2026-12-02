console.log("UTILS FILE LOADED");

const ASSET_CLASSES = {
  CASH_EQUIVALENT: "Cash & Cash Equivalents",
  INVESTMENTS: "Investments",
  RETIREMENT: "Retirement",
  REAL_ESTATE: "Real Estate",
  DEBT: "Liabilities & Debt"
};

const ACCOUNT_TYPES = {
    CASH: {
        name: "Cash",
        netWorthType: "Asset"
    },
    CHECKING: {
        name: "Checking",
        netWorthType: "Asset"
    },
    SAVINGS: {
        name: "Savings",
        netWorthType: "Asset"
    },
    INVESTMENT: {
        name: "Investment",
        netWorthType: "Asset"
    },
    PROPERTY: {
        name: "Property",
        netWorthType: "Asset"
    },
    VEHICLE: {
        name: "Vehicle",
        netWorthType: "Asset"
    },
    CREDIT_CARD: {
        name: "Credit Card",
        netWorthType: "Liability"
    },
    HOUSING_LOAN: {
        name: "Housing Loan",
        netWorthType: "Liability"
    },
    CAR_LOAN: {
        name: "Car Loan",
        netWorthType: "Liability"
    },
    PERSONAL_LOAN: {
        name: "Personal Loan",
        netWorthType: "Liability"
    },
    STUDENT_LOAN: {
        name: "Student Loan",
        netWorthType: "Liability"
    },
    OTHER_DEBT: {
        name: "Other Debt",
        netWorthType: "Liability"
    }
};


// Universal Philippine Peso Currency Formatter
const formatCurrency = (amount) => {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(amount || 0);
};

// Whole pesos for small summary tiles (₱209,488).
const formatCurrencyWhole = (amount) => {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  }).format(Math.round(amount || 0));
};

// Short dates used across the app ("Dec 15"), so a date reads
// the same on every card.
function formatShortDate(date) {
  if (!(date instanceof Date) || isNaN(date)) return "";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

// "Due today", "Due tomorrow", "Due in 5 days": one wording for
// every bill list.
function formatDueIn(days) {
  const n = Math.round(Number(days) || 0);
  if (n <= 0) return "Due today";
  if (n === 1) return "Due tomorrow";
  return `Due in ${n} days`;
}

// "Overdue · was due Nov 25" for a bill whose date in this pay
// cycle has passed unpaid; otherwise formatDueIn for the next one.
function formatBillDue(dueDate, today = new Date()) {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (dueDate < start) return `Overdue · was due ${formatShortDate(dueDate)}`;
  return formatDueIn(Math.ceil((dueDate - start) / 86400000));
}

// "Due on the 20th" for a bill's day of the month.
function formatDueDay(day) {
  const n = Number(day) || 0;
  const tens = n % 100;
  const suffix =
    tens >= 11 && tens <= 13 ? "th"
    : n % 10 === 1 ? "st"
    : n % 10 === 2 ? "nd"
    : n % 10 === 3 ? "rd"
    : "th";
  return `Due on the ${n}${suffix}`;
}

// Fold-out sections (<details>) that stay open across redraws.
// Cards redraw often (plan ticks, status changes), so each fold
// remembers whether the person opened it.
const openFolds = new Set();

function rememberFold(id, isOpen) {
  if (isOpen) {
    openFolds.add(id);
  } else {
    openFolds.delete(id);
  }
}

function renderFold(id, summary, body, className = "fold") {
  return `<details class="${className}" ${openFolds.has(id) ? "open" : ""}
      ontoggle="rememberFold('${id}', this.open)">
    <summary>${summary}</summary>
    <div class="fold-body">${body}</div>
  </details>`;
}

// One empty state for every list: icon, a short title, what to do
// next and, when there is one, the button that does it.
function renderEmptyState({ iconName = "inbox", title, text = "", actionLabel = "", actionTarget = "" }) {
    const action = actionLabel && actionTarget
        ? `<button class="btn-secondary" onclick="document.getElementById('${actionTarget}')?.click()">${icon("plus")} ${escapeHtml(actionLabel)}</button>`
        : "";
    return `<div class="empty-state">
        <div class="empty-state-icon">${icon(iconName)}</div>
        <div class="empty-state-title">${escapeHtml(title)}</div>
        ${text ? `<div class="empty-state-text">${escapeHtml(text)}</div>` : ""}
        ${action}
    </div>`;
}

// The "not financial advice" notice, in plain words. The short
// line goes where advice is given (Ask the advisor, the footer,
// the plan at the end of setup), with "About the advice" opening
// the full text and the points below (trust.js). Profile &
// Settings > Help opens the same.
const ADVICE_NOTICE_SHORT =
    "General guidance from your own numbers, not financial advice.";
const ADVICE_NOTICE_FULL =
    "Wealth Planner's advisor works from the numbers you enter and simple, published rules. "
    + "It's general guidance to help you decide, not professional financial, investment, tax or legal advice. "
    + "The decision, and the result, are always yours.";
const ADVICE_NOTICE_POINTS = [
    ["calculator", "It only knows what you enter.", " Missing accounts, bills or income change the answer, so keep your numbers up to date."],
    ["users", "It isn't a licensed adviser.", " It doesn't know your whole situation, your health, your family or the tax rules that apply to you."],
    ["trending-up", "Returns are estimates.", " Interest, growth and \"you could have\" figures use assumed rates. Real results can be lower, and investments can lose money."],
    ["shield-check", "Ask a professional for big decisions.", " Before investing a large amount, borrowing, buying insurance or making a tax choice, check with a licensed professional where you live."],
    ["shield", "We don't sell products.", " The advisor isn't paid to suggest any bank, fund or insurer."]
];

function showStatus(message, type = "success") {
    const status = document.getElementById("globalStatus");
    if (!status) return;
    // A toast with an action (Undo) is laid out like a snackbar:
    // message on the left, the action on the right.
    const hasAction = /class="status-action"/.test(message);
    status.className = `status-banner ${type}${hasAction ? " has-action" : ""}`;
    status.innerHTML = hasAction
        ? message.replace(/^([\s\S]*?)(<button[\s\S]*)$/, '<span class="status-text">$1</span>$2')
        : message;
    status.style.display = hasAction ? "flex" : "block";
    clearTimeout(status.timeoutId);
    status.timeoutId = setTimeout(() => {
        status.classList.add("hide");
        setTimeout(() => {
            status.style.display = "none";
            status.classList.remove("hide");
        }, 300);
    }, 4000);
}

function showConfirmDialog(title, message) {
    return new Promise(resolve => {
        const modal = document.getElementById("confirmModal");
        const titleElement = document.getElementById("confirmTitle");
        const messageElement = document.getElementById("confirmMessage");
        const okButton = document.getElementById("confirmOk");
        const cancelButton = document.getElementById("confirmCancel");
        if (!modal) {
            resolve(confirm(`${title}\n\n${message}`));
            return;
        }
        titleElement.textContent = title;
        messageElement.textContent = message;
        modal.classList.add("show");
        okButton.onclick = () => {
            modal.classList.remove("show");
            resolve(true);
        };
        cancelButton.onclick = () => {
            modal.classList.remove("show");
            resolve(false);
        };
    });
}

// Show reusable input dialog
function showInputDialog(title, message, value = "", type = "number") {
  return new Promise(resolve => {
    const modal = document.getElementById("inputModal");
    const titleEl = document.getElementById("inputTitle");
    const messageEl = document.getElementById("inputMessage");
    const inputEl = document.getElementById("inputValue");
    const saveBtn = document.getElementById("inputSave");
    const cancelBtn = document.getElementById("inputCancel");

    titleEl.textContent = title;
    messageEl.textContent = message;
    inputEl.type = type;
    inputEl.value = value;

    modal.classList.add("show");
    if (typeof clearFieldError === "function") clearFieldError(inputEl);

    // Nothing typed (or not a number where one is asked for) shows
    // a message under the box instead of saving (formCheck.js).
    saveBtn.onclick = () => {
      const text = String(inputEl.value || "").trim();
      const bad = !text ? "Type something first." :
        type === "number" && !Number.isFinite(Number(text)) ? "Type numbers only." : "";
      if (bad && typeof showFieldError === "function") {
        showFieldError(inputEl, bad);
        inputEl.focus();
        return;
      }
      modal.classList.remove("show");
      resolve(inputEl.value);
    };
    inputEl.onkeydown = event => {
      if (event.key === "Enter") { event.preventDefault(); saveBtn.click(); }
    };

    cancelBtn.onclick = () => {
      modal.classList.remove("show");
      resolve(null);
    };

    inputEl.focus();
    inputEl.select();
  });
}


function parseTransactionDate(rawDate) {
    const date = new Date(rawDate);

    if (isNaN(date.getTime())) {
        return null;
    }

    // Local calendar date, the same way the month views read
    // dates. Google Sheets sends a date as local midnight written
    // in UTC (in Manila, 15 Nov arrives as 14 Nov 16:00 UTC), so
    // reading the UTC day showed the day before and moved the
    // transaction back a day each time it was edited.
    return {
        year: date.getFullYear(),
        monthIndex: date.getMonth(),
        day: date.getDate()
    };
}

function formatTransactionDate(rawDate) {

    const date = new Date(rawDate);

    if (isNaN(date.getTime())) {
        return "";
    }

    return date.toLocaleDateString(
        "en-PH",
        {
            weekday: "short",
            month: "short",
            day: "numeric"
        }
    );
}


/**
 * Helper: Resolve current mode
 */
function getCurrentMode() {
    if (typeof CURRENT_MODE !== "undefined") return CURRENT_MODE;
    if (typeof appMode !== "undefined") return appMode;
    if (typeof appData !== "undefined" && appData.mode) return appData.mode;
    return "TEST";
}

/**
 * Helper: HTML Sanitizer
 */
function escapeHtml(str) {
    if (!str) return "";
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

// ---------- Detail sheet ----------
// One account, bill or activity shown as label and value rows
// (small caps label left, value right, hairlines between), the
// way a private bank shows an account. Opened instead of a ⋮ menu.

function renderDetailRows(rows) {
    return `<dl class="detail-rows">
        ${rows.filter(Boolean).map(row => `
            <div class="detail-row">
                <dt>${escapeHtml(row.label)}</dt>
                <dd class="${row.tone ? `tone-${row.tone}` : ""}">
                    ${row.html !== undefined ? row.html : escapeHtml(row.value)}
                    ${row.note ? `<small>${escapeHtml(row.note)}</small>` : ""}
                </dd>
            </div>`).join("")}
    </dl>`;
}

function openDetailSheet(title, bodyHtml) {
    const sheet = document.getElementById("detailSheet");
    const titleEl = document.getElementById("detailSheetTitle");
    const body = document.getElementById("detailSheetBody");
    if (!sheet || !body) return;
    // Back returns to the page showing now (backNav.js).
    if (typeof noteDetailSheetPage === "function") noteDetailSheetPage(sheet.classList.contains("show"));
    if (titleEl) titleEl.textContent = title;
    body.innerHTML = bodyHtml;
    sheet.classList.add("show");
    // Opened again from a pop-up above it: it comes to the top.
    if (typeof bringPopupToFront === "function") bringPopupToFront(sheet);
    sheet.querySelector(".sheet-card")?.scrollTo?.(0, 0);
}

function closeDetailSheet() {
    if (typeof forgetDetailSheetPages === "function") forgetDetailSheetPages();
    document.getElementById("detailSheet")?.classList.remove("show");
}

// Today as YYYY-MM-DD in local time, for date inputs.
function todayInputValue() {
    const now = new Date();
    const pad = n => String(n).padStart(2, "0");
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// Advice headlines keep centavos where they are stored (Advisor
// Memory matches them word for word), but on screen advice reads
// in whole pesos like every other advice figure: "Fund Japan Trip
// with ₱15,500.00" shows as "with ₱15,500". Only an exact .00 is
// dropped, so ₱15,500.50 stays as it is.
function wholePesoText(text) {
    return String(text == null ? "" : text).replace(/₱(\d[\d,]*)\.00(?!\d)/g, "₱$1");
}
