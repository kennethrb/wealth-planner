// ==================== FILE: scrollLock.js ====================
//
// While any pop-up is open (a form, a sheet, a confirm dialog,
// the Money guide, first-run setup, the app lock or the tour), the page behind
// it stays still. Only the pop-up's own content scrolls.
//
// The lock follows the page itself: whenever an overlay is shown
// or hidden (its "show" class changes), the lock is worked out
// again from what is open. Stacked pop-ups therefore just work:
// the page stays locked until the last one closes.
//
// iOS Safari ignores overflow: hidden on <body>, so the body is
// pinned with position: fixed at the current scroll offset, and
// the offset is put back when the lock lifts. The page doesn't
// jump to the top.

const SCROLL_LOCK_OPEN_SELECTOR = [
    ".modal-overlay.show",
    ".confirm-modal.show",
    ".setup-overlay.show",
    "#appLock.show",
    "body.guide-tour-open"
].join(", ");

let scrollLockY = null;

function isScrollLocked() {
    return scrollLockY !== null;
}

function lockPageScroll() {
    if (isScrollLocked()) return;
    const body = document.body;
    scrollLockY = window.scrollY || window.pageYOffset || 0;
    // Keep the layout from shifting where a scrollbar disappears.
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;
    body.style.position = "fixed";
    body.style.top = `-${scrollLockY}px`;
    body.style.left = "0";
    body.style.right = "0";
    body.style.width = "100%";
    if (scrollbar > 0) body.style.paddingRight = `${scrollbar}px`;
    document.documentElement.classList.add("scroll-locked");
}

function unlockPageScroll() {
    if (!isScrollLocked()) return;
    const body = document.body;
    const y = scrollLockY;
    scrollLockY = null;
    ["position", "top", "left", "right", "width", "paddingRight"].forEach(prop => { body.style[prop] = ""; });
    document.documentElement.classList.remove("scroll-locked");
    // Instant, even where the page asks for smooth scrolling.
    const html = document.documentElement;
    const previous = html.style.scrollBehavior;
    html.style.scrollBehavior = "auto";
    window.scrollTo(0, y);
    html.style.scrollBehavior = previous;
}

// Moves the page behind the lock (the tour uses it to bring the
// next thing it points at into view).
function setLockedScroll(y) {
    if (!isScrollLocked()) {
        window.scrollTo(0, y);
        return;
    }
    // A pinned body is out of the page flow, so its own height
    // (not the document's) is how far the page can go.
    const max = Math.max(0, document.body.scrollHeight - window.innerHeight);
    scrollLockY = Math.min(Math.max(0, Math.round(y)), max);
    document.body.style.top = `-${scrollLockY}px`;
}

// The page's scroll position, locked or not.
function getPageScrollY() {
    return isScrollLocked() ? scrollLockY : (window.scrollY || 0);
}

function syncScrollLock() {
    if (typeof document === "undefined" || !document.body) return;
    if (document.querySelector(SCROLL_LOCK_OPEN_SELECTOR)) {
        lockPageScroll();
    } else {
        unlockPageScroll();
    }
}

if (typeof document !== "undefined" && typeof MutationObserver !== "undefined") {
    document.addEventListener("DOMContentLoaded", () => {
        syncScrollLock();
        new MutationObserver(syncScrollLock).observe(document.body, {
            attributes: true,
            attributeFilter: ["class"],
            subtree: true,
            childList: true
        });
    });
}
