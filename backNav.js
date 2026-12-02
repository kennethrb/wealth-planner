// ==================== FILE: backNav.js ====================
//
// The phone's Back button (and the browser's Back) closes the
// pop-up on top and nothing else, like a banking app:
//
//   Manage Categories over Scan Receipt  -> back to Scan Receipt,
//                                           with what you typed
//   a "?" guide page                     -> back to the guide list
//   Payday step 2                        -> back to step 1
//   a cash need opened from the breakdown -> back to the breakdown
//   a pop-up opened on the Plan tab      -> back to the Plan tab
//
// How it works: every pop-up that is open has its own entry in
// the browser history, on top of the tab's entry (tabs.js). The
// address doesn't change, so a reload or a shared link is the
// same as before.
//
//   - A pop-up opens (its "show" class appears): one entry is
//     added for it.
//   - Back is pressed: the browser drops that entry, and the
//     pop-up on top is closed with its own close button's code,
//     or takes one step back inside itself (the guide, payday
//     steps, first-run setup).
//   - A pop-up is closed in the app (X, Cancel, Save, a tap
//     outside): its entry is taken off again, so the next Back
//     goes where you expect instead of doing nothing.
//
// Like scrollLock.js, it follows the page itself (a
// MutationObserver on "show" and "hidden"), so new pop-ups only
// need a line in BACK_LAYERS below.

// Every pop-up, top-most last when two open together. `back`
// closes it (or steps back inside it); it may leave it open, for
// example while something is being saved, and Back then waits.
const BACK_LAYERS = [
    { id: "detailSheet", back: () => backInsideDetailSheet() || closeDetailSheet() },
    { id: "settingsSheet", back: () => closeSettings() },
    { id: "askSheet", back: () => closeAskSheet() },
    { id: "quickEntrySheet", back: () => closeQuickEntry() },
    { id: "activityMethodModal", back: () => closeActivityMethodModal() },
    { id: "accountModal", back: () => closeAccountModal() },
    { id: "goalModal", back: () => closeGoalModal() },
    { id: "billModal", back: () => closeBillModal() },
    { id: "transactionModal", back: () => closeTransactionModal() },
    { id: "receiptModal", back: () => closeReceiptModal() },
    { id: "categoryManagerModal", back: () => closeCategoryManagerModal() },
    { id: "categoryModal", back: () => closeCategoryModal() },
    { id: "receiptViewer", back: () => closeReceiptPhotoViewer() },
    { id: "setupFlow", back: () => backInsideSetup() },
    { id: "featureGuideModal", back: () => backInsideGuide() },
    { id: "confirmModal", back: () => document.getElementById("confirmCancel")?.click() },
    { id: "inputModal", back: () => document.getElementById("inputCancel")?.click() },
    { id: "adviceMenu", isOpen: () => isAdviceMenuOpen(), back: () => toggleAdviceMore(null, false) },
    { id: "appLock", isOpen: () => typeof isAppLockDialogOpen === "function" && isAppLockDialogOpen(), back: () => appLockBack() },
    { id: "guideTour", isOpen: () => document.body.classList.contains("guide-tour-open"), back: () => endGuideTour() }
];

// What is open, oldest first, as BACK_LAYERS ids.
let backNavStack = [];
// True while the app is taking an entry off (history.back()) and
// the browser hasn't finished yet.
let backNavPending = false;
let backNavPendingTimer = null;
let backNavWaiting = [];

function isBackLayerOpen(layer) {
    if (layer.isOpen) return !!layer.isOpen();
    const el = document.getElementById(layer.id);
    return !!el && el.classList.contains("show") && !el.hidden;
}

function isAdviceMenuOpen() {
    const menu = document.querySelector("#wealthAdvisor .advice-more-menu");
    return !!menu && !menu.hidden;
}

// How many pop-up entries sit at or under the current one.
function backNavDepth() {
    const state = history.state;
    return state && Number.isInteger(state.wpLayer) ? state.wpLayer : 0;
}

function backNavState(depth) {
    const state = history.state && typeof history.state === "object" ? history.state : {};
    return { ...state, wpLayer: depth };
}

// A pop-up that was already open moved to the top (popupStack.js):
// Back and Escape now close it first. The number of entries is
// the same, so history needs no change.
function raiseBackLayer(id) {
    if (!backNavStack.includes(id)) return;
    backNavStack = backNavStack.filter(item => item !== id);
    backNavStack.push(id);
}

// Runs fn now, or once the app has finished taking an entry off.
// tabs.js uses it so a new tab is never added in the middle.
function whenBackNavSettled(fn) {
    if (backNavPending) backNavWaiting.push(fn);
    else fn();
}

function backNavGoBack() {
    backNavPending = true;
    clearTimeout(backNavPendingTimer);
    // If the browser never answers, carry on anyway.
    backNavPendingTimer = setTimeout(backNavSettle, 600);
    history.back();
}

function backNavSettle() {
    clearTimeout(backNavPendingTimer);
    backNavPending = false;
    const waiting = backNavWaiting;
    backNavWaiting = [];
    waiting.forEach(fn => {
        try { fn(); } catch (error) { console.error(error); }
    });
    syncBackNav();
}

// Matches the history entries to what is open.
function syncBackNav() {
    if (backNavPending) return;
    const open = BACK_LAYERS.filter(isBackLayerOpen).map(layer => layer.id);
    backNavStack = backNavStack.filter(id => open.includes(id));
    open.forEach(id => { if (!backNavStack.includes(id)) backNavStack.push(id); });

    const depth = backNavDepth();
    try {
        if (backNavStack.length > depth) {
            for (let n = depth + 1; n <= backNavStack.length; n += 1) {
                history.pushState(backNavState(n), "", location.href);
            }
        } else if (backNavStack.length < depth) {
            // Closed in the app: take one entry off, then look again.
            backNavGoBack();
        }
    } catch (error) {
        // A file:// page or a blocked history: pop-ups still work.
    }
}

function onBackNavPopState() {
    if (backNavPending) {
        // This is the app's own history.back() arriving.
        backNavSettle();
        return;
    }
    const depth = backNavDepth();
    if (backNavStack.length > depth) {
        // Back was pressed: close the pop-ups above this entry,
        // top one first (normally just one).
        backNavStack.slice(depth).reverse().forEach(id => {
            const layer = BACK_LAYERS.find(item => item.id === id);
            try {
                layer?.back();
            } catch (error) {
                console.error(error);
            }
        });
    } else if (backNavStack.length < depth) {
        // Forward, or an entry left behind: nothing is open there.
        try {
            history.replaceState(backNavState(backNavStack.length), "", location.href);
        } catch (error) {
            // Ignore.
        }
    }
    // A pop-up that stayed open (Back stepped inside it, or it
    // is busy) gets its entry back.
    if (typeof queueMicrotask === "function") queueMicrotask(syncBackNav);
    else setTimeout(syncBackNav, 0);
}

// ---------- Steps inside a pop-up ----------

// The detail sheet is one pop-up that shows many pages: Safe to
// Spend's breakdown, a cash need opened from it, the payday check
// opened from that. Each page opened on top of another is kept, so
// Back goes to the page under it (with fresh numbers) instead of
// closing the sheet:
//
//   breakdown > Wet Market       Back -> breakdown
//   account > statement check    Back -> account
//
// Every function that opens a page in the sheet is listed below.
// While one runs, it notes how to open that page again; when the
// sheet is already open, the page showing now is kept under it.
const DETAIL_SHEET_OPENERS = [
    "openAccountDetail", "openBalanceCheck",
    "openBillWatchFix", "openCashNeed", "openForgottenBill", "openSafeToSpendBreakdown",
    "openBillDetail",
    "openBillArrived", "openCheckPurchase", "openDebtSetup", "openNextPayCheck", "openStatementCheck",
    "openPaydayRitual",
    "openMonthlyReview",
    "openStatementInbox",
    "openTransactionDetail",
    "openAdviceNotice", "openDownloadMyData"
];

// Pages under the one showing, oldest first: { key, reopen }.
let detailSheetPages = [];
// The page showing now, or null when it can't be opened again.
let detailSheetPage = null;
// The page being opened (set while an opener runs).
let detailSheetOpening = null;

function detailSheetPageKey(name, args) {
    // Payday steps are one page: Back between steps is handled
    // by backInsideDetailSheet itself.
    if (name === "openPaydayRitual") return name;
    try {
        return `${name}(${JSON.stringify(args.filter(arg => typeof arg !== "object" || arg === null))})`;
    } catch (error) {
        return name;
    }
}

function wrapDetailSheetOpener(scope, name) {
    const original = scope[name];
    if (typeof original !== "function" || original.wpSheetPage) return;
    const wrapped = function (...args) {
        // An opener called by another opener: the outer one decides.
        if (detailSheetOpening) return original.apply(this, args);
        detailSheetOpening = {
            key: detailSheetPageKey(name, args),
            reopen: () => wrapped(...args)
        };
        try {
            return original.apply(this, args);
        } finally {
            detailSheetOpening = null;
        }
    };
    wrapped.wpSheetPage = true;
    scope[name] = wrapped;
}

function wrapDetailSheetOpeners(scope) {
    DETAIL_SHEET_OPENERS.forEach(name => wrapDetailSheetOpener(scope, name));
}

// Called by openDetailSheet before the new page is drawn.
function noteDetailSheetPage(wasOpen) {
    const next = detailSheetOpening ? { key: detailSheetOpening.key, reopen: detailSheetOpening.reopen } : null;
    if (!wasOpen) {
        detailSheetPages = [];
    } else if (next) {
        const lower = detailSheetPages.findIndex(page => page.key === next.key);
        if (lower >= 0) {
            // Going back to a page underneath ("Done", "Back to
            // breakdown"): the pages above it are finished.
            detailSheetPages = detailSheetPages.slice(0, lower);
        } else if (detailSheetPage && detailSheetPage.key !== next.key) {
            detailSheetPages.push(detailSheetPage);
        }
    }
    // A page drawn again with no opener (after a save) keeps its place.
    if (next || !wasOpen) detailSheetPage = next;
}

function forgetDetailSheetPages() {
    detailSheetPages = [];
    detailSheetPage = null;
}

// The detail sheet: Payday steps go back one step, and a page
// opened from another page goes back to it.
function backInsideDetailSheet() {
    const onPayday = document.querySelector("#detailSheetBody .payday-steps");
    if (onPayday && typeof paydayRitualStep === "number" && paydayRitualStep > 0 && typeof openPaydayRitual === "function") {
        openPaydayRitual(paydayRitualStep - 1);
        return true;
    }
    while (detailSheetPages.length) {
        const page = detailSheetPages.pop();
        const under = detailSheetPages.slice();
        try {
            page.reopen();
            // Reopening counts as "going back to it": what was under
            // it stays under it.
            detailSheetPages = under;
            detailSheetPage = page;
            return true;
        } catch (error) {
            // That page can't be shown any more (deleted): try the next.
            console.error(error);
            detailSheetPages = under;
        }
    }
    return false;
}

// The "?" guide: a term goes back to the page it came from.
function backInsideGuide() {
    if (typeof guideHistory !== "undefined" && guideHistory.length > 1 && typeof guideBack === "function") {
        guideBack();
        return;
    }
    closeFeatureGuide();
}

// First-run setup: back one step; on the first page, close it.
function backInsideSetup() {
    if (typeof setupState === "undefined" || !setupState || setupState.saving) return;
    if (setupState.step > 0 && typeof setupBack === "function") setupBack();
    else closeSetup();
}

// ---------- Escape ----------

// On a computer, Escape does what Back does: it closes the pop-up
// on top (or steps back inside it). These pop-ups already answer
// Escape themselves, so they are left to it.
const ESCAPE_HANDLED_ELSEWHERE = ["featureGuideModal", "quickEntrySheet", "setupFlow", "appLock", "guideTour", "adviceMenu", "receiptViewer"];

// The top pop-up as the key went down, before any pop-up's own
// Escape handler ran. Without it, a pop-up that closes itself on
// Escape (the ? guide over Ask your advisor) left the one under
// it on top by the time this handler ran, and both closed.
let backNavEscapeTop = null;

function noteBackNavEscapeTop(event) {
    if (event.key === "Escape") backNavEscapeTop = backNavStack[backNavStack.length - 1] || null;
}

function onBackNavEscape(event) {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    const top = backNavEscapeTop;
    backNavEscapeTop = null;
    if (!top || ESCAPE_HANDLED_ELSEWHERE.includes(top)) return;
    const layer = BACK_LAYERS.find(item => item.id === top);
    if (!layer || !isBackLayerOpen(layer)) return;
    event.preventDefault();
    try {
        layer.back();
    } catch (error) {
        console.error(error);
    }
}

if (typeof window !== "undefined" && typeof history !== "undefined" && typeof MutationObserver !== "undefined") {
    window.addEventListener("popstate", onBackNavPopState);
    window.addEventListener("keydown", noteBackNavEscapeTop, true);
    document.addEventListener("keydown", onBackNavEscape);
    document.addEventListener("DOMContentLoaded", () => {
        // Every script has loaded: note how each sheet page opens.
        wrapDetailSheetOpeners(window);
        // A reload with a pop-up open: nothing is open now.
        if (backNavDepth() > 0) {
            try {
                history.replaceState(backNavState(0), "", location.href);
            } catch (error) {
                // Ignore.
            }
        }
        new MutationObserver(syncBackNav).observe(document.body, {
            attributes: true,
            attributeFilter: ["class", "hidden"],
            subtree: true
        });
        syncBackNav();
    });
}
