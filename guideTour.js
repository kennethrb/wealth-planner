// ==================== FILE: guideTour.js ====================
//
// A 1-minute tour of the Advisor page: four short steps, each
// pointing at one thing on screen. It starts once per device,
// after setup, the first time the Advisor page has accounts to
// show. It can be skipped, and replayed from the Money guide.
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

// The steps read the screen as it is, so the third one talks
// about Spare Cash or the Reserve Gap, whichever is showing.
function getGuideTourSteps() {
    const thirdTile = typeof getAdvisorThirdTile === "function" ? getAdvisorThirdTile() : null;
    const gap = thirdTile && thirdTile.label === "Reserve Gap";
    return [
        {
            target: "#wealthAdvisor .advisor-mode",
            title: "Your money mode",
            text: "This badge says where your money stands this month, and what the advisor focuses on. Right below it is the one thing to do next.",
            note: ""
        },
        {
            target: "#wealthAdvisor .advisor-kpi:nth-child(3)",
            title: gap ? "Your Reserve Gap comes first" : "Spare Cash is money for your future",
            text: gap
                ? "This is how much your emergency cushion still needs. Until it's full, the advisor helps you fill it before suggesting investing."
                : "After every bill and your emergency cushion are covered, this is what's left for goals, debt and investing. Every suggestion uses this one number.",
            note: "Safe to Spend, on the left, is different: it's what you can spend freely until payday."
        },
        {
            target: "#advisorOpportunities .opp-card, #advisorOpportunities .opp-held, #wealthAdvisor .advisor-decision",
            fallback: "#wealthAdvisor .advisor-hero-title",
            title: "Answer with Done, Later or Skip",
            text: "Each suggestion comes with an amount and a date. Nothing moves until you do it yourself. Tap Done when you have, and the advisor checks 30 days later if it helped.",
            note: ""
        },
        {
            target: "#wealthAdvisor .card-header .info-button",
            title: "Tap any ? to learn more",
            text: "Every term has a plain explanation with a peso example. The full list is in Settings under Money guide.",
            note: ""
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
    // leaving room for the card below it.
    const first = target.getBoundingClientRect();
    const wanted = getPageScrollY() + first.top - Math.max(16, window.innerHeight * 0.22);
    setLockedScroll(wanted);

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
    // Let the page settle on the Advisor tab first.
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
        // Only while the person is looking at the Advisor page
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
