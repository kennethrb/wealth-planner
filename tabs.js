/**
 * ============================================================
 * TABS
 * ============================================================
 *
 * The app used to be one long page and the tabs only jumped down
 * it. Now each tab is its own screen, like a banking app:
 *
 *   Home      the advice, Ask your advisor, shortcuts, money moves
 *   Plan      this month's plan, your recommendations, bills
 *   Activity  everything you spent, earned and moved
 *   Wealth    net worth, accounts and goals
 *   Details   every detailed advisor card
 *
 * Every top-level section in index.html says which tab it lives
 * on with data-tab="…". The tab shown is body[data-tab], and the
 * CSS in theme.css hides the rest. The address ends in #plan,
 * #activity and so on, so the phone's Back button goes back to
 * the last tab. Pop-ups add their own Back step on top
 * (backNav.js), so Back closes a pop-up before it changes tab.
 *
 * Anything that used to scroll to a card (scrollToCardStart in
 * app.js) first opens that card's tab, so old shortcuts such as
 * "Pay bill" or the Settings rows keep working.
 *
 * ============================================================
 */

const APP_TABS = {
    home: { title: "", subtitle: "" },
    plan: { title: "Plan", subtitle: "This month's plan, your recommendations and the bills to pay." },
    activity: { title: "Activity", subtitle: "Everything you spent, earned and moved." },
    wealth: { title: "Wealth", subtitle: "What you own, what you owe and your goals." },
    details: { title: "Details", subtitle: "The numbers behind every piece of advice." }
};

// Old addresses (the section ids the tabs used to jump to).
const LEGACY_TAB_HASHES = {
    advisorWorkspace: "home",
    planWorkspace: "plan",
    execution: "activity",
    goals: "wealth",
    intelligence: "details"
};

let currentTab = "home";

function tabFromHash(hash) {
    const key = String(hash || "").replace(/^#/, "");
    if (APP_TABS[key]) return key;
    return LEGACY_TAB_HASHES[key] || "home";
}

// The tab an element lives on, or "" when it shows on every tab.
function tabOfElement(el) {
    const holder = el && el.closest ? el.closest("[data-tab]") : null;
    return holder ? holder.getAttribute("data-tab") : "";
}

function showTab(name, options = {}) {
    const tab = APP_TABS[name] ? name : "home";
    const changed = tab !== currentTab;
    currentTab = tab;
    document.body.setAttribute("data-tab", tab);

    document.querySelectorAll("[data-tab-link]").forEach(link => {
        const on = link.getAttribute("data-tab-link") === tab;
        link.classList.toggle("active", on);
        if (on) link.setAttribute("aria-current", "page");
        else link.removeAttribute("aria-current");
    });

    const info = APP_TABS[tab];
    const heading = document.getElementById("tabHeading");
    const sub = document.getElementById("tabSubheading");
    if (heading) heading.textContent = info.title;
    if (sub) sub.textContent = info.subtitle;
    if (typeof document.title === "string") document.title = tab === "home" ? "Wealth Planner" : `${info.title} · Wealth Planner`;

    if (options.history !== false) {
        const hash = `#${tab}`;
        const record = () => {
            try {
                if (location.hash !== hash) {
                    if (options.replace) history.replaceState(null, "", hash);
                    else history.pushState(null, "", hash);
                }
            } catch (error) {
                // A file:// page or a blocked history: the tab still opens.
            }
        };
        // A pop-up that just closed may still be taking its Back
        // step off the history (backNav.js): add the tab after it.
        if (typeof whenBackNavSettled === "function") whenBackNavSettled(record);
        else record();
    }

    if (changed && options.scroll !== false && typeof window.scrollTo === "function") window.scrollTo(0, 0);
    return tab;
}

// Opens the tab that holds this element. True when it switched.
function showTabFor(el) {
    const tab = tabOfElement(el);
    if (!tab || tab === currentTab) return false;
    showTab(tab, { scroll: false });
    return true;
}

function setupTabs() {
    document.querySelectorAll("[data-tab-link]").forEach(link => {
        link.addEventListener("click", event => {
            event.preventDefault();
            const tab = link.getAttribute("data-tab-link");
            if (tab === currentTab) {
                window.scrollTo({ top: 0, behavior: "smooth" });
                return;
            }
            showTab(tab);
        });
    });
    window.addEventListener("popstate", () => {
        showTab(tabFromHash(location.hash), { history: false });
    });
    showTab(tabFromHash(location.hash), { replace: true, scroll: false });
}

// ---------- Ask your advisor (the chat sheet) ----------

function renderAskSheet() {
    const body = document.getElementById("askSheetBody");
    if (!body || typeof renderAskAdvisorBox !== "function") return;
    // Leave an open chat alone; it redraws itself as you ask.
    if (document.getElementById("askSheet")?.classList.contains("show") && body.childElementCount) return;
    body.innerHTML = renderAskAdvisorBox();
}

function openAskSheet(question) {
    const sheet = document.getElementById("askSheet");
    if (!sheet) return;
    const body = document.getElementById("askSheetBody");
    if (body && !body.childElementCount) renderAskSheet();
    sheet.classList.add("show");
    if (typeof bringPopupToFront === "function") bringPopupToFront(sheet);
    document.body.classList.add("ask-open");
    if (question && typeof askAdvisorQuestion === "function") {
        askAdvisorQuestion(question);
    }
    requestAnimationFrame(() => {
        scrollAskToLatest();
        // A phone keyboard would cover the starter questions, so
        // only focus the box straight away on a computer.
        if (!question && window.matchMedia("(min-width: 769px)").matches) {
            document.getElementById("advisorQuestion")?.focus({ preventScroll: true });
        }
    });
}

function closeAskSheet() {
    document.getElementById("askSheet")?.classList.remove("show");
    document.body.classList.remove("ask-open");
}

function scrollAskToLatest() {
    const card = document.querySelector("#askSheet .ask-sheet");
    const entries = card ? card.querySelectorAll(".ask-entry") : [];
    if (!card) return;
    if (!entries.length) {
        card.scrollTop = 0;
        return;
    }
    const last = entries[entries.length - 1];
    card.scrollTop = Math.max(0, last.offsetTop - 12);
}

// Shortcut used by the Home card, the quick links and old code.
function quickAskAdvisor(question) {
    openAskSheet(question);
}

// Only in a real browser (the tests load this file without one).
if (typeof window !== "undefined" && typeof location !== "undefined" && typeof history !== "undefined") {
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", setupTabs);
    } else {
        setupTabs();
    }
}
