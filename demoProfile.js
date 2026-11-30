/**
 * ============================================================
 * DEMO PROFILE (Test data only)
 * ============================================================
 *
 * The demo data (DemoData.gs, run in Apps Script) fills the Test
 * sheet with Miguel Reyes, a fictional professional. Some of what
 * the advisor uses is kept on this device instead of the Sheet:
 * the money profile, card and loan interest rates, the card last
 * 4 digits and the name in the greeting. "Load demo profile" in
 * Profile & Settings (Test data only) fills those in for Miguel.
 *
 * Your own profile is never touched: the demo profile is saved
 * under its own name and is only used while Test data is on.
 * Switch back to Personal data and everything is yours again.
 *
 * The account IDs match WP_DEMO_ACCOUNT in DemoData.gs. Keep the two
 * files in step.
 *
 * ============================================================
 */

const DEMO_ACCOUNT_IDS = {
    BPI: "ACC_DEMO_BPI",
    GCASH: "ACC_DEMO_GCASH",
    CASH: "ACC_DEMO_CASH",
    EMERGENCY: "ACC_DEMO_EF",
    TRAVEL: "ACC_DEMO_TRAVEL",
    BDO: "ACC_DEMO_BDO",
    METRO: "ACC_DEMO_METRO",
    CAR: "ACC_DEMO_CAR"
};

const DEMO_PROFILE = {
    displayName: "Miguel",
    takeHome: 120000,
    stability: "fixed",
    paydays: [15, 30],
    risk: "balanced",
    // Helps his parents every month.
    dependents: 1,
    reserveMonths: 6,
    priorities: ["debt", "goals", "invest"],
    accountRoles: {
        [DEMO_ACCOUNT_IDS.BPI]: { role: "everyday", setAsideFor: "" },
        [DEMO_ACCOUNT_IDS.GCASH]: { role: "everyday", setAsideFor: "" },
        [DEMO_ACCOUNT_IDS.CASH]: { role: "everyday", setAsideFor: "" },
        [DEMO_ACCOUNT_IDS.EMERGENCY]: { role: "emergency", setAsideFor: "" },
        [DEMO_ACCOUNT_IDS.TRAVEL]: { role: "setaside", setAsideFor: "Japan trip" }
    },
    demo: true
};

// Real-looking rates, the way Philippine banks quote them.
const DEMO_DEBT_RATES = {
    [DEMO_ACCOUNT_IDS.BDO]: { rate: 3.5, per: "month" },
    [DEMO_ACCOUNT_IDS.METRO]: { rate: 3, per: "month" },
    [DEMO_ACCOUNT_IDS.CAR]: { rate: 10.5, per: "year" }
};

const DEMO_CARD_LAST4 = {
    "4821": DEMO_ACCOUNT_IDS.BDO,
    "1057": DEMO_ACCOUNT_IDS.METRO
};

const DEMO_DATA_MODE = "TEST";

// The data mode. Read from the same saved switch app.js keeps
// (setAppMode saves it before anything redraws), so it is right
// even before app.js has loaded: profile.js runs first and asks.
function getDemoDataMode() {
    try {
        const saved = localStorage.getItem("appMode");
        if (saved) return saved;
    } catch (error) {
        // Storage blocked: fall back to the page's switch.
    }
    return typeof appMode !== "undefined" ? appMode : "PERSONAL";
}

function getSavedDemoProfile() {
    return readUserSettingObject("demoProfile", null);
}

// True while Test data is on and a demo profile is loaded.
function isDemoProfileActive() {
    return getDemoDataMode() === DEMO_DATA_MODE && !!getSavedDemoProfile();
}

// The greeting name while the demo profile is on, else "".
function getDemoDisplayName() {
    if (!isDemoProfileActive()) return "";
    return String(getSavedDemoProfile().displayName || "").trim();
}

// True when the Test sheet holds the demo data.
function hasDemoDataLoaded() {
    return (typeof appData !== "undefined" ? appData.accounts || [] : [])
        .some(account => account.accountId === DEMO_ACCOUNT_IDS.BPI);
}

function writeDemoDeviceSettings() {
    const rates = readUserSettingObject("debtRates", {});
    const now = new Date().toISOString();
    rates[DEMO_DATA_MODE] = { ...(rates[DEMO_DATA_MODE] || {}) };
    Object.entries(DEMO_DEBT_RATES).forEach(([accountId, entry]) => {
        rates[DEMO_DATA_MODE][accountId] = { ...entry, updatedAt: now };
    });
    writeUserSettingObject("debtRates", rates);

    const cards = readUserSettingObject("receiptCards", {});
    const testCards = { ...(cards[DEMO_DATA_MODE] || {}) };
    Object.keys(testCards).forEach(last4 => {
        if (Object.values(DEMO_CARD_LAST4).includes(testCards[last4])) delete testCards[last4];
    });
    cards[DEMO_DATA_MODE] = { ...testCards, ...DEMO_CARD_LAST4 };
    writeUserSettingObject("receiptCards", cards);
}

function clearDemoDeviceSettings() {
    const rates = readUserSettingObject("debtRates", {});
    if (rates[DEMO_DATA_MODE]) {
        Object.keys(DEMO_DEBT_RATES).forEach(accountId => delete rates[DEMO_DATA_MODE][accountId]);
        writeUserSettingObject("debtRates", rates);
    }
    const cards = readUserSettingObject("receiptCards", {});
    if (cards[DEMO_DATA_MODE]) {
        Object.keys(DEMO_CARD_LAST4).forEach(last4 => delete cards[DEMO_DATA_MODE][last4]);
        writeUserSettingObject("receiptCards", cards);
    }
}

async function redrawAfterDemoProfileChange(message) {
    if (typeof applyProfileToConfig === "function") applyProfileToConfig(getSavedProfile());
    if (typeof updateProfileBadges === "function") updateProfileBadges();
    if (typeof renderHeroGreeting === "function") renderHeroGreeting();
    if (typeof refreshUI === "function") await refreshUI();
    if (typeof renderSettings === "function") renderSettings();
    if (typeof showStatus === "function" && message) showStatus(message, "success");
}

// Loads Miguel's profile, card rates and card numbers for the
// Test data on this device. Test data only.
async function loadDemoProfile() {
    if (getDemoDataMode() !== DEMO_DATA_MODE) {
        if (typeof showStatus === "function") {
            showStatus("Turn on Use test data first. The demo profile is for test data only.", "warning");
        }
        return false;
    }
    writeUserSettingObject("demoProfile", {
        ...DEMO_PROFILE,
        version: typeof PROFILE_VERSION !== "undefined" ? PROFILE_VERSION : 1,
        updatedAt: new Date().toISOString()
    });
    writeDemoDeviceSettings();
    await redrawAfterDemoProfileChange(
        hasDemoDataLoaded()
            ? "Demo profile loaded for Miguel Reyes (fictional)"
            : "Demo profile loaded. Run resetDemoData in Apps Script to fill the test sheet."
    );
    return true;
}

// Back to your own profile in Test data.
async function removeDemoProfile() {
    removeUserSetting("demoProfile");
    clearDemoDeviceSettings();
    await redrawAfterDemoProfileChange("Demo profile removed. Test data uses your own profile again.");
    return true;
}

// profile.js applied a profile before this file loaded; with the
// demo profile on, apply it instead.
if (isDemoProfileActive() && typeof applyProfileToConfig === "function") {
    applyProfileToConfig(getSavedProfile());
}
