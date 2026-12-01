// ==================== FILE: sheets.js ====================
//
// Every form and info pop-up is a bottom sheet on a phone, like a
// banking app: it rises from the bottom, has a grab handle, and a
// swipe down closes it (the same as its X, Back or Escape). Only
// confirms ("Delete this bill?") stay as centred boxes. On a
// computer the same pop-ups show as a centred panel.
//
// Long forms keep their main button stuck to the bottom of the
// sheet (CSS), so Save is always in reach.

const SHEET_CLOSE_DISTANCE = 110;   // px dragged down to close
const SHEET_CLOSE_SPEED = 0.6;      // px per ms, a quick flick

function isPhoneSheetLayout() {
    return typeof window !== "undefined" && window.matchMedia?.("(max-width: 768px)").matches;
}

function addSheetGrab(card) {
    if (!card || card.querySelector(":scope > .sheet-grab")) return;
    const grab = document.createElement("div");
    grab.className = "sheet-grab";
    grab.setAttribute("aria-hidden", "true");
    card.prepend(grab);
}

// The sheet's own close: its X (not a Back arrow inside it).
function closeSheetOverlay(overlay) {
    const close = [...overlay.querySelectorAll(".modal-close")]
        .find(button => !button.classList.contains("guide-back") && button.offsetParent !== null);
    if (close) close.click();
}

function attachSheetSwipe(overlay) {
    const card = overlay.querySelector(".sheet-card");
    if (!card || card.dataset.swipe === "on") return;
    card.dataset.swipe = "on";
    let startY = 0;
    let startTime = 0;
    let dragging = false;
    let tracking = false;
    let offset = 0;

    card.addEventListener("touchstart", event => {
        if (!isPhoneSheetLayout() || event.touches.length !== 1) return;
        const target = event.target;
        // Typing, picking and sliding stay what they are.
        if (target.closest("input, select, textarea, [contenteditable], .no-sheet-swipe")) return;
        // From the handle or header always; from the body only when
        // it's scrolled to the top (otherwise it's a scroll).
        const onTop = target.closest(".sheet-grab, .sheet-header, .guide-head");
        if (!onTop && card.scrollTop > 0) return;
        tracking = true;
        dragging = false;
        startY = event.touches[0].clientY;
        startTime = Date.now();
        offset = 0;
    }, { passive: true });

    card.addEventListener("touchmove", event => {
        if (!tracking) return;
        const dy = event.touches[0].clientY - startY;
        if (!dragging) {
            if (dy < -4) { tracking = false; return; }   // an upward scroll
            if (dy < 8) return;
            dragging = true;
            card.classList.add("is-dragging");
        }
        offset = Math.max(0, dy);
        card.style.transform = `translateY(${offset}px)`;
        if (event.cancelable) event.preventDefault();
    }, { passive: false });

    const end = () => {
        if (!tracking) return;
        tracking = false;
        if (!dragging) return;
        dragging = false;
        card.classList.remove("is-dragging");
        const speed = offset / Math.max(1, Date.now() - startTime);
        if (offset > SHEET_CLOSE_DISTANCE || (offset > 40 && speed > SHEET_CLOSE_SPEED)) {
            card.style.transform = "translateY(100%)";
            setTimeout(() => {
                closeSheetOverlay(overlay);
                card.style.transform = "";
            }, 160);
        } else {
            card.style.transform = "";
        }
    };
    card.addEventListener("touchend", end);
    card.addEventListener("touchcancel", end);
}

function setUpSheets(root = document) {
    root.querySelectorAll(".modal-overlay.sheet-overlay").forEach(overlay => {
        addSheetGrab(overlay.querySelector(".sheet-card"));
        attachSheetSwipe(overlay);
    });
}

if (typeof document !== "undefined" && typeof window !== "undefined") {
    document.addEventListener("DOMContentLoaded", () => setUpSheets());
}
