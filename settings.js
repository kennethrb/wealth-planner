/**
 * ============================================================
 * PROFILE & SETTINGS
 * ============================================================
 *
 * One page, opened from the initials in the header, that
 * gathers the settings that used to sit in separate menus and
 * buttons. Each row has an icon, a title, one line saying what
 * it does, and a chevron or a switch.
 *
 * Display choices live in preferences.js. Nothing here changes
 * Code.gs; the data mode switch is the same one the old flask
 * button used.
 *
 * ============================================================
 */

function openSettings() {
    renderSettings();
    document.getElementById("settingsSheet")?.classList.add("show");
}

function closeSettings() {
    document.getElementById("settingsSheet")?.classList.remove("show");
}

// Close settings, then scroll to a part of the page.
function goToSection(sectionId) {
    closeSettings();
    closeDetailSheet();
    requestAnimationFrame(() => scrollToCardStart(sectionId, 24));
}

function renderSettingsRow({ iconName, title, text = "", action = "", trailing = "chevron", checked = false }) {
    const trailingHtml =
        trailing === "switch"
            ? `<span class="switch ${checked ? "on" : ""}" aria-hidden="true"></span>`
            : trailing === "chevron"
                ? `<span class="settings-chevron">${icon("chevron-right")}</span>`
                : trailing;
    const role = trailing === "switch" ? `role="switch" aria-checked="${checked ? "true" : "false"}"` : "";
    return `<button type="button" class="settings-row" ${role} onclick="${action}">
        <span class="settings-icon">${icon(iconName)}</span>
        <span class="settings-text">
            <span class="settings-title">${escapeHtml(title)}</span>
            ${text ? `<span class="settings-desc">${escapeHtml(text)}</span>` : ""}
        </span>
        ${trailingHtml}
    </button>`;
}

function renderThemeChoice() {
    const current = getThemePreference();
    const labels = { auto: "Auto", light: "Light", dark: "Dark" };
    return `<div class="segmented" role="radiogroup" aria-label="Appearance">
        ${THEME_CHOICES.map(choice => `<button type="button" role="radio"
            aria-checked="${choice === current ? "true" : "false"}"
            class="${choice === current ? "on" : ""}"
            onclick="setThemePreference('${choice}')">${labels[choice]}</button>`).join("")}
    </div>`;
}

function renderSettings() {
    const body = document.getElementById("settingsBody");
    if (!body) return;

    const name = getDisplayName();
    const accounts = (appData.accounts || []).filter(a => a.active !== false).length;
    const bills = (appData.recurringBills || []).filter(b => b.active !== false).length;
    const categories = (appData.categories || []).length;
    const isTest = appMode === APP_MODE.TEST;
    const themeNote = getThemePreference() === "auto"
        ? `Following your phone (${getEffectiveTheme()} now)`
        : `Always ${getThemePreference()}`;

    body.innerHTML = `
        <div class="profile-header">
            <div class="profile-avatar">${escapeHtml(getInitials(name))}</div>
            <div>
                <div class="profile-name">${escapeHtml(name)}</div>
                <div class="profile-sub">${isTest ? "Test data" : "Your data"} · private to you</div>
            </div>
        </div>

        <div class="settings-group-label">Money setup</div>
        <div class="settings-group">
            ${renderSettingsRow({
                iconName: "sparkles",
                title: "Your money profile",
                text: getProfileSummary(),
                action: "openProfileSetup()"
            })}
            ${renderSettingsRow({
                iconName: "landmark",
                title: "Accounts",
                text: `${accounts} ${accounts === 1 ? "account" : "accounts"} · banks, e-wallets, cards and loans`,
                action: "goToSection('goals')"
            })}
            ${renderSettingsRow({
                iconName: "repeat",
                title: "Recurring bills",
                text: `${bills} ${bills === 1 ? "bill" : "bills"} the advisor plans cash for`,
                action: "goToSection('billsSection')"
            })}
            ${renderSettingsRow({
                iconName: "tags",
                title: "Categories",
                text: `${categories} ${categories === 1 ? "category" : "categories"} · create, rename and remove`,
                action: "closeSettings(); openCategoryManagerModal()"
            })}
        </div>

        <div class="settings-group-label">Display</div>
        <div class="settings-group">
            <div class="settings-row static">
                <span class="settings-icon">${icon("sun-moon")}</span>
                <span class="settings-text">
                    <span class="settings-title">${labelWithHelp("Appearance", "appearance")}</span>
                    <span class="settings-desc">${escapeHtml(themeNote)}</span>
                </span>
                ${renderThemeChoice()}
            </div>
            ${renderSettingsRow({
                iconName: "eye-off",
                title: "Hide balances on open",
                text: "Start with every amount masked",
                action: `setHideOnOpen(${!getHideOnOpen()})`,
                trailing: "switch",
                checked: getHideOnOpen()
            })}
            ${renderSettingsRow({
                iconName: "user",
                title: "Your name",
                text: `Shown as "${name}" in the greeting`,
                action: "editDisplayName()"
            })}
        </div>

        <div class="settings-group-label">Security</div>
        <div class="settings-group">
            ${typeof renderAppLockSettings === "function" ? renderAppLockSettings() : ""}
        </div>

        <div class="settings-group-label">Data</div>
        <div class="settings-group">
            ${renderSettingsRow({
                iconName: "flask-conical",
                title: "Use test data",
                text: "Try things on sample numbers. Your personal data stays as it is.",
                action: `setAppMode(${isTest ? "APP_MODE.PERSONAL" : "APP_MODE.TEST"})`,
                trailing: "switch",
                checked: isTest
            })}
            ${isTest ? renderDemoProfileRow() : ""}
            ${renderSyncRow()}
            ${renderSettingsRow({
                iconName: "trash-2",
                title: "Remove my data from this phone",
                text: "Clears the copy kept here for a fast, offline start, and your access key. Your sheet stays as it is.",
                action: "closeSettings(); confirmClearDeviceData()"
            })}
        </div>

        <div class="settings-group-label">Help</div>
        <div class="settings-group">
            ${renderSettingsRow({
                iconName: "list-checks",
                title: "Money guide",
                text: "Every term explained in plain language, with a peso example",
                action: "closeSettings(); openMoneyGuide()"
            })}
            ${renderSettingsRow({
                iconName: "compass",
                title: "Take the 1-minute tour",
                text: "The four things to know on the Advisor page",
                action: "closeSettings(); startGuideTour()"
            })}
            <div class="settings-row static settings-notice">
                <span class="settings-icon">${icon("info")}</span>
                <span class="settings-text">
                    <span class="settings-title">Not financial advice</span>
                    <span class="settings-desc">${escapeHtml(ADVICE_NOTICE_FULL)}</span>
                </span>
            </div>
        </div>

        <p class="settings-footnote">Your money profile, display choices, card interest rates and receipt helpers are saved on this device only for now.</p>
    `;
}

// Saving status: everything saved, or how many changes wait on
// this phone for a connection (offline.js).
function renderSyncRow() {
    const waiting = typeof countWaitingSaves === "function" ? countWaitingSaves() : 0;
    const offline = typeof isOffline === "function" && isOffline();
    return renderSettingsRow({
        iconName: waiting ? "clock" : "circle-check",
        title: waiting ? `${waiting} ${waiting === 1 ? "change" : "changes"} waiting to save` : "All saved to your sheet",
        text: waiting
            ? (offline ? "You're offline. They save by themselves when you're back online." : "Tap to save them now.")
            : "This phone keeps a copy, so the app opens instantly and works offline.",
        action: waiting && !offline ? "closeSettings(); syncWaitingSaves()" : "",
        trailing: waiting && !offline ? "chevron" : ""
    });
}

// Test data only: load or remove the demo person's profile
// (demoProfile.js) for screenshots and demos.
function renderDemoProfileRow() {
    if (typeof isDemoProfileActive !== "function") return "";
    if (isDemoProfileActive()) {
        return renderSettingsRow({
            iconName: "user-check",
            title: "Demo profile on",
            text: "Test data uses Miguel Reyes's profile, card rates and card numbers. Tap to use yours again.",
            action: "removeDemoProfile()"
        });
    }
    return renderSettingsRow({
        iconName: "user-plus",
        title: "Load demo profile",
        text: "For the demo data: Miguel Reyes's profile, card rates and card numbers. Your own profile stays as it is.",
        action: "loadDemoProfile()"
    });
}

// One line under "Your money profile": what the advisor uses now.
function getProfileSummary() {
    const profile = getSavedProfile();
    if (!profile) return "Not set up yet · the advisor uses standard rules";
    const targets = getProfileTargets(profile);
    const paydays = targets.paydays.map(day => {
        const suffix = day % 100 >= 11 && day % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[day % 10] || "th");
        return `${day}${suffix}`;
    }).join(" & ");
    return `${targets.riskLabel} · ${targets.reserveMonths}-month cushion · paid ${paydays}`;
}

async function editDisplayName() {
    const name = await showInputDialog("Your name", "Used in the greeting and your initials.", getDisplayName(), "text");
    if (name === null) return;
    setDisplayName(name);
}
