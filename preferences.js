/**
 * ============================================================
 * DISPLAY PREFERENCES
 * ============================================================
 *
 * Choices kept on this device only (localStorage), never sent
 * to Code.gs:
 *
 *   - Appearance: "auto" follows the phone's light or dark
 *     setting; "light" and "dark" fix it.
 *   - Hidden balances: the eye button masks every peso amount
 *     on screen (₱ ••••••). The last choice is remembered, and
 *     "Hide balances on open" always starts the app masked.
 *   - Display name: used for the greeting and the initials.
 *
 * Masking is visual only. Amounts are wrapped in
 * <span class="money"> as they appear, with the real amount and
 * a "₱ ••••••" mask side by side; CSS shows one or the other.
 * Text the app reads or saves (advisor memory, plans) is never
 * changed, and the mask keeps the amount's own colour.
 *
 * index.html applies the theme and the mask in <head> before
 * the page paints, so there is no flash of the wrong look.
 *
 * ============================================================
 */

// Setting names in userSettings.js.
const PREF_KEYS = {
    theme: "theme",
    hideBalances: "hideBalances",
    hideOnOpen: "hideOnOpen",
    displayName: "displayName"
};

const DEFAULT_DISPLAY_NAME = "Ken";

function readPref(key, fallback = "") {
    return readUserSetting(key, fallback);
}

function writePref(key, value) {
    writeUserSetting(key, value);
}

// ---------- Appearance ----------

const THEME_CHOICES = ["auto", "light", "dark"];

function getThemePreference() {
    const value = readPref(PREF_KEYS.theme, "auto");
    return THEME_CHOICES.includes(value) ? value : "auto";
}

function prefersLightScheme() {
    return typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-color-scheme: light)").matches;
}

// The look actually on screen: "light" or "dark".
function getEffectiveTheme() {
    const choice = getThemePreference();
    if (choice === "auto") return prefersLightScheme() ? "light" : "dark";
    return choice;
}

function applyTheme() {
    if (typeof document === "undefined" || !document.documentElement) return;
    const choice = getThemePreference();
    const root = document.documentElement;
    if (choice === "auto") {
        root.removeAttribute("data-theme");
    } else {
        root.setAttribute("data-theme", choice);
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
        meta.setAttribute("content", getEffectiveTheme() === "light" ? "#f7f4ee" : "#0b0c0e");
    }
}

function setThemePreference(choice) {
    if (!THEME_CHOICES.includes(choice)) return;
    writePref(PREF_KEYS.theme, choice);
    applyTheme();
    if (typeof renderSettings === "function") renderSettings();
}

// ---------- Hidden balances ----------

function areBalancesHidden() {
    return typeof document !== "undefined" &&
        !!document.documentElement &&
        document.documentElement.classList.contains("hide-money");
}

function setBalancesHidden(hidden) {
    if (typeof document === "undefined" || !document.documentElement) return;
    document.documentElement.classList.toggle("hide-money", hidden);
    writePref(PREF_KEYS.hideBalances, hidden ? "true" : "false");
    maskMoneyAttributes(document.body, hidden);
    updateBalanceToggles();
}

function toggleBalances() {
    setBalancesHidden(!areBalancesHidden());
}

function getHideOnOpen() {
    return readPref(PREF_KEYS.hideOnOpen, "false") === "true";
}

function setHideOnOpen(enabled) {
    writePref(PREF_KEYS.hideOnOpen, enabled ? "true" : "false");
    if (typeof renderSettings === "function") renderSettings();
}

// Every eye button on screen shows the same state.
function updateBalanceToggles() {
    if (typeof document === "undefined" || !document.querySelectorAll) return;
    const hidden = areBalancesHidden();
    document.querySelectorAll("[data-balance-toggle]").forEach(button => {
        button.setAttribute("aria-pressed", hidden ? "true" : "false");
        button.setAttribute("aria-label", hidden ? "Show balances" : "Hide balances");
        button.title = hidden ? "Show balances" : "Hide balances";
        const label = button.querySelector(".balance-toggle-label");
        if (label) label.textContent = hidden ? "Show" : "Hide";
        const iconSlot = button.querySelector(".balance-toggle-icon");
        if (iconSlot) iconSlot.innerHTML = icon(hidden ? "eye-off" : "eye");
    });
}

// Peso amounts as the app writes them: ₱1,234.50, -₱20, −₱4,820.50, +₱500.
const MONEY_PATTERN = /[−+-]?₱\s?\d[\d,]*(?:\.\d+)?/g;
const MONEY_SKIP_TAGS = new Set(["SCRIPT", "STYLE", "TEXTAREA", "OPTION", "SELECT", "TITLE"]);
const MONEY_MASK = "₱ ••••••";

// The masked look of an amount. A sign stays (+₱ ••••••), so money
// in and money out still read the right way round.
function moneyMaskText(text) {
    const sign = String(text || "").trim().match(/^[−+-]/);
    return (sign ? sign[0] : "") + MONEY_MASK;
}

// Every amount becomes:
//   <span class="money"><span class="money-real">₱1,234</span><span class="money-mask" aria-hidden="true">₱ ••••••</span></span>
// The two inner spans are siblings of the same kind, so whatever
// colour, size or weight a card gives the amount, the mask gets
// too: a green amount hides as green, a gold one as gold.
function buildMoneyParts(outer, nodes, text) {
    const real = document.createElement("span");
    real.className = "money-real";
    nodes.forEach(node => real.appendChild(node));
    const mask = document.createElement("span");
    mask.className = "money-mask";
    mask.setAttribute("aria-hidden", "true");
    mask.textContent = moneyMaskText(text);
    outer.appendChild(real);
    outer.appendChild(mask);
}

// Templates that already write <span class="money">₱1,234</span>
// get the same two parts. Already split amounts only have their
// mask sign brought up to date. Amounts without a peso sign (a
// percentage) are left as they are.
function splitMoneyElement(el) {
    const kids = Array.from(el.childNodes);
    const real = kids.find(node => node.nodeType === 1 && node.classList.contains("money-real"));
    const mask = kids.find(node => node.nodeType === 1 && node.classList.contains("money-mask"));
    const loose = kids.filter(node => node !== real && node !== mask &&
        !(node.nodeType === 3 && !node.nodeValue.trim()));

    if (real && mask && !loose.length) {
        const wanted = moneyMaskText(real.textContent);
        if (mask.textContent !== wanted) mask.textContent = wanted;
        return;
    }

    const text = el.textContent || "";
    if (text.indexOf("₱") === -1) return;
    const nodes = kids.filter(node => node !== mask).flatMap(node =>
        node === real ? Array.from(real.childNodes) : [node]);
    const amount = nodes.map(node => node.textContent).join("");
    // The amount was styled by this element itself, so both parts
    // copy its look (theme.css .money-own).
    el.classList.add("money-own");
    if (real) real.remove();
    if (mask) mask.remove();
    buildMoneyParts(el, nodes, amount);
}

function wrapMoneyText(root) {
    if (!root || typeof document === "undefined" || !document.createTreeWalker) return;
    if (root.nodeType === 3) root = root.parentNode;
    if (!root || root.nodeType !== 1) return;

    // Amounts written straight into a .money element.
    const holder = root.closest ? root.closest(".money") : null;
    if (holder) {
        splitMoneyElement(holder);
        return;
    }
    if (root.querySelectorAll) root.querySelectorAll(".money").forEach(splitMoneyElement);

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
            if (!node.nodeValue || node.nodeValue.indexOf("₱") === -1) {
                return NodeFilter.FILTER_REJECT;
            }
            const parent = node.parentElement;
            if (!parent || MONEY_SKIP_TAGS.has(parent.tagName) || parent.closest(".money")) {
                return NodeFilter.FILTER_REJECT;
            }
            return NodeFilter.FILTER_ACCEPT;
        }
    });

    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);

    nodes.forEach(node => {
        const text = node.nodeValue;
        MONEY_PATTERN.lastIndex = 0;
        if (!MONEY_PATTERN.test(text)) return;
        MONEY_PATTERN.lastIndex = 0;

        const fragment = document.createDocumentFragment();
        let last = 0;
        text.replace(MONEY_PATTERN, (match, offset) => {
            if (offset > last) fragment.appendChild(document.createTextNode(text.slice(last, offset)));
            const outer = document.createElement("span");
            outer.className = "money";
            buildMoneyParts(outer, [document.createTextNode(match)], match);
            fragment.appendChild(outer);
            last = offset + match.length;
            return match;
        });
        if (last < text.length) fragment.appendChild(document.createTextNode(text.slice(last)));
        node.parentNode.replaceChild(fragment, node);
    });
}

// Tooltips and screen-reader labels with an amount in them
// (the Ask spending bars) are masked too while amounts are
// hidden, and put back when they are shown.
const MONEY_ATTRS = ["title", "aria-label"];

function maskMoneyAttributes(root, hidden = areBalancesHidden()) {
    if (!root || root.nodeType !== 1 || !root.querySelectorAll) return;
    const els = [root, ...root.querySelectorAll("[title], [aria-label], [data-money-title], [data-money-aria-label]")];
    els.forEach(el => {
        MONEY_ATTRS.forEach(attr => {
            const store = "data-money-" + attr;
            if (hidden) {
                const value = el.getAttribute(attr);
                if (!value || value.indexOf("₱") === -1 || el.hasAttribute(store)) return;
                MONEY_PATTERN.lastIndex = 0;
                if (!MONEY_PATTERN.test(value)) return;
                MONEY_PATTERN.lastIndex = 0;
                el.setAttribute(store, value);
                el.setAttribute(attr, value.replace(MONEY_PATTERN, moneyMaskText));
            } else if (el.hasAttribute(store)) {
                el.setAttribute(attr, el.getAttribute(store));
                el.removeAttribute(store);
            }
        });
    });
}

function watchMoneyText() {
    if (typeof MutationObserver === "undefined" || !document.body) return;
    wrapMoneyText(document.body);
    maskMoneyAttributes(document.body);
    const observer = new MutationObserver(mutations => {
        mutations.forEach(mutation => {
            if (mutation.type === "characterData") {
                wrapMoneyText(mutation.target);
                return;
            }
            // A change inside an amount: check that amount again.
            const holder = mutation.target.closest ? mutation.target.closest(".money") : null;
            if (holder) {
                splitMoneyElement(holder);
                return;
            }
            mutation.addedNodes.forEach(node => {
                wrapMoneyText(node);
                if (areBalancesHidden()) maskMoneyAttributes(node, true);
            });
        });
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
}

// ---------- Name and initials ----------

function getDisplayName() {
    const demoName = typeof getDemoDisplayName === "function" ? getDemoDisplayName() : "";
    if (demoName) return demoName;
    return readPref(PREF_KEYS.displayName, DEFAULT_DISPLAY_NAME).trim() || DEFAULT_DISPLAY_NAME;
}

function getInitials(name) {
    const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return "";
    const first = parts[0][0] || "";
    const last = parts.length > 1 ? parts[parts.length - 1][0] : "";
    return (first + last).toUpperCase();
}

function setDisplayName(name) {
    writePref(PREF_KEYS.displayName, String(name || "").trim() || DEFAULT_DISPLAY_NAME);
    updateProfileBadges();
    if (typeof renderHeroGreeting === "function") renderHeroGreeting();
    if (typeof renderSettings === "function") renderSettings();
}

function updateProfileBadges() {
    if (typeof document === "undefined" || !document.querySelectorAll) return;
    const initials = getInitials(getDisplayName());
    document.querySelectorAll("[data-initials]").forEach(el => {
        el.textContent = initials;
    });
}

// ---------- Start-up ----------

if (typeof document !== "undefined" && document.addEventListener) {
    applyTheme();

    if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
        const media = window.matchMedia("(prefers-color-scheme: light)");
        const onChange = () => {
            applyTheme();
            if (typeof renderSettings === "function") renderSettings();
        };
        if (media.addEventListener) media.addEventListener("change", onChange);
        else if (media.addListener) media.addListener(onChange);
    }

    document.addEventListener("DOMContentLoaded", () => {
        updateProfileBadges();
        updateBalanceToggles();
        watchMoneyText();
    });
}
