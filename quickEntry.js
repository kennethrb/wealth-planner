/**
 * ============================================================
 * ADD EXPENSE: the fast entry sheet
 * ============================================================
 *
 * One sheet, amount first. Type the amount on the keypad (or
 * the keyboard), and the place, category, account and date are
 * already filled in from:
 *   - a pasted bank or e-wallet text (parseBankText, bankText.js)
 *   - a recent place (getRecentPlaces, transactions.js)
 *   - what you saved for that store before (suggestReceiptDetails)
 *
 * Scan receipt and the full Record Activity form are one tap
 * away. Nothing here talks to a bank: the text is read on the
 * phone.
 *
 * Saving posts the same addTransaction the receipt scanner uses.
 * ============================================================
 */

const QUICK_ENTRY_MAX_DIGITS = 9;

let quickEntry = null;

function newQuickEntry() {
    return {
        amount: "",
        merchant: "",
        category: "",
        accountId: "",
        date: todayInputValue(),
        parsed: null,
        text: "",
        pasting: false,
        saving: false
    };
}

// ---------- Amount ----------

// Keypad and keyboard input. Returns the new amount string.
function addQuickEntryKey(current, key) {
    let value = String(current || "");
    if (key === "back") return value.slice(0, -1);
    if (key === "clear") return "";
    if (key === ".") {
        if (value.includes(".")) return value;
        return (value || "0") + ".";
    }
    if (!/^\d$/.test(key)) return value;
    const [whole, cents] = value.split(".");
    if (cents !== undefined && cents.length >= 2) return value;
    if (cents === undefined && whole.replace(/^0+/, "").length >= QUICK_ENTRY_MAX_DIGITS) return value;
    if (value === "0") return key;
    return value + key;
}

function getQuickEntryAmount(state = quickEntry) {
    const amount = parseFloat(state?.amount || "");
    return amount > 0 ? Math.round(amount * 100) / 100 : 0;
}

function renderQuickEntryAmount(value) {
    const [whole, cents] = String(value || "").split(".");
    const wholeText = Number(whole || 0).toLocaleString("en-US");
    const centsText = cents === undefined ? ".00" : "." + cents.padEnd(2, "0");
    return `<span class="qe-amount-whole${value ? "" : " is-empty"}">₱${wholeText}</span><span class="qe-amount-cents">${centsText}</span>`;
}

// ---------- Labels ----------

function getQuickEntryDateLabel(dateValue, today = new Date()) {
    if (!dateValue) return "Date";
    const [y, m, d] = dateValue.split("-").map(Number);
    const day = new Date(y, m - 1, d);
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const diff = Math.round((start - day) / DAY_IN_MS);
    if (diff === 0) return "Today";
    if (diff === 1) return "Yesterday";
    return `${MONTH_NAMES_SHORT[m - 1]} ${d}`;
}

function getQuickEntryAccountLabel(accountId) {
    const account = (appData.accounts || []).find(a => a.accountId === accountId);
    if (!account) return "Paid from";
    const name = String(account.accountName || account.name || "");
    const last4 = quickEntry?.parsed?.card?.last4;
    return last4 && !name.includes(last4) ? `${name} •${last4}` : name;
}

function getQuickEntrySaveLabel(state = quickEntry) {
    const amount = getQuickEntryAmount(state);
    if (!amount) return "Save";
    const pesos = Number.isInteger(amount) ? formatCurrencyWhole(amount) : formatCurrency(amount);
    const name = String(state.merchant || state.category || "").trim();
    return name ? `Save · ${name} ${pesos}` : `Save ${pesos}`;
}

// ---------- Filling in ----------

// Category and account for a place: recent places first, then
// what the receipt scanner remembers for that store.
function suggestQuickEntryFor(merchant) {
    const key = String(merchant || "").trim().toLowerCase();
    if (!key) return {};
    const recent = (typeof getRecentPlaces === "function" ? getRecentPlaces(50) : [])
        .find(place => place.name.toLowerCase() === key);
    if (recent) return { category: recent.category, accountId: recent.accountId };
    try {
        const hint = suggestReceiptDetails({ merchant, amount: 0, card: {} });
        return { category: hint.categoryName || "", accountId: hint.accountId || "" };
    } catch (error) {
        return {};
    }
}

function applyQuickEntrySuggestion(suggestion, { overwrite = false } = {}) {
    if (!quickEntry || !suggestion) return;
    const categories = getReceiptExpenseCategories();
    const accountIds = getReceiptAccounts().map(a => a.accountId);
    if (suggestion.category && categories.includes(suggestion.category) && (overwrite || !quickEntry.category)) {
        quickEntry.category = suggestion.category;
    }
    if (suggestion.accountId && accountIds.includes(suggestion.accountId) && (overwrite || !quickEntry.accountId)) {
        quickEntry.accountId = suggestion.accountId;
    }
}

function applyBankTextToQuickEntry(text) {
    const parsed = parseBankText(text);
    if (!(parsed.amount > 0)) {
        showStatus("Couldn't find an amount in that text. Type it on the keypad.", "warning");
        return false;
    }
    if (parsed.moneyIn) {
        // Money coming in is income, not an expense.
        closeQuickEntry();
        openPrefilledActivity({ budgetType: "Income", amount: parsed.amount, details: parsed.merchant || parsed.sourceName || "" });
        showStatus("That text is money coming in, so it's filled in as income.", "info");
        return false;
    }
    const hint = suggestReceiptDetails(parsed);
    quickEntry.parsed = parsed;
    quickEntry.text = text;
    quickEntry.pasting = false;
    quickEntry.amount = String(parsed.amount);
    quickEntry.merchant = hint.merchant || parsed.merchant || "";
    if (parsed.date) quickEntry.date = parsed.date;
    applyQuickEntrySuggestion({ category: hint.categoryName, accountId: hint.accountId }, { overwrite: true });
    return true;
}

// ---------- The sheet ----------

function renderQuickEntryChoice({ id, iconName, label, value, options }) {
    const choices = options.map(option =>
        `<option value="${escapeHtml(option.value)}"${option.value === value ? " selected" : ""}>${escapeHtml(option.label)}</option>`
    ).join("");
    return `
        <label class="qe-chip${value ? "" : " is-empty"}">
            ${icon(iconName)}<span>${escapeHtml(label)}</span>
            <select id="${id}" aria-label="${escapeHtml(label)}" onchange="setQuickEntryField('${id}', this.value)">
                ${value ? "" : `<option value="" selected disabled>Choose</option>`}${choices}
            </select>
        </label>`;
}

function renderQuickEntry() {
    const body = document.getElementById("quickEntryBody");
    if (!body || !quickEntry) return;
    const state = quickEntry;
    const categories = getReceiptExpenseCategories();
    const accounts = getReceiptAccounts();
    const look = state.category ? getCategoryLook({ budgetType: "Expense", budgetPosition: state.category }) : { icon: "tag" };
    const recent = typeof getRecentPlaces === "function" ? getRecentPlaces(4) : [];
    const source = state.parsed?.sourceName;

    const pasteBox = state.pasting ? `
        <div class="qe-paste">
            <textarea id="quickEntryText" rows="3" placeholder="Paste the text from your bank or e-wallet">${escapeHtml(state.text)}</textarea>
            <div class="qe-paste-actions">
                <button type="button" class="btn-secondary" onclick="cancelQuickEntryPaste()">Cancel</button>
                <button type="button" class="btn-primary" onclick="readQuickEntryText()">Fill it in</button>
            </div>
        </div>` : state.parsed ? `
        <div class="qe-read">
            <span class="qe-read-pill">${icon("wand-sparkles")} Read from your ${escapeHtml(source || "bank")} text</span>
            <p class="qe-read-text">"${escapeHtml(state.text.length > 90 ? state.text.slice(0, 87) + "..." : state.text)}"</p>
        </div>` : "";

    body.innerHTML = `
        <div class="qe-sources" role="group" aria-label="Fill it in from">
            <button type="button" class="qe-source" onclick="closeQuickEntry(); openReceiptFlow()">${icon("scan-line")}<span>Scan receipt</span></button>
            <button type="button" class="qe-source${state.pasting || state.parsed ? " is-on" : ""}" onclick="pasteIntoQuickEntry()">${icon("clipboard-list")}<span>Paste text</span></button>
            <button type="button" class="qe-source" onclick="openStatementImport()">${icon("file-text")}<span>Statement</span></button>
            <button type="button" class="qe-source" onclick="openQuickEntryFullForm()">${icon("square-pen")}<span>Full form</span></button>
        </div>
        ${pasteBox}
        <div class="qe-amount" aria-live="polite" aria-label="Amount">${renderQuickEntryAmount(state.amount)}</div>
        <input id="quickEntryWhere" class="qe-where" type="text" autocomplete="off" placeholder="Where did you pay?"
            value="${escapeHtml(state.merchant)}" oninput="setQuickEntryWhere(this.value)" onchange="suggestQuickEntryWhere(this.value)">
        <div class="qe-chips">
            ${renderQuickEntryChoice({
                id: "quickEntryCategory",
                iconName: look.icon,
                label: state.category || "Category",
                value: state.category,
                options: categories.map(name => ({ value: name, label: name }))
            })}
            ${renderQuickEntryChoice({
                id: "quickEntryAccount",
                iconName: "credit-card",
                label: getQuickEntryAccountLabel(state.accountId),
                value: state.accountId,
                options: accounts.map(a => ({ value: a.accountId, label: a.accountName || a.name || a.accountId }))
            })}
            <label class="qe-chip">
                ${icon("calendar-days")}<span>${escapeHtml(getQuickEntryDateLabel(state.date))}</span>
                <input id="quickEntryDate" type="date" aria-label="Date" value="${escapeHtml(state.date)}" max="${todayInputValue()}"
                    onchange="setQuickEntryField('quickEntryDate', this.value)">
            </label>
        </div>
        ${recent.length ? `
        <div class="qe-recent">
            <span class="qe-recent-label">Recent:</span>
            ${recent.map((place, i) => `<button type="button" class="qe-recent-chip${place.name === state.merchant ? " is-on" : ""}" onclick="pickQuickEntryPlace(${i})">${escapeHtml(place.name)}</button>`).join("")}
        </div>` : ""}
        <div class="qe-keypad" role="group" aria-label="Keypad">
            ${["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "back"].map(key =>
                `<button type="button" class="qe-key" onclick="pressQuickEntryKey('${key}')" aria-label="${key === "back" ? "Delete" : key}">${key === "back" ? icon("delete") : key}</button>`
            ).join("")}
        </div>
        <button type="button" id="quickEntrySave" class="qe-save" onclick="saveQuickEntry()"${state.saving ? " disabled" : ""}>
            ${icon("check")}<span>${escapeHtml(state.saving ? "Saving…" : getQuickEntrySaveLabel(state))}</span>
        </button>`;
}

// Only the parts that change while typing, so the Where box
// keeps its focus.
function refreshQuickEntryLive() {
    const amount = document.querySelector("#quickEntryBody .qe-amount");
    if (amount) amount.innerHTML = renderQuickEntryAmount(quickEntry.amount);
    const save = document.querySelector("#quickEntrySave span");
    if (save) save.textContent = getQuickEntrySaveLabel();
}

function openQuickEntry() {
    if (typeof closeActivityMethodModal === "function") closeActivityMethodModal();
    quickEntry = newQuickEntry();
    renderQuickEntry();
    document.getElementById("quickEntrySheet")?.classList.add("show");
}

function closeQuickEntry() {
    document.getElementById("quickEntrySheet")?.classList.remove("show");
}

function isQuickEntryOpen() {
    return !!document.getElementById("quickEntrySheet")?.classList.contains("show");
}

function openQuickEntryFullForm() {
    const state = quickEntry || newQuickEntry();
    closeQuickEntry();
    quickAddActivity("Expense");
    const set = (id, value) => {
        const el = document.getElementById(id);
        if (el && value) el.value = value;
    };
    const amount = getQuickEntryAmount(state);
    set("txAmount", amount ? amount.toFixed(2) : "");
    set("txDetails", state.merchant);
    set("txDate", state.date);
    set("txAccount", state.accountId);
    const position = document.getElementById("txBudgetPosition");
    if (position && [...position.options].some(o => o.value === state.category)) position.value = state.category;
}

function pressQuickEntryKey(key) {
    if (!quickEntry) return;
    quickEntry.amount = addQuickEntryKey(quickEntry.amount, key);
    refreshQuickEntryLive();
}

function setQuickEntryField(id, value) {
    if (!quickEntry) return;
    if (id === "quickEntryCategory") quickEntry.category = value;
    if (id === "quickEntryAccount") quickEntry.accountId = value;
    if (id === "quickEntryDate") quickEntry.date = value || todayInputValue();
    renderQuickEntry();
}

function setQuickEntryWhere(value) {
    if (!quickEntry) return;
    quickEntry.merchant = value;
    refreshQuickEntryLive();
}

function suggestQuickEntryWhere(value) {
    if (!quickEntry) return;
    quickEntry.merchant = String(value || "").trim();
    applyQuickEntrySuggestion(suggestQuickEntryFor(quickEntry.merchant));
    renderQuickEntry();
}

function pickQuickEntryPlace(index) {
    const place = getRecentPlaces(4)[index];
    if (!place || !quickEntry) return;
    quickEntry.merchant = place.name;
    applyQuickEntrySuggestion({ category: place.category, accountId: place.accountId }, { overwrite: true });
    renderQuickEntry();
}

async function pasteIntoQuickEntry() {
    if (!quickEntry) return;
    try {
        const text = await navigator.clipboard.readText();
        if (text && text.trim() && applyBankTextToQuickEntry(text.trim())) {
            renderQuickEntry();
            return;
        }
        if (!isQuickEntryOpen()) return;
    } catch (error) {
        // Clipboard blocked: paste by hand below.
    }
    quickEntry.pasting = true;
    renderQuickEntry();
    setTimeout(() => document.getElementById("quickEntryText")?.focus(), 40);
}

function readQuickEntryText() {
    const text = String(document.getElementById("quickEntryText")?.value || "").trim();
    if (!text) {
        showStatus("Paste the text from your bank or e-wallet first.", "warning");
        return;
    }
    if (applyBankTextToQuickEntry(text)) renderQuickEntry();
}

function cancelQuickEntryPaste() {
    if (!quickEntry) return;
    quickEntry.pasting = false;
    renderQuickEntry();
}

// Returns { error, field } or { payload }.
function readQuickEntry(state = quickEntry) {
    const amount = getQuickEntryAmount(state);
    if (!amount) return { error: "Type the amount you paid." };
    if (!state.category) return { error: "Choose a category.", field: "quickEntryCategory" };
    if (!state.accountId) return { error: "Choose the account you paid from.", field: "quickEntryAccount" };
    if (!state.date) return { error: "Choose the date.", field: "quickEntryDate" };
    const details = String(state.merchant || "").trim() || state.category;
    return {
        payload: {
            mode: appMode,
            date: state.date,
            amount: String(amount),
            details,
            account: state.accountId,
            budgetType: "Expense",
            budgetPosition: state.category,
            transferToAccount: ""
        }
    };
}

async function saveQuickEntry() {
    if (!quickEntry || quickEntry.saving) return;
    const form = readQuickEntry();
    if (form.error) {
        showStatus(form.error, "warning");
        if (form.field) document.getElementById(form.field)?.focus();
        return;
    }
    // Shows in Activity at once and saves in the background
    // (saving.js); a failed save waits there with Retry.
    if (typeof saveActivityInstantly === "function") {
        const parsed = quickEntry.parsed;
        rememberReceiptCard(parsed?.card?.last4, form.payload.account);
        rememberStore(parsed?.merchant || form.payload.details, form.payload);
        closeQuickEntry();
        return saveActivityInstantly(form.payload, {
            successText: `Expense saved: ${formatCurrency(Number(form.payload.amount))} · ${form.payload.details}`
        });
    }
    quickEntry.saving = true;
    refreshQuickEntrySaving();
    try {
        const result = await apiPost("addTransaction", form.payload);
        if (result && result.success === false) throw new Error(result.error || result.message || "Not saved");
        const parsed = quickEntry.parsed;
        rememberReceiptCard(parsed?.card?.last4, form.payload.account);
        rememberStore(parsed?.merchant || form.payload.details, form.payload);
        closeQuickEntry();
        await loadData();
        await refreshUI();
        showStatus(`Expense saved: ${formatCurrency(Number(form.payload.amount))} · ${form.payload.details}`, "success");
    } catch (error) {
        console.error("Saving expense failed:", error);
        quickEntry.saving = false;
        refreshQuickEntrySaving();
        showStatus("Couldn't save the expense. Check your connection and try again.", "error");
    }
}

function refreshQuickEntrySaving() {
    const button = document.getElementById("quickEntrySave");
    if (!button) return;
    button.disabled = !!quickEntry?.saving;
    const label = button.querySelector("span");
    if (label) label.textContent = quickEntry?.saving ? "Saving…" : getQuickEntrySaveLabel();
}

// Typing on a keyboard works like the keypad, unless you're in
// the Where box or a picker.
if (typeof document !== "undefined" && document.addEventListener) {
    document.addEventListener("keydown", event => {
        if (!isQuickEntryOpen()) return;
        const tag = String(event.target?.tagName || "").toLowerCase();
        if (event.key === "Escape") {
            closeQuickEntry();
            return;
        }
        if (["input", "textarea", "select"].includes(tag) || event.metaKey || event.ctrlKey || event.altKey) return;
        if (/^\d$/.test(event.key) || event.key === ".") pressQuickEntryKey(event.key);
        else if (event.key === "Backspace") pressQuickEntryKey("back");
        else if (event.key === "Enter") saveQuickEntry();
        else return;
        event.preventDefault();
    });
}
