// ==================== FILE: popupStack.js ====================
//
// One rule for every pop-up: the one opened last sits on top.
//
// Before, each pop-up had a fixed layer, so a pop-up opened from
// another one could land behind it ("About the advice" from Ask
// your advisor opened under the advisor sheet). Now, whenever a
// pop-up opens, it gets the next layer up. Each pop-up brings its
// own dimmed backdrop, so the backdrop of the new one always sits
// between it and the pop-up it came from.
//
// Layers used across the app (bottom to top):
//   page ............................................. under 3000
//   pop-ups (this file) ............... 100000 + 10 per open pop-up
//   first-run tour coach marks ...................... 900000
//   toasts ........................................... 1000001
//   app lock ......................................... 2147483000
//
// Back, Escape (backNav.js) and the scroll lock (scrollLock.js)
// already work from what is open; bringPopupToFront also tells
// backNav.js, so Back still closes the top one first.

const POPUP_STACK_SELECTOR = ".modal-overlay, .confirm-modal, .setup-overlay, .receipt-viewer";
const POPUP_STACK_BASE = 100000;
const POPUP_STACK_STEP = 10;

// Open pop-ups, oldest first.
let popupStack = [];

function isPopupOpen(el) {
    return !!el && el.isConnected !== false && el.classList.contains("show") && !el.hidden;
}

function applyPopupLayers() {
    popupStack.forEach((el, index) => {
        el.style.zIndex = String(POPUP_STACK_BASE + POPUP_STACK_STEP * (index + 1));
    });
}

// Matches the stack to what is open: closed ones leave (and lose
// their layer), newly opened ones go on top in page order.
function syncPopupStack() {
    if (typeof document === "undefined") return;
    const open = [...document.querySelectorAll(POPUP_STACK_SELECTOR)].filter(isPopupOpen);
    popupStack.forEach(el => {
        if (!open.includes(el)) el.style.zIndex = "";
    });
    popupStack = popupStack.filter(el => open.includes(el));
    open.forEach(el => {
        if (!popupStack.includes(el)) popupStack.push(el);
    });
    applyPopupLayers();
}

// For a pop-up that is filled again while it is already open
// under another one (the detail sheet, the guide, settings):
// it moves to the top, and Back closes it first.
function bringPopupToFront(elOrId) {
    const el = typeof elOrId === "string" ? document.getElementById(elOrId) : elOrId;
    if (!isPopupOpen(el)) return;
    syncPopupStack();
    popupStack = popupStack.filter(item => item !== el);
    popupStack.push(el);
    applyPopupLayers();
    if (typeof raiseBackLayer === "function" && el.id) raiseBackLayer(el.id);
}

if (typeof document !== "undefined" && typeof MutationObserver !== "undefined") {
    document.addEventListener("DOMContentLoaded", () => {
        syncPopupStack();
        new MutationObserver(syncPopupStack).observe(document.body, {
            attributes: true,
            attributeFilter: ["class", "hidden"],
            subtree: true
        });
    });
}
