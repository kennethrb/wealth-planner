/**
 * ============================================================
 * USER SETTINGS (one place for everything kept per person)
 * ============================================================
 *
 * The profile, display preferences, card interest rates and the
 * receipt helpers are each "yours", not part of the money data
 * in the Sheet. Today they are kept in this browser's
 * localStorage. Every one of them is read and written through
 * this file, so that when logins arrive they can move into each
 * subscriber's account by changing this file alone.
 *
 * The storage names below are the same ones used before this
 * file existed, so nothing already saved on a phone is lost.
 *
 * demoProfile is the fictional demo person's profile
 * (demoProfile.js), used only while Test data is on.
 *
 * Kept OUT on purpose (they belong to this device, not to the
 * person): the access key and the instant-start copy of the
 * Sheet (api.js, app.js), and the Personal/Test data switch.
 *
 * index.html also reads wpTheme and wpHideOnOpen directly in
 * <head>, before any script loads, so the page paints in the
 * right look. Keep those names in step with the list below.
 *
 * ============================================================
 */

const USER_SETTINGS = {
    profile: "wpProfile",
    demoProfile: "wpDemoProfile",
    debtRates: "wpDebtRates",
    receiptCards: "wpReceiptCards",
    receiptStores: "wpReceiptStores",
    receiptSeen: "wpReceiptSeen",
    setupDismissed: "wpSetupDismissed",
    theme: "wpTheme",
    hideBalances: "wpHideBalances",
    hideOnOpen: "wpHideOnOpen",
    displayName: "wpDisplayName",
    balanceCheck: "wpBalanceCheck",
    accountIcons: "wpAccountIcons",
    paydayRitual: "wpPaydayRitual",
    paydayReminder: "wpPaydayReminder",
    incomePattern: "wpIncomePattern",
    billWatch: "wpBillWatch",
    cashNeedSkips: "wpCashNeedSkips",
    cashNeedCategories: "wpCashNeedCategories",
    debtSetupLater: "wpDebtSetupLater"
};

function userSettingStorageName(name) {
    const storageName = USER_SETTINGS[name];
    if (!storageName) {
        throw new Error("Unknown user setting: " + name);
    }
    return storageName;
}

// Text value, or the fallback when nothing is saved or storage
// is blocked (private window).
function readUserSetting(name, fallback = "") {
    const storageName = userSettingStorageName(name);
    try {
        const value = localStorage.getItem(storageName);
        return value === null ? fallback : value;
    } catch (error) {
        return fallback;
    }
}

// Saved object, or the fallback when missing, unreadable or not
// an object.
function readUserSettingObject(name, fallback = null) {
    const raw = readUserSetting(name, "");
    if (!raw) return fallback;
    try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === "object" ? parsed : fallback;
    } catch (error) {
        return fallback;
    }
}

function writeUserSetting(name, value) {
    const storageName = userSettingStorageName(name);
    try {
        localStorage.setItem(storageName, String(value));
    } catch (error) {
        // Private window or blocked storage: the value lasts
        // until the page is reloaded.
    }
}

function writeUserSettingObject(name, value) {
    writeUserSetting(name, JSON.stringify(value));
}

function removeUserSetting(name) {
    const storageName = userSettingStorageName(name);
    try {
        localStorage.removeItem(storageName);
    } catch (error) {
        // Nothing to remove.
    }
}

// Everything saved, by setting name, as text. This is what a
// one-time move into a subscriber's account will upload.
function exportUserSettings() {
    const saved = {};
    Object.keys(USER_SETTINGS).forEach(name => {
        const value = readUserSetting(name, null);
        if (value !== null) saved[name] = value;
    });
    return saved;
}

// The reverse: puts back settings exported above (for example
// after signing in on a new phone). Unknown names are skipped.
function importUserSettings(saved) {
    if (!saved || typeof saved !== "object") return;
    Object.keys(saved).forEach(name => {
        if (USER_SETTINGS[name] && saved[name] !== null && saved[name] !== undefined) {
            writeUserSetting(name, saved[name]);
        }
    });
}
