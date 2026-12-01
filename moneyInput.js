// ==================== FILE: moneyInput.js ====================
//
// Every amount box shows money the way the app shows it everywhere
// else: ₱88,000.00. The peso sign and commas appear as you type,
// two decimals when you leave the box, and phones open the number
// keypad.
//
// The rest of the app doesn't need to know: reading a money box's
// .value still gives the plain number ("88000.00"), and setting it
// (el.value = 1500) shows "₱1,500.00". So every save, check and
// calculation works as before.
//
// Boxes are upgraded automatically, including ones drawn later
// (balance check, first-run setup). Boxes in first-run setup
// already have their own ₱ beside them, so they get commas only.
// The symbol comes from formatCurrency, so a future currency
// setting changes it everywhere.

const MONEY_FIELD_SELECTOR = [
    "#txAmount", "#openingBalance", "#minimumBalance",
    "#goalTarget", "#goalContribution", "#goalCurrent",
    "#billAmount", "#ocrAmount", "#purchaseAmount", "#scenarioAmount",
    ".balance-check-row input[data-account-id]",
    "#setupAccountBalance", "#setupBillAmount", "#setupTakeHome",
    "input[id^='setupGoalTarget']",
    "input[data-money]"
].join(", ");

function getMoneySymbol() {
    try {
        return String(formatCurrency(0)).replace(/[\d.,\s ]/g, "") || "₱";
    } catch (error) {
        return "₱";
    }
}

// "₱88,000.5" -> "88000.5". Keeps a leading minus and one dot,
// at most two decimals.
function cleanMoneyText(text) {
    let value = String(text ?? "").replace(/[^\d.-]/g, "");
    const negative = value.startsWith("-");
    value = value.replace(/-/g, "");
    const dot = value.indexOf(".");
    if (dot >= 0) value = value.slice(0, dot + 1) + value.slice(dot + 1).replace(/\./g, "").slice(0, 2);
    value = value.replace(/^0+(?=\d)/, "");
    return (negative ? "-" : "") + value;
}

// "88000.5" -> "₱88,000.5" while typing; finish -> "₱88,000.50".
function formatMoneyText(raw, { finish = false, symbol = getMoneySymbol() } = {}) {
    const clean = cleanMoneyText(raw);
    if (!clean || clean === "-") return clean;
    const negative = clean.startsWith("-");
    let [whole, decimals] = clean.replace("-", "").split(".");
    whole = whole || "0";
    if (finish) {
        if (!/\d/.test(clean)) return "";
        decimals = (decimals || "").padEnd(2, "0");
    }
    const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    const tail = decimals !== undefined ? `.${decimals}` : "";
    return `${negative ? "-" : ""}${symbol}${grouped}${tail}`;
}

const nativeInputValue = typeof HTMLInputElement !== "undefined"
    ? Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")
    : null;

function upgradeMoneyField(input) {
    if (!nativeInputValue || !input || input.dataset.moneyField === "on") return;
    const symbol = input.closest(".setup-input-wrap") ? "" : getMoneySymbol();
    const current = nativeInputValue.get.call(input);
    input.dataset.moneyField = "on";
    input.type = "text";
    input.inputMode = "decimal";
    input.autocomplete = "off";
    input.classList.add("money-input");
    input.removeAttribute("step");
    input.removeAttribute("min");

    const show = (raw, finish) => nativeInputValue.set.call(input, formatMoneyText(raw, { finish, symbol }));
    Object.defineProperty(input, "value", {
        configurable: true,
        get() {
            const clean = cleanMoneyText(nativeInputValue.get.call(this));
            return clean === "-" || clean === "." ? "" : clean;
        },
        set(value) {
            const text = value === null || value === undefined ? "" : String(value);
            show(text, text !== "");
        }
    });

    // Placeholders such as "18019.98" read like the left side too.
    const placeholder = input.getAttribute("placeholder");
    if (placeholder && /^-?[\d.,]+$/.test(placeholder.trim())) {
        input.setAttribute("placeholder", formatMoneyText(placeholder, { finish: true, symbol }));
    }

    if (current) show(current, true);

    // Reformat as you type, keeping the cursor after the same digit.
    input.addEventListener("input", () => {
        const text = nativeInputValue.get.call(input);
        const caret = input.selectionStart ?? text.length;
        const digitsBefore = text.slice(0, caret).replace(/[^\d.-]/g, "").length;
        show(text, false);
        const next = nativeInputValue.get.call(input);
        let seen = 0;
        let position = next.length;
        if (digitsBefore === 0) position = symbol.length;
        else {
            for (let i = 0; i < next.length; i += 1) {
                if (/[\d.-]/.test(next[i])) seen += 1;
                if (seen === digitsBefore) { position = i + 1; break; }
            }
        }
        try { input.setSelectionRange(position, position); } catch (error) { /* some keyboards */ }
    });
    input.addEventListener("blur", () => show(nativeInputValue.get.call(input), true));
    // Tapping into an empty box starts after the sign.
    input.addEventListener("focus", () => {
        if (!nativeInputValue.get.call(input) && symbol) nativeInputValue.set.call(input, "");
    });
}

function upgradeMoneyFields(root = document) {
    root.querySelectorAll?.(MONEY_FIELD_SELECTOR).forEach(upgradeMoneyField);
}

if (typeof document !== "undefined" && typeof MutationObserver !== "undefined" && nativeInputValue) {
    document.addEventListener("DOMContentLoaded", () => {
        upgradeMoneyFields();
        let queued = false;
        new MutationObserver(() => {
            if (queued) return;
            queued = true;
            requestAnimationFrame(() => {
                queued = false;
                upgradeMoneyFields();
            });
        }).observe(document.body, { childList: true, subtree: true });
    });
}
