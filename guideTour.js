// ==================== FILE: guideTour.js ====================
//
// A 1-minute tour of the app: short steps, each pointing at one
// thing on screen. It walks Home first (the next step, Safe to
// Spend, Add expense), then points at the other tabs in the nav
// (Plan, Activity, Wealth) and Ask. It starts once per device,
// after setup, the first time Home has accounts to show. It can
// be skipped, and replayed from the Money guide.
// Nothing is saved to the Sheet: "seen" lives on this device.

const GUIDE_TOUR_STORAGE = "wpGuideTourDone";

let guideTourStep = -1;
let guideTourTimer = null;

function hasSeenGuideTour() {
    try {
        return localStorage.getItem(GUIDE_TOUR_STORAGE) === "1";
    } catch (error) {
        // Storage blocked: don't keep showing it.
        return true;
    }
}

function markGuideTourSeen() {
    try {
        localStorage.setItem(GUIDE_TOUR_STORAGE, "1");
    } catch (error) {
        // Private window: it may show again next time.
    }
}

// The steps read the screen as it is, so the Safe to Spend step
// talks about Spare Cash or the Reserve Gap, whichever is showing.
// Steps marked `nav` point at the tab bar: the page stays at the
// top (on phones the bar is pinned to the bottom of the screen).
function getGuideTourSteps() {
    const thirdTile = typeof getAdvisorThirdTile === "function" ? getAdvisorThirdTile() : null;
    const gap = thirdTile && thirdTile.label === "Reserve Gap";
    return [
        {
            target: "#wealthAdvisor .advice-do-it",
            fallback: "#wealthAdvisor .advisor-decision, #wealthAdvisor .advisor-hero-title",
            title: "Your one next step",
            text: "Home shows the one thing that helps your money most right now, with the amount. Tap the button when you're ready. Nothing moves until you do it yourself.",
            note: "Why this? shows the reasoning. Later puts it off, and the advisor checks 30 days on whether it helped."
        },
        {
            target: "#wealthAdvisor .spend-card",
            title: "What you can spend until payday",
            text: "Safe to Spend is what's left after your bills and safety buffer are set aside, with the amount per day so it lasts until payday.",
            note: gap
                ? "The Reserve Gap line is how much your emergency cushion still needs. The advisor helps you fill it before suggesting investing."
                : "Spare Cash is different: it's what's left for goals, debt and investing once your emergency cushion is full."
        },
        {
            target: ".quick-actions .quick-action",
            title: "Add an expense in seconds",
            text: "Type the amount on the keypad. The place, category and account fill in from what you used before.",
            note: "You can also paste a text from your bank or e-wallet, or scan a receipt."
        },
        {
            target: '.section-nav [data-tab-link="plan"]',
            nav: true,
            title: "Plan: your month on one page",
            text: "Your monthly review shows how much better off you are, what each piece of advice did, and this month's plan.",
            note: ""
        },
        {
            target: '.section-nav [data-tab-link="activity"]',
            nav: true,
            title: "Activity: where your money went",
            text: "Every peso in and out, with a bar that shows which categories took the most this month.",
            note: ""
        },
        {
            target: '.section-nav [data-tab-link="wealth"]',
            nav: true,
            title: "Wealth: watch it grow",
            text: "Your net worth over time, every account with its bank's badge, and each goal with a ring and the date it should be done.",
            note: ""
        },
        {
            target: ".section-nav .nav-ask",
            nav: true,
            title: "Ask, or tap any ?",
            text: "Ask answers money questions from your own numbers. Every ? explains a term in plain words with a peso example.",
            note: "The full list is in Settings under Money guide, where you can take this tour again."
        }
    ];
}

function findTourTarget(step) {
    const selectors = [step.target, step.fallback].filter(Boolean);
    for (const selector of selectors) {
        const el = Array.from(document.querySelectorAll(selector))
            .find(node => node.getBoundingClientRect().width > 0);
        if (el) return el;
    }
    return null;
}

function removeGuideTourLayer() {
    ["guideTourSpot", "guideTourCoach"].forEach(id => {
        const el = document.getElementById(id);
        if (el && el.parentNode) el.parentNode.removeChild(el);
    });
}

function renderGuideTourStep() {
    const steps = getGuideTourSteps();
    const step = steps[guideTourStep];
    if (!step) {
        endGuideTour();
        return;
    }
    const target = findTourTarget(step);
    if (!target) {
        // Nothing to point at (for example no opportunities):
        // move on rather than point at empty space.
        guideTourStep += 1;
        renderGuideTourStep();
        return;
    }

    removeGuideTourLayer();
    // The page is locked behind the tour (scrollLock.js), so move
    // it there: the target sits in the upper part of the screen,
    // leaving room for the card below it. Tab bar steps go back to
    // the top of Home.
    if (step.nav) {
        setLockedScroll(0);
    } else {
        const first = target.getBoundingClientRect();
        const wanted = getPageScrollY() + first.top - Math.max(16, window.innerHeight * 0.22);
        setLockedScroll(wanted);
    }

    const rect = target.getBoundingClientRect();
    const pad = 6;
    const spot = document.createElement("div");
    spot.id = "guideTourSpot";
    spot.className = "guide-tour-spot";
    Object.assign(spot.style, {
        left: `${rect.left - pad}px`,
        top: `${rect.top - pad}px`,
        width: `${rect.width + pad * 2}px`,
        height: `${rect.height + pad * 2}px`
    });

    const isLast = guideTourStep === steps.length - 1;
    const coach = document.createElement("div");
    coach.id = "guideTourCoach";
    coach.className = "guide-tour-coach";
    coach.setAttribute("role", "dialog");
    coach.setAttribute("aria-live", "polite");
    coach.setAttribute("aria-label", step.title);
    coach.innerHTML = `
        <div class="guide-kicker">Quick tour · ${guideTourStep + 1} of ${steps.length}</div>
        <h4>${escapeHtml(step.title)}</h4>
        <p>${escapeHtml(step.text)}</p>
        ${step.note ? `<p class="guide-tour-note">${escapeHtml(step.note)}</p>` : ""}
        <div class="guide-tour-row">
            <div class="guide-tour-dots" aria-hidden="true">
                ${steps.map((_, index) => `<i class="${index === guideTourStep ? "on" : ""}"></i>`).join("")}
            </div>
            <div class="guide-tour-actions">
                ${isLast ? "" : `<button type="button" class="guide-tour-skip" onclick="endGuideTour()">Skip tour</button>`}
                <button type="button" class="btn-primary guide-tour-next" onclick="nextGuideTourStep()">
                    ${isLast ? "Done" : `Next ${icon("arrow-right", "ico-sm")}`}
                </button>
            </div>
        </div>`;

    document.body.appendChild(spot);
    document.body.appendChild(coach);

    // Below the target when there is room, otherwise above it.
    const coachHeight = coach.getBoundingClientRect().height;
    const below = rect.bottom + pad + 14;
    const fitsBelow = below + coachHeight < window.innerHeight - 12;
    coach.style.top = fitsBelow
        ? `${below}px`
        : `${Math.max(12, rect.top - pad - 14 - coachHeight)}px`;

    coach.querySelector(".guide-tour-next")?.focus();
}

function nextGuideTourStep() {
    guideTourStep += 1;
    renderGuideTourStep();
}

function startGuideTour() {
    // Every step points at something on Home.
    if (typeof showTab === "function") showTab("home", { scroll: false });
    window.scrollTo(0, 0);
    guideTourStep = 0;
    document.body.classList.add("guide-tour-open");
    // Let the page settle on Home first.
    setTimeout(renderGuideTourStep, 150);
}

function endGuideTour() {
    guideTourStep = -1;
    removeGuideTourLayer();
    document.body.classList.remove("guide-tour-open");
    markGuideTourSeen();
}

// Called after each full redraw (refreshUI). Starts only when
// nothing else needs the person first.
function maybeStartGuideTour() {
    if (guideTourStep >= 0 || hasSeenGuideTour()) return;
    if (typeof hasSavedProfile === "function" && !hasSavedProfile()) return;
    if (typeof appData === "undefined" || !(appData.accounts || []).length) return;
    clearTimeout(guideTourTimer);
    guideTourTimer = setTimeout(() => {
        if (guideTourStep >= 0 || hasSeenGuideTour()) return;
        if (document.querySelector(".modal-overlay.show, .setup-overlay.show, .sheet-overlay.show")) return;
        // Only while the person is looking at Home
        // (the top of the page), not mid-scroll somewhere else.
        if (window.scrollY > 240) return;
        startGuideTour();
    }, 900);
}

if (typeof window !== "undefined" && window.addEventListener) {
    window.addEventListener("resize", () => {
        if (guideTourStep >= 0) renderGuideTourStep();
    });
    document.addEventListener("keydown", event => {
        if (guideTourStep >= 0 && event.key === "Escape") endGuideTour();
    });
}
