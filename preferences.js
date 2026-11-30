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
 * <span class="money"> as they appear and CSS hides them, so
 * text the app reads or saves (advisor memory, plans) is never
 * changed.
 *
 * index.html applies the theme and the mask in <head> before
 * the page paints, so there is no flash of the wrong look.
 *
 * ============================================================
 */

const PREF_KEYS = {
    theme: "wpTheme",
    hideBalances: "wpHideBalances",
    hideOnOpen: "wpHideOnOpen",
    displayName: "wpDisplayName"
};

const DEFAULT_DISPLAY_NAME = "Ken";

function readPref(key, fallback = "") {
    try {
        const value = localStorage.getItem(key);
        return value === null ? fallback : value;
    } catch (error) {
        return fallback;
    }
}

function writePref(key, value) {
    try {
        localStorage.setItem(key, value);
    } catch (error) {
        // Private window or blocked storage: the choice lasts
        // until the page is reloaded.
    }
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

function wrapMoneyText(root) {
    if (!root || typeof document === "undefined" || !document.createTreeWalker) return;
    if (root.nodeType === 3) root = root.parentNode;
    if (!root || root.nodeType !== 1) return;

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
            const inner = document.createElement("span");
            inner.textContent = match;
            outer.appendChild(inner);
            fragment.appendChild(outer);
            last = offset + match.length;
            return match;
        });
        if (last < text.length) fragment.appendChild(document.createTextNode(text.slice(last)));
        node.parentNode.replaceChild(fragment, node);
    });
}

function watchMoneyText() {
    if (typeof MutationObserver === "undefined" || !document.body) return;
    wrapMoneyText(document.body);
    const observer = new MutationObserver(mutations => {
        mutations.forEach(mutation => {
            if (mutation.type === "characterData") {
                wrapMoneyText(mutation.target);
                return;
            }
            mutation.addedNodes.forEach(node => {
                if (node.nodeType === 1 && node.classList.contains("money")) return;
                wrapMoneyText(node);
            });
        });
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
}

// ---------- Name and initials ----------

function getDisplayName() {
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
